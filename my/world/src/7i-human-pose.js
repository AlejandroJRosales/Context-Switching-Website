// How a person's petting arm and stride are posed, with the same sums the shader uses
import {
  HUMAN_PET, PET_BEND_LEVELS, HUMAN_RIG, HUMAN_CROUCH, HUMAN_CROUCH_DROP, HUMAN_ARM_FLARE,
  HUMAN_STRIDE_BASE, HUMAN_STRIDE_PER_V,
  HUMAN_STRIDE_MAX, HUMAN_CADENCE_MAX, HUMAN_RUN_FROM, HUMAN_SWING_MAX, HUMAN_IDLE_SPEED, HUMAN_GAIT_JUMP
} from './1-config.js';
import {
  clamp01, TWO_PI
} from './2-core.js';

export const petBendAt = level => HUMAN_PET.bend[0] + (HUMAN_PET.bend[1] - HUMAN_PET.bend[0]) * level / (PET_BEND_LEVELS - 1);
const petQuant = (v, lo, hi, steps) => Math.round(clamp01((v - lo) / (hi - lo)) * steps);
export function humanPetPack(share, bendLevel, shoulder, turn) {
  const P = HUMAN_PET;
  return petQuant(share, 0, 1, 63) + 64 * bendLevel + 256 * petQuant(shoulder, P.shoulder[0], P.shoulder[1], 255) +
    65536 * petQuant(turn, -P.turnMax, P.turnMax, 255);
}
const rigTurnYZ = (y, z, cy, a) => { const c = Math.cos(a), s = Math.sin(a), v = y - cy; return [cy + v * c - z * s, v * s + z * c]; };
export function humanPetHand(bend, a1, turn, shoulderW) {
  const R = HUMAN_RIG, P = HUMAN_PET, y0 = R.at(P.handAt), turnYZ = rigTurnYZ;
  let [y, z] = turnYZ(y0, 0, R.elbow, P.elbow);
  [y, z] = turnYZ(y, z, R.shoulder, a1);
  const x0 = P.arm * R.shoulderX * shoulderW, dx = P.arm * (R.shoulderX + (R.shoulder - y0) * HUMAN_ARM_FLARE) * shoulderW - x0;
  const c = Math.cos(turn), s = Math.sin(turn);
  const x = x0 + dx * c - z * s;
  z = dx * s + z * c;
  [y, z] = turnYZ(y, z, R.hip, HUMAN_CROUCH.lean + bend);
  return { x, y: y - HUMAN_CROUCH_DROP, z };
}

// stepS 0 only records the place
export function stepGait(gait, x, z, stepS, legM, ease) {
  const dx = x - gait.x, dz = z - gait.z;
  gait.x = x; gait.z = z;
  if (!stepS) return;
  const moved = Math.sqrt(dx * dx + dz * dz);
  if (!(moved < HUMAN_GAIT_JUMP)) return;   // first sight or a teleport
  if (moved === 0 && gait.speed < 1e-3) { gait.speed = gait.swing = gait.run = 0; return; }
  gait.speed += (moved / stepS - gait.speed) * ease;
  const legsPerS = gait.speed / legM;
  const stride = Math.min(HUMAN_STRIDE_MAX, HUMAN_STRIDE_BASE + HUMAN_STRIDE_PER_V * legsPerS);
  const phase = gait.phase + TWO_PI * Math.min(moved / (stride * legM), HUMAN_CADENCE_MAX * stepS);
  gait.phase = phase >= TWO_PI ? phase - TWO_PI : phase;
  gait.swing = Math.min(HUMAN_SWING_MAX, Math.asin(Math.min(1, stride / 4))) * Math.min(1, gait.speed / HUMAN_IDLE_SPEED);
  gait.run = Math.max(0, Math.min(1, (legsPerS - HUMAN_RUN_FROM) / HUMAN_RUN_FROM));
}
