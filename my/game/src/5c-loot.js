// Items, bodies searched for them and items on the ground, shared by the sim's people and the player
import {
  SURVIVOR_CONFIG, WEAPONS, FOOD_BOX_HEIGHT, FOOD_BOX_REACH
} from './1-config.js';
import {
  tools
} from './2-core.js';

// `own` overrides its food and water
export function makeItem(kind, own = null) {
  const def = SURVIVOR_CONFIG.inventory.items[kind], gun = def.weapon ? WEAPONS[def.weapon] : null;   // null unless a weapon
  return {
    kind, food: def.food ?? 0, water: def.water ?? 0, cures: def.cures ?? [],
    mag: gun ? gun.magazine : 0, reserve: gun ? gun.reserve : 0, ...own
  };
}

export function rollLoot() {
  const items = SURVIVOR_CONFIG.inventory.items;
  let total = 0;
  for (const k in items) total += items[k].loot ?? 0;
  let r = Math.random() * total;
  for (const k in items) {
    const w = items[k].loot ?? 0;
    if (w > 0 && (r -= w) < 0) return makeItem(k);
  }
  return null;
}

// The first search rolls nothing or one item, on top of what the person had collected. Returns the body's own list
export function searchBody(body) {
  if (!body.searched) {
    body.searched = true;
    if (Math.random() >= SURVIVOR_CONFIG.bodyEmptyShare) body.inventory.push(rollLoot());
  }
  return body.inventory;
}
export const hasLoot = body => !body.searched || body.inventory.length > 0;   // true also for a body not searched yet

// { item, x, y, z, from } each, not drawn, where `from` is the body it fell from or null
export const groundItems = {
  list: [],
  put(item, x, y, z, from = null) { this.list.push({ item, x, y, z, from }); },
  // FOOD_BOX_REACH across and FOOD_BOX_HEIGHT up or down
  touching(x, y, z, ok) {
    for (const d of this.list) {
      if (Math.abs(d.y - y) > FOOD_BOX_HEIGHT) continue;
      if (tools.distSq(x, z, d.x, d.z) < FOOD_BOX_REACH * FOOD_BOX_REACH && ok(d.item)) return d;
    }
    return null;
  },
  take(drop) { const i = this.list.indexOf(drop); if (i >= 0) this.list.splice(i, 1); },
  // Null when nothing it dropped is left
  takeFrom(body) {
    const drop = this.list.find(d => d.from === body);
    if (!drop) return null;
    this.take(drop);
    return drop.item;
  },
  clear() { this.list.length = 0; }
};
