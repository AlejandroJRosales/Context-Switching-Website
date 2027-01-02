// Loads without a page, so it never calls render, player or main. They read its state and fill its hooks
import * as THREE from 'three';
import {
  NPC_SIZE, NPC_REF_BMI, NPC_REF_MASS_KG, SPECIES, GAIT_MS, NPC_VISION_M, STEP_UP, NPC_TICK_S, DIET_WATER_SHARE,
  RULE_THINK_TICKS, NPC_REACT_S, RULE_SPRINT_DIST, RULE_SPRINT_ENERGY, NPC_SUBSTEP, RULE_EXPLORE_P, NPC_HIT_NO_EAT_S,
  PLANT_BITE_NUTRITION, NPC_ANIMAL_FIGHT_SHARE, bodyJumpSpeed, NPC_FIGHT_MOVES, PREY_SIZE_STEP_KG, NPC_POUNCES,
  POUNCE_LAND_SHORT, NPC_AGE_DEPLETION_RATE, REPRO_NEED_SHARE, MATE_TIME_MULT, REPRO_NEED_MAX, NPC_MATURITY_TICKS,
  GROWTH_MIN_SCALE, NPC_ADULT_AGE, NPC_TICKS_PER_YEAR, NPC_START_AGE, TURN_RATES, HUMAN_TURN_RATE, NPC_UNIT, NPC_RADIUS,
  NPC_COLLIDE_H, NPC_SIZE_Z_MAX, NPC_SIZE_HERITABILITY, NPC_TYPE_IDS, HUNTS_MASK, HUNTED_BY_MASK, NIGHT_PREY_MASK,
  CAR_GLANCE, CAR_ALIGN, NPC_DRINK_SECONDS, NEED_FULL, RULE_PEOPLE, WEAPONS, ARMED_STANDS_MASK, NPC_GENE_START,
  NPC_FOOD_PER_HEALTH_TICK, BROKEN_BONE, PLANT_MAX_HEALTH, RAGDOLL_MAX_DV, BULLET_G, bulletDragPerM, BULLET_PUSH_SCALE,
  BULLET_MAX, BULLET_GROUND_STEP_M, BULLET_DOWN_HIT_M, HIT_DAMAGE, HIT_ZONES, PLAYER_HEIGHT, PLAYER_RADIUS,
  PLANT_SIGHT_CELL, NPC_CONTACT_CELL, NPC_ATTACK_COOLDOWN_S, NPC_ATTACK_DAMAGE_PER_S, NPC_BITE_COOLDOWN_S,
  NPC_FIGHT_DAMAGE_PER_S, NPC_FIGHT_REF_STRENGTH, NIGHT_SUN_ALT_DEG, NPC_SPAWN_GAP, HUNTS_LIST, WATER_SIGHT_CELL,
  NPC_HIT_ACCEL_MS2, NPC_HOLD_ACCEL_MS2, SCAN_SLACK_M, NPC_DOWN_MIN_S, NPC_DOWN_S_PER_EXCESS, NPC_DOWN_MAX_S,
  NPC_GETUP_S, NPC_BUMP_CONTACT_S, BUMP_RESTITUTION, BUMP_SAFE_J, BUMP_HEALTH_PER_J, CORPSE_S, CORPSE_MAX,
  FALL_SETTLE_MS, FALL_SETTLE_S, STAGGER_STOP_MS2, CARRION_MASK, NPC_TYPE_COUNT, HUMAN_TYPE_ID, HUNTS_BY_DAY
} from './1-config.js';
import {
  FIST_TURN_RATE, newFist, aimFist, landFist, startFightMove, holdGuard, BRAWL
} from './2e-fist-fight.js';
import {
  TWO_PI, wrapAngle, shortestTurn, turnToward, tools, sound, cellKey, SpatialGrid, ContactGrid, BodyGrid, perfProbe
} from './2-core.js';
import {
  baseAt, surfaceFor, surfaceY, providers, _surf
} from './4-provider.js';
import {
  resolveCollisions, wallFreeCell, cover, occ, isOpen, clipSpanY, segmentHit, collision, shellAt
} from './5-collision.js';
import {
  foodBoxes
} from './5b-food-boxes.js';
import {
  searchBody, groundItems
} from './5c-loot.js';
import {
  brains, SpikingNetwork
} from './7a-ml.js';
import {
  sphereHit, fallRigOf, hitReachM, BoxFall, HumanFall
} from './7b-ragdoll.js';
import {
  boxRigPose, downShare
} from './7c-body-poses.js';
import {
  conditionShare, regenStep, humanMassKg, humanFightMassKg, humanLook, inheritHumanLook
} from './7d-human-body.js';
import {
  simSky
} from './7e-game-sky.js';

class Entity {
  constructor(position, type) {
    this.position = new THREE.Vector3(...position);
    this.type = type;
    this.health = 300;
    this.alive = true;
  }

  update(deltaTime) { }

  remove() { }
}

// Prey is picked after the scan, once pack sums are known
const _preyObj = [], _preyD2 = [], _preyKey = [], _preySight = [], _preyRank = [];   // the lowest rank goes first, and an infinite one is out of the running
let _nPrey = 0;
function addPrey(obj, d2, key, sight) {
  _preyObj[_nPrey] = obj; _preyD2[_nPrey] = d2; _preyKey[_nPrey] = key; _preySight[_nPrey] = sight; _nPrey++;
}

const REF_ADULT_KG = Object.fromEntries(Object.keys(SPECIES).map(t => {
  const sexes = ['male', 'female'], hOf = sex => NPC_SIZE[t][sex][0];
  const kg = sex => t === 'human' ? NPC_REF_BMI[sex] * hOf(sex) * hOf(sex) : NPC_REF_MASS_KG[t][sex];
  return [t, sexes.reduce((sum, sex) => sum + kg(sex), 0) / sexes.length];
}));

class SenseTarget {
  constructor() {
    this.known = false;   // false once lost, though the last spot is kept
    this.x = 0; this.y = 0; this.z = 0;
    this.sin = 0; this.cos = 0; this.elev = 0;
    this.dist = 1;        // no target reads as sight's edge, never 0, which would mean touching
    this.nearestD2 = Infinity;
  }

  see(spot, sin, cos, elev, dist) {
    this.known = true;
    this.x = spot.x; this.y = spot.y; this.z = spot.z;
    this.aim(sin, cos, elev, dist);
  }

  aim(sin, cos, elev, dist) { this.sin = sin; this.cos = cos; this.elev = elev; this.dist = dist; }

  forget() { this.known = false; this.aim(0, 0, 0, 1); }
}
const SENSES = ['food', 'water', 'predator', 'mate'];   // the brain reads its targets in this order, so reordering breaks its inputs

// Of equals the later grid key wins
class NearestSeen {
  constructor() { this.clear(); }
  clear() { this.animal = null; this.d2 = Infinity; this.key = -1; }
  yieldsTo(d2, key) { return d2 < this.d2 || (d2 === this.d2 && key > this.key); }
  take(animal, d2, key) { this.animal = animal; this.d2 = d2; this.key = key; }
}
// Shared, since only one animal scans at a time
const _scan = {
  predator: new NearestSeen(), mate: new NearestSeen(),
  packHunter: new NearestSeen(),   // a packmate on a night hunt this animal can join
  shootOnSight: new NearestSeen(),
  packKg: 0, packM: 0
};
// What a kind of neighbour means to the animal scanning, where the last three are only sought as the nearest in sight
const ROLE = { none: 0, prey: 1, packmate: 2, onSight: 3, predator: 4, mate: 5 };
const _roleOfKind = new Uint8Array(2 * NPC_TYPE_COUNT);
// Entries of the grid with their squared distance as filed
class NearList {
  constructor() { this.n = 0; this.entry = []; this.d2 = []; }
  add(entry, d2) { this.entry[this.n] = entry; this.d2[this.n++] = d2; }
}
const _near = Object.values(ROLE).map(() => new NearList());

export class Animal extends Entity {
  static TWO_PI = TWO_PI;
  static DEATH_HEALTH = 1;
  static FOV_H_MIN = 0.30; static FOV_H_MAX = Math.PI;
  static FOV_V_MIN = 0.08; static FOV_V_MAX = 0.60;
  static INPUT_DIMS = 19;
  static _eye = { x: 0, y: 0, z: 0, sin: 0, cos: 0 };

  constructor(position, type) {
    super(position, type);
    const spec = SPECIES[type];
    this.spec = spec;
    this.typeId = NPC_TYPE_IDS[type];
    this.brokenBone = false;      // for life
    this.gaits = GAIT_MS[type];   // m/s
    this.speed = spec.speed;   // setBodyRates must follow any write to speed or strength
    const genes = spec.genes ?? NPC_GENE_START, bulk = spec.bulk;
    this.strength = genes.strength;
    this.bodyR = bulk ? bulk.bodyR : NPC_RADIUS;
    this.clearH = bulk ? bulk.clearH : NPC_COLLIDE_H;
    this.strikeAt = bulk ? bulk.strike : null;   // null strikes whatever comes within CONTACT_DIST
    this.attackS = bulk ? bulk.attackS : NPC_ATTACK_COOLDOWN_S;
    this.WATER_SPEED_FACTOR = 0.45;
    this.submerged = false;
    this.startHealth = spec.health;   // also sets meal size, bite and bullet damage and brain reward scale
    this.setToughness(genes.toughness);
    this.visionDistance = tools.random(NPC_VISION_M[0], NPC_VISION_M[1]) * genes.vision;
    this.visionDistSq = this.visionDistance * this.visionDistance;

    const fh = spec.fovH, fv = spec.fovV;
    this.setFov(tools.random(fh[0], fh[1]), tools.random(fv[0], fv[1]));
    this.eyeOffset = spec.eye;

    this.generation = 0;

    this.waterNeed = Math.random() * 0.05;
    this.foodNeed = Math.random() * 0.05;
    this.reproductionNeed = Math.random() * 0.05;
    this.avoidNeed = 0;

    this.sex = Math.random() < 0.5 ? 'male' : 'female';
    this.kindId = 2 * this.typeId + (this.sex === 'male' ? 1 : 0);   // type and sex in one number, for BodyGrid
    this.setSizeZ(tools.gauss());
    this.look = type === 'human' ? humanLook(this.sex) : null;
    this.waterIncrement = this.startHealth * 0.000001;
    this.ageDepl = this.startHealth * NPC_AGE_DEPLETION_RATE;
    this.setBodyRates();
    this.pounceSpec = NPC_POUNCES[type];
    this.mutationMulti = 0.5;
    this.lastChildTime = ecosystem.time;
    this.childGracePeriod = (15 + Math.random() * 15) * spec.grace * MATE_TIME_MULT;
    this.lookForMate = false;

    this.targets = { food: new SenseTarget(), water: new SenseTarget(), predator: new SenseTarget(), mate: new SenseTarget() };
    this.priority = null;          // a goal such as 'predator' or 'food', or null when exploring
    this.seeking = { food: false, water: false };   // true from needFrom down to needUntil, for species with a wander row
    this.calmAt = -Infinity;       // when it stops being wary of the last threat
    this.speedScale = 1;
    this.sprinting = false;
    this.nextAttackAt = 0;
    this.nextBiteAt = 0;
    this.noEatUntil = 0;
    // No steps while ecosystem.time < fightUntil
    this.moveAt = -Infinity; this.playing = null; this.moveSide = 1; this.fightFrom = 0; this.fightUntil = 0;
    this.fist = type === 'human' ? newFist() : null;
    // downYaw and downDV are drawing only
    this.downAt = -Infinity; this.downUntil = 0; this.downYaw = 0; this.downDV = 0;
    this.contactTick = -Infinity;   // last tick the player or the car touched it
    this.fall = null;               // null unless knocked down or dead with ragdolls on
    this.corpseUntil = 0;
    this.diedAt = 0;
    this.quarry = null;      // an animal or the avatar
    // Summed over the pack in sight
    this.packMassKg = 0; this.packHeightM = 0;
    this.pounceAt = -Infinity;
    this.nextPounceAt = 0;
    this.fleeFrom = null;
    this.fleeUntil = 0;
    this.bumpScale = 1;

    const human = type === 'human';
    const armed = human && Math.random() < ecosystem.armedShare;   // true means no brain and a gun
    const ruled = armed || (human && ecosystem.brainlessOn);       // true means no brain, so the rule AI drives it
    this.brain = spec.brain && !ruled ? new SpikingNetwork(Animal.INPUT_DIMS) : null;
    this.ACTION_HOLD = this.brain ? 60 : RULE_THINK_TICKS;
    this.gun = armed ? WEAPONS[RULE_PEOPLE.weapon] : null;   // RULE_PEOPLE gives endless rounds
    // Radians per second, where Infinity turns at once
    this.turnRate = TURN_RATES[type] ?? (this.brain ? HUMAN_TURN_RATE : Infinity);
    // Radians each way, half the group size
    const [hunterMOA, averageMOA] = RULE_PEOPLE.groupMOA;
    this.aimErrorRad = armed ? (tools.random(hunterMOA, averageMOA)) / 2 * Math.PI / (180 * 60) : 0;
    this.looter = armed && Math.random() < RULE_PEOPLE.looterShare;   // true means it shoots a Survivor player, then stands over the body
    this.lootMark = null;                               // the player it has shot at, whose body it then loots
    this.killsToLoot = [];                              // in Apocalypse, oldest first
    this.lootDoneAt = Infinity;                         // Infinity with no search under way
    this.inventory = [];
    this.searched = false;
    this.setFood(ruled ? RULE_PEOPLE.food : spec.food);
    this.prey = null;
    this.onSight = null;
    this.brawling = false;                              // true while it goes after the foe with its fists
    this.boxedUntil = 0;                                // a person the player has punched is in a fist fight until then
    this.foe = null; this.foeUntil = 0;                 // an attacker stays a target only until foeUntil
    this.aimer = null;
    this.avoidAimerFrom = 0;
    this.avoidAimerUntil = 0;
    this.playerNoticedAt = NaN;                         // NaN while out of sight
    this.lastShotAt = -Infinity;
    this.nextShotAt = 0;
    this.pairShotDue = false;
    this.actionTimer = Math.floor(Math.random() * this.ACTION_HOLD);
    this.heading = Math.random() * Animal.TWO_PI;
    this.targetHeading = this.heading;
    // A memo of sin and cos, where NaN means none yet
    this._dirFor = NaN; this._dirSin = 0; this._dirCos = 1;
    this.moving = true;
    this.facingAngle = this.heading;
    this.prevHealth = this.health;
    this.prevWaterNeed = this.waterNeed;
    this.prevFoodNeed = this.foodNeed;
    this._inputs = new Float32Array(Animal.INPUT_DIMS);

    this.isAdult = true;
    this.birthTick = 0;
    this.ageBaseTick = ecosystem.ticks;
    this.ageBase = tools.random(NPC_START_AGE[0], NPC_START_AGE[1]);

    this.animTime = Math.random() * Math.PI * 2;
    // Drawing only
    this.gait = { x: NaN, z: NaN, speed: 0, phase: Math.random() * Animal.TWO_PI, swing: 0, run: 0 };

    this.focusX = this.position.x;
    this.focusZ = this.position.z;
    this.tob = ecosystem.time;

    this._hx = NaN; this._hz = NaN; this._hv = -1; this._h = 0;

    // The last wall-clear position, which Ecosystem.collide falls back to
    this.freeX = this.position.x; this.freeZ = this.position.z;
    this._fx = NaN; this._fz = NaN;

    this.home = null;
    // Its cell in the animal grid and when it entered, kept by BodyGrid
    this._cell = -1; this._filed = 0;
    this._wallFreeCell = NaN;   // NaN with a wall near
    this._noPlantCell = NaN;    // NaN with a plant near
    this._dryX = 0; this._dryZ = 0; this._dryM = 0;   // no water lies within dryM of this spot
  }

  setFov(h, v) {
    this.fovH = tools.clamp(h, Animal.FOV_H_MIN, Animal.FOV_H_MAX);
    this.fovV = tools.clamp(v, Animal.FOV_V_MIN, Animal.FOV_V_MAX);
    this.cosFovH = Math.cos(this.fovH);
    this.tanFovV = Math.tan(this.fovV);
  }

  footLift() {
    const hs = this.heightScale;
    return this.spec.lift * hs;
  }

  eyeY() {
    return this.position.y + this.eyeOffset * this.heightScale * NPC_UNIT;
  }

  // The one cone test, shared by senseIfCloser and inFov
  static inCone(dx, dy, dz, h, ax, az, cosH, tanV) {
    return dx * ax + dz * az >= cosH * h && Math.abs(dy) <= tanV * h;
  }

  // Cover is not checked, since inSight does that
  inFov(tx, ty, tz) {
    const dx = tx - this.position.x, dy = ty - this.eyeY(), dz = tz - this.position.z, h = Math.hypot(dx, dz);
    if (h === 0) return false;
    return Animal.inCone(dx, dy, dz, h, Math.sin(this.facingAngle), Math.cos(this.facingAngle), this.cosFovH, this.tanFovV);
  }

  // Rejecting far spots before the cone and sight tests changes no pick, only the cost
  senseIfCloser(target, spot) {
    const eye = Animal._eye;
    const dx = spot.x - eye.x, dy = spot.y - eye.y, dz = spot.z - eye.z;
    const h2 = dx * dx + dz * dz;
    if (h2 === 0) return;
    const d2 = h2 + dy * dy;
    if (!(d2 < target.nearestD2) || d2 > this.visionDistSq) return;
    const h = Math.sqrt(h2);
    if (!Animal.inCone(dx, dy, dz, h, eye.sin, eye.cos, this.cosFovH, this.tanFovV)) return;
    if (cover.blocks(eye.x, eye.y, eye.z, spot.x, spot.y, spot.z)) return;
    const d = Math.sqrt(d2);
    target.nearestD2 = d2;
    target.see(spot, dx / h, dz / h, dy / d, Math.min(1, d / this.visionDistance));
  }

  outOfRange(spot) {
    const dx = spot.x - this.position.x;
    const dy = spot.y - this.eyeY();
    const dz = spot.z - this.position.z;
    return (dx * dx + dy * dy + dz * dz) > this.visionDistSq;
  }

  locate(grid) {
    const eye = Animal._eye, T = this.targets;
    eye.x = this.position.x; eye.y = this.eyeY(); eye.z = this.position.z;
    eye.sin = Math.sin(this.facingAngle); eye.cos = Math.cos(this.facingAngle);
    for (const sense of SENSES) T[sense].nearestD2 = Infinity;

    this.senseAnimals(grid);
    // In Survivor the player is a predator to what people hunt
    if (ecosystem.avatar.isThreatTo(this.typeId)) this.senseIfCloser(T.predator, ecosystem.avatar.position);
    this.sensePlants();
    this.senseFoodBoxes();
    this.senseWater();

    for (const sense of SENSES) if (T[sense].known && this.outOfRange(T[sense])) T[sense].forget();
    this.refreshRays();
  }

  senseAnimals(grid) {
    const { predator, food, mate } = this.targets;
    const typeId = this.typeId, huntedBy = HUNTED_BY_MASK[typeId], hunts = HUNTS_MASK[typeId];
    const eye = Animal._eye, seen = ecosystem._qSeen;
    const n = grid.queryInto(seen, eye.x, eye.z, this.visionDistance);
    for (let i = 0; i < n; i++) {
      const other = seen[i];
      if (other === this) continue;
      const spot = other.position, dx = spot.x - eye.x, dz = spot.z - eye.z;
      if (dx * dx + dz * dz > this.visionDistSq) continue;
      const typeBit = 1 << other.typeId;
      if ((huntedBy & typeBit) !== 0) this.senseIfCloser(predator, spot);
      if ((hunts & typeBit) !== 0) this.senseIfCloser(food, spot);
      if (other.typeId === typeId && this.sex !== other.sex) this.senseIfCloser(mate, spot);
    }
  }

  sensePlants() {
    const eye = Animal._eye, food = this.targets.food, grid = ecosystem.plantSight;
    if (grid.blocks === null) return;
    const { K, nested } = grid.ringBox(eye.x, eye.z, this.visionDistance);
    for (let k = 0; k <= K; k++) {
      // Nothing from here out is nearer than what it has seen
      if (k > 0 && nested && grid.ringFloor(k) > 0 && grid.ringFloor(k) ** 2 > food.nearestD2) break;
      for (let q = 0, n = grid.ringInto(k); q < n; q++) for (const plant of grid.ringBuckets[q]) if (plant.alive) this.senseIfCloser(food, plant.position);
    }
  }

  senseFoodBoxes() {
    if (this.type !== 'human' || !foodBoxes.list.length) return;
    const eye = Animal._eye, seen = ecosystem._qBox;
    const n = foodBoxes.sight.queryInto(seen, eye.x, eye.z, this.visionDistance);
    for (let i = 0; i < n; i++) this.senseIfCloser(this.targets.food, seen[i].position);
  }

  senseWater() {
    const eye = Animal._eye, seen = ecosystem._qWater;
    const n = ecosystem.waterSight.queryInto(seen, eye.x, eye.z, this.visionDistance);
    for (let i = 0; i < n; i++) this.senseIfCloser(this.targets.water, seen[i].position);
  }

  // Targets stay where they were seen while the eye moves
  refreshRays() {
    const px = this.position.x, py = this.eyeY(), pz = this.position.z;
    for (const sense of SENSES) {
      const target = this.targets[sense];
      if (!target.known) continue;
      const dx = target.x - px, dy = target.y - py, dz = target.z - pz;
      const h = Math.hypot(dx, dz), d = Math.hypot(h, dy);
      target.aim(h === 0 ? 0 : dx / h, h === 0 ? 0 : dz / h, d === 0 ? 0 : dy / d, Math.min(1, d / this.visionDistance));
    }
  }

  headingDir() {
    const h = this.heading;
    // Math.sin keeps the sign of zero, so the memo must tell 0 from -0
    if (h !== this._dirFor || (h === 0 && 1 / h !== 1 / this._dirFor)) {
      this._dirFor = h; this._dirSin = Math.sin(h); this._dirCos = Math.cos(h);
    }
  }

  // (0, 1) is ahead and sin > 0 is right
  static egoSin(s, c, fs, fc) { return s * fc - c * fs; }
  static egoCos(s, c, fs, fc) { return c * fc + s * fs; }

  think(grid) {
    this.locate(grid);
    const inp = this._inputs;

    // Relative to facing, so directions mean the same whichever way the body points
    const fs = Math.sin(this.facingAngle), fc = Math.cos(this.facingAngle);
    let o = 0;
    for (const sense of SENSES) {
      const target = this.targets[sense];
      inp[o++] = Animal.egoSin(target.sin, target.cos, fs, fc);
      inp[o++] = Animal.egoCos(target.sin, target.cos, fs, fc);
      inp[o++] = target.elev;
      inp[o++] = target.dist;
    }
    inp[16] = this.foodNeed < NEED_FULL ? this.foodNeed / NEED_FULL : 1;
    inp[17] = this.waterNeed < NEED_FULL ? this.waterNeed / NEED_FULL : 1;
    inp[18] = this.health / this.maxHealth;

    this.targetHeading = wrapAngle(this.facingAngle + this.brain.think(inp));
    this.moving = true;
  }

  // Thinking runs now and then, while steering runs every tick
  thinkByRules(grid) {
    if (Math.random() <= 1 - Math.pow(1 - RULE_EXPLORE_P, RULE_THINK_TICKS)) this.newExploreCoords();
    this.searchByRules(grid);
    const { food, water, predator, mate } = this.targets;
    const wander = this.spec.wander, lastGoal = this.priority, hitWall = this.bumpScale < 1;
    const goal = { food: food.known && this.wants('food'), water: water.known && this.wants('water'), mate: mate.known && this.wants('mate') };

    let best = null, bestV = -Infinity;
    if (predator.known && this.avoidNeed > bestV) { best = 'predator'; bestV = this.avoidNeed; }
    // A night hunt outranks all but fleeing
    if (this.quarry !== null && best === null) { best = 'hunt'; bestV = Infinity; }
    // It finishes a meal or a drink before the other, or two close needs would turn it back and forth
    if (wander && best === null && (lastGoal === 'food' || lastGoal === 'water') && goal[lastGoal]) { best = lastGoal; bestV = Infinity; }
    if (goal.food && this.foodNeed > bestV) { best = 'food'; bestV = this.foodNeed; }
    if (goal.water && this.waterNeed > bestV) { best = 'water'; bestV = this.waterNeed; }
    if (goal.mate && this.reproductionNeed > bestV) { best = 'mate'; bestV = this.reproductionNeed; }
    // The body of someone it shot comes before everything but fleeing
    const lootBody = this.bodyToLoot();
    if (best !== 'predator' && lootBody !== null) best = 'loot';
    // A fight comes before all but fleeing, while prey is shot within the food goal instead
    if (best !== 'predator' && this.gun !== null && this.fightTarget(ecosystem.time) !== null) best = 'fight';
    if (best !== 'predator' && this.brawlFoe(ecosystem.time) !== null) best = 'brawl';
    this.priority = best;
    if (wander && best === 'predator') this.calmAt = ecosystem.time + wander.calmS;
    // The old focus can lie back toward a threat or behind the wall
    if (wander && best === null && (lastGoal !== null || hitWall)) this.newExploreCoords();

    const x = this.position.x, z = this.position.z;
    if (best === 'predator') {
      const ax = x - predator.x, az = z - predator.z;
      if (ax !== 0 || az !== 0) {
        const away = wrapAngle(Math.atan2(ax, az));
        this.headTo(wander ? this.fleeAngle(away, lastGoal === 'predator', hitWall) : away);
      }
    } else if (best === 'hunt') { this.focusX = this.quarry.position.x; this.focusZ = this.quarry.position.z; }
    else if (best === 'loot') { this.focusX = lootBody.position.x; this.focusZ = lootBody.position.z; }
    else if (best === 'food') { this.focusX = food.x; this.focusZ = food.z; }
    else if (best === 'water') { this.focusX = water.x; this.focusZ = water.z; }
    else if (best === 'mate') { this.focusX = mate.x; this.focusZ = mate.z; }

    const fx = predator.x - x, fz = predator.z - z;
    const fighting = best === 'fight' || best === 'brawl';   // true means its steering faces the target and moves it
    const chase = best === 'hunt' || best === 'loot' || (best === 'food' && this.food !== 'plant');
    this.sprinting = chase || (best === 'predator' && fx * fx + fz * fz <= RULE_SPRINT_DIST * RULE_SPRINT_DIST);
    this.speedScale = best === 'predator' ? this.gaits.jog / this.gaits.walk : 1;
    this.bumpScale = 1;
    if (best !== 'predator' && !fighting) this.aimAtFocus();
    this.moving = !fighting;
  }

  // Straight away from the nearest threat flips it back and forth between two threats, or against a wall
  fleeAngle(away, fleeing, hitWall) {
    const { fleeKeepRad, clearM } = this.spec.wander, { x, z } = this.position;
    const turn = shortestTurn(away - this.heading);
    if (fleeing && !hitWall && Math.abs(turn) < fleeKeepRad) return this.heading;
    // Halfway, so it slips out sideways between two threats
    const wanted = fleeing && !hitWall ? this.heading + turn / 2 : away;
    const side = turn > 0 ? -1 : 1;   // toward its present heading, tried first
    for (let off = 0; off <= fleeKeepRad; off += fleeKeepRad / 5) {
      for (const angle of [wanted + side * off, wanted - side * off]) {
        if (isOpen(x + Math.sin(angle) * clearM, z + Math.cos(angle) * clearM)) return wrapAngle(angle);
      }
    }
    return wrapAngle(wanted);
  }

  // Any need counts for a species without a wander row
  wants(need) {
    const W = this.spec.wander;
    if (!W) return true;
    if (need !== 'mate') {
      const level = need === 'food' ? this.foodNeed : this.waterNeed;
      this.seeking[need] = level >= (this.seeking[need] ? W.needUntil : W.needFrom);
    }
    return ecosystem.time >= this.calmAt && (need === 'mate' ? this.lookForMate : this.seeking[need]);
  }

  aimAtFocus() {
    const dx = this.focusX - this.position.x, dz = this.focusZ - this.position.z;
    if (dx !== 0 || dz !== 0) this.headTo(wrapAngle(Math.atan2(dx, dz)));
  }

  headTo(angle) {
    this.targetHeading = angle;
    if (this.turnRate === Infinity) this.heading = angle;
  }

  steerFight() {
    const t = this.fightTarget(ecosystem.time);
    if (t === null) { this.priority = null; this.actionTimer = 0; return; }
    this.headToward(t.position.x, t.position.z, 1);
  }

  // Who an unarmed person is fighting with its fists, or null. An armed one shoots its foe instead
  brawlFoe(now) {
    const foe = this.foe;
    if (this.gun !== null || foe === null || now >= this.foeUntil || !foe.knockable()) return null;   // knockable is false in a car, a cabin or death
    return tools.distSq(this.position.x, this.position.z, foe.position.x, foe.position.z) <= BRAWL.giveUpM * BRAWL.giveUpM ? foe : null;
  }

  provoke(attacker, now) {
    if (this.fist === null || !this.alive) return;
    this.boxedUntil = now + BRAWL.angerS;
    if (this.gun !== null) return;   // it shoots back instead
    if (this.brawlFoe(now) === null) { this.nextAttackAt = Math.max(this.nextAttackAt, now + BRAWL.answerS); this.actionTimer = 0; }
    this.foe = attacker; this.foeUntil = now + BRAWL.angerS;
  }

  steerBrawl(now) {
    const foe = this.brawlFoe(now);
    if (foe === null) { this.endBrawl(); return; }
    this.brawling = true;
    const { x, y, z } = foe.position, far = Math.hypot(x - this.position.x, z - this.position.z);
    const near = far <= BRAWL.reachM && Math.abs(y - this.position.y) <= BRAWL.heightM;
    this.headToward(x, z, 1);
    this.moving = !near;
    this.sprinting = far > BRAWL.runFromM;
    this.speedScale = this.gaits.jog / this.gaits.walk;
    this.bumpScale = 1;
    if (!near || this.isDown(now)) return;
    holdGuard(this, now);
    aimFist(this, foe);   // every tick, so it keeps turning to the player
    if (this.nextAttackAt > now || Math.abs(shortestTurn(this.targetHeading - this.facingAngle)) > BRAWL.faceRad) return;
    this.strike(foe);
    ecosystem.fightHit(this, foe, false);
    const [shortest, longest] = BRAWL.pauseS;
    this.nextAttackAt = now + this.attackS + shortest + Math.random() * (longest - shortest);
  }

  // The next decision is made afresh, and a brain learns nothing from the blows
  endBrawl() {
    this.brawling = this.sprinting = false;
    this.speedScale = 1;
    this.priority = null;
    this.actionTimer = 0;
    this.prevHealth = this.health; this.prevWaterNeed = this.waterNeed; this.prevFoodNeed = this.foodNeed;
  }

  steerByRules() {
    if (this.runs()) this.foodNeed += this.foodIncrement * (RULE_SPRINT_ENERGY - 1);

    if (this.priority === 'hunt') { this.steerHunt(); return; }
    if (this.priority === 'loot') { this.steerLoot(); return; }
    if (this.priority === 'fight') { this.steerFight(); return; }
    if (this.priority === 'brawl') { this.steerBrawl(ecosystem.time); return; }
    // The heading holds until the next decision, so only arrival is checked
    if (this.priority === 'predator' || !this.moving) return;
    const dx = this.focusX - this.position.x, dz = this.focusZ - this.position.z;
    const step = this.stepLength();
    if (dx * dx + dz * dz <= step * step) {
      if (this.priority === null) { this.newExploreCoords(); this.aimAtFocus(); }
      else this.moving = false;
    }
  }

  get corpse() { return !this.alive && ecosystem.time < this.corpseUntil; }   // for looters

  // Its own kills first, then the player's body
  bodyToLoot() {
    const kills = this.killsToLoot;
    while (kills.length > 0 && (!kills[0].corpse || kills[0].searched)) kills.shift();
    if (kills.length > 0) return kills[0];
    return this.lootMark !== null && this.lootMark.corpse ? this.lootMark : null;
  }

  // It searches a person's body, but only stands over the player's
  steerLoot() {
    const body = this.bodyToLoot(), now = ecosystem.time;
    if (body === null) { this.priority = null; this.sprinting = false; this.actionTimer = 0; this.lootDoneAt = Infinity; return; }
    const b = body.position, dx = b.x - this.position.x, dz = b.z - this.position.z, r = RULE_PEOPLE.lootStandM;
    if (dx * dx + dz * dz > r * r) {
      this.focusX = b.x; this.focusZ = b.z; this.aimAtFocus(); this.moving = true; this.lootDoneAt = Infinity;
      return;
    }
    if (this.moving) { this.headToward(b.x, b.z, 1); this.moving = false; this.sprinting = false; }
    if (body === this.lootMark) return;
    if (this.lootDoneAt === Infinity) this.lootDoneAt = now + RULE_PEOPLE.lootS;
    if (now >= this.lootDoneAt) { this.lootPerson(body); this.lootDoneAt = Infinity; this.actionTimer = 0; }
  }

  lootPerson(body) {
    for (const item of searchBody(body).splice(0)) this.takeItem(item);
    const gun = groundItems.takeFrom(body);
    if (gun !== null) this.takeItem(gun);
  }
  // Food and water are used up at once, needed or not
  takeItem(item) {
    if (item.food > 0) this.eatFood(item.food);
    if (item.water > 0) this.waterNeed = Math.max(0, this.waterNeed - item.water);
    if (item.food === 0 && item.water === 0) this.inventory.push(item);
  }

  canHunt(q) {
    if (q === null || !q.alive || !ecosystem.huntsNow(this.typeId)) return false;
    return q === ecosystem.avatar ? q.isPreyFor(this.typeId) : (NIGHT_PREY_MASK[this.typeId] & (1 << q.typeId)) !== 0;
  }

  mayAttack(q) {
    if (this.spec.pack !== true) return true;
    return this.packMassKg >= q.bodyMassKg() || this.packHeightM >= q.bodyHeightM();
  }

  steerHunt() {
    const q = this.quarry, now = ecosystem.time;
    if (!this.canHunt(q)) {
      this.quarry = null; this.priority = null; this.sprinting = false;
      this.actionTimer = 0;
      return;
    }
    if (this.pouncing(now)) return;
    this.focusX = q.position.x; this.focusZ = q.position.z;
    this.aimAtFocus();
    this.moving = !this.strikes(q.position.x, q.position.z);   // it stops where its jaws reach
    // At a run its turning circle is wider than its reach, so it slows down to turn
    if (this.strikeAt !== null) this.sprinting = Math.abs(shortestTurn(this.targetHeading - this.heading)) < this.turnRate / 4;
    const P = this.pounceSpec;
    if (P === undefined || now < this.nextPounceAt || now < this.heldUntil()) return;
    const dx = this.focusX - this.position.x, dz = this.focusZ - this.position.z, reach = this.leapLength(P);
    if (dx * dx + dz * dz > reach * reach) return;
    this.pounceAt = this.moveAt = now;
    this.playing = P;
    this.nextPounceAt = now + P.moveS + P.cooldownS;
    this.bumpScale = 1;
  }

  // Whether a body at x, z is where this one's attack lands
  strikes(x, z) {
    const S = this.strikeAt, { x: ownX, z: ownZ } = this.position;
    if (S === null) return false;
    return tools.distSq(x, z, ownX + Math.sin(this.facingAngle) * S.aheadM, ownZ + Math.cos(this.facingAngle) * S.aheadM) < S.radiusM * S.radiusM;
  }

  pouncing(now) {
    const P = this.pounceSpec;
    return P !== undefined && now - this.pounceAt < P.moveS;
  }

  leapSpeed(P) { return P.leapOver * this.sprintSpeed(); }
  leapLength(P) { return this.leapSpeed(P) * P.moveS * (1 - P.leapAt); }

  pounceStep() {
    const now = ecosystem.time;
    if (!this.pouncing(now)) return -1;
    const P = this.pounceSpec;
    if ((now - this.pounceAt) / P.moveS < P.leapAt) return 0;
    const q = this.quarry, flight = this.leapSpeed(P) * this.bumpScale * NPC_TICK_S;
    if (q === null) return flight;   // the hunt ended mid-air, but the leap carries on
    this.headingDir();
    const along = (q.position.x - this.position.x) * this._dirSin + (q.position.z - this.position.z) * this._dirCos;
    return tools.clamp(along - Ecosystem.CONTACT_DIST * POUNCE_LAND_SHORT, 0, flight);
  }

  searchByRules(grid) {
    const T = this.targets;
    for (const sense of SENSES) T[sense].known = false;
    this.avoidNeed = 0;
    this.quarry = null;
    this.onSight = null;
    // While it hunts, night prey is quarry even if fled by day
    const quarryMask = ecosystem.huntsNow(this.typeId) ? NIGHT_PREY_MASK[this.typeId] : 0;

    this.scanNeighbours(grid, quarryMask);
    const { predator, mate, packHunter, shootOnSight } = _scan;
    if (predator.animal) { this.seen(T.predator, predator.animal.position); this.avoidNeed = Infinity; }
    if (mate.animal) this.seen(T.mate, mate.animal.position);
    this.onSight = shootOnSight.animal;
    this.assessPlayer(predator.d2);
    this.assessAimer(predator.d2);
    // A pack hunter joins the nearest packmate's attack unless its own pick ranks ahead
    if (packHunter.animal) {
      const joined = packHunter.animal.quarry;
      addPrey(joined, this.groundD2(joined.position), -1, 0);
    }
    this.packMassKg = _scan.packKg; this.packHeightM = _scan.packM;
    this.choosePrey(quarryMask);
    this.findPlantAndWater();
    for (const best of [predator, mate, packHunter, shootOnSight]) best.clear();   // lets go of the references
  }

  groundD2(spot) {
    const dx = spot.x - this.position.x, dz = spot.z - this.position.z;
    return dx * dx + dz * dz;
  }

  scanNeighbours(grid, quarryMask) {
    const x = this.position.x, z = this.position.z, r = this.visionDistance, vd = this.visionDistSq;
    const foodId = this.foodId, typeId = this.typeId;
    // An armed animal stands against some species it would otherwise flee
    const armed = this.gun !== null, sightMask = armed ? ecosystem.shotOnSightMask : 0, standMask = armed ? ARMED_STANDS_MASK[typeId] : 0;
    const huntedBy = HUNTED_BY_MASK[typeId] & ~quarryMask & ~standMask;
    const pack = this.spec.pack === true;       // true means packmates are summed
    const joins = quarryMask !== 0 && pack;     // true means it looks for packmates' hunts to join
    const { predator, mate, packHunter, shootOnSight } = _scan;
    _scan.packKg = this.bodyMassKg(); _scan.packM = this.bodyHeightM();   // the sums start with this animal's own body
    _nPrey = 0;

    const preyMask = quarryMask | (foodId >= 0 ? 1 << foodId : 0);
    for (let kind = 0; kind < _roleOfKind.length; kind++) {
      const id = kind >> 1, typeBit = 1 << id;
      _roleOfKind[kind] = (preyMask & typeBit) !== 0 ? ROLE.prey : (sightMask & typeBit) !== 0 ? ROLE.onSight :
        (huntedBy & typeBit) !== 0 ? ROLE.predator : id !== typeId ? ROLE.none : pack ? ROLE.packmate :
        (kind & 1) !== (this.kindId & 1) ? ROLE.mate : ROLE.none;
    }
    for (const near of _near) near.n = 0;

    const { x: filedX, z: filedZ, col, kind: kinds, body, rowStart } = grid;
    const slackM = Math.sqrt(ecosystem.drift2) + SCAN_SLACK_M, reachSq = (r + slackM) * (r + slackM);
    const c0 = grid.colOf(x - r), c1 = grid.colOf(x + r);
    for (let row = Math.max(0, grid.rowOf(z - r)), last = Math.min(grid.rows - 1, grid.rowOf(z + r)); row <= last; row++) {
      for (let e = rowStart[row], end = rowStart[row + 1]; e < end; e++) {
        if (col[e] > c1) break;   // a row runs in column order
        const role = _roleOfKind[kinds[e]];
        if (role === ROLE.none || col[e] < c0) continue;
        const fx = filedX[e] - x, fz = filedZ[e] - z, filedD2 = fx * fx + fz * fz;
        if (filedD2 > reachSq) continue;
        if (role >= ROLE.onSight) { _near[role].add(e, filedD2); continue; }
        const other = body[e];
        if (other === this || !other.alive) continue;
        const d2 = this.groundD2(other.position);
        if (d2 > vd) continue;
        if (role === ROLE.prey) { addPrey(other, d2, e, 1); continue; }
        _scan.packKg += other.bodyMassKg(); _scan.packM += other.bodyHeightM();
        if (joins && other.priority === 'hunt' && this.canHunt(other.quarry)) this.takeIfSeen(packHunter, other, d2, e);
        if (other.sex !== this.sex) this.takeIfSeen(mate, other, d2, e);
      }
    }
    this.takeNearest(shootOnSight, _near[ROLE.onSight], body, slackM);
    this.takeNearest(predator, _near[ROLE.predator], body, slackM);
    this.takeNearest(mate, _near[ROLE.mate], body, slackM);
  }

  // Nearest as filed first, so few are loaded and fewer need a sight test. None filed slackM past the pick can beat it
  takeNearest(best, near, body, slackM) {
    const { entry, d2: filedD2, n } = near;
    for (;;) {
      let next = -1, nextD2 = Infinity;
      for (let i = 0; i < n; i++) if (filedD2[i] < nextD2) { next = i; nextD2 = filedD2[i]; }
      if (next < 0 || Math.sqrt(nextD2) - slackM > Math.sqrt(best.d2)) return;
      filedD2[next] = Infinity;
      const other = body[entry[next]];
      if (other === this || !other.alive) continue;
      const d2 = this.groundD2(other.position);
      if (d2 <= this.visionDistSq) this.takeIfSeen(best, other, d2, entry[next]);
    }
  }

  // The costly sight test runs last
  takeIfSeen(best, other, d2, key) {
    if (best.yieldsTo(d2, key) && this.inSight(other.position.x, other.position.y, other.position.z)) best.take(other, d2, key);
  }

  // By species as a predator, or as prey by night
  assessPlayer(predatorD2) {
    const player = ecosystem.avatar, now = ecosystem.time;
    const isPrey = player.isPreyFor(this.typeId);
    const isThreat = player.isThreatTo(this.typeId);
    if (!isThreat) this.playerNoticedAt = NaN;
    if (!isThreat && !isPrey) return;
    const at = player.position, d2 = this.groundD2(at), inRange = d2 <= this.visionDistSq;
    if (!isThreat) {
      if (inRange) addPrey(player, d2, -1, 1);   // the avatar never wins a tie
      return;
    }
    // After a reaction delay it flees for as long as the threat stays in sight
    const visible = inRange && this.inSight(at.x, at.y, at.z);
    if (!visible) this.playerNoticedAt = NaN;
    else if (Number.isNaN(this.playerNoticedAt) && this.inFov(at.x, at.y, at.z)) this.playerNoticedAt = now;
    const reacted = now >= this.playerNoticedAt + NPC_REACT_S;   // false while playerNoticedAt is NaN
    if (visible && reacted && d2 <= predatorD2) { this.seen(this.targets.predator, at); this.avoidNeed = Infinity; }
  }

  // Aiming alone makes the player or an armed person a threat, after the reaction delay
  assessAimer(predatorD2) {
    const aimer = this.aimer, now = ecosystem.time;
    if (aimer === null || !aimer.alive || now < this.avoidAimerFrom || now >= this.avoidAimerUntil) return;
    const at = aimer.position, d2 = this.groundD2(at);
    if (d2 > this.visionDistSq || d2 > predatorD2 || !this.inSight(at.x, at.y, at.z)) return;
    this.seen(this.targets.predator, at);
    this.avoidNeed = Infinity;
  }

  // Smallest then nearest, or biggest then nearest for a kind with biggestPreyFirst. Night prey is hunted, while food is only chased when hunger leads
  choosePrey(quarryMask) {
    const order = this.spec.biggestPreyFirst ? -1 : 1;
    for (let i = 0; i < _nPrey; i++) _preyRank[i] = this.mayAttack(_preyObj[i]) ? order * Animal.preySize(_preyObj[i]) : Infinity;
    let best = null;
    // The best one left is tried first, so a sight test is only repeated when something blocked it
    for (;;) {
      let at = -1, atRank = Infinity, atD2 = Infinity;
      for (let i = 0; i < _nPrey; i++) {
        const rank = _preyRank[i], d2 = _preyD2[i];
        if (rank === Infinity) continue;
        if (Animal.preyAhead(rank, d2, atRank, atD2) || (at >= 0 && rank === atRank && d2 === atD2 && _preyKey[i] > _preyKey[at])) { at = i; atRank = rank; atD2 = d2; }
      }
      if (at < 0) break;
      const prey = _preyObj[at];
      if (_preySight[at] === 0 || this.inSight(prey.position.x, prey.position.y, prey.position.z)) { best = prey; break; }
      _preyRank[at] = Infinity;
    }
    for (let i = 0; i < _nPrey; i++) _preyObj[i] = null;
    this.prey = best;
    if (best === null) return;
    const isQuarry = best === ecosystem.avatar ? best.isPreyFor(this.typeId) : (quarryMask & (1 << best.typeId)) !== 0;
    if (isQuarry) this.quarry = best;
    this.seen(this.targets.food, best.position);
  }

  findPlantAndWater() {
    const x = this.position.x, z = this.position.z, r = this.visionDistance, vd = this.visionDistSq;
    const plant = this.food === 'plant' ? ecosystem.plantSight.nearest(x, z, r, vd, true) : null;
    if (plant) this.seen(this.targets.food, plant.position);
    if (Math.hypot(x - this._dryX, z - this._dryZ) + r < this._dryM) return;   // it has not walked far enough to see any
    const water = ecosystem.waterSight.nearest(x, z, r, vd, false);
    if (water) this.seen(this.targets.water, water.position);
    else { this._dryX = x; this._dryZ = z; this._dryM = ecosystem.metresToWater(x, z); }
  }

  inSight(tx, ty, tz) {
    return !cover.blocks(this.position.x, this.eyeY(), this.position.z, tx, ty, tz);
  }

  stepLength() {
    const leap = this.pounceStep();
    if (leap >= 0) return leap;
    const ms = this.runs() ? this.sprintSpeed() : this.moveSpeed() * this.speedScale * NPC_UNIT;
    return (this.submerged ? ms * this.WATER_SPEED_FACTOR : ms) * this.bumpScale * NPC_TICK_S;
  }

  sprintSpeed() { return this.gaits.run * this.paceShare; }   // m/s, slower for a heavier person as the player's is

  // Slides along walls like the car
  moveByRules(step) {
    const p = this.position, w = Animal._wallPos;
    const feet = this._b ?? baseAt(p.x, p.z);
    const n = Math.max(1, Math.ceil(step / NPC_SUBSTEP));
    const b0 = this.bumpScale || 1;
    const d0 = step / n;
    for (let k = 0; k < n; k++) {
      const d = d0 * (this.bumpScale / b0);
      this.headingDir();
      const fx = this._dirSin, fz = this._dirCos;
      p.x = ecosystem.fitX(p.x + fx * d);
      p.z = ecosystem.fitZ(p.z + fz * d);
      if (this.bodyR <= NPC_RADIUS) {   // the cells only know walls within NPC_RADIUS
        this._wallFreeCell = wallFreeCell(p.x, p.z, this._wallFreeCell);
        if (!Number.isNaN(this._wallFreeCell)) continue;
      }
      w.set(p.x, 0, p.z);
      if (!resolveCollisions(w, this.bodyR, feet, feet + this.clearH, STEP_UP)) continue;
      const px = w.x - p.x, pz = w.z - p.z;
      p.x = w.x; p.z = w.z;
      const len = Math.hypot(px, pz);
      if (len < 1e-6) continue;
      const nx = px / len, nz = pz / len;
      const dot = fx * nx + fz * nz;
      if (dot < 0) this.bumpScale *= 1 - dot * dot;
      if (Math.abs(dot) < CAR_GLANCE) {
        let tx = -nz, tz = nx;
        if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
        const dy = shortestTurn(Math.atan2(tx, tz) - this.heading);
        this.heading = this.targetHeading = wrapAngle(this.heading + dy * CAR_ALIGN);
      }
    }
  }

  seen(target, spot) {
    const dx = spot.x - this.position.x, dy = spot.y - this.eyeY(), dz = spot.z - this.position.z;
    const h = Math.hypot(dx, dz) || 1;
    target.see(spot, dx / h, dz / h, dy / Math.hypot(h, dy), Math.min(1, h / this.visionDistance));
  }

  // Roughly straight on, turning further with each try that is blocked
  aheadCoords() {
    const { turnRad, legM: [shortest, longest], clearM } = this.spec.wander, tries = 12;
    for (let k = 0; k < tries; k++) {
      const spread = turnRad + (Math.PI - turnRad) * k / (tries - 1);
      const angle = this.heading + (Math.random() * 2 - 1) * spread, leg = tools.random(shortest, longest);
      const dx = Math.sin(angle), dz = Math.cos(angle), { x, z } = this.position;
      if (!isOpen(x + dx * clearM, z + dz * clearM) || !isOpen(x + dx * leg, z + dz * leg)) continue;
      this.focusX = x + dx * leg; this.focusZ = z + dz * leg;
      return true;
    }
    return false;
  }

  // Where the player is now, so it keeps coming back as they travel. It still has to see them before it hunts
  coordsByPlayer({ share, ringM: [nearest, farthest] }) {
    if (Math.random() >= share) return false;
    const { x, z } = ecosystem.avatar.position;
    for (let k = 0; k < 10; k++) {
      const angle = Math.random() * Animal.TWO_PI, far = tools.random(nearest, farthest);
      const toX = x + Math.sin(angle) * far, toZ = z + Math.cos(angle) * far;
      if (toX < ecosystem.minX || toX > ecosystem.maxX || toZ < ecosystem.minZ || toZ > ecosystem.maxZ || !isOpen(toX, toZ)) continue;
      this.focusX = toX; this.focusZ = toZ;
      return true;
    }
    return false;
  }

  newExploreCoords() {
    if (this.spec.wander && this.aheadCoords()) return;
    if (this.spec.roamsByPlayer && this.coordsByPlayer(this.spec.roamsByPlayer)) return;
    for (let k = 0; k < 10; k++) {
      this.focusX = tools.random(ecosystem.minX, ecosystem.maxX);
      this.focusZ = tools.random(ecosystem.minZ, ecosystem.maxZ);
      if (isOpen(this.focusX, this.focusZ)) return;
    }
  }

  static _wallPos = new THREE.Vector3();

  // Stepped, so near-equal prey tie and the nearer one wins
  static preySize(q) { return Math.round(q.bodyMassKg() / PREY_SIZE_STEP_KG); }
  // Lower rank first, then nearer
  static preyAhead(rank, d2, rankB, d2B) { return rank < rankB || (rank === rankB && d2 < d2B); }

  move() {
    const lift = this.footLift() * NPC_UNIT;
    const free = ecosystem.time >= this.heldUntil();   // true means not held by a fight move or a knockdown
    // A fighter turns in place, so this runs even when standing
    if (free && this.heading !== this.targetHeading) {
      this.heading = turnToward(this.heading, this.targetHeading, this.turnRate * NPC_TICK_S);
    }
    // A person trading blows turns to face the other one, though the fight holds their feet
    const squaresUp = this.fist !== null && this.fist.reachM > 0 && ecosystem.time < this.fightUntil && !this.isDown(ecosystem.time);
    if (squaresUp) this.heading = turnToward(this.heading, this.fist.bearing, FIST_TURN_RATE * NPC_TICK_S);
    if (free || squaresUp) this.facingAngle = this.heading;
    if (this.moving && free) {
      const step = this.stepLength();
      this.headingDir();
      const sx = this._dirSin * step, sz = this._dirCos * step;
      const n = Math.ceil(step / NPC_SUBSTEP);
      if (!this.brain) {
        this.moveByRules(step);
      } else if (n <= 1) {
        // Ecosystem.collide settles walls for a walking step
        this.position.x = ecosystem.fitX(this.position.x + sx);
        this.position.z = ecosystem.fitZ(this.position.z + sz);
      } else {
        let x = this.position.x, z = this.position.z;
        for (let k = 0; k < n; k++) {
          const nx = ecosystem.fitX(x + sx / n);
          const nz = ecosystem.fitZ(z + sz / n);
          if (!occ.blockedAt(nx, nz)) { x = nx; z = nz; }
          else if (!occ.blockedAt(nx, z)) x = nx;
          else if (!occ.blockedAt(x, nz)) z = nz;
          else break;
        }
        this.position.x = x; this.position.z = z;
      }
    }
    const g = surfaceFor(this, this.position.x, this.position.z);
    const floatY = -this._fd;
    this.floating = g < floatY;
    this.submerged = g < 0;
    this.position.y = this._b + (this.floating ? floatY : g) + lift;
  }

  update(now, grid) {
    this.waterNeed += this.waterIncrement;
    this.foodNeed += this.foodIncrement;
    if (!this.isAdult && ecosystem.ticks - this.birthTick >= NPC_MATURITY_TICKS) {
      this.isAdult = true;
      this.ageBase = NPC_ADULT_AGE;
      this.ageBaseTick = ecosystem.ticks;
    }
    this.lookForMate = this.mateReady(now);
    const rn = this.reproductionNeed;
    this.reproductionNeed = !this.lookForMate ? 0
      : this.brain ? Math.min(rn + rn, REPRO_NEED_MAX) : rn + this.reproductionIncrement;
    this.health -= (now - this.tob) * this.ageDepl
      + this.waterNeed * 0.0001
      + this.foodNeed * 0.0001;
    this.avoidNeed = 0;
    if (this.health <= Animal.DEATH_HEALTH) { this.alive = false; return; }
    regenStep(this, this.maxHealth, NEED_FULL, Animal.DRINK_SHARE_PER_S, NPC_TICK_S);
    if (this.fleeFrom !== null && now >= this.heldUntil()) this.fleeAttacker();

    if (!this.brain) {
      // Decisions are staggered so they do not land on the same tick
      if (--this.actionTimer <= 0 && !this.pouncing(now)) {
        this.thinkByRules(grid);
        this.actionTimer = this.ACTION_HOLD;
      }
      this.steerByRules();
    } else if (this.brawling || this.brawlFoe(now) !== null) {
      this.steerBrawl(now);   // over the brain, until it ends the brawl
    } else if (--this.actionTimer <= 0) {
      // Credit the held decision before making the next
      this.learnFromLastDecision();
      this.think(grid);
      this.actionTimer = this.ACTION_HOLD;
    }
    this.move();
    if (this.gun !== null) this.shootStep(now);
  }

  // A fed shooter stops hunting until hungry again
  shootTarget(now) {
    const fight = this.fightTarget(now);
    if (fight !== null) return fight;
    const hungry = this.foodNeed >= RULE_PEOPLE.huntHungerShare * NEED_FULL;   // true means hungry enough to hunt
    if (hungry && this.priority === 'food' && this.canShoot(this.prey)) return this.prey;
    return null;
  }
  // The last attacker, a looter's player, then people it shoots on sight once its kills are looted
  fightTarget(now) {
    if (now < this.foeUntil && this.canShoot(this.foe)) return this.foe;
    if (this.looter && this.canShoot(ecosystem.avatar)) return ecosystem.avatar;   // alive only in Survivor play
    if (this.killsToLoot.length === 0 && this.canShoot(this.onSight)) return this.onSight;
    return null;
  }
  canShoot(t) {
    if (t === null || !t.alive) return false;
    const dx = t.position.x - this.position.x, dz = t.position.z - this.position.z, r = RULE_PEOPLE.rangeM;
    return dx * dx + dz * dz <= r * r && this.inSight(t.position.x, t.position.y, t.position.z);
  }

  // A kill feeds the shooter, as a coyote's bite does
  shootStep(now) {
    if (now < this.nextShotAt || this.isDown(now)) return;
    const t = this.shootTarget(now);
    if (t === null) { this.pairShotDue = false; return; }   // a lost target drops a pending second shot
    const ex = this.position.x, ey = this.eyeY(), ez = this.position.z;
    const dx = t.position.x - ex, dy = Projectiles.centreY(t) - ey, dz = t.position.z - ez, len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    const S = this.aimErrorRad;
    const bearing = Math.atan2(dx, dz), off = bearing - this.facingAngle;
    this.headToward(t.position.x, t.position.z, 1);
    if (t.type === 'human') t.aimedAtBy(this, now);
    if (Math.abs(shortestTurn(off)) > RULE_PEOPLE.fireConeRad) return;
    const yaw = bearing + (Math.random() * 2 - 1) * S, pitch = Math.asin(dy / len) + (Math.random() * 2 - 1) * S;
    if (this.looter && t === ecosystem.avatar) this.lootMark = t;   // its body is this looter's once dead
    ecosystem.projectiles.fire(this, ex, ey, ez, Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch),
      this.gun, true, true);
    sound.emit('gunshot', ex, ey, ez, this);
    this.lastShotAt = now;
    this.scheduleNextShot(now);
  }
  // Only a volley's last shot waits restS
  scheduleNextShot(now) {
    const startsPair = !this.pairShotDue && Math.random() < RULE_PEOPLE.pairShare;   // true means this shot opens a pair
    const [lo, hi] = startsPair ? RULE_PEOPLE.pairGapS : RULE_PEOPLE.restS;
    this.pairShotDue = startsPair;
    this.nextShotAt = now + lo + Math.random() * (hi - lo);
  }

  // The mean of health, food and water gained
  learnFromLastDecision() {
    const gained = (this.health - this.prevHealth)
      + (this.prevFoodNeed - this.foodNeed)
      + (this.prevWaterNeed - this.waterNeed);
    const reward = gained / (3 * this.startHealth * 0.05);
    this.brain.adjustWeights(tools.clamp(reward, -1, 1));
    this.prevHealth = this.health;
    this.prevWaterNeed = this.waterNeed;
    this.prevFoodNeed = this.foodNeed;
  }

  // `feeds` is false for bump impacts, which are not kills for food
  takeHit(attacker, damage, feeds = true) {
    this.health -= damage;
    this.noEatUntil = ecosystem.time + NPC_HIT_NO_EAT_S;
    if (this.health <= Animal.DEATH_HEALTH) {
      this.alive = false;
      if (feeds) attacker.feedOn(this);
    } else { this.rollBone(damage); this.answerHit(attacker); }
  }

  strike(target) {
    this.headToward(target.position.x, target.position.z, 1);
    startFightMove(this, NPC_FIGHT_MOVES[this.type], ecosystem.time);
    if (this.fist) aimFist(this, target);
  }

  answerHit(attacker) {
    const move = NPC_FIGHT_MOVES[this.type], now = ecosystem.time;
    if (this.gun !== null && attacker !== this) {   // a car hit came from its driver, the player
      this.foe = attacker.type === 'car' ? ecosystem.avatar : attacker;
      this.foeUntil = now + RULE_PEOPLE.foeS;
    }
    if (this.gun === null && attacker.gun) this.fleeAimer(attacker, now);   // shot by an armed person, so it knows without seeing
    if (!move.flees || now < this.fleeUntil) return;
    this.headToward(attacker.position.x, attacker.position.z, -1);
    startFightMove(this, move, now);
    this.fleeFrom = attacker;
    this.fleeUntil = now + move.moveS + move.fleeS;
  }

  fleeAttacker() {
    const f = this.fleeFrom;
    this.fleeFrom = null;
    this.seen(this.targets.predator, f.position);
    this.priority = 'predator';
    this.headToward(f.position.x, f.position.z, -1);
    this.sprinting = true;
    this.speedScale = this.bumpScale = 1;
    this.moving = true;
    this.actionTimer = this.ACTION_HOLD;
  }

  // The armed shoot back, and the unarmed flee an aimer in their field of view
  aimedAtBy(aimer, now) {
    if (this.brain !== null) return;
    if (this.gun !== null) { this.foe = aimer; this.foeUntil = now + RULE_PEOPLE.foeS; return; }
    const p = aimer.position;
    if (this.inFov(p.x, p.y, p.z)) this.fleeAimer(aimer, now);
  }
  // Aiming again while the threat is pending or running only extends it
  fleeAimer(aimer, now) {
    if (this.brain !== null) return;
    this.aimer = aimer;
    if (!(now < this.avoidAimerUntil)) this.avoidAimerFrom = now + NPC_REACT_S;
    this.avoidAimerUntil = Math.max(this.avoidAimerFrom, now) + RULE_PEOPLE.foeS;
  }

  // `sign` is 1 toward and -1 away
  headToward(x, z, sign) {
    const dx = (x - this.position.x) * sign, dz = (z - this.position.z) * sign;
    if (dx === 0 && dz === 0) return;
    const a = wrapAngle(Math.atan2(dx, dz));
    this.targetHeading = a;
    if (this.turnRate === Infinity) this.heading = this.facingAngle = a;
  }

  // Health comes back by regenStep only. In Apocalypse a person shot dead is looted, not eaten
  feedOn(victim) {
    if (ecosystem.apocalypse && this.gun !== null && victim.type === 'human') this.killsToLoot.push(victim);
    else this.eatFood(victim.startHealth);
  }
  eatFood(food) {
    this.foodNeed = Math.max(0, this.foodNeed - food);
    this.dietWater(food);
  }

  dietWater(food) {
    const perFood = DIET_WATER_SHARE * this.waterIncrement / this.foodIncrement;
    this.waterNeed = Math.max(0, this.waterNeed - food * perFood);
  }

  ageYears() {
    return this.ageBase + (ecosystem.ticks - this.ageBaseTick) / NPC_TICKS_PER_YEAR;
  }

  growthScale() {
    const growth = this.isAdult ? 1 : Math.min(1, (ecosystem.ticks - this.birthTick) / NPC_MATURITY_TICKS);
    return GROWTH_MIN_SCALE + (1 - GROWTH_MIN_SCALE) * growth;
  }
  rigScale() { return this.growthScale() * NPC_UNIT * this.heightScale; }
  // A young body's centre sits lower by the lift it has not grown into
  originY() { return this.position.y - (1 - this.growthScale()) * this.footLift() * NPC_UNIT; }

  bodyHeightM() {
    return this.adultHeightM() * this.growthScale();
  }

  // The speed gene and look are fixed for life, so these are computed once instead of per call
  setBodyRates() {
    this.paceShare = this.look ? this.look.pace : 1;
    this.moveSpeedPerS = this.speed * this.paceShare;
    // Each factor is relative to its species reference
    this.foodIncrement = this.startHealth * NPC_FOOD_PER_HEALTH_TICK * (this.speed / this.spec.speed) * this.strength *
      this.toughness * (this.massAtHeightKg(this.adultHeightM()) / REF_ADULT_KG[this.type]);
    this.reproductionIncrement = this.foodIncrement * REPRO_NEED_SHARE;
  }
  setToughness(t) {
    this.toughness = t;
    this.maxHealth = this.health = this.startHealth * t;
  }
  // -1 is the type id for plants or nothing
  setFood(food) {
    this.food = food;
    this.foodId = NPC_TYPE_IDS[food] ?? -1;
  }
  // Toughness divides the chance only below the sure share
  rollBone(damage) {
    if (this.brokenBone) return;
    const sure = damage >= BROKEN_BONE.sureDamageShare * this.maxHealth;   // true always breaks, false rolls the chance
    if (sure || Math.random() < BROKEN_BONE.chanceBelowSure / this.toughness) this.brokenBone = true;
  }
  runs() { return this.sprinting && !this.brokenBone; }
  pace() { return this.paceShare; }
  moveSpeed() { return this.moveSpeedPerS; }
  jumpSpeed(baseSpeed) { return bodyJumpSpeed(baseSpeed, this.pace()); }

  // Animals at the reference man's lean share
  fightMassKg() {
    return this.type === 'human' ? humanFightMassKg(this.sex, this.look, this.bodyHeightM())
      : this.bodyMassKg() * NPC_ANIMAL_FIGHT_SHARE;
  }

  condition() { return conditionShare(this.health, this.maxHealth, this.foodNeed, this.waterNeed); }
  heldUntil() { return Math.max(this.fightUntil, this.downUntil); }
  // It neither attacks nor mates, though the brain still thinks
  isDown(now) { return now < this.downUntil; }
  groundSpeed(now) { return this.moving && now >= this.heldUntil() ? this.stepLength() / NPC_TICK_S : 0; }
  speedAlong(nx, nz, now) { return (Math.sin(this.heading) * nx + Math.cos(this.heading) * nz) * this.groundSpeed(now); }
  knockable() { return this.alive; }
  // The avatar has its own rule, since it can be airborne
  braced() { return true; }

  bodyMassKg() { return this.massAtHeightKg(this.bodyHeightM()); }
  // Animals scale by the cube of their height ratio
  massAtHeightKg(h) {
    if (this.type === 'human') return humanMassKg(this.sex, this.look, h);
    const k = h / NPC_SIZE[this.type][this.sex][0];
    return NPC_REF_MASS_KG[this.type][this.sex] * k * k * k;
  }
  adultHeightM() { return this.heightScale * NPC_SIZE[this.type].rig * NPC_UNIT; }

  setSizeZ(z) {
    this.sizeZ = tools.clamp(z, -NPC_SIZE_Z_MAX, NPC_SIZE_Z_MAX);
    const sz = NPC_SIZE[this.type], [mean, std] = sz[this.sex];
    this.heightScale = (mean + std * this.sizeZ) / (sz.rig * NPC_UNIT);
  }

  mateFill(now) {
    return this.isAdult ? (now - this.lastChildTime) / this.childGracePeriod : 0;
  }
  mateReady(now) {
    return this.isAdult && this.mateFill(now) >= 1;
  }

  mate(partner) {
    const mm = this.mutationMulti;
    const lo = Math.max(0.1, 1 - mm);
    const hi = Math.min(1.1, 1 + mm);
    const rand = () => tools.random(lo, hi);

    const mother = this.sex === 'female' ? this : partner;
    const child = new Animal(
      [mother.position.x, mother.position.y,
      mother.position.z + this.spec.childDrop * NPC_UNIT],
      this.type
    );
    child.isAdult = false;
    child.birthTick = ecosystem.ticks;
    child.home = mother.home;

    child.speed = ((this.speed + partner.speed) / 2) * rand();
    child.strength = ((this.strength + partner.strength) / 2) * rand();
    child.setToughness(((this.toughness + partner.toughness) / 2) * rand());
    child.visionDistance = ((this.visionDistance + partner.visionDistance) / 2) * rand();
    child.visionDistSq = child.visionDistance * child.visionDistance;
    child.setFov(
      ((this.fovH + partner.fovH) / 2) * rand(),
      ((this.fovV + partner.fovV) / 2) * rand()
    );
    child.eyeOffset = (this.eyeOffset + partner.eyeOffset) / 2;
    child.mutationMulti = ((this.mutationMulti + partner.mutationMulti) / 2)
      * (0.9 + Math.random() * 0.2);

    // Mid-parent, plus noise sized to keep the population's variance at 1
    const midZ = (this.sizeZ + partner.sizeZ) / 2, h = NPC_SIZE_HERITABILITY;
    child.setSizeZ(h * midZ + Math.sqrt(1 - h * h / 2) * tools.gauss());
    if (child.look) inheritHumanLook(child.look, this.look, partner.look);
    child.setBodyRates();   // speed, strength, toughness and look are final from here

    if (child.brain && this.brain && partner.brain) {   // a child rolled brainless stays so
      const ParentBrain = Math.random() < 0.5 ? this.brain : partner.brain;
      const childMasks = brains.mutateMasks(ParentBrain.getMasks(), ParentBrain.inputDims,
        ParentBrain.outputDims, child.mutationMulti / 0.5);
      child.brain = new SpikingNetwork(
        ParentBrain.inputDims,
        ((this.brain.learningRate + partner.brain.learningRate) / 2)
        * (0.5 + Math.random()),
        ParentBrain.weightDecay,
        childMasks
      );
    }

    child.generation = Math.max(this.generation, partner.generation) + 1;

    const now = ecosystem.time;
    this.lastChildTime = now;
    this.lookForMate = false;
    this.reproductionNeed = 0;
    partner.lastChildTime = now;
    partner.lookForMate = false;
    partner.reproductionNeed = 0;

    return child;
  }

  eatPlant(plant) {
    const nutrition = plant.maxHealth * PLANT_BITE_NUTRITION;
    this.foodNeed = Math.max(0, this.foodNeed - nutrition * 0.01);
    this.dietWater(nutrition * 0.01);
    plant.health -= 1;
    plantView.touch(plant);
    if (plant.health <= 0) { plant.alive = false; ecosystem.plantsDied = true; }
  }

  eatBox() {
    this.dietWater(this.foodNeed);
    this.foodNeed = 0;
  }

  static DRINK_SHARE_PER_S = 1 / NPC_DRINK_SECONDS;   // share of the water bar, also the regen rate
  drinkWater() {
    this.waterNeed = Math.max(0, Math.min(this.waterNeed, NEED_FULL) - NEED_FULL * Animal.DRINK_SHARE_PER_S * NPC_TICK_S);
  }
}

// Filled by the plant renderer, so the sim needs none
export const plantView = { add: null, remove: null, touch: null, pending: false };

class Plant extends Entity {
  constructor(position) {
    super(position, 'plant');
    this.health = PLANT_MAX_HEALTH;
    this.maxHealth = PLANT_MAX_HEALTH;
    const x = this.position.x, z = this.position.z;
    this.position.y = surfaceY(x, z) - 3 * NPC_UNIT;
    this._slot = -1;
    this._cell = null;
    this._sightKey = -1;
    this._gridKey = -1;
    plantView.add(this);
  }

  remove() { plantView.remove(this); }

  update() {
    // Past MAX_INSTANCES, so retry each tick for a freed slot
    if (this._slot < 0) plantView.add(this);
  }
}

// Infinity on a miss
function cylinderHit(ax, ay, az, dx, dy, dz, cx, cz, r, lo, hi) {
  const fx = ax - cx, fz = az - cz, a2 = dx * dx + dz * dz, c = fx * fx + fz * fz - r * r;
  let t0 = 0, t1 = 1;
  if (a2 < 1e-12) { if (c > 0) return Infinity; }   // straight up or down, so only the circle test matters
  else {
    const b = fx * dx + fz * dz, disc = b * b - a2 * c;
    if (disc < 0) return Infinity;
    const s = Math.sqrt(disc);
    t0 = Math.max(0, (-b - s) / a2); t1 = Math.min(1, (-b + s) / a2);
  }
  return clipSpanY(t0, t1, ay, dy, lo, hi);
}

function capsuleHit(ax, ay, az, dx, dy, dz, p, q, r) {
  const ex = q[0] - p[0], ey = q[1] - p[1], ez = q[2] - p[2], fx = ax - p[0], fy = ay - p[1], fz = az - p[2];
  const ee = ex * ex + ey * ey + ez * ez, ed = ex * dx + ey * dy + ez * dz, ef = ex * fx + ey * fy + ez * fz;
  const a = ee * (dx * dx + dy * dy + dz * dz) - ed * ed, b = ee * (dx * fx + dy * fy + dz * fz) - ef * ed;
  const c = ee * (fx * fx + fy * fy + fz * fz - r * r) - ef * ef, disc = b * b - a * c;
  if (c <= 0 && ef >= 0 && ef <= ee) return 0;   // starts inside
  if (a > 1e-9 && disc >= 0) {
    const t = (-b - Math.sqrt(disc)) / a, along = ef + t * ed;
    if (t >= 0 && t <= 1 && along >= 0 && along <= ee) return t;
  }
  return Math.min(sphereHit(ax, ay, az, dx, dy, dz, p[0], p[1], p[2], r), sphereHit(ax, ay, az, dx, dy, dz, q[0], q[1], q[2], r));
}

function turnAboutX(p, y0, z0, angle) {
  if (angle === 0) return;
  const c = Math.cos(angle), s = Math.sin(angle), y = p[1] - y0, z = p[2] - z0;
  p[1] = y0 + y * c - z * s; p[2] = z0 + y * s + z * c;
}

const _hitPose = { keys: {} }, _hitP = [0, 0, 0], _hitQ = [0, 0, 0];
const _rigHit = { t: Infinity, zone: null };
// In the animal's rig units, so the capsules are posed as the body is drawn
function animalHit(a, now, ax, ay, az, dx, dy, dz, out = _rigHit) {
  const rig = fallRigOf(a), pose = boxRigPose(a, now, rig, _hitPose), move = pose.move, k = 1 / a.rigScale();
  const cy = Math.cos(a.facingAngle) * k, sy = Math.sin(a.facingAngle) * k, cr = Math.cos(pose.roll), sr = Math.sin(pose.roll);
  const X = ax - a.position.x, Z = az - a.position.z, x = X * cy - Z * sy, y = (ay - a.originY()) * k + pose.sink, vx = dx * cy - dz * sy, vy = dy * k;
  const lx = x * cr + y * sr, ly = y * cr - x * sr, lz = Z * cy + X * sy;
  const mx = vx * cr + vy * sr, my = vy * cr - vx * sr, mz = dz * cy + dx * sy;
  out.t = Infinity; out.zone = null;
  if (sphereHit(lx, ly, lz, mx, my, mz, 0, 0, 0, rig.hitR) === Infinity) return out;
  for (const h of rig.hits) {
    const j = h.joint;   // null for the torso
    const angle = j === null ? 0 : j.sign === 0 ? (move ? move.head : 0) : move ? (j.front ? move.front : move.back) - move.pitch : j.sign * pose.legSwing;
    for (const [p, rest] of [[_hitP, h.from], [_hitQ, h.to]]) {
      p[0] = rest[0]; p[1] = rest[1]; p[2] = rest[2];
      if (j !== null) turnAboutX(p, j.y, j.z, angle);
      if (move) { turnAboutX(p, 0, 0, move.pitch); p[1] += move.up; p[2] += move.forward; }
    }
    const t = capsuleHit(lx, ly, lz, mx, my, mz, _hitP, _hitQ, h.r);
    if (t < out.t) { out.t = t; out.zone = h.zone; }
  }
  if (pose.roll !== 0 && out.zone !== null) out.zone = 'body';   // a lying body has no zones
  return out;
}

// Stepped after contacts, and the first thing on a tick's segment stops a bullet
class Projectiles {
  constructor(eco) {
    this.eco = eco;
    this.list = [];
    this._q = [];
    // t is Infinity when clear, and part is -1 when the body was not in a fall
    this._hit = { t: Infinity, body: null, zone: null, part: -1 };
  }

  clear() { this.list.length = 0; }

  // The player harvests instead of being fed by a kill
  fire(shooter, x, y, z, dx, dy, dz, gun, hurts, feeds = false) {
    if (this.list.length >= BULLET_MAX) this.list.shift();
    const v = gun.muzzleMS;
    this.list.push({ x, y, z, vx: dx * v, vy: dy * v, vz: dz * v, gun, drag: bulletDragPerM(gun), shooter, hurts, feeds, firedAt: this.eco.time });
  }

  // The avatar's position is already its body centre
  static centreY(t) {
    if (t === ecosystem.avatar) return t.position.y;
    // Half height is under an animal's belly, so aim at the torso, lower while it lies
    if (t.type !== 'human') return t.originY() - downShare(t, ecosystem.time) * fallRigOf(t).lieDrop * t.rigScale();
    return t.position.y - t.footLift() * NPC_UNIT + t.bodyHeightM() / 2;
  }

  surfaceAt(x, z) {
    if (!providers.active) return -Infinity;
    providers.active.surface(x, z, _surf);
    return _surf.base;
  }

  // `skip` is a body it passes through, the shooter's own
  cast(ax, ay, az, bx, by, bz, out = this._hit, skip = null) {
    const eco = this.eco, dx = bx - ax, dy = by - ay, dz = bz - az;
    let best = segmentHit(ax, ay, az, bx, by, bz), body = null, zone = null, part = -1;
    // The ground is sampled, and the crossing is placed between the samples
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / BULLET_GROUND_STEP_M));
    let h0 = ay - this.surfaceAt(ax, az), t0 = 0;   // height over the surface at t0
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (t0 >= best) break;
      const h1 = ay + dy * t - this.surfaceAt(ax + dx * t, az + dz * t);
      if (h1 < 0) { const th = h0 > 0 ? t0 + (t - t0) * h0 / (h0 - h1) : t0; if (th < best) best = th; break; }
      h0 = h1; t0 = t;
    }
    const carHull = eco.carHull();
    if (carHull) best = Math.min(best, carHull.segmentHit(ax, ay, az, dx, dy, dz));
    if (eco.animalGrid) {
      const now = eco.time, r = NPC_RADIUS;
      const reach = Math.hypot(dx, dz) / 2 + hitReachM + Math.sqrt(eco.drift2);   // grid positions can be a few ticks old
      const nq = eco.animalGrid.queryInto(this._q, ax + dx / 2, az + dz / 2, reach);
      for (let i = 0; i < nq; i++) {
        const a = this._q[i];
        if (!a.alive || a === skip || a.fall) continue;   // a body in a fall is hit on its particles, below
        if (a.type !== 'human') {
          const h = animalHit(a, now, ax, ay, az, dx, dy, dz);
          if (h.t < best) { best = h.t; body = a; zone = h.zone; }
          continue;
        }
        const feet = a.position.y - a.footLift() * NPC_UNIT;
        const top = feet + (a.isDown(now) ? BULLET_DOWN_HIT_M : a.bodyHeightM());
        const t = cylinderHit(ax, ay, az, dx, dy, dz, a.position.x, a.position.z, r, feet, top);
        if (!(t < best)) continue;
        const z = this.zoneOf(a, ax, ay, az, dx, dy, dz, t, feet, now);
        if (z !== null) { best = t; body = a; zone = z; }
      }
    }
    for (const f of eco.falls) {
      if (f.owner === skip) continue;
      const t = f.body.segmentHit(ax, ay, az, dx, dy, dz);
      if (t < best) { best = t; body = f.owner; zone = 'body'; part = f.body.hitPart; }
    }
    // Zoned by height, as a person is
    const av = eco.avatar;
    if (av && av.alive && av !== skip) {
      const feet = av.position.y - PLAYER_HEIGHT / 2;
      const t = cylinderHit(ax, ay, az, dx, dy, dz, av.position.x, av.position.z, PLAYER_RADIUS, feet, feet + PLAYER_HEIGHT);
      if (t < best) {
        const Z = HIT_ZONES.human, share = (ay + dy * t - feet) / PLAYER_HEIGHT;
        best = t; body = av; zone = share < Z.limbBelow ? 'limb' : share >= Z.headAbove ? 'head' : 'body'; part = -1;
      }
    }
    out.t = best; out.body = body; out.zone = zone; out.part = part;
    return out;
  }

  // For people only, with null for a miss past the head
  zoneOf(a, ax, ay, az, dx, dy, dz, t, feet, now) {
    if (a.isDown(now)) return 'body';
    const Z = HIT_ZONES.human, share = (ay + dy * t - feet) / a.bodyHeightM();   // height share up the body
    if (share < Z.limbBelow) return 'limb';
    const cx = a.position.x, cz = a.position.z, h2 = dx * dx + dz * dz;
    // For a straight-down shot this is the point's own distance
    const off = h2 > 1e-12 ? Math.abs(dx * (cz - az) - dz * (cx - ax)) / Math.sqrt(h2) : Math.hypot(cx - ax, cz - az);
    const k = a.rigScale();   // metres per rig unit
    if (share >= Z.headAbove) return off <= Z.headR * k ? 'head' : null;
    return off <= Z.torsoR * k * (a.look ? a.look.shape.chest : 1) ? 'body' : 'limb';
  }

  // Drag is implicit, dv/dt = -k v |v|
  step() {
    const L = this.list;
    if (L.length === 0) return;
    const eco = this.eco, dt = NPC_TICK_S, now = eco.time, hit = this._hit;
    for (let i = L.length - 1; i >= 0; i--) {
      const b = L[i];
      const keep = 1 / (1 + b.drag * Math.hypot(b.vx, b.vy, b.vz) * dt);
      b.vx *= keep; b.vy = b.vy * keep - BULLET_G * dt; b.vz *= keep;
      const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt, nz = b.z + b.vz * dt;
      this.cast(b.x, b.y, b.z, nx, ny, nz, hit, b.shooter);
      if (hit.t <= 1) {
        if (hit.body) this.strike(b, hit, b.x + (nx - b.x) * hit.t, b.y + (ny - b.y) * hit.t, b.z + (nz - b.z) * hit.t);
        L.splice(i, 1);
        continue;
      }
      b.x = nx; b.y = ny; b.z = nz;
      if (now - b.firedAt > b.gun.flightS || nx < eco.minX || nx > eco.maxX || nz < eco.minZ || nz > eco.maxZ) L.splice(i, 1);
    }
  }

  // A share of base health, so toughness's extra max health takes more shots
  strike(b, hit, px, py, pz) {
    const body = hit.body, zone = hit.zone, struckPart = hit.part;   // read before applyHit, as `hit` is shared scratch
    const hadFall = !!body.fall;   // true means the body was already in a fall when struck
    const isNpc = body instanceof Animal;   // true means an animal or person, false the player, who takes the real momentum
    const bodyKg = body.bodyMassKg(), speedMS = Math.hypot(b.vx, b.vy, b.vz), pushScale = isNpc ? BULLET_PUSH_SCALE : 1;
    if (body.alive) {
      const pushN = Ecosystem.impact(b.gun.bulletKg, bodyKg, speedMS).pushN * pushScale;
      this.eco.applyHit(body, b.shooter, b.hurts ? HIT_DAMAGE[zone] * body.startHealth : 0, pushN, b.feeds);
    }
    // The body's speed gain per m/s of bullet, capped as a fall's launch is
    const gain = Math.min(pushScale * b.gun.bulletKg / bodyKg, RAGDOLL_MAX_DV / speedMS);
    const f = body.fall;
    if (!f) {
      if (isNpc && body.alive && !body.isDown(this.eco.time)) this.eco.stagger(body, b.vx * gain, b.vz * gain);
      return;
    }
    // startFall launches a new fall with only what beat the hold, so the rest is added here
    const launchedMS = hadFall ? 0 : Math.min(body.downDV, RAGDOLL_MAX_DV);
    const rest = Math.max(0, gain - launchedMS / speedMS);
    f.push(b.vx * rest, b.vy * rest, b.vz * rest);
    // A fall this hit started has no struck particle yet, so take the nearest
    const part = hadFall ? struckPart : f.body.nearest(px, py, pz);
    f.shot(part, b.gun.bulletKg, b.vx, b.vy, b.vz, bodyKg);
  }
}

export class Ecosystem {
  static CONTACT_DIST_SQ = 200 * NPC_UNIT * NPC_UNIT;
  static CONTACT_DIST = Math.sqrt(200) * NPC_UNIT;
  // Grown by a part in 1e9, so rounding never drops a plant the CONTACT_DIST_SQ test would accept
  static PLANT_REACH_QUERY_R = this.CONTACT_DIST * (1 + 1e-9);

  constructor() {
    this.animals = [];
    this.corpses = [];
    this.falls = [];
    this.ragdolls = false;      // set from main's applyCollision
    this.fallBox = () => null;  // the car's box this tick, or null, filled by 8j-player-step.js
    this.carHull = () => null;  // what bullets hit on the car, or null, filled the same way
    this.onCorpse = () => {};   // filled by 8e-survivor.js, where an armed person's gun drops
    this._fallPools = new Map();   // spare bodies by rig, with people under undefined
    this._fallWorld = new THREE.Vector3();
    this._fallQuat = new THREE.Quaternion();
    this.plants = [];
    this.ticks = 0;
    this.ready = false;
    this.shownPop = -1;
    this.minX = 0; this.maxX = 0; this.minZ = 0; this.maxZ = 0;
    this.wraps = false;

    this.animalGrid = null;
    this.plantGrid = null;
    this.plantSight = null;
    this.waterSight = null;
    this.waterSpots = [];   // [x, z, y], which never move while a world is in play
    this.aliveById = new Int32Array(NPC_TYPE_COUNT);
    this.canHuntById = new Uint8Array(NPC_TYPE_COUNT);           // 1 while its prey lives
    this.night = false;   // true once the sun is below NIGHT_SUN_ALT_DEG
    this.afterContacts = [];   // fn(dt) after each tick's contacts
    this.avatar = null;        // registered by the game
    this.brainlessOn = false;  // Apocalypse, where nobody has a brain
    this.armedShare = 0;
    this.apocalypse = false;   // true in Apocalypse mode, where armed people loot the people they kill
    this.shotOnSightMask = 0;  // type bits of people and aliens in Apocalypse, else 0

    this._qPlant = [];
    this._qWater = [];
    this._qBox = [];
    this._qSeen = [];
    this._plantAdds = [];
    this._plantDrops = [];
    this._dead = [];
    this.plantsDied = false;
    this.drift2 = 0;
    this.contact = null;
    this._contactR = Ecosystem.CONTACT_DIST;
    this._bumpVel = { x: 0, z: 0 };
    this.projectiles = new Projectiles(this);
    this.staggers = [];   // { body, vx, vz } in m/s, for those shot but still standing
  }

  // Whether a kind is out after its night prey now
  huntsNow(typeId) { return this.night || HUNTS_BY_DAY[typeId]; }

  // Counts ticks, so it pauses with the sim
  get time() { return this.ticks * NPC_TICK_S; }

  fitX(x) {
    if (this.wraps) return this.minX + tools.wrap(x - this.minX, this.maxX - this.minX);
    return x < this.minX ? this.minX : x > this.maxX ? this.maxX : x;
  }

  fitZ(z) {
    if (this.wraps) return this.minZ + tools.wrap(z - this.minZ, this.maxZ - this.minZ);
    return z < this.minZ ? this.minZ : z > this.maxZ ? this.maxZ : z;
  }

  clear() {
    this.animals.length = 0;
    this.corpses.length = 0;
    this.dropFalls();
    this.projectiles.clear();
    this.staggers.length = 0;
    this.plants.length = 0;
    this._plantAdds.length = 0;
    this._plantDrops.length = 0;
    this.plantsDied = false;
    this.ready = false;
  }

  metresToWater(x, z) {
    let best = Infinity;
    for (const w of this.waterSpots) best = Math.min(best, (w[0] - x) * (w[0] - x) + (w[1] - z) * (w[1] - z));
    return Math.sqrt(best);
  }

  populationChanged() {
    if (this.animals.length === this.shownPop) return false;
    this.shownPop = this.animals.length;
    return true;
  }

  initialize(provider) {
    this.animals.length = 0;
    this.corpses.length = 0;
    this.dropFalls();
    this.plants.length = 0;
    this._plantAdds.length = 0;
    this._plantDrops.length = 0;
    this.plantsDied = false;
    this.ticks = 0;
    this.projectiles.clear();
    this.staggers.length = 0;
    const b = provider.bounds;
    this.minX = b.minX; this.maxX = b.maxX;
    this.minZ = b.minZ; this.maxZ = b.maxZ;
    collision.openBounds = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
    this.wraps = provider.wraps;

    const spanX = b.maxX - b.minX + 1, spanZ = b.maxZ - b.minZ + 1;
    this.animalGrid = new BodyGrid(b, 160 * NPC_UNIT);
    this.plantGrid = new SpatialGrid(spanX, spanZ, 30 * NPC_UNIT);
    this.contact = new ContactGrid(NPC_CONTACT_CELL);
    this.plantSight = new SpatialGrid(spanX, spanZ, PLANT_SIGHT_CELL);
    this.waterSight = new SpatialGrid(spanX, spanZ, WATER_SIGHT_CELL);
    this.waterSpots = provider.waterSources();
    for (const w of this.waterSpots) this.waterSight.insert({ position: { x: w[0], y: w[2], z: w[1] } });
    foodBoxes.buildSight(spanX, spanZ);
    this.brainlessOn = provider.opts?.brainless === true;   // read by Animal's constructor, at spawn and birth
    this.apocalypse = provider.opts?.apocalypse === true;
    this.shotOnSightMask = this.apocalypse ? 1 << HUMAN_TYPE_ID | 1 << NPC_TYPE_IDS.alien : 0;
    this.armedShare = provider.opts?.armed === true ? RULE_PEOPLE.armedShare : 0;

    occ.build();
    const plan = provider.population();
    for (const g of plan) if (g.type === 'plant') for (let i = 0; i < g.count; i++) this.spawnPlant(g.src);
    for (const g of plan) if (g.type !== 'plant') this.spawn(g.type, g.count, g.src);
    this.ready = true;
    this.shownPop = -1;
  }

  spawnPlant(src) {
    const s = src.spawnPoint('plant');
    if (!s) return;
    const p = new Plant([s[0], 0, s[1]]);
    this.plants.push(p);
    p._sightKey = this.plantSight.insert(p);
    this._plantAdds.push(p);
  }

  syncPlantGrids() {
    const drops = this._plantDrops, adds = this._plantAdds;
    for (let i = 0; i < drops.length; i++) {
      const p = drops[i];
      if (p._gridKey >= 0) { this.plantGrid.remove(p, p._gridKey); p._gridKey = -1; }
      if (p._sightKey >= 0) { this.plantSight.remove(p, p._sightKey); p._sightKey = -1; }
    }
    for (let i = 0; i < adds.length; i++) {
      const p = adds[i];
      if (p.alive && p._sightKey >= 0) p._gridKey = this.plantGrid.insert(p);
    }
    drops.length = 0;
    adds.length = 0;
  }

  spawn(type, count, src) {
    if (count <= 0) return 0;
    const cell = NPC_SPAWN_GAP;
    const taken = new Map();
    let gap = NPC_SPAWN_GAP, placed = 0;
    const maxTries = count * 80;
    for (let tries = 1; placed < count && tries <= maxTries; tries++) {
      if (tries % (count * 20) === 0) gap *= 0.5;
      const p = src.spawnPoint(type);
      if (!p) continue;
      const [x, z] = p;
      if (!isOpen(x, z)) continue;
      const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
      let crowded = false;
      for (let di = -1; di <= 1 && !crowded; di++) {
        for (let dj = -1; dj <= 1 && !crowded; dj++) {
          const list = taken.get(cellKey(ci + di, cj + dj));
          if (!list) continue;
          for (let i = 0; i < list.length; i += 2) {
            const dx = list[i] - x, dz = list[i + 1] - z;
            if (dx * dx + dz * dz < gap * gap) { crowded = true; break; }
          }
        }
      }
      if (crowded) continue;

      const key = cellKey(ci, cj);
      let list = taken.get(key);
      if (!list) { list = []; taken.set(key, list); }
      list.push(x, z);
      placed++;

      const a = new Animal([x, 0, z], type);
      a.heading = a.targetHeading = a.facingAngle = Math.random() * Animal.TWO_PI;
      a.position.y = surfaceY(x, z) + a.footLift() * NPC_UNIT;
      a.freeX = x; a.freeZ = z;
      a.home = src;
      this.animals.push(a);
    }
    return placed;
  }

  tryMate(a, px, pz) {
    if (a.sex !== 'male') return;
    const cg = this.contact, items = cg.items, runs = cg.runsFor(px, pz, this._contactR);
    for (let q = 0; q < runs; q++) for (let i = cg.runStart[q], iEnd = cg.runEnd[q]; i < iEnd; i++) {
      const other = items[i];
      if (other !== a && other.alive && other.typeId === a.typeId &&
        other.sex === 'female' && other.lookForMate &&
        tools.distSq(px, pz, other.position.x, other.position.z) < Ecosystem.CONTACT_DIST_SQ) {
        const child = a.mate(other);
        // A child in or through a wall is born at the mother's spot
        const cp = child.position, mp = other.position;
        if (occ.blockedAt(cp.x, cp.z) ||
          shellAt(cp.x, cp.z) !== shellAt(mp.x, mp.z)) {
          cp.x = mp.x; cp.z = mp.z;
        }
        cp.x = this.fitX(cp.x); cp.z = this.fitZ(cp.z);
        child.freeX = cp.x; child.freeZ = cp.z;
        this.animals.push(child);
        return;
      }
    }
  }

  handleCollisions() {
    if (this.ticks % 3 === 0) this.syncPlantGrids();
    // The grid can be 2 ticks old, so the reach grows by the drift
    this._contactR = Ecosystem.CONTACT_DIST + Math.sqrt(this.drift2);
    const cg = this.contact, items = cg.items;
    const now = this.time;

    for (const a of this.animals) {
      if (!a.alive) continue;
      const px = a.position.x, pz = a.position.z;

      const down = a.isDown(now);
      // Armed people attack only by shooting, so they strike nothing on contact
      const hunts = !down && a.gun === null && this.canHuntById[a.typeId] ? HUNTS_MASK[a.typeId] : 0;
      // Taken on first use, since most animals neither strike nor bump
      const vel = this._bumpVel;
      let velocityTaken = false;
      const S = a.strikeAt, reachM = S === null ? this._contactR : S.aheadM + S.radiusM + Math.sqrt(this.drift2);
      const runs = cg.runsFor(px, pz, reachM);
      near: for (let q = 0; q < runs; q++) for (let i = cg.runStart[q], iEnd = cg.runEnd[q]; i < iEnd; i++) {
        const other = items[i];
        if (other === a || !other.alive) continue;
        const dx = other.position.x - px, dz = other.position.z - pz, d2 = dx * dx + dz * dz;
        const inReach = S === null ? d2 < Ecosystem.CONTACT_DIST_SQ : a.strikes(other.position.x, other.position.z);
        if ((hunts & (1 << other.typeId)) !== 0 && inReach) {
          if (a.nextAttackAt <= now && a.mayAttack(other)) {
            // Taken before the strike, which turns a and holds it
            if (!velocityTaken) { this.takeBumpVelocity(a, now, vel); velocityTaken = true; }
            this.contactHit(a, other);
          }
          if (!a.alive) break near;
        }
        const touchM = a.bodyR + other.bodyR;
        if (other.alive && d2 < touchM * touchM) {
          if (!velocityTaken) { this.takeBumpVelocity(a, now, vel); velocityTaken = true; }
          this.bump(a, other, dx, dz, d2, touchM, vel.x, vel.z);
        }
      }
      if (!a.alive) continue;
      if (!down && a.lookForMate) this.tryMate(a, px, pz);

      const canEat = a.noEatUntil <= now;
      let bites = canEat && a.spec.grazes && a.nextBiteAt <= now;
      if (bites) {
        a._noPlantCell = this.plantGrid.emptyAround(px, pz, a._noPlantCell);
        bites = Number.isNaN(a._noPlantCell);
      }
      const nPlant = bites ? this.plantGrid.queryInto(this._qPlant, px, pz, Ecosystem.PLANT_REACH_QUERY_R) : 0;
      for (let i = 0; i < nPlant; i++) {
        const plant = this._qPlant[i];
        if (plant.alive &&
          tools.distSq(px, pz, plant.position.x, plant.position.z) < Ecosystem.CONTACT_DIST_SQ) {
          a.eatPlant(plant);
          a.nextBiteAt = now + NPC_BITE_COOLDOWN_S;
          break;
        }
      }

      const crate = canEat && a.spec.crates === true ? foodBoxes.touching(this._qBox, px, a.position.y, pz) : null;
      if (crate) { a.eatBox(); foodBoxes.eat(crate); }

      if (surfaceFor(a, px, pz) < 0) {
        a.drinkWater();
      }
    }
  }

  contactHit(a, b) {
    const now = this.time, mutual = (HUNTS_MASK[b.typeId] & (1 << a.typeId)) !== 0;   // true means b fights back in kind
    a.strike(b);
    if (mutual) this.fightHit(a, b);
    else this.applyHit(b, a, b.startHealth * NPC_ATTACK_DAMAGE_PER_S * a.attackS * a.strength);
    a.nextAttackAt = now + a.attackS;
  }

  takeBumpVelocity(a, now, out) {
    const speed = a.groundSpeed(now);
    a.headingDir();
    out.x = a._dirSin * speed; out.z = a._dirCos * speed;
  }

  // Nothing about b changes the damage. `feeds` is false when a kill is not food
  fightHit(a, b, feeds = true) {
    if (a.typeId === HUMAN_TYPE_ID && b.typeId === HUMAN_TYPE_ID) {
      a.fist.blocked = b === this.avatar && b.blocksPunch(a);   // only the player blocks
      landFist(a, b, this.time);
      if (a.fist.blocked) return;   // no damage and no push
    }
    // Health enters as its share of max times the base, so toughness alone adds no damage
    const strength = a.fightMassKg() * Math.max(0, a.health) / a.maxHealth * a.startHealth * a.strength;
    this.applyHit(b, a, NPC_FIGHT_DAMAGE_PER_S * NPC_ATTACK_COOLDOWN_S * strength / NPC_FIGHT_REF_STRENGTH, undefined, feeds);
    if (a === this.avatar) b.provoke(a, this.time);
  }

  // This is a's side of the pair, so b moves half the overlap
  bump(a, b, dx, dz, d2, touchM, vx, vz) {
    const d = Math.sqrt(d2);
    if (d < 1e-6) return;
    const nx = dx / d, nz = dz / d, half = (touchM - d) / 2;
    const bx = this.fitX(b.position.x + nx * half), bz = this.fitZ(b.position.z + nz * half);
    if (!occ.blockedAt(bx, bz)) this.shove(b, bx, bz);
    const closing = vx * nx + vz * nz;
    if (closing > 0) this.applyHit(b, a, 0, Ecosystem.bumpForceN(a.bodyMassKg(), closing));
  }
  // Newtons, the momentum stopped over NPC_BUMP_CONTACT_S
  static bumpForceN(massKg, closingMS) { return massKg * closingMS / NPC_BUMP_CONTACT_S; }

  // Later touching ticks are the pair moving together, with no new impact
  freshContact(body) {
    const fresh = body.contactTick < this.ticks - 1;
    body.contactTick = this.ticks;
    return fresh;
  }
  static impact(massAKg, massBKg, closingMS, out = Ecosystem._impact) {
    const reducedKg = massAKg * massBKg / (massAKg + massBKg);
    out.impulseNs = reducedKg * closingMS * (1 + BUMP_RESTITUTION);
    out.pushN = out.impulseNs / NPC_BUMP_CONTACT_S;
    out.energyJ = reducedKg * closingMS * closingMS / 2;
    out.damage = Ecosystem.impactDamage(out.energyJ, BUMP_HEALTH_PER_J);
    return out;
  }
  static _impact = { impulseNs: 0, pushN: 0, energyJ: 0, damage: 0 };
  static impactDamage(energyJ, healthPerJ) { return Math.max(0, energyJ - BUMP_SAFE_J) * healthPerJ; }

  // Damage goes first, then the push against the hold
  applyHit(target, attacker, damage, pushN = Ecosystem.hitForceN(attacker), feeds = true) {
    if (damage > 0) target.takeHit(attacker, damage, feeds);
    // A killed animal has no hold, so it falls from the hit and addCorpse keeps it down
    if (target instanceof Animal && !target.alive) { if (!target.isDown(this.time)) this.startFall(target, attacker, true, pushN, 0); return; }
    if (!target.knockable()) return;
    const bracedHoldN = Ecosystem.holdForceN(target);        // as if the feet were planted
    const braced = target.braced();   // true means feet planted, false means airborne with no hold and legs swept
    const holdN = braced ? bracedHoldN : 0;
    if (!(pushN > holdN)) return;
    const now = this.time;
    const excess = Math.max(0, pushN / Math.max(bracedHoldN, 1e-9) - 1);
    const downS = Math.min(NPC_DOWN_MAX_S, NPC_DOWN_MIN_S + NPC_DOWN_S_PER_EXCESS * excess);
    if (!target.isDown(now)) this.startFall(target, attacker, braced, pushN, holdN);
    target.downUntil = Math.max(target.downUntil, now + downS);
  }
  // Braced it topples away from the attacker, airborne it pitches over toward it
  startFall(target, attacker, braced, pushN, holdN) {
    target.downAt = this.time;
    const away = braced ? 1 : -1;
    const dx = (target.position.x - attacker.position.x) * away, dz = (target.position.z - attacker.position.z) * away;
    target.downYaw = dx !== 0 || dz !== 0 ? wrapAngle(Math.atan2(dx, dz)) : target.facingAngle + (braced ? Math.PI : 0);
    target.downDV = Math.max(0, pushN - holdN) * NPC_BUMP_CONTACT_S / target.bodyMassKg();
    this.beginFall(target);
  }

  // One already falling from a fatal hit keeps its fall
  addCorpse(a) {
    const now = this.time;
    if (!a.isDown(now)) { a.downAt = now; a.downYaw = a.facingAngle; a.downDV = 0; this.beginFall(a); }
    a.downUntil = Infinity;
    a.moving = false; a.playing = null;
    a.diedAt = now;
    a.corpseUntil = now + CORPSE_S;
    this.corpses.push(a);
    this.onCorpse(a);
    // No longer shown, so expire it now or its fall keeps stepping undrawn
    if (this.corpses.length > CORPSE_MAX) this.corpses.shift().corpseUntil = now;
  }
  eatCorpses() {
    const c = this.corpses, cg = this.contact, items = cg.items, now = this.time;
    for (let i = c.length - 1; i >= 0; i--) {
      const body = c[i], bit = 1 << body.typeId, px = body.position.x, pz = body.position.z;
      const runs = cg.runsFor(px, pz, this._contactR);
      eat: for (let q = 0; q < runs; q++) for (let k = cg.runStart[q], kEnd = cg.runEnd[q]; k < kEnd; k++) {
        const a = items[k];
        if (!a.alive || (CARRION_MASK[a.typeId] & bit) === 0 || a.foodNeed <= 0 || a.isDown(now) || a.noEatUntil > now) continue;
        if (tools.distSq(px, pz, a.position.x, a.position.z) >= Ecosystem.CONTACT_DIST_SQ) continue;
        a.feedOn(body);
        this.removeCorpse(body);
        break eat;
      }
    }
  }
  removeCorpse(body) {
    const i = this.corpses.indexOf(body);
    if (i < 0) return;
    body.corpseUntil = this.time;
    this.corpses.splice(i, 1);
  }
  expireCorpses() {
    const c = this.corpses, now = this.time;
    let n = 0;
    while (n < c.length && c[n].corpseUntil <= now) n++;
    if (n > 0) c.splice(0, n);
  }
  static hitForceN(attacker) { return attacker.fightMassKg() * NPC_HIT_ACCEL_MS2 * attacker.condition() * attacker.strength; }
  static holdForceN(target) { return target.fightMassKg() * NPC_HOLD_ACCEL_MS2 * target.condition(); }

  // A body in a fall must move whole with it
  shove(b, x, z) {
    if (b.fall) b.fall.body.translate(x - b.position.x, z - b.position.z);
    b.position.x = x; b.position.z = z;
  }

  // Shots landing during a stagger add up
  stagger(body, dvx, dvz) {
    let s = this.staggers.find(s => s.body === body);
    if (!s) { s = { body, vx: 0, vz: 0 }; this.staggers.push(s); }
    s.vx += dvx; s.vz += dvz;
  }

  // The slide ends once the feet stop it, a wall blocks it or the body goes down
  stepStaggers() {
    const L = this.staggers, now = this.time;
    for (let i = L.length - 1; i >= 0; i--) {
      const s = L[i], b = s.body, speed = Math.hypot(s.vx, s.vz), left = speed - STAGGER_STOP_MS2 * NPC_TICK_S;
      const x = this.fitX(b.position.x + s.vx * NPC_TICK_S), z = this.fitZ(b.position.z + s.vz * NPC_TICK_S);
      if (left <= 0 || !b.alive || b.isDown(now) || occ.blockedAt(x, z)) { L.splice(i, 1); continue; }
      this.shove(b, x, z);
      s.vx *= left / speed; s.vz *= left / speed;
    }
  }

  setRagdolls(on) {
    this.ragdolls = on;
    if (!on) this.dropFalls();
  }

  fallPool(a) {
    const rig = fallRigOf(a), pools = this._fallPools;
    return pools.get(rig) ?? pools.set(rig, []).get(rig);
  }

  beginFall(a) {
    if (!this.ragdolls || !(a instanceof Animal) || a.fall) return;
    const human = a.type === 'human';   // true means a HumanFall, false a BoxFall from the type's registered rig
    const rig = human ? null : fallRigOf(a);
    if (!human && !rig) return;
    const f = this.fallPool(a).pop() ?? (human ? new HumanFall() : new BoxFall(rig));
    const kp = a.rigScale();
    const world = this._fallWorld.set(a.position.x, a.originY(), a.position.z);
    const quat = this._fallQuat.setFromAxisAngle(Ecosystem.Y_AXIS, a.facingAngle);
    f.start(a, world, quat, kp, world.y - SPECIES[a.type].lift * kp);
    f.owner = a; f.stillS = 0; f.asleep = false;
    a.fall = f;
    this.falls.push(f);
  }
  static Y_AXIS = new THREE.Vector3(0, 1, 0);

  // A settled body sleeps until the car's box reaches it, and holds still while its animal gets up
  stepFalls() {
    const fs = this.falls;
    if (fs.length === 0) return;
    const now = this.time, box = this.fallBox();
    const stillSq = (FALL_SETTLE_MS * NPC_TICK_S) * (FALL_SETTLE_MS * NPC_TICK_S);   // squared
    for (let i = fs.length - 1; i >= 0; i--) {
      const f = fs[i], a = f.owner, b = f.body;
      const ended = a.alive ? now >= a.downUntil : a.corpseUntil <= now;   // true means risen, or no longer a shown corpse
      if (ended) { this.endFall(i); continue; }
      if (now >= a.downUntil - NPC_GETUP_S) continue;   // rising where it lies (a corpse's downUntil is Infinity)
      if (f.asleep && box && b.nearBox(box)) { f.asleep = false; f.stillS = 0; }
      if (!f.asleep) {
        b.anchorCentre();
        const fromX = b.cx, fromZ = b.cz;
        f.steer();
        b.step(box);
        this.keepFallIn(b, fromX, fromZ);
        f.stillS = b.maxStepSq() < stillSq ? f.stillS + NPC_TICK_S : 0;
        f.asleep = f.stillS >= FALL_SETTLE_S;
      }
      this.placeOnFall(a, b);
    }
  }

  // A blocked axis is undone, so it slides along walls
  keepFallIn(b, fromX, fromZ) {
    b.anchorCentre();
    let cx = b.cx, cz = b.cz;
    const fx = this.fitX(cx), fz = this.fitZ(cz);
    if (fx !== cx || fz !== cz) { b.translate(fx - cx, fz - cz); fromX += fx - cx; fromZ += fz - cz; cx = fx; cz = fz; }
    if (!occ.blockedAt(cx, cz)) return;
    if (!occ.blockedAt(cx, fromZ)) { b.translate(0, fromZ - cz); b.stopAxis(false, true); }
    else if (!occ.blockedAt(fromX, cz)) { b.translate(fromX - cx, 0); b.stopAxis(true, false); }
    else { b.translate(fromX - cx, fromZ - cz); b.stopAxis(true, true); }
    b.fitBounds();
  }

  // The lowest point may rest on the car's roof
  placeOnFall(a, b) {
    b.anchorCentre();
    a.position.x = b.cx; a.position.z = b.cz;
    a.position.y = b.lowestY() + a.footLift() * NPC_UNIT;
    a.freeX = b.cx; a.freeZ = b.cz;
  }

  endFall(i) {
    const f = this.falls[i];
    f.owner.fall = null;
    this.fallPool(f.owner).push(f);
    f.owner = null;
    this.falls.splice(i, 1);
  }

  dropFalls() {
    for (let i = this.falls.length - 1; i >= 0; i--) this.endFall(i);
  }

  collide(a) {
    if (!a.moving || !a.brain) return;
    const p = a.position;
    if (occ.blockedAt(p.x, p.z)) {
      if (!occ.blockedAt(p.x, a.freeZ)) p.z = a.freeZ;
      else if (!occ.blockedAt(a.freeX, p.z)) p.x = a.freeX;
      else { p.x = a.freeX; p.z = a.freeZ; }
    }
    a.freeX = p.x; a.freeZ = p.z;
  }

  step(dt) {
    if (!this.ready || this.animals.length === 0) return false;
    // A provider that drives its own NPCs replaces the sim
    if (providers.active && providers.active.drive) return providers.active.drive(this, dt);
    const now = this.time;
    this.night = simSky.sunAltDeg < NIGHT_SUN_ALT_DEG;

    // Every 3 ticks, since searches already allow for the drift
    if (this.ticks % 3 === 0) {
      this.animalGrid.rebuild(this.animals);
      this.contact.rebuild(this.animals);
      this.drift2 = 0;
    }

    const alive = this.aliveById;
    alive.fill(0);
    const tAnimals = perfProbe.t();
    for (let ai = 0; ai < this.animals.length; ai++) {
      const a = this.animals[ai];
      if (a.alive) {
        a.update(now, this.animalGrid);
        if (a.alive) {
          this.collide(a);
          const fx = a.position.x - a._fx, fz = a.position.z - a._fz, f2 = fx * fx + fz * fz;
          if (f2 > this.drift2) this.drift2 = f2;
          alive[a.typeId]++;
        }
      }
    }
    for (let t = 0; t < NPC_TYPE_COUNT; t++) {
      const prey = HUNTS_LIST[t];
      let any = 0;
      for (let k = 0; k < prey.length; k++) if (alive[prey[k]]) { any = 1; break; }
      this.canHuntById[t] = any;
    }
    perfProbe.add('animals', tAnimals);

    if (plantView.pending) {
      plantView.pending = false;
      for (const p of this.plants) {
        if (p.alive) p.update();
      }
    }

    const tCollisions = perfProbe.t();
    this.handleCollisions();
    perfProbe.add('collisions', tCollisions);
    for (const f of this.afterContacts) f(dt);
    this.projectiles.step();   // before deaths are counted, so a shot kill leaves its corpse this tick
    this.stepStaggers();
    this.eatCorpses();

    this.expireCorpses();
    // Last to first, the order a splice per death would take them
    const deadAnimals = this.compactLive(this.animals);
    for (let i = deadAnimals.length - 1; i >= 0; i--) {
      const a = deadAnimals[i];
      a.remove();
      // An animal eaten whole or taken out of the world leaves no corpse
      if (a.health <= Animal.DEATH_HEALTH) this.addCorpse(a);
    }
    // After addCorpse, so an animal that died falling keeps its body as a corpse
    this.stepFalls();
    if (this.plantsDied) {
      this.plantsDied = false;
      const deadPlants = this.compactLive(this.plants);
      for (let i = deadPlants.length - 1; i >= 0; i--) {
        deadPlants[i].remove();
        this._plantDrops.push(deadPlants[i]);
      }
    }

    providers.active.regrow(this);

    return true;
  }

  // One pass keeps the living in order, where a splice per death would cost O(n) each
  compactLive(list) {
    const dead = this._dead;
    dead.length = 0;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.alive) list[n++] = e;
      else dead.push(e);
    }
    list.length = n;
    return dead;
  }

  endTick() { this.ticks++; }
}
export const ecosystem = new Ecosystem();
