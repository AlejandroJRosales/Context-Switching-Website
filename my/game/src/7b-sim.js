// Loads without a page, so it never calls render, player or main. They read its state and fill its hooks
import * as THREE from 'three';
import {
  RUN_SPEED, STEP_UP, NPC_TICK_S, DIET_WATER_SHARE, PLANT_SIGHT_CELL, NPC_CONTACT_CELL, DEER_CRUISE, DEER_THINK_TICKS, NPC_REACT_S,
  DEER_SPRINT_DIST, DEER_SPRINT_OVER, DEER_SPRINT_ENERGY, NPC_SUBSTEP, DEER_EXPLORE_P, NPC_ATTACK_COOLDOWN_S,
  NPC_ATTACK_DAMAGE_PER_S, NPC_BITE_COOLDOWN_S, NPC_HIT_NO_EAT_S, PLANT_MAX_HEALTH, PLANT_BITE_NUTRITION,
  NPC_FIGHT_DAMAGE_PER_S, NPC_FIGHT_REF_STRENGTH, NPC_REF_BODY_FAT, fightMassShare, NPC_ANIMAL_FIGHT_SHARE,
  NPC_PACE_LEAN_EXP, NPC_PACE_LIMITS, bodyJumpSpeed, NPC_FIGHT_HOLD_PAD_S, NPC_FIGHT_MOVES, GAIT_GALLOP_SWING, NIGHT_SUN_ALT_DEG,
  PREY_SIZE_STEP_KG, NPC_POUNCES, POUNCE_LAND_SHORT, FIGHT_KEY_FIELDS, NPC_AGE_DEPLETION_RATE, DEER_REPRO_SHARE,
  MATE_TIME_MULT, REPRO_NEED_MAX, NPC_MATURITY_TICKS, GROWTH_MIN_SCALE, NPC_ADULT_AGE, NPC_TICKS_PER_YEAR,
  NPC_START_AGE, TURN_RATES, HUMAN_TURN_RATE, NPC_UNIT, NPC_RADIUS, NPC_COLLIDE_H, NPC_SPAWN_GAP, NPC_SIZE, NPC_SIZE_Z_MAX,
  NPC_SIZE_HERITABILITY, NPC_REF_BMI, NPC_REF_MASS_KG, NPC_BUILD_BASE, NPC_BUILD_BASE_MEAN, NPC_WIDTH_LIMITS,
  NPC_GIRTH_STEPS, NPC_TORSO_REGIONS, NPC_BODY_SHAPE,
  NPC_SOMATOTYPES, LB_PER_KG, M_PER_IN, NPC_RATING_SPREAD, NPC_RATING_LIMITS, NPC_BODY_FAT_LIMITS, NPC_LEAN_INDEX_BASE, NPC_LEAN_REF_RATING,
  NPC_LEAN_PER_MESO, NPC_LEAN_PER_ECTO, NPC_BODY_TYPE_HERITABILITY, NPC_BODY_HERITABILITY, NPC_BODY_TRAITS, NPC_BODY_POP, SPECIES, NPC_TYPE_IDS, HUNTS_MASK,
  HUNTED_BY_MASK, NIGHT_PREY_MASK, HUNTS_LIST, WATER_SIGHT_CELL, HUMAN_FACE_VARIANTS,
  HUMAN_OUTFITS, HUMAN_SKIN, HUMAN_SHIRTS, HUMAN_PANTS, HUMAN_SUITS, CAR_GLANCE, CAR_ALIGN, FALLBACK_HOURS, SKIES,
  NPC_DRINK_SECONDS, DAY_S, NPC_HIT_ACCEL_MS2, NPC_HOLD_ACCEL_MS2, NPC_DOWN_MIN_S, NPC_DOWN_S_PER_EXCESS, NPC_DOWN_MAX_S,
  NPC_NEED_FULL, REGEN_MIN_SHARE, REGEN_COST_SHARE, NPC_FALL_S, NPC_GETUP_S, NPC_BUMP_DIST, NPC_BUMP_CONTACT_S, BUMP_RESTITUTION, BUMP_SAFE_J,
  BUMP_HEALTH_PER_J, CORPSE_S, CORPSE_MAX, GAME_START_HOUR, GAME_START_SKY, HUMAN_RIG, HUMAN_ARM_FLARE, RAGDOLL_G, RAGDOLL_DAMP, RAGDOLL_ITERS,
  RAGDOLL_FRICTION, RAGDOLL_STATIC_MS, RAGDOLL_MAX_DV, RAGDOLL_TOP_SHARE, RAGDOLL_BASE_SHARE, FALL_SETTLE_MS, FALL_SETTLE_S,
  RAGDOLL_SOFT_DEG, RAGDOLL_NEUTRAL_K, RAGDOLL_NEUTRAL_DAMPING, RAGDOLL_ARM_SWING, RAGDOLL_LEG_SWING, RAGDOLL_SWING_SPREAD,
  RAGDOLL_MASS_SHARES, BULLET_G, bulletDragPerM, BULLET_PUSH_SCALE, STAGGER_STOP_MS2, BULLET_MAX, BULLET_GROUND_STEP_M, BULLET_DOWN_HIT_M, HIT_DAMAGE, HIT_ZONES, CARRION_MASK,
  RULE_PEOPLE, APOCALYPSE, WEAPONS, PLAYER_HEIGHT, PLAYER_RADIUS, ZOMBIES, NPC_KIND_SPECS, NPC_KINDS, NPC_KIND_IDS, NPC_KIND_COUNT,
  HUMAN_KIND_ID, ZOMBIE_KIND_ID, SHOOTS_ON_SIGHT_MASK, ARMED_STANDS_MASK, NPC_GENE_START, NPC_FOOD_PER_HEALTH_TICK, BROKEN_BONE
} from './1-config.js';
import {
  cellKey, fightEase, fightClamp01, TWO_PI, wrapAngle, turnToward, SpatialGrid, ContactGrid, tools, perfProbe, sound
} from './2-core.js';
import {
  providers, _surf, baseAt, surfaceY, surfaceFor
} from './4-provider.js';
import {
  collision, resolveCollisions, cover, occ, shellAt, isOpen, segmentHit, clipSpanY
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

export function startFightMove(f, move, now) {
  if (now - f.moveAt >= (f.playing ?? move).moveS) { f.moveAt = now; f.playing = move; f.moveSide = -f.moveSide; }
  if (now >= f.fightUntil) f.fightFrom = now;
  const holdS = move.flees ? move.moveS : Math.max(move.moveS, NPC_ATTACK_COOLDOWN_S + NPC_FIGHT_HOLD_PAD_S);
  f.fightUntil = Math.max(f.fightUntil, now + holdS);
}

export function humanFightAct(f, now, out, o) {
  const m = NPC_FIGHT_MOVES.human, u = (now - f.moveAt) / m.moveS;
  out[o] = u >= 0 && u < 1 ? (u < m.peak ? fightEase(u / m.peak) : 1 - fightEase((u - m.peak) / (1 - m.peak))) : 0;
  out[o + 1] = f.moveSide;
  out[o + 2] = fightClamp01((f.fightUntil - now) / m.guardEaseS) * fightClamp01((now - f.fightFrom) / m.guardEaseS);
  out[o + 3] = 0;
}
export function conditionShare(health, maxHealth, foodNeed, waterNeed) {
  const healthShare = fightClamp01(health / maxHealth);
  const energyShare = 1 - fightClamp01(Math.max(foodNeed, waterNeed) / NPC_NEED_FULL);
  return healthShare * energyShare;
}
// One rule for any body with health, foodNeed and waterNeed. Needs run from 0 (full) to needFull (empty)
export function regenStep(body, maxHealth, needFull, fillSharePerS, dt) {
  const maxNeed = needFull * (1 - REGEN_MIN_SHARE);
  if (body.foodNeed > maxNeed || body.waterNeed > maxNeed) return;
  const healed = Math.min(fillSharePerS * dt * maxHealth, maxHealth - body.health);
  if (!(healed > 0)) return;
  const cost = healed / maxHealth * REGEN_COST_SHARE * needFull;
  body.health += healed;
  body.foodNeed = Math.min(needFull, body.foodNeed + cost);
  body.waterNeed = Math.min(needFull, body.waterNeed + cost);
}
// 0 standing to 1 lying
export function downShare(a, now) {
  if (now >= a.downUntil) return 0;
  return fightEase(fightClamp01((now - a.downAt) / NPC_FALL_S)) * fightEase(fightClamp01((a.downUntil - now) / NPC_GETUP_S));
}
// The animal is where its simulated body is, so the drawn body, the stats panel and the sim agree
const RAGDOLL_SOFT_RAD = RAGDOLL_SOFT_DEG * Math.PI / 180;
function softShare(angle, spin, lo, hi) {
  if (spin > 0 && angle > hi - RAGDOLL_SOFT_RAD) return Math.min(1, (angle - hi + RAGDOLL_SOFT_RAD) / RAGDOLL_SOFT_RAD);
  if (spin < 0 && angle < lo + RAGDOLL_SOFT_RAD) return Math.min(1, (lo + RAGDOLL_SOFT_RAD - angle) / RAGDOLL_SOFT_RAD);
  return 0;
}
class VerletBody {
  // Links [a, b, aShare, bShare], with radii in rig units, and anchors are the particles whose centre is the animal's place
  constructor(n, links, radii, anchors, hinges = [], cones = [], frame = null) {
    this.n = n; this.radii = radii; this.anchors = anchors;
    this.nLinks = links.length;
    this.la = Int32Array.from(links, l => l[0] * 3);
    this.lb = Int32Array.from(links, l => l[1] * 3);
    this.sa = Float64Array.from(links, l => l[2]);
    this.sb = Float64Array.from(links, l => l[3]);
    this.nHinges = hinges.length;
    this.hParent = Int32Array.from(hinges, h => h[0] * 3);
    this.hJoint = Int32Array.from(hinges, h => h[1] * 3);
    this.hChild = Int32Array.from(hinges, h => h[2] * 3);
    this.hAxisFrom = Int32Array.from(hinges, h => h[3] * 3);
    this.hAxisTo = Int32Array.from(hinges, h => h[4] * 3);
    this.hMin = Float64Array.from(hinges, h => h[5]);
    this.hMax = Float64Array.from(hinges, h => h[6]);
    this.hAxis = new Float64Array(hinges.length * 3);   // kept as a fallback while a limb is nearly straight
    this.hNeutral = Float64Array.from(hinges, h => h[7] ?? 0);
    this.hLast = new Float64Array(hinges.length);       // at the last muscles pass
    this.nCones = cones.length;
    this.cJoint = Int32Array.from(cones, c => c[0] * 3);
    this.cChild = Int32Array.from(cones, c => c[1] * 3);
    this.cCarry = Int32Array.from(cones, c => c[2] < 0 ? -1 : c[2] * 3);   // turned with the child, or -1
    this.cDir = Float64Array.from(cones.flatMap(c => [c[3], c[4], c[5]]));  // neutral direction as side, up, forward in the torso frame
    this.cMax = Float64Array.from(cones, c => c[6]);
    this.cLast = new Float64Array(cones.length);        // at the last muscles pass
    this.cCosClear = this.cMax.map(max => Math.cos(max) + 1e-9);   // a cosine above it is surely inside the cone
    this.frame = frame ? Int32Array.from(frame, i => i * 3) : null;
    this.frameDirs = new Float64Array(9);   // the torso's side, up and forward, or NaN when it has no length
    this._u = new Float64Array(3); this._w = new Float64Array(3);
    this._n = new Float64Array(3); this._d = new Float64Array(3);
    this._vl = 0;
    this.pos = new Float64Array(n * 3);
    this.prev = new Float64Array(n * 3);   // last step's particles, which is what holds the velocity
    this.len = new Float64Array(links.length);   // as placed
    this.floor = new Float64Array(n);      // lowest height per particle
    this.grounded = new Uint8Array(n);     // 1 for a particle the ground held in any pass this step
    this.kp = 0; this.ground = 0;
    this.boundX = 0; this.boundY = 0; this.boundZ = 0; this.boundR = 0;   // bounding sphere
    this.cx = 0; this.cz = 0;
    this.hitPart = -1;
  }

  place(i, v, lx, lz) {
    const o = i * 3, pos = this.pos, prev = this.prev;
    pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
    prev[o] = v.x - lx; prev[o + 1] = v.y; prev[o + 2] = v.z - lz;
  }

  begin(kp, ground) {
    this.kp = kp; this.ground = ground;
    for (let k = 0; k < this.nLinks; k++) this.len[k] = this.dist(this.la[k] / 3, this.lb[k] / 3);
    for (let i = 0; i < this.n; i++) this.floor[i] = ground + this.radii[i] * kp;
    // Seeded from the placed pose, so a straight limb has an axis from the start
    for (let k = 0, o = 0; k < this.nHinges; k++, o += 3) {
      const p = this.pos, a = this.hAxisFrom[k], b = this.hAxisTo[k];
      const ax = p[a] - p[b], ay = p[a + 1] - p[b + 1], az = p[a + 2] - p[b + 2], al = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
      this.hAxis[o] = ax / al; this.hAxis[o + 1] = ay / al; this.hAxis[o + 2] = az / al;
    }
    // Without this the first step would read the placed pose as spin
    for (let k = 0; k < this.nHinges; k++) this.hLast[k] = this.hingeAngle(k) || 0;
    if (this.nCones) this.aimFrame();
    for (let k = 0; k < this.nCones; k++) this.cLast[k] = this.coneAngle(k) || 0;
    this.fitBounds();
  }

  fitBounds() {
    const pos = this.pos, n = this.n, kp = this.kp;
    let cx = 0, cy = 0, cz = 0;
    for (let o = 0; o < n * 3; o += 3) { cx += pos[o]; cy += pos[o + 1]; cz += pos[o + 2]; }
    cx /= n; cy /= n; cz /= n;
    let rMax = 0;
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      const dx = pos[o] - cx, dy = pos[o + 1] - cy, dz = pos[o + 2] - cz, r = Math.sqrt(dx * dx + dy * dy + dz * dz) + this.radii[i] * kp;
      if (r > rMax) rMax = r;
    }
    this.boundX = cx; this.boundY = cy; this.boundZ = cz; this.boundR = rMax;
  }

  dist(i, j) {
    const p = this.pos, a = i * 3, b = j * 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  step(box) {
    const pos = this.pos, prev = this.prev, h = NPC_TICK_S, n3 = this.n * 3, fall = RAGDOLL_G * h * h;
    for (let o = 0; o < n3; o++) {
      const v = (pos[o] - prev[o]) * RAGDOLL_DAMP;
      prev[o] = pos[o];
      pos[o] += v;
    }
    for (let o = 1; o < n3; o += 3) pos[o] -= fall;
    if (this.nHinges || this.nCones) this.muscles();
    const la = this.la, lb = this.lb, sa = this.sa, sb = this.sb, len = this.len, floor = this.floor, nLinks = this.nLinks;
    const grounded = this.grounded;
    grounded.fill(0);
    for (let it = 0; it < RAGDOLL_ITERS; it++) {
      for (let k = 0; k < nLinks; k++) {
        const a = la[k], b = lb[k];
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-9) continue;
        const f = (d - len[k]) / d, fa = f * sa[k], fb = f * sb[k];
        pos[a] += dx * fa; pos[a + 1] += dy * fa; pos[a + 2] += dz * fa;
        pos[b] -= dx * fb; pos[b + 1] -= dy * fb; pos[b + 2] -= dz * fb;
      }
      for (let k = 0; k < this.nHinges; k++) this.solveHinge(k);
      if (this.nCones) this.aimFrame();
      for (let k = 0; k < this.nCones; k++) this.solveCone(k);
      for (let i = 0, o = 0; i < this.n; i++, o += 3) {
        if (pos[o + 1] >= floor[i]) continue;
        pos[o + 1] = floor[i];
        grounded[i] = 1;
      }
      if (box) for (let i = 0; i < this.n; i++) this.outOfBox(i, box);
    }
    // Applied to every particle the ground held in any pass, or one resting on the floor would slide unchecked
    const stickSq = (RAGDOLL_STATIC_MS * h) * (RAGDOLL_STATIC_MS * h);
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      if (!grounded[i]) continue;
      const dx = pos[o] - prev[o], dz = pos[o + 2] - prev[o + 2];
      if (dx * dx + dz * dz < stickSq) { pos[o] = prev[o]; pos[o + 2] = prev[o + 2]; continue; }
      prev[o] += dx * RAGDOLL_FRICTION;
      prev[o + 2] += dz * RAGDOLL_FRICTION;
    }
    this.fitBounds();
  }

  // The speed is kept
  pullToward(ax, az, perS) {
    this.anchorCentre();
    const pull = Math.min(1, perS * NPC_TICK_S);
    this.translate((ax - this.cx) * pull, (az - this.cz) * pull);
    this.fitBounds();
  }

  // Springs are weaker than gravity, and spin toward a hard limit is taken away over the last RAGDOLL_SOFT_DEG
  muscles() {
    const h = NPC_TICK_S, pull = RAGDOLL_NEUTRAL_K * h * h, damp = 2 * RAGDOLL_NEUTRAL_DAMPING * Math.sqrt(RAGDOLL_NEUTRAL_K) * h;
    const pos = this.pos, n3 = this.n * 3;
    let sx = 0, sy = 0, sz = 0;   // taken first so muscles move limbs, not the whole body
    for (let o = 0; o < n3; o += 3) { sx += pos[o]; sy += pos[o + 1]; sz += pos[o + 2]; }
    for (let k = 0; k < this.nHinges; k++) {
      const angle = this.hingeAngle(k);
      if (Number.isNaN(angle)) continue;
      const spin = angle - this.hLast[k];
      this.hLast[k] = angle;
      const turn = (this.hNeutral[k] - angle) * pull - spin * (damp + softShare(angle, spin, this.hMin[k], this.hMax[k]));
      this.setHinge(k, angle + turn);
    }
    if (this.nCones) this.aimFrame();
    for (let k = 0; k < this.nCones; k++) {
      const angle = this.coneAngle(k);
      if (Number.isNaN(angle)) continue;
      const spin = angle - this.cLast[k];
      this.cLast[k] = angle;
      const grow = -angle * pull - spin * (damp + softShare(angle, spin, -Infinity, this.cMax[k]));
      this.turnCone(k, -grow);
    }
    for (let o = 0; o < n3; o += 3) { sx -= pos[o]; sy -= pos[o + 1]; sz -= pos[o + 2]; }
    sx /= this.n; sy /= this.n; sz /= this.n;
    for (let o = 0; o < n3; o += 3) { pos[o] += sx; pos[o + 1] += sy; pos[o + 2] += sz; }
  }

  // NaN when a segment has no length. Near-parallel segments give no axis, so the last good one is kept
  hingeAngle(k) {
    const pos = this.pos, p = this.hParent[k], j = this.hJoint[k], c = this.hChild[k], h3 = k * 3, last = this.hAxis;
    let ux = pos[j] - pos[p], uy = pos[j + 1] - pos[p + 1], uz = pos[j + 2] - pos[p + 2];
    const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-9) return NaN;
    ux /= ul; uy /= ul; uz /= ul;
    const f = this.hAxisFrom[k], t = this.hAxisTo[k];
    let ax = pos[f] - pos[t], ay = pos[f + 1] - pos[t + 1], az = pos[f + 2] - pos[t + 2];
    const rawLen = Math.sqrt(ax * ax + ay * ay + az * az);
    let along = ax * ux + ay * uy + az * uz;
    ax -= along * ux; ay -= along * uy; az -= along * uz;
    let al = Math.sqrt(ax * ax + ay * ay + az * az);
    const axisFromPair = al >= HUMAN_RAG_HINGE_MIN_AXIS * rawLen;   // true means the pair gives the axis
    if (!axisFromPair) {
      ax = last[h3]; ay = last[h3 + 1]; az = last[h3 + 2];
      along = ax * ux + ay * uy + az * uz;
      ax -= along * ux; ay -= along * uy; az -= along * uz;
      al = Math.sqrt(ax * ax + ay * ay + az * az);
      if (al < 1e-6) return NaN;
    }
    ax /= al; ay /= al; az /= al;
    if (axisFromPair) { last[h3] = ax; last[h3 + 1] = ay; last[h3 + 2] = az; }
    const wx = ay * uz - az * uy, wy = az * ux - ax * uz, wz = ax * uy - ay * ux;
    const vx = pos[c] - pos[j], vy = pos[c + 1] - pos[j + 1], vz = pos[c + 2] - pos[j + 2];
    const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (vl < 1e-9) return NaN;
    const u = this._u, w = this._w;
    u[0] = ux; u[1] = uy; u[2] = uz; w[0] = wx; w[1] = wy; w[2] = wz; this._vl = vl;
    return Math.atan2(vx * wx + vy * wy + vz * wz, vx * ux + vy * uy + vz * uz);
  }

  setHinge(k, angle) {
    const pos = this.pos, j = this.hJoint[k], c = this.hChild[k], u = this._u, w = this._w;
    const cu = Math.cos(angle) * this._vl, cw = Math.sin(angle) * this._vl;
    pos[c] = pos[j] + u[0] * cu + w[0] * cw;
    pos[c + 1] = pos[j + 1] + u[1] * cu + w[1] * cw;
    pos[c + 2] = pos[j + 2] + u[2] * cu + w[2] * cw;
  }

  solveHinge(k) {
    const angle = this.hingeAngle(k);
    if (!Number.isNaN(angle)) this.setHinge(k, Math.min(this.hMax[k], Math.max(this.hMin[k], angle)));
  }

  // Once per pass over the cones, since they turn limbs and never the torso
  aimFrame() {
    const pos = this.pos, f = this.frame, out = this.frameDirs;
    let ux = pos[f[1]] - pos[f[0]], uy = pos[f[1] + 1] - pos[f[0] + 1], uz = pos[f[1] + 2] - pos[f[0] + 2];
    const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-9) { out.fill(NaN); return; }
    ux /= ul; uy /= ul; uz /= ul;
    let sx = pos[f[2]] - pos[f[3]], sy = pos[f[2] + 1] - pos[f[3] + 1], sz = pos[f[2] + 2] - pos[f[3] + 2];
    const along = sx * ux + sy * uy + sz * uz;
    sx -= along * ux; sy -= along * uy; sz -= along * uz;
    const sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
    if (sl < 1e-9) { out.fill(NaN); return; }
    sx /= sl; sy /= sl; sz /= sl;
    out[0] = sx; out[1] = sy; out[2] = sz;
    out[3] = ux; out[4] = uy; out[5] = uz;
    out[6] = sy * uz - sz * uy; out[7] = sz * ux - sx * uz; out[8] = sx * uy - sy * ux;
  }

  // Of the angle from the cone's neutral line, or NaN when a segment has no length. aimFrame runs first
  coneCos(k) {
    const pos = this.pos, n = this._n, d = this._d, t = this.frameDirs;
    const sx = t[0], sy = t[1], sz = t[2], ux = t[3], uy = t[4], uz = t[5], fx = t[6], fy = t[7], fz = t[8];
    const o = k * 3, lx = this.cDir[o], ly = this.cDir[o + 1], lz = this.cDir[o + 2];
    n[0] = lx * sx + ly * ux + lz * fx; n[1] = lx * sy + ly * uy + lz * fy; n[2] = lx * sz + ly * uz + lz * fz;
    const j = this.cJoint[k], c = this.cChild[k];
    d[0] = pos[c] - pos[j]; d[1] = pos[c + 1] - pos[j + 1]; d[2] = pos[c + 2] - pos[j + 2];
    const dl = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
    if (dl < 1e-9) return NaN;
    return Math.min(1, Math.max(-1, (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / dl));
  }
  coneAngle(k) { return Math.acos(this.coneCos(k)); }

  // Runs after coneCos, whose _n and _d it reads
  turnCone(k, turn) {
    const n = this._n, d = this._d;
    let ax = d[1] * n[2] - d[2] * n[1], ay = d[2] * n[0] - d[0] * n[2], az = d[0] * n[1] - d[1] * n[0];
    const al = Math.sqrt(ax * ax + ay * ay + az * az);
    if (al < 1e-9) return;   // on the neutral line or straight away from it, so no single way to turn
    ax /= al; ay /= al; az /= al;
    const cos = Math.cos(turn), sin = Math.sin(turn), j = this.cJoint[k];
    this.rotateAbout(j, this.cChild[k], ax, ay, az, cos, sin);
    if (this.cCarry[k] >= 0) this.rotateAbout(j, this.cCarry[k], ax, ay, az, cos, sin);
  }

  // Rodrigues' rotation, with the angle given as (cos, sin)
  rotateAbout(j, i, ax, ay, az, cos, sin) {
    const pos = this.pos, x = pos[i] - pos[j], y = pos[i + 1] - pos[j + 1], z = pos[i + 2] - pos[j + 2];
    const k = (ax * x + ay * y + az * z) * (1 - cos);
    pos[i] = pos[j] + x * cos + (ay * z - az * y) * sin + ax * k;
    pos[i + 1] = pos[j + 1] + y * cos + (az * x - ax * z) * sin + ay * k;
    pos[i + 2] = pos[j + 2] + z * cos + (ax * y - ay * x) * sin + az * k;
  }

  solveCone(k) {
    const cos = this.coneCos(k);
    if (cos > this.cCosClear[k]) return;
    const angle = Math.acos(cos);
    if (angle > this.cMax[k]) this.turnCone(k, angle - this.cMax[k]);
  }

  // The shallowest way out lets bodies go over the car
  outOfBox(i, box) {
    const pos = this.pos, o = i * 3, r = this.radii[i] * this.kp;
    const dx = pos[o] - box.cx, dz = pos[o + 2] - box.cz, h = pos[o + 1] - box.y;
    const u = dx * box.fx + dz * box.fz, w = dx * box.sx + dz * box.sz;
    const penU = box.halfLen + r - Math.abs(u), penW = box.halfWid + r - Math.abs(w), penTop = box.top + r - h;
    if (penU <= 0 || penW <= 0 || penTop <= 0 || h < -r) return;
    if (penTop <= penU && penTop <= penW) pos[o + 1] += penTop;
    else if (penU <= penW) { const k = Math.sign(u) * penU; pos[o] += box.fx * k; pos[o + 2] += box.fz * k; }
    else { const k = Math.sign(w) * penW; pos[o] += box.sx * k; pos[o + 2] += box.sz * k; }
  }

  // Wakes a sleeping body
  nearBox(box) {
    const dx = this.boundX - box.cx, dz = this.boundZ - box.cz, r = this.boundR;
    return Math.abs(dx * box.fx + dz * box.fz) < box.halfLen + r && Math.abs(dx * box.sx + dz * box.sz) < box.halfWid + r &&
      this.boundY - r < box.y + box.top;
  }

  anchorCentre() {
    const pos = this.pos, an = this.anchors;
    let cx = 0, cz = 0;
    for (let k = 0; k < an.length; k++) { cx += pos[an[k] * 3]; cz += pos[an[k] * 3 + 2]; }
    this.cx = cx / an.length; this.cz = cz / an.length;
  }

  lowestY() {
    let y = Infinity;
    for (let i = 0, o = 1; i < this.n; i++, o += 3) y = Math.min(y, this.pos[o] - this.radii[i] * this.kp);
    return y;
  }

  // Squared metres per step
  maxStepSq() {
    const pos = this.pos, prev = this.prev;
    let m = 0;
    for (let o = 0; o < this.n * 3; o += 3) {
      const dx = pos[o] - prev[o], dy = pos[o + 1] - prev[o + 1], dz = pos[o + 2] - prev[o + 2], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > m) m = d2;
    }
    return m;
  }

  translate(dx, dz) {
    const pos = this.pos, prev = this.prev;
    for (let o = 0; o < this.n * 3; o += 3) { pos[o] += dx; prev[o] += dx; pos[o + 2] += dz; prev[o + 2] += dz; }
  }

  stopAxis(x, z) {
    const pos = this.pos, prev = this.prev;
    for (let o = 0; o < this.n * 3; o += 3) { if (x) prev[o] = pos[o]; if (z) prev[o + 2] = pos[o + 2]; }
  }

  at(i, out) { const o = i * 3; return out.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]); }

  // Verlet velocity is the gap to the last position, so moving that back is the kick
  kick(i, dvx, dvy, dvz) {
    const o = i * 3, h = NPC_TICK_S;
    this.prev[o] -= dvx * h; this.prev[o + 1] -= dvy * h; this.prev[o + 2] -= dvz * h;
  }

  nearest(x, y, z) {
    const pos = this.pos;
    let best = 0, bestSq = Infinity;
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      const dx = pos[o] - x, dy = pos[o + 1] - y, dz = pos[o + 2] - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestSq) { bestSq = d2; best = i; }
    }
    return best;
  }

  // Infinity on a miss, with the bounding sphere tested first
  segmentHit(ax, ay, az, dx, dy, dz) {
    if (sphereHit(ax, ay, az, dx, dy, dz, this.boundX, this.boundY, this.boundZ, this.boundR) === Infinity) return Infinity;
    const pos = this.pos, kp = this.kp;
    let best = Infinity;
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      const t = sphereHit(ax, ay, az, dx, dy, dz, pos[o], pos[o + 1], pos[o + 2], this.radii[i] * kp);
      if (t < best) { best = t; this.hitPart = i; }
    }
    return best;
  }
}

// Capped at RAGDOLL_MAX_DV, per step
function fallLaunch(a) {
  const dv = Math.min(a.downDV, RAGDOLL_MAX_DV) * NPC_TICK_S;
  return [Math.sin(a.downYaw) * dv, Math.cos(a.downYaw) * dv];
}

function placeFromRest(body, rest, shares, world, quat, a, v) {
  const [lx, lz] = fallLaunch(a);
  for (let i = 0; i < rest.length; i++) {
    v.copy(rest[i]).multiplyScalar(body.kp).applyQuaternion(quat).add(world);
    body.place(i, v, lx * shares[i], lz * shares[i]);
  }
}

// The renderer registers each animal's rig here, for its fall and its bullet hits
const fallRigs = {};
let hitReachM = NPC_RADIUS;   // the farthest any body can be hit from its centre
export function registerRig(type, rig) {
  fallRigs[type] = rig;
  const S = NPC_SIZE[type], tallest = Math.max(...[S.male, S.female].map(([mean, sd]) => mean + NPC_SIZE_Z_MAX * sd));
  hitReachM = Math.max(hitReachM, rig.hitR * tallest / S.rig);
  return rig;
}
// The top takes the full launch, so a body rolls toward the push
const BOX_RAG_CORE = 7;   // particles 0 to 6 are rigid
const BOX_RAG_LINKS = (() => {
  const links = [];
  for (let i = 0; i < BOX_RAG_CORE; i++) for (let j = i + 1; j < BOX_RAG_CORE; j++) links.push([i, j, 0.5, 0.5]);
  for (let l = 0; l < 4; l++) links.push([3 + l, 7 + l, 0, 1]);
  return links;
})();
const BOX_RAG_SHARES = [RAGDOLL_BASE_SHARE, RAGDOLL_BASE_SHARE, RAGDOLL_TOP_SHARE, ...Array(4).fill(RAGDOLL_BASE_SHARE), ...Array(4).fill(0)];
// massShares are what a bullet's momentum is divided by
class Fall {
  constructor(body, massShares) {
    this.body = body; this.massShares = massShares;
    this.owner = null; this.type = null; this.stillS = 0; this.asleep = false;
    this._v = new THREE.Vector3();
  }

  // The bullet stops in the body, so the particle takes all its momentum. A sleeping body wakes
  shot(i, kg, vx, vy, vz, bodyKg) {
    const perKg = kg / (this.massShares[i] * bodyKg);
    this.body.kick(i, vx * perKg, vy * perKg, vz * perKg);
    this.asleep = false; this.stillS = 0;
  }

  // Every particle gets the same push, so the body moves whole
  push(dvx, dvy, dvz) {
    for (let i = 0; i < this.body.n; i++) this.body.kick(i, dvx, dvy, dvz);
    this.asleep = false; this.stillS = 0;
  }
}
class BoxFall extends Fall {
  constructor(rig) {
    super(new VerletBody(11, BOX_RAG_LINKS, [rig.bodyR, rig.bodyR, rig.bodyR, ...Array(8).fill(rig.footR)], [0, 1]), RAGDOLL_MASS_SHARES.box);
    this.rig = rig;
  }

  start(a, world, quat, kp, ground) {
    this.body.kp = kp;
    placeFromRest(this.body, this.rig.points, BOX_RAG_SHARES, world, quat, a, this._v);
    this.body.begin(kp, ground);
  }
}

// Torso and head are rigid, and limbs bend on one-way hinges
const HUMAN_RAG_CORE = [0, 1, 2, 3, 4, 9, 10];
const HUMAN_RAG_LINKS = (() => {
  const links = [];
  for (let i = 0; i < HUMAN_RAG_CORE.length; i++) for (let j = i + 1; j < HUMAN_RAG_CORE.length; j++) links.push([HUMAN_RAG_CORE[i], HUMAN_RAG_CORE[j], 0.5, 0.5]);
  // The end nearer the torso is heavier
  for (const s of [0, 1]) links.push([3 + s, 5 + s, 0.2, 0.8], [5 + s, 7 + s, 0.5, 0.5], [9 + s, 11 + s, 0.3, 0.7], [11 + s, 13 + s, 0.5, 0.5]);
  return links;
})();
// Neutral angles loosely follow NASA's neutral body posture, and are estimates to tune rather than measured values
const HUMAN_RAG_JOINTS = {
  elbow: { flexDeg: 145, flexDir: -1, neutralDeg: 80 },
  knee: { flexDeg: 150, flexDir: 1, neutralDeg: 50 },
  shoulder: { forwardDeg: 40, outDeg: 25, coneDeg: 130 },   // from hanging down
  hip: { forwardDeg: 40, outDeg: 8, coneDeg: 70 }
};
// Under this axis share a hinge keeps its last good axis
const HUMAN_RAG_HINGE_MIN_AXIS = 0.1;
const RAD_PER_DEG = Math.PI / 180;
const hingeRange = ({ flexDeg, flexDir, neutralDeg }) => {
  const flex = flexDir * flexDeg * RAD_PER_DEG;
  return [Math.min(0, flex), Math.max(0, flex), flexDir * neutralDeg * RAD_PER_DEG];
};
// `out` is the side, +1 or -1
const coneRange = ({ forwardDeg, outDeg, coneDeg }, out) => {
  const x = out * Math.tan(outDeg * RAD_PER_DEG), z = Math.tan(forwardDeg * RAD_PER_DEG), l = Math.sqrt(x * x + 1 + z * z);
  return [x / l, -1 / l, z / l, coneDeg * RAD_PER_DEG];
};
const HUMAN_RAG_HINGES = (() => {
  const elbow = hingeRange(HUMAN_RAG_JOINTS.elbow), knee = hingeRange(HUMAN_RAG_JOINTS.knee), hinges = [];
  for (const s of [0, 1]) hinges.push([3 + s, 5 + s, 7 + s, 3, 4, ...elbow], [9 + s, 11 + s, 13 + s, 9, 10, ...knee]);
  return hinges;
})();
// [joint, child, carried], so a hand or foot turns with its limb
const HUMAN_RAG_CONES = (() => {
  const cones = [];
  for (const s of [0, 1]) {
    const out = s === 0 ? 1 : -1;
    cones.push([3 + s, 5 + s, 7 + s, ...coneRange(HUMAN_RAG_JOINTS.shoulder, out)], [9 + s, 11 + s, 13 + s, ...coneRange(HUMAN_RAG_JOINTS.hip, out)]);
  }
  return cones;
})();
const HUMAN_RAG_FRAME = [0, 1, 3, 4];
// Rig units
const HUMAN_RAG_RADII = [2.3, 2.3, 1.9, 1.5, 1.5, 0.9, 0.9, 0.6, 0.6, 1.8, 1.8, 1.2, 1.2, 0.9, 0.9];
// The upper body leads, so it topples toward the push. Limbs are 0 here because humanLaunchShares sets them
const HUMAN_RAG_SHARES = [RAGDOLL_BASE_SHARE, RAGDOLL_TOP_SHARE, RAGDOLL_TOP_SHARE, RAGDOLL_TOP_SHARE, RAGDOLL_TOP_SHARE,
  0, 0, 0, 0, RAGDOLL_BASE_SHARE, RAGDOLL_BASE_SHARE, 0, 0, 0, 0];
// Arms go with the push and legs against it, at random strength
function humanLaunchShares(out) {
  out.set(HUMAN_RAG_SHARES);
  for (const s of [0, 1]) {
    const arm = RAGDOLL_ARM_SWING * (1 + RAGDOLL_SWING_SPREAD * (2 * Math.random() - 1));
    const leg = RAGDOLL_LEG_SWING * (1 + RAGDOLL_SWING_SPREAD * (2 * Math.random() - 1));
    out[5 + s] = RAGDOLL_TOP_SHARE + arm / 2; out[7 + s] = RAGDOLL_TOP_SHARE + arm;
    out[11 + s] = -leg / 2; out[13 + s] = -leg;
  }
  return out;
}
function humanRagRest(shape) {
  const R = HUMAN_RIG, at = R.at;
  const arm = (s, y) => new THREE.Vector3(s * (R.shoulderX + (R.shoulder - y) * HUMAN_ARM_FLARE) * shape.shoulder, y, 0);
  const leg = (s, y) => new THREE.Vector3(s * (R.legX - (R.hip - y) * R.legSplay) * shape.hip, y, 0);
  return [new THREE.Vector3(0, R.hip, 0), new THREE.Vector3(0, at(0.84), 0), new THREE.Vector3(0, at(0.94), 0),
    arm(1, R.shoulder), arm(-1, R.shoulder), arm(1, R.elbow), arm(-1, R.elbow), arm(1, at(0.44)), arm(-1, at(0.44)),
    leg(1, R.hip), leg(-1, R.hip), leg(1, R.knee), leg(-1, R.knee), leg(1, R.ankle), leg(-1, R.ankle)];
}
export class HumanFall extends Fall {
  constructor() {
    super(new VerletBody(15, HUMAN_RAG_LINKS, HUMAN_RAG_RADII, [0, 1], HUMAN_RAG_HINGES, HUMAN_RAG_CONES, HUMAN_RAG_FRAME), RAGDOLL_MASS_SHARES.human);
    this.rest = null;
    this.lieReach = 0;   // metres, for bodyDown's pull
    this.shares = new Float64Array(HUMAN_RAG_SHARES.length);
  }

  start(a, world, quat, kp, ground) {
    this.rest = humanRagRest(a.look.shape);
    this.body.kp = kp;
    const an = this.body.anchors;
    this.lieReach = an.reduce((sum, i) => sum + this.rest[i].y - HUMAN_RIG.foot, 0) / an.length * kp;
    placeFromRest(this.body, this.rest, humanLaunchShares(this.shares), world, quat, a, this._v);
    this.body.begin(kp, ground);
  }
}

export function sampleFightKeys(keys, u, out) {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1], f = fightEase(fightClamp01((u - a.t) / (b.t - a.t)));
  for (const k of FIGHT_KEY_FIELDS) out[k] = a[k] + (b[k] - a[k]) * f;
  return out;
}
export const legSwingOf = (a, rig) => a.runs() ? GAIT_GALLOP_SWING : rig.walkSwing;   // a run gallops, with a wider swing
// An animal's roll, move and leg swing now, shared by the drawn rig and the bullet test so both agree
export function boxRigPose(a, now, rig, out) {
  // With no sim fall, roll it onto the pushed side
  const down = a.fall ? 0 : downShare(a, now), knocked = !!a.fall || down > 0;   // true means lying or ragdoll, so no move or walk
  out.roll = (Math.sin(a.downYaw - a.facingAngle) < 0 ? 1 : -1) * down * Math.PI / 2;
  out.sink = down * rig.lieDrop;
  // A playing move takes over the legs
  const played = a.playing ?? NPC_FIGHT_MOVES[a.type], u = (now - a.moveAt) / played.moveS;
  out.move = !knocked && u >= 0 && u < 1 ? sampleFightKeys(played.keys, u, out.keys) : null;
  if (out.move) {
    // The anchor joint must stay in place while the body tips
    const m = out.move, an = rig.fightAnchor, c = Math.cos(m.pitch), s = Math.sin(m.pitch);
    m.up = m.rise + (an ? an.y - (an.y * c - an.z * s) : 0);
    m.forward = m.lunge + (an ? an.z - (an.y * s + an.z * c) : 0);
  }
  out.legSwing = !out.move && !knocked && a.moving ? Math.sin(a.animTime) * legSwingOf(a, rig) : 0;   // radians at the hip
  return out;
}
// Falls back to the sex's reference with no look
function humanBmi(sex, look) {
  return look ? look.bmi : NPC_REF_BMI[sex];
}
export function humanMassKg(sex, look, heightM) {
  return humanBmi(sex, look) * heightM * heightM;
}
// Fat counts only at NPC_FAT_STRENGTH_SHARE
export function humanFightMassKg(sex, look, heightM) {
  return humanMassKg(sex, look, heightM) * fightMassShare(look ? look.bodyFat : NPC_REF_BODY_FAT[sex]);
}
export function personInfoKey(age, sex, look, heightM) {
  const lb = Math.round(humanMassKg(sex, look, heightM) * LB_PER_KG);
  const inches = Math.round(heightM / M_PER_IN);
  return ((age + 2) * 1000 + inches) * 10000 + lb;
}
const personInfoLb = key => key % 10000;
// The readout shows lean mass at this share as muscle
const MUSCLE_SHARE_OF_LEAN = 0.5;
const BODY_TYPE_NAMES = { meso: 'Meso', endo: 'Endo', ecto: 'Ecto' };
function humanBodyType(look) {
  let best = null;
  for (const k in BODY_TYPE_NAMES) {
    const rating = look ? look[k] : NPC_BODY_POP[k].mean;
    if (best === null || rating > best.rating) best = { k, rating };
  }
  return BODY_TYPE_NAMES[best.k];
}
export function personBodyFields(key, sex, look) {
  const lb = personInfoLb(key), fatShare = look ? look.bodyFat : NPC_REF_BODY_FAT[sex];
  return [`Fat ${Math.round(lb * fatShare)} lb`, `Muscle ${Math.round(lb * (1 - fatShare) * MUSCLE_SHARE_OF_LEAN)} lb`, humanBodyType(look)];
}
export const feetInches = inches => `${Math.floor(inches / 12)}'${inches % 12}"`;
export function personInfoFields(key, sex) {
  const lb = personInfoLb(key), inches = Math.floor(key / 10000) % 1000, age = Math.floor(key / 1e7) - 2;
  return [`Age ${age < 0 ? '<' + NPC_ADULT_AGE : age}`, sex === 'male' ? 'M' : 'F', feetInches(inches), `${lb} lb`];
}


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

// Picked after the scan, once pack sums are known
const _preyObj = [], _preyD2 = [], _preyKey = [], _preySight = [];
let _nPrey = 0;
function addPrey(obj, d2, key, sight) {
  _preyObj[_nPrey] = obj; _preyD2[_nPrey] = d2; _preyKey[_nPrey] = key; _preySight[_nPrey] = sight; _nPrey++;
}

// The mean of its sexes' reference bodies at mean height
const REF_ADULT_KG = Object.fromEntries(Object.keys(SPECIES).map(t => {
  const sexes = ['male', 'female'], hOf = sex => NPC_SIZE[t][sex][0];
  const kg = sex => t === 'human' ? NPC_REF_BMI[sex] * hOf(sex) * hOf(sex) : NPC_REF_MASS_KG[t][sex];
  return [t, sexes.reduce((sum, sex) => sum + kg(sex), 0) / sexes.length];
}));

// The spot stays remembered after the thing is lost from sight
class SenseTarget {
  constructor() {
    this.known = false;   // false once lost, though the last spot is kept
    this.x = 0; this.y = 0; this.z = 0;
    this.sin = 0; this.cos = 0; this.elev = 0;
    this.dist = 1;        // No target reads as sight's edge, never 0, which would mean touching
    this.nearestD2 = Infinity;
  }

  // Sensed at `spot`, in direction (sin, cos, elev) at `dist`
  see(spot, sin, cos, elev, dist) {
    this.known = true;
    this.x = spot.x; this.y = spot.y; this.z = spot.z;
    this.aim(sin, cos, elev, dist);
  }

  aim(sin, cos, elev, dist) { this.sin = sin; this.cos = cos; this.elev = elev; this.dist = dist; }

  forget() { this.known = false; this.aim(0, 0, 0, 1); }
}
const SENSES = ['food', 'water', 'predator', 'mate'];   // The brain reads its targets in this order, so reordering breaks its inputs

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
    // Relation masks read kindId and bodies read typeId, since a person who turns changes only kind
    this.kindId = NPC_KIND_IDS[type];
    this.kindSpec = NPC_KIND_SPECS[type];
    this.zombie = false;          // never undone
    this.turnAt = Infinity;       // Infinity while uninfected
    this.brokenBone = false;      // for life
    this.speed = spec.speed;   // setBodyRates must follow any write
    this.strength = NPC_GENE_START.strength;   // setBodyRates must follow any write
    this.WATER_SPEED_FACTOR = 0.45;
    this.submerged = false;
    this.startHealth = spec.health;   // also sets meal size, bite and bullet damage and brain reward scale
    this.setToughness(NPC_GENE_START.toughness);
    this.visionDistance = tools.random(500, 2000) * NPC_UNIT;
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
    this.setSizeZ(tools.gauss());
    this.look = type === 'human' ? humanLook(this.sex) : null;   // render only
    this.waterIncrement = this.startHealth * 0.000001;
    this.ageDepl = this.startHealth * NPC_AGE_DEPLETION_RATE;
    this.setBodyRates();
    // Undefined for species that do not pounce
    this.pounceSpec = NPC_POUNCES[type];
    this.mutationMulti = 0.5;
    this.lastChildTime = ecosystem.time;
    this.childGracePeriod = (15 + Math.random() * 15) * spec.grace * MATE_TIME_MULT;
    this.lookForMate = false;

    this.targets = { food: new SenseTarget(), water: new SenseTarget(), predator: new SenseTarget(), mate: new SenseTarget() };
    this.priority = null;          // a goal name such as 'predator' or 'food', or null when exploring
    this.speedScale = 1;
    this.sprinting = false;
    this.nextAttackAt = 0;
    this.nextBiteAt = 0;
    this.noEatUntil = 0;
    // No steps while ecosystem.time < fightUntil
    this.moveAt = -Infinity; this.playing = null; this.moveSide = 1; this.fightFrom = 0; this.fightUntil = 0;
    // downYaw and downDV are for render
    this.downAt = -Infinity; this.downUntil = 0; this.downYaw = 0; this.downDV = 0;
    this.contactTick = -Infinity;   // last tick the player or the car touched it
    this.fall = null;               // null unless knocked down or dead with ragdolls on
    this.corpseUntil = 0;
    this.diedAt = 0;                // its readouts stop here
    this.quarry = null;      // an animal or the avatar
    // Summed over the pack in sight
    this.packMassKg = 0; this.packHeightM = 0;
    this.pounceAt = -Infinity;
    this.nextPounceAt = 0;
    this.fleeFrom = null;
    this.fleeUntil = 0;
    this.bumpScale = 1;

    // One roll splits people into a zombie slice, an armed brainless slice and the rest
    const human = type === 'human';
    const zombieShare = ecosystem.seedingZombies ? RULE_PEOPLE.zombieShare : 0;   // only at world load in Zombies mode
    const roll = human ? Math.random() : 1;   // 1 puts every other species in no slice
    this.seedZombie = roll < zombieShare;                                         // true means no brain, no gun, and turned by startOutbreak
    const armed = !this.seedZombie && roll < zombieShare + ecosystem.armedShare;  // true means no brain and a gun
    const ruled = human && (this.seedZombie || armed || ecosystem.brainlessOn);    // true means no brain, so the rule AI drives it
    this.brain = spec.brain && !ruled ? new SpikingNetwork(Animal.INPUT_DIMS) : null;
    this.ACTION_HOLD = this.brain ? 60 : DEER_THINK_TICKS;
    this.gun = armed ? WEAPONS[RULE_PEOPLE.weapon] : null;   // RULE_PEOPLE gives endless rounds
    // Rad/s, where Infinity turns at once
    this.turnRate = TURN_RATES[type] ?? (this.brain ? HUMAN_TURN_RATE : Infinity);
    // Radians each way, half the group size, 0 unarmed
    const [hunterMOA, averageMOA] = RULE_PEOPLE.groupMOA;
    this.aimErrorRad = armed ? (hunterMOA + Math.random() * (averageMOA - hunterMOA)) / 2 * Math.PI / (180 * 60) : 0;
    this.looter = armed && Math.random() < RULE_PEOPLE.looterShare;   // true means it shoots a Survivor player, then stands over the body
    this.lootMark = null;                               // the player it has shot at, whose body is the loot
    this.killsToLoot = [];                              // people it shot dead in Apocalypse, oldest first
    this.lootDoneAt = Infinity;                         // when the search under way ends, Infinity with none
    this.inventory = [];                                // items it has collected, with no limit
    this.searched = false;                              // true once its body has been looted
    this.setFood(ruled ? RULE_PEOPLE.food : spec.food);
    this.prey = null;                                   // the food in sight, or null
    this.onSight = null;                                // the nearest body of a kind it shoots on sight, or null
    this.foe = null; this.foeUntil = 0;                 // the last attacker, and until when it is a target
    this.aimer = null;                                  // the player or armed person last seen aiming at it
    this.avoidAimerFrom = 0;                            // set after the reaction delay
    this.avoidAimerUntil = 0;
    this.playerNoticedAt = NaN;                         // NaN while out of sight
    this.lastShotAt = -Infinity;
    this.nextShotAt = 0;
    this.pairShotDue = false;                           // true while the second shot of a pair is pending
    this.actionTimer = Math.floor(Math.random() * this.ACTION_HOLD);
    // Radians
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
    // In years
    this.ageBaseTick = ecosystem.ticks;
    this.ageBase = NPC_START_AGE[0] + Math.random() * (NPC_START_AGE[1] - NPC_START_AGE[0]);

    this.animTime = Math.random() * Math.PI * 2;
    // Render only
    this.gait = { x: NaN, z: NaN, speed: 0, phase: Math.random() * Animal.TWO_PI, swing: 0, run: 0 };

    this.focusX = this.position.x;
    this.focusZ = this.position.z;
    this.tob = ecosystem.time;

    this._hx = NaN; this._hz = NaN; this._hv = -1; this._h = 0;

    // The last wall-clear position, which Ecosystem.collide falls back to
    this.freeX = this.position.x; this.freeZ = this.position.z;
    this._fx = NaN; this._fz = NaN;

    this.home = null;
    this._gk = -1;   // -1 when not filed
  }

  setFov(h, v) {
    this.fovH = tools.clamp(h, Animal.FOV_H_MIN, Animal.FOV_H_MAX);
    this.fovV = tools.clamp(v, Animal.FOV_V_MIN, Animal.FOV_V_MAX);
    this.cosFovH = Math.cos(this.fovH);
    this.tanFovV = Math.tan(this.fovV);
  }

  // Arena units
  footLift() {
    const hs = this.heightScale;
    return this.spec.lift * hs;
  }

  eyeY() {
    return this.position.y + this.eyeOffset * this.heightScale * NPC_UNIT;
  }

  // The one cone test, for senseIfCloser and inFov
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
    if (ecosystem.avatar.isThreatTo(this.kindId)) this.senseIfCloser(T.predator, ecosystem.avatar.position);
    this.sensePlants();
    this.senseFoodBoxes();
    this.senseWater();

    for (const sense of SENSES) if (T[sense].known && this.outOfRange(T[sense])) T[sense].forget();
    this.refreshRays();
  }

  senseAnimals(grid) {
    const { predator, food, mate } = this.targets;
    const kind = this.kindId, huntedBy = HUNTED_BY_MASK[kind], hunts = HUNTS_MASK[kind];
    const eye = Animal._eye, seen = ecosystem._qSeen;
    const n = grid.queryInto(seen, eye.x, eye.z, this.visionDistance);
    for (let i = 0; i < n; i++) {
      const other = seen[i];
      if (other === this) continue;
      const spot = other.position, dx = spot.x - eye.x, dz = spot.z - eye.z;
      if (dx * dx + dz * dz > this.visionDistSq) continue;
      const kindBit = 1 << other.kindId;
      if ((huntedBy & kindBit) !== 0) this.senseIfCloser(predator, spot);
      if ((hunts & kindBit) !== 0) this.senseIfCloser(food, spot);
      if (other.kindId === kind && this.sex !== other.sex) this.senseIfCloser(mate, spot);
    }
  }

  sensePlants() {
    const eye = Animal._eye, seen = ecosystem._qSeenPlants;
    const n = ecosystem.plantSight.queryInto(seen, eye.x, eye.z, this.visionDistance);
    for (let i = 0; i < n; i++) if (seen[i].alive) this.senseIfCloser(this.targets.food, seen[i].position);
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

  // Recomputed only when the heading changed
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
    inp[16] = this.foodNeed < 100 ? this.foodNeed / 100 : 1;
    inp[17] = this.waterNeed < 100 ? this.waterNeed / 100 : 1;
    inp[18] = this.health / this.maxHealth;

    this.targetHeading = wrapAngle(this.facingAngle + this.brain.think(inp));
    this.moving = true;
  }

  // Thinking picks the top need now and then, while steering runs every tick
  thinkDeer(grid) {
    if (Math.random() <= 1 - Math.pow(1 - DEER_EXPLORE_P, DEER_THINK_TICKS)) this.newExploreCoords();
    this.searchDeer(grid);
    const { food, water, predator, mate } = this.targets;

    let best = null, bestV = -Infinity;
    if (predator.known && this.avoidNeed > bestV) { best = 'predator'; bestV = this.avoidNeed; }
    // A night hunt outranks all but fleeing
    if (this.quarry !== null && best === null) { best = 'hunt'; bestV = Infinity; }
    if (food.known && this.foodNeed > bestV) { best = 'food'; bestV = this.foodNeed; }
    if (water.known && this.waterNeed > bestV) { best = 'water'; bestV = this.waterNeed; }
    if (mate.known && this.reproductionNeed > bestV) { best = 'mate'; bestV = this.reproductionNeed; }
    // Once someone it shot lies dead, the body comes before everything but fleeing
    const lootBody = this.bodyToLoot();
    if (best !== 'predator' && lootBody !== null) best = 'loot';
    // A fight comes before all but fleeing, while prey is shot within the food goal instead
    if (best !== 'predator' && this.gun !== null && this.fightTarget(ecosystem.time) !== null) best = 'fight';
    this.priority = best;

    const x = this.position.x, z = this.position.z;
    if (best === 'predator') {
      const ax = x - predator.x, az = z - predator.z;
      if (ax !== 0 || az !== 0) this.headTo(wrapAngle(Math.atan2(ax, az)));
    } else if (best === 'hunt') { this.focusX = this.quarry.position.x; this.focusZ = this.quarry.position.z; }
    else if (best === 'loot') { this.focusX = lootBody.position.x; this.focusZ = lootBody.position.z; }
    else if (best === 'food') { this.focusX = food.x; this.focusZ = food.z; }
    else if (best === 'water') { this.focusX = water.x; this.focusZ = water.z; }
    else if (best === 'mate') { this.focusX = mate.x; this.focusZ = mate.z; }

    const fx = predator.x - x, fz = predator.z - z;
    const fighting = best === 'fight';   // true means it stands its ground, facing the target
    const chase = best === 'hunt' || best === 'loot' || (best === 'food' && this.food !== 'plant');
    this.sprinting = chase || (best === 'predator' && fx * fx + fz * fz <= DEER_SPRINT_DIST * DEER_SPRINT_DIST);
    this.speedScale = best === 'predator' ? 1 : DEER_CRUISE;
    this.bumpScale = 1;
    if (best !== 'predator' && !fighting) this.aimAtFocus();
    this.moving = !fighting;
  }

  aimAtFocus() {
    const dx = this.focusX - this.position.x, dz = this.focusZ - this.position.z;
    if (dx !== 0 || dz !== 0) this.headTo(wrapAngle(Math.atan2(dx, dz)));
  }

  headTo(angle) {
    this.targetHeading = angle;
    if (this.turnRate === Infinity) this.heading = angle;
  }

  // With no target left it decides again next tick
  steerFight() {
    const t = this.fightTarget(ecosystem.time);
    if (t === null) { this.priority = null; this.actionTimer = 0; return; }
    this.headToward(t.position.x, t.position.z, 1);
  }

  steerDeer() {
    // Sprinting burns DEER_SPRINT_ENERGY x walking energy
    if (this.runs()) this.foodNeed += this.foodIncrement * (DEER_SPRINT_ENERGY - 1);

    if (this.priority === 'hunt') { this.steerHunt(); return; }
    if (this.priority === 'loot') { this.steerLoot(); return; }
    if (this.priority === 'fight') { this.steerFight(); return; }
    // The heading holds until the next decision, so only arrival is checked
    if (this.priority === 'predator' || !this.moving) return;
    const dx = this.focusX - this.position.x, dz = this.focusZ - this.position.z;
    const step = this.stepLength();
    if (dx * dx + dz * dz <= step * step) {
      if (this.priority === null) { this.newExploreCoords(); this.aimAtFocus(); }
      else this.moving = false;
    }
  }

  get corpse() { return !this.alive && ecosystem.time < this.corpseUntil; }   // a body still lying there, for looters

  // Its own kills first, then the player's body, or null. Kills gone or already searched are let go
  bodyToLoot() {
    const kills = this.killsToLoot;
    while (kills.length > 0 && (!kills[0].corpse || kills[0].searched)) kills.shift();
    if (kills.length > 0) return kills[0];
    return this.lootMark !== null && this.lootMark.corpse ? this.lootMark : null;
  }

  // A body gone (eaten, expired or a new run) ends it. It searches a person's body, and only stands over the player's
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

  // It takes everything, the dropped gun too
  lootPerson(body) {
    for (const item of searchBody(body).splice(0)) this.takeItem(item);
    const gun = groundItems.takeFrom(body);
    if (gun !== null) this.takeItem(gun);
  }
  // Food and water are used up at once, needed or not, and the rest is kept
  takeItem(item) {
    if (item.food > 0) this.eatFood(item.food);
    if (item.water > 0) this.waterNeed = Math.max(0, this.waterNeed - item.water);
    if (item.food === 0 && item.water === 0) this.inventory.push(item);
  }

  canHunt(q) {
    if (q === null || !q.alive || !ecosystem.night) return false;
    return q === ecosystem.avatar ? q.isPreyFor(this.kindId) : (NIGHT_PREY_MASK[this.kindId] & (1 << q.kindId)) !== 0;
  }

  // A pack attacks only when its summed mass or height beats the prey's
  mayAttack(q) {
    if (this.kindSpec.pack !== true) return true;
    return this.packMassKg >= q.bodyMassKg() || this.packHeightM >= q.bodyHeightM();
  }

  steerHunt() {
    const q = this.quarry, now = ecosystem.time;
    if (!this.canHunt(q)) {
      this.quarry = null; this.priority = null; this.sprinting = false;
      this.actionTimer = 0;   // decide again next tick
      return;
    }
    if (this.pouncing(now)) return;
    this.focusX = q.position.x; this.focusZ = q.position.z;
    this.aimAtFocus();
    this.moving = true;
    const P = this.pounceSpec;
    if (P === undefined || now < this.nextPounceAt || now < this.heldUntil()) return;
    const dx = this.focusX - this.position.x, dz = this.focusZ - this.position.z, reach = this.leapLength(P);
    if (dx * dx + dz * dz > reach * reach) return;
    this.pounceAt = this.moveAt = now;
    this.playing = P;
    this.nextPounceAt = now + P.moveS + P.cooldownS;
    this.bumpScale = 1;
  }

  pouncing(now) {
    const P = this.pounceSpec;
    return P !== undefined && now - this.pounceAt < P.moveS;
  }

  leapSpeed(P) { return P.leapOver * this.sprintSpeed(); }
  leapLength(P) { return this.leapSpeed(P) * P.moveS * (1 - P.leapAt); }

  // -1 when not pouncing, and 0 while crouched
  pounceStep() {
    const now = ecosystem.time;
    if (!this.pouncing(now)) return -1;
    const P = this.pounceSpec;
    if ((now - this.pounceAt) / P.moveS < P.leapAt) return 0;
    const q = this.quarry, flight = this.leapSpeed(P) * this.bumpScale * NPC_TICK_S;
    if (q === null) return flight;   // the hunt ended mid-air, but the leap carries on
    this.headingDir();
    const along = (q.position.x - this.position.x) * this._dirSin + (q.position.z - this.position.z) * this._dirCos;
    return Math.max(0, Math.min(flight, along - Ecosystem.CONTACT_DIST * POUNCE_LAND_SHORT));
  }

  searchDeer(grid) {
    const T = this.targets;
    for (const sense of SENSES) T[sense].known = false;
    this.avoidNeed = 0;
    this.quarry = null;
    this.onSight = null;
    // At night, night prey is quarry even if fled by day
    const quarryMask = ecosystem.night ? NIGHT_PREY_MASK[this.kindId] : 0;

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
    for (const best of [predator, mate, packHunter, shootOnSight]) best.clear();   // let go of the references
  }

  groundD2(spot) {
    const dx = spot.x - this.position.x, dz = spot.z - this.position.z;
    return dx * dx + dz * dz;
  }

  // Nearest rings first, so the scan can stop early
  scanNeighbours(grid, quarryMask) {
    const x = this.position.x, z = this.position.z, r = this.visionDistance, vd = this.visionDistSq;
    const food = this.food, foodId = this.foodId, kind = this.kindId, sex = this.sex;
    // An armed animal stands against some kinds it would otherwise flee
    const armed = this.gun !== null, sightMask = armed ? SHOOTS_ON_SIGHT_MASK[kind] | ecosystem.peopleShotMask : 0, standMask = armed ? ARMED_STANDS_MASK[kind] : 0;
    const huntedBy = HUNTED_BY_MASK[kind] & ~quarryMask & ~standMask;
    const pack = this.kindSpec.pack === true;   // packmates in sight are summed, so no early stop
    const joins = quarryMask !== 0 && pack;     // true means it looks for packmates' hunts to join
    // No early stop, as smaller prey may lie farther
    const wantsPrey = (food !== null && food !== 'plant') || quarryMask !== 0;
    // A neighbour no branch below acts on is skipped before its position is read
    const actsOnMask = quarryMask | (foodId >= 0 ? 1 << foodId : 0) | sightMask | huntedBy;
    const { predator, mate, packHunter, shootOnSight } = _scan;
    _scan.packKg = this.bodyMassKg(); _scan.packM = this.bodyHeightM();   // the sums start with this animal's own body
    _nPrey = 0;
    if (grid.blocks === null) return;

    // True when no neighbour farther than sqrt(d2) could change a pick
    const settled = d2 => (huntedBy === 0 || predator.d2 < d2) && !wantsPrey && !pack && (sightMask === 0 || shootOnSight.d2 < d2) &&
      mate.d2 < d2;
    const { K, nested } = grid.ringBox(x, z, r);
    grid.gatherRings();
    const drift = Math.sqrt(ecosystem.drift2);
    for (let k = 0; k <= K; k++) {
      if (k > 0 && nested) {
        const floorM = grid.ringFloor(k) - drift;   // everything in this ring is at least this far
        if (floorM > r || (floorM > 0 && settled(floorM * floorM))) break;
      }
      for (let q = grid.ringHead[k]; q >= 0; q = grid.ringNext[q]) {
        const bucket = grid.ringBuckets[q], firstKey = grid.ringKeys[q];
        for (let b = 0; b < bucket.length; b++) {
          const other = bucket[b];
          if (other === this || !other.alive) continue;
          const oid = other.kindId, kindBit = 1 << oid;
          if ((actsOnMask & kindBit) === 0 && (oid !== kind || (!pack && other.sex === sex))) continue;
          const at = other.position, dx = at.x - x, dz = at.z - z, d2 = dx * dx + dz * dz;
          if (d2 > vd) continue;
          const key = firstKey + b;
          if ((quarryMask & kindBit) !== 0 || oid === foodId) addPrey(other, d2, key, 1);
          else if ((sightMask & kindBit) !== 0) this.takeIfSeen(shootOnSight, other, d2, key);
          else if ((huntedBy & kindBit) !== 0) this.takeIfSeen(predator, other, d2, key);
          else if (oid === kind) {
            if (pack) { _scan.packKg += other.bodyMassKg(); _scan.packM += other.bodyHeightM(); }
            if (joins && other.priority === 'hunt' && this.canHunt(other.quarry)) this.takeIfSeen(packHunter, other, d2, key);
            if (other.sex !== sex) this.takeIfSeen(mate, other, d2, key);
          }
        }
      }
    }
  }

  // The costly sight test runs last
  takeIfSeen(best, other, d2, key) {
    if (best.yieldsTo(d2, key) && this.inSight(other.position.x, other.position.y, other.position.z)) best.take(other, d2, key);
  }

  // A predator by kind, or prey by night (isPreyFor) or always (isFoodFor, zombies)
  assessPlayer(predatorD2) {
    const player = ecosystem.avatar, now = ecosystem.time;
    const isPrey = player.isPreyFor(this.kindId) || player.isFoodFor(this.foodId);
    const isThreat = player.isThreatTo(this.kindId);
    if (!isThreat) this.playerNoticedAt = NaN;
    if (!isThreat && !isPrey) return;
    const at = player.position, d2 = this.groundD2(at), inRange = d2 <= this.visionDistSq;
    if (!isThreat) {
      if (inRange) addPrey(player, d2, -1, 1);   // the avatar never wins a tie
      return;
    }
    // A reaction delay, then it flees for as long as the threat stays in sight
    const visible = inRange && this.inSight(at.x, at.y, at.z);
    if (!visible) this.playerNoticedAt = NaN;
    else if (Number.isNaN(this.playerNoticedAt) && this.inFov(at.x, at.y, at.z)) this.playerNoticedAt = now;
    const reacted = now >= this.playerNoticedAt + NPC_REACT_S;   // false while playerNoticedAt is NaN
    if (visible && reacted && d2 <= predatorD2) { this.seen(this.targets.predator, at); this.avoidNeed = Infinity; }
  }

  // Aiming alone makes the player or an armed person a threat, once the reaction delay has passed
  assessAimer(predatorD2) {
    const aimer = this.aimer, now = ecosystem.time;
    if (aimer === null || !aimer.alive || now < this.avoidAimerFrom || now >= this.avoidAimerUntil) return;
    const at = aimer.position, d2 = this.groundD2(at);
    if (d2 > this.visionDistSq || d2 > predatorD2 || !this.inSight(at.x, at.y, at.z)) return;
    this.seen(this.targets.predator, at);
    this.avoidNeed = Infinity;
  }

  // Night prey is hunted, food only chased when hunger leads
  choosePrey(quarryMask) {
    let bestSize = Infinity, bestD2 = Infinity, bestKey = -1, best = null;
    const bySize = this.kindSpec.nearestPrey !== true;   // true means smallest then nearest (coyotes), false means nearest only (zombies)
    for (let i = 0; i < _nPrey; i++) {
      const prey = _preyObj[i], d2 = _preyD2[i], key = _preyKey[i];
      _preyObj[i] = null;   // let go of the reference
      if (!this.mayAttack(prey)) continue;
      const size = bySize ? Animal.preySize(prey) : 0;
      if (!(Animal.preyAhead(size, d2, bestSize, bestD2) || (size === bestSize && d2 === bestD2 && key > bestKey))) continue;
      if (_preySight[i] === 1 && !this.inSight(prey.position.x, prey.position.y, prey.position.z)) continue;
      bestSize = size; bestD2 = d2; bestKey = key; best = prey;
    }
    this.prey = best;
    if (best === null) return;
    const isQuarry = best === ecosystem.avatar ? best.isPreyFor(this.kindId) : (quarryMask & (1 << best.kindId)) !== 0;
    if (isQuarry) this.quarry = best;
    this.seen(this.targets.food, best.position);
  }

  findPlantAndWater() {
    const x = this.position.x, z = this.position.z, r = this.visionDistance, vd = this.visionDistSq;
    const plant = this.food === 'plant' ? ecosystem.plantSight.nearest(x, z, r, vd, true) : null;
    if (plant) this.seen(this.targets.food, plant.position);
    const water = ecosystem.waterSight.nearest(x, z, r, vd, false);
    if (water) this.seen(this.targets.water, water.position);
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

  sprintSpeed() { return DEER_SPRINT_OVER * Math.max(RUN_SPEED, ecosystem.fastestHunterMSById[this.kindId]); }

  // Deer slide along walls like the car
  moveDeer(step) {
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
      w.set(p.x, 0, p.z);
      if (!resolveCollisions(w, NPC_RADIUS, feet, feet + NPC_COLLIDE_H, STEP_UP)) continue;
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
        let dy = Math.atan2(tx, tz) - this.heading;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.heading = this.targetHeading = wrapAngle(this.heading + dy * CAR_ALIGN);
      }
    }
  }

  // The distance is across the ground
  seen(target, spot) {
    const dx = spot.x - this.position.x, dy = spot.y - this.eyeY(), dz = spot.z - this.position.z;
    const h = Math.hypot(dx, dz) || 1;
    target.see(spot, dx / h, dz / h, dy / Math.hypot(h, dy), Math.min(1, h / this.visionDistance));
  }

  // Up to 10 draws for an open outdoor spot
  newExploreCoords() {
    for (let k = 0; k < 10; k++) {
      this.focusX = ecosystem.minX + Math.random() * (ecosystem.maxX - ecosystem.minX);
      this.focusZ = ecosystem.minZ + Math.random() * (ecosystem.maxZ - ecosystem.minZ);
      if (isOpen(this.focusX, this.focusZ)) return;
    }
  }

  static _wallPos = new THREE.Vector3();

  // Stepped, so near-equal prey tie and the nearer one wins
  static preySize(q) { return Math.round(q.bodyMassKg() / PREY_SIZE_STEP_KG); }
  // Smaller first, then nearer
  static preyAhead(s, d2, sB, dB) { return s < sB || (s === sB && d2 < dB); }

  move() {
    const lift = this.footLift() * NPC_UNIT;
    const free = ecosystem.time >= this.heldUntil();   // true means not held by a fight move or a knockdown
    // A fighter turns in place, so this runs even when standing
    if (free && this.heading !== this.targetHeading) {
      this.heading = turnToward(this.heading, this.targetHeading, this.turnRate * NPC_TICK_S);
    }
    if (free) this.facingAngle = this.heading;
    if (this.moving && free) {
      const step = this.stepLength();
      this.headingDir();
      const sx = this._dirSin * step, sz = this._dirCos * step;
      const n = Math.ceil(step / NPC_SUBSTEP);
      if (!this.brain) {
        this.moveDeer(step);
      } else if (n <= 1) {
        // Ecosystem.collide settles walls for a walking step
        this.position.x = ecosystem.fitX(this.position.x + sx);
        this.position.z = ecosystem.fitZ(this.position.z + sz);
      } else {
        // A sprinting step goes in sub-steps, refused or slid at blocked cells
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
    // The ground, floor or water surface plus the dip, floating past the float depth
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
    // People and deer reach mating need by different rules
    const rn = this.reproductionNeed;
    this.reproductionNeed = !this.lookForMate ? 0
      : this.brain ? Math.min(rn + rn, REPRO_NEED_MAX) : rn + this.reproductionIncrement;
    this.health -= (now - this.tob) * this.ageDepl
      + this.waterNeed * 0.0001
      + this.foodNeed * 0.0001;
    this.avoidNeed = 0;
    if (this.health <= Animal.DEATH_HEALTH) { this.alive = false; return; }
    if (now >= this.turnAt) this.turn();
    regenStep(this, this.maxHealth, NPC_NEED_FULL, Animal.DRINK_SHARE_PER_S, NPC_TICK_S);
    if (this.fleeFrom !== null && now >= this.heldUntil()) this.fleeAttacker();

    if (!this.brain) {
      // Decisions are staggered so they do not land on the same tick
      if (--this.actionTimer <= 0 && !this.pouncing(now)) {
        this.thinkDeer(grid);
        this.actionTimer = this.ACTION_HOLD;
      }
      this.steerDeer();
    } else if (--this.actionTimer <= 0) {
      // Credit the held decision before making the next
      this.learnFromLastDecision();
      this.think(grid);
      this.actionTimer = this.ACTION_HOLD;
    }
    this.move();
    if (this.gun !== null) this.shootStep(now);
  }

  // Prey is shot only past huntHungerShare, so a fed shooter stops until hungry again
  shootTarget(now) {
    const fight = this.fightTarget(now);
    if (fight !== null) return fight;
    const hungry = this.foodNeed >= RULE_PEOPLE.huntHungerShare * NPC_NEED_FULL;   // true means hungry enough to hunt
    if (hungry && this.priority === 'food' && this.canShoot(this.prey)) return this.prey;
    return null;
  }
  // The last attacker first, then a looter's player, then kinds it shoots on sight once its kills are looted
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
    // It fires only once facing the target within fireConeRad
    const bearing = Math.atan2(dx, dz), off = bearing - this.facingAngle;
    this.headToward(t.position.x, t.position.z, 1);
    if (t.type === 'human') t.aimedAtBy(this, now);
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > RULE_PEOPLE.fireConeRad) return;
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

  // The mean of health, food and water gained, clipped to [-1, 1]
  learnFromLastDecision() {
    const gained = (this.health - this.prevHealth)
      + (this.prevFoodNeed - this.foodNeed)
      + (this.prevWaterNeed - this.waterNeed);
    const reward = gained / (3 * this.startHealth * 0.05);
    this.brain.adjustWeights(Math.max(-1, Math.min(1, reward)));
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
  }

  // Once per fleeS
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

  // `aimer` is the player or an armed person. The armed shoot back, and the unarmed flee one in their field of view
  aimedAtBy(aimer, now) {
    if (this.brain !== null || this.zombie) return;
    if (this.gun !== null) { this.foe = aimer; this.foeUntil = now + RULE_PEOPLE.foeS; return; }
    const p = aimer.position;
    if (this.inFov(p.x, p.y, p.z)) this.fleeAimer(aimer, now);
  }
  // Aiming again while the threat is pending or running only extends it
  fleeAimer(aimer, now) {
    if (this.brain !== null || this.zombie) return;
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

  // GROWTH_MIN_SCALE at birth to 1 at maturity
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
    // Each factor is taken over its species reference
    this.foodIncrement = this.startHealth * NPC_FOOD_PER_HEALTH_TICK * (this.speed / this.spec.speed) * this.strength *
      this.toughness * (this.massAtHeightKg(this.adultHeightM()) / REF_ADULT_KG[this.type]);
    this.reproductionIncrement = this.foodIncrement * DEER_REPRO_SHARE;
  }
  // A new body starts full
  setToughness(t) {
    this.toughness = t;
    this.maxHealth = this.health = this.startHealth * t;
  }
  // -1 is the kind id for plants or nothing
  setFood(food) {
    this.food = food;
    this.foodId = NPC_KIND_IDS[food] ?? -1;
  }
  // A zombie or an already infected person is left as it is
  infect(now) {
    if (!this.zombie && this.turnAt === Infinity) this.turnAt = now + ZOMBIES.turnS;
  }
  // The rule AI from now on, with no brain or gun
  turn() {
    this.zombie = true;
    this.turnAt = Infinity;
    this.kindId = ZOMBIE_KIND_ID;
    this.kindSpec = ZOMBIES;
    this.brain = null;
    this.ACTION_HOLD = DEER_THINK_TICKS;
    this.actionTimer = 0;   // decide as a zombie next tick
    this.gun = null; this.foe = null; this.foeUntil = 0; this.onSight = null;
    this.setFood(ZOMBIES.food);
    this.prey = null; this.quarry = null; this.priority = null;
  }
  get kind() { return NPC_KINDS[this.kindId]; }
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
  // 0 while held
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
    this.sizeZ = Math.max(-NPC_SIZE_Z_MAX, Math.min(NPC_SIZE_Z_MAX, z));
    const sz = NPC_SIZE[this.type], [mean, std] = sz[this.sex];
    this.heightScale = (mean + std * this.sizeZ) / (sz.rig * NPC_UNIT);
  }

  // Only an adult with a full bar mates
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
    const rand = () => lo + Math.random() * (hi - lo);

    const mother = this.sex === 'female' ? this : partner;
    const child = new Animal(
      [mother.position.x, mother.position.y,
      mother.position.z + this.spec.childDrop * NPC_UNIT],
      this.type
    );
    child.isAdult = false;
    child.birthTick = ecosystem.ticks;
    child.home = mother.home;

    child.speed = ((this.speed + partner.speed) / 2) * rand();   // setBodyRates runs below
    child.strength = ((this.strength + partner.strength) / 2) * rand();   // setBodyRates runs below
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

    // Mid-parent plus noise sized to keep the population's variance at 1
    const midZ = (this.sizeZ + partner.sizeZ) / 2, h = NPC_SIZE_HERITABILITY;
    child.setSizeZ(h * midZ + Math.sqrt(1 - h * h / 2) * tools.gauss());
    if (child.look) inheritHumanLook(child.look, this.look, partner.look);
    child.setBodyRates();   // speed, strength, toughness and look are final from here
    if (this.zombie) child.turn();   // zombies mate only zombies, and their young are born turned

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

  static DRINK_SHARE_PER_S = 1 / NPC_DRINK_SECONDS;   // share of the water bar per second, also the regen rate
  drinkWater() {
    this.waterNeed = Math.max(0, Math.min(this.waterNeed, 100) - 100 * Animal.DRINK_SHARE_PER_S * NPC_TICK_S);
  }
}

export function humanLook(sex) {
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const outfit = Math.floor(Math.random() * HUMAN_OUTFITS), shirt = outfit === 5 ? pick(HUMAN_SUITS) : pick(HUMAN_SHIRTS);
  const look = {
    tone: Math.random(), variant: Math.floor(Math.random() * HUMAN_FACE_VARIANTS), female: sex === 'female',
    bodyType: 0, endo: 0, meso: 0, ecto: 0, bodyFat: 0, bmi: 0, pace: 1, build: 0, shape: newShape(), outfit, shirt,
    pants: outfit === 5 ? shirt : pick(HUMAN_PANTS), skinRGB: 0, code: 0
  };
  drawFounderBody(look);
  setHumanBody(look);
  packHumanLook(look);
  return look;
}

const clampTo = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const PURE_TYPE = { ecto: 'ectomorph', meso: 'mesomorph', endo: 'endomorph' };

export function customizeHumanLook(L, { bodyType, bodyFat, bmi }) {
  L.bodyType = NPC_SOMATOTYPES.findIndex(t => t.name === PURE_TYPE[bodyType]);
  for (const k in BODY_TYPE_NAMES) setBodyTrait(L, k, 0);
  L.bodyFat = clampTo(bodyFat, NPC_BODY_FAT_LIMITS);
  setHumanBody(L);
  L.bmi = bmi;
  setHumanShape(L);
  packHumanLook(L);
}
const bodyPop = (trait, female) => trait === 'bodyFat' ? NPC_BODY_POP.bodyFat[female ? 'female' : 'male'] : NPC_BODY_POP[trait];
const newShape = () => Object.fromEntries([...NPC_TORSO_REGIONS, 'limb'].map(k => [k, 1]));

function pickBodyType() {
  let roll = Math.random() * NPC_SOMATOTYPES.reduce((s, t) => s + t.weight, 0);
  const i = NPC_SOMATOTYPES.findIndex(t => (roll -= t.weight) < 0);
  return i < 0 ? NPC_SOMATOTYPES.length - 1 : i;
}
const typeCurve = (typeIndex, trait, female) => {
  const t = NPC_SOMATOTYPES[typeIndex];
  return trait === 'bodyFat' ? t.bodyFat[female ? 'female' : 'male'] : [t.ratings[trait], NPC_RATING_SPREAD];
};
function setBodyTrait(L, trait, z) {
  const [mean, sd] = typeCurve(L.bodyType, trait, L.female);
  L[trait] = clampTo(mean + sd * z, trait === 'bodyFat' ? NPC_BODY_FAT_LIMITS : NPC_RATING_LIMITS);
}

function drawFounderBody(L) {
  L.bodyType = pickBodyType();
  for (const k of NPC_BODY_TRAITS) setBodyTrait(L, k, tools.gauss());
}

function setHumanBody(L) {
  const sex = L.female ? 'female' : 'male';
  const leanIndex = NPC_LEAN_INDEX_BASE[sex] + NPC_LEAN_PER_MESO * (L.meso - NPC_LEAN_REF_RATING) + NPC_LEAN_PER_ECTO * (L.ecto - NPC_LEAN_REF_RATING);
  L.bmi = leanIndex / (1 - L.bodyFat);                   // lean mass / (1 - fat), per m^2
  // A larger lean share than the reference's moves faster
  L.pace = clampTo(((1 - L.bodyFat) / (1 - NPC_REF_BODY_FAT[sex])) ** NPC_PACE_LEAN_EXP, NPC_PACE_LIMITS);
  setHumanShape(L);
}

function setHumanShape(L) {
  const sex = L.female ? 'female' : 'male', base = NPC_BUILD_BASE[sex], baseMean = NPC_BUILD_BASE_MEAN[sex];
  L.build = clampTo(baseMean + Math.sqrt(L.bmi / NPC_REF_BMI[sex]) - 1, NPC_WIDTH_LIMITS);
  const share = k => base[k] / baseMean;
  const rel = {};
  for (const k in NPC_BODY_SHAPE) {
    rel[k] = 1;
    for (const t in NPC_BODY_SHAPE[k]) {
      const p = bodyPop(t, L.female);
      rel[k] += NPC_BODY_SHAPE[k][t] * (L[t] - p.mean) / p.sd;
    }
  }
  // Dividing by the torso mean moves width between regions without changing the build
  let torsoMean = 0;
  for (const k of NPC_TORSO_REGIONS) torsoMean += share(k) * rel[k] / NPC_TORSO_REGIONS.length;
  for (const k of NPC_TORSO_REGIONS) L.shape[k] = clampTo(L.build * share(k) * rel[k] / torsoMean, NPC_WIDTH_LIMITS);
  L.shape.limb = clampTo(L.build * share('limb') * rel.limb, NPC_WIDTH_LIMITS);
}

// For baking the billboards
export function averageHumanLook(female, outfit, variant) {
  const sex = female ? 'female' : 'male';
  const L = {
    tone: 0, variant, female, endo: NPC_BODY_POP.endo.mean, meso: NPC_BODY_POP.meso.mean, ecto: NPC_BODY_POP.ecto.mean,
    bodyFat: NPC_BODY_POP.bodyFat[sex].mean, bmi: NPC_REF_BMI[sex], build: 0, shape: newShape(), outfit, shirt: 0,
    pants: 0, skinRGB: 0, code: 0
  };
  setHumanShape(L);
  packHumanLook(L);
  return L;
}

// The code is face + outfit * 8 + girth * 64
function packHumanLook(L) {
  const t = L.tone * (HUMAN_SKIN.length - 1), i = Math.min(HUMAN_SKIN.length - 2, Math.floor(t)), f = t - i;
  const mix = sh => Math.round(((HUMAN_SKIN[i] >> sh) & 255) * (1 - f) + ((HUMAN_SKIN[i + 1] >> sh) & 255) * f);
  L.skinRGB = mix(16) * 65536 + mix(8) * 256 + mix(0);
  L.code = (L.female ? HUMAN_FACE_VARIANTS : 0) + L.variant + L.outfit * 8 +
    Math.round((L.shape.limb - NPC_WIDTH_LIMITS[0]) * NPC_GIRTH_STEPS) * 64;
}

function inheritHumanLook(L, a, b) {
  L.tone = Math.max(0, Math.min(1, (a.tone + b.tone) / 2 + (Math.random() - 0.5) * 0.12));
  L.variant = (Math.random() < 0.5 ? a : b).variant;
  L.bodyType = Math.random() < NPC_BODY_TYPE_HERITABILITY ? (Math.random() < 0.5 ? a : b).bodyType : pickBodyType();
  // Mid-parent x heritability plus noise
  const zOf = (P, k) => { const [mean, sd] = typeCurve(P.bodyType, k, P.female); return (P[k] - mean) / sd; };
  for (const k of NPC_BODY_TRAITS) {
    const h = NPC_BODY_HERITABILITY[k], midZ = (zOf(a, k) + zOf(b, k)) / 2;
    setBodyTrait(L, k, h * midZ + Math.sqrt(1 - h * h / 2) * tools.gauss());
  }
  setHumanBody(L);
  packHumanLook(L);
}


// Hooks the plant renderer fills, so the sim needs no renderer
export const plantView = { add: null, remove: null, touch: null, pending: false };

class Plant extends Entity {
  constructor(position) {
    super(position, 'plant');
    this.health = PLANT_MAX_HEALTH;
    this.maxHealth = PLANT_MAX_HEALTH;
    // Sunk 3 Arena units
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

function sphereHit(ax, ay, az, dx, dy, dz, cx, cy, cz, r) {
  const fx = ax - cx, fy = ay - cy, fz = az - cz, c = fx * fx + fy * fy + fz * fz - r * r;
  if (c <= 0) return 0;
  const a2 = dx * dx + dy * dy + dz * dz, b = fx * dx + fy * dy + fz * dz, disc = b * b - a2 * c;
  if (a2 < 1e-12 || b >= 0 || disc < 0) return Infinity;   // no length, heading away or passing wide
  const t = (-b - Math.sqrt(disc)) / a2;
  return t <= 1 ? t : Infinity;
}

// `p` and `q` are [x, y, z] ends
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

// Turns `p` about the x axis through (y0, z0)
function turnAboutX(p, y0, z0, angle) {
  if (angle === 0) return;
  const c = Math.cos(angle), s = Math.sin(angle), y = p[1] - y0, z = p[2] - z0;
  p[1] = y0 + y * c - z * s; p[2] = z0 + y * s + z * c;
}

const _hitPose = { keys: {} }, _hitP = [0, 0, 0], _hitQ = [0, 0, 0];
const _rigHit = { t: Infinity, zone: null };
// The bullet's path is brought into the animal's rig units, then tested on capsules posed as the body is drawn
function animalHit(a, now, ax, ay, az, dx, dy, dz, out = _rigHit) {
  const rig = fallRigs[a.type], pose = boxRigPose(a, now, rig, _hitPose), move = pose.move, k = 1 / a.rigScale();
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

function boxHit(ax, ay, az, dx, dy, dz, b) {
  const rx = ax - b.cx, rz = az - b.cz;
  const slabs = [   // [start, change per t, half size] along the box's front and right axes
    [rx * b.fx + rz * b.fz, dx * b.fx + dz * b.fz, b.halfLen],
    [rx * b.sx + rz * b.sz, dx * b.sx + dz * b.sz, b.halfWid]
  ];
  let t0 = 0, t1 = 1;
  for (const [p, d, h] of slabs) {
    if (d === 0) { if (p < -h || p > h) return Infinity; continue; }
    const u = (-h - p) / d, v = (h - p) / d;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return Infinity;
  }
  return clipSpanY(t0, t1, ay, dy, b.y, b.y + b.top);
}

// Stepped once per sim tick after contacts, and the first thing on a tick's segment stops a bullet
class Projectiles {
  constructor(eco) {
    this.eco = eco;
    this.list = [];   // oldest first
    this._q = [];
    // t is Infinity when clear, and part is -1 when the body was not in a fall
    this._hit = { t: Infinity, body: null, zone: null, part: -1 };
  }

  clear() { this.list.length = 0; }

  // The player harvests instead of being fed by a kill. A bullet never hits its shooter
  fire(shooter, x, y, z, dx, dy, dz, gun, hurts, feeds = false) {
    if (this.list.length >= BULLET_MAX) this.list.shift();
    const v = gun.muzzleMS;
    this.list.push({ x, y, z, vx: dx * v, vy: dy * v, vz: dz * v, gun, drag: bulletDragPerM(gun), shooter, hurts, feeds, firedAt: this.eco.time });
  }

  // The avatar's position is already its body centre
  static centreY(t) {
    if (t === ecosystem.avatar) return t.position.y;
    // An animal's half height is under its belly, so aim at the torso, lower while it lies
    if (t.type !== 'human') return t.originY() - downShare(t, ecosystem.time) * fallRigs[t.type].lieDrop * t.rigScale();
    return t.position.y - t.footLift() * NPC_UNIT + t.bodyHeightM() / 2;
  }

  // -Infinity with no world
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
    const box = eco.fallBox();
    if (box) best = Math.min(best, boxHit(ax, ay, az, dx, dy, dz, box));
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
    // A lying body has no zones and counts as all body
    for (const f of eco.falls) {
      if (f.owner === skip) continue;
      const t = f.body.segmentHit(ax, ay, az, dx, dy, dz);
      if (t < best) { best = t; body = f.owner; zone = 'body'; part = f.body.hitPart; }
    }
    // A PLAYER_RADIUS column about its body centre, zoned by height as a person's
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

  // People only. Null for a miss past the head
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

  // Damage is a share of base health, so toughness's extra max health takes more shots
  strike(b, hit, px, py, pz) {
    const body = hit.body, zone = hit.zone, struckPart = hit.part;   // read before applyHit, as `hit` is shared scratch
    const hadFall = !!body.fall;   // true means the body was already in a fall when struck
    const bodyKg = body.bodyMassKg(), speedMS = Math.hypot(b.vx, b.vy, b.vz);
    const pushScale = body instanceof Animal ? BULLET_PUSH_SCALE : 1;   // 1 for the player, who takes the real momentum
    if (body.alive) {
      const pushN = Ecosystem.impact(b.gun.bulletKg, bodyKg, speedMS).pushN * pushScale;
      this.eco.applyHit(body, b.shooter, b.hurts ? HIT_DAMAGE[zone] * body.startHealth : 0, pushN, b.feeds);
    }
    // The whole body's speed gain per m/s of bullet, capped as a fall's launch is
    const gain = Math.min(pushScale * b.gun.bulletKg / bodyKg, RAGDOLL_MAX_DV / speedMS);
    const f = body.fall;
    if (!f) {
      if (body instanceof Animal && body.alive && !body.isDown(this.eco.time)) this.eco.stagger(body, b.vx * gain, b.vz * gain);
      return;
    }
    // startFall launches a new fall with only what beat the hold, so the rest is added here
    const launchedMS = hadFall ? 0 : Math.min(body.downDV, RAGDOLL_MAX_DV);
    const rest = Math.max(0, gain - launchedMS / speedMS);
    f.push(b.vx * rest, b.vy * rest, b.vz * rest);
    // A new fall has no struck particle yet, so take the nearest
    const part = hadFall ? struckPart : f.body.nearest(px, py, pz);
    f.shot(part, b.gun.bulletKg, b.vx, b.vy, b.vz, bodyKg);
  }
}

export class Ecosystem {
  static CONTACT_DIST_SQ = 200 * NPC_UNIT * NPC_UNIT;
  static CONTACT_DIST = Math.sqrt(200) * NPC_UNIT;
  // Grown by a part in 1e9, so rounding never drops a plant the CONTACT_DIST_SQ test would accept
  static PLANT_REACH_QUERY_R = this.CONTACT_DIST * (1 + 1e-9);
  static BUMP_DIST_SQ = NPC_BUMP_DIST * NPC_BUMP_DIST;   // squared

  constructor() {
    this.animals = [];
    this.corpses = [];   // oldest first
    this.falls = [];     // living and dead
    this.ragdolls = false;      // set from main's applyCollision
    this.fallBox = () => null;  // the car's box this tick, or null, filled by 8j-player-step.js
    this.onCorpse = () => {};   // filled by 8e-survivor.js, where an armed person's gun drops
    this._fallPools = {};       // spare bodies by type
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
    this.aliveById = new Int32Array(NPC_KIND_COUNT);
    this.canHuntById = new Uint8Array(NPC_KIND_COUNT);           // 1 while its prey lives
    this.fastestHunterMSById = new Float64Array(NPC_KIND_COUNT); // m/s
    this.night = false;   // true once the sun is below NIGHT_SUN_ALT_DEG
    this.afterContacts = [];   // fn(dt) after each tick's contacts
    this.avatar = null;        // registered by the game
    this.brainlessOn = false;  // true in Zombies and Apocalypse, where nobody has a brain
    this.armedShare = 0;       // of people, at spawn and birth, and 0 where the mode arms nobody
    this.apocalypse = false;   // true in Apocalypse mode, where armed people loot the people they kill
    this.peopleShotMask = 0;   // the living people's kind bit in Apocalypse, which armed people shoot on sight, else 0
    this.seedingZombies = false; // true only while the world's first people spawn in Zombies mode

    this._qPlant = [];
    this._qWater = [];
    this._qBox = [];
    this._qSeen = [];
    this._qSeenPlants = [];
    this._plantAdds = [];
    this._plantDrops = [];
    this._animalGridDrops = [];    // removed animals still in the grid
    this._dead = [];
    this.plantsDied = false;       // true means removal has work to do
    this.drift2 = 0;
    this.contact = null;
    this._contactR = Ecosystem.CONTACT_DIST;
    this._bumpVel = { x: 0, z: 0 };
    this.projectiles = new Projectiles(this);
    this.staggers = [];            // { body, vx, vz } in m/s, for those shot but still standing
  }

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

  // Marks dirty once per population change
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
    this._animalGridDrops.length = 0;
    const b = provider.bounds;
    this.minX = b.minX; this.maxX = b.maxX;
    this.minZ = b.minZ; this.maxZ = b.maxZ;
    collision.openBounds = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
    this.wraps = provider.wraps;

    const spanX = b.maxX - b.minX + 1, spanZ = b.maxZ - b.minZ + 1;
    this.animalGrid = new SpatialGrid(spanX, spanZ, 160 * NPC_UNIT);
    this.plantGrid = new SpatialGrid(spanX, spanZ, 30 * NPC_UNIT);
    this.contact = new ContactGrid(NPC_CONTACT_CELL);
    this.plantSight = new SpatialGrid(spanX, spanZ, PLANT_SIGHT_CELL);
    this.waterSight = new SpatialGrid(spanX, spanZ, WATER_SIGHT_CELL);
    for (const w of provider.waterSources()) this.waterSight.insert({ position: { x: w[0], y: w[2], z: w[1] } });
    foodBoxes.buildSight(spanX, spanZ);
    this.brainlessOn = provider.opts?.brainless === true;   // read by Animal's constructor, at spawn and birth
    this.apocalypse = provider.opts?.apocalypse === true;
    this.peopleShotMask = this.apocalypse ? 1 << HUMAN_KIND_ID : 0;
    const modeArmedShare = this.apocalypse ? APOCALYPSE.armedShare : RULE_PEOPLE.armedShare;
    this.armedShare = provider.opts?.armed === true ? modeArmedShare : 0;   // read by Animal's constructor, at spawn and birth
    const outbreak = !provider.drive && provider.opts?.zombies === true;   // the intro drives its own walkers, so it has no outbreak

    occ.build();
    const plan = provider.population();
    for (const g of plan) if (g.type === 'plant') for (let i = 0; i < g.count; i++) this.spawnPlant(g.src);
    this.seedingZombies = outbreak;   // the zombie slice is rolled only for these first people, never at birth
    for (const g of plan) if (g.type !== 'plant') this.spawn(g.type, g.count, g.src);
    this.seedingZombies = false;
    if (outbreak) this.startOutbreak();
    this.ready = true;
    this.shownPop = -1;
  }

  startOutbreak() {
    for (const a of this.animals) if (a.seedZombie && !a.zombie) a.turn();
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
      if (other !== a && other.alive && other.kindId === a.kindId &&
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
      const hunts = !down && a.gun === null && this.canHuntById[a.kindId] ? HUNTS_MASK[a.kindId] : 0;
      // Taken on first use, since most animals neither strike nor bump and can skip groundSpeed
      const vel = this._bumpVel;
      let velocityTaken = false;
      const runs = cg.runsFor(px, pz, this._contactR);
      near: for (let q = 0; q < runs; q++) for (let i = cg.runStart[q], iEnd = cg.runEnd[q]; i < iEnd; i++) {
        const other = items[i];
        if (other === a || !other.alive) continue;
        const dx = other.position.x - px, dz = other.position.z - pz, d2 = dx * dx + dz * dz;
        if ((hunts & (1 << other.kindId)) !== 0 && d2 < Ecosystem.CONTACT_DIST_SQ) {
          // Strike only what the pack can take
          if (a.nextAttackAt <= now && a.mayAttack(other)) {
            // Taken before the strike, which turns a and holds it
            if (!velocityTaken) { this.takeBumpVelocity(a, now, vel); velocityTaken = true; }
            // One hit per cooldown, on the first prey in reach
            this.contactHit(a, other);
          }
          if (!a.alive) break near;
        }
        if (other.alive && d2 < Ecosystem.BUMP_DIST_SQ) {
          if (!velocityTaken) { this.takeBumpVelocity(a, now, vel); velocityTaken = true; }
          this.bump(a, other, dx, dz, d2, vel.x, vel.z);
        }
      }
      if (!a.alive) continue;
      if (!down && a.lookForMate) this.tryMate(a, px, pz);

      const canEat = a.noEatUntil <= now;
      // The coarse sight grid holds every plant in the fine grid, and its few cells answer most of these from cache
      const bites = canEat && a.kindSpec.grazes && a.nextBiteAt <= now && this.plantSight.holdsAny(px, pz, Ecosystem.PLANT_REACH_QUERY_R);
      const nPlant = bites ? this.plantGrid.queryInto(this._qPlant, px, pz, Ecosystem.PLANT_REACH_QUERY_R) : 0;
      for (let i = 0; i < nPlant; i++) {
        const plant = this._qPlant[i];
        if (plant.alive &&
          tools.distSq(px, pz, plant.position.x, plant.position.z) < Ecosystem.CONTACT_DIST_SQ) {
          // One bite per cooldown
          a.eatPlant(plant);
          a.nextBiteAt = now + NPC_BITE_COOLDOWN_S;
          break;
        }
      }

      const crate = canEat && a.kindSpec.crates === true ? foodBoxes.touching(this._qBox, px, a.position.y, pz) : null;
      if (crate) { a.eatBox(); foodBoxes.eat(crate); }

      if (surfaceFor(a, px, pz) < 0) {
        a.drinkWater();
      }
    }
  }

  contactHit(a, b) {
    const now = this.time, mutual = (HUNTS_MASK[b.kindId] & (1 << a.kindId)) !== 0;   // true means b fights back in kind
    a.strike(b);
    if (mutual) this.fightHit(a, b);
    else this.applyHit(b, a, b.startHealth * NPC_ATTACK_DAMAGE_PER_S * NPC_ATTACK_COOLDOWN_S * a.strength);
    if (a.zombie && b.alive && Math.random() < ZOMBIES.infectChance) b.infect(now);
    a.nextAttackAt = now + NPC_ATTACK_COOLDOWN_S;
  }

  takeBumpVelocity(a, now, out) {
    const speed = a.groundSpeed(now);
    a.headingDir();
    out.x = a._dirSin * speed; out.z = a._dirCos * speed;
  }

  // Nothing about b changes the damage
  fightHit(a, b) {
    // Health enters as its share of max times the base, so toughness alone adds no damage
    const strength = a.fightMassKg() * Math.max(0, a.health) / a.maxHealth * a.startHealth * a.strength;
    this.applyHit(b, a, NPC_FIGHT_DAMAGE_PER_S * NPC_ATTACK_COOLDOWN_S * strength / NPC_FIGHT_REF_STRENGTH);
  }

  // This is a's side of the pair, so b moves half the overlap
  bump(a, b, dx, dz, d2, vx, vz) {
    const d = Math.sqrt(d2);
    if (d < 1e-6) return;   // same spot, so no direction
    const nx = dx / d, nz = dz / d, half = (NPC_BUMP_DIST - d) / 2;
    const bx = this.fitX(b.position.x + nx * half), bz = this.fitZ(b.position.z + nz * half);
    if (!occ.blockedAt(bx, bz)) this.shove(b, bx, bz);
    const closing = vx * nx + vz * nz;   // m/s a moves toward b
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
  // impulseNs is the same on both bodies by Newton's third law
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

  // Every hit and bump comes here. Damage goes first, then the push against the hold
  applyHit(target, attacker, damage, pushN = Ecosystem.hitForceN(attacker), feeds = true) {
    if (damage > 0) target.takeHit(attacker, damage, feeds);
    // A killed animal has no hold, so it falls from the hit and addCorpse keeps it down
    if (target instanceof Animal && !target.alive) { if (!target.isDown(this.time)) this.startFall(target, attacker, true, pushN, 0); return; }
    if (!target.knockable()) return;   // dead, or the player out of play or sheltered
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
  // Braced it topples away from the attacker, airborne it pitches over toward the attacker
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
    a.downUntil = Infinity;   // never rises
    a.moving = false; a.playing = null;
    a.diedAt = now;
    a.corpseUntil = now + CORPSE_S;
    this.corpses.push(a);
    this.onCorpse(a);
    // The oldest is no longer shown, so expire it now or its fall keeps stepping undrawn
    if (this.corpses.length > CORPSE_MAX) this.corpses.shift().corpseUntil = now;
  }
  // The first hungry, standing animal touching a body eats it whole
  eatCorpses() {
    const c = this.corpses, cg = this.contact, items = cg.items, now = this.time;
    for (let i = c.length - 1; i >= 0; i--) {
      const body = c[i], bit = 1 << body.kindId, px = body.position.x, pz = body.position.z;
      const runs = cg.runsFor(px, pz, this._contactR);
      eat: for (let q = 0; q < runs; q++) for (let k = cg.runStart[q], kEnd = cg.runEnd[q]; k < kEnd; k++) {
        const a = items[k];
        if (!a.alive || (CARRION_MASK[a.kindId] & bit) === 0 || a.foodNeed <= 0 || a.isDown(now) || a.noEatUntil > now) continue;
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
      const s = L[i], b = s.body, speed = Math.hypot(s.vx, s.vz);
      const x = this.fitX(b.position.x + s.vx * NPC_TICK_S), z = this.fitZ(b.position.z + s.vz * NPC_TICK_S);
      const left = speed - STAGGER_STOP_MS2 * NPC_TICK_S;
      if (left <= 0 || !b.alive || b.isDown(now) || occ.blockedAt(x, z)) { L.splice(i, 1); continue; }
      this.shove(b, x, z);
      s.vx *= left / speed; s.vz *= left / speed;
    }
  }

  setRagdolls(on) {
    this.ragdolls = on;
    if (!on) this.dropFalls();
  }

  // With no ragdolls or no fall rig the animal keeps the lying pose
  beginFall(a) {
    if (!this.ragdolls || !(a instanceof Animal) || a.fall) return;
    const human = a.type === 'human';   // true means a HumanFall, false a BoxFall from the type's registered rig
    const rig = human ? null : fallRigs[a.type];
    if (!human && !rig) return;
    const f = (this._fallPools[a.type] ??= []).pop() ?? (human ? new HumanFall() : new BoxFall(rig));
    const kp = a.rigScale();
    const world = this._fallWorld.set(a.position.x, a.originY(), a.position.z);
    const quat = this._fallQuat.setFromAxisAngle(Ecosystem.Y_AXIS, a.facingAngle);
    f.start(a, world, quat, kp, world.y - SPECIES[a.type].lift * kp);
    f.owner = a; f.type = a.type; f.stillS = 0; f.asleep = false;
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
        b.step(box);
        this.keepFallIn(b, fromX, fromZ);
        f.stillS = b.maxStepSq() < stillSq ? f.stillS + NPC_TICK_S : 0;
        f.asleep = f.stillS >= FALL_SETTLE_S;
      }
      this.placeOnFall(a, b);
    }
  }

  // The wrap or clamp moves the body whole, and a blocked axis is undone so it slides along walls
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

  // Its height is the lift over the body's lowest point, which may be the car's roof
  placeOnFall(a, b) {
    b.anchorCentre();
    a.position.x = b.cx; a.position.z = b.cz;
    a.position.y = b.lowestY() + a.footLift() * NPC_UNIT;
    a.freeX = b.cx; a.freeZ = b.cz;
  }

  endFall(i) {
    const f = this.falls[i];
    f.owner.fall = null;
    f.owner = null;
    this._fallPools[f.type].push(f);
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
      const g = this.animalGrid, drops = this._animalGridDrops;
      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        if (d._gk >= 0) { g.remove(d, d._gk); d._gk = -1; }
      }
      drops.length = 0;
      for (const a of this.animals) {
        if (!a.alive) {
          if (a._gk >= 0) { g.remove(a, a._gk); a._gk = -1; }
          continue;
        }
        const k = g._cell(a.position.x, a.position.z);
        if (k !== a._gk) {
          if (a._gk >= 0) g.remove(a, a._gk);
          g.place(a, k);
          a._gk = k;
        }
        a._fx = a.position.x; a._fz = a.position.z;
      }
      this.contact.rebuild(this.animals);
      this.drift2 = 0;
    }

    const alive = this.aliveById, fastest = this.fastestHunterMSById;
    alive.fill(0); fastest.fill(0);
    // The whole per-animal loop, with the bookkeeping beside it
    const tAnimals = perfProbe.t();
    for (let ai = 0; ai < this.animals.length; ai++) {
      const a = this.animals[ai];
      if (a.alive) {
        a.update(now, this.animalGrid);
        if (a.alive) {
          this.collide(a);
          const fx = a.position.x - a._fx, fz = a.position.z - a._fz, f2 = fx * fx + fz * fz;
          if (f2 > this.drift2) this.drift2 = f2;
          alive[a.kindId]++;
          const ms = a.moveSpeed() * NPC_UNIT, prey = HUNTS_LIST[a.kindId];
          for (let k = 0; k < prey.length; k++) if (ms > fastest[prey[k]]) fastest[prey[k]] = ms;
        }
      }
    }
    for (let t = 0; t < NPC_KIND_COUNT; t++) {
      const prey = HUNTS_LIST[t];
      let any = 0;
      for (let k = 0; k < prey.length; k++) if (alive[prey[k]]) { any = 1; break; }
      this.canHuntById[t] = any;
    }
    perfProbe.add('animals', tAnimals);

    // Skip the retry pass when nothing waits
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
      this._animalGridDrops.push(a);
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

// An Observer preset overrides it
export const simSky = {
  running: false,              // true while a world is in play
  DAY_S,                       // real seconds per game day
  SPAN: [60, 180],             // seconds each weather lasts
  STEP_S: 0.25,
  KINDS: ['Clear', 'Cloudy', 'Overcast', 'Fog', 'Rain', 'Snow', 'Storm'],
  hour: 15, day: 0, kind: 'Rain', timer: 0, acc: 0, lastNow: 0, shownMinute: -1,
  // Observer only, and people, animals and plants always go on
  clockPaused: false,     // the hour holds, and so does the sun
  weatherPaused: false,   // no change when the weather's span runs out

  site: null,   // { lat, lon, offset }
  sunAltDeg: 90,   // degrees
  onSkyStep: null, onMinute: null,   // hooks for the sky redraw and More's minute
  get on() { return this.running; },

  start() {
    this.running = true;
    this.hour = GAME_START_HOUR;
    this.day = 0;   // midnights since load
    this.startWeather(GAME_START_SKY);
    this.acc = 0;
    this.lastNow = 0;
    this.shownMinute = -1;
  },
  stop() { this.running = false; },

  startWeather(kind) {
    this.kind = kind;
    this.timer = this.SPAN[0] + Math.random() * (this.SPAN[1] - this.SPAN[0]);
  },
  randomizeWeather() {
    this.startWeather(this.KINDS[Math.floor(Math.random() * this.KINDS.length)]);
  },
  // It keeps running from there unless clockPaused
  setHour(hour) {
    this.hour = hour;
    this.shownMinute = -1;
  },

  conditions() { return SKIES[this.kind]; },

  // Real time, so a slow frame rate cannot stretch the day
  update(now) {
    if (!this.running || document.hidden) { this.lastNow = 0; return; }
    const dt = this.lastNow ? Math.min(Math.max((now - this.lastNow) / 1000, 0), 5) : 0;
    this.lastNow = now;
    if (!this.clockPaused) {
      const hours = this.hour + dt * 24 / this.DAY_S;
      this.day += Math.floor(hours / 24);
      this.hour = hours % 24;
    }
    if (!this.weatherPaused) this.timer -= dt;
    let changed = false;
    if (this.timer <= 0) {
      this.randomizeWeather();
      changed = true;
    }
    this.acc += dt;
    if (changed || this.acc >= this.STEP_S) {
      this.acc = 0;
      this.onSkyStep();
    }
    const minute = Math.floor(this.hour * 60);
    if (changed || minute !== this.shownMinute) { this.shownMinute = minute; this.onMinute(); }
  }
};

export function presetHour(name) { return FALLBACK_HOURS[name]; }