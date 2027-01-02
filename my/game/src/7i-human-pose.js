// Where a person's hands and joints are, with the same sums the shader uses
import * as THREE from 'three';
import {
  HUMAN_PET, PET_BEND_LEVELS, HUMAN_RIG, HUMAN_CROUCH, HUMAN_CROUCH_DROP, HUMAN_ARM_FLARE, GUN_RELOAD, GUN_DRAW,
  HUMAN_LEG, HUMAN_LEAN, HUMAN_BOB, GUN_POSE, GUN_WAIST, HUMAN_STRIDE_BASE, HUMAN_STRIDE_PER_V,
  HUMAN_STRIDE_MAX, HUMAN_CADENCE_MAX, HUMAN_RUN_FROM, HUMAN_SWING_MAX, HUMAN_IDLE_SPEED, HUMAN_GAIT_JUMP,
  NPC_FIGHT_MOVES
} from './1-config.js';
import {
  FIST_STANCE, FIST_BODY, FIST_PUNCHES, FIST_HITS, FIST_REACH, FIST_CLOSED
} from './1h-fist-fight.js';
import {
  clamp01, smoothstep, smooth01, shortestTurn, TWO_PI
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
// Must match the shader's gait terms, in rig units. `fight` and `step` are read only while act[0] says there is one
const NO_FIGHT = [0, 0, 0, 0];
export function humanGaitTerms(gait, act, fight, step, out) {
  const [twist, lean, roll, sink] = act[0] > 0 ? fight : NO_FIGHT;
  const crouch = Math.max(-gait[3], 0), run = Math.max(gait[3], 0);
  const sw = gait[2] * (1 - (1 - HUMAN_CROUCH.swingKept) * crouch);
  out.bendLean = HUMAN_CROUCH.lean * crouch;
  out.upperLean = sw * HUMAN_LEAN.swing + run * HUMAN_LEAN.run + out.bendLean + lean;
  out.drop = HUMAN_LEG * (1 - Math.cos(sw * Math.sin(gait[1]))) * HUMAN_BOB + HUMAN_CROUCH_DROP * crouch;
  const planted = Math.max(0, 1 - sw / FIST_BODY.stillSwing) * (1 - crouch);   // 1 stands in the stance, 0 walks
  out.drop += sink * planted;
  out.shift = (lean * FIST_BODY.shiftPerLean + (act[0] > 0 ? step : 0)) * planted;
  out.roll = roll; out.twist = twist; out.hipTwist = twist * FIST_BODY.hipShare;
  return out;
}
// Everything over the waist moves about the hips, in the shader's order
export function toUpperBody(p, terms) {
  const R = HUMAN_RIG;
  [p.y, p.z] = rigTurnYZ(p.y, p.z, R.hip, terms.upperLean);
  const r = terms.roll, t = terms.twist, v = p.y - R.hip;
  [p.x, p.y] = [p.x * Math.cos(r) - v * Math.sin(r), R.hip + p.x * Math.sin(r) + v * Math.cos(r)];
  [p.x, p.z] = [p.x * Math.cos(t) - p.z * Math.sin(t), p.x * Math.sin(t) + p.z * Math.cos(t)];
  p.y -= terms.drop; p.z += terms.shift;
  return p;
}
export function fromUpperBody(p, terms) {
  const R = HUMAN_RIG, r = -terms.roll, t = -terms.twist;
  p.y += terms.drop; p.z -= terms.shift;
  [p.x, p.z] = [p.x * Math.cos(t) - p.z * Math.sin(t), p.x * Math.sin(t) + p.z * Math.cos(t)];
  const v = p.y - R.hip;
  [p.x, p.y] = [p.x * Math.cos(r) - v * Math.sin(r), R.hip + p.x * Math.sin(r) + v * Math.cos(r)];
  [p.y, p.z] = rigTurnYZ(p.y, p.z, R.hip, -terms.upperLean);
  return p;
}

// Must match the shader's head, in rig units. Moves `position` from its rest place and sets `turn`
// `bones` holds the head bone's rotation then translation from `o`, and is read only in a ragdoll
const _headGait = [0, 0, 0, 0], _headTerms = {}, _partTurn = new THREE.Quaternion();
const _tip = new THREE.Quaternion(), _pushed = new THREE.Quaternion(), _boneTurn = new THREE.Quaternion(), _boneAt = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0), _zAxis = new THREE.Vector3(0, 0, 1);
export function humanHeadPose(gait, act, fight, step, down, bones, o, position, turn) {
  const R = HUMAN_RIG, [lying, pushAngle, lift, ragdollRow] = down, upright = 1 - lying;
  _boneAt.copy(position);
  _headGait[1] = gait[1]; _headGait[2] = gait[2] * upright;
  _headGait[3] = gait[3] > 0 ? gait[3] * upright : gait[3];
  const terms = humanGaitTerms(_headGait, act, fight, step, _headTerms), nod = act[0] > 0 ? act[2] : 0, look = act[0] > 0 ? act[1] : 0;
  // A turn about y is the other way round from the shader's xz turn
  turn.setFromAxisAngle(_xAxis, nod).premultiply(_partTurn.setFromAxisAngle(_yAxis, -look));
  position.y -= R.at(R.neck.pivot); position.z -= R.neck.z;
  position.applyQuaternion(turn);
  position.y += R.at(R.neck.pivot); position.z += R.neck.z;
  toUpperBody(position, terms);
  turn.premultiply(_partTurn.setFromAxisAngle(_xAxis, terms.upperLean)).premultiply(_partTurn.setFromAxisAngle(_zAxis, terms.roll))
    .premultiply(_partTurn.setFromAxisAngle(_yAxis, -terms.twist));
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
  out.x = px + x0 * c - z * sn; out.y = y; out.z = x0 * sn + z * c;
  return toUpperBody(out, terms);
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
  const x = GUN_POSE.arm * W.side * waistW, c = Math.cos(terms.hipTwist), s = Math.sin(terms.hipTwist);
  out.x = x * c - z * s; out.y = y - terms.drop; out.z = x * s + z * c + terms.shift;
  (out.q ??= new THREE.Quaternion()).copy(_waistTurn).premultiply(_waistLean.setFromAxisAngle(_xAxis, terms.bendLean))
    .premultiply(_waistLean.setFromAxisAngle(_yAxis, -terms.hipTwist));
  return out;
}

// A fist fight, from the fight state in 7c into the body and arm angles the shader draws
const UPPER_ARM = HUMAN_RIG.shoulder - HUMAN_RIG.elbow, FOREARM = HUMAN_RIG.elbow - HUMAN_RIG.at(FIST_CLOSED.centre);
const BODY_FIELDS = ['twist', 'lean', 'roll', 'sink'];
const SIDES = [1, -1];   // left then right, as rig.z has them
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, k) => a + (b - a) * k;
const guardOf = side => side > 0 ? FIST_STANCE.lead : FIST_STANCE.rear;

// Where a punch is at share u of its move, starting and ending in the guard
const _key = { twist: 0, lean: 0, roll: 0, sink: 0, elbow: 0, aim: 0, hand: [0, 0, 0], past: [0, 0, 0] };
function samplePunch(keys, guard, u, out) {
  const rest = { t: u < keys[0].t ? 0 : 1, twist: 0, lean: 0, roll: 0, sink: 0, aim: 0, hand: guard.hand, elbow: guard.elbow };
  let i = 0;
  while (i < keys.length && u >= keys[i].t) i++;
  const from = keys[i - 1] ?? rest, to = keys[i] ?? rest, share = clamp01((u - from.t) / (to.t - from.t));
  const k = to.snap ? share * share : smooth01(share);
  for (const f of BODY_FIELDS) out[f] = lerp(from[f], to[f], k);
  out.elbow = lerp(from.elbow, to.elbow, k);
  out.aim = lerp(from.aim, to.aim, k);
  for (let c = 0; c < 3; c++) {
    out.hand[c] = lerp(from.hand[c], to.hand[c], k);
    out.past[c] = lerp((from.past ?? to.past)[c], (to.past ?? from.past)[c], k);
  }
  return out;
}

// 0 before a blow lands, 1 just after, then back to 0
function hitShare(f, now) {
  const s = now - f.fist.struckAt, H = FIST_HITS;
  if (!(s > 0 && s < H.inS + H.outS)) return 0;
  return s < H.inS ? s / H.inS : 1 - smooth01((s - H.inS) / H.outS);
}

const _body = { twist: 0, lean: 0, roll: 0, sink: 0, headYaw: 0, headPitch: 0 };
function addHit(f, share, body) {
  const { struckFrom, struckSide, struckBy } = f.fist, H = FIST_HITS.byPunch[struckBy], off = struckFrom - f.facingAngle;
  const ahead = Math.cos(off), aside = Math.sin(off);      // the blow's direction as the person hit sees it
  const swing = -struckSide * ahead;                       // which way its swing carries them, + to their left
  body.lean += share * (H.back * ahead + H.fold);
  body.roll -= share * (H.back * aside + H.across * swing);
  body.twist -= share * H.spin * swing;
  body.sink += share * H.sink;
  body.headYaw -= share * H.headAcross * swing;
  body.headPitch += share * (H.headBack * ahead + H.headDown);
}

// Backward when crowded, and forward with the blow when the other person is far off. `lunge` is 1 as it lands
function drawnStep(f, kp, lunge) {
  const R = FIST_REACH, over = f.fist.spaceM / kp - R.apart;
  if (!Number.isFinite(over)) return 0;
  return over < 0 ? over / 2 : Math.min(over, R.stepIn) * lunge;
}

const _target = new THREE.Vector3();
// The middle of the closed hand as the blow lands, in rig space
function punchTarget(f, kp, side, { height, out, short }, past) {
  const R = FIST_REACH, { reachM, heightM, bearing } = f.fist, aimed = reachM > 0;   // true means someone is there
  const gap = aimed ? Math.max(R.apart, reachM / kp - R.stepIn) + drawnStep(f, kp, 1) : R.emptyAir;   // from where the sim has them
  const aside = aimed ? clamp(shortestTurn(bearing - f.facingAngle), -R.aside, R.aside) : 0;
  const c = Math.cos(aside), s = Math.sin(aside), ahead = gap - short + past[2], across = side * (out + past[0]);
  const tall = aimed ? heightM / kp : HUMAN_RIG.crown - HUMAN_RIG.foot;
  return _target.set(s * ahead + c * across, HUMAN_RIG.foot + height * tall + past[1], c * ahead - s * across);
}

// Two bones to a point. `pole` is the way the elbow goes, and the angles are the shader's, in its order
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _upper = new THREE.Vector3(), _fore = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
export function solveArm(hand, pole, out, o) {
  const reach = clamp(hand.length(), Math.abs(UPPER_ARM - FOREARM) + 0.5, UPPER_ARM + FOREARM - 0.05);
  _n.copy(hand).normalize();
  _v.copy(pole).addScaledVector(_n, -pole.dot(_n)).normalize();
  const cos = clamp((UPPER_ARM * UPPER_ARM + reach * reach - FOREARM * FOREARM) / (2 * UPPER_ARM * reach), -1, 1);
  _upper.copy(_n).multiplyScalar(cos).addScaledVector(_v, Math.sqrt(1 - cos * cos));
  _fore.copy(_n).multiplyScalar(reach).addScaledVector(_upper, -UPPER_ARM).normalize();
  // At rest the arm hangs down -y and the forearm folds toward +z
  _y.copy(_upper).negate();
  _z.copy(_fore).addScaledVector(_upper, -_fore.dot(_upper)).normalize();
  _x.crossVectors(_y, _z);
  out[o] = Math.atan2(-_z.y, _y.y);                            // shoulder
  out[o + 1] = -Math.acos(clamp(_upper.dot(_fore), -1, 1));    // elbow
  out[o + 2] = Math.atan2(_x.z, _x.x);                         // turn
  out[o + 3] = Math.asin(clamp(_x.y, -1, 1));                  // raise
}

// The walk's own hand, so the guard comes up from wherever the arm was. Must match the shader's walk arms
function walkHand(gait, side, out) {
  const run = Math.max(gait[3], 0), crouch = Math.max(-gait[3], 0), s = Math.sin(gait[1]) * side;
  const sw = gait[2] * (1 - (1 - HUMAN_CROUCH.swingKept) * crouch);
  const a1 = sw * (0.85 + 0.5 * run) * s + HUMAN_CROUCH.arm * crouch;
  const a2 = a1 - (0.14 + sw * (0.3 + 0.35 * Math.max(-s, 0)) + 1.15 * run) + HUMAN_CROUCH.elbow * crouch;
  return out.set(0, -UPPER_ARM * Math.cos(a1) - FOREARM * Math.cos(a2), -UPPER_ARM * Math.sin(a1) - FOREARM * Math.sin(a2));
}

const _gait = new Float32Array(4), _act = [0, 0, 0], _fight = [0, 0, 0, 0], _terms = {};
const _hand = new THREE.Vector3(), _walk = new THREE.Vector3(), _pole = new THREE.Vector3();
// `to` holds the person's pose arrays with gait and down already written. Returns whether there is a fight to draw
// Someone holding a gun only reacts to blows, and without twisting, so the gun stays in their hand
export function writeFistFight(f, now, holdsGun, to, o) {
  const M = NPC_FIGHT_MOVES.human, S = FIST_STANCE, upright = 1 - to.down[o];
  to.act[o] = to.act[o + 1] = to.act[o + 2] = 0;
  const guard = smooth01(clamp01((f.fightUntil - now) / M.guardEaseS) * clamp01((now - f.fightFrom) / M.guardEaseS));
  const struck = hitShare(f, now), up = Math.max(holdsGun ? 0 : guard, struck * FIST_HITS.guard) * upright;
  if (!(up > 0.001)) return false;
  for (let c = 0; c < 4; c++) _gait[c] = to.gait[o + c];
  const kp = _gait[0], u = (now - f.moveAt) / M.moveS, side = f.moveSide;
  const punching = !holdsGun && guard > 0 && u >= 0 && u < 1;
  const punch = FIST_PUNCHES[f.fist.punch], key = punching ? samplePunch(punch.keys, guardOf(side), u, _key) : null;

  const B = _body, beat = now * S.sway.perS + f.fist.count, sway = Math.sin(beat);
  B.twist = S.twist * up; B.lean = S.lean * up; B.headYaw = B.headPitch = 0;
  B.roll = S.sway.roll * Math.sin(beat / 2) * up;
  B.sink = (S.sink + S.sway.sink * sway) * up;
  if (key) {
    B.twist += side * key.twist * up; B.roll += side * key.roll * up;
    B.lean += key.lean * up; B.sink += key.sink * up;
  }
  if (struck > 0) addHit(f, struck * upright, B);
  if (holdsGun) B.twist = B.roll = 0;
  B.headYaw -= B.twist * FIST_BODY.headKeeps;
  B.headPitch += S.chinDown * up - B.lean * FIST_BODY.headKeeps * (1 - struck);
  _act[0] = to.act[o] = up; to.act[o + 1] = B.headYaw; to.act[o + 2] = B.headPitch;
  const step = to.headStep[o + 1] = drawnStep(f, kp, key ? key.aim : 0) * up;
  BODY_FIELDS.forEach((name, i) => { _fight[i] = to.fight[o + i] = B[name]; });
  if (holdsGun) return true;

  const terms = humanGaitTerms(_gait, _act, _fight, step, _terms), shoulderX = HUMAN_RIG.shoulderX * f.look.shape.shoulder;
  for (const s of SIDES) {
    const own = key && s === side ? key : null, rest = guardOf(s), [inward, rise, ahead] = own ? own.hand : rest.hand;
    _hand.set(-s * inward, rise, ahead);
    if (own && own.aim > 0) {
      const at = fromUpperBody(punchTarget(f, kp, s, punch.target, own.past), terms);
      at.x -= s * shoulderX; at.y -= HUMAN_RIG.shoulder;
      _hand.lerp(at, own.aim);
    }
    const drop = FIST_HITS.handsDrop;
    _hand.x += drop[0] * struck; _hand.y += drop[1] * struck; _hand.z += drop[2] * struck;
    _hand.lerpVectors(walkHand(_gait, s, _walk), _hand, up);
    const raise = (own ? own.elbow : rest.elbow) * Math.PI / 2 * up;
    _pole.set(s * Math.sin(raise), -Math.cos(raise) * up, -1 + 0.7 * up);
    solveArm(_hand, _pole, s > 0 ? to.armL : to.armR, o);
  }
  return true;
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
