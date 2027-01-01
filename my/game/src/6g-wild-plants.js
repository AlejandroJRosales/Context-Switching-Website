import * as THREE from 'three';
import {
  NPC_UNIT, CONFIG, WILD_LOOK
} from './1-config.js';
import {
  bounds, invalidate
} from './2-core.js';
import {
  scene, perf, castStaticShadow
} from './3-gfx.js';
import {
  groundLook
} from './6d-ground-look.js';

export function poleSolid(x, z, r, base, top) {
  const pts = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
  return { pts, ...bounds(pts), base: base - 0.05, top, tags: null };
}

class PebbleRenderer {
  constructor() {
    this.MAX_INSTANCES = 4000;
    this.GEOMETRIES = [
      new THREE.SphereGeometry(1, 6, 4),
      new THREE.SphereGeometry(1, 8, 5),
      new THREE.SphereGeometry(1, 10, 6)
    ];
    this.MATERIALS = [
      new THREE.MeshStandardMaterial({ color: 0x888070, roughness: 0.95, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x706858, roughness: 0.92, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x5a5248, roughness: 0.90, metalness: 0.05 })
    ];
    this.data = [];
    this.meshes = null;

    this._pos = new THREE.Vector3();
    this._pquat = new THREE.Quaternion();
    this._pscale = new THREE.Vector3();
    this._pmat4 = new THREE.Matrix4();
    this._paxis = new THREE.Vector3(0, 1, 0);
  }

  init() {
    this.dispose();
    this.meshes = this.GEOMETRIES.map((geo, i) => {
      const mesh = new THREE.InstancedMesh(geo, this.MATERIALS[i], this.MAX_INSTANCES);
      castStaticShadow(mesh).receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
  }

  reset() { this.dispose(); }
  dispose() {
    if (!this.meshes) return;
    for (const mesh of this.meshes) { scene.remove(mesh); mesh.dispose(); }
    this.meshes = null;
    this.data = [];
  }

  place(pick, heightAt) {
    this.data = [];
    const count = Math.floor(60 * Math.log1p(CONFIG.scale));
    for (let i = 0; i < count && this.data.length < this.MAX_INSTANCES; i++) {
      const c = pick();
      if (!c) continue;
      const [cx, cz] = c;
      const clusterSize = Math.random() < 0.6 ? Math.floor(Math.random() * 4) + 2 : 1;
      for (let j = 0; j < clusterSize && this.data.length < this.MAX_INSTANCES; j++) {
        const spread = clusterSize > 1 ? 30 * NPC_UNIT : 0;
        const px = cx + (Math.random() - 0.5) * spread;
        const pz = cz + (Math.random() - 0.5) * spread;
        const radius = (2 + Math.random() * 10) * NPC_UNIT;
        const squashY = 0.5 + Math.random() * 0.5;
        const rotY = Math.random() * Math.PI * 2;
        this.data.push({ x: px, z: pz, radius, squashY, rotY });
      }
    }
    this.update(heightAt);
  }

  update(heightAt) {
    if (!this.meshes) return;
    const counts = [0, 0, 0];
    for (const p of this.data) {
      const tier = p.radius < 5 * NPC_UNIT ? 0 : p.radius < 9 * NPC_UNIT ? 1 : 2;
      const idx = counts[tier];
      const groundY = heightAt(p.x, p.z);
      this._pos.set(p.x, groundY + p.radius * p.squashY * 0.5, p.z);
      this._pquat.setFromAxisAngle(this._paxis, p.rotY);
      this._pscale.set(p.radius, p.radius * p.squashY, p.radius);
      this._pmat4.compose(this._pos, this._pquat, this._pscale);
      this.meshes[tier].setMatrixAt(idx, this._pmat4);
      counts[tier]++;
    }
    for (let i = 0; i < 3; i++) perf.instances(this.meshes[i], counts[i]);
    invalidate();
  }
}
export const pebbles = new PebbleRenderer();
// [radius, base, top, part] per cone, with part 0 the trunk
export const PINE_CONES = [[0.07, 0.0, 0.3, 0], [0.36, 0.15, 0.72, 1], [0.25, 0.45, 1.0, 1]];

function pineGeometry(seg = 7) {
  const pos = [], nrm = [], part = [];
  for (const [r, y0, y1, p] of PINE_CONES) {
    const h = y1 - y0, side = a => { const v = new THREE.Vector3(Math.cos(a) * h, r, Math.sin(a) * h).normalize(); return [v.x, v.y, v.z]; };
    for (let s = 0; s < seg; s++) {
      const a0 = s / seg * Math.PI * 2, a1 = (s + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
      pos.push(Math.cos(a1) * r, y0, Math.sin(a1) * r, Math.cos(a0) * r, y0, Math.sin(a0) * r, 0, y1, 0);
      nrm.push(...side(a1), ...side(a0), ...side(am));
      part.push(p, p, p);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

// Shared by the wild pines and the city's trees, so both shade alike
export const treeLook = {
  // `rise` is a start and span per tree, placing this piece within the whole tree
  setAttributes(geometry, part, tints, rise) {
    const parts = typeof part === 'number' ? new Float32Array(geometry.attributes.position.count).fill(part) : part;
    geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
    geometry.setAttribute('aTint', tints);
    geometry.setAttribute('aRise', new THREE.InstancedBufferAttribute(rise, 2));
  },

  // `foliage` is 'needles' or 'leaves', naming its dark and light colours in WILD_LOOK
  material(foliage) {
    const C = WILD_LOOK.colors, S = WILD_LOOK.treeShade, color = c => groundLook.glsl(c), num = x => x.toFixed(3);
    const mat = groundLook.apply(new THREE.MeshLambertMaterial(), groundLook.TREE);
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      const varyings = 'varying float vTreePart, vTreeTint, vTreeRise;\n';
      sh.vertexShader = 'attribute float aPart, aTint;\nattribute vec2 aRise;\n' + varyings + sh.vertexShader.replace(
        '#include <begin_vertex>', `#include <begin_vertex>
  vTreePart = aPart; vTreeTint = aTint; vTreeRise = aRise.x + aRise.y * position.y;`);
      sh.fragmentShader = varyings + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = mix(${color(C.trunk)}, mix(${color(C[foliage + 'Dark'])}, ${color(C[foliage + 'Light'])}, vTreeTint), vTreePart)
    * (${num(S.mottle[0])} + ${num(S.mottle[1])} * lookNoise(vLookW.xz * 2.0 + vLookW.y));`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= mix(${num(S.foot)}, 1.0, vTreeRise);`);
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + '|tree' + foliage;
    return mat;
  }
};

export function buildPines(list) {
  const g = pineGeometry();
  treeLook.setAttributes(g, g.attributes.aPart.array, new THREE.InstancedBufferAttribute(new Float32Array(list.map(t => t.tint)), 1),
    new Float32Array(list.flatMap(() => [0, 1])));
  const mesh = new THREE.InstancedMesh(g, treeLook.material('needles'), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  // The tint doubles as the turn, so the pines' flat sides never line up
  list.forEach((t, i) => mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.tint * 2 * Math.PI),
    sc.setScalar(t.size))));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  castStaticShadow(mesh).receiveShadow = true;
  return mesh;
}