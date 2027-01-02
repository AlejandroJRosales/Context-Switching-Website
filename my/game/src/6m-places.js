// Shops and clinics people visit, and the food boxes set out near them
import * as THREE from 'three';
import {
  PLACE_KINDS, FLOOR_Y, FOOD_BOX_KINDS, FOOD_BOX_SIZE, FOOD_BOX_SLOTS
} from './1-config.js';
import {
  scene
} from './3-gfx.js';
import {
  collision, shellAt, pointInShell
} from './5-collision.js';
import {
  foodBoxes
} from './5b-food-boxes.js';
import {
  paving
} from './6c-ground-maps.js';
import {
  layers
} from './6b-layers.js';

// `entry` is the building's doorway, which NPCs can reach
export const places = {
  list: [],
  byKind: {},

  build(features) {
    this.list.length = 0;
    this.byKind = {};
    for (const kind of Object.keys(PLACE_KINDS)) this.byKind[kind] = [];
    const seen = new Set();
    for (const p of features.places) {
      const building = shellAt(p.x, p.z);
      // One entry per kind per building, since a node and its outline often both map it
      if (building >= 0) {
        const key = `${p.kind}:${building}`;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      const t = building >= 0 ? collision.shells[building].throat : null;
      const entry = t ? [t[0], t[1]] : null;
      this.list.push({ x: p.x, z: p.z, kind: p.kind, name: p.name || null, building, entry });
      this.byKind[p.kind].push(entry || [p.x, p.z]);
    }
  }
};

// Runs after places.build and buildSidewalks, whose results it needs
export function placeFoodBoxes(city) {
  foodBoxes.clear();
  foodBoxes.outdoorGround = () => {
    const at = outdoorPoint(city);
    return at && [at[0], paving.topAt(at[0], at[1]), at[1]];
  };
  const perShell = new Map();
  for (const p of places.list) {
    if (!FOOD_BOX_KINDS[p.kind]) continue;
    const slots = [];
    const add = (x, z) => {
      const i = shellAt(x, z);
      const floor = i >= 0 && !collision.shells[i].raised ? collision.shells[i].floor + FLOOR_Y : paving.topAt(x, z);
      slots.push([x, floor + FOOD_BOX_SIZE / 2, z]);
    };
    const s = p.building >= 0 ? collision.shells[p.building] : null;
    const t = s ? s.throat : null;
    if (t) {
      // Alternating sides just inside, so the doorway stays clear
      const n0 = perShell.get(p.building) || 0;
      perShell.set(p.building, n0 + FOOD_BOX_SLOTS);
      const dx = t[2] - t[0], dz = t[3] - t[1], L = Math.hypot(dx, dz) || 1;
      const ux = dx / L, uz = dz / L;
      for (let k = 0; k < FOOD_BOX_SLOTS; k++) {
        const n = n0 + k;
        const side = (n % 2 ? -1 : 1) * (1.2 + Math.floor(n / 2) * 0.9);
        const bx = t[2] + ux * 1.4 - uz * side, bz = t[3] + uz * 1.4 + ux * side;
        if (pointInShell(s, bx, bz)) add(bx, bz);
      }
      if (!slots.length && pointInShell(s, t[2] + ux * 0.9, t[3] + uz * 0.9)) add(t[2] + ux * 0.9, t[3] + uz * 0.9);
    }
    // No usable doorway, so use a short row at the mapped point
    if (!slots.length) {
      for (let k = 0; k < FOOD_BOX_SLOTS; k++) add(p.x + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 0.9, p.z);
    }
    foodBoxes.addPlace(p.kind, slots);
  }
  addFoodBoxMesh();
}

function outdoorPoint(city) {
  const b = city.bounds;
  for (let k = 0; k < 20; k++) {
    const q = city.segs.length && Math.random() < 0.8 ? city.sidewalkPoint() : city.anyPoint();
    if (q[0] < b.minX || q[0] > b.maxX || q[1] < b.minZ || q[1] > b.maxZ) continue;
    if (shellAt(q[0], q[1]) >= 0 || city.isWater(q[0], q[1])) continue;
    return q;
  }
  return null;
}

export const foodBoxMesh = { mesh: null, shown: [] };

// Kept in `layers` so clearLayers frees it with the city
function addFoodBoxMesh() {
  if (!foodBoxes.list.length) return;
  const g = new THREE.BoxGeometry(FOOD_BOX_SIZE, FOOD_BOX_SIZE, FOOD_BOX_SIZE);
  const m = new THREE.MeshLambertMaterial({ color: 0x7a5230 });
  const mesh = new THREE.InstancedMesh(g, m, foodBoxes.list.length);
  // foodBoxView culls each crate itself
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  layers.push(mesh);
  foodBoxMesh.mesh = mesh;
  foodBoxMesh.shown.length = 0;
  foodBoxes.dirty = true;
}

export function clearFoodBoxes() {
  foodBoxes.clear();
  foodBoxMesh.mesh = null;
}
