// How a fighting, walking or fallen body is posed, shared by the hit tests and the drawing
import {
  NPC_ATTACK_COOLDOWN_S, NPC_FIGHT_HOLD_PAD_S, NPC_FIGHT_MOVES, NPC_FALL_S, NPC_GETUP_S, FIGHT_KEY_FIELDS,
  GAIT_GALLOP_SWING
} from './1-config.js';
import {
  smooth01, clamp01
} from './2-core.js';

export function startFightMove(f, move, now) {
  if (now - f.moveAt >= (f.playing ?? move).moveS) { f.moveAt = now; f.playing = move; f.moveSide = -f.moveSide; }
  if (now >= f.fightUntil) f.fightFrom = now;
  const holdS = move.flees ? move.moveS : Math.max(move.moveS, NPC_ATTACK_COOLDOWN_S + NPC_FIGHT_HOLD_PAD_S);
  f.fightUntil = Math.max(f.fightUntil, now + holdS);
}

export function humanFightAct(f, now, out, o) {
  const m = NPC_FIGHT_MOVES.human, u = (now - f.moveAt) / m.moveS;
  out[o] = u >= 0 && u < 1 ? (u < m.peak ? smooth01(u / m.peak) : 1 - smooth01((u - m.peak) / (1 - m.peak))) : 0;
  out[o + 1] = f.moveSide;
  out[o + 2] = clamp01((f.fightUntil - now) / m.guardEaseS) * clamp01((now - f.fightFrom) / m.guardEaseS);
  out[o + 3] = 0;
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
