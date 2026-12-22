// Draws nothing, and reaches the gun view and HUD through gamePorts
import * as THREE from 'three';
import {
  ICONS, SURVIVOR_CONFIG, RULE_PEOPLE, FOOD_BOX_HEIGHT, FOOD_BOX_REACH, HUMAN_KIND_ID, NPC_GENE_START, NPC_FIGHT_MOVES,
  HUNTS_MASK, NIGHT_PREY_MASK, ZOMBIES, DIET_WATER_SHARE, WEAPONS, OBSERVER_WEAPON, CHEAT_GUN, BULLET_AIM_M, GRAVITY,
  EYE_HEIGHT, HEAD_CLEAR, HUMAN_GAIT_JUMP, PLAYER_RADIUS, NPC_RADIUS, NPC_ATTACK_COOLDOWN_S, CARRION_MASK,
  HUMAN_TYPE_ID, playerPlantFood
} from './1-config.js';
import {
  tools, sound
} from './2-core.js';
import {
  camera
} from './3-gfx-io.js';
import {
  isWaterAt
} from './4-provider.js';
import {
  occ
} from './5-collision.js';
import {
  foodBoxes
} from './5b-food-boxes.js';
import {
  shelters
} from './6-worlds.js';
import {
  ecosystem, startFightMove, conditionShare, regenStep, simSky, Ecosystem
} from './7b-sim.js';
import {
  plantRenderer
} from './8a-render.js';
import {
  play, player, bodyYaw, physique, stance
} from './8b-player-state.js';
import {
  petting, cat
} from './8d-cat.js';

// `consumed` empties the slot
export const SURVIVOR_ACTIONS = {
  open: { verb: 'Open', consumed: false, run(g, slot) { g.takeItem(g.rollLoot(), slot); } },
  eat: { verb: 'Eat', past: 'Ate', consumed: true, run(g, slot, item) { g.eat(Math.min(item.food, g.foodNeed)); } },
  drink: { verb: 'Drink', past: 'Drank', consumed: true, run(g, slot, item) { g.drink(item.water); } },
  treat: { verb: 'Use', past: 'Used', consumed: true, run(g, slot, item) { g.cure(item.cures); } },
  // Back in the slot when it is already in hand
  equip: { verb: 'Equip', consumed: false, run(g, slot, item) { if (g.weapon === item && gamePorts.gun.drawDir >= 0) gamePorts.gun.holster(); else gamePorts.gun.draw(item); } }
};

// The first in reach wins, so the order is a priority. run() acts on press, or each tick for `hold`
export const SURVIVOR_FIELD_ACTIONS = {
  collect: {
    label: 'Collect',
    icon: ICONS.harvest,
    squat: true,
    find: (g, x, feet, z) => g.inventory.includes(null) ? foodBoxes.touching(g._qb, x, feet, z) : null,
    run: (g, crate) => g.collect(crate)
  },
  // The same reach as a box
  pickup: {
    label: 'Collect',
    icon: ICONS.harvest,
    squat: true,
    find: (g, x, feet, z) => groundItems.touching(x, feet, z, it => g.canTake(it)),
    run: (g, drop) => g.pickUp(drop)
  },
  harvest: {
    label: 'Harvest',
    icon: ICONS.harvest,
    squat: true,
    find: (g, x, feet, z) => g.inventory.includes(null) ? g.plantInReach(x, feet, z) : null,
    run: (g, plant) => g.harvest(plant)
  },
  carcass: {
    label: 'Harvest',
    icon: ICONS.harvest,
    squat: true,
    find: (g, x, feet, z) => g.inventory.includes(null) ? g.carcassInReach(x, feet, z) : null,
    run: (g, body) => g.butcher(body)
  },
  // Searched once, for nothing or one item
  loot: {
    label: 'Loot',
    icon: ICONS.harvest,
    squat: true,
    find: (g, x, feet, z) => { const b = g.lootableInReach(x, feet, z); return b && g.canLoot() ? b : null; },
    run: (g, body) => g.loot(body)
  },
  drink: {
    label: 'Drink',
    hold: true,
    find: (g, x, feet, z) => g.atWater(x, z) ? true : null,
    run: (g, target, dt) => g.drink(SURVIVOR_CONFIG.needs.drinkPerS * dt)
  },
  // Last, so a plant, box or water by the cat keeps the button
  pet: {
    label: 'Pet',
    find: (g, x, feet, z) => petting.canPet() && g.catInReach(x, feet, z) ? cat : null,
    run: () => petting.start()
  }
};
// The inventory kind of the gun armed rule people carry
const RULE_GUN_KIND = Object.keys(SURVIVOR_CONFIG.inventory.items).find(k => SURVIVOR_CONFIG.inventory.items[k].weapon === RULE_PEOPLE.weapon);
// Each count is nextShare as likely as the count below it
function rollLootRounds() {
  const { max, nextShare } = RULE_PEOPLE.lootRounds;
  let total = 0;
  for (let n = 1; n <= max; n++) total += nextShare ** (n - 1);
  let roll = Math.random() * total;
  for (let n = 1; n <= max; n++) { roll -= nextShare ** (n - 1); if (roll < 0) return n; }
  return max;
}

function cabinAt(x, y, z) {
  for (const c of shelters.list) {
    const qx = x - c.cx, qz = z - c.cz;
    const lx = qx * c.cosR - qz * c.sinR, lz = qx * c.sinR + qz * c.cosR;
    if (Math.abs(lx) < c.inHalfX && Math.abs(lz) < c.inHalfZ && y >= c.floorY - 0.5 && y < c.ceilY) return true;
  }
  return false;
}

// Each world's sim clock starts at 0, so game.reset puts these back, since a stale stamp blocks the gun or fists
const GAME_CLOCKS = { nextShotAt: 0, reloadUntil: -1, turnAt: Infinity };   // -1 is no reload under way, Infinity is uninfected
const AVATAR_CLOCKS = { nextAttackAt: 0, moveAt: -Infinity, fightFrom: 0, fightUntil: 0, downAt: -Infinity, downUntil: 0 };

// { item, x, y, z } each, not drawn
export const groundItems = {
  list: [],
  put(item, x, y, z) { this.list.push({ item, x, y, z }); },
  // FOOD_BOX_REACH across and FOOD_BOX_HEIGHT up or down
  touching(x, y, z, ok) {
    for (const d of this.list) {
      if (Math.abs(d.y - y) > FOOD_BOX_HEIGHT) continue;
      if (tools.distSq(x, z, d.x, d.z) < FOOD_BOX_REACH * FOOD_BOX_REACH && ok(d.item)) return d;
    }
    return null;
  },
  // The gun leaves the body, so looting it draws like an unarmed one
  dropGunOf(body) {
    if (body.gun === null) return;
    if (game.on) {
      const rounds = rollLootRounds(), mag = Math.min(rounds, body.gun.magazine);
      this.put(game.makeItem(RULE_GUN_KIND, { mag, reserve: rounds - mag }), body.position.x, body.position.y, body.position.z);
    }
    body.gun = null;
  },
  take(drop) { const i = this.list.indexOf(drop); if (i >= 0) this.list.splice(i, 1); },
  clear() { this.list.length = 0; }
};

ecosystem.onCorpse = body => groundItems.dropGunOf(body);

const lootedBodies = new WeakSet();   // a body is never reused, so none are cleared

// Filled at load by the files above, which this one may not import
export const gamePorts = {
  gun: null,   // gunView in 8f-view.js
  hud: null    // survivorHud in 8h-survivor-hud.js
};

export const game = {
  on: false,
  dead: false,
  health: SURVIVOR_CONFIG.maxHealth,
  foodNeed: 0,
  waterNeed: 0,
  sheltered: false,       // in the car or a cabin, where nothing hurts the player
  fieldHeld: null,
  inventory: new Array(SURVIVOR_CONFIG.inventory.keys.length).fill(null),
  injuries: new Set(),
  run: null,              // hours, eaten and cause
  _lastHour: null,
  _q: [], _qp: [], _qb: [], _qBump: [],
  _bumpX: NaN, _bumpZ: NaN,   // at the last bumpAnimals, for velocity
  menuSlot: -1,           // -1 for none
  deathFall: true,        // true lets the body go down at death, set by main's applyCollision
  // An item with `mag` and `reserve` rounds, or null
  weapon: null,
  weaponChoice: false,    // Observer's Weapon chip, carried into Survivor
  observerGun: null,      // kept with its rounds while the chip is on
  immune: false,          // the Immunity cheat, kept across runs until turned off
  ...GAME_CLOCKS,
  _aimFrom: new THREE.Vector3(), _aimDir: new THREE.Vector3(),

  avatar: {
    type: 'player', kindId: HUMAN_KIND_ID, alive: false, prey: false, position: new THREE.Vector3(),
    strength: NPC_GENE_START.strength,   // the player has no genes, so a founder's
    startHealth: SURVIVOR_CONFIG.maxHealth, maxHealth: SURVIVOR_CONFIG.maxHealth,   // a bullet's damage is a share of startHealth
    ...AVATAR_CLOCKS,
    playing: null, moveSide: 1,
    // As an animal's, so the same knockdown code runs on it
    downYaw: 0, downDV: 0,
    isDown(now) { return now < this.downUntil; },
    get corpse() { return game.on && game.dead; },   // a dead Survivor player, for looters
    // Knockable in either mode, but not in the car or a cabin
    knockable() { return play.active && !game.sheltered && !game.dead; },
    braced() { return player.grounded || player.swimming; },          // no hold mid-jump or falling
    get facingAngle() { return bodyYaw(); },
    get health() { return game.health; },
    get look() { return physique.look; },
    strike() { startFightMove(this, NPC_FIGHT_MOVES.human, ecosystem.time); },
    bodyHeightM() { return physique.heightM(); },
    bodyMassKg() { return physique.massKg(); },
    fightMassKg() { return physique.fightMassKg(); },
    condition() { return conditionShare(game.health, SURVIVOR_CONFIG.maxHealth, game.foodNeed, game.waterNeed); },
    // Animal `tid` flees the player
    isThreatTo(tid) { return this.alive && (HUNTS_MASK[HUMAN_KIND_ID] & (1 << tid)) !== 0 && !this.isPreyFor(tid); },
    // Animal `tid` hunts the player at night
    isPreyFor(tid) { return this.alive && this.prey && (NIGHT_PREY_MASK[tid] & (1 << HUMAN_KIND_ID)) !== 0; },
    // Zombies hunt the player by day and night
    isFoodFor(foodId) { return this.alive && foodId === HUMAN_KIND_ID; },
    // Once per run, which ends ZOMBIES.turnS later in game.update
    infect(now) {
      if (!game.on || game.sheltered || game.dead || game.turnAt !== Infinity) return;
      game.turnAt = now + ZOMBIES.turnS;
    },
    // Health only in Survivor, and `feeds` is false for bump impacts
    takeHit(attacker, damage, feeds = true) {
      if (!game.on || game.sheltered || game.dead) return;
      game.hurt(damage, attacker.kind);   // causes is keyed by kind
      if (game.dead && feeds) attacker.feedOn(this);
      else game.rollInjuries(damage);
    },
    feedOn(victim) {
      if (!game.on) return;   // the player eats only in Survivor, though an Observer punch can kill
      game.eat(victim.startHealth);
      game.tally(victim.type);
    }
  },

  // In Observer the player's bumps, car hits and punches cost health only with this on
  animalDamage: false,
  playerHurtsAnimals() { return this.on || this.animalDamage; },
  carTakesDamage() { return this.on; },

  reset() {
    this.dead = false;
    this.health = SURVIVOR_CONFIG.maxHealth;
    this.foodNeed = 0;
    this.waterNeed = 0;
    if (this.on) this.equip(null);   // Survivor's gun was a slot's, and Observer's chip keeps its own
    this.inventory.fill(null);
    groundItems.clear();
    if (this.on) this.applyWeaponChoice();   // a new run starts with the chosen gun
    else this.slotObserverGun();
    this.injuries.clear();
    this.fieldHeld = null;
    this.menuSlot = -1;
    this.run = { hours: 0, eaten: {}, cause: null };
    this._lastHour = null;
    Object.assign(this, GAME_CLOCKS);
    Object.assign(this.avatar, AVATAR_CLOCKS);
    gamePorts.hud.showPanel();
    gamePorts.hud.draw();
  },

  // `cause` names it for the run summary
  hurt(amount, cause) {
    if (amount <= 0 || this.dead || this.immune) return;
    this.health = Math.max(0, this.health - amount);
    gamePorts.hud.flash(amount);
    if (this.health <= 0) this.die(cause);
    gamePorts.hud.draw();
  },

  heal(amount) {
    if (amount <= 0 || this.dead) return;
    this.health = Math.min(SURVIVOR_CONFIG.maxHealth, this.health + amount);
  },

  // The animals' rule at the player's drink rate
  regen(dt) { regenStep(this, SURVIVOR_CONFIG.maxHealth, 100, SURVIVOR_CONFIG.needs.drinkPerS / 100, dt); },

  eat(food) {
    const N = SURVIVOR_CONFIG.needs;
    this.foodNeed = Math.max(0, this.foodNeed - food);
    this.waterNeed = Math.max(0, this.waterNeed - food * DIET_WATER_SHARE * N.waterPerS / N.foodPerS);
  },

  drink(water) { this.waterNeed = Math.max(0, this.waterNeed - water); },

  // Sure at sureDamageShare of maxHealth or more, else with chanceBelowSure
  rollInjuries(damage) {
    const all = SURVIVOR_CONFIG.injuries;
    for (const id in all) {
      const d = all[id], sure = damage >= d.sureDamageShare * SURVIVOR_CONFIG.maxHealth;   // true always injures, false rolls chanceBelowSure
      if (!this.injuries.has(id) && (sure || Math.random() < d.chanceBelowSure)) this.injuries.add(id);
    }
    gamePorts.hud.draw();
  },

  cure(ids) { for (const id of ids) this.injuries.delete(id); },

  canRun() {
    if (!this.on) return true;
    for (const id of this.injuries) if (SURVIVOR_CONFIG.injuries[id].noRun) return false;
    return true;
  },

  tally(kind) { this.run.eaten[kind] = (this.run.eaten[kind] || 0) + 1; },

  // `own` overrides its food and water
  makeItem(kind, own = null) {
    const def = SURVIVOR_CONFIG.inventory.items[kind], gun = def.weapon ? WEAPONS[def.weapon] : null;   // null unless a weapon
    return {
      kind, food: def.food ?? 0, water: def.water ?? 0, cures: def.cures ?? [],
      mag: gun ? gun.magazine : 0, reserve: gun ? gun.reserve : 0, ...own
    };
  },

  // At once, since gamePorts.gun.draw is what animates. A magazine change in progress stops
  equip(item, drawn = true) {
    this.weapon = item;
    this.reloadUntil = -1;
    gamePorts.gun.settle(drawn && item !== null);
    gamePorts.hud.draw();
  },

  // Survivor loses nothing when the choice goes off. Only the chip's own change animates
  chooseWeapon(on) { this.weaponChoice = on; this.applyWeaponChoice(true); },
  applyWeaponChoice(animate = false) {
    if (!this.on) {
      if (!this.weaponChoice) this.observerGun = null;
      const gun = this.carriedGun();
      this.slotObserverGun();
      if (player.inCar) { gamePorts.gun.carGun = gun; return; }
      if (!animate) this.equip(gun);
      else if (gun) gamePorts.gun.draw(gun);
      else gamePorts.gun.holster();
      return;
    }
    this.inventory.forEach((item, i) => { if (item === this.observerGun) this.inventory[i] = null; });   // Observer's gun stays behind
    if (this.weapon !== null && !this.inventory.includes(this.weapon)) this.equip(null);
    if (!this.carriedGun()) this.giveStartGun();   // Survivor always starts armed
    const gun = this.carriedGun();
    if (this.weaponChoice && gun) this.equip(gun);
  },

  // Slotted so the item panel shows it and its slot menu draws or holsters it
  slotObserverGun() {
    this.inventory.fill(null);
    this.inventory[0] = this.carriedGun();
    this.menuSlot = -1;
    gamePorts.hud.showPanel();
    gamePorts.hud.draw();
  },

  giveStartGun() {
    const S = SURVIVOR_CONFIG.startGun, free = this.inventory.indexOf(null);
    if (free < 0) return;
    const gun = WEAPONS[SURVIVOR_CONFIG.inventory.items[S.item].weapon];
    this.inventory[free] = this.makeItem(S.item, { mag: gun.magazine, reserve: gun.magazine * S.spareMags });
  },

  // Survivor's first inventory gun, or Observer's chosen one
  carriedGun() {
    if (this.on) return this.inventory.find(it => it !== null && SURVIVOR_CONFIG.inventory.items[it.kind].weapon) ?? null;
    if (!this.weaponChoice) return null;
    return this.observerGun ??= this.makeItem(OBSERVER_WEAPON.item, { reserve: OBSERVER_WEAPON.reserve });
  },

  // Returns false with no gun and no free slot
  armCheat() {
    let gun = this.carriedGun();
    if (!gun && this.on) {
      const free = this.inventory.indexOf(null);
      if (free >= 0) gun = this.inventory[free] = this.makeItem(CHEAT_GUN.item);
    }
    if (!gun) return false;
    gun.mag = this.gunOf(gun).magazine;
    gun.reserve = CHEAT_GUN.reserve;
    if (player.inCar) gamePorts.gun.carGun = gun;
    else gamePorts.gun.draw(gun);
    gamePorts.hud.draw();
    return true;
  },

  gunOf(item) { return WEAPONS[SURVIVOR_CONFIG.inventory.items[item.kind].weapon]; },

  startReload(w, gun, now) { if (w.reserve > 0 && w.mag < gun.magazine) this.reloadUntil = now + gun.reloadS; },
  finishReload(w, gun) {
    const n = Math.min(gun.magazine - w.mag, w.reserve);
    w.mag += n; w.reserve -= n;
    this.reloadUntil = -1;
  },
  // Checked each frame and before a shot, so the rounds land as the reload ring fills, not at the next tap
  settleReload(now) {
    if (this.reloadUntil < 0) return false;
    if (now < this.reloadUntil) return true;
    this.finishReload(this.weapon, this.gunOf(this.weapon));
    return false;
  },
  // -1 with none under way. The reload ring and the reload animation both run on it
  reloadShare(now) {
    if (this.reloadUntil < 0 || this.weapon === null) return -1;
    const reloadAnimS = this.gunOf(this.weapon).reloadS;   // the gun's reload time, so the animation ends with it
    return Math.max(0, Math.min(1, 1 - (this.reloadUntil - now) / reloadAnimS));
  },

  // The bullet leaves the eye toward what the crosshair covers
  fire() {
    const w = this.weapon;
    if (!w || !gamePorts.gun.ready || !play.active || this.dead || !ecosystem.ready) return;
    const gun = this.gunOf(w), now = ecosystem.time;
    if (this.settleReload(now)) return;
    if (now < this.nextShotAt) return;
    if (w.mag <= 0) { this.startReload(w, gun, now); return; }
    w.mag--;
    this.nextShotAt = now + gun.shotS;
    // The first thing on the camera's ray, at most BULLET_AIM_M away
    const from = camera.getWorldPosition(this._aimFrom), dir = camera.getWorldDirection(this._aimDir);
    const hit = ecosystem.projectiles.cast(from.x, from.y, from.z,
      from.x + dir.x * BULLET_AIM_M, from.y + dir.y * BULLET_AIM_M, from.z + dir.z * BULLET_AIM_M, undefined, this.avatar);
    const reach = Math.min(1, hit.t) * BULLET_AIM_M;
    const ex = player.pos.x, ey = player.pos.y - player.crouchY, ez = player.pos.z;
    let dx = from.x + dir.x * reach - ex, dy = from.y + dir.y * reach - ey, dz = from.z + dir.z * reach - ez;
    const len = Math.hypot(dx, dy, dz);
    // An aim point at or behind the eye (something between camera and body), so shoot straight along the view
    if (len < 1e-3 || dx * dir.x + dy * dir.y + dz * dir.z <= 0) { dx = dir.x; dy = dir.y; dz = dir.z; }
    else { dx /= len; dy /= len; dz /= len; }
    if (dx !== 0 || dz !== 0) player.heading = Math.atan2(-dx, -dz);   // the body faces the shot
    this.placeAvatar();
    ecosystem.projectiles.fire(this.avatar, ex, ey, ez, dx, dy, dz, gun, this.playerHurtsAnimals());
    sound.emit('gunshot', ex, ey, ez, this.avatar);
    gamePorts.gun.kick();
    if (w.mag === 0) this.startReload(w, gun, now);
  },

  // An armed person aimed at shoots back, an unarmed one flees
  aimAtPeople() {
    const from = camera.getWorldPosition(this._aimFrom), dir = camera.getWorldDirection(this._aimDir), R = RULE_PEOPLE.rangeM;
    const reach = R + from.distanceTo(player.pos);   // a third-person camera sits behind the player
    const b = ecosystem.projectiles.cast(from.x, from.y, from.z, from.x + dir.x * reach, from.y + dir.y * reach, from.z + dir.z * reach,
      undefined, this.avatar).body;
    if (!b || b === this.avatar || !b.alive || b.type !== 'human') return;   // a corpse is not told
    const p = player.pos;
    if (Math.hypot(b.position.x - p.x, b.position.z - p.z) > R || !b.inSight(p.x, p.y, p.z)) return;
    b.aimedAtBy(this.avatar, ecosystem.time);
  },

  craftable() {
    for (const r of SURVIVOR_CONFIG.craft.recipes) {
      const slots = [];
      for (const kind of r.uses) {
        const i = this.inventory.findIndex((it, j) => it !== null && it.kind === kind && !slots.includes(j));
        if (i < 0) break;
        slots.push(i);
      }
      if (slots.length === r.uses.length) return { recipe: r, slots };
    }
    return null;
  },

  craft() {
    if (!this.on || this.dead) return;
    const c = this.craftable();
    if (!c) return;
    for (const i of c.slots) this.inventory[i] = null;
    this.inventory[Math.min(...c.slots)] = this.makeItem(c.recipe.makes);
    gamePorts.hud.draw();
  },

  rollLoot() {
    const items = SURVIVOR_CONFIG.inventory.items;
    let total = 0;
    for (const k in items) total += items[k].loot ?? 0;
    let r = Math.random() * total;
    for (const k in items) {
      const w = items[k].loot ?? 0;
      if (w > 0 && (r -= w) < 0) return this.makeItem(k);
    }
    return null;
  },

  // From the drop height v^2 / 2g, so a teleport never counts as a fall
  land(impactSpeed) {
    if (!this.on || !play.active || this.dead) return;
    const F = SURVIVOR_CONFIG.fall;
    const dropHeight = impactSpeed * impactSpeed / (2 * GRAVITY);
    if (dropHeight <= F.safeM) return;
    const damage = (dropHeight - F.safeM) * F.damagePerM;
    this.hurt(damage, 'fall');
    if (!this.dead) this.rollInjuries(damage);
  },

  update(dt) {
    const av = this.avatar;
    // Checked in both modes, since knockdowns reach the player in Observer
    const px = player.pos.x, pz = player.pos.z;
    const feet = this.placeAvatar();
    this.sheltered = player.inCar || cabinAt(px, feet, pz);
    av.alive = this.on && play.active && !this.dead;
    if (!av.alive) { av.prey = false; return; }
    const N = SURVIVOR_CONFIG.needs, R = SURVIVOR_CONFIG.reach;
    av.prey = ecosystem.night && !this.sheltered;

    const hour = simSky.hour;
    if (this._lastHour !== null) this.run.hours += (hour - this._lastHour + 24) % 24;
    this._lastHour = hour;

    if (this.immune) { this.health = SURVIVOR_CONFIG.maxHealth; this.waterNeed = 0; }
    const cost = player.running ? N.sprintCost : 1;
    this.foodNeed = Math.min(100, this.foodNeed + N.foodPerS * cost * dt);
    this.waterNeed = Math.min(100, this.waterNeed + N.waterPerS * cost * dt);
    if (this.foodNeed >= 100) this.hurt(N.starvingPerS * dt, 'starving');
    if (this.waterNeed >= 100) this.hurt(N.parchedPerS * dt, 'parched');
    if (this.dead) return;
    if (ecosystem.time >= this.turnAt) { this.die('turned'); gamePorts.hud.draw(); return; }
    this.regen(dt);

    if (gamePorts.gun.aiming) this.aimAtPeople();
    // Drink, harvest and collect use the action button, so contact only fights
    if (!player.inCar) {
      this.touchAnimals(px, pz, R);
      if (this.dead) return;
      if (this.fieldHeld !== null) this.holdField(dt);
    }
    gamePorts.hud.draw();
  },

  placeAvatar() {
    const feet = player.pos.y - EYE_HEIGHT;
    this.avatar.position.set(player.pos.x, feet + (EYE_HEIGHT + HEAD_CLEAR) / 2, player.pos.z);
    return feet;
  },

  // The animal is moved out and the player is not. Both take the same push, so the lighter or weaker body falls first
  bumpAnimals(px, pz, dt, R) {
    const av = this.avatar, now = ecosystem.time, playerKg = av.bodyMassKg();
    const hurts = this.playerHurtsAnimals();   // true means impacts cost health, false means push only
    const mx = px - this._bumpX, mz = pz - this._bumpZ, moved = Math.hypot(mx, mz);
    const still = !(moved < HUMAN_GAIT_JUMP) || !(dt > 0);   // no velocity on a first call, a teleport or no time
    const pvx = still ? 0 : mx / dt, pvz = still ? 0 : mz / dt;
    this._bumpX = px; this._bumpZ = pz;
    const touch = PLAYER_RADIUS + NPC_RADIUS;
    const n = ecosystem.animalGrid.queryInto(this._qBump, px, pz, touch + Math.sqrt(ecosystem.drift2));
    for (let i = 0; i < n; i++) {
      const d = this._qBump[i];
      if (!d.alive || Math.abs(d.position.y - av.position.y) > R.height) continue;
      const dx = d.position.x - px, dz = d.position.z - pz, d2 = dx * dx + dz * dz;
      if (d2 >= touch * touch) continue;
      const dist = Math.sqrt(d2), nx = dist > 1e-6 ? dx / dist : Math.sin(d.heading), nz = dist > 1e-6 ? dz / dist : Math.cos(d.heading);
      const ox = ecosystem.fitX(px + nx * touch), oz = ecosystem.fitZ(pz + nz * touch);
      if (!occ.blockedAt(ox, oz)) ecosystem.shove(d, ox, oz);
      if (!ecosystem.freshContact(d)) continue;   // still touching, so moving together with no new impact
      const playerClosing = pvx * nx + pvz * nz;          // m/s into the animal
      const animalClosing = -d.speedAlong(nx, nz, now);   // m/s it moves into the player
      const closing = playerClosing + animalClosing;
      if (closing <= 0) continue;
      const hit = Ecosystem.impact(playerKg, d.bodyMassKg(), closing);   // same push and damage on both
      const damage = hurts ? hit.damage : 0;
      ecosystem.applyHit(d, av, damage, hit.pushN, false);
      ecosystem.applyHit(av, d, damage, hit.pushN, false);
    }
  },

  // Prey that cannot fight back is eaten on touch, and zombies strike unanswered
  touchAnimals(px, pz, R) {
    const av = this.avatar, now = ecosystem.time;
    const n = ecosystem.animalGrid.queryInto(this._q, px, pz, R.radius);
    for (let i = 0; i < n; i++) {
      const d = this._q[i];
      if (!d.alive) continue;
      const playerHunts = (HUNTS_MASK[HUMAN_KIND_ID] & (1 << d.kindId)) !== 0;   // true means the player strikes it on touch
      const huntsPlayer = (HUNTS_MASK[d.kindId] & (1 << HUMAN_KIND_ID)) !== 0;   // true means it strikes the player on touch
      if (!playerHunts && !huntsPlayer) continue;
      if (Math.abs(d.position.y - av.position.y) > R.height) continue;
      if (tools.distSq(px, pz, d.position.x, d.position.z) > R.radius * R.radius) continue;
      if (!huntsPlayer) {
        d.alive = false;
        av.feedOn(d);
        continue;
      }
      if (playerHunts && av.nextAttackAt <= now && !av.isDown(now)) {   // a downed player does not hit back
        av.strike(d);
        ecosystem.fightHit(av, d);
        av.nextAttackAt = now + NPC_ATTACK_COOLDOWN_S;
      }
      if (d.alive && !d.isDown(now) && d.nextAttackAt <= now) {   // a downed animal does not hit back
        ecosystem.contactHit(d, av);
        if (this.dead) return;
      }
    }
  },

  // The nearest animal ahead, people included, once per cooldown
  punch() {
    const av = this.avatar, now = ecosystem.time;
    av.strike();
    if (!play.active || this.dead || !this.playerHurtsAnimals() || this.sheltered || av.nextAttackAt > now) return;
    const P = SURVIVOR_CONFIG.punch, R = SURVIVOR_CONFIG.reach;
    const px = player.pos.x, pz = player.pos.z;
    const fx = -Math.sin(player.heading), fz = -Math.cos(player.heading);
    const n = ecosystem.animalGrid.queryInto(this._q, px, pz, P.reachM);
    let target = null, best = P.reachM * P.reachM;
    for (let i = 0; i < n; i++) {
      const d = this._q[i];
      if (!d.alive || Math.abs(d.position.y - av.position.y) > R.height) continue;
      const dx = d.position.x - px, dz = d.position.z - pz, d2 = dx * dx + dz * dz;
      if (d2 > best || dx * fx + dz * fz < P.coneCos * Math.sqrt(d2)) continue;
      best = d2;
      target = d;
    }
    if (!target) return;
    av.nextAttackAt = now + NPC_ATTACK_COOLDOWN_S;
    ecosystem.fightHit(av, target);   // every animal alike, by the player's strength
  },

  fieldAction() {
    if (!this.on || this.dead || !play.active || player.inCar || player.flying || !ecosystem.ready) return null;
    const px = player.pos.x, pz = player.pos.z, feet = player.pos.y - EYE_HEIGHT;
    for (const id in SURVIVOR_FIELD_ACTIONS) {
      const target = SURVIVOR_FIELD_ACTIONS[id].find(this, px, feet, pz);
      if (target !== null) return { id, target };
    }
    return null;
  },

  pressField() {
    const a = this.fieldAction();
    if (!a) return;
    const def = SURVIVOR_FIELD_ACTIONS[a.id];
    if (def.hold) { this.fieldHeld = a.id; return; }
    def.run(this, a.target);
    if (def.squat) stance.squat(SURVIVOR_CONFIG.squatS);
    gamePorts.hud.draw();
  },

  releaseField() { this.fieldHeld = null; },

  holdField(dt) {
    const a = this.fieldAction();
    if (a && a.id === this.fieldHeld) SURVIVOR_FIELD_ACTIONS[a.id].run(this, a.target, dt);
  },

  plantInReach(px, feet, pz) {
    const R = SURVIVOR_CONFIG.reach;
    const np = ecosystem.plantGrid.queryInto(this._qp, px, pz, R.radius);
    let best = null, bestD2 = R.radius * R.radius;
    for (let i = 0; i < np; i++) {
      const p = this._qp[i];
      if (!p.alive || Math.abs(p.position.y - feet) > R.height) continue;
      const d2 = tools.distSq(px, pz, p.position.x, p.position.z);
      if (d2 <= bestD2) { bestD2 = d2; best = p; }
    }
    return best;
  },

  // A lying body reaches NPC_RADIUS further
  corpseInReach(px, feet, pz, accept) {
    const R = SURVIVOR_CONFIG.reach, reach = R.radius + NPC_RADIUS;
    let best = null, bestD2 = reach * reach;
    for (const c of ecosystem.corpses) {
      if (!accept(c) || Math.abs(c.position.y - feet) > R.height) continue;
      const d2 = tools.distSq(px, pz, c.position.x, c.position.z);
      if (d2 <= bestD2) { bestD2 = d2; best = c; }
    }
    return best;
  },

  carcassInReach(px, feet, pz) {
    const mask = CARRION_MASK[HUMAN_KIND_ID];
    return this.corpseInReach(px, feet, pz, c => (mask & (1 << c.kindId)) !== 0);
  },

  lootableInReach(px, feet, pz) {
    return this.corpseInReach(px, feet, pz, c => c.typeId === HUMAN_TYPE_ID && !lootedBodies.has(c));
  },

  // The body stays, searched. An armed one's gun is already on the ground
  loot(body) {
    if (!this.canLoot()) return;
    const free = this.inventory.indexOf(null);
    lootedBodies.add(body);
    if (Math.random() < SURVIVOR_CONFIG.bodyEmptyShare) return;
    this.takeItem(this.rollLoot(), free);
  },

  // An armed body's gun is on the ground, so only a free slot matters
  canLoot() { return this.inventory.includes(null); },
  // A gun needs no free slot when it merges into a carried one of its kind
  canTake(item) {
    return this.inventory.includes(null) || (!!SURVIVOR_CONFIG.inventory.items[item.kind].weapon && this.carries(item.kind));
  },
  pickUp(drop) {
    if (!this.canTake(drop.item)) return;
    groundItems.take(drop);
    this.takeItem(drop.item, this.inventory.indexOf(null));
  },
  carries(kind) { return this.inventory.some(it => it !== null && it.kind === kind); },
  // A gun's rounds join a carried one of its kind, leaving slot i empty
  takeItem(item, i) {
    const isGun = !!SURVIVOR_CONFIG.inventory.items[item.kind].weapon;
    const same = isGun ? this.inventory.find((it, k) => it !== null && k !== i && it.kind === item.kind) : undefined;
    if (same) { same.reserve += item.mag + item.reserve; if (i >= 0) this.inventory[i] = null; }
    else this.inventory[i] = item;
  },

  butcher(body) {
    const free = this.inventory.indexOf(null);
    if (free < 0) return;
    ecosystem.removeCorpse(body);
    this.inventory[free] = this.makeItem('meat');
  },

  catInReach(px, feet, pz) {
    const R = SURVIVOR_CONFIG.reach, c = cat.position;
    return Math.abs(c.y - feet) <= R.height && tools.distSq(px, pz, c.x, c.z) <= R.radius * R.radius;
  },

  atWater(px, pz) { return (player.grounded || player.swimming) && isWaterAt(px, pz); },

  harvest(p) {
    const free = this.inventory.indexOf(null);
    if (free < 0) return;
    const food = playerPlantFood(p.health);
    p.health = 0;
    p.alive = false;
    ecosystem.plantsDied = true;
    plantRenderer.touch(p);
    this.inventory[free] = this.makeItem('plant', { food });
  },

  // The crate moves elsewhere, as when eaten
  collect(crate) {
    const free = this.inventory.indexOf(null);
    if (free < 0) return;
    foodBoxes.eat(crate);
    this.inventory[free] = this.makeItem('crate');
  },

  verbOf(it) { return it === this.weapon ? 'Holster' : SURVIVOR_ACTIONS[SURVIVOR_CONFIG.inventory.items[it.kind].action].verb; },

  useSlot(i) {
    const item = this.inventory[i];
    if (!item || this.dead) return;
    const act = SURVIVOR_ACTIONS[SURVIVOR_CONFIG.inventory.items[item.kind].action];
    if (act.consumed) { this.inventory[i] = null; this.tally(item.kind); }
    act.run(this, i, item);
    gamePorts.hud.draw();
  },

  // Also closes it when it is already open
  openMenu(i) {
    if (this.dead || !this.inventory[i]) return;
    this.menuSlot = this.menuSlot === i ? -1 : i;
    gamePorts.hud.draw();
  },
  // 'use', 'drop' or 'close'
  chooseMenu(choice) {
    const i = this.menuSlot;
    if (i < 0) return;
    this.menuSlot = -1;
    if (choice === 'use') this.useSlot(i);
    else if (choice === 'drop') this.dropSlot(i);
    gamePorts.hud.draw();
  },
  // A gun in hand leaves the hand first. Survivor only, since Observer cannot pick items up
  dropSlot(i) {
    const item = this.inventory[i];
    if (!item || !this.on) return;
    if (this.weapon === item) this.equip(null);
    this.inventory[i] = null;
    if (SURVIVOR_CONFIG.inventory.items[item.kind].ground) groundItems.put(item, player.pos.x, player.pos.y - EYE_HEIGHT, player.pos.z);
  },

  die(cause) {
    this.dead = true;
    this.menuSlot = -1;
    if (this.deathFall) {   // a fall already started keeps its direction, else forward
      const av = this.avatar, now = ecosystem.time;
      if (!av.isDown(now)) { av.downAt = now; av.downYaw = av.facingAngle; av.downDV = 0; }
      av.downUntil = Infinity;
    }
    this.avatar.alive = false;
    this.run.cause = cause;
    gamePorts.hud.showRunOver(cause);
  }
};
