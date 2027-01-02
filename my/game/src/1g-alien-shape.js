// The alien's anatomy, in metres standing on y 0 and facing +z. Only the left half (x at or above 0) is listed, and the sculptor mirrors it
import {
  ALIEN_TORSO
} from './1-config.js';

// Listed with a short trunk, which is then drawn out by ALIEN_TORSO.addM between the shoulders and the hips
const longer = z => {
  const { fromZ, toZ, addM } = ALIEN_TORSO;
  return z - addM * Math.max(0, Math.min(1, (fromZ - z) / (fromZ - toZ)));
};
const shorter = z => {   // undoes `longer`
  const { fromZ, toZ, addM } = ALIEN_TORSO;
  return z > fromZ ? z : z < toZ - addM ? z + addM : fromZ - (fromZ - z) * (fromZ - toZ) / (fromZ - toZ + addM);
};
const along = ([x, y, z]) => [x, y, longer(z)];
// For a centre and its reach, so a piece across the trunk grows with it
const spanning = ([x, y, z], reach) => {
  const front = longer(z + reach[2]), back = longer(z - reach[2]);
  return { at: [x, y, (front + back) / 2], reach: [reach[0], reach[1], (front - back) / 2] };
};
const behind = ([x, y, z]) => [x, y, z - ALIEN_TORSO.addM];
// Hind feet reach forward under the trunk, so they move back whole
const placed = (bone, point) => bone === 'hindToes' ? behind(point) : along(point);
const longerPiece = piece => {
  if (piece.kind !== 'ball') return { ...piece, from: placed(piece.bone, piece.from), to: placed(piece.bone, piece.to) };
  if (piece.bone === 'hindToes') return { ...piece, at: behind(piece.at) };
  const { at, reach } = spanning(piece.at, piece.r);
  return { ...piece, at, r: reach };
};

// Where each bone turns. Limb bones run to the next one down
const SHORT_JOINTS = {
  body: [0, 2.2, -0.2],
  chest: [0, 2.4, -0.05],
  hips: [0, 2.4, -0.45],
  neck: [0, 2.6, 0.62],
  head: [0, 2.92, 0.9],
  jaw: [0.12, 2.42, 1.52],
  tail0: [0, 2.3, -1.3], tail1: [0, 1.98, -1.68], tail2: [0, 1.5, -1.98], tail3: [0, 1.02, -2.2], tail4: [0, 0.62, -2.42],
  shoulder: [0.4, 2.2, 0.55], elbow: [0.47, 1.6, 0.36], wrist: [0.46, 0.72, 0.5], frontToes: [0.47, 0.13, 0.54],
  hip: [0.28, 2.15, -0.92], knee: [0.42, 1.42, -0.6], hock: [0.42, 0.78, -1.18], hindToes: [0.43, 0.13, -1.0]
};
export const ALIEN_JOINTS = Object.fromEntries(Object.entries(SHORT_JOINTS).map(([name, at]) => [name, along(at)]));
// Each bone's parent. Names in ALIEN_PAIRED exist once per side, with L on the left and R on the right
export const ALIEN_PARENTS = {
  body: null, chest: 'body', hips: 'body', neck: 'chest', head: 'neck', jaw: 'head',
  tail0: 'hips', tail1: 'tail0', tail2: 'tail1', tail3: 'tail2', tail4: 'tail3',
  shoulder: 'chest', elbow: 'shoulder', wrist: 'elbow', frontToes: 'wrist',
  hip: 'hips', knee: 'hip', hock: 'knee', hindToes: 'hock'
};
export const ALIEN_PAIRED = new Set(['jaw', 'shoulder', 'elbow', 'wrist', 'frontToes', 'hip', 'knee', 'hock', 'hindToes']);

// The head is sculpted in its own frame of side, up and forward, pitched down from the crown
const HEAD_AT = [0, 3.06, 0.92], HEAD_PITCH = 31 * Math.PI / 180, HEAD_SCALE = 1.2;
export const headPoint = ([x, up, forward]) => {
  const c = Math.cos(HEAD_PITCH), s = Math.sin(HEAD_PITCH);
  return [HEAD_SCALE * x, HEAD_AT[1] + HEAD_SCALE * (up * c - forward * s), HEAD_AT[2] + HEAD_SCALE * (up * s + forward * c)];
};
export const toHead = ([x, y, z]) => {
  const c = Math.cos(HEAD_PITCH), s = Math.sin(HEAD_PITCH), dy = (y - HEAD_AT[1]) / HEAD_SCALE, dz = (z - HEAD_AT[2]) / HEAD_SCALE;
  return [x / HEAD_SCALE, dy * c + dz * s, dz * c - dy * s];
};

// `bone` owns a piece's skin, and `blend` is how far in metres it melts into the pieces before it. A small blend leaves a crease
const ball = (bone, blend, at, r, tilt = 0) => ({ kind: 'ball', bone, blend, at, r, tilt });
const limb = (bone, blend, from, to, fromR, toR) => ({ kind: 'limb', bone, blend, from, to, fromR, toR });
// A muscle belly between two tendons, `wide` across and `thick` along `facing`
const muscle = (bone, blend, from, to, wide, thick, facing = [1, 0, 0]) => ({ kind: 'muscle', bone, blend, from, to, wide, thick, facing });
const cut = piece => ({ ...piece, cut: true });
const chain = (bone, blend, points) => points.slice(1).map((p, i) => limb(bone, blend, points[i].slice(0, 3), p.slice(0, 3), points[i][3], p[3]));
const J = SHORT_JOINTS;

const TORSO = [
  ball('chest', 0, [0, 2.24, 0.22], [0.42, 0.6, 0.78], -8),
  ball('chest', 0.16, [0, 2.78, 0.42], [0.27, 0.26, 0.5], 10),
  ball('chest', 0.14, [0, 1.76, 0.5], [0.25, 0.27, 0.5], 12),
  limb('body', 0.2, [0, 2.25, -0.25], [0, 2.28, -0.8], 0.36, 0.28),
  ball('hips', 0.16, [0, 2.24, -0.95], [0.3, 0.34, 0.44]),
  limb('chest', 0.1, [0, 2.84, 0.5], [0, 2.66, -0.3], 0.13, 0.12),
  limb('hips', 0.1, [0, 2.66, -0.3], [0, 2.46, -1.12], 0.12, 0.1),
  limb('neck', 0.16, [0, 2.45, 0.66], [0, 2.78, 1.22], 0.4, 0.3)
];
const TORSO_MUSCLES = [
  muscle('chest', 0.028, [0.15, 2.86, 0.42], [0.17, 2.62, -0.45], 0.12, 0.13, [0.3, 1, 0]),
  muscle('hips', 0.028, [0.17, 2.7, -0.15], [0.13, 2.44, -1.1], 0.12, 0.13, [0.3, 1, 0]),
  muscle('chest', 0.022, [0.44, 1.84, 0.32], [0.19, 2.62, -0.5], 0.24, 0.15, [1, 0.35, 0]),
  muscle('chest', 0.022, [0.08, 3.0, 0.62], [0.44, 2.36, 0.4], 0.2, 0.14, [1, 0.8, 0]),
  muscle('chest', 0.022, [0.03, 1.7, 0.92], [0.46, 2.14, 0.66], 0.18, 0.18, [0.3, 0, 1]),
  muscle('chest', 0.02, [0.03, 1.54, 0.72], [0.42, 1.9, 0.5], 0.16, 0.15, [0.4, -0.6, 0.6]),
  muscle('body', 0.024, [0.38, 2.26, -0.1], [0.27, 2.04, -0.85], 0.17, 0.12, [1, -0.2, 0]),
  muscle('body', 0.024, [0.1, 1.66, 0.05], [0.1, 1.95, -0.85], 0.1, 0.12, [0, -1, 0]),
  // Loose skin from the thigh to the belly
  muscle('hip', 0.03, [0.4, 1.46, -0.5], [0.33, 2.12, -0.14], 0.14, 0.035),
  muscle('body', 0.022, [0.37, 1.7, -0.5], [0.25, 1.84, 0.04], 0.1, 0.035, [1, -0.4, 0])
];
const NECK_MUSCLES = [
  muscle('neck', 0.025, [0.1, 1.92, 0.94], [0.27, 2.8, 1.18], 0.1, 0.09, [0.7, 0, 0.7]),
  muscle('neck', 0.025, [0.36, 2.3, 0.72], [0.27, 2.84, 1.1], 0.11, 0.1),
  muscle('neck', 0.03, [0.2, 2.86, 0.6], [0.2, 3.02, 1.05], 0.14, 0.12, [0.7, 0.7, 0]),
  muscle('neck', 0.025, [0.05, 2.02, 1.02], [0.07, 2.6, 1.42], 0.08, 0.08, [0.3, 0, 1])
];
const FRONT_LEG = [
  limb('shoulder', 0.08, J.shoulder, J.elbow, 0.19, 0.13),
  limb('elbow', 0.05, J.elbow, J.wrist, 0.125, 0.082),
  limb('wrist', 0.04, J.wrist, [0.47, 0.17, 0.53], 0.078, 0.088),
  muscle('shoulder', 0.024, [0.28, 2.82, 0.34], [0.53, 1.98, 0.54], 0.25, 0.19),
  muscle('shoulder', 0.018, [0.34, 2.68, 0.62], [0.53, 1.86, 0.68], 0.14, 0.17, [0.8, 0, 0.6]),
  muscle('shoulder', 0.018, [0.4, 2.42, 0.08], [0.51, 1.54, 0.28], 0.18, 0.16, [1, 0, -0.3]),
  muscle('shoulder', 0.014, [0.48, 2.16, 0.3], [0.57, 1.56, 0.36], 0.11, 0.12),
  muscle('shoulder', 0.016, [0.4, 2.24, 0.78], [0.47, 1.52, 0.54], 0.13, 0.13, [0.3, 0, 1]),
  muscle('elbow', 0.014, [0.52, 1.76, 0.48], [0.49, 0.9, 0.56], 0.092, 0.1, [0.4, 0, 1]),
  muscle('elbow', 0.014, [0.45, 1.68, 0.25], [0.45, 0.9, 0.43], 0.1, 0.1, [0, 0, 1]),
  muscle('elbow', 0.011, [0.575, 1.72, 0.38], [0.53, 1.0, 0.48], 0.062, 0.07),
  muscle('elbow', 0.011, [0.38, 1.6, 0.4], [0.41, 0.98, 0.48], 0.068, 0.06),
  limb('elbow', 0.03, [0.48, 1.64, 0.25], [0.51, 1.73, 0.08], 0.07, 0.024),
  ball('wrist', 0.03, J.wrist, [0.098, 0.115, 0.1]),
  ball('wrist', 0.018, [0.46, 0.7, 0.4], [0.046, 0.062, 0.05]),
  // Tendons
  ...[-0.04, 0, 0.04].map(x => limb('wrist', 0.011, [0.465 + 0.7 * x, 0.67, 0.585], [0.47 + 1.3 * x, 0.2, 0.625], 0.018, 0.022)),
  limb('elbow', 0.011, [0.48, 1.1, 0.605], [0.465, 0.76, 0.595], 0.02, 0.018),
  limb('elbow', 0.011, [0.455, 1.1, 0.37], [0.46, 0.74, 0.4], 0.022, 0.018),
  // Veins
  ...chain('elbow', 0.008, [[0.6, 1.62, 0.46, 0.012], [0.595, 1.45, 0.5, 0.013], [0.572, 1.3, 0.49, 0.012], [0.56, 1.12, 0.52, 0.012], [0.535, 0.95, 0.51, 0.01]])
];
const HIND_LEG = [
  limb('hip', 0.08, [0.25, 2.18, -0.9], J.knee, 0.27, 0.13),
  limb('knee', 0.05, J.knee, J.hock, 0.115, 0.068),
  limb('hock', 0.04, J.hock, [0.43, 0.17, -1.01], 0.07, 0.084),
  muscle('hips', 0.024, [0.1, 2.56, -0.7], [0.4, 1.96, -1.2], 0.21, 0.2, [1, 0.5, -0.3]),
  muscle('hip', 0.02, [0.27, 2.46, -0.6], [0.48, 1.4, -0.52], 0.2, 0.19),
  muscle('hip', 0.016, [0.22, 2.34, -0.46], [0.41, 1.42, -0.44], 0.12, 0.13, [0.4, 0, 1]),
  muscle('hip', 0.018, [0.25, 2.34, -1.3], [0.49, 1.3, -0.78], 0.19, 0.17, [1, 0, -0.4]),
  muscle('hip', 0.018, [0.14, 2.18, -1.42], [0.38, 1.26, -0.92], 0.13, 0.14, [0.5, 0, -1]),
  muscle('hip', 0.03, [0.1, 2.0, -0.85], [0.34, 1.45, -0.65], 0.18, 0.12),
  muscle('knee', 0.014, [0.455, 1.54, -0.76], [0.43, 0.92, -1.16], 0.1, 0.12, [1, 0, 0]),
  muscle('knee', 0.012, [0.37, 1.5, -0.78], [0.4, 0.96, -1.12], 0.09, 0.09),
  muscle('knee', 0.012, [0.47, 1.48, -0.55], [0.44, 0.84, -1.07], 0.068, 0.075, [0.5, 0, 1]),
  limb('knee', 0.011, [0.42, 1.08, -1.16], [0.42, 0.82, -1.3], 0.032, 0.03),
  ball('knee', 0.024, [0.44, 1.46, -0.47], [0.07, 0.085, 0.06]),
  ball('hock', 0.03, [0.42, 0.79, -1.2], [0.075, 0.1, 0.09]),
  limb('hock', 0.025, [0.42, 0.83, -1.25], [0.43, 0.94, -1.38], 0.048, 0.018),
  ...[-0.035, 0, 0.035].map(x => limb('hock', 0.011, [0.42 + 0.7 * x, 0.72, -1.09], [0.43 + 1.3 * x, 0.2, -0.92], 0.017, 0.021)),
  ...chain('hip', 0.008, [[0.5, 2.0, -0.62, 0.012], [0.53, 1.85, -0.68, 0.013], [0.535, 1.72, -0.62, 0.012], [0.53, 1.58, -0.66, 0.01]])
];

// The toes splay from the ball of the foot, as [turn out in degrees, length, radius], with one short toe behind
const TOES = [[-32, 0.3, 0.06], [2, 0.37, 0.066], [35, 0.31, 0.06], [165, 0.14, 0.044]];
const toeOf = ([x, , z], [turnDeg, length, r]) => {
  const turn = turnDeg * Math.PI / 180, dx = Math.sin(turn), dz = Math.cos(turn), base = 0.05;
  const along = (share, y) => [x + dx * (base + length * share), y, z + dz * (base + length * share)];
  return { root: along(0, 0.115), knuckle: along(0.55, r * 1.55), tip: along(1, r * 0.86), claw: [along(1.02, r * 0.95), along(1.34, r * 1.0), along(1.62, 0.008)], r };
};
const FEET = [['frontToes', J.frontToes], ['hindToes', J.hindToes]];
const SHORT_TOES = FEET.flatMap(([bone, at]) => TOES.map(toe => ({ bone, ...toeOf(at, toe) })));
export const ALIEN_TOES = SHORT_TOES.map(toe => ({ ...toe, claw: toe.claw.map(point => placed(toe.bone, point)) }));
const FEET_FLESH = [
  ...FEET.map(([bone, [x, , z]]) => ball(bone, 0.05, [x, 0.125, z + 0.02], [0.12, 0.1, 0.14], 12)),
  ...SHORT_TOES.flatMap(({ bone, root, knuckle, tip, r }) => [
    limb(bone, 0.03, root, knuckle, r * 1.1, r), limb(bone, 0.022, knuckle, tip, r * 0.95, r * 0.76),
    ball(bone, 0.018, knuckle, [r * 1.12, r * 1.08, r * 1.12]), ball(bone, 0.016, tip, [r * 0.95, r * 0.86, r * 1.0])
  ])
];

// Short runs between the tail's bones, so it bends as one curve
const TAIL_RUNS = [[0, 2.36, -1.12, 0.25, 'tail0'], [0, 2.22, -1.42, 0.205, 'tail0'], [0, 1.99, -1.68, 0.172, 'tail1'], [0, 1.74, -1.86, 0.15, 'tail1'],
  [0, 1.5, -1.99, 0.132, 'tail2'], [0, 1.25, -2.1, 0.115, 'tail2'], [0, 1.02, -2.2, 0.098, 'tail3'], [0, 0.82, -2.31, 0.082, 'tail3'],
  [0, 0.65, -2.43, 0.064, 'tail4'], [0, 0.54, -2.57, 0.044, 'tail4'], [0, 0.49, -2.73, 0.018, 'tail4']];
const TAIL = [
  ...TAIL_RUNS.slice(1).map((p, i) => limb(TAIL_RUNS[i][4], 0.09, TAIL_RUNS[i].slice(0, 3), p.slice(0, 3), TAIL_RUNS[i][3], p[3])),
  muscle('tail0', 0.022, [0.15, 2.44, -0.95], [0.09, 1.8, -1.8], 0.11, 0.12, [1, 0.4, 0]),
  muscle('tail1', 0.016, [0.11, 2.02, -1.6], [0.06, 1.3, -2.08], 0.075, 0.09),
  // Low knobs over each joint
  ...TAIL_RUNS.slice(2, 9).map(([, y, z, r, bone]) => ball(bone, 0.03, [0, y + r * 0.45, z - r * 0.85], [r * 0.32, r * 0.42, r * 0.3], -30))
];

// Evenly spaced from `first` to `last` along the drawn out trunk
const spread = (count, first, last) => Array.from({ length: count }, (_, i) => longer(first) + (longer(last) - longer(first)) * i / (count - 1));
// Serratus fingers along the ribs
const RIB_MUSCLES = spread(7, 0.04, -0.4).map((z, i) => muscle(i < 4 ? 'chest' : 'body', 0.02, [0.45, 2.14 - 0.015 * i, z], [0.33, 1.76 + 0.025 * i, z + 0.13], 0.055, 0.075));

// Rolled plates down the back, sized and set by points along the spine, as [height, z, size]
const SPINE = [[2.95, 0.19, 1.45], [2.89, -0.07, 1.48], [2.81, -0.33, 1.4], [2.72, -0.58, 1.3], [2.64, -0.82, 1.18], [2.55, -1.05, 1.02]];
const ALIEN_PLATES = spread(8, SPINE[0][1], SPINE[SPINE.length - 1][1]).map(z => {
  const at = shorter(z), i = Math.max(1, SPINE.findIndex(point => point[1] <= at + 1e-6)), [a, b] = [SPINE[i - 1], SPINE[i]], share = (a[1] - at) / (a[1] - b[1]);
  return [a[0] + (b[0] - a[0]) * share, z, a[2] + (b[2] - a[2]) * share];
});
const PLATES = ALIEN_PLATES.flatMap(([y, z, k]) => {
  const bone = z > longer(-0.2) ? 'chest' : 'hips';
  return [
    limb(bone, 0.022, [0, y, z], [0.13 * k, y - 0.045 * k, z], 0.07 * k, 0.06 * k),
    muscle(bone, 0.01, [0, y + 0.045 * k, z + 0.08 * k], [0, y + 0.05 * k, z - 0.15 * k], 0.15 * k, 0.03 * k, [0, 1, 0]),
    limb(bone, 0.008, [0, y + 0.045 * k, z - 0.12 * k], [0.12 * k, y + 0.005 * k, z - 0.115 * k], 0.036 * k, 0.03 * k),
    cut(limb(bone, 0.01, [0.11 * k, y - 0.03 * k, z + 0.005], [0.24 * k, y - 0.07 * k, z + 0.005], 0.03 * k, 0.04 * k))
  ];
});

const head = (piece, pitched = HEAD_PITCH * 180 / Math.PI) => {
  const moved = { ...piece };
  for (const k of ['blend', 'fromR', 'toR', 'wide', 'thick']) if (piece[k]) moved[k] = HEAD_SCALE * piece[k];
  if (piece.r) moved.r = piece.r.map(v => HEAD_SCALE * v);
  for (const k of ['at', 'from', 'to']) if (piece[k]) moved[k] = headPoint(piece[k]);
  if (piece.kind === 'ball') moved.tilt = piece.tilt + pitched;
  if (piece.facing) { const a = headPoint([0, 0, 0]), b = headPoint(piece.facing); moved.facing = b.map((v, i) => v - a[i]); }
  return moved;
};
// The strut runs from the muzzle, clear of the skull, to the horn's socket
export const ALIEN_STRUT = [[0.15, 0.0, 0.92, 0.034], [0.235, 0.02, 0.6, 0.046], [0.35, 0.05, 0.25, 0.056], [0.47, 0.08, -0.08, 0.066], [0.57, 0.11, -0.34, 0.088]];
export const ALIEN_MOUTH = { at: [0, -0.13, 1.28], r: [0.108, 0.205, 0.44] };
export const ALIEN_EYE = { at: [0.158, -0.035, 0.985], r: 0.025 };
const HEAD = [
  ball('head', 0.05, [0, 0.1, 0.1], [0.25, 0.28, 0.58]),
  ball('head', 0.05, [0, 0.13, -0.26], [0.2, 0.2, 0.25]),
  ball('head', 0.14, [0, 0.06, 0.66], [0.175, 0.19, 0.56], 3),
  ball('head', 0.08, [0, 0.0, 1.08], [0.135, 0.15, 0.24], 12),
  limb('head', 0.1, [0, -0.2, 0.12], [0, -0.25, 0.72], 0.19, 0.12),
  muscle('head', 0.025, [0.21, 0.0, 0.08], [0.13, -0.22, 0.72], 0.13, 0.09, [1, -0.2, 0]),
  muscle('head', 0.02, [0.14, 0.2, 0.0], [0.15, 0.06, 0.62], 0.1, 0.06, [1, 0.5, 0]),
  muscle('head', 0.02, [0.13, 0.0, 0.66], [0.12, -0.12, 1.12], 0.085, 0.06, [1, 0, 0]),
  // Twin ridges over the skull and the keel between them
  limb('head', 0.03, [0.1, 0.34, 0.02], [0.085, 0.2, 0.78], 0.03, 0.02),
  limb('head', 0.04, [0, 0.35, -0.2], [0, 0.26, 0.5], 0.035, 0.02),
  ...chain('head', 0.045, ALIEN_STRUT),
  ball('head', 0.05, [0.58, 0.12, -0.36], [0.1, 0.1, 0.14]),
  // The hooked lobe under the socket
  ...chain('head', 0.03, [[0.6, 0.1, -0.36, 0.075], [0.6, -0.04, -0.32, 0.058], [0.56, -0.13, -0.22, 0.04], [0.5, -0.15, -0.12, 0.02]]),
  // The ear's fleshy fold
  ball('head', 0.03, [0.23, -0.13, 0.28], [0.075, 0.075, 0.17], 8),
  cut(ball('head', 0.014, [0.305, -0.13, 0.3], [0.045, 0.034, 0.115], 8)),
  limb('head', 0.01, [0.27, -0.135, 0.22], [0.27, -0.135, 0.36], 0.012, 0.01),
  // Brow and cheek around the eye
  limb('head', 0.02, [0.13, 0.03, 0.86], [0.125, 0.015, 1.1], 0.028, 0.022),
  ball('head', 0.02, [0.13, -0.045, 0.98], [0.04, 0.04, 0.05]),
  cut(ball('head', 0.014, ALIEN_MOUTH.at, ALIEN_MOUTH.r)),
  cut(ball('head', 0.008, [0.172, -0.036, 0.988], [0.03, 0.017, 0.024])),
  cut(ball('head', 0.008, [0.05, 0.125, 1.2], [0.012, 0.02, 0.022]))
];
const JAW = [
  ...chain('jaw', 0.035, [[0.09, -0.15, 0.62, 0.08], [0.115, -0.18, 0.9, 0.07], [0.135, -0.235, 1.12, 0.062], [0.14, -0.31, 1.27, 0.056], [0.13, -0.385, 1.37, 0.05], [0.12, -0.43, 1.43, 0.036]]),
  muscle('jaw', 0.014, [0.15, -0.1, 0.6], [0.165, -0.23, 1.12], 0.05, 0.05)
];

export const ALIEN_FLESH = [
  ...TORSO, ...TORSO_MUSCLES, ...FRONT_LEG, ...HIND_LEG, ...FEET_FLESH, ...TAIL
].map(longerPiece).concat(RIB_MUSCLES, PLATES, NECK_MUSCLES, [...HEAD, ...JAW].map(piece => head(piece)));

// Skin relief. `lines` rise by `depth` metres every `period` along `across`, fading out over `reach` from `at`
// `folds` are round with sharp creases between them, and `waves` are smooth
const folds = (depth, period, at, reach, across, wander = 0.25) => ({ round: true, depth, period, at, reach, across, wander });
const waves = (...args) => ({ ...folds(...args), round: false });
const inHead = line => {
  const [x, y, z] = headPoint(line.at), origin = headPoint([0, 0, 0]), tip = headPoint(line.across);
  return { ...line, at: [x, y, z], reach: line.reach.map(v => HEAD_SCALE * v), across: tip.map((v, i) => v - origin[i]) };
};
export const ALIEN_LINES = [
  waves(0.012, 0.135, [0.45, 2.15, -0.08], [0.3, 0.3, 0.36], [0, -0.35, 1], 0.05),
  folds(0.018, 0.07, [0.15, 1.62, 0.52], [0.34, 0.2, 0.4], [0.5, 1, 0.12], 0.1),
  folds(0.014, 0.075, [0.2, 2.42, 1.08], [0.34, 0.34, 0.26], [0, 1, 0.5], 0.3),
  folds(0.009, 0.05, [0.3, 1.98, -0.55], [0.2, 0.16, 0.26], [0.3, 0.5, 1], 0.35),
  ...[[J.elbow, 0.15], [J.wrist, 0.12], [J.knee, 0.15], [J.hock, 0.11], [[0.47, 0.2, 0.55], 0.1], [[0.43, 0.2, -1.0], 0.1]]
    .map(([at, r]) => folds(0.006, 0.032, at, [r, r, r], [0, 1, 0], 0.25)),
  // Skin gathered over the shoulder, the rump and along the back
  folds(0.009, 0.075, [0.46, 2.3, 0.72], [0.24, 0.3, 0.22], [0.2, 1, -0.5], 0.4),
  folds(0.008, 0.08, [0.3, 2.35, -1.15], [0.3, 0.3, 0.3], [0, 1, -0.7], 0.4),
  folds(0.008, 0.06, [0.28, 2.62, -0.35], [0.2, 0.2, 0.7], [0.1, 0.3, 1], 0.4),
  folds(0.006, 0.07, [0, 1.6, -1.95], [0.3, 0.8, 0.5], [0, 1, 0.45], 0.15),
  inHead(folds(0.016, 0.066, [0.17, 0.22, -0.02], [0.26, 0.26, 0.24], [0.35, 0, 1], 0.3)),
  inHead(folds(0.011, 0.07, [0.05, 0.14, -0.46], [0.26, 0.28, 0.2], [0.3, 1, 0], 0.35)),
  inHead(folds(0.007, 0.05, [0.1, 0.2, 0.55], [0.2, 0.16, 0.34], [0.5, 0, 1], 0.5)),
  inHead(folds(0.011, 0.04, [0.42, 0.06, 0.1], [0.19, 0.16, 0.42], [-0.35, 0, 1], 0.08)),
  inHead(folds(0.008, 0.034, [0.16, -0.06, 0.82], [0.12, 0.14, 0.2], [0, 0.6, 1], 0.35))
].map(line => ({ ...line, ...spanning(line.at, line.reach) }));

// Horns curve back from their sockets, as [side, up, forward] in the head's frame
export const ALIEN_HORN = {
  path: [[0.57, 0.11, -0.34], [0.66, 0.05, -0.68], [0.76, 0.03, -1.06], [0.86, 0.1, -1.46], [0.9, 0.16, -1.68]],
  baseR: 0.112, tipR: 0.012, rings: 44, ringDepth: 0.16, stepsPerRing: 3, sides: 12
};
// Cone teeth under the strut and around the mouth, as shares of each run
export const ALIEN_TEETH = { strut: 17, strutLength: 0.045, mouth: 9, mouthLength: 0.05 };
// Warts over the muzzle and the jaw tips, in the head's frame
export const ALIEN_WARTS = [
  { count: 110, at: [0.05, 0.13, 1.12], reach: [0.1, 0.1, 0.17], size: [0.005, 0.013] },
  { count: 26, at: [0.02, 0.24, 0.72], reach: [0.03, 0.05, 0.3], size: [0.005, 0.01] },
  { count: 60, at: [0.14, -0.35, 1.34], reach: [0.1, 0.12, 0.14], size: [0.005, 0.013] }
];

// sRGB colours
export const ALIEN_COLORS = {
  hide: 0x515154, hideWarm: 0x6a5c4f, hideCool: 0x3c434c, pale: 0xb8a594, rose: 0xa07f78, wet: 0x2a1214, crease: 0x1b1a1d,
  horn: 0x6e5c4c, hornTip: 0x1d1a19, claw: 0xa89886, clawTip: 0x5c5048, tooth: 0xcabf9f, eye: 0x070606
};
// Where the pale skin lies, as [at, reach, strength]
export const ALIEN_PALE = [
  [[0.46, 0.05, 0.7], [0.5, 0.75, 0.62], 0.9],
  [[0.43, 0.05, -0.85], [0.5, 0.72, 0.62], 0.9]
].map(([at, reach, strength]) => [along(at), reach, strength]);
