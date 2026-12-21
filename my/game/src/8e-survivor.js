// 8e-survivor.js: GAME, Survivor's rules (needs, injuries, inventory, weapons, field actions), the avatar the sim sees, and dropped
// items. Draws nothing; it reaches the gun view and HUD through gamePorts.
// May import 1-config.js to 8d-cat.js and three.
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

// Item use by kind: run() applies it; `consumed` empties the slot.
export const SURVIVOR_ACTIONS = {
  open: { verb: 'Open', consumed: false, run(g, slot) { g.takeItem(g.rollLoot(), slot); } },
  eat: { verb: 'Eat', past: 'Ate', consumed: true, run(g, slot, item) { g.eat(Math.min(item.food, g.foodNeed)); } },
  drink: { verb: 'Drink', past: 'Drank', consumed: true, run(g, slot, item) { g.drink(item.water); } },
  treat: { verb: 'Use', past: 'Used', consumed: true, run(g, slot, item) { g.cure(item.cures); } },
  // in hand, or back in the slot when it already is
  equip: { verb: 'Equip', consumed: false, run(g, slot, item) { if (g.weapon === item && gamePorts.gun.drawDir >= 0) gamePorts.gun.holster(); else gamePorts.gun.draw(item); } }
};

// Action button choices on foot, first in reach first: find() returns a target; run() acts on press, or each tick for
// `hold`. The button shows `icon` (ICONS markup) when there is one, else `label`.
export const SURVIVOR_FIELD_ACTIONS = {
  collect: {
    label: 'Collect',
    icon: ICONS.harvest,
    squat: true,
    find: (g, x, feet, z) => g.inventory.includes(null) ? foodBoxes.touching(g._qb, x, feet, z) : null,
    run: (g, crate) => g.collect(crate)
  },
  // a dropped `ground` item (groundItems), in the same reach as a box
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
  // a dead animal the player's species eats (SPECIES.human.carrion), cut up into one meat
  carcass: {
    label: 'Harvest',
    icon: ICONS.harvest,
    squat: true,
    find: (g, x, feet, z) => g.inventory.includes(null) ? g.carcassInReach(x, feet, z) : null,
    run: (g, body) => g.butcher(body)
  },
  // a dead person, searched once: nothing (bodyEmptyShare), else one item drawn like a box's contents (guns drop, dropGunOf)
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
  // last, so a plant, box or water by the cat keeps the button
  pet: {
    label: 'Pet',
    find: (g, x, feet, z) => petting.canPet() && g.catInReach(x, feet, z) ? cat : null,
    run: () => petting.start()
  }
};
// GUN LOOT: the inventory kind of the gun armed rule people carry (RULE_PEOPLE.weapon)
const RULE_GUN_KIND = Object.keys(SURVIVOR_CONFIG.inventory.items).find(k => SURVIVOR_CONFIG.inventory.items[k].weapon === RULE_PEOPLE.weapon);
// A dead armed person's rounds: 1 to lootRounds.max, each count nextShare as likely as the count below it.
function rollLootRounds() {
  const { max, nextShare } = RULE_PEOPLE.lootRounds;
  let total = 0;
  for (let n = 1; n <= max; n++) total += nextShare ** (n - 1);
  let roll = Math.random() * total;
  for (let n = 1; n <= max; n++) { roll -= nextShare ** (n - 1); if (roll < 0) return n; }
  return max;
}

// Inside a cabin at (x, y, z).
function cabinAt(x, y, z) {
  for (const c of shelters.list) {
    const qx = x - c.cx, qz = z - c.cz;
    const lx = qx * c.cosR - qz * c.sinR, lz = qx * c.sinR + qz * c.cosR;
    if (Math.abs(lx) < c.inHalfX && Math.abs(lz) < c.inHalfZ && y >= c.floorY - 0.5 && y < c.ceilY) return true;
  }
  return false;
}

// SIM-TIME STAMPS: each world's sim clock starts at 0, so game.reset puts these back (a stale stamp blocks the gun or fists).
const GAME_CLOCKS = { nextShotAt: 0, reloadUntil: -1, turnAt: Infinity };   // next shot; magazine change end (-1: none); ZOMBIES turn (Infinity: uninfected)
const AVATAR_CLOCKS = { nextAttackAt: 0, moveAt: -Infinity, fightFrom: 0, fightUntil: 0, downAt: -Infinity, downUntil: 0 };

// GROUND ITEMS: dropped `ground` inventory items, each { item, x, y, z } at the player's feet; not drawn. game.reset clears them.
export const groundItems = {
  list: [],
  put(item, x, y, z) { this.list.push({ item, x, y, z }); },
  // the first drop within box reach (FOOD_BOX_REACH across, FOOD_BOX_HEIGHT up or down) that `ok` accepts, or null
  touching(x, y, z, ok) {
    for (const d of this.list) {
      if (Math.abs(d.y - y) > FOOD_BOX_HEIGHT) continue;
      if (tools.distSq(x, z, d.x, d.z) < FOOD_BOX_REACH * FOOD_BOX_REACH && ok(d.item)) return d;
    }
    return null;
  },
  // DROPPED GUNS (ecosystem.onCorpse): in Survivor, an armed person's gun falls beside the body with rollLootRounds
  // rounds (the magazine first, the rest reserve) and leaves the body, so looting it draws like an unarmed one.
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

const lootedBodies = new WeakSet();   // dead people already looted (game.loot); a body is never reused, so none are cleared

// GAME PORTS: what the rules use from the files above them, filled by those files at load.
export const gamePorts = {
  gun: null,   // gunView (8f-view.js): the gun in hand, drawn, holstered and aimed
  hud: null    // survivorHud (8h-survivor-hud.js)
};

export const game = {
  on: false,
  dead: false,
  health: SURVIVOR_CONFIG.maxHealth,
  foodNeed: 0,
  waterNeed: 0,
  sheltered: false,       // in the car or a cabin: nothing hurts the player
  fieldHeld: null,        // held field action, or null
  inventory: new Array(SURVIVOR_CONFIG.inventory.keys.length).fill(null),   // item or null
  injuries: new Set(),    // injury keys the player has
  run: null,              // run record: hours, eaten, cause
  _lastHour: null,
  _q: [], _qp: [], _qb: [], _qBump: [],
  _bumpX: NaN, _bumpZ: NaN,   // position at the last bumpAnimals, for velocity
  menuSlot: -1,           // SLOT MENU: the slot whose menu is open, -1 for none
  deathFall: true,        // the Collision mode's: the body goes down at death (main's applyCollision sets it)
  // WEAPON in hand: an item with `mag` and `reserve` rounds (a Survivor slot's, or Observer's Weapon chip's), or null
  weapon: null,
  weaponChoice: false,    // Observer's Weapon chip: its gun in hand in Observer, carried into Survivor in a slot and in hand
  observerGun: null,      // Observer's chosen gun, kept (with its rounds) while the chip is on
  immune: false,          // the Immunity cheat (9-main): no health loss and no thirst, kept across runs until turned off
  ...GAME_CLOCKS,         // sim time the next shot may go; sim time a magazine change ends (-1: not changing)
  _aimFrom: new THREE.Vector3(), _aimDir: new THREE.Vector3(),

  // The ecosystem's view of the player, alive only in Survivor play.
  avatar: {
    type: 'player', kindId: HUMAN_KIND_ID, alive: false, prey: false, position: new THREE.Vector3(),
    strength: NPC_GENE_START.strength,   // HERITABLE GENES: the player has none, so a founder's
    startHealth: SURVIVOR_CONFIG.maxHealth, maxHealth: SURVIVOR_CONFIG.maxHealth,   // a bullet's damage is a share of startHealth
    ...AVATAR_CLOCKS,   // next attack; fight move (drawn on the 3rd-person body); knockdown fall start and hold end
    playing: null, moveSide: 1,
    // KNOCKDOWNS, as an animal's: heading, launch speed
    downYaw: 0, downDV: 0,
    isDown(now) { return now < this.downUntil; },
    get corpse() { return game.on && game.dead; },   // LOOTERS: a dead Survivor player's body lies here
    // knockable in play in either mode, not in the car or a cabin
    knockable() { return play.active && !game.sheltered && !game.dead; },
    braced() { return player.grounded || player.swimming; },          // no hold mid-jump or falling
    get facingAngle() { return bodyYaw(); },                  // body facing
    get health() { return game.health; },
    get look() { return physique.look; },                          // the player's look (the ragdoll's shape)
    strike() { startFightMove(this, NPC_FIGHT_MOVES.human, ecosystem.time); },
    bodyHeightM() { return physique.heightM(); },
    bodyMassKg() { return physique.massKg(); },
    fightMassKg() { return physique.fightMassKg(); },   // Ecosystem.fightHit
    // condition: health share x energy share
    condition() { return conditionShare(game.health, SURVIVOR_CONFIG.maxHealth, game.foodNeed, game.waterNeed); },
    // animal `tid` flees the player
    isThreatTo(tid) { return this.alive && (HUNTS_MASK[HUMAN_KIND_ID] & (1 << tid)) !== 0 && !this.isPreyFor(tid); },
    // animal `tid` hunts the player at night
    isPreyFor(tid) { return this.alive && this.prey && (NIGHT_PREY_MASK[tid] & (1 << HUMAN_KIND_ID)) !== 0; },
    // a rule AI whose food kind is `foodId` hunts the player by day and night (zombies)
    isFoodFor(foodId) { return this.alive && foodId === HUMAN_KIND_ID; },
    // ZOMBIES: an infecting hit; the run ends ZOMBIES.turnS later (game.update), once per run
    infect(now) {
      if (!game.on || game.sheltered || game.dead || game.turnAt !== Infinity) return;
      game.turnAt = now + ZOMBIES.turnS;
    },
    // health only in Survivor; a kill feeds the attacker when `feeds` (false for bump impacts)
    takeHit(attacker, damage, feeds = true) {
      if (!game.on || game.sheltered || game.dead) return;
      game.hurt(damage, attacker.kind);   // SURVIVOR_CONFIG.causes is keyed by kind
      if (game.dead && feeds) attacker.feedOn(this);
      else game.rollInjuries(damage);
    },
    feedOn(victim) {
      if (!game.on) return;   // the player eats only in Survivor (an Observer punch can kill)
      game.eat(victim.startHealth);
      game.tally(victim.type);
    }
  },

  // ANIMAL DAMAGE: the player's bumps, car hits and punches cost animals health in Survivor, and in Observer with the
  // Animal damage chip on (9-main); otherwise bumps only push and punches miss. The player (avatar.takeHit) and the car
  // lose health only in Survivor.
  animalDamage: false,   // Observer's Animal damage chip
  playerHurtsAnimals() { return this.on || this.animalDamage; },
  carTakesDamage() { return this.on; },

  reset() {
    this.dead = false;
    this.health = SURVIVOR_CONFIG.maxHealth;
    this.foodNeed = 0;
    this.waterNeed = 0;
    if (this.on) this.equip(null);   // Survivor's gun was a slot's; Observer's chip keeps its own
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

  // Health loss; `cause` names it for the run summary. A hit flashes the edge.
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

  // REGEN by the animals' rule (regenStep) at the player's drink rate; needs run 0 (full) to 100 (empty)
  regen(dt) { regenStep(this, SURVIVOR_CONFIG.maxHealth, 100, SURVIVOR_CONFIG.needs.drinkPerS / 100, dt); },

  // food, with its water
  eat(food) {
    const N = SURVIVOR_CONFIG.needs;
    this.foodNeed = Math.max(0, this.foodNeed - food);
    this.waterNeed = Math.max(0, this.waterNeed - food * DIET_WATER_SHARE * N.waterPerS / N.foodPerS);
  },

  // water need removed
  drink(water) { this.waterNeed = Math.max(0, this.waterNeed - water); },

  // A hit or fall of `damage` health: each missing injury sets in for sure at sureDamageShare of maxHealth or more,
  // else with chanceBelowSure.
  rollInjuries(damage) {
    const all = SURVIVOR_CONFIG.injuries;
    for (const id in all) {
      const d = all[id], sure = damage >= d.sureDamageShare * SURVIVOR_CONFIG.maxHealth;   // true: always; false: chanceBelowSure
      if (!this.injuries.has(id) && (sure || Math.random() < d.chanceBelowSure)) this.injuries.add(id);
    }
    gamePorts.hud.draw();
  },

  // Mend `ids`.
  cure(ids) { for (const id of ids) this.injuries.delete(id); },

  // May sprint: no running-stopping injury (Survivor only).
  canRun() {
    if (!this.on) return true;
    for (const id of this.injuries) if (SURVIVOR_CONFIG.injuries[id].noRun) return false;
    return true;
  },

  tally(kind) { this.run.eaten[kind] = (this.run.eaten[kind] || 0) + 1; },

  // An item of `kind`; `own` overrides its food and water.
  makeItem(kind, own = null) {
    const def = SURVIVOR_CONFIG.inventory.items[kind], gun = def.weapon ? WEAPONS[def.weapon] : null;   // gun: null unless a weapon
    return {
      kind, food: def.food ?? 0, water: def.water ?? 0, cures: def.cures ?? [],
      mag: gun ? gun.magazine : 0, reserve: gun ? gun.reserve : 0, ...own
    };
  },

  // WEAPONS: `item` in hand at once (null: bare hands), drawn all the way unless `drawn` is false (gamePorts.gun.draw animates);
  // a magazine change in progress stops.
  equip(item, drawn = true) {
    this.weapon = item;
    this.reloadUntil = -1;
    gamePorts.gun.settle(drawn && item !== null);
    gamePorts.hud.draw();
  },

  // WEAPON CHOICE (the chip): Observer gets its gun in hand or none; Survivor gets a gun in a slot (an inventory gun, else
  // a new found-reserve one in the first free slot) in hand, and loses nothing when the choice is off. `animate`: the
  // chip's own change draws or holsters (in the car, it waits for getting out); mode changes and new runs are instant.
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
    if (!this.carriedGun()) this.giveStartGun();   // Survivor always starts armed (reset, and setPlayMode after the world loads)
    const gun = this.carriedGun();
    if (this.weaponChoice && gun) this.equip(gun);
  },

  // OBSERVER'S SLOTS hold only its chosen gun, so the item panel (gamePorts.hud) shows it and its slot menu draws or holsters it.
  slotObserverGun() {
    this.inventory.fill(null);
    this.inventory[0] = this.carriedGun();
    this.menuSlot = -1;
    gamePorts.hud.showPanel();
    gamePorts.hud.draw();
  },

  // START GUN (SURVIVOR_CONFIG.startGun): a full magazine loaded and spareMags magazines of reserve, in the first free slot
  giveStartGun() {
    const S = SURVIVOR_CONFIG.startGun, free = this.inventory.indexOf(null);
    if (free < 0) return;
    const gun = WEAPONS[SURVIVOR_CONFIG.inventory.items[S.item].weapon];
    this.inventory[free] = this.makeItem(S.item, { mag: gun.magazine, reserve: gun.magazine * S.spareMags });
  },

  // The gun the player carries (in hand or not), or null: Survivor's first inventory gun, Observer's chosen one.
  carriedGun() {
    if (this.on) return this.inventory.find(it => it !== null && SURVIVOR_CONFIG.inventory.items[it.kind].weapon) ?? null;
    if (!this.weaponChoice) return null;
    return this.observerGun ??= this.makeItem(OBSERVER_WEAPON.item, { reserve: OBSERVER_WEAPON.reserve });
  },

  // The Gun cheat: the carried gun (Survivor: else a new CHEAT_GUN item in the first free slot) gets a full magazine
  // and CHEAT_GUN's reserve, and is drawn (in the car, once out). Observer's gun comes from the Weapon chip (9-main).
  // Returns false with no gun and no free slot.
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

  // A magazine change starts when there are spare rounds and room for them.
  startReload(w, gun, now) { if (w.reserve > 0 && w.mag < gun.magazine) this.reloadUntil = now + gun.reloadS; },
  finishReload(w, gun) {
    const n = Math.min(gun.magazine - w.mag, w.reserve);
    w.mag += n; w.reserve -= n;
    this.reloadUntil = -1;
  },
  // A magazine change ends once its time is up: each frame (gamePorts.gun.step) and before a shot, so the rounds land as the
  // reload ring fills, not at the next tap. Returns true while one is still under way.
  settleReload(now) {
    if (this.reloadUntil < 0) return false;
    if (now < this.reloadUntil) return true;
    this.finishReload(this.weapon, this.gunOf(this.weapon));
    return false;
  },
  // Share of the magazine change done, 0 to 1, or -1 with none under way: the attack button's reload ring and the
  // reload animation (gamePorts.gun.reload, GUN_RELOAD's keys) both run on it.
  reloadShare(now) {
    if (this.reloadUntil < 0 || this.weapon === null) return -1;
    const reloadAnimS = this.gunOf(this.weapon).reloadS;   // the animation's length: the gun's reload time, so they end together
    return Math.max(0, Math.min(1, 1 - (this.reloadUntil - now) / reloadAnimS));
  },

  // FIRE in either mode, once per shotS; an empty magazine changes over reloadS. The bullet leaves the eye toward what
  // the crosshair covers and costs animals health where the player hurts them (playerHurtsAnimals).
  fire() {
    const w = this.weapon;
    if (!w || !gamePorts.gun.ready || !play.active || this.dead || !ecosystem.ready) return;
    const gun = this.gunOf(w), now = ecosystem.time;
    if (this.settleReload(now)) return;   // still changing magazines
    if (now < this.nextShotAt) return;
    if (w.mag <= 0) { this.startReload(w, gun, now); return; }
    w.mag--;
    this.nextShotAt = now + gun.shotS;
    // aim: the first thing on the camera's ray, BULLET_AIM_M at most
    const from = camera.getWorldPosition(this._aimFrom), dir = camera.getWorldDirection(this._aimDir);
    const hit = ecosystem.projectiles.cast(from.x, from.y, from.z,
      from.x + dir.x * BULLET_AIM_M, from.y + dir.y * BULLET_AIM_M, from.z + dir.z * BULLET_AIM_M, undefined, this.avatar);
    const reach = Math.min(1, hit.t) * BULLET_AIM_M;
    const ex = player.pos.x, ey = player.pos.y - player.crouchY, ez = player.pos.z;   // the eye
    let dx = from.x + dir.x * reach - ex, dy = from.y + dir.y * reach - ey, dz = from.z + dir.z * reach - ez;
    const len = Math.hypot(dx, dy, dz);
    // an aim point at or behind the eye (something between camera and body): straight along the view
    if (len < 1e-3 || dx * dir.x + dy * dir.y + dz * dir.z <= 0) { dx = dir.x; dy = dir.y; dz = dir.z; }
    else { dx /= len; dy /= len; dz /= len; }
    if (dx !== 0 || dz !== 0) player.heading = Math.atan2(-dx, -dz);   // the body faces the shot
    this.placeAvatar();
    ecosystem.projectiles.fire(this.avatar, ex, ey, ez, dx, dy, dz, gun, this.playerHurtsAnimals());
    sound.emit('gunshot', ex, ey, ez, this.avatar);
    gamePorts.gun.kick();
    if (w.mag === 0) this.startReload(w, gun, now);
  },

  // AIMED AT (Survivor, aim held): the first body on the crosshair's ray, a rule person within RULE_PEOPLE.rangeM of the
  // player who can see the player, is told (aimedAtBy): armed, it shoots back; unarmed, it flees.
  aimAtPeople() {
    const from = camera.getWorldPosition(this._aimFrom), dir = camera.getWorldDirection(this._aimDir), R = RULE_PEOPLE.rangeM;
    const reach = R + from.distanceTo(player.pos);   // a third-person camera sits behind the player
    const b = ecosystem.projectiles.cast(from.x, from.y, from.z, from.x + dir.x * reach, from.y + dir.y * reach, from.z + dir.z * reach,
      undefined, this.avatar).body;
    if (!b || b === this.avatar || !b.alive || b.type !== 'human') return;   // a corpse (Collision: Ragdoll) is not told
    const p = player.pos;
    if (Math.hypot(b.position.x - p.x, b.position.z - p.z) > R || !b.inSight(p.x, p.y, p.z)) return;
    b.aimedAtBy(this.avatar, ecosystem.time);
  },

  // The first recipe the inventory holds, with its slots, or null.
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

  // Craft: use the items, put the made one in the first freed slot.
  craft() {
    if (!this.on || this.dead) return;
    const c = this.craftable();
    if (!c) return;
    for (const i of c.slots) this.inventory[i] = null;
    this.inventory[Math.min(...c.slots)] = this.makeItem(c.recipe.makes);
    gamePorts.hud.draw();
  },

  // A box's contents: one kind by loot weight.
  rollLoot() {
    const items = SURVIVOR_CONFIG.inventory.items;
    let total = 0;
    for (const k in items) total += items[k].loot ?? 0;
    let r = Math.random() * total;
    for (const k in items) {
      const w = items[k].loot ?? 0;
      if (w > 0 && (r -= w) < 0) return this.makeItem(k);
    }
    return null;   // empty box
  },

  // Landing at impactSpeed: drop height v^2 / 2g, so a teleport never counts as a fall.
  land(impactSpeed) {
    if (!this.on || !play.active || this.dead) return;
    const F = SURVIVOR_CONFIG.fall;
    const dropHeight = impactSpeed * impactSpeed / (2 * GRAVITY);
    if (dropHeight <= F.safeM) return;
    const damage = (dropHeight - F.safeM) * F.damagePerM;
    this.hurt(damage, 'fall');
    // a hurting fall may injure (rollInjuries: sure past sureDamageShare)
    if (!this.dead) this.rollInjuries(damage);
  },

  update(dt) {
    const av = this.avatar;
    // sheltered in both modes, since knockdowns reach the player in Observer
    const px = player.pos.x, pz = player.pos.z;
    const feet = this.placeAvatar();
    this.sheltered = player.inCar || cabinAt(px, feet, pz);
    av.alive = this.on && play.active && !this.dead;
    if (!av.alive) { av.prey = false; return; }
    const N = SURVIVOR_CONFIG.needs, R = SURVIVOR_CONFIG.reach;
    av.prey = ecosystem.night && !this.sheltered;

    // days survived on the sky's clock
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
    // drink, harvest and collect use the action button; contact only fights
    if (!player.inCar) {
      this.touchAnimals(px, pz, R);
      if (this.dead) return;
      if (this.fieldHeld !== null) this.holdField(dt);
    }
    gamePorts.hud.draw();
  },

  // The avatar at the body centre; returns the feet's height.
  placeAvatar() {
    const feet = player.pos.y - EYE_HEIGHT;
    this.avatar.position.set(player.pos.x, feet + (EYE_HEIGHT + HEAD_CLEAR) / 2, player.pos.z);
    return feet;
  },

  // BUMPING with the player: an overlapping animal is moved out to touching; the player is not. A contact's first tick
  // is one impact (Ecosystem.impact) on both through applyHit: the same push (Newton's third law), so the lighter or
  // weaker body falls first, or both, and the same damage from the impact energy where it hurts (playerHurtsAnimals; the
  // player's own share only in Survivor, by avatar.takeHit).
  bumpAnimals(px, pz, dt, R) {
    const av = this.avatar, now = ecosystem.time, playerKg = av.bodyMassKg();
    const hurts = this.playerHurtsAnimals();   // true: impacts cost health; false: push only
    const mx = px - this._bumpX, mz = pz - this._bumpZ, moved = Math.hypot(mx, mz);
    const still = !(moved < HUMAN_GAIT_JUMP) || !(dt > 0);   // no velocity: first call, teleport or no time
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
      if (!ecosystem.freshContact(d)) continue;   // still touching: moving together, no new impact
      const playerClosing = pvx * nx + pvz * nz;          // m/s into the animal
      const animalClosing = -d.speedAlong(nx, nz, now);   // m/s it moves into the player
      const closing = playerClosing + animalClosing;      // the pair's closing speed
      if (closing <= 0) continue;
      const hit = Ecosystem.impact(playerKg, d.bodyMassKg(), closing);   // same push and damage on both
      const damage = hurts ? hit.damage : 0;
      ecosystem.applyHit(d, av, damage, hit.pushN, false);
      ecosystem.applyHit(av, d, damage, hit.pushN, false);
    }
  },

  // Contact: prey that cannot fight back is eaten on touch; people-hunters trade fight hits; zombies strike unanswered.
  touchAnimals(px, pz, R) {
    const av = this.avatar, now = ecosystem.time;
    const n = ecosystem.animalGrid.queryInto(this._q, px, pz, R.radius);
    for (let i = 0; i < n; i++) {
      const d = this._q[i];
      if (!d.alive) continue;
      const playerHunts = (HUNTS_MASK[HUMAN_KIND_ID] & (1 << d.kindId)) !== 0;   // true: the player strikes it on touch
      const huntsPlayer = (HUNTS_MASK[d.kindId] & (1 << HUMAN_KIND_ID)) !== 0;   // true: it strikes the player on touch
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

  // Attack: punches in either mode; lands where the player hurts animals (playerHurtsAnimals), on the nearest animal
  // ahead (people included), once per cooldown.
  punch() {
    const av = this.avatar, now = ecosystem.time;
    av.strike();
    if (!play.active || this.dead || !this.playerHurtsAnimals() || this.sheltered || av.nextAttackAt > now) return;
    const P = SURVIVOR_CONFIG.punch, R = SURVIVOR_CONFIG.reach;
    const px = player.pos.x, pz = player.pos.z;
    const fx = -Math.sin(player.heading), fz = -Math.cos(player.heading);   // body facing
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
    ecosystem.fightHit(av, target);   // every animal alike: damage from the player's strength
  },

  // FIELD ACTIONS: the first entry with a target in reach, or null.
  fieldAction() {
    if (!this.on || this.dead || !play.active || player.inCar || player.flying || !ecosystem.ready) return null;
    const px = player.pos.x, pz = player.pos.z, feet = player.pos.y - EYE_HEIGHT;
    for (const id in SURVIVOR_FIELD_ACTIONS) {
      const target = SURVIVOR_FIELD_ACTIONS[id].find(this, px, feet, pz);
      if (target !== null) return { id, target };
    }
    return null;
  },

  // Action pressed: press actions act now; hold actions tick while in reach.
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

  // A held action's tick, while it is the one in reach.
  holdField(dt) {
    const a = this.fieldAction();
    if (a && a.id === this.fieldHeld) SURVIVOR_FIELD_ACTIONS[a.id].run(this, a.target, dt);
  },

  // Nearest live plant in reach, or null.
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

  // Nearest dead body in reach that `accept`s, or null; a lying body reaches NPC_RADIUS further.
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

  // Nearest dead body in reach that people eat (CARRION_MASK), or null.
  carcassInReach(px, feet, pz) {
    const mask = CARRION_MASK[HUMAN_KIND_ID];
    return this.corpseInReach(px, feet, pz, c => (mask & (1 << c.kindId)) !== 0);
  },

  // Nearest dead person in reach not yet looted, or null.
  lootableInReach(px, feet, pz) {
    return this.corpseInReach(px, feet, pz, c => c.typeId === HUMAN_TYPE_ID && !lootedBodies.has(c));
  },

  // A dead person searched: nothing with bodyEmptyShare, else one item drawn like a box's (rollLoot), into the first free
  // slot; the body stays, searched. An armed one's gun is already on the ground (groundItems.dropGunOf).
  loot(body) {
    if (!this.canLoot()) return;
    const free = this.inventory.indexOf(null);
    lootedBodies.add(body);
    if (Math.random() < SURVIVOR_CONFIG.bodyEmptyShare) return;
    this.takeItem(this.rollLoot(), free);
  },

  // Room to loot a body: a free slot (an armed body's gun is on the ground, dropGunOf).
  canLoot() { return this.inventory.includes(null); },
  // Room to take `item`: a free slot, or a gun whose rounds merge into a carried one of its kind (takeItem).
  canTake(item) {
    return this.inventory.includes(null) || (!!SURVIVOR_CONFIG.inventory.items[item.kind].weapon && this.carries(item.kind));
  },
  // A ground item back into the inventory (takeItem: a gun merges into a carried one), off the ground.
  pickUp(drop) {
    if (!this.canTake(drop.item)) return;
    groundItems.take(drop);
    this.takeItem(drop.item, this.inventory.indexOf(null));
  },
  // Is an item of `kind` in the inventory?
  carries(kind) { return this.inventory.some(it => it !== null && it.kind === kind); },
  // An item into slot i, except a gun when one of its kind is carried: its rounds join that gun's reserve, slot i left empty.
  takeItem(item, i) {
    const isGun = !!SURVIVOR_CONFIG.inventory.items[item.kind].weapon;   // true: a gun, which merges into a carried one
    const same = isGun ? this.inventory.find((it, k) => it !== null && k !== i && it.kind === item.kind) : undefined;
    if (same) { same.reserve += item.mag + item.reserve; if (i >= 0) this.inventory[i] = null; }
    else this.inventory[i] = item;
  },

  // A dead body into meat in the first free slot; the body is gone.
  butcher(body) {
    const free = this.inventory.indexOf(null);
    if (free < 0) return;
    ecosystem.removeCorpse(body);
    this.inventory[free] = this.makeItem('meat');
  },

  // The cat in reach.
  catInReach(px, feet, pz) {
    const R = SURVIVOR_CONFIG.reach, c = cat.position;
    return Math.abs(c.y - feet) <= R.height && tools.distSq(px, pz, c.x, c.z) <= R.radius * R.radius;
  },

  // In water or swimming: can drink.
  atWater(px, pz) { return (player.grounded || player.swimming) && isWaterAt(px, pz); },

  // The plant into the first free slot.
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

  // The box into the first free slot, closed; the crate moves.
  collect(crate) {
    const free = this.inventory.indexOf(null);
    if (free < 0) return;
    foodBoxes.eat(crate);
    this.inventory[free] = this.makeItem('crate');
  },

  // An item's use verb: its action's, or Holster for the gun in hand.
  verbOf(it) { return it === this.weapon ? 'Holster' : SURVIVOR_ACTIONS[SURVIVOR_CONFIG.inventory.items[it.kind].action].verb; },

  // Use slot i's item: a box opens, food is eaten, water drunk, a gun is drawn or holstered.
  useSlot(i) {
    const item = this.inventory[i];
    if (!item || this.dead) return;
    const act = SURVIVOR_ACTIONS[SURVIVOR_CONFIG.inventory.items[item.kind].action];
    if (act.consumed) { this.inventory[i] = null; this.tally(item.kind); }
    act.run(this, i, item);
    gamePorts.hud.draw();
  },

  // SLOT MENU: a slot's key or tap opens its menu, or closes it when it is already open; empty slots have none.
  openMenu(i) {
    if (this.dead || !this.inventory[i]) return;
    this.menuSlot = this.menuSlot === i ? -1 : i;
    gamePorts.hud.draw();
  },
  // SLOT MENU: the open slot's item used ('use'), dropped ('drop') or left ('close'), and the menu closed.
  chooseMenu(choice) {
    const i = this.menuSlot;
    if (i < 0) return;
    this.menuSlot = -1;
    if (choice === 'use') this.useSlot(i);
    else if (choice === 'drop') this.dropSlot(i);
    gamePorts.hud.draw();
  },
  // Slot i's item out of the inventory; a gun in hand leaves the hand first. A `ground` kind stays at the player's feet.
  // Survivor only, since Observer cannot pick items up; there the Weapon chip puts the gun away.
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
    if (this.deathFall) {   // down for good, as a corpse: a fall already started keeps its direction, else forward
      const av = this.avatar, now = ecosystem.time;
      if (!av.isDown(now)) { av.downAt = now; av.downYaw = av.facingAngle; av.downDV = 0; }
      av.downUntil = Infinity;
    }
    this.avatar.alive = false;
    this.run.cause = cause;
    gamePorts.hud.showRunOver(cause);
  }
};
