// How a fighting, walking or fallen body is posed, shared by the hit tests and the drawing
import {
  NPC_ATTACK_COOLDOWN_S, NPC_FIGHT_HOLD_PAD_S, NPC_FIGHT_MOVES, NPC_FALL_S, NPC_GETUP_S, FIGHT_KEY_FIELDS,
  GAIT_GALLOP_SWING
} from './1-config.js';
import {
  FIST_PUNCHES, FIST_LAND_AT
} from './1h-fist-fight.js';
import {
  smooth01, clamp01, hash01
} from './2-core.js';

// A person's punches and the blows they take. Drawing only, but for `bearing`, which a fighter turns to
export const newFist = () => ({
  punch: 0, count: 0,                       // a place in FIST_PUNCHES, and how many thrown
  reachM: 0, heightM: 0, bearing: 0,        // to the person it is thrown at, with reach 0 for nobody
  spaceM: Infinity,                         // to the other person in the fight, whoever threw last
  struckAt: -Infinity, struckBy: 0, struckFrom: 0, struckSide: 1   // when a blow lands, its punch, direction and arm
});
// Never the same punch twice running. Hashed, since a Math.random call here would change what the sim draws next
function nextPunch(f) {
  const S = f.fist, others = FIST_PUNCHES.length - 1;
  S.count++;
  S.reachM = 0; S.spaceM = Infinity;
  S.punch = (S.punch + 1 + Math.floor(hash01(Math.floor(f.position.x * 997) + S.count) * others)) % FIST_PUNCHES.length;
}
export function aimFist(f, target) {
  const dx = target.position.x - f.position.x, dz = target.position.z - f.position.z, S = f.fist;
  S.reachM = S.spaceM = Math.hypot(dx, dz); S.heightM = target.bodyHeightM();
  if (S.reachM > 0) S.bearing = Math.atan2(dx, dz);
}
// The blow shows when the fist arrives, a moment after the sim counts it
export function landFist(f, target, now) {
  const S = target.fist, { moveS } = NPC_FIGHT_MOVES.human;
  if (target.isDown(now)) return;
  S.struckAt = Math.max(now, f.moveAt + FIST_LAND_AT * moveS);
  S.spaceM = f.fist.reachM;
  S.struckBy = f.fist.punch; S.struckFrom = f.fist.bearing; S.struckSide = f.moveSide;
}

// `side` is the fist a person throws, 1 for the left and -1 for the right
export function startFightMove(f, move, now, side = -f.moveSide) {
  if (now - f.moveAt >= (f.playing ?? move).moveS) {
    f.moveAt = now; f.playing = move; f.moveSide = side;
    if (move.fists) nextPunch(f);
  }
  if (now >= f.fightUntil) f.fightFrom = now;
  const holdS = move.flees ? move.moveS : Math.max(move.moveS, NPC_ATTACK_COOLDOWN_S + NPC_FIGHT_HOLD_PAD_S);
  f.fightUntil = Math.max(f.fightUntil, now + holdS);
}

// Called for as long as the hands stay up, with room for the guard to ease out after
export function holdGuard(f, now) {
  const { guardEaseS } = NPC_FIGHT_MOVES.human;
  if (now >= f.fightUntil) f.fightFrom = now;
  f.fightUntil = Math.max(f.fightUntil, now + 1.5 * guardEaseS);
}

// 0 standing to 1 lying
export function downShare(a, now) {
  if (now >= a.downUntil) return 0;
  return smooth01(clamp01((now - a.downAt) / NPC_FALL_S)) * smooth01(clamp01((a.downUntil - now) / NPC_GETUP_S));
}

export function sampleFightKeys(keys, u, out) {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1], f = smooth01(clamp01((u - a.t) / (b.t - a.t)));
  for (const k of FIGHT_KEY_FIELDS) out[k] = a[k] + (b[k] - a[k]) * f;
  return out;
}
export const legSwingOf = (a, rig) => a.runs() ? rig.runSwing ?? GAIT_GALLOP_SWING : rig.walkSwing;   // a run gallops, with a wider swing
// Shared by the drawn rig and the bullet test, so both agree
export function boxRigPose(a, now, rig, out) {
  // With no sim fall, roll it onto the pushed side
  const down = a.fall ? 0 : downShare(a, now), knocked = !!a.fall || down > 0;   // true means lying or ragdoll, so no move or walk
  out.roll = (Math.sin(a.downYaw - a.facingAngle) < 0 ? 1 : -1) * down * Math.PI / 2;
  out.sink = down * rig.lieDrop;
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
