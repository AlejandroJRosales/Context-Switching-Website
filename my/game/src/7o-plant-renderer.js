import * as THREE from 'three';
import {
  PLANT_LOOK, NPC_UNIT, PLANT_GRID, PLANT_DRAW_MAX, FOOD_BOX_SIZE
} from './1-config.js';
import {
  invalidate
} from './2-core.js';
import {
  scene
} from './3-gfx.js';
import {
  foodBoxes
} from './5b-food-boxes.js';
import {
  foodBoxMesh
} from './6m-places.js';
import {
  plantView, ecosystem
} from './7f-sim.js';
import {
  geometryView, npcOnScreen
} from './7h-view-frustum.js';

// Normals point straight up so a quad lights the same from either side
function plantGeometry() {
  const L = PLANT_LOOK, w = L.halfWidth, h = L.height;
  const base = new THREE.Color().setRGB(...L.base, THREE.SRGBColorSpace);
  const top = new THREE.Color().setRGB(...L.top, THREE.SRGBColorSpace);
  const pos = [], nrm = [], v = [], col = [], idx = [];
  for (const [ox, oz] of [[0, w], [w, 0]]) {
    const k = pos.length / 3;
    for (const [s, up] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      pos.push(s * ox, up * h, s * oz);
      nrm.push(0, 1, 0);
      v.push(up);
      const c = up ? top : base;
      col.push(c.r, c.g, c.b);
    }
    idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aV', new THREE.Float32BufferAttribute(v, 1));
  g.setIndex(idx);
  return g;
}

// Hashed from the plant's position, where Tinyverse draws a random phase
function plantSway(material, time) {
  const L = PLANT_LOOK;
  material.onBeforeCompile = sh => {
    sh.uniforms.uPlantTime = time;
    sh.vertexShader = 'attribute float aV;\nuniform float uPlantTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
  float plantPhase = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
  float plantSwing = sin(uPlantTime * ${L.swayRate.toFixed(4)} + plantPhase) * ${L.sway.toFixed(4)} * aV;
  transformed.x += plantSwing;
  transformed.z += plantSwing * 0.5;`);
  };
  material.customProgramCacheKey = () => 'plantSway';
  return material;
}

class PlantRenderer {
  constructor() {
    this.GEOMETRY = plantGeometry();
    this.time = { value: 0 };     // sim seconds
    this.MATERIAL = plantSway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), this.time);
    this.cells = null;
    this.grid = null;
    this.count = 0;
    this.fresh = false;
    this.MAX_RUNS = 32;
    this._sortBuf = [];
    this._runs = [];
  }

  init(bounds) {
    this.disposeCells();
    const n = PLANT_GRID, w = (bounds.maxX - bounds.minX) / n, d = (bounds.maxZ - bounds.minZ) / n;
    this.grid = { n, x0: bounds.minX, z0: bounds.minZ, w, d };
    this.cells = [];
    for (let k = 0; k < n * n; k++) {
      this.cells.push({
        id: k, x0: bounds.minX + (k % n) * w, z0: bounds.minZ + Math.floor(k / n) * d,
        slots: [], count: 0, cap: 0, mesh: null, dirty: [], dirtyFlag: null, shown: -1,
        minY: Infinity, maxY: -Infinity, sphere: new THREE.Sphere(), sphereDirty: false
      });
    }
    this.count = 0;
    this.fresh = true;
  }

  disposeCells() {
    if (!this.cells) return;
    for (const c of this.cells) if (c.mesh) { scene.remove(c.mesh); c.mesh.dispose(); }
    this.cells = null;
  }

  cellAt(x, z) {
    const g = this.grid, n = g.n;
    const i = Math.min(n - 1, Math.max(0, Math.floor((x - g.x0) / g.w)));
    const j = Math.min(n - 1, Math.max(0, Math.floor((z - g.z0) / g.d)));
    return this.cells[j * n + i];
  }

  add(p) {
    if (p._slot >= 0 || !this.cells) return;
    if (this.count >= PLANT_DRAW_MAX) { plantView.pending = true; return; }
    const c = this.cellAt(p.position.x, p.position.z), slot = c.count++;
    this.count++;
    c.slots[slot] = p;
    p._slot = slot;
    p._cell = c;
    const y = p.position.y;
    if (y < c.minY) { c.minY = y; c.sphereDirty = true; }
    if (y > c.maxY) { c.maxY = y; c.sphereDirty = true; }
    this.markDirty(c, slot);
  }

  remove(p) {
    const slot = p._slot;
    if (slot < 0) return;
    const c = p._cell, last = --c.count;
    this.count--;
    if (slot !== last) {
      const moved = c.slots[last];
      c.slots[slot] = moved;
      moved._slot = slot;
      this.markDirty(c, slot);
    }
    c.slots[last] = null;
    p._slot = -1;
    p._cell = null;
  }

  touch(p) {
    if (p._slot >= 0) this.markDirty(p._cell, p._slot);
  }

  markDirty(c, slot) {
    if (slot >= c.cap || c.dirtyFlag[slot]) return;
    c.dirtyFlag[slot] = 1;
    c.dirty.push(slot);
  }

  rebuild(plants) {
    if (!this.cells) return;
    for (const c of this.cells) {
      c.slots.length = 0;
      c.count = 0;
      c.dirty.length = 0;
      if (c.dirtyFlag) c.dirtyFlag.fill(0);
      c.shown = -1;
    }
    this.count = 0;
    for (const p of plants) {
      p._slot = -1;
      p._cell = null;
      if (p.alive) this.add(p);
    }
  }

  // A quarter larger each time
  grow(c) {
    const cap = Math.ceil(c.count * 1.25 / 64) * 64, old = c.mesh;
    const mesh = c.mesh = new THREE.InstancedMesh(geometryView(this.GEOMETRY, c.id), this.MATERIAL, cap);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.boundingSphere = c.sphere;
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    if (old) { scene.remove(old); old.dispose(); }
    c.cap = cap;
    c.dirtyFlag = new Uint8Array(cap);
    c.dirty.length = 0;
    c.shown = -1;
    for (let s = 0; s < c.count; s++) this.writeSlot(c, s);
  }

  // Padded by a full-size plant's half width and sway
  placeSphere(c) {
    const L = PLANT_LOOK, U = NPC_UNIT * L.scale, g = this.grid, pad = (L.halfWidth + L.sway) * U;
    const x0 = c.x0 - pad, x1 = c.x0 + g.w + pad, z0 = c.z0 - pad, z1 = c.z0 + g.d + pad, y0 = c.minY, y1 = c.maxY + L.height * U;
    c.sphere.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    c.sphere.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2;
    c.sphereDirty = false;
  }

  writeSlot(c, slot) {
    const p = c.slots[slot];
    if (!p) return;
    const hs = p.health / p.maxHealth * NPC_UNIT * PLANT_LOOK.scale;
    const arr = c.mesh.instanceMatrix.array, o = slot * 16;
    arr[o] = hs;
    arr[o + 5] = hs;
    arr[o + 10] = hs;
    arr[o + 12] = p.position.x;
    arr[o + 13] = p.position.y;
    arr[o + 14] = p.position.z;
    arr[o + 15] = 1;
  }

  update(plants) {
    if (!this.cells) return;
    this.time.value = ecosystem.time;
    if (this.fresh) {
      this.fresh = false;
      this.rebuild(plants);
    }
    for (const c of this.cells) {
      if (c.count > c.cap) this.grow(c);
      if (!c.mesh) continue;
      if (c.sphereDirty) this.placeSphere(c);
      const count = c.count;
      if (count !== c.shown) {
        c.shown = count;
        c.mesh.count = count;
        c.mesh.visible = count > 0;
      }
      const dirty = c.dirty;
      if (dirty.length === 0) continue;
      for (let i = 0; i < dirty.length; i++) {
        const slot = dirty[i];
        c.dirtyFlag[slot] = 0;
        if (slot < count) this.writeSlot(c, slot);
      }
      this.uploadDirty(c, dirty, count);
      dirty.length = 0;
    }
  }

  uploadDirty(c, dirty, count) {
    const sorted = this._sortBuf;
    sorted.length = 0;
    for (let i = 0; i < dirty.length; i++) {
      if (dirty[i] < count) sorted.push(dirty[i]);
    }
    if (sorted.length === 0) return;
    sorted.sort((a, b) => a - b);

    const runs = this._runs;
    runs.length = 0;
    let start = sorted[0], prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      const s = sorted[i];
      if (s <= prev + 1) { prev = s; continue; }
      runs.push(start, prev);
      start = s; prev = s;
    }
    runs.push(start, prev);

    // Ranges still here were never drawn, as three skips the upload of an off-screen mesh. Dropping them
    // leaves a new slot at its default matrix, a full-scale plant at the world's origin
    const attr = c.mesh.instanceMatrix, per = 16, pending = attr.updateRanges;
    for (let r = 0; r < runs.length; r += 2) {
      attr.addUpdateRange(runs[r] * per, (runs[r + 1] - runs[r] + 1) * per);
    }
    if (pending.length > this.MAX_RUNS) {
      let lo = Infinity, hi = 0;
      for (const r of pending) {
        lo = Math.min(lo, r.start);
        hi = Math.max(hi, r.start + r.count);
      }
      attr.clearUpdateRanges();
      attr.addUpdateRange(lo, hi - lo);
    }
    attr.needsUpdate = true;
  }
}

export const foodBoxView = {
  _now: [], _m: new THREE.Matrix4(),

  // Rewritten only when the visible crates change
  render() {
    const mesh = foodBoxMesh.mesh;
    if (!mesh) return;
    const now = this._now, shown = foodBoxMesh.shown, r = FOOD_BOX_SIZE * 0.87;
    now.length = 0;
    for (const c of foodBoxes.list) if (npcOnScreen(c.position.x, c.position.y, c.position.z, r)) now.push(c.i);
    let same = !foodBoxes.dirty && now.length === shown.length;
    for (let i = 0; same && i < now.length; i++) same = now[i] === shown[i];
    if (same) return;
    for (let i = 0; i < now.length; i++) {
      const q = foodBoxes.list[now[i]].position;
      mesh.setMatrixAt(i, this._m.makeTranslation(q.x, q.y, q.z));
      shown[i] = now[i];
    }
    shown.length = now.length;
    mesh.count = now.length;
    mesh.instanceMatrix.needsUpdate = true;
    foodBoxes.dirty = false;
    invalidate();
  }
};
export const plantRenderer = new PlantRenderer();
