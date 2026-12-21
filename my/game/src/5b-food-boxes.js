// 5b-food-boxes.js: FOOD BOXES, the crates people and the player eat from. Data and rules only, so the sim needs no renderer;
// 6-worlds.js places them and makes their mesh, 8a-render.js draws them (foodBoxView).
// May import: 1-config.js and 2-core.js.
import {
  WATER_SIGHT_CELL, FOOD_BOX_SIZE, FOOD_BOX_REACH, FOOD_BOX_HEIGHT, FOOD_BOX_OUTDOOR_CHANCE
} from './1-config.js';
import {
  SpatialGrid, tools
} from './2-core.js';

export const foodBoxes = {
  list: [],                      // crates: { position: { x, y, z }, kind, spot, slot, i, _k }; spot is null outdoors
  spots: [],                     // one per place: { kind, slots: [[x, y, z]], used: [crate or null] }
  dirty: false,                  // a crate moved since the last render
  sight: null,                   // the crates for vision and contact queries (buildSight, per world)
  outdoorGround: () => null,     // a random outdoor [x, y, z] on the ground, or null; the world that places the boxes sets it

  // One place's crate, outdoors by chance, else in the place's first slot; `slots` are where crates can stand there.
  addPlace(kind, slots) {
    const spot = { kind, slots, used: new Array(slots.length).fill(null) };
    this.spots.push(spot);
    const crate = { position: { x: 0, y: 0, z: 0 }, kind, spot: null, slot: 0, i: this.list.length, _k: -1 };
    if (!this.putOutdoors(crate)) this.put(crate, spot, 0);
    this.list.push(crate);
  },

  // Rolls the outdoor chance; true when the crate was set down outdoors.
  putOutdoors(crate) {
    if (Math.random() >= FOOD_BOX_OUTDOOR_CHANCE) return false;
    const at = this.outdoorGround();
    if (!at) return false;
    crate.position.x = at[0]; crate.position.y = at[1] + FOOD_BOX_SIZE / 2; crate.position.z = at[2];
    crate.spot = null; crate.slot = 0; crate.kind = 'outdoor';
    return true;
  },

  put(crate, spot, slot) {
    const q = spot.slots[slot];
    crate.position.x = q[0]; crate.position.y = q[1]; crate.position.z = q[2];
    crate.spot = spot; crate.slot = slot; crate.kind = spot.kind;
    spot.used[slot] = crate;
  },

  // The crates' sight grid over the ecosystem's span (initialize builds it once the provider is known).
  buildSight(spanX, spanZ) {
    this.sight = new SpatialGrid(spanX, spanZ, WATER_SIGHT_CELL);
    for (const b of this.list) b._k = this.sight.insert(b);
  },

  // The crate (x, z) at height y is touching, or null; `out` is a scratch array.
  touching(out, x, y, z) {
    const grid = this.sight;
    if (!grid || !this.list.length) return null;
    const n = grid.queryInto(out, x, z, FOOD_BOX_REACH);
    for (let i = 0; i < n; i++) {
      const q = out[i].position;
      if (Math.abs(q.y - y) > FOOD_BOX_HEIGHT) continue;
      if (tools.distSq(x, z, q.x, q.z) < FOOD_BOX_REACH * FOOD_BOX_REACH) return out[i];
    }
    return null;
  },

  // Eaten: move the crate outdoors (by chance) or to a free slot at a different place, picked at random.
  eat(crate) {
    const from = crate.spot, fromSlot = crate.slot;
    const grid = this.sight;
    if (grid && crate._k >= 0) grid.remove(crate, crate._k);
    if (this.putOutdoors(crate)) {
      if (from) from.used[fromSlot] = null;
    } else {
      const n = this.spots.length, start = Math.floor(Math.random() * n);
      let to = null, slot = -1;
      for (let j = 0; j < n && !to; j++) {
        const sp = this.spots[(start + j) % n];
        if (sp === from) continue;
        const k = sp.used.indexOf(null);
        if (k >= 0) { to = sp; slot = k; }
      }
      // nowhere else to go (a single place): the crate stays put
      if (to) {
        if (from) from.used[fromSlot] = null;
        this.put(crate, to, slot);
      }
    }
    if (grid) crate._k = grid.insert(crate);
    this.dirty = true;
  },

  clear() {
    this.list.length = 0; this.spots.length = 0;
    this.outdoorGround = () => null;
  }
};
