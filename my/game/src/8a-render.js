// 8a-render.js: RENDER, what draws the world. Reads the player and game only through renderInputs, so it never imports
// 8b to 8o. May import 1-config.js to 7b-sim.js and three.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  EYE_HEIGHT, GRID_CELL, LOW_PIXEL_RATIO, CAMERA_NEAR, GLOBAL_VIEW, BAR_TEXT_WIDTHS_MAX, FOG_EDGE, GRAPHICS_LEVELS, SHADOW_BY_LEVEL, VIEW_BY_LEVEL,
  LOW_NPC_LOD_DIST, LOW_FAR_STAT_DIST, GRAPHICS_KEY, HEMI_NIGHT, FACADE_LIGHTS_DEG, MOON_MAX, SHADOW_AHEAD, MOON_BLEND_DEG,
  NPC_TICK_S, GAIT_MAX_HZ, GAIT_GALLOP_SWING, GAIT_CADENCE_SCALE, NPC_FIGHT_MOVES,
  NPC_RIG_TOP, NPC_UNIT, PLAYER_HS, NPC_TYPES, NPC_TYPE_IDS, NPC_TYPE_COUNT, HUMAN_TYPE_ID,
  HIGH_NPC_LOD_DIST, HIGH_FAR_STAT_DIST, NPC_BODY_R, NPC_STATS_R, NPC_STATS_UP, HUMAN_ATLAS, HUMAN_FACE_TILE,
  HUMAN_BODY_TILE, HUMAN_FACE_VARIANTS, HUMAN_OUTFITS, HUMAN_OUTFIT_TILES, HUMAN_STRIDE_BASE, HUMAN_STRIDE_PER_V,
  HUMAN_STRIDE_MAX, HUMAN_CADENCE_MAX, HUMAN_RUN_FROM, HUMAN_SWING_MAX, HUMAN_IDLE_SPEED, HUMAN_GAIT_EASE, HUMAN_GAIT_JUMP, HUMAN_RIG,
  HUMAN_LEG, HUMAN_JOINT_BLEND, HUMAN_CROUCH, HUMAN_FIGHT, HUMAN_CROUCH_DROP, HUMAN_ARM_FLARE, HUMAN_PET, PET_BEND_LEVELS, HUMAN_HAIR,
  NPC_BUILD_BASE_MEAN, NPC_WIDTH_LIMITS, NPC_GIRTH_STEPS, NPC_TORSO_REGIONS,
  BB_CELL, BB_DIRS, BB_BAKED_DIRS, BB_PHASES, BB_POSES, BB_BLOCK, BB_FRAME, BB_FACE_VARIANT, BB_HUMAN_SWING,
  BB_STAND_SWING, BB_PHASE_K, BB_MIP_BIAS, PLANT_GRID, PLANT_LOOK, FOOD_BOX_SIZE, SHADOW_FOLLOW_STEP,
  SUN_DIST, SHADOWS_ENABLED, BLOB_DIST, BLOB_MAX, BLOB_OPACITY, BLOB_FULL_SUN,
  BLOB_LIFT, BLOB_SPREAD, DETAIL, BAR_STEPS, BAR_RELEASE_TICKS, ARROW_STEPS, BAR_W_M, BAR_ABOVE, BAR_COLORS, BAR_ICONS,
  EMOJI_FONT, FAR_STAT_MAX, FAR_PANEL_SCALE, FAR_PAGE_PX, FAR_CELL_GUTTER, FAR_REDRAW_MAX, BAR_CANVAS_W, BAR_CANVAS_H, BAR_ROW_H, BAR_TEXT_FONT, BAR_ROW_GAP, BAR_SPRITE_CANVAS_H,
  BAR_PX, BAR_H_M, LOBE_RADIUS, LOBE_COLS, BRAIN_SCALE, BRAIN_HALF_H, BRAIN_ABOVE, VITALS_MODES, VITALS_CYCLES, BRAIN_TILT, BRAIN_DIM,
  BRAIN_IN_GROUPS, BRAIN_GROUP_COLS, SKIES, SKY, SKY_DIST, SKY_FAR_FRACTION, SKY_BODY_DEG, SKY_TEX, SKY_FADE_S,
  RAIN_SPAN, RAIN_HEIGHT, RAIN_FPS_IDLE, RAIN_FADE_S, RAIN_TIME_WRAP, ROOF_MAP_N, ROOF_MAP_SIZE, ROOF_MAP_SNAP,
  RAIN_BY_CODE, SPECIES, NPC_FALL_S, NPC_GETUP_S, HUMAN_RAG_DRAWN, PLAYER_RAGDOLL_ANCHOR_PER_S, HUMAN_RAG_ROWS,
  BULLET_MAX, TRACER_M, TRACER_COLOR, HUMAN_LEAN, HUMAN_BOB, GUN_POSE, GUN_WAIST, GUN_MODEL, GUN_DRAW, GUN_RELOAD, GUN_MAG,
  RULE_PEOPLE, ZOMBIES
} from './1-config.js';
import {
  fmt, cellKey, TWO_PI, fightClamp01, fightEase, invalidate, solarVector, moonVector, sound, footfallBetween
} from './2-core.js';
import {
  renderer, scene, camera, viewPos, viewQuat, hemi, sun, MOON_FALLBACK, moon, msaa, perf, radialAlphaCanvas,
  detailOn, lightUnits, sunShade, savedGraphics, hazeOff, snapToTexels
} from './3-gfx-io.js';
import {
  providers
} from './4-provider.js';
import {
  pointInShell, collision
} from './5-collision.js';
import {
  foodBoxes
} from './5b-food-boxes.js';
import {
  facadeLit, foodBoxMesh, streets, shelters, groundBake
} from './6-worlds.js';
import {
  humanFightAct, sampleFightKeys, personInfoKey, personInfoFields, personBodyFields, averageHumanLook, plantView, ecosystem,
  simSky, downShare, HumanFall, fallRigs
} from './7b-sim.js';


// RENDER INPUTS: what this file reads from the player and game; 8j-player-step.js fills it at load, the defaults cover before then.
export const renderInputs = {
  player: null,              // the player: pos and yaw place the shadow box and rain
  casters: () => [],         // non-animal meshes whose moves redraw shadows
  survivor: () => false,     // Survivor: the sky ignores Observer presets
  pointerTaken: id => false, // the touch stick or look owns this pointer
  locked: () => false,       // pointer locked
  globalView: () => false    // the View chip is on Global (graphics.applyView)
};

// VIEW CULL: off-screen bodies, stats and brains are skipped.
const npcFrustum = new THREE.Frustum();
const _npcVP = new THREE.Matrix4();
const _npcSphere = new THREE.Sphere();

function updateNpcFrustum() {
  camera.updateMatrixWorld();
  if (renderer.xr.isPresenting) return;
  _npcVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  npcFrustum.setFromProjectionMatrix(_npcVP);
}

export function npcOnScreen(x, y, z, r) {
  if (renderer.xr.isPresenting) return true;
  _npcSphere.center.set(x, y, z);
  _npcSphere.radius = r;
  return npcFrustum.intersectsSphere(_npcSphere);
}

// INSTANCED RENDERER

const geometryViews = new WeakMap();
function geometryView(geo, slot) {
  let views = geometryViews.get(geo);
  if (!views) geometryViews.set(geo, views = []);
  if (views[slot]) return views[slot];
  const g = new THREE.BufferGeometry();
  g.setIndex(geo.index);
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  for (const gr of geo.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.setDrawRange(geo.drawRange.start, geo.drawRange.count);
  return views[slot] = g;
}
export const petBendAt = level => HUMAN_PET.bend[0] + (HUMAN_PET.bend[1] - HUMAN_PET.bend[0]) * level / (PET_BEND_LEVELS - 1);
const petQuant = (v, lo, hi, steps) => Math.round(fightClamp01((v - lo) / (hi - lo)) * steps);
export function humanPetPack(share, bendLevel, shoulder, turn) {
  const P = HUMAN_PET;
  return petQuant(share, 0, 1, 63) + 64 * bendLevel + 256 * petQuant(shoulder, P.shoulder[0], P.shoulder[1], 255) +
    65536 * petQuant(turn, -P.turnMax, P.turnMax, 255);
}
// The shader's humanTurn on (y, z) about (cy, 0).
const rigTurnYZ = (y, z, cy, a) => { const c = Math.cos(a), s = Math.sin(a), v = y - cy; return [cy + v * c - z * s, v * s + z * c]; };
// The petting hand's point in rig space at full crouch and reach.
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

// GUN POSE in iAct.w, negative so it never reads as a pet: aim share (5 bits), view pitch (7 bits), a move share (6
// bits: the draw's reach, or the reload's share while `reloading` is set), hold share (5 bits) and reloading (1 bit),
// 24 bits in all; the largest value, 2^24, is still exact in a float.
export const GUN_PACK = { aim: [1, 31], pitch: [32, 127], move: [4096, 63], hold: [262144, 31], reloading: [8388608, 1] };   // [place, steps]
// `reload`: the reload's share, or -1 with none drawn; the caller (gunView.step) passes one only with the gun all the
// way in hand (reach 0), since the two share the move field.
export function humanGunPack(aim, pitch, reach, hold, reload) {
  const P = GUN_PACK, reloading = reload >= 0;   // true: the move field carries the reload's share, false: the reach
  return -(1 + P.aim[0] * petQuant(aim, 0, 1, P.aim[1]) + P.pitch[0] * petQuant(pitch, -Math.PI / 2, Math.PI / 2, P.pitch[1]) +
    P.move[0] * petQuant(reloading ? reload : reach, 0, 1, P.move[1]) + P.hold[0] * petQuant(hold, 0, 1, P.hold[1]) +
    (reloading ? P.reloading[0] : 0));
}
// KEYED POSES (GUN_RELOAD): column c of `keys` at share u, eased between keys as GLSL's smoothstep. keyGlsl writes the
// same sum for the shader, so the drawn arms and the meshes placed here agree.
const smoothShare = (a, b, u) => { const x = Math.min(1, Math.max(0, (u - a) / (b - a))); return x * x * (3 - 2 * x); };
export function keyAt(keys, c, u) {
  let v = keys[0][c];
  for (let i = 0; i + 1 < keys.length; i++) v += (keys[i + 1][c] - keys[i][c]) * smoothShare(keys[i][0], keys[i + 1][0], u);
  return v;
}
const keyGlsl = (keys, c, u) => '(' + keys.slice(1).reduce((s, k, i) => k[c] === keys[i][c] ? s :
  `${s} + ${(k[c] - keys[i][c]).toFixed(4)} * smoothstep(${keys[i][0].toFixed(4)}, ${k[0].toFixed(4)}, ${u})`, keys[0][c].toFixed(4)) + ')';
// The reload's arms at share u (0 off a reload: low ready, no support key): gun [shoulder, elbow, inward], support
// [shoulder, elbow, inward, weight].
function gunReloadPose(u, out) {
  const G = GUN_RELOAD.gun, S = GUN_RELOAD.support;
  out.gun = [keyAt(G, 1, u), keyAt(G, 2, u), keyAt(G, 3, u)];
  out.support = [keyAt(S, 1, u), keyAt(S, 2, u), keyAt(S, 3, u), keyAt(S, 4, u)];
  return out;
}
// The fresh magazine shows in the support hand (GUN_RELOAD.magAt).
export const gunMagShown = reload => reload >= GUN_RELOAD.magAt[0] && reload < GUN_RELOAD.magAt[1];
// The draw at progress p (0 tucked, 1 in hand at low ready): hold, the gun arm's share of its gun pose (rising to the
// reach), and reach, its share of the reach behind the back (falling from the grab to low ready); smoothed.
export function gunDrawShares(p, out) {
  const g = GUN_DRAW.grabAt, ease = x => x * x * (3 - 2 * x);
  out.hold = ease(Math.min(1, p / g));
  out.reach = p < g ? 1 : 1 - ease((p - g) / (1 - g));
  out.inHand = p >= g;   // the gun is in the hand past the grab, in the waistband before it
  return out;
}
// The shader's gait terms for a standing body (upright 1) from its iGait and iAct values: swing, run and crouch shares,
// the pelvis's lean (bendLean, no pet), the upper body's lean and the drop below the rest pose, rig units.
export function humanGaitTerms(gait, act, out) {
  const crouch = Math.max(-gait[3], 0), run = Math.max(gait[3], 0);
  const sw = gait[2] * (1 - (1 - HUMAN_CROUCH.swingKept) * crouch);
  out.bendLean = HUMAN_CROUCH.lean * crouch;
  out.upperLean = sw * HUMAN_LEAN.swing + run * HUMAN_LEAN.run + out.bendLean + HUMAN_FIGHT.punchLean * act[0];
  out.drop = HUMAN_LEG * (1 - Math.cos(sw * Math.sin(gait[1]))) * HUMAN_BOB + HUMAN_CROUCH_DROP * crouch;
  return out;
}
// The arms' shoulder angle at full aim: straight along the view pitch, less the upper body's lean.
const gunAimShoulder = (pitch, lean) => -Math.PI / 2 - pitch - lean;
// The gun arm's shoulder and elbow angles (as the shader's gun block) at aim share `aim`, view pitch and upper lean,
// from its unaimed pose `ready` ([shoulder, elbow]: low ready, or the reload's key).
const gunArm = (aim, pitch, lean, ready) => [ready[0] + (gunAimShoulder(pitch, lean) - ready[0]) * aim, ready[1] * (1 - aim)];
// TWO HANDS (as the shader's gunHandTurn): the turn about the shoulder's vertical that brings a straight arm at aimA1
// (side +1 left, -1 right) to put its grip-height axis `target` rig units from the centre line on its own side. Faded out
// where the arm's forward reach is too short to get there (aimed near straight up or down).
function gunHandTurn(side, aimA1, shoulderW, target) {
  const R = HUMAN_RIG, y0 = R.at(GUN_POSE.gripAt), L = R.shoulder - y0;
  const dx = side * L * HUMAN_ARM_FLARE * shoulderW, dz = -L * Math.sin(aimA1);   // grip axis from the shoulder pivot
  const w = side * (target - R.shoulderX * shoulderW), rho = Math.hypot(dx, dz);
  const valid = Math.min(1, Math.max(0, (rho - Math.abs(w)) / 2));
  return valid * (Math.acos(Math.min(1, Math.max(-1, w / rho))) - Math.atan2(dz, dx));
}
// A point on the arm of side s (+1 left, -1 right) in rig space: rest height y0 on its axis, `inward` rig units toward
// the centre line, posed as the shader poses an arm (humanPose): elbow a2, shoulder a1, raised out `abduct` on (x, y)
// about the shoulder, turned `turn` on (x, z) about its vertical, then the upper body's lean and drop (humanGaitTerms).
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
// The gun hand's grip in rig space and its barrel angle in the body's (y, z) (0 down, -pi/2 straight ahead), from
// humanGaitTerms, with the arm fully in its gun pose (hold 1). Aiming, the arm turns in for two hands and the wrist keeps
// the barrel along the view; `reach` pulls it toward the reach behind the back; `reload` (its share, or -1) takes the
// reload's key for low ready (as the shader's gun block).
export function humanGunHand(aim, pitch, reach, reload, terms, shoulderW, out) {
  const s = GUN_POSE.arm, D = GUN_DRAW.reach;
  const [k1, k2, inward] = gunReloadPose(Math.max(reload, 0), _reloadPose).gun;   // low ready off a reload (its keys' ends)
  const [r1, r2] = gunArm(aim, pitch, terms.upperLean, [k1, k2]);
  const a1 = r1 + (D.shoulder - r1) * reach, a2 = r2 + (D.elbow - r2) * reach;
  const aimTurn = aim * gunHandTurn(s, gunAimShoulder(pitch, terms.upperLean), shoulderW, GUN_POSE.twoHand.gun);
  const readyTurn = aimTurn + s * inward * (1 - aim);
  const turn = readyTurn + (s * D.turn - readyTurn) * reach;
  armPoint(s, HUMAN_RIG.at(GUN_POSE.gripAt), GUN_POSE.gripInward, a1, a2, s * D.abduct * reach, turn, terms, shoulderW, out);
  out.angle = a1 + a2 + terms.upperLean;
  return out;
}
// The support hand in rig space at reload share `reload` with its key in full (the fresh magazine's base; the arm is
// all key while gunMagShown).
export function humanSupportHand(reload, terms, shoulderW, out) {
  const s = -GUN_POSE.arm, [a1, a2, inward] = gunReloadPose(reload, _reloadPose).support;
  return armPoint(s, HUMAN_RIG.at(GUN_POSE.gripAt), 0, a1, a2, 0, s * inward, terms, shoulderW, out);
}
// The tucked gun's grip in rig space at the small of the back and its turn (out.q): flat to the back, barrel down, grip
// to the gun-hand side, tilting with the pelvis's lean.
// the model's axes in rig space: width (+z for a right gun hand, as x = y cross z), slide toward the off hand, barrel down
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
// A Glock from GUN_MODEL's boxes, one mesh, origin at the grip's centre, barrel along +z.
export function buildGunMesh() {
  const parts = GUN_MODEL.parts.map(([w, h, d, x, y, z, rake]) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateX(rake);
    g.translate(x, y, z);
    return g;
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: GUN_MODEL.color }));
  mesh.castShadow = true;
  mesh.visible = false;
  return mesh;
}
// THE MAGAZINE WELL in the gun's frame (buildGunMesh): the grip's base centre (`at`) and the unit direction down the
// grip out of it (`down`), from GUN_MODEL's grip (parts[0]) and its rake.
export const gunMagWell = (() => {
  const [, h, , x, y, z, rake] = GUN_MODEL.parts[0];
  const turn = new THREE.Euler(rake, 0, 0);
  return {
    at: new THREE.Vector3(0, -h / 2, 0).applyEuler(turn).add(new THREE.Vector3(x, y, z)),
    down: new THREE.Vector3(0, -1, 0).applyEuler(turn)
  };
})();
// The fresh magazine (GUN_MAG), origin at its base, running up along the grip's rake: set in the gun's frame at
// gunMagWell.at + down x d, its top is at the well when d is its length and it is seated at d 0.
export function buildMagMesh() {
  const [w, h, d] = GUN_MAG.size;
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  g.rotateX(GUN_MODEL.parts[0][6]);
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: GUN_MODEL.color }));
  mesh.castShadow = true;
  mesh.visible = false;
  return mesh;
}

// The people rig's per-instance attributes (4 floats each); every rig geometry carries all of them.
export const HUMAN_INSTANCE_ATTRS = ['iPose', 'iGait', 'iLook', 'iAct', 'iShape', 'iDown'];
// A knockdown into iDown at o: down share, push angle, and ground lift.
function writeHumanDown(a, now, half, out, o) {
  const share = downShare(a, now), angle = a.downYaw - a.facingAngle;
  out[o] = share;
  out[o + 1] = angle;
  out[o + 2] = share > 0 ? Math.sin(share * Math.PI / 2) * (Math.abs(Math.cos(angle)) * half.depth + Math.abs(Math.sin(angle)) * half.width) : 0;
  out[o + 3] = 0;   // no ragdoll row
}
// ZOMBIES (render only): a zombie's skin, its own skin blended ZOMBIES.skin.share of the way to ZOMBIES.skin.rgb.
export function zombieSkinRGB(L) {
  const { rgb, share } = ZOMBIES.skin, mix = sh => Math.round(((L.skinRGB >> sh) & 255) * (1 - share) + ((rgb >> sh) & 255) * share);
  return mix(16) * 65536 + mix(8) * 256 + mix(0);
}
// A person's drawn skin: a zombie's green-blended one, else the look's.
const skinOf = a => a.zombie ? zombieSkinRGB(a.look) : a.look.skinRGB;
// A look into iLook and iShape at o, with skin (the look's own unless given).
export function writeHumanLook(L, look, shape, o, skin = L.skinRGB) {
  look[o] = skin; look[o + 1] = L.shirt; look[o + 2] = L.pants; look[o + 3] = L.code;
  for (let i = 0; i < NPC_TORSO_REGIONS.length; i++) shape[o + i] = L.shape[NPC_TORSO_REGIONS[i]];
}
// A far card's width over the baked body's; cards widen by build alone.
const humanCardWidth = L => L.build / NPC_BUILD_BASE_MEAN[L.female ? 'female' : 'male'];

// The rest-pose body: 16 parts lofted from rings, ~490 triangles at rings 1; uv is tile-local. `rings` multiplies each
// round ring's sides (DETAIL.people.rings with detail on: rounder heads, limbs and torso, same parts and uvs).
function buildHumanGeometry(rings = 1) {
  const R = HUMAN_RIG, at = R.at, W = R.widthAt;
  const pos = [], nrm = [], uv = [], rig = [], piv = [], idx = [];
  // ring points run from the back centre toward +x, the front (index n / 2), then -x
  const oval = (n, cx, y, cz, rx, rz) => Array.from({ length: n * rings }, (_, i) => {
    const a = Math.PI - i * 2 * Math.PI / (n * rings);
    return [cx + rx * Math.sin(a), y, cz + rz * Math.cos(a)];
  });
  // a closed ring with (rings - 1) points between each pair, on a Catmull-Rom curve through the originals
  const rounder = pts => {
    if (rings === 1) return pts;
    const n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      out.push(p1);
      for (let k = 1; k < rings; k++) {
        const t = k / rings, t2 = t * t, t3 = t2 * t;
        out.push([0, 1, 2].map(c => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2
          + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3)));
      }
    }
    return out;
  };
  const boxy = (y, cz, rx, rz) => rounder([[0, -rz], [0.62 * rx, -rz], [rx, -0.58 * rz], [rx, 0.58 * rz], [0.62 * rx, rz], [0, rz],
    [-0.62 * rx, rz], [-rx, 0.58 * rz], [-rx, -0.58 * rz], [-0.62 * rx, -rz]].map(([x, z]) => [x, y, cz + z]));
  const part = ({ rings, vs, rect, tile, id, limb = 0, side = 0, depth = 0, ringDepth = {}, pivot = [0, 0, 0], capStart, capEnd }) => {
    // ringDepth: per-ring depth overrides (seam rings)
    const depthOf = r => ringDepth[r] ?? depth;
    const n = rings[0].length, base = pos.length / 3, idx0 = idx.length, mid = rings[rings.length >> 1], us = [0];
    for (let i = 1; i <= n; i++) {
      const a = mid[i - 1], b = mid[i % n];
      us.push(us[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    const put = (p, u, v, d) => {
      if (side < 0) u = 1 - u;   // right limbs mirror, so u 0.25 is the outer side
      pos.push(p[0], p[1], p[2]);
      uv.push((rect[0] + 0.5 + u * (rect[2] - 1)) / tile[0], (rect[1] + 0.5 + v * (rect[3] - 1)) / tile[1]);
      rig.push(id, limb, side, d);
      piv.push(pivot[0], pivot[1], pivot[2]);
    };
    rings.forEach((ring, r) => { for (let i = 0; i <= n; i++) put(ring[i % n], us[i] / us[n], vs[r], depthOf(r)); });
    for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) {
      const a = base + r * (n + 1) + i, c = a + n + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
    const cap = (c, r, start) => {
      const ci = pos.length / 3, r0 = base + r * (n + 1);
      put(c, 0.5, c[3] ?? vs[r], depthOf(r));
      for (let i = 0; i < n; i++) start ? idx.push(ci, r0 + i + 1, r0 + i) : idx.push(ci, r0 + i, r0 + i + 1);
    };
    if (capStart) cap(capStart, 0, true);
    if (capEnd) cap(capEnd, rings.length - 1, false);
    // smooth normals welded by position, hiding seams
    const acc = new Map(), key = i => `${pos[3 * i].toFixed(3)} ${pos[3 * i + 1].toFixed(3)} ${pos[3 * i + 2].toFixed(3)}`;
    for (let t = idx0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map(i => new THREE.Vector3(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]));
      const fn = b.clone().sub(a).cross(c.clone().sub(a));
      for (const i of [idx[t], idx[t + 1], idx[t + 2]]) {
        const k = key(i);
        acc.set(k, (acc.get(k) || new THREE.Vector3()).add(fn));
      }
    }
    for (let i = base; i < pos.length / 3; i++) {
      const v = (acc.get(key(i)) || new THREE.Vector3(0, 1, 0)).normalize();
      nrm.push(v.x, v.y, v.z);
    }
  };
  const F = HUMAN_FACE_TILE, B = HUMAN_BODY_TILE, arm = [R.shoulder, R.elbow, 0], leg = [R.hip, R.knee, R.ankle];
  // head (0) and neck (1) on the face tile; v runs with height
  const chin = at(0.864), hv = y => (R.crown - y) / (R.crown - chin);
  // the nose: the front point pushed out, its neighbours by less toward the next original side (as rings 1 draws it)
  const headRing = (f, k, nose, fwd) => {
    const r = oval(8, 0, at(f), fwd - 0.15, 1.72 * k, 2.1 * k), front = r.length / 2;
    for (let d = 1 - rings; d < rings; d++) r[front + d][2] += nose * (1 - Math.abs(d) / rings);
    return r;
  };
  const head = [headRing(0.985, 0.62, 0, 0), headRing(0.945, 1, 0, 0), headRing(0.905, 0.97, 0.32, 0.05), headRing(0.875, 0.78, 0.25, 0.2)];
  part({ rings: head, vs: head.map(r => hv(r[0][1])), rect: [0, 0, 128, 48], tile: F, id: 0, capStart: [0, R.crown, -0.1, 0], capEnd: [0, chin, 0.3, 1] });
  part({ rings: [oval(6, 0, at(0.885), -0.25, 1.36, 1.3), oval(6, 0, at(0.825), -0.25, 1.36, 1.3)], vs: [0, 1], rect: [0, 48, 128, 16], tile: F, id: 1 });
  // a seam ring takes HUMAN_JOINT_BLEND of the bend so joints stay closed
  const seamDepth = 1 + HUMAN_JOINT_BLEND;
  // torso (2) and pelvis (3), waist seam
  const waistRing = boxy(W.waist, 0, 3.0, 2.05);
  part({ rings: [boxy(at(0.842), -0.2, 1.2, 1.1), boxy(W.shoulder, -0.15, 4.4, 2.2), boxy(W.chest, 0.1, 3.75, 2.55), waistRing],
    vs: [0, 0.26, 0.56, 1], rect: [0, 0, 128, 60], tile: B, id: 2, ringDepth: { 3: seamDepth } });
  part({ rings: [waistRing, boxy(W.hip, 0, 3.45, 2.35), boxy(at(0.475), 0, 2.6, 1.85)],
    vs: [0, 0.45, 1], rect: [0, 60, 128, 28], tile: B, id: 3, ringDepth: { 0: seamDepth }, capEnd: [0, at(0.468), 0, 1] });
  for (const s of [1, -1]) {
    const L = s > 0 ? 0 : 1, ax = y => s * (R.shoulderX + (R.shoulder - y) * HUMAN_ARM_FLARE), lx = y => s * (R.legX - (R.hip - y) * R.legSplay);
    // inward: ring centre offset toward the body (a hand's curl)
    const armRingAt = (y, r, rz, inward = 0) => oval(6, ax(y) - s * inward, y, 0, r, rz);
    const armRing = (f, r, rz = r * 1.05, inward = 0) => armRingAt(at(f), r, rz, inward);
    const elbowRing = armRingAt(R.elbow, 0.85, 0.85 * 1.05);
    // upper arm (4, 5), lower arm (6, 7), hand (12, 13)
    part({ rings: [armRing(0.8, 1.28), armRing(0.72, 1.1), elbowRing], vs: [0.12, 0.5, 1], rect: [128, 0, 48, 36], tile: B,
      id: 4 + L, limb: 1, side: s, depth: 1, ringDepth: { 2: seamDepth }, pivot: arm, capStart: [ax(at(0.822)), at(0.822), 0, 0] });
    part({ rings: [elbowRing, armRing(0.58, 0.9, 0.95), armRing(0.49, 0.6, 0.66)], vs: [0, 0.3, 1], rect: [128, 36, 48, 32], tile: B,
      id: 6 + L, limb: 1, side: s, depth: 2, ringDepth: { 0: seamDepth }, pivot: arm });
    // hand: palm toward the thigh; rings wrist to fingertip. vs puts knuckles at v 0.48
    part({ rings: [armRing(0.495, 0.4, 0.52), armRing(0.472, 0.4, 0.74), armRing(0.447, 0.36, 0.8, 0.03),
      armRing(0.418, 0.3, 0.7, 0.12), armRing(0.393, 0.2, 0.5, 0.24)], vs: [0, 0.2, 0.48, 0.75, 0.95], rect: [128, 68, 48, 20], tile: B,
      id: 12 + L, limb: 1, side: s, depth: 2, pivot: arm, capEnd: [ax(at(0.385)) - s * 0.3, at(0.385), 0, 1] });
    // thumb: a four-sided tube from the palm base, curling toward the palm, skinned from the hand's top rows
    const thumbRing = (f, inward, z, r) => oval(4, ax(at(f)) - s * inward, at(f), z, r, r);
    part({ rings: [thumbRing(0.478, 0.12, 0.55, 0.24), thumbRing(0.452, 0.16, 0.78, 0.2), thumbRing(0.43, 0.2, 0.86, 0.15)],
      vs: [0, 0.5, 1], rect: [128, 68, 48, 3], tile: B,
      id: 12 + L, limb: 1, side: s, depth: 2, pivot: arm, capEnd: [ax(at(0.42)) - s * 0.21, at(0.42), 0.88, 1] });
    // upper leg (8, 9), lower leg (10, 11), foot (14, 15)
    const legRingAt = (y, rx, rz, cz = 0) => oval(6, lx(y), y, cz, rx, rz);
    const legRing = (f, rx, rz, cz = 0) => legRingAt(at(f), rx, rz, cz);
    const kneeRing = legRingAt(R.knee, 1.17, 1.2);
    part({ rings: [legRing(0.56, 1.95, 2.05, 0.1), legRing(0.43, 1.72, 1.82), kneeRing], vs: [0, 0.5, 1], rect: [176, 0, 80, 40], tile: B,
      id: 8 + L, limb: 2, side: s, depth: 1, ringDepth: { 2: seamDepth }, pivot: leg });
    part({ rings: [kneeRing, legRing(0.2, 1.22, 1.32, -0.18), legRing(0.05, 0.7, 0.74)], vs: [0, 0.42, 1], rect: [176, 40, 80, 48], tile: B,
      id: 10 + L, limb: 2, side: s, depth: 2, ringDepth: { 0: seamDepth }, pivot: leg });
    // the shoe lofts heel to toe; toes turn out
    const cx = lx(R.ankle), turn = s * 0.1, ct = Math.cos(turn), st = Math.sin(turn);
    const toWorld = (x, y, z) => [cx + x * ct + z * st, y, z * ct - x * st];
    const shoe = (z, w, top) => [[0, 0], [w, 0], [0.78 * w, top], [-0.78 * w, top], [-w, 0]].map(([x, y]) => toWorld(x, R.foot + y, z));
    part({ rings: [shoe(-1.35, 0.9, 1.9), shoe(2.9, 1.2, 1.05), shoe(4.7, 0.85, 0.6)], vs: [0, 0.68, 1], rect: [128, 88, 128, 40], tile: B,
      id: 14 + L, limb: 2, side: s, depth: 3, pivot: leg, capStart: [...toWorld(0, R.foot + 0.9, -1.35), 0], capEnd: [...toWorld(0, R.foot + 0.3, 4.7), 1] });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('rig', new THREE.Float32BufferAttribute(rig, 4));
  g.setAttribute('pivot', new THREE.Float32BufferAttribute(piv, 3));
  g.setIndex(idx);
  return g;
}

// HUMAN ATLAS: noise and shapes for the painters below

// A repeatable 0 to 1 value per whole (x, y).
const texelHash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// Smooth blotches a few texels across, 0 to 1.
const blotch = (x, y) => {
  const fx = x / 7, fy = y / 7, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const a = texelHash(ix, iy), b = texelHash(ix + 1, iy), c = texelHash(ix, iy + 1), d = texelHash(ix + 1, iy + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
};
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const tent = (x, w) => Math.max(0, 1 - Math.abs(x) / w);
const fold = (u, v) => Math.max(0, Math.sin(u * 47 + v * 13 + Math.sin(u * 9 + v * 5) * 2) - 0.55) * 2.2;

// The texel paintHumanAtlas is on, a colour and how much each per-person tint shows through it.
const texel = {
  r: 0, g: 0, b: 0,
  s: 0, t: 0, p: 0,   // skin, shirt and pants shares
  h: 0,               // hair coverage
  col: 0              // column in its tile, in scale-1 texels
};
const tint = (g, ch) => { texel.r = texel.g = texel.b = g; texel.s = +(ch === 0); texel.t = +(ch === 1); texel.p = +(ch === 2); texel.h = 0; };
const over = (hex, a = 1, k = 1) => {
  texel.r += (((hex >> 16) & 255) / 255 * k - texel.r) * a; texel.g += (((hex >> 8) & 255) / 255 * k - texel.g) * a; texel.b += ((hex & 255) / 255 * k - texel.b) * a;
  texel.s *= 1 - a; texel.t *= 1 - a; texel.p *= 1 - a; texel.h *= 1 - a;
};
// hair colour; coverage in mask alpha, read only by the billboard bake
const overHair = (hex, a = 1, k = 1) => { over(hex, a, k); texel.h += a; };
const shade = k => { texel.r *= k; texel.g *= k; texel.b *= k; };

const IRIS = [0x2a1c12, 0x3b2a1b, 0x41606e, 0x4a3a20];
// FACES: u around the head (0.5 face), hv crown to chin; hair, brows and eyes painted, skin tinted
const paintHead = (u, hv, fem, v4, hair) => {
  const th = (u - 0.5) * 2 * Math.PI, a = Math.abs(th);
  tint(0.86 + 0.05 * ss(0.5, 0, a) - 0.12 * ss(1.0, 2.2, a)
    - 0.12 * tent(hv - 0.5, 0.08) * tent(a - 0.42, 0.26)              // eye sockets
    + 0.07 * tent(a, 0.09) * ss(0.45, 0.6, hv) * ss(0.75, 0.68, hv)    // nose ridge
    - 0.18 * tent(hv - 0.735, 0.03) * tent(a, 0.16)                    // under the nose
    - 0.08 * tent(hv - 0.85, 0.05) * tent(a, 0.25)                     // under the lip
    + 0.05 * tent(a - 0.65, 0.25) * tent(hv - 0.64, 0.08)              // cheekbones
    - 0.14 * ss(0.86, 1.0, hv), 0);                                     // jaw shadow
  const ear = tent(a - 1.57, 0.17) * tent(hv - 0.58, 0.13);
  if (ear > 0.1) shade(ear < 0.3 ? 0.8 : 0.95);
  if (Math.abs(hv - 0.5) < 0.027 && a > 0.28 && a < 0.56) {
    over(0xe2ddd4, 0.9);
    if (Math.abs(a - 0.42) < 0.06) over(IRIS[v4]);
    if (hv < 0.49) over(0x2a1f18, 0.7);
  }
  if (Math.abs(hv - 0.445 + 0.03 * (a - 0.42)) < 0.017 && a > 0.24 && a < 0.62) overHair(hair, 0.85, 0.8);
  if (a < 0.26) {
    if (Math.abs(hv - 0.8) < 0.011) shade(0.62);
    else if (hv > 0.811 && hv < 0.835) shade(1.04);
    if (fem && Math.abs(hv - 0.812) < 0.024) over(0xa04848, 0.35);
  }
  if (Math.abs(hv - 0.725) < 0.012 && Math.abs(a - 0.08) < 0.04) shade(0.7);
  if (!fem && v4 === 2 && hv > 0.7 && a < 1.5 && !(a < 0.26 && hv > 0.78 && hv < 0.84)) shade(1 - 0.45 * ss(0.7, 0.78, hv));   // stubble
  const hlAt = a => {
    let l = fem ? 0.17 + 0.83 * ss(0.72, 1.0, a) : 0.2 + 0.28 * ss(0.45, 1.15, a) + 0.4 * ss(1.75, 2.5, a);
    if (!fem && a > 1.12 && a < 1.38) l = Math.max(l, 0.62);       // sideburns
    if (fem && v4 === 1) l = Math.max(l, 0.33 * ss(0.55, 0.25, a)); // fringe
    return l;
  };
  const hl = hlAt(a);
  // hair edge texels stay skin-tinted so filtering never greys
  if (hv < hl) {
    if (hv > hl - 0.03 || hv > Math.min(hlAt(a - 0.05), hlAt(a + 0.05))) tint(0.2, 0);
    else overHair(hair, 1, 0.8 + 0.32 * texelHash(texel.col >> 1, v4) - 0.25 * ss(hl - 0.08, hl, hv) + 0.18 * tent(hv - 0.12, 0.08) * ss(1.6, 0, a));
  }
};
// The neck under the head, u around it, v down.
const paintNeck = (u, v, fem, hair) => {
  const a = Math.abs((u - 0.5) * 2 * Math.PI);
  tint(0.7 + 0.14 * ss(0, 0.6, v) - 0.08 * ss(1.0, 2.6, a) - 0.1 * ss(0.8, 1, v), 0);
  if ((fem && a > 1.9) || (!fem && a > 2.3 && v < 0.3)) overHair(hair, 1, 0.72 + 0.25 * texelHash(texel.col >> 1, 9));
};

// OUTFITS: u around each part (0 back, 0.25 outer, 0.5 front, 0.75 inner), v down the part, k the outfit
const SHOES = [[0xd8d5ce, 0xe9e7e1], [0x4a2f1d, 0x2a1d14], [0x2c2521, 0x1c1714], [0x484b53, 0xdcdad4], [0xd8d5ce, 0xe9e7e1], [0x1c1a19, 0x131211]];
const sides = u => Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75));
const paintTorso = (u, v, k) => {
  const f = Math.abs(u - 0.5), sd = sides(u), back = Math.min(u, 1 - u);
  let g = 0.88 + 0.08 * ss(0.3, 0.05, v) - 0.08 * ss(0.1, 0, sd)
    - 0.3 * ss(0.07, 0, sd) * tent(v - 0.56, 0.14)                     // armpits
    - 0.07 * tent(v - 0.64, 0.05) * ss(0.2, 0.05, f)                    // under the chest
    - 0.12 * ss(0.88, 1, v) - 0.1 * ss(0.72, 0.95, v) * fold(u, v);     // tucked in
  if (k === 2) g *= 0.86;
  tint(g, 1);
  if (k === 0 && v < 0.05) shade(0.8);
  if (k === 1) {
    if (v < 0.13 && f < 0.09) shade(v > 0.11 || f > 0.08 ? 0.72 : 1.06);   // collar points
    if (f < 0.01 && v > 0.12) shade(0.82);
    if (f < 0.009 && v > 0.15 && (v * 9) % 1 < 0.12) over(0xdcd6c6);
    if (Math.abs(u - 0.4) < 0.04 && Math.abs(v - 0.37) < 0.05 && (Math.abs(u - 0.4) > 0.032 || v > 0.41)) shade(0.8);
  }
  if (k === 2) {
    if (f < 0.05 && v > 0.04) over(0xcdc8bd, 1, 0.9 - 0.2 * ss(0.85, 1, v));
    if (Math.abs(f - 0.05) < 0.007) over(0x2a2724, 0.8);
    if (v < 0.1) shade(0.82);
    if (Math.abs(f - 0.15) < 0.05 && Math.abs(v - 0.82) < 0.008) shade(0.6);
  }
  if (k === 3) {
    if (back < 0.14 && v < 0.35) shade(1 - 0.3 * fold(u * 3, v));
    if (Math.abs(f - 0.03) < 0.006 && v > 0.04 && v < 0.3) over(0xe0ddd5);
    if (f < 0.13 && v > 0.66 && v < 0.9) shade(f > 0.12 || v < 0.672 ? 0.72 : 0.94);
    if (v > 0.92) shade(texel.col % 2 ? 0.88 : 1);
  }
  if (k === 4 && ((sd < 0.09 && v < 0.62) || (v < 0.27 && sd < 0.17) || (f < 0.12 && v < 0.2) || (back < 0.1 && v < 0.14))) {
    tint(0.85 + 0.05 * ss(0.3, 0, v) - 0.25 * ss(0.07, 0, sd) * tent(v - 0.56, 0.14), 0);
  }
  if (k === 5) {
    const edge = 0.1 * (1 - v / 0.58) + 0.012;
    if (v < 0.58 && f < edge) { over(0xe6e4de, 1, g); if (f < 0.022 + 0.015 * ss(0.1, 0.03, v)) over(0x6b1f25, 1, g * 0.95); }
    if (v < 0.58 && Math.abs(f - edge) < 0.008) shade(0.6);
    if (f < 0.008 && (Math.abs(v - 0.66) < 0.012 || Math.abs(v - 0.78) < 0.012)) over(0x1a1918);
    if (Math.abs(f - 0.16) < 0.04 && Math.abs(v - 0.83) < 0.006) shade(0.6);
  }
};
const paintPelvis = (u, v, k) => {
  const f = Math.abs(u - 0.5), back = Math.min(u, 1 - u);
  tint(0.86 - 0.07 * ss(0.1, 0, sides(u)) - 0.28 * ss(0.6, 1, v) * Math.min(1, ss(0.15, 0, f) + ss(0.12, 0, back)) - 0.08 * ss(0.85, 1, v), 2);
  if (k === 0 || k === 1 || k === 5) {
    if (v < 0.16) { over(k === 5 ? 0x191716 : 0x33241a, 1, 0.9 + 0.15 * ss(0.16, 0, v)); if (f < 0.035) over(k === 0 ? 0xa59372 : 0x9a9a9a); }
    if (k === 0 && f < 0.008 && v > 0.16 && v < 0.62) shade(0.75);
    if (k === 0 && Math.abs(f - (0.13 + 0.06 * v)) < 0.006 && v > 0.16 && v < 0.5) shade(0.8);
    if (k === 0 && Math.abs(back - 0.12) < 0.06 && Math.abs(v - 0.42) < 0.12 && (Math.abs(back - 0.12) > 0.052 || v > 0.52)) shade(0.8);
  }
  if (k === 2 && v < 0.3) tint(0.76 * (v > 0.27 ? 0.7 : 1), 1);
  if (k === 3 && v < 0.32) tint(0.84 * (v > 0.18 && texel.col % 2 ? 0.88 : 1) * (v > 0.3 ? 0.75 : 1), 1);
  if (k === 4 && v < 0.14) shade(texel.col % 2 ? 0.85 : 0.95);
};
const paintUpperArm = (u, v, k) => {
  const inner = Math.abs(u - 0.75), bare = k === 4 || (k === 0 && v > 0.5);
  const g = 0.86 + 0.06 * ss(0.2, 0, v) - 0.22 * ss(0.12, 0, inner) * ss(0.4, 0.05, v) - 0.08 * ss(0.15, 0, inner)
    - (bare ? 0.04 : 0.14) * ss(0.85, 1, v) * ss(0.2, 0, inner);
  tint(bare ? g : g * (k === 2 ? 0.86 : 1), bare ? 0 : 1);
  if (k === 0 && v > 0.45 && v < 0.5) tint(g * 0.8, 1);
};
const paintLowerArm = (u, v, k) => {
  const inner = Math.abs(u - 0.75), bare = k === 0 || k === 4;
  const g = 0.86 - 0.18 * ss(0.15, 0, v) * ss(0.2, 0, inner) - 0.06 * ss(0.2, 0, inner);
  tint(bare ? g : g * (k === 2 ? 0.86 : 1), bare ? 0 : 1);
  if (!bare && v > 0.86) shade(k === 3 ? (texel.col % 2 ? 0.8 : 0.9) : 0.8);
  if (k === 5 && v > 0.93) over(0xe6e4de, 1, 0.9);
};
const paintHand = (u, v) => {
  const back = Math.abs(u - 0.25), palm = Math.abs(u - 0.75);
  let g = 0.84 + 0.05 * ss(0.15, 0, palm);
  if (v > 0.5 && Math.min(back, palm) < 0.15 && texel.col % 4 === 0) g -= 0.18;
  if (Math.abs(v - 0.48) < 0.03 && back < 0.15) g -= 0.1;
  if (Math.abs(u - 0.5) < 0.05 && v > 0.15 && v < 0.6) g -= 0.12;
  tint(g - 0.1 * ss(0.9, 1, v), 0);
};
const paintUpperLeg = (u, v, k) => {
  const inner = Math.abs(u - 0.75), back = Math.min(u, 1 - u), f = Math.abs(u - 0.5);
  if (k === 4 && v > 0.6) { tint(0.85 - 0.06 * ss(0.15, 0, inner) - 0.15 * ss(0.9, 1, v) * ss(0.12, 0, back), 0); return; }
  tint(0.86 + 0.04 * ss(0.2, 0, f) - 0.18 * ss(0.12, 0, inner) * ss(0.3, 0, v) - 0.07 * ss(0.2, 0, inner)
    - 0.22 * ss(0.82, 1, v) * ss(0.15, 0, back) - 0.1 * ss(0.8, 1, v) * ss(0.2, 0, f) * fold(u * 2, v * 4), 2);
  if (k === 0 && Math.abs(u - 0.25) < 0.006) shade(1.12);
  if (k === 4 && v > 0.55) shade(0.75);
  if ((k === 1 || k === 5) && f < 0.006) shade(0.88);
};
const paintLowerLeg = (u, v, k) => {
  const f = Math.abs(u - 0.5), back = Math.min(u, 1 - u);
  if (k === 4) {
    tint(0.85 + 0.05 * ss(0.15, 0, f) * tent(v - 0.35, 0.3) - 0.12 * ss(0.15, 0, back) * ss(0.2, 0, v), 0);
    if (v > 0.86) over(0xdedbd3, 1, 0.92 - 0.12 * (Math.floor(v * 44) % 2));
    return;
  }
  tint(0.86 - 0.2 * ss(0.15, 0, v) * ss(0.15, 0, back) - 0.12 * ss(0.75, 1, v) * fold(u, v * 6) - 0.1 * ss(0.94, 1, v)
    - 0.06 * ss(0.12, 0, Math.abs(u - 0.75)), 2);
  if (k === 0 && Math.abs(u - 0.25) < 0.006) shade(1.12);
  if ((k === 1 || k === 5) && f < 0.006) shade(0.88);
};
const paintShoe = (u, v, k) => {
  const s = SHOES[k], f = Math.abs(u - 0.5), side = Math.min(u, 1 - u);
  tint(0, 3);
  over(side < 0.18 ? s[1] : s[0], 1, 0.92 + 0.16 * ss(0.3, 0, f) * ss(0.55, 0.9, v) - 0.12 * ss(0.3, 0, v) * ss(0.2, 0.4, f));
  if (Math.abs(side - 0.18) < 0.012) shade(0.6);
  if ((k === 0 || k === 3 || k === 4) && f < 0.06 && v > 0.12 && v < 0.55) shade(Math.floor(v * 40) % 2 ? 0.75 : 1.05);
  if ((k === 0 || k === 4) && Math.abs(f - 0.22) < 0.02 && v > 0.25 && v < 0.6) over(0x7a7d85, 0.8);
};

// Paint and mask atlases drawn at startup: grey paint tinted per person by the mask (r skin, g shirt, b pants). `scale`
// multiplies the texels a side (DETAIL.people.atlas with detail on); layout, uvs and patterns stay those of scale 1.
function paintHumanAtlas(scale = 1) {
  const S = HUMAN_ATLAS * scale, paint = new Uint8ClampedArray(S * S * 4), mask = new Uint8ClampedArray(S * S * 4);
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;   // the grain; one sequence, so the regions' order matters
  // x0, y0, w, h in scale-1 texels; the column and the blotches stay in scale-1 texels so stripes and stains keep their size
  const region = (x0, y0, w, h, paintAt) => {
    const W = w * scale, H = h * scale;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      texel.col = Math.floor(x / scale);
      paintAt((x + 0.5) / W, (y + 0.5) / H);
      const X = x0 * scale + x, Y = y0 * scale + y, i = (Y * S + X) * 4;
      const k = (1 + (rnd() - 0.5) * 0.07) * (0.96 + 0.08 * blotch(X / scale, Y / scale)) * 255;
      paint[i] = texel.r * k; paint[i + 1] = texel.g * k; paint[i + 2] = texel.b * k; paint[i + 3] = 255;
      mask[i] = texel.s * 255; mask[i + 1] = texel.t * 255; mask[i + 2] = texel.p * 255; mask[i + 3] = texel.h * 255;
    }
  };
  for (let f = 0; f < HUMAN_FACE_VARIANTS * 2; f++) {
    const fem = f >= HUMAN_FACE_VARIANTS, v4 = f % HUMAN_FACE_VARIANTS, hair = HUMAN_HAIR[+fem][v4], fx = (f % 2) * 128, fy = (f >> 1) * 64;
    region(fx, fy, 128, 48, (u, v) => paintHead(u, v, fem, v4, hair));
    region(fx, fy + 48, 128, 16, (u, v) => paintNeck(u, v, fem, hair));
  }
  HUMAN_OUTFIT_TILES.forEach(([ox, oy], k) => {
    region(ox, oy, 128, 60, (u, v) => paintTorso(u, v, k));
    region(ox, oy + 60, 128, 28, (u, v) => paintPelvis(u, v, k));
    region(ox, oy + 88, 128, 40, () => tint(0.8, 1));
    region(ox + 128, oy, 48, 36, (u, v) => paintUpperArm(u, v, k));
    region(ox + 128, oy + 36, 48, 32, (u, v) => paintLowerArm(u, v, k));
    region(ox + 128, oy + 68, 48, 20, paintHand);
    region(ox + 176, oy, 80, 40, (u, v) => paintUpperLeg(u, v, k));
    region(ox + 176, oy + 40, 80, 48, (u, v) => paintLowerLeg(u, v, k));
    region(ox + 128, oy + 88, 128, 40, (u, v) => paintShoe(u, v, k));
  });
  const texture = (data, srgb) => {
    const t = new THREE.DataTexture(new Uint8Array(data.buffer), S, S, THREE.RGBAFormat);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  };
  return { paint: texture(paint, true), mask: texture(mask, false) };
}

// Torso width at rest height y (GLSL): iShape regions at HUMAN_RIG.widthAt, blended between neighbours.
const HUMAN_TORSO_WIDTH = NPC_TORSO_REGIONS.slice(1).reduce((expr, k, i) => {
  const y0 = HUMAN_RIG.widthAt[NPC_TORSO_REGIONS[i]], y1 = HUMAN_RIG.widthAt[k];
  return `mix(${expr}, iShape.${'xyzw'[i + 1]}, clamp((${y0.toFixed(3)} - y) / ${(y0 - y1).toFixed(3)}, 0.0, 1.0))`;
}, 'iShape.x');

// HUMAN RAGDOLL bones, here because the shader reads their count; ragBone maps rig parts to them.
const HUMAN_RAG_BONES = [[0, 1], [1, 2], [3, 5], [4, 6], [5, 7], [6, 8], [9, 11], [10, 12], [11, 13], [12, 14]];
const HUMAN_RAG_TEXELS = HUMAN_RAG_BONES.length * 2;   // texels per row: rotation, translation per bone

// Shared by lit and shadow materials: rig data, pose, gait, look and shape.
const HUMAN_VERTEX_PARS = /* glsl */`
      attribute vec4 rig;
      attribute vec3 pivot;
      attribute vec4 iPose;
      attribute vec4 iGait;
      attribute vec4 iLook;
      attribute vec4 iAct;   // fight (humanFightAct): punch reach, punching arm (+1 left, -1 right), guard share; pet (humanPetPack)
      attribute vec4 iShape; // torso widths in NPC_TORSO_REGIONS order (writeHumanLook); limb girth rides in iLook.w
      attribute vec4 iDown;  // knockdown: w 0 = the lying pose (writeHumanDown: down share 0 standing to 1 lying, push angle in rig
                             // space, lift in rig units); w > 0 = a ragdoll in texture row w - 1, z its rise share (0 ragdoll, 1 standing)
      uniform sampler2D humanRagdoll;   // ragdoll bones (HumanRagdollPose.pose): per row, each bone's rotation then translation
      vec4 ragTexel(float row, float col) {
        return texture2D(humanRagdoll, vec2((col + 0.5) / ${HUMAN_RAG_TEXELS}.0, (row + 0.5) / ${HUMAN_RAG_ROWS}.0));
      }
      vec3 quatRotate(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
      // a rig part id (rig.x) to its HUMAN_RAG_BONES index: head and neck 1, torso and pelvis 0, upper and lower limbs
      // (4 to 11) id - 2, hands (12, 13) with the lower arms, feet (14, 15) with the lower legs
      float ragBone(float id) {
        if (id < 1.5) return 1.0;
        if (id < 3.5) return 0.0;
        if (id < 11.5) return id - 2.0;
        if (id < 13.5) return id - 8.0;
        return id - 6.0;
      }
      void ragBoneMove(float row, float bone, vec3 p, vec3 n, out vec3 op, out vec3 on) {
        vec4 q = ragTexel(row, bone * 2.0), t = ragTexel(row, bone * 2.0 + 1.0);
        op = quatRotate(q, p) + t.xyz; on = quatRotate(q, n);
      }
      // the shaped rest pose (p, n) moved by its part's ragdoll bone; an elbow or knee seam ring (depth between 1 and 2)
      // takes its depth's share of the way from the upper limb's bone to the lower's, so the joint stays closed
      void humanRagdollPose(vec3 p, vec3 n, out vec3 op, out vec3 on) {
        float row = iDown.w - 1.0, bone = ragBone(rig.x);
        ragBoneMove(row, bone, p, n, op, on);
        if (rig.w > 1.01 && rig.w < 1.99 && rig.x > 3.5 && rig.x < 11.5) {
          bool lowerPart = (rig.x > 5.5 && rig.x < 7.5) || rig.x > 9.5;
          float upperBone = lowerPart ? bone - 2.0 : bone;
          vec3 up, un, lp, ln;
          ragBoneMove(row, upperBone, p, n, up, un);
          ragBoneMove(row, upperBone + 2.0, p, n, lp, ln);
          float k = rig.w - 1.0;
          op = mix(up, lp, k); on = normalize(mix(un, ln, k));
        }
      }
      // TWO HANDS (as gunHandTurn): a straight arm's turn about its shoulder's vertical that puts its grip axis target
      // from the centre line on its own side
      float gunHandTurn(float side, float aimA1, float shoulderW, float target) {
        float L = ${(HUMAN_RIG.shoulder - HUMAN_RIG.at(GUN_POSE.gripAt)).toFixed(4)};
        float dx = side * L * ${HUMAN_ARM_FLARE.toFixed(3)} * shoulderW, dz = -L * sin(aimA1);
        float w = side * (target - ${HUMAN_RIG.shoulderX.toFixed(3)} * shoulderW), rho = length(vec2(dx, dz));
        float valid = clamp((rho - abs(w)) / 2.0, 0.0, 1.0);
        return valid * (acos(clamp(w / rho, -1.0, 1.0)) - atan(dz, dx));
      }
      float humanTorsoWidth(float y) { return ${HUMAN_TORSO_WIDTH}; }
      vec2 humanTurn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
      // rig space to world for this instance: body shape, walk cycle (joints turn about x), fight arms, lean, bob, size, facing
      void humanPose(inout vec3 p, inout vec3 n) {
        // BODY SHAPE: the head keeps its rest width; the neck takes limb girth (iLook.w); torso and pelvis take iShape's
        // region width at their height; a limb's axis moves out with the shoulders (arms) or hips (legs) and the limb
        // thickens about it by limb girth; shoes keep their size
        float limbGirth = ${NPC_WIDTH_LIMITS[0].toFixed(3)} + floor(iLook.w / 64.0) / ${NPC_GIRTH_STEPS.toFixed(1)};
        if (rig.x > 3.5) {
          float axisX = rig.z * (rig.y < 1.5 ? ${HUMAN_RIG.shoulderX.toFixed(3)} + (${HUMAN_RIG.shoulder.toFixed(3)} - p.y) * ${HUMAN_ARM_FLARE.toFixed(3)}
            : ${HUMAN_RIG.legX.toFixed(3)} - (${HUMAN_RIG.hip.toFixed(3)} - max(p.y, ${HUMAN_RIG.ankle.toFixed(3)})) * ${HUMAN_RIG.legSplay.toFixed(3)});
          float g = rig.w > 2.5 ? 1.0 : limbGirth;
          p.x = axisX * (rig.y < 1.5 ? iShape.x : iShape.w) + (p.x - axisX) * g;
          p.z *= g; n.xz /= g;
        } else if (rig.x > 1.5) {
          float w = humanTorsoWidth(p.y);
          p.xz *= w; n.xz /= w;
        } else if (rig.x > 0.5) {
          p.xz *= limbGirth; n.xz /= limbGirth;
        }
        vec3 restP = p, restN = n;   // the shaped rest pose, what a ragdoll's bones move (humanRagdollPose)
        // knockdown: the walk, run and fight arms fade out as the body goes down (upright share)
        float upright = 1.0 - iDown.x;
        // iGait.w: the run share when >= 0, the crouch share when < 0 (the player's stance never mixes them)
        float run = max(iGait.w, 0.0) * upright, crouch = max(-iGait.w, 0.0);
        float t = iGait.y, sw = iGait.z * upright * (1.0 - ${(1 - HUMAN_CROUCH.swingKept).toFixed(3)} * crouch), s = sin(t) * rig.z, c = cos(t) * rig.z;
        // pet (iAct.w, humanPetPack): its reach share; the body bends further at the waist by it, to the pet's bend level
        float petW = max(iAct.w, 0.0);   // a negative iAct.w is the gun pose (humanGunPack), no pet
        float petReach = mod(petW, 64.0) / 63.0;
        float petBend = ${HUMAN_PET.bend[0].toFixed(3)} + ${((HUMAN_PET.bend[1] - HUMAN_PET.bend[0]) / (PET_BEND_LEVELS - 1)).toFixed(4)} * mod(floor(petW / 64.0), ${PET_BEND_LEVELS.toFixed(1)});
        // upper body (head, neck, torso, arms) leans with the gait; in a crouch or a pet's bend the pelvis (3) tilts with
        // it, so the waist stays joined and the pelvis's open top stays inside the torso
        float bendLean = ${HUMAN_CROUCH.lean.toFixed(3)} * crouch + petBend * petReach;
        float upperLean = sw * ${HUMAN_LEAN.swing.toFixed(3)} + run * ${HUMAN_LEAN.run.toFixed(3)} + bendLean + ${HUMAN_FIGHT.punchLean.toFixed(3)} * iAct.x * upright;   // the upper body's lean
        float a1 = 0.0, a2 = 0.0, a3 = 0.0, armTurn = 0.0, armOut = 0.0;   // an arm's turn about its shoulder's vertical (pet sweep, two-hand aim, draw) and raise out from the side (draw)
        if (rig.y > 1.5) {
          a1 = -sw * s;
          a2 = sw * (0.3 + (2.1 + 1.4 * run) * max(c, 0.0));
          a3 = -(a1 + a2) * 0.8 - 0.45 * sw * s;
          a1 += ${HUMAN_CROUCH.hip.toFixed(3)} * crouch;
          a2 += ${HUMAN_CROUCH.knee.toFixed(3)} * crouch;
          a3 -= ${(HUMAN_CROUCH.hip + HUMAN_CROUCH.knee).toFixed(3)} * crouch;
        } else if (rig.y > 0.5) {
          a1 = sw * (0.85 + 0.5 * run) * s + ${HUMAN_CROUCH.arm.toFixed(3)} * crouch;
          a2 = -(0.14 + sw * (0.3 + 0.35 * max(-s, 0.0)) + 1.15 * run) + ${HUMAN_CROUCH.elbow.toFixed(3)} * crouch;
          // fight: both fists up in the guard, the punching arm thrown straight out by the reach
          float reach = iAct.x * upright * step(0.5, iAct.y * rig.z), fight = max(iAct.z * upright, reach);
          a1 = mix(a1, mix(${HUMAN_FIGHT.guardShoulder.toFixed(3)}, ${HUMAN_FIGHT.punchShoulder.toFixed(3)}, reach), fight);
          a2 = mix(a2, mix(${HUMAN_FIGHT.guardElbow.toFixed(3)}, ${HUMAN_FIGHT.punchElbow.toFixed(3)}, reach), fight);
          // pet: the petting arm takes the solved shoulder angle and the pet's elbow by the reach share, and turns about
          // its shoulder's vertical by the sweep angle
          float pet = petReach * step(0.5, ${HUMAN_PET.arm.toFixed(1)} * rig.z);
          a1 = mix(a1, ${HUMAN_PET.shoulder[0].toFixed(3)} + ${(HUMAN_PET.shoulder[1] - HUMAN_PET.shoulder[0]).toFixed(3)} * mod(floor(petW / 256.0), 256.0) / 255.0, pet);
          a2 = mix(a2, ${HUMAN_PET.elbow.toFixed(3)}, pet);
          armTurn = pet * (floor(petW / 65536.0) / 255.0 * ${(2 * HUMAN_PET.turnMax).toFixed(3)} - ${HUMAN_PET.turnMax.toFixed(3)});
          // gun (humanGunPack): the gun arm holds low ready, raised straight along the view pitch by the aim share; the other
          // arm joins it by the aim share, and both turn in so the hands meet (as humanGunHand)
          float gunHeld = step(iAct.w, -0.5) * upright;
          if (gunHeld > 0.0) {
            // humanGunPack's fields: aim, pitch, the move share, hold, and reloading (the move share is the reload's)
            float gv = -iAct.w - 1.0;
            float gunAim = mod(gv, ${GUN_PACK.pitch[0].toFixed(1)}) / ${GUN_PACK.aim[1].toFixed(1)};
            float gunPitch = mod(floor(gv / ${GUN_PACK.pitch[0].toFixed(1)}), ${(GUN_PACK.pitch[1] + 1).toFixed(1)}) / ${GUN_PACK.pitch[1].toFixed(1)} * ${Math.PI.toFixed(4)} - ${(Math.PI / 2).toFixed(4)};
            float gunMove = mod(floor(gv / ${GUN_PACK.move[0].toFixed(1)}), ${(GUN_PACK.move[1] + 1).toFixed(1)}) / ${GUN_PACK.move[1].toFixed(1)};
            float gunHold = mod(floor(gv / ${GUN_PACK.hold[0].toFixed(1)}), ${(GUN_PACK.hold[1] + 1).toFixed(1)}) / ${GUN_PACK.hold[1].toFixed(1)};
            float gunReloading = floor(gv / ${GUN_PACK.reloading[0].toFixed(1)});   // 1: the move share is the reload's, 0: the draw's reach
            float gunReach = gunMove * (1.0 - gunReloading);
            float reloadU = gunMove * gunReloading;   // 0 off a reload: its keys' ends, low ready and no support key
            float aimA1 = ${(-Math.PI / 2).toFixed(4)} - gunPitch - upperLean;   // straight along the view (gunAimShoulder)
            float gunSide = step(0.5, ${GUN_POSE.arm.toFixed(1)} * rig.z);   // 1 on the gun arm, 0 on the support arm
            // the gun arm: the reload's key (low ready off a reload) raised by the aim, pulled to the reach behind the back
            // by the reach (humanGunHand)
            float keyA1 = ${keyGlsl(GUN_RELOAD.gun, 1, 'reloadU')}, keyA2 = ${keyGlsl(GUN_RELOAD.gun, 2, 'reloadU')};
            float keyInward = ${keyGlsl(GUN_RELOAD.gun, 3, 'reloadU')};
            float readyA1 = mix(keyA1, aimA1, gunAim), readyA2 = keyA2 * (1.0 - gunAim);
            float gunA1 = mix(aimA1, mix(readyA1, ${GUN_DRAW.reach.shoulder.toFixed(3)}, gunReach), gunSide);
            float gunA2 = mix(0.0, mix(readyA2, ${GUN_DRAW.reach.elbow.toFixed(3)}, gunReach), gunSide);
            float w = gunHeld * gunHold * mix(gunAim, 1.0, gunSide);   // the gun arm by the hold, the support arm by the aim too
            a1 = mix(a1, gunA1, w);
            a2 = mix(a2, gunA2, w);
            float aimTurn = gunAim * gunHandTurn(rig.z, aimA1, iShape.x, mix(${GUN_POSE.twoHand.support.toFixed(3)}, ${GUN_POSE.twoHand.gun.toFixed(3)}, gunSide));
            float readyTurn = aimTurn + gunSide * rig.z * keyInward * (1.0 - gunAim);
            armTurn = gunHeld * gunHold * mix(readyTurn, rig.z * ${GUN_DRAW.reach.turn.toFixed(3)}, gunReach * gunSide);
            armOut = gunHeld * gunHold * gunReach * gunSide * rig.z * ${GUN_DRAW.reach.abduct.toFixed(3)};
            // RELOAD: the support arm takes its key by the key's weight (gunReloadPose, humanSupportHand)
            float supportW = gunHeld * gunHold * (1.0 - gunSide) * ${keyGlsl(GUN_RELOAD.support, 4, 'reloadU')};
            if (supportW > 0.0) {
              a1 = mix(a1, ${keyGlsl(GUN_RELOAD.support, 1, 'reloadU')}, supportW);
              a2 = mix(a2, ${keyGlsl(GUN_RELOAD.support, 2, 'reloadU')}, supportW);
              armTurn = mix(armTurn, rig.z * ${keyGlsl(GUN_RELOAD.support, 3, 'reloadU')}, supportW);
            }
          }
        }
        // depth 1 takes none of the middle joint's bend, depth 2 and deeper all of it, a seam ring between them its share
        // (HUMAN_JOINT_BLEND); seamShare is that share, 0 to 1, for a seam ring (depth 1 to 2) and 0 or 1 elsewhere
        float seamShare = clamp(rig.w - 1.0, 0.0, 1.0);
        a2 *= seamShare; a3 *= step(2.5, rig.w);
        vec2 q = p.yz;
        if (rig.w > 0.5) {
          q = vec2(pivot.z, 0.0) + humanTurn(q - vec2(pivot.z, 0.0), a3);
          q = vec2(pivot.y, 0.0) + humanTurn(q - vec2(pivot.y, 0.0), a2);
          q = vec2(pivot.x, 0.0) + humanTurn(q - vec2(pivot.x, 0.0), a1);
        }
        // an arm's raise out from the side (the draw) about its shoulder in the body's frontal plane, then its turn (the
        // pet's sweep, the two-hand aim, the draw), before the lean (as humanPetHand, humanGunHand)
        if (armOut != 0.0) {
          vec2 so = vec2(rig.z * ${HUMAN_RIG.shoulderX.toFixed(3)} * iShape.x, ${HUMAN_RIG.shoulder.toFixed(3)});
          p.yz = q;
          p.xy = so + humanTurn(p.xy - so, armOut);
          q = p.yz;
        }
        if (armTurn != 0.0) {
          vec2 sh = vec2(rig.z * ${HUMAN_RIG.shoulderX.toFixed(3)} * iShape.x, 0.0);
          p.yz = q;
          p.xz = sh + humanTurn(p.xz - sh, armTurn);
          q = p.yz;
        }
        float lean = (rig.x < 2.5 || abs(rig.y - 1.0) < 0.5) ? upperLean : (abs(rig.x - 3.0) < 0.5 ? bendLean : 0.0);
        // the waist seam ring (torso 2 and pelvis 3 share it, depth 1 to 2) takes seamShare of the way from the pelvis's lean
        // to the upper body's, so the waist stays closed when the torso leans over a pelvis that does not
        if (rig.w > 0.5 && rig.x > 1.5 && rig.x < 3.5) lean = mix(bendLean, upperLean, seamShare);
        q = vec2(${HUMAN_RIG.hip.toFixed(3)}, 0.0) + humanTurn(q - vec2(${HUMAN_RIG.hip.toFixed(3)}, 0.0), lean);
        p.yz = q;
        p.y -= ${HUMAN_LEG.toFixed(3)} * (1.0 - cos(sw * sin(t))) * ${HUMAN_BOB.toFixed(3)} + ${HUMAN_CROUCH_DROP.toFixed(3)} * crouch;   // as humanGaitTerms' drop
        n.yz = humanTurn(n.yz, a1 + a2 + a3);
        n.xy = humanTurn(n.xy, armOut);
        n.xz = humanTurn(n.xz, armTurn);
        n.yz = humanTurn(n.yz, lean);
        // knockdown: the body tips about its feet by down share x 90 degrees the way it was pushed (iDown.y, turned to
        // +z for the tip and back), raised by iDown.z so it lies on the ground instead of through it
        if (iDown.x > 0.0) {
          float tip = iDown.x * ${(Math.PI / 2).toFixed(4)};
          p.xz = humanTurn(p.xz, iDown.y); n.xz = humanTurn(n.xz, iDown.y);
          vec2 ly = humanTurn(vec2(p.y - ${HUMAN_RIG.foot.toFixed(3)}, p.z), tip);
          p.y = ${HUMAN_RIG.foot.toFixed(3)} + ly.x + iDown.z; p.z = ly.y;
          vec2 lyn = humanTurn(n.yz, tip); n.y = lyn.x; n.z = lyn.y;
          p.xz = humanTurn(p.xz, -iDown.y); n.xz = humanTurn(n.xz, -iDown.y);
        }
        // a ragdoll: its bones' pose, blended into the standing pose above by the rise share
        if (iDown.w > 0.5) {
          vec3 rp, rn;
          humanRagdollPose(restP, restN, rp, rn);
          p = mix(rp, p, iDown.z); n = normalize(mix(rn, n, iDown.z));
        }
        float cy = cos(iPose.w), sy = sin(iPose.w);
        p = vec3(p.x * cy + p.z * sy, p.y, p.z * cy - p.x * sy) * iGait.x + iPose.xyz;
        n = vec3(n.x * cy + n.z * sy, n.y, n.z * cy - n.x * sy);
      }
      #ifndef HUMAN_DEPTH
      varying vec2 vHumanUv;
      varying vec3 vHumanSkin, vHumanShirt, vHumanPants;
      vec3 humanColor(float c) { vec3 v = floor(c / vec3(65536.0, 256.0, 1.0)); v.yz -= v.xy * 256.0; return pow(v / 255.0, vec3(2.2)); }
      #endif
    `;
const HUMAN_VERTEX_MAIN = /* glsl */`
      vec3 objectNormal = vec3(normal);
      vec3 humanPos = vec3(position);
      humanPose(humanPos, objectNormal);
      float hLimb = floor(iLook.w / 64.0), hRest = iLook.w - hLimb * 64.0, hOutfit = floor(hRest / 8.0), hFace = hRest - hOutfit * 8.0;
      vec2 hTile = rig.x < 1.5 ? vec2(mod(hFace, 2.0) * ${HUMAN_FACE_TILE[0]}.0, floor(hFace / 2.0) * ${HUMAN_FACE_TILE[1]}.0)
        : (hOutfit < 1.5 ? vec2(${HUMAN_ATLAS / 2}.0, hOutfit * ${HUMAN_BODY_TILE[1]}.0)
          : vec2(mod(hOutfit, 2.0) * ${HUMAN_BODY_TILE[0]}.0, ${HUMAN_ATLAS / 2}.0 + floor(hOutfit / 2.0 - 1.0) * ${HUMAN_BODY_TILE[1]}.0));
      vHumanUv = (hTile + uv * (rig.x < 1.5 ? vec2(${HUMAN_FACE_TILE[0]}.0, ${HUMAN_FACE_TILE[1]}.0) : vec2(${HUMAN_BODY_TILE[0]}.0, ${HUMAN_BODY_TILE[1]}.0))) / ${HUMAN_ATLAS}.0;
      vHumanSkin = humanColor(iLook.x);
      vHumanShirt = humanColor(iLook.y);
      vHumanPants = humanColor(iLook.z);
    `;

// Lambert plus depth twin; people code sits before '#include <common>' for the minifier. paint and mask are uniform
// objects, so humanDetail can swap the atlas without a recompile.
function humanMaterials(paint, mask, ragdoll) {
  const lit = new THREE.MeshLambertMaterial();
  lit.onBeforeCompile = sh => {
    sh.uniforms.humanPaint = paint;
    sh.uniforms.humanMask = mask;
    sh.uniforms.humanRagdoll = { value: ragdoll };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', HUMAN_VERTEX_PARS + '\n#include <common>')
      .replace('#include <beginnormal_vertex>', HUMAN_VERTEX_MAIN)
      .replace('#include <begin_vertex>', 'vec3 transformed = humanPos;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `uniform sampler2D humanPaint, humanMask;
          varying vec2 vHumanUv;
          varying vec3 vHumanSkin, vHumanShirt, vHumanPants;
#include <common>`).replace('#include <map_fragment>', `
          vec3 hMask = texture2D(humanMask, vHumanUv).rgb;
          diffuseColor.rgb *= texture2D(humanPaint, vHumanUv).rgb * (vHumanSkin * hMask.r + vHumanShirt * hMask.g + vHumanPants * hMask.b
            + max(0.0, 1.0 - hMask.r - hMask.g - hMask.b));`);
  };
  lit.customProgramCacheKey = () => 'human-rig-lit';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => {
    sh.uniforms.humanRagdoll = { value: ragdoll };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#define HUMAN_DEPTH\n' + HUMAN_VERTEX_PARS + '\n#include <common>').replace('#include <begin_vertex>',
      'vec3 transformed = vec3(position); vec3 humanNormal = vec3(normal); humanPose(transformed, humanNormal);');
  };
  depth.customProgramCacheKey = () => 'human-rig-depth';
  return { lit, depth };
}

// Shared by billboard materials: card pose, frame and tints.
const BB_VERTEX_PARS = /* glsl */`
      attribute vec4 bPose;    // rig origin x, y, z, facing
      attribute vec4 bFrame;   // frame side and bottom (metres), look, pose
      attribute float bWidth;  // card width over the baked body's (humanCardWidth; 1 for animals)
      uniform vec2 bbGrid;     // atlas frames across and down
      varying vec2 vBbUv;
      #ifndef BB_DEPTH
      attribute vec4 bTint;    // packed sRGB: people skin, shirt, pants, hair; animals their coat
      varying vec3 vBbAxes;    // toward the baked view's eye (x, z), mirror sign: orients the frame's normals
      varying vec3 vBbTint0, vBbTint1, vBbTint2, vBbTint3;
      vec3 bbColor(float c) { vec3 v = floor(c / vec3(65536.0, 256.0, 1.0)); v.yz -= v.xy * 256.0; return pow(v / 255.0, vec3(2.2)); }
      #endif
    `;
// Sets bbPos (the facing card corner), bbAxis (body centre line) and bbToward.
const BB_VERTEX_MAIN = /* glsl */`
      // toward the viewer in xz: to a perspective eye, or back along an orthographic one (the sun's shadow camera)
      vec2 bbTo = isPerspectiveMatrix(projectionMatrix) ? cameraPosition.xz - bPose.xz : vec2(viewMatrix[0][2], viewMatrix[2][2]);
      float bbLen = length(bbTo);
      bbTo = bbLen > 1e-6 ? bbTo / bbLen : vec2(0.0, 1.0);
      float bbCos = cos(bPose.w), bbSin = sin(bPose.w);
      // the view in the body's frame (0 front, + its left) snapped to a baked one; right-hand views mirror a left-hand frame
      float bbDir = floor(atan(bbTo.x * bbCos - bbTo.y * bbSin, bbTo.x * bbSin + bbTo.y * bbCos) * ${(BB_DIRS / (2 * Math.PI)).toFixed(6)} + 0.5);
      float bbFlip = bbDir < -0.5 ? -1.0 : 1.0;
      // a mirror swaps the legs, so a walk frame shows half a cycle on
      float bbPose = bbFlip < 0.0 && bFrame.w > 0.5 ? 1.0 + floor(mod(bFrame.w + ${(BB_PHASES / 2 - 0.5).toFixed(1)}, ${BB_PHASES}.0)) : bFrame.w;
      float bbCell = bFrame.z * ${BB_BLOCK}.0 + abs(bbDir) * ${BB_POSES}.0 + bbPose;
      float bbRow = floor((bbCell + 0.5) / bbGrid.x);
      vBbUv = vec2(bbCell - bbRow * bbGrid.x + (bbFlip > 0.0 ? position.x : 1.0 - position.x), bbRow + position.y) / bbGrid;
      vec3 bbToward = vec3(bbTo.x, 0.0, bbTo.y);
      vec3 bbAxis = bPose.xyz + vec3(0.0, bFrame.y + position.y * bFrame.x, 0.0);
      vec3 bbPos = bbAxis + vec3(bbTo.y, 0.0, -bbTo.x) * ((position.x - 0.5) * bFrame.x * bWidth);
      #ifndef BB_DEPTH
      float bbView = bPose.w + bbDir * ${(2 * Math.PI / BB_DIRS).toFixed(6)};
      vBbAxes = vec3(sin(bbView), cos(bbView), bbFlip);
      vBbTint0 = bbColor(bTint.x); vBbTint1 = bbColor(bTint.y); vBbTint2 = bbColor(bTint.z); vBbTint3 = bbColor(bTint.w);
      #endif
    `;
// Bake output, coverage-weighted: mode 0 tint weights, 1 untinted colour and hair, 2 normal.
const BB_BAKE_OUT = /* glsl */`
      uniform int bakeMode;
      vec4 bakeOut(vec3 tints, vec3 fixedColor, float hairWeight, vec3 n) {
        if (bakeMode == 0) return vec4(sqrt(tints), 1.0);
        if (bakeMode == 1) return vec4(sqrt(fixedColor), sqrt(0.5 * hairWeight));
        return vec4(normalize(n) * 0.5 + 0.5, 1.0);
      }
    `;

// Lambert on atlas normals and tints, plus a depth twin cut to coverage.
function billboardMaterials(atlases, grid) {
  const lit = new THREE.MeshLambertMaterial();
  lit.shadowSide = THREE.DoubleSide;   // casting cards face the sun, so no face is culled
  lit.onBeforeCompile = sh => {
    sh.uniforms.bbAtlas0 = { value: atlases[0] };
    sh.uniforms.bbAtlas1 = { value: atlases[1] };
    sh.uniforms.bbAtlas2 = { value: atlases[2] };
    sh.uniforms.bbGrid = { value: grid };
    // shadows looked up on the centre line, so the card doesn't shadow itself
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', BB_VERTEX_PARS + '\n#include <common>')
      .replace('#include <beginnormal_vertex>', BB_VERTEX_MAIN + '\nvec3 objectNormal = bbToward;')
      .replace('#include <begin_vertex>', 'vec3 transformed = bbPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#ifdef USE_SHADOWMAP\nworldPosition = vec4(bbAxis, 1.0);\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `uniform sampler2D bbAtlas0, bbAtlas1, bbAtlas2;
          varying vec2 vBbUv;
          varying vec3 vBbAxes, vBbTint0, vBbTint1, vBbTint2, vBbTint3;
#include <common>`).replace('#include <map_fragment>', `
          vec4 bbCover = texture2D(bbAtlas0, vBbUv, ${BB_MIP_BIAS.toFixed(2)});
          if (bbCover.a < 0.5) discard;
          float bbInv = 1.0 / bbCover.a;
          vec3 bbW = bbCover.rgb * bbInv;
          vec4 bbFix = texture2D(bbAtlas1, vBbUv, ${BB_MIP_BIAS.toFixed(2)}) * bbInv;
          diffuseColor.rgb *= vBbTint0 * (bbW.r * bbW.r) + vBbTint1 * (bbW.g * bbW.g) + vBbTint2 * (bbW.b * bbW.b)
            + vBbTint3 * (2.0 * bbFix.a * bbFix.a) + bbFix.rgb * bbFix.rgb;`).replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          vec3 bbN = texture2D(bbAtlas2, vBbUv, ${BB_MIP_BIAS.toFixed(2)}).rgb * (2.0 * bbInv) - 1.0;
          bbN.x *= vBbAxes.z;
          normal = normalize((viewMatrix * vec4(vBbAxes.y * bbN.x + vBbAxes.x * bbN.z, bbN.y, vBbAxes.y * bbN.z - vBbAxes.x * bbN.x, 0.0)).xyz);`);
  };
  lit.customProgramCacheKey = () => 'npc-billboard-lit';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => {
    sh.uniforms.bbAtlas0 = { value: atlases[0] };
    sh.uniforms.bbGrid = { value: grid };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#define BB_DEPTH\n' + BB_VERTEX_PARS + '\n#include <common>')
      .replace('#include <begin_vertex>', BB_VERTEX_MAIN + '\nvec3 transformed = bbPos;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `uniform sampler2D bbAtlas0;
          varying vec2 vBbUv;
#include <common>`).replace('#include <map_fragment>', `if (texture2D(bbAtlas0, vBbUv, ${BB_MIP_BIAS.toFixed(2)}).a < 0.5) discard;`);
  };
  depth.customProgramCacheKey = () => 'npc-billboard-depth';
  return { lit, depth };
}

// RAGDOLLS (drawn): the sim's fall bodies (7b-sim.js FALLS) posed onto the meshes. A rising body blends back to its
// standing pose over the hold's last NPC_GETUP_S.
const ragdollRise = (a, now) => fightEase(fightClamp01(1 - (a.downUntil - now) / NPC_GETUP_S));

// BOX-RIG POSE (deer, coyotes): body, head and legs from a BoxFall's points (rear, front, top, 4 hips, 4 feet); the
// render rig (AnimalRenderer.ragdollRig) gives the head offset and leg half length.
class BoxRagdollPose {
  constructor() {
    this._c = new THREE.Vector3(); this._x = new THREE.Vector3(); this._y = new THREE.Vector3(); this._z = new THREE.Vector3();
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion();
    this._sp = new THREE.Vector3(); this._sq = new THREE.Quaternion(); this._ss = new THREE.Vector3(); this._scale = new THREE.Vector3();
  }

  // Body centre and axes from its three points.
  frame(body) {
    const c = this._c, y = this._y, z = this._z;
    body.at(0, this._v); body.at(1, this._w);
    c.addVectors(this._v, this._w).multiplyScalar(0.5);
    z.subVectors(this._w, this._v).normalize();
    body.at(2, y).sub(c);
    y.addScaledVector(z, -y.dot(z)).normalize();
    this._x.crossVectors(y, z);
  }

  // Write fall's body, head and legs at idx / aidx, blended toward standing by `toStand`.
  pose(fall, rig, im, idx, antlers, aidx, legNames, toStand) {
    const body = fall.body, kp = body.kp;
    this.frame(body);
    this._m.makeBasis(this._x, this._y, this._z);
    const bodyQ = this._q.setFromRotationMatrix(this._m), h = rig.head;
    const headPos = this._v.copy(this._c).addScaledVector(this._x, h.x * kp).addScaledVector(this._y, h.y * kp).addScaledVector(this._z, h.z * kp);
    this.write(im.body, idx, this._c, bodyQ, toStand, kp);
    this.write(im.head, idx, headPos, bodyQ, toStand, kp);
    if (antlers) this.write(antlers, aidx, headPos, bodyQ, toStand, kp);
    for (let l = 0; l < 4; l++) {
      const hip = body.at(3 + l, this._w), dir = body.at(7 + l, this._v).sub(hip).normalize();
      const legQ = this._q.setFromUnitVectors(RAG_DOWN, dir);
      this.write(im[legNames[l]], idx, hip.addScaledVector(dir, rig.limbHalf * kp), legQ, toStand, kp);
    }
  }

  // One instance at (p, q) and scale kp, blended by `toStand`.
  write(mesh, i, p, q, toStand, kp) {
    const m = this._m;
    if (toStand > 0) {
      mesh.getMatrixAt(i, m);
      m.decompose(this._sp, this._sq, this._ss);
      // standing transform moved toward the ragdoll's by the rise left
      p = this._sp.lerp(p, 1 - toStand);
      q = this._sq.slerp(q, 1 - toStand);
    }
    m.compose(p, q, this._scale.setScalar(kp));
    mesh.setMatrixAt(i, m);
  }
}
const RAG_DOWN = new THREE.Vector3(0, -1, 0);   // leg axis, hip to foot

// HUMAN POSE: a HumanFall's particles as bones, one texture row per drawn ragdoll.
class HumanRagdollPose {
  constructor() {
    this.local = Array.from({ length: 15 }, () => new THREE.Vector3());   // particles in rig units
    this._v = new THREE.Vector3(); this._d = new THREE.Vector3(); this._r = new THREE.Vector3();
    this._x = new THREE.Vector3(); this._y = new THREE.Vector3(); this._z = new THREE.Vector3();
    this._m = new THREE.Matrix4(); this._torso = new THREE.Quaternion(); this._inv = new THREE.Quaternion();
    this._q = new THREE.Quaternion(); this._limb = new THREE.Quaternion(); this._t = new THREE.Vector3();
  }

  // fall's bones into `data` at `row`, in rig units of the instance at (ox, oy, oz) facing `facing`: rotation then
  // translation, so p lands at R p + t.
  pose(fall, row, data, ox, oy, oz, facing) {
    const b = fall.body, rest = fall.rest, kp = b.kp, cy = Math.cos(facing), sy = Math.sin(facing), L = this.local;
    // world to rig units: undo the facing turn and scale
    for (let i = 0; i < 15; i++) {
      const w = b.at(i, this._v), dx = (w.x - ox) / kp, dy = (w.y - oy) / kp, dz = (w.z - oz) / kp;
      L[i].set(dx * cy - dz * sy, dy, dz * cy + dx * sy);
    }
    // torso frame: y pelvis to chest, x right to left shoulder, z forward
    const y = this._y.subVectors(L[1], L[0]).normalize();
    const x = this._x.subVectors(L[3], L[4]);
    x.addScaledVector(y, -x.dot(y)).normalize();
    const z = this._z.crossVectors(x, y);
    this._m.makeBasis(x, y, z);
    const torso = this._torso.setFromRotationMatrix(this._m), inv = this._inv.copy(torso).invert();
    let o = row * HUMAN_RAG_TEXELS * 4;
    for (let k = 0; k < HUMAN_RAG_BONES.length; k++, o += 8) {
      const [j, c] = HUMAN_RAG_BONES[k], q = this._q.copy(torso);
      if (k >= 2) {
        // a limb: the torso's turn, then rest direction to current direction
        const restDir = this._r.subVectors(rest[c], rest[j]).normalize();
        const nowDir = this._d.subVectors(L[c], L[j]).applyQuaternion(inv).normalize();
        q.multiply(this._limb.setFromUnitVectors(restDir, nowDir));
      }
      const t = this._t.copy(rest[j]).applyQuaternion(q).negate().add(L[j]);
      data[o] = q.x; data[o + 1] = q.y; data[o + 2] = q.z; data[o + 3] = q.w;
      data[o + 4] = t.x; data[o + 5] = t.y; data[o + 6] = t.z; data[o + 7] = 0;
    }
  }
}

// One step of a walking person's gait, { x, z, speed, phase, swing, run }, from the ground covered since the last one.
// stepS is the step in seconds (0 only records the place), legM hip to sole in metres, ease the speed's share of the way
// to its new value, and animShare the share of the ground covered that moves the legs.
export function stepGait(gait, x, z, stepS, legM, ease, animShare = 1) {
  const dx = x - gait.x, dz = z - gait.z;
  gait.x = x; gait.z = z;
  if (!stepS) return;
  const moved = Math.sqrt(dx * dx + dz * dz);
  if (!(moved < HUMAN_GAIT_JUMP)) return;   // first sight or teleport: hold the pose
  const d = moved * animShare;
  if (d === 0 && gait.speed < 1e-3) { gait.speed = gait.swing = gait.run = 0; return; }   // settled idle
  gait.speed += (d / stepS - gait.speed) * ease;
  const legsPerS = gait.speed / legM;
  const stride = Math.min(HUMAN_STRIDE_MAX, HUMAN_STRIDE_BASE + HUMAN_STRIDE_PER_V * legsPerS);
  const phase = gait.phase + TWO_PI * Math.min(d / (stride * legM), HUMAN_CADENCE_MAX * stepS);
  gait.phase = phase >= TWO_PI ? phase - TWO_PI : phase;
  gait.swing = Math.min(HUMAN_SWING_MAX, Math.asin(Math.min(1, stride / 4))) * Math.min(1, gait.speed / HUMAN_IDLE_SPEED);
  gait.run = Math.max(0, Math.min(1, (legsPerS - HUMAN_RUN_FROM) / HUMAN_RUN_FROM));
}

class AnimalRenderer {
  constructor() {
    this.MAX_INSTANCES = 12000;

    this.BOX_RIG_TYPES = ['deer', 'coyote'];   // box parts; people use this.human
    this.PART_NAMES = ['body', 'head', 'legFL', 'legFR', 'legBL', 'legBR'];
    this.LIMB_NAMES = ['legFL', 'legFR', 'legBL', 'legBR'];
    this.LIMB_SIGNS = [1, -1, -1, 1];

    const boxAt = (w, h, d, x, y, z, rx = 0, rz = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (rx) g.rotateX(rx);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      return g;
    };

    // DEER RIG: rig units, origin at body centre, head +z. Antlers: bucks only.
    const deerHead = mergeGeometries([
      boxAt(4.5, 8, 5, 0, 3.2, 1.5, 0.45),
      boxAt(5, 5, 7, 0, 7.8, 5),
      boxAt(3.4, 3.2, 4.5, 0, 6.9, 10),
      boxAt(0.9, 3.4, 2, 2.8, 11.2, 3, 0, -0.5),  // ears, tipped outward
      boxAt(0.9, 3.4, 2, -2.8, 11.2, 3, 0, 0.5)
    ], false);
    const deerBody = mergeGeometries([
      boxAt(10, 10, 26, 0, 0, 0),
      boxAt(3, 4.2, 1.8, 0, 3, -13.7, -0.45)
    ], false);
    const antlerSide = s => [
      boxAt(0.9, 4.5, 0.9, s * 2.1, 12.3, 3.6, 0, -s * 0.45),
      boxAt(0.8, 0.8, 5.5, s * 3.1, 14.4, 5.6),
      boxAt(0.7, 2.8, 0.7, s * 3.1, 16, 4.3),
      boxAt(0.7, 2.8, 0.7, s * 3.1, 16, 7.2)
    ];
    const deerAntlers = mergeGeometries([...antlerSide(1), ...antlerSide(-1)], false);

    // COYOTE RIG: rig units, origin at body centre, head +z.
    const coyoteHead = mergeGeometries([
      boxAt(3.6, 5, 3.6, 0, 1.8, 0.6, 0.6),
      boxAt(4.6, 4.2, 5, 0, 4.4, 3.6),
      boxAt(2.2, 2, 4.5, 0, 3.6, 7.8),
      boxAt(1.4, 3, 0.8, 1.5, 7.8, 3, 0, -0.2),
      boxAt(1.4, 3, 0.8, -1.5, 7.8, 3, 0, 0.2)
    ], false);
    const coyoteBody = mergeGeometries([
      boxAt(7, 7, 18, 0, 0, 0),
      boxAt(2.6, 2.6, 8, 0, -2, -12.3, -0.5)
    ], false);

    this.GEOMETRIES = {
      deer: {
        body: deerBody,
        head: deerHead,
        leg: new THREE.BoxGeometry(2.4, 13, 2.4)
      },
      // legs reach 11.5 below centre (SPECIES.coyote.lift)
      coyote: {
        body: coyoteBody,
        head: coyoteHead,
        leg: new THREE.BoxGeometry(1.8, 10, 1.8)
      }
    };

    this.MATERIALS = {
      deer: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: false }),
      coyote: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: false })
    };

    this.SEX_COLORS = {
      deer: { male: new THREE.Color(0x6f4a2a), female: new THREE.Color(0x93683f) },
      coyote: { male: new THREE.Color(0x8a7658), female: new THREE.Color(0xa38e6c) }
    };

    // Male-only parts, placed with the head.
    this.ANTLERS = {
      deer: { geom: deerAntlers, mat: new THREE.MeshStandardMaterial({ color: 0xcbb793 }) }
    };

    this.PART_OFFSETS = {
      coyote: {
        head: new THREE.Vector3(0, 2, 8.5),
        legFL: new THREE.Vector3(-2.2, -6.5, 6.5),
        legFR: new THREE.Vector3(2.2, -6.5, 6.5),
        legBL: new THREE.Vector3(-2.2, -6.5, -6.5),
        legBR: new THREE.Vector3(2.2, -6.5, -6.5),
      },
      deer: {
        head: new THREE.Vector3(0, 2.5, 11.5),
        legFL: new THREE.Vector3(-3.2, -8.5, 10),
        legFR: new THREE.Vector3(3.2, -8.5, 10),
        legBL: new THREE.Vector3(-3.2, -8.5, -10),
        legBR: new THREE.Vector3(3.2, -8.5, -10),
      },
    };

    this.PIVOT_OFFSETS = {
      coyote: {
        legFL: new THREE.Vector3(-2.2, -1.5, 6.5),
        legFR: new THREE.Vector3(2.2, -1.5, 6.5),
        legBL: new THREE.Vector3(-2.2, -1.5, -6.5),
        legBR: new THREE.Vector3(2.2, -1.5, -6.5),
      },
      deer: {
        legFL: new THREE.Vector3(-3.2, -2, 10),
        legFR: new THREE.Vector3(3.2, -2, 10),
        legBL: new THREE.Vector3(-3.2, -2, -10),
        legBR: new THREE.Vector3(3.2, -2, -10),
      },
    };

    this.LIMB_HALF = { deer: 6.5, coyote: 5 };
    this.WALK = { deer: 0.45, coyote: 0.55 };   // leg swing, radians
    this.LEG_LEN = { deer: 13, coyote: 10 };

    this.meshes = {};
    this.antlers = {};
    this.renderCache = { deer: null, coyote: null };

    // Rest bounds per box rig.
    this.REST_BOUNDS = {};
    for (const type of this.BOX_RIG_TYPES) {
      const box = new THREE.Box3(), part = new THREE.Box3(), g = this.GEOMETRIES[type], at = this.PART_OFFSETS[type];
      const add = (geo, offset) => {
        if (!geo.boundingBox) geo.computeBoundingBox();
        box.union(part.copy(geo.boundingBox).translate(offset));
      };
      add(g.body, new THREE.Vector3());
      add(g.head, at.head);
      for (const leg of this.LIMB_NAMES) add(g.leg, at[leg]);
      this.REST_BOUNDS[type] = box;
    }

    this._mat4 = new THREE.Matrix4();
    this._local = new THREE.Vector3();
    this._world = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._yAxis = new THREE.Vector3(0, 1, 0);
    this._scale = new THREE.Vector3(1, 1, 1);
    this._quatLeg = new THREE.Quaternion();
    this._quatFinal = new THREE.Quaternion();
    this._xAxis = new THREE.Vector3(1, 0, 0);
    this._pivot = new THREE.Vector3();
    this._root = new THREE.Vector3();
    this._quatBody = new THREE.Quaternion();
    this._quatTip = new THREE.Quaternion();
    this._quatHead = new THREE.Quaternion();
    this._zAxis = new THREE.Vector3(0, 0, 1);
    this._quatRoll = new THREE.Quaternion();
    this._fightPose = {};
    this.LIMB_FRONT = this.LIMB_NAMES.map(n => n[3] === 'F');   // front legs
    // RAGDOLLS DRAWN from the sim's falls: posers, and each drawn person's texture row with the pass that last drew it
    this._boxPose = new BoxRagdollPose();
    this._humanPose = new HumanRagdollPose();
    this._rowOf = new Map();       // person to { row, pass }
    this._ragdollRows = Array.from({ length: HUMAN_RAG_DRAWN }, (_, i) => i);   // free crowd ragdoll rows
    this._bodyFall = new HumanFall();   // the player's ragdoll (sim body, stepped here), last row
    this._bodyTicks = 0;      // tick the player's ragdoll last stepped to
    this._pass = 0;
    this._lists = [null, null];   // update's two passes: the animals, then the corpses
    // one update's state (beginPass), shared by the methods that write bodies
    this._draw = {
      deltaTime: 0, now: 0, inVr: false,
      planes: new Float64Array(24),   // the view's six planes, x, y, z and constant each
      people: 0, guns: 0, cards: 0,   // near people, their guns and billboards written so far
      looksFrom: 0, cardsFrom: 0,     // the first slot whose looks or card colours changed
      ragdollBones: false             // true once a person's ragdoll wrote bones
    };

    // per species: fixed tables plus per-pass counters
    this.passById = NPC_TYPES.map(type => ({
      type, offsets: this.PART_OFFSETS[type], pivots: this.PIVOT_OFFSETS[type], colors: this.SEX_COLORS[type],
      walkSwing: this.WALK[type], legLen: this.LEG_LEN[type], limbHalf: this.LIMB_HALF[type],
      cardFrame: BB_FRAME[type], cardLooks: null, cardTints: null,   // billboard frame, look and coat tint by sex
      // fight move pivot: anchor joint or body centre
      fight: NPC_FIGHT_MOVES[type],
      fightAnchor: NPC_FIGHT_MOVES[type].anchor ? this.PIVOT_OFFSETS[type][NPC_FIGHT_MOVES[type].anchor] : null,
      // box rig knockdown drop; people lie down in their shader
      lieDrop: this.REST_BOUNDS[type] ? SPECIES[type].lift - Math.max(this.REST_BOUNDS[type].max.x, -this.REST_BOUNDS[type].min.x) : 0,
      // box rigs: ragdoll layout, its points also the sim's fall rig (fallRigs)
      ragRig: type === 'human' ? null : (fallRigs[type] = this.ragdollRig(type)),
      im: null, cache: null, antlers: null,
      idx: 0, billboarded: 0, aidx: 0, colorsDirty: false, full: false
    }));

    // PEOPLE: one instanced mesh nearer than perf.npcLodDist. HUMAN RAGDOLLS: one bone row per live ragdoll.
    const ragdoll = new THREE.DataTexture(new Float32Array(HUMAN_RAG_TEXELS * HUMAN_RAG_ROWS * 4), HUMAN_RAG_TEXELS, HUMAN_RAG_ROWS,
      THREE.RGBAFormat, THREE.FloatType);
    ragdoll.minFilter = ragdoll.magFilter = THREE.NearestFilter;
    ragdoll.generateMipmaps = false;
    ragdoll.needsUpdate = true;
    const rest = buildHumanGeometry(), atlas = paintHumanAtlas();
    // the atlas the lit material reads (humanDetail swaps it); the billboard bake keeps scale 1's
    const paintU = { value: atlas.paint }, maskU = { value: atlas.mask };
    const mats = humanMaterials(paintU, maskU, ragdoll);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(rest.index);
    for (const k in rest.attributes) geometry.setAttribute(k, rest.attributes[k]);
    const perInstance = name => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(this.MAX_INSTANCES * 4), 4);
      attr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attr);
      return attr;
    };
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, mats.lit);
    mesh.customDepthMaterial = mats.depth;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.human = {
      rest, geometry, mesh,
      // DETAIL: plain and detailed rest and atlas (detailed built on first use), which is on, and every body geometry
      detail: { on: false, plain: { rest, paint: atlas.paint, mask: atlas.mask }, detailed: null, paintU, maskU, bodies: [geometry] },
      pose: perInstance('iPose'),   // rig origin and facing
      gait: perInstance('iGait'),   // kp, phase, swing, run share
      look: perInstance('iLook'),   // skin, shirt, pants, face/outfit/build code
      act: perInstance('iAct'),     // fight pose
      shape: perInstance('iShape'), // torso widths (girth in iLook)
      down: perInstance('iDown'),   // knockdown pose or ragdoll row and rise
      ragdoll,                      // ragdoll bones by row
      // rest half-depth and half-width a lying body is raised by
      lieHalf: (() => {
        if (!rest.boundingBox) rest.computeBoundingBox();
        const b = rest.boundingBox;
        return { depth: Math.max(b.max.z, -b.min.z), width: Math.max(b.max.x, -b.min.x) };
      })(),
      lookOwner: new Array(this.MAX_INSTANCES).fill(null),  // who each slot was written for
      lookZombie: new Uint8Array(this.MAX_INSTANCES)        // 1: the slot was written for a zombie (a turn redraws the skin)
    };

    // ARMED PEOPLE (RULE_PEOPLE): a Glock (buildGunMesh) in each near armed person's gun hand, one instance each
    const gun = buildGunMesh();
    this.npcGuns = new THREE.InstancedMesh(gun.geometry, gun.material, this.MAX_INSTANCES);
    this.npcGuns.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.npcGuns.castShadow = true;
    this.npcGuns.frustumCulled = false;
    this.npcGuns.count = 0;
    this._gun = {   // placeNpcGun's scratch: gait and act copies, gait terms, hand, and the matrix's parts
      gait: new Float32Array(4), act: new Float32Array(4), terms: {}, hand: {},
      m: new THREE.Matrix4(), q: new THREE.Quaternion(), barrel: new THREE.Quaternion(),
      p: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1)
    };

    // FAR BILLBOARDS: looks in atlas order, people by outfit and sex, then each box rig's
    const looks = [];
    for (let outfit = 0; outfit < HUMAN_OUTFITS; outfit++) for (let female = 0; female < 2; female++) looks.push({ type: 'human', outfit, female: female === 1 });
    for (const type of this.BOX_RIG_TYPES) {
      const p = this.passById[NPC_TYPE_IDS[type]], c = this.SEX_COLORS[type];
      p.cardLooks = { female: looks.length, male: looks.length };
      looks.push({ type, male: false });
      if (this.ANTLERS[type]) { p.cardLooks.male = looks.length; looks.push({ type, male: true }); }
      p.cardTints = { female: c.female.getHex(), male: c.male.getHex() };
    }
    const grid = new THREE.Vector2(Math.floor(2048 / BB_CELL), 0);
    grid.y = Math.ceil(looks.length * BB_BLOCK / grid.x);
    const atlases = this.bakeBillboards(looks, grid, rest, atlas.paint, atlas.mask);
    // a restored WebGL context has empty targets: redraw the frames
    renderer.domElement.addEventListener('webglcontextrestored', () => this.bakeBillboards(looks, grid, rest, atlas.paint, atlas.mask, atlases));
    const cardMats = billboardMaterials(atlases.map(t => t.texture), grid);
    const cards = new THREE.InstancedBufferGeometry();
    cards.setIndex([0, 1, 2, 0, 2, 3]);
    cards.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));   // x right, y up
    const cardMax = this.MAX_INSTANCES * NPC_TYPE_COUNT;
    const perCard = (name, size = 4) => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(cardMax * size), size);
      attr.setUsage(THREE.DynamicDrawUsage);
      cards.setAttribute(name, attr);
      return attr;
    };
    cards.instanceCount = 0;
    const cardMesh = new THREE.Mesh(cards, cardMats.lit);
    cardMesh.customDepthMaterial = cardMats.depth;
    cardMesh.castShadow = cardMesh.receiveShadow = true;
    cardMesh.frustumCulled = false;
    cardMesh.visible = false;
    this.billboards = {
      geometry: cards, mesh: cardMesh, max: cardMax,
      pose: perCard('bPose'),     // rig origin and facing
      frame: perCard('bFrame'),   // frame side and bottom, look, pose
      tint: perCard('bTint'),     // tints
      width: perCard('bWidth', 1),   // card width (humanCardWidth)
      cardOwner: new Array(cardMax).fill(null),  // who each slot was written for
      cardZombie: new Uint8Array(cardMax)        // 1: the slot was written for a zombie (a turn redraws the skin)
    };
  }

  // Draw every billboard frame with the real rigs into three atlas targets.
  bakeBillboards(looks, grid, rest, paint, mask, atlases = null) {
    const W = grid.x * BB_CELL, H = grid.y * BB_CELL;
    const bakeScene = new THREE.Scene(), cam = new THREE.OrthographicCamera(0, grid.x, grid.y, 0, -10, 10);
    const mode = { value: 0 }, trash = [];
    // a frame's atlas cell and scale
    const place = (cell, type) => {
      const [side, bottom] = BB_FRAME[type];
      return [cell % grid.x + 0.5, Math.floor(cell / grid.x) - bottom / side, 1 / side];
    };
    const phase = q => (q - 1) * 2 * Math.PI / BB_PHASES;   // walk pose's gait phase
    const turn = d => -d * 2 * Math.PI / BB_DIRS;            // facing that shows view d

    // people: the lit rig, one instance per frame
    const people = looks.flatMap((l, i) => l.type === 'human' ? [i] : []);
    const hg = new THREE.InstancedBufferGeometry().copy(rest);
    const n = people.length * BB_BLOCK;
    // every attribute, zero unless written
    const inst = Object.fromEntries(HUMAN_INSTANCE_ATTRS.map(name => [name, new Float32Array(n * 4)]));
    const { iPose, iGait, iLook, iShape } = inst;
    let j = 0;
    for (const li of people) {
      const L = averageHumanLook(looks[li].female, looks[li].outfit, BB_FACE_VARIANT);
      // at the mean body, so cards widen from the base build
      for (let d = 0; d < BB_BAKED_DIRS; d++) for (let q = 0; q < BB_POSES; q++, j += 4) {
        const [x, y, k] = place(li * BB_BLOCK + d * BB_POSES + q, 'human');
        iPose.set([x, y, 0, turn(d)], j);
        iGait.set([k, q ? phase(q) : 0, q ? BB_HUMAN_SWING : 0, 0], j);
        writeHumanLook(L, iLook, iShape, j);
        iLook[j] = HUMAN_HAIR[+L.female][BB_FACE_VARIANT];   // hair colour rides in the skin slot
      }
    }
    for (const name of HUMAN_INSTANCE_ATTRS) hg.setAttribute(name, new THREE.InstancedBufferAttribute(inst[name], 4));
    hg.instanceCount = n;
    const humanBake = new THREE.ShaderMaterial({
      uniforms: { humanPaint: { value: paint }, humanMask: { value: mask }, bakeMode: mode },
      vertexShader: HUMAN_VERTEX_PARS + `
            varying vec3 vBakeNormal;
            void main() {
              ${HUMAN_VERTEX_MAIN}
              vBakeNormal = objectNormal;
              gl_Position = projectionMatrix * viewMatrix * vec4(humanPos, 1.0);
            }`,
      fragmentShader: `uniform sampler2D humanPaint, humanMask;
            varying vec2 vHumanUv;
            varying vec3 vHumanSkin, vBakeNormal;
            ${BB_BAKE_OUT}
            void main() {
              vec3 paint = texture2D(humanPaint, vHumanUv).rgb;
              vec4 mask = texture2D(humanMask, vHumanUv);
              float grey = dot(paint, vec3(0.2126, 0.7152, 0.0722));
              float hairWeight = mask.a * grey / max(dot(vHumanSkin, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
              gl_FragColor = bakeOut(grey * mask.rgb, paint * max(0.0, 1.0 - mask.r - mask.g - mask.b - mask.a), hairWeight, vBakeNormal);
            }`
    });
    const hm = new THREE.Mesh(hg, humanBake);
    hm.frustumCulled = false;
    bakeScene.add(hm);
    trash.push(hg, humanBake);

    // animals: near rigs' posing, one instance per frame; antlers in bucks'
    const boxBake = (tinted, fixedColor) => {
      const m = new THREE.ShaderMaterial({
        uniforms: { bakeMode: mode, bakeTinted: { value: tinted }, bakeFixed: { value: fixedColor } },
        vertexShader: `varying vec3 vBakeNormal;
              void main() {
                vBakeNormal = (instanceMatrix * vec4(normal, 0.0)).xyz;
                gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
              }`,
        fragmentShader: `uniform float bakeTinted;
              uniform vec3 bakeFixed;
              varying vec3 vBakeNormal;
              ${BB_BAKE_OUT}
              void main() { gl_FragColor = bakeOut(vec3(bakeTinted, 0.0, 0.0), bakeFixed * (1.0 - bakeTinted), 0.0, vBakeNormal); }`
      });
      trash.push(m);
      return m;
    };
    const coat = boxBake(1, new THREE.Color(0x000000));   // coat colour is each body's tint
    for (const type of this.BOX_RIG_TYPES) {
      const p = this.passById[NPC_TYPE_IDS[type]], g = this.GEOMETRIES[type], ant = this.ANTLERS[type];
      const own = looks.flatMap((l, i) => l.type === type ? [i] : []), count = own.length * BB_BLOCK;
      const parts = {};
      for (const name of this.PART_NAMES) parts[name] = new THREE.InstancedMesh(name === 'body' ? g.body : name === 'head' ? g.head : g.leg, coat, count);
      const antlers = ant ? new THREE.InstancedMesh(ant.geom, boxBake(0, ant.mat.color), count) : null;
      let i = 0, ai = 0;
      for (const li of own) for (let d = 0; d < BB_BAKED_DIRS; d++) for (let q = 0; q < BB_POSES; q++, i++) {
        const [x, y, k] = place(li * BB_BLOCK + d * BB_POSES + q, type);
        const male = antlers !== null && looks[li].male;
        this._world.set(x, y, 0);
        this._quat.setFromAxisAngle(this._yAxis, turn(d));
        this.poseBoxRig(p, parts, i, male ? antlers : null, ai, k, q ? Math.sin(phase(q)) * p.walkSwing * 0.5 : 0);
        if (male) ai++;
      }
      for (const m of Object.values(parts)) m.count = i;
      if (antlers) antlers.count = ai;
      for (const m of antlers ? [...Object.values(parts), antlers] : Object.values(parts)) {
        m.frustumCulled = false;
        bakeScene.add(m);
        trash.push(m);
      }
    }

    // draw multisampled, then copy into the atlas, which builds mips
    const target = new THREE.WebGLRenderTarget(W, H, { samples: Math.min(4, renderer.capabilities.maxSamples || 0) });
    if (!atlases) atlases = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(W, H, {
      depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter
    }));
    const copy = new THREE.ShaderMaterial({
      uniforms: { src: { value: target.texture } },
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D src;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = texture2D(src, vUv); }',
      depthTest: false, depthWrite: false
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copy), copyScene = new THREE.Scene();
    quad.frustumCulled = false;
    copyScene.add(quad);
    trash.push(target, copy, quad.geometry);
    const prevTarget = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha(), prevAuto = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);
    for (let m = 0; m < atlases.length; m++) {
      mode.value = m;
      renderer.setRenderTarget(target);
      renderer.render(bakeScene, cam);
      renderer.setRenderTarget(atlases[m]);
      renderer.render(copyScene, cam);
    }
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    renderer.autoClear = prevAuto;
    for (const t of trash) t.dispose();
    return atlases;
  }

  // Near box rig: body, head, antlers, four legs; `move` tips, lifts and lunges the body.
  poseBoxRig(p, im, idx, antlers, aidx, kp, legH, move = null) {
    this._scale.set(kp, kp, kp);
    let bodyQ = this._quat, root = this._world, headQ = this._quat;
    if (move) {
      bodyQ = this._quatBody.multiplyQuaternions(this._quat, this._quatTip.setFromAxisAngle(this._xAxis, move.pitch));
      headQ = this._quatHead.multiplyQuaternions(bodyQ, this._quatTip.setFromAxisAngle(this._xAxis, move.head));
      // the root moves by rise and lunge, keeping the anchor joint in place
      let oy = move.rise, oz = move.lunge;
      const an = p.fightAnchor;
      if (an) {
        const c = Math.cos(move.pitch), s = Math.sin(move.pitch);
        oy += an.y - (an.y * c - an.z * s);
        oz += an.z - (an.y * s + an.z * c);
      }
      root = this._root.set(0, oy * kp, oz * kp).applyQuaternion(this._quat).add(this._world);
    }
    this._mat4.compose(root, bodyQ, this._scale);
    im.body.setMatrixAt(idx, this._mat4);

    this._local.copy(p.offsets.head);
    this._local.multiplyScalar(kp).applyQuaternion(bodyQ).add(root);
    this._mat4.compose(this._local, headQ, this._scale);
    im.head.setMatrixAt(idx, this._mat4);
    if (antlers) antlers.setMatrixAt(aidx, this._mat4);

    // diagonal legs swing opposite: one sin/cos pair per body
    const legS = Math.sin(legH), legC = Math.cos(legH);
    const legSign = this.LIMB_SIGNS;
    for (let pi = 0; pi < this.LIMB_NAMES.length; pi++) {
      const part = this.LIMB_NAMES[pi];
      if (move) {
        // key angles are from world down, so the body's tip comes off
        const half = ((this.LIMB_FRONT[pi] ? move.front : move.back) - move.pitch) / 2 + legSign[pi] * legH;
        this._quatLeg.set(Math.sin(half), 0, 0, Math.cos(half));
      } else this._quatLeg.set(legSign[pi] * legS, 0, 0, legC);
      this._quatFinal.multiplyQuaternions(bodyQ, this._quatLeg);

      this._pivot.copy(p.pivots[part]);
      this._pivot.multiplyScalar(kp).applyQuaternion(bodyQ).add(root);

      this._local.set(0, -p.limbHalf * kp, 0).applyQuaternion(this._quatFinal);
      this._local.add(this._pivot);

      this._mat4.compose(this._local, this._quatFinal, this._scale);
      im[part].setMatrixAt(idx, this._mat4);
    }
  }

  // DETAIL: the people rig's detailed (rounder, sharper) or plain rest geometry and atlas, on every body.
  humanDetail(on) {
    const D = this.human.detail;
    if (on === D.on) return;
    D.on = on;
    if (on && !D.detailed) {
      const a = paintHumanAtlas(DETAIL.people.atlas);
      D.detailed = { rest: buildHumanGeometry(DETAIL.people.rings), paint: a.paint, mask: a.mask };
    }
    const use = on ? D.detailed : D.plain;
    D.paintU.value = use.paint;
    D.maskU.value = use.mask;
    for (const g of D.bodies) this.setHumanRest(g, use.rest);
  }

  // A body geometry (instanced) on the rest geometry `rest`; its instance attributes stay.
  setHumanRest(g, rest) {
    g.setIndex(rest.index);
    for (const k in rest.attributes) g.setAttribute(k, rest.attributes[k]);
  }

  // Another body geometry (the player's): takes the current rest and follows humanDetail from now on.
  addHumanBody(g) {
    const D = this.human.detail;
    this.setHumanRest(g, (D.on ? D.detailed : D.plain).rest);
    D.bodies.push(g);
  }

  // Rest bounds of a type's body (blob footprints).
  restBox(type) {
    if (type !== 'human') return this.REST_BOUNDS[type];
    const g = this.human.rest;
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox;
  }

  // Queue [lo, n) of an instanced attribute for upload.
  static queueUpload(attr, lo, n) {
    const per = attr.itemSize, pending = attr.updateRanges;
    let a = lo * per, b = n * per;
    for (let i = 0; i < pending.length; i++) {
      const r = pending[i];
      if (r.start < a) a = r.start;
      if (r.start + r.count > b) b = r.start + r.count;
    }
    attr.clearUpdateRanges();
    attr.addUpdateRange(a, b - a);
    attr.needsUpdate = true;
  }

  // An armed person's gun at its gun hand (humanGunHand from the gait drawn this pass, as gunView.place does the
  // player's), barrel along the forearm, turned and placed as the shader places the rig; written to npcGuns instance n.
  // Returns the next free instance.
  placeNpcGun(a, n, aim, kp, originY, gait, act, o) {
    const S = this._gun;
    for (let i = 0; i < 4; i++) { S.gait[i] = gait[o + i]; S.act[i] = act[o + i]; }
    const h = humanGunHand(aim, 0, 0, -1, humanGaitTerms(S.gait, S.act, S.terms), a.look.shape.shoulder, S.hand);
    S.barrel.setFromAxisAngle(this._xAxis, Math.atan2(Math.cos(h.angle), -Math.sin(h.angle)));
    S.q.setFromAxisAngle(this._yAxis, a.facingAngle).multiply(S.barrel);
    S.p.set(h.x * kp, h.y * kp, h.z * kp).applyAxisAngle(this._yAxis, a.facingAngle);
    S.p.x += a.position.x; S.p.y += originY; S.p.z += a.position.z;
    S.m.compose(S.p, S.q, S.one);
    this.npcGuns.setMatrixAt(n, S.m);
    return n + 1;
  }

  init() {
    const H = this.human;
    if (!H.mesh.parent) scene.add(H.mesh);
    if (!this.npcGuns.parent) scene.add(this.npcGuns);
    this.npcGuns.count = 0;
    H.lookOwner.fill(null);
    H.geometry.instanceCount = 0;
    H.mesh.visible = false;
    const B = this.billboards;
    if (!B.mesh.parent) scene.add(B.mesh);
    B.cardOwner.fill(null);
    B.geometry.instanceCount = 0;
    B.mesh.visible = false;
    for (const type of this.BOX_RIG_TYPES) {
      if (this.meshes[type]) {
        for (const part of Object.values(this.meshes[type])) { scene.remove(part); part.dispose(); }
      }
      if (this.antlers[type]) { scene.remove(this.antlers[type]); this.antlers[type].dispose(); }
      const geom = this.GEOMETRIES[type];
      const mat = this.MATERIALS[type];
      this.meshes[type] = {
        body: new THREE.InstancedMesh(geom.body, mat, this.MAX_INSTANCES),
        head: new THREE.InstancedMesh(geom.head, mat, this.MAX_INSTANCES),
        legFL: new THREE.InstancedMesh(geom.leg, mat, this.MAX_INSTANCES),
        legFR: new THREE.InstancedMesh(geometryView(geom.leg, 1), mat, this.MAX_INSTANCES),
        legBL: new THREE.InstancedMesh(geometryView(geom.leg, 2), mat, this.MAX_INSTANCES),
        legBR: new THREE.InstancedMesh(geometryView(geom.leg, 3), mat, this.MAX_INSTANCES),
      };
      for (const mesh of Object.values(this.meshes[type])) {
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
      const ant = this.ANTLERS[type];
      if (ant) {
        const mesh = new THREE.InstancedMesh(ant.geom, ant.mat, this.MAX_INSTANCES);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
        this.antlers[type] = mesh;
      }
    }
  }

  // A box rig's ragdoll layout in rig units: rest points, hips, head offset, leg length, ground radii.
  ragdollRig(type) {
    const body = this.GEOMETRIES[type].body, leg = this.GEOMETRIES[type].leg;
    if (!body.boundingBox) body.computeBoundingBox();
    if (!leg.boundingBox) leg.computeBoundingBox();
    const half = body.boundingBox.max, limbHalf = this.LIMB_HALF[type];
    const hips = this.LIMB_NAMES.map(n => this.PIVOT_OFFSETS[type][n]);
    const feet = hips.map(h => new THREE.Vector3(h.x, h.y - 2 * limbHalf, h.z));
    return {
      // particle order: rear, front, top, hips, feet
      points: [new THREE.Vector3(0, 0, -half.z), new THREE.Vector3(0, 0, half.z), new THREE.Vector3(0, half.y, 0), ...hips, ...feet],
      head: this.PART_OFFSETS[type].head, limbHalf,
      bodyR: Math.min(half.x, half.y), footR: leg.boundingBox.max.x
    };
  }

  // A person's ragdoll texture row while its sim fall is drawn, or -1: a free row is taken on the first drawn pass and
  // freed once the person is not drawn or its fall ends (end of update).
  rowFor(a) {
    let e = this._rowOf.get(a);
    if (!e) {
      if (this._ragdollRows.length === 0) return -1;   // all rows drawn: the lying pose
      e = { row: this._ragdollRows.pop(), pass: 0 };
      this._rowOf.set(a, e);
    }
    e.pass = this._pass;
    return e.row;
  }

  // THE PLAYER'S BODY: its knockdown by the crowd's rules, in the ragdoll texture's last row. The player's position is
  // the player's own (8j-player-step.js), so this body is stepped here and pulled toward the player's lying pose instead of placing it.
  bodyDown(a, now, kp, x, y, z, facing, ground, out) {
    const f = this._bodyFall, allowed = ecosystem.ragdolls, row = HUMAN_RAG_ROWS - 1;
    if (f.owner && (now >= a.downUntil || !allowed)) f.owner = null;
    if (!f.owner && allowed && a.isDown(now) && now - a.downAt <= NPC_FALL_S) {
      this._world.set(x, y, z);
      this._quat.setFromAxisAngle(this._yAxis, facing);
      f.start(a, this._world, this._quat, kp, ground);
      f.owner = a;
      this._bodyTicks = ecosystem.ticks;
    }
    if (!f.owner) { writeHumanDown(a, now, this.human.lieHalf, out, 0); return; }
    // one step per tick since the last frame, until the rise; the anchors pull toward the lying pose's, from the feet
    // along the push as far as the tip has gone
    const box = ecosystem.fallBox();
    for (; this._bodyTicks < ecosystem.ticks; this._bodyTicks++) if (now < a.downUntil - NPC_GETUP_S) {
      f.body.step(box);
      const reach = f.lieReach * Math.sin(downShare(a, now) * Math.PI / 2);
      f.body.pullToward(a.position.x + Math.sin(a.downYaw) * reach, a.position.z + Math.cos(a.downYaw) * reach, PLAYER_RAGDOLL_ANCHOR_PER_S);
    }
    out[0] = 0; out[1] = 0; out[2] = ragdollRise(a, now); out[3] = row + 1;
    this._humanPose.pose(f, row, this.human.ragdoll.image.data, x, y, z, facing);
    this.human.ragdoll.needsUpdate = true;
  }

  cacheFor(type, im) {
    let c = this.renderCache[type];
    if (!c || c.owner !== im) {
      c = { owner: im, list: Object.values(im), colKeys: [] };
      this.renderCache[type] = c;
    }
    return c;
  }

  // One pass over the animals, then the corpses (drawn near only, lying); each species keeps its own counters.
  update(animals, deltaTime, corpses = ecosystem.corpses) {
    updateNpcFrustum();
    this.beginPass(deltaTime);
    const d = this._draw, lod2 = perf.npcLodDist * perf.npcLodDist;
    const lists = this._lists;
    lists[0] = animals; lists[1] = corpses;
    for (let li = 0; li < lists.length; li++) for (const a of lists[li]) {
      const corpse = li === 1;   // true: a dead body from ecosystem.corpses; false: a live animal
      if (!corpse && !a.alive) continue;
      const human = a.typeId === HUMAN_TYPE_ID, p = this.passById[a.typeId];
      if (!this.hasRoom(p, human)) continue;

      // City: rigs scale by heightScale and growth (Animal.rigScale, the sim's falls use the same)
      const kp = a.rigScale();
      this.advanceGait(a, p, human, corpse, kp);   // before the cull, so off-screen bodies walk and are heard too
      if (!d.inVr && this.isCulled(a)) continue;

      const originY = a.originY();
      const ex = a.position.x - viewPos.x, ey = a.position.y - viewPos.y, ez = a.position.z - viewPos.z;
      const far = ex * ex + ey * ey + ez * ez > lod2;
      if (!far) {
        if (human) this.writePerson(a, corpse, kp, originY);
        else this.writeBoxRig(a, p, kp, originY);
      } else if (!corpse) this.writeBillboard(a, p, human, kp, originY);   // billboards have no lying frame
    }
    this.finishPeople();
    this.finishBillboards();
    this.freeRagdollRows();
    this.finishBoxRigs();
  }

  // A pass's counters, clock and frustum planes, back to their start.
  beginPass(deltaTime) {
    this._pass++;
    const d = this._draw, planes = npcFrustum.planes;
    d.deltaTime = deltaTime;
    d.now = ecosystem.time;
    d.inVr = renderer.xr.isPresenting;   // true: every body counts as on screen
    d.people = d.guns = d.cards = 0;
    d.looksFrom = this.MAX_INSTANCES;
    d.cardsFrom = this.billboards.max;
    d.ragdollBones = false;
    for (let i = 0; i < 6; i++) {
      const plane = planes[i], o = i * 4;
      d.planes[o] = plane.normal.x; d.planes[o + 1] = plane.normal.y; d.planes[o + 2] = plane.normal.z; d.planes[o + 3] = plane.constant;
    }
    for (const p of this.passById) {
      const im = this.meshes[p.type];
      p.im = im || null;
      p.idx = 0; p.billboarded = 0; p.aidx = 0;
      p.colorsDirty = false; p.full = false;
      if (!im) continue;
      p.cache = this.cacheFor(p.type, im);
      p.antlers = this.antlers[p.type];
    }
  }

  // Is there an instance left for one more body of this species?
  hasRoom(p, human) {
    if (human) return this._draw.people + p.billboarded < this.MAX_INSTANCES;
    if (p.im === null || p.full) return false;
    p.full = p.idx + p.billboarded >= this.MAX_INSTANCES;
    return !p.full;
  }

  // The leg swing's width, radians; a run gallops.
  swingOf(a, p) { return a.runs() ? GAIT_GALLOP_SWING : p.walkSwing; }

  // One step of a body's walk (render only), with its footstep sound (playback only).
  advanceGait(a, p, human, corpse, kp) {
    const { deltaTime, now } = this._draw;
    const phaseBefore = human ? a.gait.phase : a.animTime;
    if (human) stepGait(a.gait, a.position.x, a.position.z, deltaTime ? NPC_TICK_S : 0, HUMAN_LEG * kp, HUMAN_GAIT_EASE);
    else if (deltaTime && a.moving) {
      const v = a.stepLength() / NPC_TICK_S;
      const perCycle = 4 * p.legLen * kp * Math.sin(this.swingOf(a, p));
      const hz = Math.min(GAIT_MAX_HZ, v / perCycle) * GAIT_CADENCE_SCALE;
      a.animTime += deltaTime * hz * 2 * Math.PI;
    }
    const phase = human ? a.gait.phase : a.animTime;
    // a live, upright body whose legs passed a footfall this tick
    if (!corpse && footfallBetween(phaseBefore, phase) && !a.isDown(now)) {
      sound.emit('footstep', a.position.x, a.position.y, a.position.z, a);
    }
  }

  // Is a body wholly outside the view? npcOnScreen inlined, on a falling body's own bounds, else the sim position's.
  isCulled(a) {
    const planes = this._draw.planes, body = a.fall ? a.fall.body : null;
    const x = body ? body.boundX : a.position.x, y = body ? body.boundY : a.position.y, z = body ? body.boundZ : a.position.z;
    const outside = -(body ? body.boundR : NPC_BODY_R * a.heightScale);
    for (let o = 0; o < 24; o += 4) if (planes[o] * x + planes[o + 1] * y + planes[o + 2] * z + planes[o + 3] < outside) return true;
    return false;
  }

  // FAR: one billboard; frame picked here and in the shader
  writeBillboard(a, p, human, kp, originY) {
    const B = this.billboards, d = this._draw, n = d.cards++, o = n * 4;
    const pose = B.pose.array, frame = B.frame.array, tint = B.tint.array, width = B.width.array;
    pose[o] = a.position.x; pose[o + 1] = originY; pose[o + 2] = a.position.z; pose[o + 3] = a.facingAngle;
    frame[o] = p.cardFrame[0] * kp; frame[o + 1] = p.cardFrame[1] * kp;
    const L = a.look;   // null for species without looks
    if (human) {
      frame[o + 2] = L.outfit * 2 + (L.female ? 1 : 0);
      frame[o + 3] = a.gait.swing < BB_STAND_SWING ? 0 : 1 + Math.round(a.gait.phase * BB_PHASE_K) % BB_PHASES;
    } else {
      frame[o + 2] = p.cardLooks[a.sex];
      frame[o + 3] = a.moving ? 1 + ((Math.round(a.animTime * BB_PHASE_K) % BB_PHASES) + BB_PHASES) % BB_PHASES : 0;
    }
    p.billboarded++;
    if (B.cardOwner[n] === a && B.cardZombie[n] === +a.zombie) return;   // its colours are already in this slot
    B.cardOwner[n] = a; B.cardZombie[n] = +a.zombie;
    if (human) {
      tint[o] = skinOf(a); tint[o + 1] = L.shirt; tint[o + 2] = L.pants; tint[o + 3] = HUMAN_HAIR[+L.female][L.variant];
      width[n] = humanCardWidth(L);
    } else {
      tint[o] = p.cardTints[a.sex]; tint[o + 1] = tint[o + 2] = tint[o + 3] = 0;
      width[n] = 1;
    }
    d.cardsFrom = Math.min(d.cardsFrom, n);
  }

  // NEAR, a person: one instance of the people mesh.
  writePerson(a, corpse, kp, originY) {
    const H = this.human, d = this._draw, now = d.now, n = d.people++, o = n * 4;
    const pose = H.pose.array, gait = H.gait.array, act = H.act.array, down = H.down.array;
    pose[o] = a.position.x; pose[o + 1] = originY; pose[o + 2] = a.position.z; pose[o + 3] = a.facingAngle;
    gait[o] = kp; gait[o + 1] = a.gait.phase; gait[o + 2] = a.gait.swing; gait[o + 3] = a.gait.run;
    humanFightAct(a, now, act, o);
    // ARMED (RULE_PEOPLE): the gun arm's pose, raised to aim for aimHoldS after a shot, else low ready; the gun in the
    // hand while standing (a knocked-down body's arms leave the pose, so its gun is not drawn)
    if (a.gun !== null && !corpse) {
      const aim = now - a.lastShotAt < RULE_PEOPLE.aimHoldS ? 1 : 0;
      act[o + 3] = humanGunPack(aim, 0, 0, 1, -1);
      if (a.fall === null && downShare(a, now) === 0) d.guns = this.placeNpcGun(a, d.guns, aim, kp, originY, gait, act, o);
    }
    // knockdown: its sim fall in a ragdoll row and rise, else the lying pose
    const row = a.fall ? this.rowFor(a) : -1;   // -1: no fall, or every row taken
    if (row >= 0) {
      down[o] = 0; down[o + 1] = 0; down[o + 2] = ragdollRise(a, now); down[o + 3] = row + 1;
      this._humanPose.pose(a.fall, row, H.ragdoll.image.data, a.position.x, originY, a.position.z, a.facingAngle);
      d.ragdollBones = true;
    } else writeHumanDown(a, now, H.lieHalf, down, o);
    if (H.lookOwner[n] === a && H.lookZombie[n] === +a.zombie) return;   // its look is already in this slot
    H.lookOwner[n] = a; H.lookZombie[n] = +a.zombie;
    writeHumanLook(a.look, H.look.array, H.shape.array, o, skinOf(a));
    d.looksFrom = Math.min(d.looksFrom, n);
  }

  // NEAR, a box rig (deer, coyote): one instance of each of its parts.
  writeBoxRig(a, p, kp, originY) {
    const now = this._draw.now, im = p.im, idx = p.idx++, color = p.colors[a.sex];
    if (p.cache.colKeys[idx] !== color) {
      p.cache.colKeys[idx] = color;
      for (const part of this.PART_NAMES) im[part].setColorAt(idx, color);
      p.colorsDirty = true;
    }
    this._quat.setFromAxisAngle(this._yAxis, a.facingAngle);
    this._world.set(a.position.x, originY, a.position.z);
    const antlers = p.antlers && a.sex === 'male' ? p.antlers : null;
    // knockdown: its sim fall, else rolled onto the pushed side and dropped by lieDrop
    const rag = a.fall;
    const down = rag ? 0 : downShare(a, now);
    if (down > 0) {
      const side = Math.sin(a.downYaw - a.facingAngle) < 0 ? 1 : -1;   // roll up toward the push
      this._quat.multiply(this._quatRoll.setFromAxisAngle(this._zAxis, side * down * Math.PI / 2));
      this._world.y -= down * p.lieDrop * kp;
    }
    // a playing move takes over the legs; a downed body plays neither
    const played = a.playing ?? p.fight, u = (now - a.moveAt) / played.moveS;
    const knocked = rag !== null || down > 0;   // lying or ragdoll: no move or walk
    const move = !knocked && u >= 0 && u < 1 ? sampleFightKeys(played.keys, u, this._fightPose) : null;
    const legSwing = !move && !knocked && a.moving ? Math.sin(a.animTime) * this.swingOf(a, p) * 0.5 : 0;
    this.poseBoxRig(p, im, idx, antlers, p.aidx, kp, legSwing, move);
    // a ragdoll overwrites the standing pose, blending back over the rise
    if (rag) this._boxPose.pose(rag, p.ragRig, im, idx, antlers, p.aidx, this.LIMB_NAMES, ragdollRise(a, now));
    if (antlers) p.aidx++;
  }

  // The people mesh, their guns and ragdoll bones: instance counts and uploads.
  finishPeople() {
    const H = this.human, d = this._draw, n = d.people;
    H.geometry.instanceCount = n;
    H.mesh.visible = n > 0;
    this.npcGuns.count = d.guns;
    if (d.guns > 0) AnimalRenderer.queueUpload(this.npcGuns.instanceMatrix, 0, d.guns);
    if (n === 0) return;
    for (const attribute of [H.pose, H.gait, H.act, H.down]) AnimalRenderer.queueUpload(attribute, 0, n);
    if (d.ragdollBones) H.ragdoll.needsUpdate = true;
    if (d.looksFrom < n) for (const attribute of [H.look, H.shape]) AnimalRenderer.queueUpload(attribute, d.looksFrom, n);
  }

  finishBillboards() {
    const B = this.billboards, d = this._draw, n = d.cards;
    B.geometry.instanceCount = n;
    B.mesh.visible = n > 0;
    if (n === 0) return;
    for (const attribute of [B.pose, B.frame]) AnimalRenderer.queueUpload(attribute, 0, n);
    if (d.cardsFrom < n) for (const attribute of [B.tint, B.width]) AnimalRenderer.queueUpload(attribute, d.cardsFrom, n);
  }

  // Ragdoll rows of people not drawn this pass, or whose fall ended, free up.
  freeRagdollRows() {
    for (const [a, e] of this._rowOf) if (e.pass !== this._pass || !a.fall) { this._rowOf.delete(a); this._ragdollRows.push(e.row); }
  }

  finishBoxRigs() {
    for (const type of this.BOX_RIG_TYPES) {
      const p = this.passById[NPC_TYPE_IDS[type]];
      if (p.im === null) continue;
      for (const mesh of p.cache.list) {
        perf.instances(mesh, p.idx);
        if (p.colorsDirty) perf.instanceColors(mesh, p.idx);
      }
      if (p.antlers) perf.instances(p.antlers, p.aidx);
    }
  }
}

// Tinyverse's plant geometry (PLANT_LOOK), two crossed quads with `aV` 0 at the ground to 1 at the tip, the colour ramp in
// vertex colours, and every normal straight up so a quad lights the same from either side (Tinyverse lights its plants
// without normals).
function plantGeometry() {
  const L = PLANT_LOOK, w = L.halfWidth, h = L.height;
  const base = new THREE.Color().setRGB(...L.base, THREE.SRGBColorSpace);
  const top = new THREE.Color().setRGB(...L.top, THREE.SRGBColorSpace);
  const pos = [], nrm = [], v = [], col = [], idx = [];
  for (const [ox, oz] of [[0, w], [w, 0]]) {   // one quad along z, one along x
    const k = pos.length / 3;
    for (const [s, up] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      pos.push(s * ox, up * h, s * oz);
      nrm.push(0, 1, 0);
      v.push(up);
      const c = up ? top : base;
      col.push(c.r, c.g, c.b);
    }
    idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aV', new THREE.Float32BufferAttribute(v, 1));
  g.setIndex(idx);
  return g;
}

// Tinyverse's sway on a lit material. The tip moves by sin(time x swayRate + phase) x sway x aV, along x and half that
// along z, in the plant's own units, so a smaller plant sways less. The phase is hashed from the plant's position
// (Tinyverse draws a random one per plant).
function plantSway(material, time) {
  const L = PLANT_LOOK;
  material.onBeforeCompile = sh => {
    sh.uniforms.uPlantTime = time;
    sh.vertexShader = 'attribute float aV;\nuniform float uPlantTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
  float plantPhase = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
  float plantSwing = sin(uPlantTime * ${L.swayRate.toFixed(4)} + plantPhase) * ${L.sway.toFixed(4)} * aV;
  transformed.x += plantSwing;
  transformed.z += plantSwing * 0.5;`);
  };
  material.customProgramCacheKey = () => 'plantSway';
  return material;
}

class PlantRenderer {
  constructor() {
    this.MAX_INSTANCES = 15000;   // most plants drawn
    this.GEOMETRY = plantGeometry();
    this.time = { value: 0 };     // the sway's clock, sim seconds (update sets it)
    this.MATERIAL = plantSway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), this.time);
    // each cell holds its plant slots and one instanced mesh, grown as it fills
    this.cells = null;
    this.grid = null;
    this.count = 0;
    this.fresh = false;
    this.MAX_RUNS = 32;
    this._sortBuf = [];
    this._runs = [];
  }

  init(bounds) {
    this.disposeCells();
    const n = PLANT_GRID, w = (bounds.maxX - bounds.minX) / n, d = (bounds.maxZ - bounds.minZ) / n;
    this.grid = { n, x0: bounds.minX, z0: bounds.minZ, w, d };
    this.cells = [];
    for (let k = 0; k < n * n; k++) {
      this.cells.push({
        id: k, x0: bounds.minX + (k % n) * w, z0: bounds.minZ + Math.floor(k / n) * d,
        slots: [], count: 0, cap: 0, mesh: null, dirty: [], dirtyFlag: null, shown: -1,
        minY: Infinity, maxY: -Infinity, sphere: new THREE.Sphere(), sphereDirty: false
      });
    }
    this.count = 0;
    this.fresh = true;
  }

  disposeCells() {
    if (!this.cells) return;
    for (const c of this.cells) if (c.mesh) { scene.remove(c.mesh); c.mesh.dispose(); }
    this.cells = null;
  }

  cellAt(x, z) {
    const g = this.grid, n = g.n;
    const i = Math.min(n - 1, Math.max(0, Math.floor((x - g.x0) / g.w)));
    const j = Math.min(n - 1, Math.max(0, Math.floor((z - g.z0) / g.d)));
    return this.cells[j * n + i];
  }

  add(p) {
    if (p._slot >= 0 || !this.cells) return;
    if (this.count >= this.MAX_INSTANCES) { plantView.pending = true; return; }
    const c = this.cellAt(p.position.x, p.position.z), slot = c.count++;
    this.count++;
    c.slots[slot] = p;
    p._slot = slot;
    p._cell = c;
    const y = p.position.y;
    if (y < c.minY) { c.minY = y; c.sphereDirty = true; }
    if (y > c.maxY) { c.maxY = y; c.sphereDirty = true; }
    this.markDirty(c, slot);
  }

  remove(p) {
    const slot = p._slot;
    if (slot < 0) return;
    const c = p._cell, last = --c.count;
    this.count--;
    if (slot !== last) {
      const moved = c.slots[last];
      c.slots[slot] = moved;
      moved._slot = slot;
      this.markDirty(c, slot);
    }
    c.slots[last] = null;
    p._slot = -1;
    p._cell = null;
  }

  touch(p) {
    if (p._slot >= 0) this.markDirty(p._cell, p._slot);
  }

  // slots past the mesh need no mark
  markDirty(c, slot) {
    if (slot >= c.cap || c.dirtyFlag[slot]) return;
    c.dirtyFlag[slot] = 1;
    c.dirty.push(slot);
  }

  rebuild(plants) {
    if (!this.cells) return;
    for (const c of this.cells) {
      c.slots.length = 0;
      c.count = 0;
      c.dirty.length = 0;
      if (c.dirtyFlag) c.dirtyFlag.fill(0);
      c.shown = -1;
    }
    this.count = 0;
    for (const p of plants) {
      p._slot = -1;
      p._cell = null;
      if (p.alive) this.add(p);
    }
  }

  // A new mesh a quarter larger, every slot written; the old one freed.
  grow(c) {
    const cap = Math.ceil(c.count * 1.25 / 64) * 64, old = c.mesh;
    const mesh = c.mesh = new THREE.InstancedMesh(geometryView(this.GEOMETRY, c.id), this.MATERIAL, cap);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.boundingSphere = c.sphere;
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    if (old) { scene.remove(old); old.dispose(); }
    c.cap = cap;
    c.dirtyFlag = new Uint8Array(cap);
    c.dirty.length = 0;
    c.shown = -1;
    for (let s = 0; s < c.count; s++) this.writeSlot(c, s);
  }

  // The cell's padded bounds, a full-size plant's half width and sway past the cell's sides, its height above.
  placeSphere(c) {
    const L = PLANT_LOOK, U = NPC_UNIT * L.scale, g = this.grid, pad = (L.halfWidth + L.sway) * U;
    const x0 = c.x0 - pad, x1 = c.x0 + g.w + pad, z0 = c.z0 - pad, z1 = c.z0 + g.d + pad, y0 = c.minY, y1 = c.maxY + L.height * U;
    c.sphere.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    c.sphere.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2;
    c.sphereDirty = false;
  }

  // A plant at its ground point, scaled from Arena units to metres by PLANT_LOOK.scale and its health share.
  writeSlot(c, slot) {
    const p = c.slots[slot];
    if (!p) return;
    const hs = p.health / p.maxHealth * NPC_UNIT * PLANT_LOOK.scale;
    const arr = c.mesh.instanceMatrix.array, o = slot * 16;
    arr[o] = hs;
    arr[o + 5] = hs;
    arr[o + 10] = hs;
    arr[o + 12] = p.position.x;
    arr[o + 13] = p.position.y;
    arr[o + 14] = p.position.z;
    arr[o + 15] = 1;
  }

  update(plants) {
    if (!this.cells) return;
    this.time.value = ecosystem.time;
    if (this.fresh) {
      this.fresh = false;
      this.rebuild(plants);
    }
    for (const c of this.cells) {
      if (c.count > c.cap) this.grow(c);
      if (!c.mesh) continue;
      if (c.sphereDirty) this.placeSphere(c);
      const count = c.count;
      if (count !== c.shown) {
        c.shown = count;
        c.mesh.count = count;
        c.mesh.visible = count > 0;
      }
      const dirty = c.dirty;
      if (dirty.length === 0) continue;
      for (let i = 0; i < dirty.length; i++) {
        const slot = dirty[i];
        c.dirtyFlag[slot] = 0;
        if (slot < count) this.writeSlot(c, slot);
      }
      this.uploadDirty(c, dirty, count);
      dirty.length = 0;
    }
  }

  uploadDirty(c, dirty, count) {
    const sorted = this._sortBuf;
    sorted.length = 0;
    for (let i = 0; i < dirty.length; i++) {
      if (dirty[i] < count) sorted.push(dirty[i]);
    }
    if (sorted.length === 0) return;
    sorted.sort((a, b) => a - b);

    const runs = this._runs;
    runs.length = 0;
    let start = sorted[0], prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      const s = sorted[i];
      if (s <= prev + 1) { prev = s; continue; }
      runs.push(start, prev);
      start = s; prev = s;
    }
    runs.push(start, prev);

    const attr = c.mesh.instanceMatrix, per = 16;
    attr.clearUpdateRanges();
    if (runs.length / 2 > this.MAX_RUNS) {
      attr.addUpdateRange(runs[0] * per, (runs[runs.length - 1] - runs[0] + 1) * per);
    } else {
      for (let r = 0; r < runs.length; r += 2) {
        attr.addUpdateRange(runs[r] * per, (runs[r + 1] - runs[r] + 1) * per);
      }
    }
    attr.needsUpdate = true;
  }
}

// FOOD BOX VIEW: per-crate cull and instance writes; foodBoxes keeps the data, foodBoxMesh the mesh.
export const foodBoxView = {
  _now: [], _m: new THREE.Matrix4(),   // on-screen crates; scratch matrix

  // VIEW CULL as AnimalRenderer; rewritten only when visible crates change.
  render() {
    const mesh = foodBoxMesh.mesh;
    if (!mesh) return;
    const now = this._now, shown = foodBoxMesh.shown, r = FOOD_BOX_SIZE * 0.87;
    now.length = 0;
    for (const c of foodBoxes.list) if (npcOnScreen(c.position.x, c.position.y, c.position.z, r)) now.push(c.i);
    let same = !foodBoxes.dirty && now.length === shown.length;
    for (let i = 0; same && i < now.length; i++) same = now[i] === shown[i];
    if (same) return;
    for (let i = 0; i < now.length; i++) {
      const q = foodBoxes.list[now[i]].position;
      mesh.setMatrixAt(i, this._m.makeTranslation(q.x, q.y, q.z));
      shown[i] = now[i];
    }
    shown.length = now.length;
    mesh.count = now.length;
    mesh.instanceMatrix.needsUpdate = true;
    foodBoxes.dirty = false;
    invalidate();
  },
};
export const raysEl = document.getElementById('rays');
export const gfxEl = document.getElementById('gfx');
export const avgFpsEl = document.getElementById('avg-fps');

// TARGET SELECTION (drives the SINGLE vision rays).
class StatLabelSystem {
  constructor() {
    this.current = null;
    this.locked = null;
    this.rayVisMode = 'off';
    this._ray = new THREE.Ray();
    this._sphere = new THREE.Sphere();
    this._hitPt = new THREE.Vector3();
  }

  setRayVis(mode) {
    this.rayVisMode = mode;
    raysEl.textContent = `Vision rays: ${mode}`;
    visionRays.lines.visible = mode !== 'off';
  }

  toggleRayVis() {
    const modes = ['off', 'single', 'all'];
    this.setRayVis(modes[(modes.indexOf(this.rayVisMode) + 1) % modes.length]);
  }

  // Nearest animal the view ray crosses.
  pickTarget() {
    this._ray.origin.copy(viewPos);
    this._ray.direction.set(0, 0, -1).applyQuaternion(viewQuat).normalize();
    const r = 15 * NPC_UNIT * PLAYER_HS;
    let closest = null, closestDist = Infinity;
    for (const a of ecosystem.animals) {
      if (!a.alive) continue;
      this._sphere.set(a.position, r);
      if (!this._ray.intersectSphere(this._sphere, this._hitPt)) continue;
      const d = viewPos.distanceTo(this._hitPt);
      if (d < closestDist) { closest = a; closestDist = d; }
    }
    return closest;
  }

  updateTarget() {
    const target = this.rayVisMode === 'single' ? this.pickTarget() : null;
    this.current = target;
    if (this.current !== null && this.current !== this.locked) this.locked = this.current;
    if (this.locked && !this.locked.alive) this.locked = null;
    visionRays.lines.visible = this.rayVisMode !== 'off' && !!(this.current || this.locked || this.rayVisMode === 'all');
  }

  // a tap that is not a drag drops the selection
  reset() { this.locked = this.current = null; }   // teardownWorld's entry
  bind() {
    renderer.domElement.addEventListener('pointerup', e => {
      if (!this.locked || e.pointerType === 'mouse') return;
      if (renderInputs.pointerTaken(e.pointerId)) return;
      this.locked = null;
    });
    renderer.domElement.addEventListener('click', () => { if (renderInputs.locked()) this.locked = null; });
  }
}

// VISION RAYS: each ray-visible animal's vision cone.
class VisionRaySystem {
  constructor() {
    this.MAX = 1000;
    this.LEN_SCALE = 0.55;
    this.COLS = 10;

    const COLS = this.COLS;
    this.RIM = [];
    for (let j = 0; j < COLS; j++) this.RIM.push([-1 + (2 * j) / (COLS - 1), -1]);
    for (let j = COLS - 1; j >= 0; j--) this.RIM.push([-1 + (2 * j) / (COLS - 1), 1]);

    this.SPOKES = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]];
    this.SEGS = this.SPOKES.length + this.RIM.length;

    this.colors = [
      new THREE.Color(0xffffff),
      new THREE.Color(0x00ffff),
      new THREE.Color(0xff8800)
    ];

    this._d = new Float32Array(3);
    this._rimPts = new Float32Array(this.RIM.length * 3);
    this._list = [];

    this.positions = new Float32Array(this.MAX * this.SEGS * 2 * 3);
    this.colorArr = new Float32Array(this.MAX * this.SEGS * 2 * 3);

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colorArr, 3));
    this.geo.setDrawRange(0, 0);

    this.mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.55,
      depthTest: true,
    });

    this.lines = new THREE.LineSegments(this.geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lines.renderOrder = 2;
    scene.add(this.lines);

    this.FILL_VERTS = COLS * 2;
    this.FILL_TRIS = (COLS - 1) * 2;

    this.fillPos = new Float32Array(this.MAX * this.FILL_VERTS * 3);
    const fillIdx = new Uint32Array(this.MAX * this.FILL_TRIS * 3);
    let w = 0;
    for (let ai = 0; ai < this.MAX; ai++) {
      const bot = ai * this.FILL_VERTS;
      const top = bot + COLS;
      for (let j = 0; j < COLS - 1; j++) {
        fillIdx[w++] = bot + j; fillIdx[w++] = bot + j + 1; fillIdx[w++] = top + j + 1;
        fillIdx[w++] = bot + j; fillIdx[w++] = top + j + 1; fillIdx[w++] = top + j;
      }
    }

    this.fillGeo = new THREE.BufferGeometry();
    this.fillGeo.setAttribute('position', new THREE.BufferAttribute(this.fillPos, 3));
    this.fillGeo.setIndex(new THREE.BufferAttribute(fillIdx, 1));
    this.fillGeo.setDrawRange(0, 0);

    this.fillMat = new THREE.MeshBasicMaterial({
      color: 0xff8800,
      transparent: true,
      opacity: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.fill = new THREE.Mesh(this.fillGeo, this.fillMat);
    this.fill.frustumCulled = false;
    this.fill.visible = false;
    this.fill.renderOrder = 2;
    scene.add(this.fill);
  }

  _dir(base, fh, fv, yawFrac, pitchFrac, len) {
    const yaw = base + fh * yawFrac;
    const pitch = fv * pitchFrac;
    const cp = Math.cos(pitch);
    const d = this._d;
    d[0] = Math.sin(yaw) * cp * len;
    d[1] = Math.sin(pitch) * len;
    d[2] = Math.cos(yaw) * cp * len;
    return d;
  }

  _upload(attr, n) {
    if (n <= 0) return;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n);
    attr.needsUpdate = true;
  }

  update(animals) {
    this.fill.visible = this.lines.visible;
    if (!this.lines.visible) return;

    const pos = this.positions;
    const col = this.colorArr;
    const fpos = this.fillPos;
    const rim = this._rimPts;
    const target = labels.locked || labels.current;

    const rayAnimals = this._list;
    rayAnimals.length = 0;
    if (labels.rayVisMode === 'all') {
      for (const a of animals) {
        if (!a.alive) continue;
        rayAnimals.push(a);
        if (rayAnimals.length >= this.MAX) break;
      }
    } else if (target && target.alive) {
      rayAnimals.push(target);
    }

    const n = rayAnimals.length;
    const nSpokes = this.SPOKES.length;
    const nRim = this.RIM.length;
    const nCols = this.COLS;
    let vi = 0;
    let fi = 0;

    for (let ai = 0; ai < n; ai++) {
      const a = rayAnimals[ai];
      const ox = a.position.x;
      const oy = a.eyeY();
      const oz = a.position.z;
      const len = a.visionDistance * this.LEN_SCALE;
      const base = a.facingAngle;
      const fh = a.fovH, fv = a.fovV;

      for (let r = 0; r < nRim; r++) {
        const p = this.RIM[r];
        const d = this._dir(base, fh, fv, p[0], p[1], len);
        const o3 = r * 3;
        rim[o3] = ox + d[0];
        rim[o3 + 1] = oy + d[1];
        rim[o3 + 2] = oz + d[2];
      }

      for (let j = 0; j < nCols; j++) {
        const o3 = j * 3;
        fpos[fi] = rim[o3]; fpos[fi + 1] = rim[o3 + 1]; fpos[fi + 2] = rim[o3 + 2];
        fi += 3;
      }
      for (let j = 0; j < nCols; j++) {
        const o3 = (2 * nCols - 1 - j) * 3;
        fpos[fi] = rim[o3]; fpos[fi + 1] = rim[o3 + 1]; fpos[fi + 2] = rim[o3 + 2];
        fi += 3;
      }

      for (let s = 0; s < nSpokes; s++) {
        const sp = this.SPOKES[s];
        const d = this._dir(base, fh, fv, sp[0], sp[1], len);
        const c = this.colors[s === 0 ? 0 : 1];

        pos[vi] = ox; pos[vi + 1] = oy; pos[vi + 2] = oz;
        col[vi] = c.r; col[vi + 1] = c.g; col[vi + 2] = c.b;
        vi += 3;

        pos[vi] = ox + d[0]; pos[vi + 1] = oy + d[1]; pos[vi + 2] = oz + d[2];
        col[vi] = c.r; col[vi + 1] = c.g; col[vi + 2] = c.b;
        vi += 3;
      }

      const cr = this.colors[2];
      for (let r = 0; r < nRim; r++) {
        const o0 = r * 3;
        const o1 = ((r + 1) % nRim) * 3;

        pos[vi] = rim[o0]; pos[vi + 1] = rim[o0 + 1]; pos[vi + 2] = rim[o0 + 2];
        col[vi] = cr.r; col[vi + 1] = cr.g; col[vi + 2] = cr.b;
        vi += 3;

        pos[vi] = rim[o1]; pos[vi + 1] = rim[o1 + 1]; pos[vi + 2] = rim[o1 + 2];
        col[vi] = cr.r; col[vi + 1] = cr.g; col[vi + 2] = cr.b;
        vi += 3;
      }
    }

    this.geo.setDrawRange(0, n * this.SEGS * 2);
    this._upload(this.geo.attributes.position, vi);
    this._upload(this.geo.attributes.color, vi);

    this.fillGeo.setDrawRange(0, n * this.FILL_TRIS * 3);
    this._upload(this.fillGeo.attributes.position, fi);
  }
}

export const graphics = {
  level: savedGraphics() ?? 'high',   // one of GRAPHICS_LEVELS; High unless the player last chose another
  // the High path (MSAA, shadow maps, High's detail and update rates), which Ultra keeps
  get highOrUltra() { return this.level !== 'low'; },
  sunStepCos: 1,       // cos of the level's sunStepDeg: the sun turns past it before the maps redraw
  _nearBox: { target: new THREE.Vector3() },    // the near static map's view, filled by nearBox
  _worldBox: { target: new THREE.Vector3() },   // the world static map's view, filled by worldBox
  staticCentreY: 0,    // Ultra: the whole-world static map's centre height, the player's ground when it was taken
  staticCentreVersion: -1,   // providers.version when staticCentreY was taken (once per world's geometry)
  anchor: new THREE.Vector3(Infinity, 0, Infinity),
  sunDir: new THREE.Vector3(-0.5, 1, 0.4).normalize(),
  staticSunDir: new THREE.Vector3(),   // sunDir at the last sun or world redraw of every static map
  lastRefresh: -1e9,
  force: true,
  staticVersion: -1,   // providers.version when the static map was last drawn (the world's geometry then)
  // what the last map saw of the moving casters
  nearAnimals: -1,
  _casterSnaps: [],   // one per renderInputs.casters entry, made on first use, compared exactly
  _aim: new THREE.Vector3(),

  onApply: null,   // 9-main's hook after every apply (marks the intro card's Quality row)

  shadowsOn() { return SHADOWS_ENABLED && SHADOW_BY_LEVEL[this.level].maps && !!providers.active && providers.active.shadows; },

  apply() {
    const on = this.shadowsOn(), high = this.highOrUltra, S = SHADOW_BY_LEVEL[this.level];
    gfxEl.textContent = `Graphics: ${this.level}`;
    // DETAIL for this quality: surface detail shaders read detailOn; the people rig swaps geometry and atlas
    const detail = DETAIL.on[this.level];
    detailOn.value = detail ? 1 : 0;
    animalRenderer.humanDetail(detail);
    const pr = Math.min(devicePixelRatio, high ? 2 : LOW_PIXEL_RATIO);
    if (renderer.getPixelRatio() !== pr) renderer.setPixelRatio(pr);
    if (!high) msaa.dispose();
    perf.lowPower = !high;
    perf.npcLodDist = high ? HIGH_NPC_LOD_DIST : LOW_NPC_LOD_DIST;
    perf.farStatDist = high ? HIGH_FAR_STAT_DIST : LOW_FAR_STAT_DIST;
    this.applyView();
    sunShade.uniforms.uHorizonSoft.value = S.hillSoftness;
    if (S.maps) {
      sunShade.setMoverMap(S);
      this.sunStepCos = Math.cos(S.sunStepDeg * Math.PI / 180);
    }
    if (renderer.shadowMap.enabled !== on) {
      renderer.shadowMap.enabled = on;
      scene.traverse(o => { if (o.material) { for (const m of [].concat(o.material)) m.needsUpdate = true; } });
    }
    sun.castShadow = on;
    if (!on) sunShade.staticOff();
    else if (!S.worldMapMax) sunShade.staticOff('world');
    this.force = true;
    this.placeSun();
    invalidate();
    if (this.onApply) this.onApply();
  },

  // VIEW: the camera's near and far planes and the haze, for this level and the View chip's mode. A null far reaches the
  // loaded world's far corners (High's far plane before any world is loaded). The Global view (GLOBAL_VIEW) reaches the
  // far side of the world from its farthest zoom, with its own near plane and no haze.
  applyView() {
    const V = VIEW_BY_LEVEL[this.level], global = renderInputs.globalView();
    const b = providers.active && providers.active.bounds;
    const diagonal = b ? Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) : 0;   // 0 before any world is loaded
    const levelFar = V.far ?? (b ? diagonal + V.farMargin : VIEW_BY_LEVEL.high.far);
    const far = global ? Math.max(levelFar, diagonal / 2 * (GLOBAL_VIEW.maxShare + 1)) : levelFar;
    const near = global ? GLOBAL_VIEW.near : CAMERA_NEAR;
    if (camera.far !== far || camera.near !== near) { camera.far = far; camera.near = near; camera.updateProjectionMatrix(); }
    // the fog's ramp to full ends at the far plane; with haze off, neither it nor Tinyworld's haze applies
    scene.fog.near = far * FOG_EDGE[0];
    scene.fog.far = far * FOG_EDGE[1];
    hazeOff.value = V.haze && !global ? 0 : 1;
    invalidate();
  },

  // Set a level (one of GRAPHICS_LEVELS) without saving (AUTO GRAPHICS); choose and toggle save.
  set(level) {
    if (level === this.level) return;
    this.level = level;
    // average fps per quality setting
    avgFps.reset();
    this.apply();
  },

  // Set a level and save it as the next load's setting.
  choose(level) {
    this.set(level);
    try { localStorage.setItem(GRAPHICS_KEY, this.level); } catch (e) { }
  },

  // The next level in GRAPHICS_LEVELS, round to the first after the last.
  toggle() { this.choose(GRAPHICS_LEVELS[(GRAPHICS_LEVELS.indexOf(this.level) + 1) % GRAPHICS_LEVELS.length]); },

  // Keep the light's direction, aimed so the box sits around and ahead of the player, snapped to the movers' map's
  // whole texels (snapToTexels) so its static-looking edges hold still as the box moves.
  placeSun() {
    const a = Number.isFinite(this.anchor.x) ? this.anchor : this.anchor.set(0, 0, 0);
    const texelM = 2 * sun.shadow.camera.right / sun.shadow.mapSize.x;
    snapToTexels(sun.target.position.copy(a), this.sunDir, texelM);
    sun.target.updateMatrixWorld();
    sun.position.copy(sun.target.position).addScaledVector(this.sunDir, SUN_DIST);
  },

  // Redraw once the sun has moved the level's sunStepDeg (at 0, on any turn).
  sunTurned() {
    if (this.sunDir.dot(this.staticSunDir) < this.sunStepCos) this.force = true;
  },

  // How far from `centre` the farthest static caster can be, the distance to the loaded world's farthest corner with
  // staticHeightM above or below. A static map's camera placed this far toward the sun holds every caster that can
  // shade its box, at any sun direction.
  staticReach(centre, S) {
    const b = providers.active.bounds;
    const farX = Math.max(centre.x - b.minX, b.maxX - centre.x), farZ = Math.max(centre.z - b.minZ, b.maxZ - centre.z);
    return Math.hypot(farX, farZ, S.staticHeightM);
  },

  // The near static map's view (sunShade.drawStatic) for a SHADOW_BY_LEVEL entry, the movers' box round the player.
  // Its camera reaches toward the sun as far as the world map's does (staticReach), so casters past SUN_DIST, such as
  // ridge trees up-sun of a slope, shade the box too. Past the box centre it reaches as far as the movers' map does.
  // Texel size is unchanged, only the depth range grows.
  nearBox(S) {
    const box = this._nearBox;
    box.sunDir = this.sunDir;
    box.size = Math.min(S.nearMapMax, renderer.capabilities.maxTextureSize);
    box.softness = S.softness;
    box.target.copy(this.anchor);
    box.half = S.boxHalf;
    const depthPastCentre = sun.shadow.camera.far - SUN_DIST;   // movers' map depth beyond its box centre
    box.distance = this.staticReach(box.target, S) + 1;
    box.near = 1;
    box.far = box.distance + depthPastCentre;
    return box;
  },

  // The world static map's view for a SHADOW_BY_LEVEL entry, over the whole loaded world from its centre. Every static
  // caster sits within staticReach of that centre (the world's half diagonal, with staticHeightM above and below), so a
  // view that wide from that far toward the sun holds them all at any sun direction. The centre's height is the
  // player's ground when the world's geometry was first drawn, then held for that world, since following the player
  // would shift the map by part of a texel each redraw.
  worldBox(S) {
    const box = this._worldBox, b = providers.active.bounds;
    box.sunDir = this.sunDir;
    box.size = Math.min(S.worldMapMax, renderer.capabilities.maxTextureSize);
    box.softness = S.softness;
    if (providers.version !== this.staticCentreVersion) {
      this.staticCentreY = renderInputs.player.pos.y - EYE_HEIGHT;
      this.staticCentreVersion = providers.version;
    }
    box.target.set((b.minX + b.maxX) / 2, this.staticCentreY, (b.minZ + b.maxZ) / 2);
    const reach = this.staticReach(box.target, S);
    box.half = reach;
    box.distance = reach + 1;
    box.near = 1;
    box.far = 2 * reach + 2;
    return box;
  },

  // Did an animal near the player move, or the count change? `record` stores the count.
  animalsChanged(record) {
    const player = renderInputs.player;
    const moverDist = SHADOW_BY_LEVEL[this.level].moverDist;
    const px = player.pos.x, pz = player.pos.z, r2 = moverDist * moverDist;
    let near = 0, moving = false;
    if (ecosystem.ready) for (const a of ecosystem.animals) {
      if (!a.alive) continue;
      const dx = a.position.x - px, dz = a.position.z - pz;
      if (dx * dx + dz * dz > r2) continue;
      near++;
      if (a.moving) moving = true;
    }
    const changed = moving || near !== this.nearAnimals;
    if (record) this.nearAnimals = near;
    return changed;
  },

  // Did any of renderInputs.casters (the cat, the player's body, the car) move or show? `record` stores them.
  castersChanged(record) {
    let changed = false;
    const movers = renderInputs.casters();
    for (let i = 0; i < movers.length; i++) {
      const o = movers[i], snap = this._casterSnaps[i] ??= new Float64Array(8).fill(NaN);
      const vis = o && o.visible ? 1 : 0;
      const p = o ? o.position : null, q = o ? o.quaternion : null;
      if (record) {
        snap[0] = vis;
        if (vis) { snap[1] = p.x; snap[2] = p.y; snap[3] = p.z; snap[4] = q.x; snap[5] = q.y; snap[6] = q.z; snap[7] = q.w; }
      } else if (snap[0] !== vis || (vis && (snap[1] !== p.x || snap[2] !== p.y || snap[3] !== p.z ||
        snap[4] !== q.x || snap[5] !== q.y || snap[6] !== q.z || snap[7] !== q.w))) changed = true;
    }
    return changed;
  },

  update(now) {
    if (!renderer.shadowMap.enabled) return;
    // sun down: no map; redraw when it returns
    if (sun.intensity <= 0) { this.force = true; return; }
    // box centre: SHADOW_AHEAD in front, at the feet
    const player = renderInputs.player;
    const aim = this._aim.set(player.pos.x - Math.sin(player.yaw) * SHADOW_AHEAD, player.pos.y - EYE_HEIGHT,
      player.pos.z - Math.cos(player.yaw) * SHADOW_AHEAD);
    const dx = aim.x - this.anchor.x, dz = aim.z - this.anchor.z;
    const moved = !(dx * dx + dz * dz <= SHADOW_FOLLOW_STEP * SHADOW_FOLLOW_STEP);
    const S = SHADOW_BY_LEVEL[this.level];
    // the static maps: when the sun turns (force) or the world's geometry changes, and the near one also when its box
    // moves with the player; the world one only where the level has it
    const sunOrWorld = this.force || providers.version !== this.staticVersion;
    const nearDue = sunOrWorld || moved, worldDue = sunOrWorld && S.worldMapMax > 0;
    // the movers' map: also when the cat and body move (every frame they do) and crowd animals (at most moverHz a second)
    const due = nearDue || this.castersChanged(false) ||
      (now - this.lastRefresh >= 1000 / S.moverHz && this.animalsChanged(false));
    if (!due) return;
    if (this.force || moved) {
      this.anchor.copy(aim);
      this.placeSun();
      sun.shadow.camera.updateProjectionMatrix();
    }
    sun.shadow.needsUpdate = true;
    // set here so the record is in the new map's space
    sun.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);
    if (nearDue) sunShade.drawStatic('near', this.nearBox(S));
    if (worldDue) sunShade.drawStatic('world', this.worldBox(S));
    this.staticVersion = providers.version;
    this.animalsChanged(true);
    this.castersChanged(true);
    // only a redraw of every static map resets the sun's turn, so mover-only and move-only redraws (every frame the
    // player or cat moves) can't keep the world map from ever catching up with the sun
    if (sunOrWorld) this.staticSunDir.copy(this.sunDir);
    this.lastRefresh = now;
    this.force = false;
  }
};

export const labels = new StatLabelSystem();
export const visionRays = new VisionRaySystem();

// TRACERS: each bullet in flight (ecosystem.projectiles) drawn as a TRACER_M streak behind it along its velocity.
class TracerRenderer {
  constructor() {
    this.positions = new Float32Array(BULLET_MAX * 2 * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setDrawRange(0, 0);
    this.lines = new THREE.LineSegments(this.geo, new THREE.LineBasicMaterial({ color: TRACER_COLOR, transparent: true, opacity: 0.8 }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  update(bullets) {
    const n = Math.min(bullets.length, BULLET_MAX), P = this.positions;
    for (let i = 0; i < n; i++) {
      const b = bullets[i], back = TRACER_M / (Math.hypot(b.vx, b.vy, b.vz) || 1);   // seconds of flight the streak spans
      const o = i * 6;
      P[o] = b.x - b.vx * back; P[o + 1] = b.y - b.vy * back; P[o + 2] = b.z - b.vz * back;
      P[o + 3] = b.x; P[o + 4] = b.y; P[o + 5] = b.z;
    }
    const attr = this.geo.attributes.position;
    if (n > 0) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * 6); attr.needsUpdate = true; }
    this.geo.setDrawRange(0, n * 2);
    this.lines.visible = n > 0;
  }
}
export const tracers = new TracerRenderer();
export const animalRenderer = new AnimalRenderer();
export const plantRenderer = new PlantRenderer();
class BlobShadows {
  constructor() {
    const tex = new THREE.CanvasTexture(radialAlphaCanvas(64, [[0, 1], [0.55, 0.7], [1, 0]]));
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000, map: tex, transparent: true, depthWrite: false, opacity: BLOB_OPACITY,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, BLOB_MAX);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    // the player's blob: its own mesh, so it follows every frame
    this.playerMesh = new THREE.Mesh(geo, this.material);
    this.playerMesh.matrixAutoUpdate = false;
    this.playerMesh.visible = false;
    this.playerMesh.frustumCulled = false;
    scene.add(this.playerMesh);
    // footprint per type (x across, z along)
    this.foot = {};
    for (const type of NPC_TYPES) {
      const bb = animalRenderer.restBox(type);
      this.foot[type] = { x: bb.max.x - bb.min.x, z: bb.max.z - bb.min.z };
    }
    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._y = new THREE.Vector3(0, 1, 0);
  }

  hide() {
    perf.instances(this.mesh, 0);
    this.hidePlayer();
  }

  hidePlayer() {
    this.playerMesh.visible = false;
  }

  // Blob strength from the light, as the material opacity.
  applyLight() {
    // DETAIL: on High and Ultra graphics only, a floor share stays with no sun (overcast, night)
    const sunShare = Math.min(1, sun.intensity / (BLOB_FULL_SUN * lightUnits.sunPower));
    const light = providers.active ? (graphics.highOrUltra ? Math.max(sunShare, DETAIL.blobFloor) : sunShare) : 0;
    this.material.opacity = BLOB_OPACITY * light;
    return light;
  }

  // Into this._m: a blob under the feet, facing `facing`, at kp; shared by crowd and player.
  compose(x, feetY, z, facing, foot, kp) {
    const k = kp * BLOB_SPREAD;
    this._p.set(x, feetY + BLOB_LIFT, z);
    this._q.setFromAxisAngle(this._y, facing);
    this._s.set(foot.x * k, 1, foot.z * k);
    this._m.compose(this._p, this._q, this._s);
  }

  // The player's blob, every frame.
  placePlayer(x, feetY, z, facing, kp) {
    if (this.applyLight() <= 0) { this.hidePlayer(); return; }
    this.compose(x, feetY, z, facing, this.foot.human, kp);
    this.playerMesh.matrix.copy(this._m);
    this.playerMesh.matrixWorldNeedsUpdate = true;
    this.playerMesh.visible = true;
  }

  update(animals) {
    if (this.applyLight() <= 0) { this.hide(); return; }
    updateNpcFrustum();
    const mesh = this.mesh;
    const cx = viewPos.x, cy = viewPos.y, cz = viewPos.z, d2 = BLOB_DIST * BLOB_DIST;
    let n = 0;
    for (const a of animals) {
      if (n >= BLOB_MAX) break;
      if (!a.alive || a.submerged || a.floating) continue;
      const ex = a.position.x - cx, ey = a.position.y - cy, ez = a.position.z - cz;
      if (ex * ex + ey * ey + ez * ez > d2) continue;
      const hs = a.heightScale;
      if (!npcOnScreen(a.position.x, a.position.y, a.position.z, NPC_BODY_R * hs)) continue;
      // the body's drawn size
      const kp = a.rigScale();
      this.compose(a.position.x, a.position.y - a.footLift() * NPC_UNIT, a.position.z, a.facingAngle, this.foot[a.type], kp);
      mesh.setMatrixAt(n++, this._m);
    }
    perf.instances(mesh, n);
  }
}
export const blobShadows = new BlobShadows();
const BRAIN_NODE_GEO = new THREE.SphereGeometry(0.13, 8, 6);
const brainNodeMat = new THREE.MeshBasicMaterial({ toneMapped: false });
const brainLineMat = new THREE.LineBasicMaterial({
  vertexColors: true, transparent: true, depthWrite: false, toneMapped: false
});
const _bCol = new THREE.Color(), _bMat = new THREE.Matrix4();

function buildBrain(nn) {
  const I = nn.inputDims, NA = nn.lobeSizeA, NB = nn.lobeSizeB, O = nn.outputDims;
  const spread = (count, radius) => Array.from({ length: count }, (_, i) => {
    const ang = (i / count) * Math.PI * 2;
    return new THREE.Vector3(0, Math.cos(ang) * radius, Math.sin(ang) * radius);
  });
  const posIn = [], inCol = [];
  const G = BRAIN_IN_GROUPS.length;
  for (let g = 0; g < G; g++) {
    const ga = (g / G) * Math.PI * 2 - Math.PI / 2;
    const gy = Math.cos(ga) * 1.5, gz = Math.sin(ga) * 1.5;
    for (let k = 0; k < BRAIN_IN_GROUPS[g]; k++) {
      const ka = (k / BRAIN_IN_GROUPS[g]) * Math.PI * 2;
      posIn.push(new THREE.Vector3(Math.cos(ka) * 0.30, gy + Math.sin(ka) * 0.30, gz));
      inCol.push(BRAIN_GROUP_COLS[g]);
    }
  }
  const posA = spread(NA, 0.55), posB = spread(NB, 0.55), posOut = spread(O, 0.90);
  posIn.forEach(p => p.x += -2.8);
  posA.forEach(p => p.y += 1.1);
  posB.forEach(p => p.y -= 1.1);
  posOut.forEach(p => p.x += 2.8);

  const oA = I, oB = I + NA, oOut = I + NA + NB, total = oOut + O;
  const nodePos = [...posIn, ...posA, ...posB, ...posOut];
  const baseCol = [], fireCol = [];
  for (let k = 0; k < total; k++) {
    const hex = k < oA ? inCol[k] : k < oB ? 0x00e5ff : k < oOut ? 0xaaff00 : 0x00ff88;
    baseCol.push(new THREE.Color(hex));
    fireCol.push(new THREE.Color(k >= oOut ? 0xff4444 : hex));
  }
  const mesh = new THREE.InstancedMesh(BRAIN_NODE_GEO, brainNodeMat, total);
  for (let k = 0; k < total; k++) {
    mesh.setMatrixAt(k, _bMat.makeTranslation(nodePos[k].x, nodePos[k].y, nodePos[k].z));
    mesh.setColorAt(k, _bCol.copy(baseCol[k]).multiplyScalar(BRAIN_DIM));
  }

  const verts = [], cols = [], outEdges = Array.from({ length: total }, () => []);
  const pushSeg = (p, q, c, op) => {
    verts.push(p.x, p.y, p.z, q.x, q.y, q.z);
    cols.push(c.r, c.g, c.b, op, c.r, c.g, c.b, op);
  };
  const edgeCol = w => new THREE.Color(w >= 0 ? 0x50a0ff : 0xff5050);
  const straight = (src, pa, pb, w) => {
    const start = verts.length / 3;
    pushSeg(pa, pb, edgeCol(w), 0.18);
    outEdges[src].push({ start, end: start + 2, baseOp: 0.18 });
  };
  const curved = (src, pa, pb, w, zBias) => {
    const mid = pa.clone().lerp(pb, 0.5); mid.z += zBias;
    const pts = new THREE.QuadraticBezierCurve3(pa, mid, pb).getPoints(16);
    const c = edgeCol(w), start = verts.length / 3;
    for (let i = 0; i < pts.length - 1; i++) pushSeg(pts[i], pts[i + 1], c, 0.22);
    outEdges[src].push({ start, end: verts.length / 3, baseOp: 0.22 });
  };
  for (let i = 0; i < I; i++) for (let j = 0; j < NA; j++) {
    const k = i * NA + j; if (nn.maskIA[k]) straight(i, posIn[i], posA[j], nn.wIA[k]);
  }
  for (let i = 0; i < I; i++) for (let j = 0; j < NB; j++) {
    const k = i * NB + j; if (nn.maskIB[k]) straight(i, posIn[i], posB[j], nn.wIB[k]);
  }
  for (let i = 0; i < NA; i++) for (let j = 0; j < NB; j++) {
    const k = i * NB + j; if (nn.maskAB[k]) curved(oA + i, posA[i], posB[j], nn.wAB[k], 0.70);
  }
  for (let i = 0; i < NB; i++) for (let j = 0; j < NA; j++) {
    const k = i * NA + j; if (nn.maskBA[k]) curved(oB + i, posB[i], posA[j], nn.wBA[k], -0.70);
  }
  for (let i = 0; i < NA; i++) for (let j = 0; j < O; j++) {
    const k = i * O + j; if (nn.maskAO[k]) straight(oA + i, posA[i], posOut[j], nn.wAO[k]);
  }
  for (let i = 0; i < NB; i++) for (let j = 0; j < O; j++) {
    const k = i * O + j; if (nn.maskBO[k]) straight(oB + i, posB[i], posOut[j], nn.wBO[k]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const colorAttr = new THREE.Float32BufferAttribute(cols, 4);
  geo.setAttribute('color', colorAttr);
  const lines = new THREE.LineSegments(geo, brainLineMat);
  lines.renderOrder = 2;

  const group = new THREE.Group();
  group.add(mesh, lines);
  group.scale.setScalar(BRAIN_SCALE);
  group.visible = false;
  scene.add(group);
  return {
    group, mesh, lines, colorAttr, outEdges, nodePos, baseCol, fireCol,
    fire: new Int8Array(total).fill(-1), total, oA, oB, oOut
  };
}

function disposeBrain(b) {
  scene.remove(b.group);
  b.lines.geometry.dispose();
  b.mesh.dispose();
}

// A dead body's brain: nothing fires, so every node and weight shows at rest.
function brainActivity(b, a) {
  const nn = a.brain, out = nn.output ?? 0, alive = a.alive;   // alive false: a corpse, nothing fires
  const arr = b.colorAttr.array;
  let dirty = false;
  for (let k = 0; k < b.total; k++) {
    let f;
    if (!alive) f = false;
    else if (k < b.oA) f = Math.abs(nn.input[k]) > 0.5;
    else if (k < b.oB) f = nn.actA[k - b.oA] >= 1.0;
    else if (k < b.oOut) f = nn.actB[k - b.oB] >= 1.0;
    else f = (k - b.oOut) === out;
    const v = f ? 1 : 0;
    if (b.fire[k] === v) continue;
    b.fire[k] = v;
    dirty = true;
    const sc = f ? 1.6 : 1.0, p = b.nodePos[k];
    b.mesh.setMatrixAt(k, _bMat.makeScale(sc, sc, sc).setPosition(p.x, p.y, p.z));
    b.mesh.setColorAt(k, f ? b.fireCol[k] : _bCol.copy(b.baseCol[k]).multiplyScalar(BRAIN_DIM));
    for (const e of b.outEdges[k]) {
      const op = f ? 0.75 : e.baseOp;
      for (let vi = e.start; vi < e.end; vi++) arr[vi * 4 + 3] = op;
    }
  }
  if (dirty) {
    b.mesh.instanceMatrix.needsUpdate = true;
    b.mesh.instanceColor.needsUpdate = true;
    b.colorAttr.needsUpdate = true;
  }
}

const STAT_LABEL_MAX = 100;   // top of each stat's scale
const BAR_PAD = 4;            // panel padding px
const PERSON_ROWS = 3;        // people's rows with the composition row: body, info, stats (one fewer without it)
const STAT_PART_GAP = 0.15;   // icon, number, arrow spacing, share of font px
const STAT_ARROWED = [false, true, true, true];   // stats that can show a memory arrow
// the panel's fonts at one px
const FIELD_FONT = px => `${px}px sans-serif`;
const STAT_FONT = px => `bold ${px}px sans-serif`;
const ICON_FONT = px => `${px}px ${EMOJI_FONT}`;

class HealthBars {
  constructor() {
    this.bars = new Map();
    this.spare = [];
    this.seen = new Set();

    // FAR PANELS: the near canvas drawn small into an atlas cell.
    this.cellW = Math.ceil(BAR_CANVAS_W * FAR_PANEL_SCALE);
    this.cellH = Math.ceil(BAR_SPRITE_CANVAS_H * FAR_PANEL_SCALE);
    this.pageCols = Math.floor(FAR_PAGE_PX / (this.cellW + 2 * FAR_CELL_GUTTER));
    this.pageCells = this.pageCols * Math.floor(FAR_PAGE_PX / (this.cellH + 2 * FAR_CELL_GUTTER));
    this.farPanelGeo = new THREE.PlaneGeometry(BAR_W_M, BAR_H_M);
    this.farPanelGeo.translate(0, BAR_H_M / 2, 0);   // anchored bottom centre
    this.pages = [];
    this.farCells = new Map();   // far person to atlas cell
    this.freeCells = [];
    this.addPage();              // first page made at load so compileAsync builds its shader

    const c = new THREE.Color();

    const lobeGeo = new THREE.IcosahedronGeometry(LOBE_RADIUS * BRAIN_SCALE, 0);
    this.farLobes = new THREE.InstancedMesh(lobeGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), FAR_STAT_MAX * 2);
    this.farLobes.setColorAt(0, c.set(0));
    this.farLobes.frustumCulled = false;
    this.farLobes.count = 0;
    this.farLobes.visible = false;
    scene.add(this.farLobes);
    this.lobeBase = LOBE_COLS.map(h => new THREE.Color(h));

    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._c = new THREE.Color();
    this._lists = [null, null];   // update's two passes: the animals, then the corpses
    this.tick = 0;
    this.mode = VITALS_CYCLES.observer.start;   // a VITALS_MODES key; the Vitals chip sets it (setVitals, 9-main)
    this.view = VITALS_MODES[this.mode];        // what the mode shows
    this.enabled = this.view.on;   // brains or panels drawn
    this.textWidths = new Map();   // TEXT WIDTHS: font + '\n' + text to px

    // Hidden stand-ins so compileAsync builds the sprite and brain shaders.
    this.warmBar = this.makeBar();
    const warmGeo = new THREE.BufferGeometry();
    warmGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
    warmGeo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1], 4));
    this.warmLines = new THREE.LineSegments(warmGeo, brainLineMat);
    this.warmLines.visible = false;
    this.warmNodes = new THREE.InstancedMesh(BRAIN_NODE_GEO, brainNodeMat, 1);
    this.warmNodes.setColorAt(0, this._c);
    this.warmNodes.visible = false;
    scene.add(this.warmLines, this.warmNodes);
  }

  // VITALS: the chip's mode (a VITALS_MODES key); the HUD off sets it to off (setHud, 9-main). A mode change repaints
  // every panel (its rows differ).
  setMode(m) {
    this.mode = m;
    this.view = VITALS_MODES[m];
    for (const bar of this.bars.values()) bar.key = -1;
    for (const cell of this.farCells.values()) cell.key = -1;
    this.applyShown();
  }

  applyShown() {
    this.enabled = this.view.on;
    if (this.enabled) return;
    for (const bar of this.bars.values()) {
      bar.sprite.visible = false;
      if (bar.brain) bar.brain.group.visible = false;
    }
    for (const page of this.pages) perf.instances(page.mesh, 0);
    perf.instances(this.farLobes, 0);
  }

  firing(act) {
    let n = 0;
    for (let i = 0; i < act.length; i++) if (act[i] >= 1.0) n++;
    return n / act.length;
  }

  // A new atlas page: canvas, texture and an instanced mesh of its cells.
  addPage() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = FAR_PAGE_PX;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = this.farPanelGeo.clone();
    const cellUv = new THREE.InstancedBufferAttribute(new Float32Array(this.pageCells * 2), 2);   // cell's bottom-left uv
    cellUv.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('cellUv', cellUv);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: tex },
        cellSize: { value: new THREE.Vector2(this.cellW / FAR_PAGE_PX, this.cellH / FAR_PAGE_PX) }
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec2 cellUv;
        uniform vec2 cellSize;
        varying vec2 vUv;
        void main() {
          vUv = cellUv + uv * cellSize;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(map, vUv);
          #include <colorspace_fragment>
        }`
    });
    const mesh = new THREE.InstancedMesh(geo, mat, this.pageCells);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;   // same as the near sprites
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    const page = { canvas, ctx: canvas.getContext('2d'), tex, mesh, cellUv, used: 0, n: 0 };   // used: cells out; n: instances this frame
    this.pages.push(page);
    return page;
  }

  // A far panel's cell: a freed one, else the next (new page when full); x, y and scale map the near canvas into it.
  takeCell() {
    if (this.freeCells.length) return this.freeCells.pop();
    let page = this.pages[this.pages.length - 1];
    if (page.used === this.pageCells) page = this.addPage();
    const i = page.used++;
    const x = (i % this.pageCols) * (this.cellW + 2 * FAR_CELL_GUTTER) + FAR_CELL_GUTTER;
    const y = Math.floor(i / this.pageCols) * (this.cellH + 2 * FAR_CELL_GUTTER) + FAR_CELL_GUTTER;
    return {
      page, ctx: page.ctx, tex: page.tex, scale: FAR_PANEL_SCALE, x, y,
      u: x / FAR_PAGE_PX, v: 1 - (y + this.cellH) / FAR_PAGE_PX,   // canvas textures flip, so v counts up
      key: -1, infoKey: -1, tick: 0
    };
  }

  makeBar() {
    const canvas = document.createElement('canvas');
    canvas.width = BAR_CANVAS_W; canvas.height = BAR_SPRITE_CANVAS_H;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false, toneMapped: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(BAR_W_M, BAR_H_M, 1);
    sprite.center.set(0.5, 0);
    sprite.renderOrder = 2;
    sprite.visible = false;
    scene.add(sprite);
    return {
      sprite, canvas, ctx: canvas.getContext('2d'), tex, scale: 1, x: 0, y: 0, key: -1, infoKey: -1,
      brain: null, brainFor: null, nearTick: 0
    };
  }

  headTop(a) {
    const hs = a.heightScale;
    return a.position.y + (NPC_RIG_TOP[a.type] * hs - a.footLift()) * NPC_UNIT;
  }

  // Memory arrow heading, snapped; -1 for none.
  heading(a, target) {
    if (!target.known) return -1;
    const rel = Math.atan2(target.sin, target.cos) - a.facingAngle;
    const k = Math.round(-rel / (2 * Math.PI) * ARROW_STEPS);
    return ((k % ARROW_STEPS) + ARROW_STEPS) % ARROW_STEPS;
  }

  arrow(ctx, x, y, size, step, color) {
    const u = size / 12;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(step / ARROW_STEPS * 2 * Math.PI);
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineWidth = 1.5 * u; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 4 * u); ctx.lineTo(0, -4 * u); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -6 * u); ctx.lineTo(-2.5 * u, -2 * u); ctx.lineTo(2.5 * u, -2 * u);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // STACK over a person: the brain sits BRAIN_ABOVE over barY, and the stats panel BRAIN_ABOVE over the brain (on barY
  // for an animal with no brain).
  brainY(barY) {
    return barY + BRAIN_ABOVE + BRAIN_HALF_H * BRAIN_SCALE;
  }

  panelY(barY, hasBrain) {
    return hasBrain ? barY + 2 * BRAIN_ABOVE + 2 * BRAIN_HALF_H * BRAIN_SCALE : barY;
  }

  // Panel inputs: stat fullness in BAR_STEPS and arrow headings. A corpse: no health and no headings (it senses nothing).
  readStats(a, now, vals, arrows) {
    const q = v => Math.floor(Math.max(0, Math.min(1, v)) * BAR_STEPS);
    const alive = a.alive;   // false: a corpse
    vals[0] = alive ? q(a.health / a.maxHealth) : 0;
    vals[1] = q(1 - Math.min(a.foodNeed, 100) / 100);
    vals[2] = q(1 - Math.min(a.waterNeed, 100) / 100);
    vals[3] = q(a.mateFill(alive ? now : a.diedAt));   // a corpse's stops at death
    arrows[1] = alive ? this.heading(a, a.targets.food) : -1;
    arrows[2] = alive ? this.heading(a, a.targets.water) : -1;
    arrows[3] = alive ? this.heading(a, a.targets.mate) : -1;
  }

  // People only: age code, height in, weight lb.
  infoKey(a) {
    if (a.type !== 'human') return 0;
    const metres = a.heightScale * NPC_RIG_TOP.human * NPC_UNIT * a.growthScale();   // drawn crown height
    const age = a.isAdult ? Math.floor(a.ageYears()) : -1;
    return personInfoKey(age, a.sex, a.look, metres);
  }

  infoFields(a, key) {
    return [`Gen ${a.generation}`, ...personInfoFields(key, a.sex)];
  }

  bodyFields(a, key) {
    return personBodyFields(key, a.sex, a.look);
  }

  // Panel bounds in canvas px.
  panelBottom(info) {
    return info ? BAR_SPRITE_CANVAS_H : BAR_CANVAS_H;
  }

  panelRows(info) {
    return info ? PERSON_ROWS - (this.view.comp ? 0 : 1) : 1;   // the stat row, then a person's body and info rows
  }

  panelTop(info) {
    return this.panelBottom(info) - this.panelRows(info) * BAR_ROW_H - 2 * BAR_PAD;
  }

  // TEXT WIDTHS: measureText's width of `text` in `font`, which the caller has just set as ctx.font. A width depends
  // only on the font and the text (measureText ignores the transform; these fonts are system fonts), so it is kept,
  // keyed by both, up to BAR_TEXT_WIDTHS_MAX entries (then the cache starts over).
  textWidth(ctx, font, text) {
    const key = font + '\n' + text, cache = this.textWidths;
    let w = cache.get(key);
    if (w === undefined) {
      if (cache.size >= BAR_TEXT_WIDTHS_MAX) cache.clear();
      w = ctx.measureText(text).width;
      cache.set(key, w);
    }
    return w;
  }

  // A row's item widths at font px (leaves ctx.font set).
  fieldWidths(ctx, fields, px) {
    const font = ctx.font = FIELD_FONT(px);
    return fields.map(f => this.textWidth(ctx, font, f));
  }

  statWidths(ctx, px) {
    const statFont = ctx.font = STAT_FONT(px);
    const numberW = this.textWidth(ctx, statFont, String(STAT_LABEL_MAX)), gap = px * STAT_PART_GAP;
    const iconFont = ctx.font = ICON_FONT(px);
    return BAR_ICONS.map((icon, i) => this.textWidth(ctx, iconFont, icon) + gap + numberW + (STAT_ARROWED[i] ? gap + px : 0));
  }

  // Largest font px, up to BAR_TEXT_FONT, at which the row fits.
  fitPx(widths) {
    let sum = 0;
    for (const w of widths) sum += w;
    const room = BAR_CANVAS_W - 2 * BAR_PAD - BAR_ROW_GAP * (widths.length - 1);
    return Math.min(BAR_TEXT_FONT, Math.floor(BAR_TEXT_FONT * room / sum));
  }

  // Left x of each item, spread evenly.
  spreadX(widths) {
    let sum = 0;
    for (const w of widths) sum += w;
    const gap = (BAR_CANVAS_W - 2 * BAR_PAD - sum) / (widths.length - 1);
    const xs = [];
    let x = BAR_PAD;
    for (const w of widths) { xs.push(x); x += w + gap; }
    return xs;
  }

  // One row of fields, centered at rowCy.
  fieldRow(ctx, fields, rowCy, px) {
    const xs = this.spreadX(this.fieldWidths(ctx, fields, px));   // leaves ctx.font set
    ctx.fillStyle = 'rgba(232, 228, 220, 0.95)';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let i = 0; i < fields.length; i++) ctx.fillText(fields[i], xs[i], rowCy);
  }

  // The stat row: icon, centered number, arrow.
  statRow(ctx, vals, arrows, rowCy, px) {
    const xs = this.spreadX(this.statWidths(ctx, px)), gap = px * STAT_PART_GAP;
    const statFont = STAT_FONT(px), iconFont = ICON_FONT(px);
    ctx.font = statFont;
    const numberW = this.textWidth(ctx, statFont, String(STAT_LABEL_MAX));
    ctx.textBaseline = 'middle';
    for (let i = 0; i < BAR_ICONS.length; i++) {
      ctx.font = iconFont;
      ctx.textAlign = 'left';
      ctx.fillText(BAR_ICONS[i], xs[i], rowCy);
      const numberX = xs[i] + this.textWidth(ctx, iconFont, BAR_ICONS[i]) + gap;
      ctx.font = statFont;
      ctx.textAlign = 'center';
      ctx.fillStyle = BAR_COLORS[i];
      ctx.fillText(String(Math.round(vals[i] / BAR_STEPS * STAT_LABEL_MAX)), numberX + numberW / 2, rowCy);   // stat as a whole number
      if (arrows[i] >= 0) this.arrow(ctx, numberX + numberW + gap + px / 2, rowCy, px, arrows[i], BAR_COLORS[i]);
    }
  }

  draw(slot, vals, arrows, a) {
    // packed key, no allocation
    const V = BAR_STEPS + 1, A = ARROW_STEPS + 1;
    const key = ((((((vals[0] * V + vals[1]) * V + vals[2]) * V + vals[3])
      * A + arrows[1] + 1) * A + arrows[2] + 1) * A + arrows[3] + 1);
    const info = this.infoKey(a);
    if (slot.key === key && slot.infoKey === info) return false;
    slot.key = key;
    slot.infoKey = info;
    const { ctx } = slot;
    ctx.setTransform(slot.scale, 0, 0, slot.scale, slot.x, slot.y);   // near canvas or far cell
    const body = info && this.view.comp ? this.bodyFields(a, info) : null;   // fat, muscle, body type (the composition row)
    const details = info ? this.infoFields(a, info) : null;   // gen, age, sex, height, weight
    // one font px for the whole panel
    let px = this.fitPx(this.statWidths(ctx, BAR_TEXT_FONT));
    if (body) px = Math.min(px, this.fitPx(this.fieldWidths(ctx, body, BAR_TEXT_FONT)));
    if (details) px = Math.min(px, this.fitPx(this.fieldWidths(ctx, details, BAR_TEXT_FONT)));
    const panelTop = this.panelTop(info);
    const rowCy = r => panelTop + BAR_PAD + (r + 0.5) * BAR_ROW_H;   // row r's vertical centre
    ctx.clearRect(0, 0, BAR_CANVAS_W, BAR_SPRITE_CANVAS_H);
    ctx.fillStyle = 'rgba(12, 15, 21, 0.7)';
    ctx.fillRect(0, panelTop, BAR_CANVAS_W, this.panelBottom(info) - panelTop);
    // top to bottom: body composition, info, then the stat row on the brain (or the head)
    let r = 0;
    if (body) this.fieldRow(ctx, body, rowCy(r++), px);
    if (details) this.fieldRow(ctx, details, rowCy(r++), px);
    this.statRow(ctx, vals, arrows, rowCy(r), px);
    slot.tex.needsUpdate = true;
    return true;
  }

  // Near slots follow the close crowd, freed after BAR_RELEASE_TICKS; far people hold a cell while drawn far. The
  // animals, then the corpses (their panels show empty health and a still brain).
  update(animals, corpses = ecosystem.corpses) {
    if (!this.enabled) return;
    const tick = ++this.tick;
    const now = ecosystem.time;
    const vals = [0, 0, 0, 0], arrows = [-1, -1, -1, -1];
    const showPanel = this.view.panel;   // true: stats panels draw over the brains (Neural+Stats and up)
    const seen = this.seen;
    seen.clear();

    updateNpcFrustum();
    const cam = viewPos, cq = viewQuat;
    this._right.set(1, 0, 0).applyQuaternion(cq);
    this._up.set(0, 1, 0).applyQuaternion(cq);
    const lod2 = perf.npcLodDist * perf.npcLodDist, farMax2 = perf.farStatDist * perf.farStatDist;
    const lobeOff = 1.1 * BRAIN_SCALE;
    let nf = 0;
    let nl = 0;
    let redraws = 0;   // far panels painted this frame
    for (const page of this.pages) page.n = 0;

    const qx = cq.x, qy = cq.y, qz = cq.z, qw = cq.w;
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2;
    const wx = qw * x2, wy = qw * y2, wz = qw * z2;
    const r0 = 1 - (yy + zz), r1 = xy + wz, r2 = xz - wy;
    const r4 = xy - wz, r5 = 1 - (xx + zz), r6 = yz + wx;
    const r8 = xz + wy, r9 = yz - wx, r10 = 1 - (xx + yy);
    const lobeArr = this.farLobes.instanceMatrix.array;

    const lists = this._lists;
    lists[0] = animals; lists[1] = corpses;
    for (let li = 0; li < lists.length; li++) for (const a of lists[li]) {
      if (li === 0 && !a.alive) continue;   // the dead show from the corpse list only
      let bar = this.bars.get(a);
      if (bar) seen.add(a);

      // the panel stands over the animal, where its body is (a falling body places it, Ecosystem.stepFalls)
      const px = a.position.x, pz = a.position.z;
      // distance, then frustum; nothing past perf.farStatDist
      const ex = px - cam.x, ey = a.position.y - cam.y, ez = pz - cam.z;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > farMax2) continue;
      const barY = this.headTop(a) + BAR_ABOVE;
      if (!npcOnScreen(px, barY + NPC_STATS_UP, pz, NPC_STATS_R)) continue;
      const nn = a.brain;
      const statY = this.panelY(barY, nn !== null);   // the stats panel's bottom, over the brain when there is one
      if (d2 > lod2) {
        if (nf >= FAR_STAT_MAX) continue;

        if (showPanel) {
          let cell = this.farCells.get(a);
          if (!cell) { cell = this.takeCell(); this.farCells.set(a, cell); }
          cell.tick = tick;
          this.readStats(a, now, vals, arrows);
          if (redraws < FAR_REDRAW_MAX && this.draw(cell, vals, arrows, a)) redraws++;
          if (cell.key !== -1) {   // an unpainted cell waits for spare redraws
            const page = cell.page, k = page.n++, o = k * 16, arr = page.mesh.instanceMatrix.array;
            // face the viewer like the near sprite
            arr[o] = r0; arr[o + 1] = r1; arr[o + 2] = r2; arr[o + 3] = 0;
            arr[o + 4] = r4; arr[o + 5] = r5; arr[o + 6] = r6; arr[o + 7] = 0;
            arr[o + 8] = r8; arr[o + 9] = r9; arr[o + 10] = r10; arr[o + 11] = 0;
            arr[o + 12] = px; arr[o + 13] = statY; arr[o + 14] = pz; arr[o + 15] = 1;
            page.cellUv.array[k * 2] = cell.u;
            page.cellUv.array[k * 2 + 1] = cell.v;
          }
        }

        if (nn) {
          const by = this.brainY(barY);
          const fireA = a.alive ? this.firing(nn.actA) : 0, fireB = a.alive ? this.firing(nn.actB) : 0;   // a corpse: still
          for (let l = 0; l < 2; l++) {
            const o = (nl * 2 + l) * 16;
            lobeArr[o + 12] = px;
            lobeArr[o + 13] = by + (l === 0 ? lobeOff : -lobeOff);
            lobeArr[o + 14] = pz;
            const k = BRAIN_DIM + (1 - BRAIN_DIM) * (l === 0 ? fireA : fireB);
            this.farLobes.setColorAt(nl * 2 + l, this._c.copy(this.lobeBase[l]).multiplyScalar(k));
          }
          nl++;
        }
        nf++;
        continue;
      }

      if (!bar) {
        bar = this.spare.pop() || this.makeBar();
        bar.key = -1;
        bar.infoKey = -1;
        this.bars.set(a, bar);
        seen.add(a);
      }
      bar.nearTick = tick;

      if (showPanel) {
        this.readStats(a, now, vals, arrows);
        this.draw(bar, vals, arrows, a);
        bar.sprite.position.set(px, statY, pz);
      }
      bar.sprite.visible = showPanel;

      if (!nn) { if (bar.brain) bar.brain.group.visible = false; continue; }
      if (bar.brainFor !== nn) {
        if (bar.brain) disposeBrain(bar.brain);
        bar.brain = buildBrain(nn);
        bar.brainFor = nn;
      }
      const b = bar.brain;
      brainActivity(b, a);
      b.group.position.set(px, this.brainY(barY), pz);
      // the brain faces the way its animal does: the layout's inputs (-x) behind, outputs (+x) in front. A facing h
      // walks along (sin h, cos h) (Animal.speedAlong), and a yaw of h - PI/2 turns local +x onto it.
      b.group.rotation.set(BRAIN_TILT, a.facingAngle - Math.PI / 2, 0, 'YXZ');
      b.group.visible = true;
    }
    for (const [a, bar] of this.bars) {
      const listed = seen.has(a);   // true: still among the animals or corpses this pass
      if (listed && bar.nearTick === tick) continue;
      bar.sprite.visible = false;
      if (bar.brain) bar.brain.group.visible = false;
      if (listed && tick - bar.nearTick <= BAR_RELEASE_TICKS) continue;
      this.bars.delete(a);
      this.spare.push(bar);
    }

    // undrawn far cells go back to the free list
    for (const [a, cell] of this.farCells) {
      if (cell.tick === tick) continue;
      this.farCells.delete(a);
      cell.key = -1;
      this.freeCells.push(cell);
    }
    for (const page of this.pages) {
      perf.instances(page.mesh, page.n);
      if (page.n) page.cellUv.needsUpdate = true;
    }
    perf.instances(this.farLobes, nl * 2);
    perf.instanceColors(this.farLobes, nl * 2);
  }
}

export const healthBars = new HealthBars();

// Observer weather preset ('Game': the game's own). The time chips set the game clock itself (simSky.setHour).
export const skyChoice = {
  sky: 'Game'
};

// sky instant: today at the sky hour
export function skyInstant() {
  const d = cityNow();
  const now = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  return new Date(Date.now() + (simSky.hour - now) * 3600000);
}

export function conditions() {
  // preset weather, else the game's
  const preset = renderInputs.survivor() ? null : SKIES[skyChoice.sky];
  if (preset) return preset;
  return simSky.on ? simSky.conditions() : null;
}
// Survivor: average fps since the quality setting changed, excluding sleep and pause.
export const avgFps = {
  frames: 0, ms: 0,
  reset() { this.frames = 0; this.ms = 0; this.show(); },
  show() {
    perf.setText(avgFpsEl, this.ms < 1000 ? 'Average fps: measuring' :
      `Average ${Math.round(this.frames * 1000 / this.ms)} fps`);
  }
};

// City wall clock (use getUTC*); offset from the site's longitude.
function zoneOffset() {
  return (simSky.site && simSky.site.offset) || 0;
}

function cityNow() {
  return new Date(Date.now() + zoneOffset() * 1000);
}

export function clockText(date) {
  const d = new Date(date.getTime() + zoneOffset() * 1000);
  const h = d.getUTCHours();
  return `${(h + 11) % 12 + 1}:${String(d.getUTCMinutes()).padStart(2, '0')}` +
    ` ${h < 12 ? 'AM' : 'PM'}`;
}

const skyCol = new THREE.Color();
const sunCol = new THREE.Color();
const scratch = new THREE.Color();
const OVERCAST = new THREE.Color(0x8b8f96);
// the night ambient; by day the hemisphere light is Tinyworld's ambient (lightUnits)
const NIGHT_SKY = new THREE.Color(HEMI_NIGHT.sky), NIGHT_GROUND = new THREE.Color(HEMI_NIGHT.ground), NO_LIGHT = new THREE.Color(0);
const FOGGY = new THREE.Color(0xb9bcc0);

function skyDisc(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const size = 2 * SKY_DIST * Math.tan(SKY_BODY_DEG * Math.PI / 360);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false
  }));
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

const sunCanvas = radialAlphaCanvas(SKY_TEX, [[0, 1], [0.30, 1], [0.36, 0.45], [1, 0]]);
const sunDisc = skyDisc(sunCanvas);

const moonCanvas = document.createElement('canvas');
moonCanvas.width = moonCanvas.height = SKY_TEX;
const moonDisc = skyDisc(moonCanvas);
let moonShape = NaN;

// Lit region; terminator x = e * sqrt(r^2 - y^2).
function drawMoon(e) {
  const g = moonCanvas.getContext('2d'), c = SKY_TEX / 2, r = c - 2;
  g.clearRect(0, 0, SKY_TEX, SKY_TEX);
  g.beginPath();
  g.arc(c, c, r, -Math.PI / 2, Math.PI / 2, false);
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const y = r - (2 * r * i) / n;
    g.lineTo(c + e * Math.sqrt(Math.max(r * r - y * y, 0)), c + y);
  }
  g.closePath();
  g.fillStyle = '#e6e9ee';
  g.fill();
  moonDisc.material.map.needsUpdate = true;
  moonShape = e;
}

const sunDir = new THREE.Vector3();
const moonDir = new THREE.Vector3();
const _mx = new THREE.Vector3(), _my = new THREE.Vector3(), _mz = new THREE.Vector3();
const _mBasis = new THREE.Matrix4();

function updateSkyBodies(day, cloud) {
  const e = sunDir.dot(moonDir);
  if (!(Math.abs(e - moonShape) < 0.01)) drawMoon(e);

  const clear = 1 - 0.85 * cloud;
  sunDisc.material.color.copy(sunCol);
  sunDisc.material.opacity = clear;
  moonDisc.material.opacity = clear * (1 - 0.55 * day);
  sunDisc.visible = moonDisc.visible = true;

  _mz.copy(moonDir).negate();
  _mx.copy(sunDir).addScaledVector(moonDir, -e);
  if (_mx.lengthSq() < 1e-8) _mx.set(1, 0, 0).addScaledVector(moonDir, -moonDir.x);
  _mx.normalize();
  _my.crossVectors(_mz, _mx);
  moonDisc.quaternion.setFromRotationMatrix(_mBasis.makeBasis(_mx, _my, _mz));
}

export function placeSkyBodies() {
  if (!sunDisc.visible) return;
  // a shorter far plane brings the discs in, keeping their angular size
  const dist = Math.min(SKY_DIST, camera.far * SKY_FAR_FRACTION), k = dist / SKY_DIST;
  sunDisc.scale.setScalar(k);
  moonDisc.scale.setScalar(k);
  sunDisc.position.copy(camera.position).addScaledVector(sunDir, dist);
  sunDisc.lookAt(camera.position);
  moonDisc.position.copy(camera.position).addScaledVector(moonDir, dist);
}

// Sky colour and sun colour into skyCol and sunCol at sun altitude `alt`; returns the sun's intensity. A null colour in
// SKY is Tinyworld's (lightUnits), and SKY's power is a share of Tinyworld's sun.
function sampleSky(alt) {
  let i = 0;
  while (i < SKY.length - 2 && alt > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1];
  const t = Math.min(Math.max((alt - a[0]) / (b[0] - a[0]), 0), 1);
  const pick = (out, hex, tiny) => hex === null ? out.copy(tiny) : out.setHex(hex);
  pick(skyCol, a[1], lightUnits.horizon).lerp(pick(scratch, b[1], lightUnits.horizon), t);
  pick(sunCol, a[2], lightUnits.sunColor).lerp(pick(scratch, b[2], lightUnits.sunColor), t);
  return (a[3] + (b[3] - a[3]) * t) * lightUnits.sunPower;
}

export const skyFade = {
  cloud: 0, fog: 0,                  // the sky's current values
  c0: 0, f0: 0, c1: 0, f1: 0,        // fade start and end
  t0: 0, fading: false, set: false, drawn: 0,

  reset() { this.set = false; this.fading = false; },

  aim(cloud, fog) {
    const now = performance.now();
    if (!this.set) {
      this.set = true;
      this.cloud = this.c1 = cloud; this.fog = this.f1 = fog;
      return;
    }
    if (cloud !== this.c1 || fog !== this.f1) {
      this.c0 = this.cloud; this.f0 = this.fog;
      this.c1 = cloud; this.f1 = fog;
      this.t0 = now; this.fading = true;
    }
    if (!this.fading) return;
    const t = Math.min((now - this.t0) / (SKY_FADE_S * 1000), 1);
    this.cloud = this.c0 + (this.c1 - this.c0) * t;
    this.fog = this.f0 + (this.f1 - this.f0) * t;
    if (t === 1) this.fading = false;
  },

  // redraw ~15 times a second while fading
  tick(now) {
    if (!this.fading || now - this.drawn < 66) return;
    this.drawn = now;
    updateSky();
  }
};

export function updateSky() {
  if (!simSky.site) return;

  const inst = skyInstant();
  const s = solarVector(simSky.site.lat, simSky.site.lon, inst);
  simSky.sunAltDeg = s.altDeg;
  let power = sampleSky(s.altDeg);

  // cloud and fog fade through twilight
  const day = Math.min(Math.max((s.altDeg + 6) / 12, 0), 1);
  const c = conditions();
  // weather eases over SKY_FADE_S
  skyFade.aim(c ? c.cloud / 100 : 0, c && c.kind === 'fog' ? 1 : 0);
  const cloud = skyFade.cloud, fog = skyFade.fog;

  skyCol.lerp(OVERCAST, cloud * 0.65 * day);
  skyCol.lerp(FOGGY, 0.6 * day * fog);
  power *= 1 - 0.7 * cloud - 0.2 * fog;

  // Below the horizon the light is off but keeps its direction.
  graphics.sunDir.set(s.east, s.up, -s.north).normalize();
  graphics.placeSun();
  graphics.sunTurned();
  groundBake.aim(graphics.sunDir, simSky.site.lat);   // the hills' shadow follows the sun (the site places its bins)
  sun.color.copy(sunCol);
  sun.intensity = power;
  // not dimmed by cloud, for facade readability
  moon.intensity = MOON_MAX * (1 - day);
  // lamps: on at dusk and heavy cloud
  streets.setGlow(Math.min(Math.max(((1 - day) + 0.35 * cloud - 0.3) / 0.45, 0), 1));
  hemi.color.copy(NIGHT_SKY).lerp(lightUnits.ambientColor, day);
  hemi.groundColor.copy(NIGHT_GROUND).lerp(NO_LIGHT, day);
  hemi.intensity = HEMI_NIGHT.intensity + (lightUnits.ambientPower - HEMI_NIGHT.intensity) * day;

  // FACADE: windows on at dusk, thinning after 22:00.
  const hour = simSky.hour;
  const late = hour >= 22 ? 1 - 0.3 * (hour - 22) : hour < 5 ? 0.25 : hour < 7 ? 0.25 + 0.3 * (hour - 5) : 1;
  // windows' dusk ramp; a quarter stay on by day
  const [litFrom, litFull] = FACADE_LIGHTS_DEG;
  const dark = Math.max(Math.min(Math.max((litFrom - s.altDeg) / (litFrom - litFull), 0), 1), 0.25);
  facadeLit.value.set(dark * 0.1375 * late, dark * (hour >= 22 || hour < 6 ? 0.3 : 0.9));

  const m = moonVector(simSky.site.lat, simSky.site.lon, inst);
  sunDir.set(s.east, s.up, -s.north).normalize();
  moonDir.set(m.east, m.up, -m.north).normalize();
  const tm = Math.min(Math.max(m.altDeg / MOON_BLEND_DEG, 0), 1);
  moon.position.copy(MOON_FALLBACK).lerp(moonDir, tm).normalize().multiplyScalar(100);
  updateSkyBodies(day, cloud);

  scene.background.copy(skyCol);
  scene.fog.color.copy(skyCol);
  syncRain(day);
  invalidate();
}

// RAIN: one LineSegments draw; a roof height map cuts streaks under roofs.

const RAIN_MAX = matchMedia('(pointer: coarse)').matches ? 4000 : 10000;

let rain = null;
let rainTime = 0;
// When rain was last drawn.
export const rainClock = {
  drawn: 0
};

// 0 dry, else 0..1; ~0.3 in/h is heavy.
function rainState() {
  const c = conditions();
  if (!c || (c.kind !== 'rain' && c.kind !== 'storm')) return null;
  const code = c.code ?? (c.kind === 'storm' ? 95 : 63);
  let i = RAIN_BY_CODE[code] ?? 0.6;
  if (c.precip > 0) i = Math.min(Math.max(c.precip / 0.3, 0.12), 1);
  const drizzle = code >= 51 && code <= 57;
  return { intensity: i, drizzle, storm: c.kind === 'storm' };
}

function makeRain() {
  const n = RAIN_MAX;
  const seed = new Float32Array(n * 2 * 4);    // x, y phase, z, speed
  const tip = new Float32Array(n * 2);         // 0 head, 1 tail
  for (let i = 0; i < n; i++) {
    const sx = Math.random(), sy = Math.random(), sz = Math.random();
    const sp = 0.8 + Math.random() * 0.4;
    for (let k = 0; k < 2; k++) {
      const o = (i * 2 + k) * 4;
      seed[o] = sx; seed[o + 1] = sy; seed[o + 2] = sz; seed[o + 3] = sp;
      tip[i * 2 + k] = k;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('tip', new THREE.BufferAttribute(tip, 1));
  // the box follows the camera, so no frustum cull
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);

  const roofData = new Float32Array(ROOF_MAP_N * ROOF_MAP_N).fill(-1e4);
  const roof = new THREE.DataTexture(roofData, ROOF_MAP_N, ROOF_MAP_N, THREE.RedFormat, THREE.FloatType);
  roof.minFilter = roof.magFilter = THREE.NearestFilter;
  roof.needsUpdate = true;

  const uniforms = {
    uRoof: { value: roof },
    uRoofArea: { value: new THREE.Vector3(0, 0, ROOF_MAP_SIZE) },
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(RAIN_SPAN, RAIN_HEIGHT, RAIN_SPAN) },
    uVel: { value: new THREE.Vector3(0, -8, 0) },
    uLen: { value: 0.09 },
    uColor: { value: new THREE.Color(0xc4ccd6) },
    uAlpha: { value: 0.5 }
  };

  const m = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 seed;
      attribute float tip;
      uniform float uTime, uLen;
      uniform vec3 uCenter, uBox, uVel;
      varying float vA;
      varying vec3 vP;
      void main() {
        vec3 v = uVel * vec3(1.0, seed.w, 1.0);
        vec3 corner = uCenter - uBox * vec3(0.5, 0.4, 0.5);
        vec3 p = vec3(seed.x, seed.y, seed.z) * uBox + v * uTime;
        p = mod(p - corner, uBox) + corner;
        // fade at the box edges so wrapping never pops
        vec2 d = abs(p.xz - uCenter.xz) / (uBox.xz * 0.5);
        float yEdge = (p.y - corner.y) / uBox.y;
        vA = (1.0 - smoothstep(0.6, 1.0, max(d.x, d.y)))
           * smoothstep(0.0, 0.08, yEdge) * (1.0 - smoothstep(0.85, 1.0, yEdge))
           * mix(1.0, 0.0, tip) * (0.6 + 0.4 * seed.w);
        p -= v * uLen * (0.7 + 0.6 * fract(seed.x * 57.3)) * tip;
        vP = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uAlpha;
      uniform sampler2D uRoof;
      uniform vec3 uRoofArea;
      varying float vA;
      varying vec3 vP;
      void main() {
        vec2 uv = (vP.xz - uRoofArea.xy) / uRoofArea.z;
        if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x < 1.0 && uv.y < 1.0 &&
            vP.y < texture2D(uRoof, uv).r) discard;
        gl_FragColor = vec4(uColor, uAlpha * vA);
        #include <colorspace_fragment>
      }`
  });

  const mesh = new THREE.LineSegments(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  scene.add(mesh);
  return { mesh, uniforms, roof, roofData, roofShells: null, roofShelters: null, roofCx: NaN, roofCz: NaN, mark: null,
    fade: 0, target: 1, alpha: 0, fadeAt: 0 };   // fade toward target; alpha at full strength
}

export function disposeRain() {
  if (!rain) return;
  scene.remove(rain.mesh);
  rain.mesh.geometry.dispose();
  rain.mesh.material.dispose();
  rain.roof.dispose();
  rain = null;
  invalidate();
}

// Start, retune or stop rain.
function syncRain(daylight) {
  const st = rainState();
  // stopping fades out, then disposes
  if (!st) { if (rain) rain.target = 0; return; }
  if (!rain) rain = makeRain();
  rain.target = 1;

  const u = rain.uniforms;
  const i = st.intensity;
  const count = Math.round(RAIN_MAX * (0.15 + 0.85 * i));
  rain.mesh.geometry.setDrawRange(0, count * 2);

  // drizzle falls slow and short; rain 6-9 m/s
  const fall = st.drizzle ? 3 + 1.5 * i : 6.5 + 2.5 * i;
  u.uVel.value.set(0, -fall, 0);
  u.uLen.value = st.drizzle ? 0.05 : 0.08 + 0.03 * i;
  rain.alpha = (st.drizzle ? 0.3 : 0.42 + 0.2 * i) * (0.35 + 0.65 * daylight);
  u.uAlpha.value = rain.alpha * rain.fade;
  invalidate();
}

// Roof height over (x, z).
function roofHeightAt(s, x, z) {
  if (!s.roofShape) return s.top;
  const o = s.obb;
  const dx = x - o.cx, dz = z - o.cz;
  const u = Math.abs(dx * o.ux + dz * o.uz), v = dx * o.vx + dz * o.vz;
  const av = Math.abs(v);
  let f;
  if (s.roofShape === 'skillion') f = (v + o.hv) / (2 * o.hv);
  else if (s.roofShape === 'pyramidal') f = Math.min(1 - u / o.hu, 1 - av / o.hv);
  else {
    f = 1 - av / o.hv;
    if (s.roofShape === 'hipped') {
      const inset = Math.min(o.hv, o.hu * 0.9);
      f = Math.min(f, (o.hu - u) / inset);
    }
  }
  f = f < 0 ? 0 : f > 1 ? 1 : f;
  return s.top + (s.roofTop - s.top) * f;
}

// Fill the shelter map around (cx, cz).
function rasterRoofs(cx, cz) {
  const N = ROOF_MAP_N, cell = ROOF_MAP_SIZE / N;
  const x0 = cx - ROOF_MAP_SIZE / 2, z0 = cz - ROOF_MAP_SIZE / 2;
  const data = rain.roofData;
  data.fill(-1e4);

  if (!rain.mark || rain.mark.length !== collision.shells.length) rain.mark = new Uint8Array(collision.shells.length);
  const mark = rain.mark;
  mark.fill(0);
  const gx0 = Math.floor(x0 / GRID_CELL), gx1 = Math.floor((x0 + ROOF_MAP_SIZE) / GRID_CELL);
  const gz0 = Math.floor(z0 / GRID_CELL), gz1 = Math.floor((z0 + ROOF_MAP_SIZE) / GRID_CELL);
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const bucket = collision.shellGrid.get(cellKey(gx, gz));
      if (!bucket) continue;
      for (const idx of bucket) {
        if (mark[idx]) continue;
        mark[idx] = 1;
        const s = collision.shells[idx];
        const i0 = Math.max(0, Math.floor((s.minX - x0) / cell)), i1 = Math.min(N - 1, Math.floor((s.maxX - x0) / cell));
        const j0 = Math.max(0, Math.floor((s.minZ - z0) / cell)), j1 = Math.min(N - 1, Math.floor((s.maxZ - z0) / cell));
        for (let j = j0; j <= j1; j++) {
          const z = z0 + (j + 0.5) * cell;
          for (let i = i0; i <= i1; i++) {
            const x = x0 + (i + 0.5) * cell;
            if (!pointInShell(s, x, z)) continue;
            const h = roofHeightAt(s, x, z);
            const k = j * N + i;
            if (h > data[k]) data[k] = h;
          }
        }
      }
    }
  }

  // cabin roofs
  for (const c of shelters.list) {
    const ddx = c.cx - cx, ddz = c.cz - cz, reach = ROOF_MAP_SIZE * 0.75 + c.reach;
    if (ddx * ddx + ddz * ddz > reach * reach) continue;
    for (let j = 0; j < N; j++) {
      const z = z0 + (j + 0.5) * cell;
      for (let i = 0; i < N; i++) {
        const x = x0 + (i + 0.5) * cell;
        const qx = x - c.cx, qz = z - c.cz;
        const lx = qx * c.cosR - qz * c.sinR;
        if (lx < c.minX || lx > c.maxX) continue;
        const lz = qx * c.sinR + qz * c.cosR;
        if (lz < c.minZ || lz > c.maxZ) continue;
        const k = j * N + i;
        if (c.topY > data[k]) data[k] = c.topY;
      }
    }
  }

  rain.roof.needsUpdate = true;
  rain.uniforms.uRoofArea.value.set(x0, z0, ROOF_MAP_SIZE);
  rain.roofCx = cx; rain.roofCz = cz; rain.roofShells = collision.shells; rain.roofShelters = shelters.list;
}

export function rainTick(dt, now) {
  if (!rain) return false;
  // Rain fades on the frame clock, not the physics step.
  const since = rain.fadeAt ? Math.min(Math.max(now - rain.fadeAt, 0), 1000) / 1000 : 0;
  rain.fadeAt = now;
  if (rain.fade !== rain.target) {
    const step = since / RAIN_FADE_S;
    rain.fade = rain.target > rain.fade ? Math.min(rain.fade + step, 1) : Math.max(rain.fade - step, 0);
    rain.uniforms.uAlpha.value = rain.alpha * rain.fade;
  }
  if (rain.fade === 0 && rain.target === 0) { disposeRain(); return true; }
  const player = renderInputs.player;
  const cx = Math.round(player.pos.x / ROOF_MAP_SNAP) * ROOF_MAP_SNAP;
  const cz = Math.round(player.pos.z / ROOF_MAP_SNAP) * ROOF_MAP_SNAP;
  if (cx !== rain.roofCx || cz !== rain.roofCz || rain.roofShells !== collision.shells || rain.roofShelters !== shelters.list) rasterRoofs(cx, cz);

  rainTime = (rainTime + dt) % RAIN_TIME_WRAP;
  rain.uniforms.uTime.value = rainTime;
  rain.uniforms.uCenter.value.copy(player.pos);
  return now - rainClock.drawn >= 1000 / RAIN_FPS_IDLE;
}

export function rainAnimating() {
  return rain !== null;
}
export function populationText() {
  let people = 0, coyotes = 0, deer = 0;
  for (const a of ecosystem.animals) {
    if (!a.alive) continue;
    if (a.type === 'human') people++; else if (a.type === 'coyote') coyotes++; else deer++;
  }
  const parts = [`${fmt(people)} people`];
  if (coyotes || providers.active) parts.push(`${fmt(coyotes)} coyotes`);
  if (deer) parts.push(`${fmt(deer)} deer`);
  parts.push(`${fmt(ecosystem.plants.length)} plants`, `day ${simSky.day}`);
  return parts.join(', ');
}