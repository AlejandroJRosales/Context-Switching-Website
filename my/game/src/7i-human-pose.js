// Where a person's hands and joints are, with the same sums the shader uses
import * as THREE from 'three';
import {
  HUMAN_PET, PET_BEND_LEVELS, HUMAN_RIG, HUMAN_CROUCH, HUMAN_CROUCH_DROP, HUMAN_ARM_FLARE, GUN_RELOAD, GUN_DRAW,
  HUMAN_LEG, HUMAN_FIGHT, HUMAN_LEAN, HUMAN_BOB, GUN_POSE, GUN_WAIST, HUMAN_STRIDE_BASE, HUMAN_STRIDE_PER_V,
  HUMAN_STRIDE_MAX, HUMAN_CADENCE_MAX, HUMAN_RUN_FROM, HUMAN_SWING_MAX, HUMAN_IDLE_SPEED, HUMAN_GAIT_JUMP
} from './1-config.js';
import {
  clamp01, smoothstep, smooth01, TWO_PI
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

// Negative so it never reads as a pet, and 24 bits, which a float still holds exactly
export const GUN_PACK = { aim: [1, 31], pitch: [32, 127], move: [4096, 63], hold: [262144, 31], reloading: [8388608, 1] };   // [place, steps]
// Reload and reach share the move field, so pass a reload only with the gun all the way in hand
export function humanGunPack(aim, pitch, reach, hold, reload) {
  const P = GUN_PACK, reloading = reload >= 0;   // true means the move field carries the reload's share, false the reach
  return -(1 + P.aim[0] * petQuant(aim, 0, 1, P.aim[1]) + P.pitch[0] * petQuant(pitch, -Math.PI / 2, Math.PI / 2, P.pitch[1]) +
    P.move[0] * petQuant(reloading ? reload : reach, 0, 1, P.move[1]) + P.hold[0] * petQuant(hold, 0, 1, P.hold[1]) +
    (reloading ? P.reloading[0] : 0));
}
// keyGlsl writes the same sum for the shader, so the drawn arms and the meshes placed here agree
export function keyAt(keys, c, u) {
  let v = keys[0][c];
  for (let i = 0; i + 1 < keys.length; i++) v += (keys[i + 1][c] - keys[i][c]) * smoothstep(keys[i][0], keys[i + 1][0], u);
  return v;
}
export const keyGlsl = (keys, c, u) => '(' + keys.slice(1).reduce((s, k, i) => k[c] === keys[i][c] ? s :
  `${s} + ${(k[c] - keys[i][c]).toFixed(4)} * smoothstep(${keys[i][0].toFixed(4)}, ${k[0].toFixed(4)}, ${u})`, keys[0][c].toFixed(4)) + ')';
// Share 0 means no reload, which is low ready with no support key
function gunReloadPose(u, out) {
  const G = GUN_RELOAD.gun, S = GUN_RELOAD.support;
  out.gun = [keyAt(G, 1, u), keyAt(G, 2, u), keyAt(G, 3, u)];
  out.support = [keyAt(S, 1, u), keyAt(S, 2, u), keyAt(S, 3, u), keyAt(S, 4, u)];
  return out;
}
export const gunMagShown = reload => reload >= GUN_RELOAD.magAt[0] && reload < GUN_RELOAD.magAt[1];
export function gunDrawShares(p, out) {
  const g = GUN_DRAW.grabAt;
  out.hold = smooth01(Math.min(1, p / g));
  out.reach = p < g ? 1 : 1 - smooth01((p - g) / (1 - g));
  out.inHand = p >= g;   // before the grab the gun is still in the waistband
  return out;
}
// Must match the shader's gait terms, in rig units
export function humanGaitTerms(gait, act, out) {
  const crouch = Math.max(-gait[3], 0), run = Math.max(gait[3], 0);
  const sw = gait[2] * (1 - (1 - HUMAN_CROUCH.swingKept) * crouch);
  out.bendLean = HUMAN_CROUCH.lean * crouch;
  out.upperLean = sw * HUMAN_LEAN.swing + run * HUMAN_LEAN.run + out.bendLean + HUMAN_FIGHT.punchLean * act[0];
  out.drop = HUMAN_LEG * (1 - Math.cos(sw * Math.sin(gait[1]))) * HUMAN_BOB + HUMAN_CROUCH_DROP * crouch;
  return out;
}
// Must match the shader's head, in rig units. Moves `position` from its rest place and sets `turn`
// `bones` holds the head bone's rotation then translation from `o`, and is read only in a ragdoll
const _headGait = [0, 0, 0, 0], _headAct = [0], _headTerms = {};
const _tip = new THREE.Quaternion(), _pushed = new THREE.Quaternion(), _boneTurn = new THREE.Quaternion(), _boneAt = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);
export function humanHeadPose(gait, act, down, bones, o, position, turn) {
  const R = HUMAN_RIG, [lying, pushAngle, lift, ragdollRow] = down, upright = 1 - lying;
  _boneAt.copy(position);
  _headGait[1] = gait[1]; _headGait[2] = gait[2] * upright;
  _headGait[3] = gait[3] > 0 ? gait[3] * upright : gait[3];
  _headAct[0] = act[0] * upright;
  const { upperLean, drop } = humanGaitTerms(_headGait, _headAct, _headTerms);
  turn.setFromAxisAngle(_xAxis, upperLean);
  position.y -= R.hip;
  position.applyQuaternion(turn);
  position.y += R.hip - drop;
  if (lying > 0) {
    _pushed.setFromAxisAngle(_yAxis, pushAngle);
    _tip.setFromAxisAngle(_xAxis, lying * Math.PI / 2).premultiply(_pushed).multiply(_pushed.invert());
    position.y -= R.foot;
    position.applyQuaternion(_tip);
    position.y += R.foot + lift;
    turn.premultiply(_tip);
  }
  if (ragdollRow > 0) {
    const rise = lift;   // the ragdoll keeps its rise share where a lying pose keeps its lift
    _boneTurn.fromArray(bones, o);
    _boneAt.applyQuaternion(_boneTurn);
    _boneAt.x += bones[o + 4]; _boneAt.y += bones[o + 5]; _boneAt.z += bones[o + 6];
    position.lerp(_boneAt, 1 - rise);
    turn.slerp(_boneTurn, 1 - rise);
  }
}
const gunAimShoulder = (pitch, lean) => -Math.PI / 2 - pitch - lean;
// Must match the shader's gun block
const gunArm = (aim, pitch, lean, ready) => [ready[0] + (gunAimShoulder(pitch, lean) - ready[0]) * aim, ready[1] * (1 - aim)];
// Must match the shader's gunHandTurn. It fades out where a steep aim leaves too little forward reach
function gunHandTurn(side, aimA1, shoulderW, target) {
  const R = HUMAN_RIG, y0 = R.at(GUN_POSE.gripAt), L = R.shoulder - y0;
  const dx = side * L * HUMAN_ARM_FLARE * shoulderW, dz = -L * Math.sin(aimA1);
  const w = side * (target - R.shoulderX * shoulderW), rho = Math.hypot(dx, dz);
  const valid = Math.min(1, Math.max(0, (rho - Math.abs(w)) / 2));
  return valid * (Math.acos(Math.min(1, Math.max(-1, w / rho))) - Math.atan2(dz, dx));
}
// In the shader's order, elbow, shoulder, raise, turn, then lean and drop
function armPoint(s, y0, inward, a1, a2, abduct, turn, terms, shoulderW, out) {
  const R = HUMAN_RIG;
  let [y, z] = rigTurnYZ(y0, 0, R.elbow, a2);
  [y, z] = rigTurnYZ(y, z, R.shoulder, a1);
  const px = s * R.shoulderX * shoulderW;
  let x0 = s * ((R.shoulderX + (R.shoulder - y0) * HUMAN_ARM_FLARE) * shoulderW - inward) - px;
  const ca = Math.cos(abduct), sa = Math.sin(abduct), v = y - R.shoulder;
  [x0, y] = [x0 * ca - v * sa, R.shoulder + x0 * sa + v * ca];
  const c = Math.cos(turn), sn = Math.sin(turn);
  out.x = px + x0 * c - z * sn; z = x0 * sn + z * c;
  [y, z] = rigTurnYZ(y, z, R.hip, terms.upperLean);
  out.y = y - terms.drop; out.z = z;
  return out;
}
const _reloadPose = {};
// The arm turns in for two hands, and the wrist keeps the barrel along the view
export function humanGunHand(aim, pitch, reach, reload, terms, shoulderW, out) {
  const s = GUN_POSE.arm, D = GUN_DRAW.reach;
  const [k1, k2, inward] = gunReloadPose(Math.max(reload, 0), _reloadPose).gun;   // low ready off a reload
  const [r1, r2] = gunArm(aim, pitch, terms.upperLean, [k1, k2]);
  const a1 = r1 + (D.shoulder - r1) * reach, a2 = r2 + (D.elbow - r2) * reach;
  const aimTurn = aim * gunHandTurn(s, gunAimShoulder(pitch, terms.upperLean), shoulderW, GUN_POSE.twoHand.gun);
  const readyTurn = aimTurn + s * inward * (1 - aim);
  const turn = readyTurn + (s * D.turn - readyTurn) * reach;
  armPoint(s, HUMAN_RIG.at(GUN_POSE.gripAt), GUN_POSE.gripInward, a1, a2, s * D.abduct * reach, turn, terms, shoulderW, out);
  out.angle = a1 + a2 + terms.upperLean;
  return out;
}
export function humanSupportHand(reload, terms, shoulderW, out) {
  const s = -GUN_POSE.arm, [a1, a2, inward] = gunReloadPose(reload, _reloadPose).support;
  return armPoint(s, HUMAN_RIG.at(GUN_POSE.gripAt), 0, a1, a2, 0, s * inward, terms, shoulderW, out);
}
// Width is +z for a right gun hand, as x = y cross z
const _waistTurn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 0, GUN_POSE.arm), new THREE.Vector3(-GUN_POSE.arm, 0, 0), new THREE.Vector3(0, -1, 0)));
const _waistLean = new THREE.Quaternion(), _xAxis = new THREE.Vector3(1, 0, 0);
export function humanGunWaist(terms, waistW, out) {
  const R = HUMAN_RIG, W = GUN_WAIST;
  const [y, z] = rigTurnYZ(R.widthAt.waist + W.up, -W.back * waistW, R.hip, terms.bendLean);
  out.x = GUN_POSE.arm * W.side * waistW; out.y = y - terms.drop; out.z = z;
  (out.q ??= new THREE.Quaternion()).copy(_waistTurn).premultiply(_waistLean.setFromAxisAngle(_xAxis, terms.bendLean));
  return out;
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
