// The deer and coyote bodies and coats, as rings and colours the renderer builds meshes from
import {
  QUADRUPED_FOOT_R
} from './1-config.js';

// Spine rings are [y, z, tilt deg, half width, back, belly, side shares], limb points [x, y, z, half width, half depth]
const DEER_TAIL = { paint: 'tail', sides: 4, open: 'start', start: [3, -9.4], end: [-3.4, -11.6], rings: [
  [2.6, -10, 60, 0.8, 0.5, 0.6], [0.6, -11.1, 74, 1.1, 0.55, 0.6], [-1.8, -11.6, 82, 0.85, 0.4, 0.45]] };
// Barrel to rump, the same on both sexes
const DEER_REAR_RINGS = [
  [0.33, -2.6, 4.6, 4.3, 4.94, 4.94, [0.7, 1, 0.8]],
  [1.17, -6.22, 5.1, 4.1, 4.25, 4.79, [0.7, 1, 0.86]],
  [1.43, -8.95, 0.8, 3.1, 3.17, 3.73],
  [1.44, -10.2, 0, 1.7, 1.67, 2.04]
];
// `open` leaves off an end cap that sits inside the body
const deerBody = (start, frontRings) => ({
  spines: [{ paint: 'body', sides: 8, girth: 4, open: 'start', start, end: [1.1, -10.7], rings: [...frontRings, ...DEER_REAR_RINGS] }, DEER_TAIL]
});
// The front leg's top ring is hidden in the shoulder, so it is only for hits
const DEER_LEGS = {
  legF: {
    spines: [{ paint: 'leg', sides: 5, girth: 3, drawn: [1, 2, 3, 4, 5], mirrored: true, flatEnd: true, start: [11, 0], end: [-6.5, 0.2], rings: [
      [10, -0.2, 90, 0.9, 1.6, 1.4], [6.6, -0.1, 90, 1.4, 1.9, 1.7], [3, -0.1, 90, 1.15, 1.35, 1.2], [-0.4, 0.1, 90, 0.72, 0.75, 0.75],
      [-4.6, 0, 90, 0.5, 0.55, 0.5], [-6.5, 0.2, 90, QUADRUPED_FOOT_R.deer, 0.75, 0.95]] }]
  },
  legB: {
    spines: [{ paint: 'leg', sides: 5, girth: 3, open: 'start', mirrored: true, flatEnd: true, start: [11.6, 0.4], end: [-6.5, -0.7], rings: [
      [10.6, 0.3, 90, 0.9, 2, 2.2], [7, 0.2, 90, 1.5, 2.9, 2.9], [3, 0, 90, 1.25, 1.75, 1.8], [-0.6, -1.7, 90, 0.65, 0.85, 0.8],
      [-4.6, -1, 90, 0.5, 0.55, 0.5], [-6.5, -0.7, 90, QUADRUPED_FOOT_R.deer, 0.75, 0.95]] }]
  }
};
// A tine's only ring sits on a beam point, so it always touches the beam
const DEER_BEAM = [[0.7, 4, 3.2], [0.85, 4.7, 3.1, 0.68, 0.7], [2, 7.5, 1.7, 0.57, 0.59], [3.4, 9.7, 0.3, 0.55, 0.57], [4.1, 10.9, 1.6, 0.5, 0.52],
  [4.3, 11.5, 3.6, 0.4, 0.4], [3.7, 12.1, 6.3]];
const deerTine = (beamPoint, tip, r) => {
  const [x, y, z] = DEER_BEAM[beamPoint];
  return { paint: 'antler', sides: 3, open: 'start', path: [[x, y - 0.5, z], [x, y, z, r, r], tip] };
};
// Undrawn rings 1, 3 and 7 still place paint and hits, and 7 keeps the neck's hit capsule off the face
const DEER_HEAD_DRAWN = [0, 2, 4, 5, 6, 8, 9];
// A negative `cup` hollows the front, which points along `facing`
const DEER_EAR = { paint: 'ear', sides: 4, open: 'end', cup: -0.45, facing: [0.55, 0, 0.83] };
// The first `skullRings` head rings count as headshots, and the rest are neck
const COYOTE = {
  joints: { head: [0, 2, 8.5], legF: [2.2, -1.5, 6.5], legB: [2.2, -1.5, -6.5] },
  body: {
    spines: [
      { paint: 'body', sides: 6, open: 'start', drawn: [0, 3, 6, 8], start: [4.4, 8], end: [0.8, -9.6], rings: [
        [4.1, 7.6, 42, 2.1, 1.85, 2.4], [3.6, 7.2, 40, 2.5, 2.2, 2.9], [2.3, 5.8, 32, 3, 2.7, 4], [0.9, 3.9, 16, 3.4, 3.1, 4.3], [0, 0.5, 0, 3.5, 3.2, 3.6],
        [0.2, -3.5, 0, 3.1, 2.9, 2.5], [0.2, -6.4, 0, 3.1, 3, 2.5], [0.4, -8.4, 0, 2.3, 2.5, 2.4], [0.7, -9.3, 0, 1.2, 1.4, 1.4]] },
      { paint: 'tail', sides: 4, open: 'start', drawn: [0, 2], start: [2, -8], end: [-6.4, -15], rings: [
        [1.5, -9, 40, 0.85, 0.8, 0.8], [0.2, -10.6, 50, 1.3, 1.2, 1.2], [-2.2, -12.6, 52, 1.65, 1.5, 1.5], [-4.8, -14.2, 60, 1.15, 1, 1.05]] }]
  },
  head: {
    spines: [{ paint: 'head', sides: 6, open: 'end', drawn: [0, 3, 4, 6, 8], skullRings: 6, start: [3.4, 9], end: [-0.6, -3.6], rings: [
      [3.5, 8.7, 4, 0.65, 0.6, 0.65], [3.6, 7.8, 5, 0.95, 0.85, 0.95], [3.8, 6.4, 8, 1.2, 1.05, 1.2], [4.4, 5, 14, 1.85, 1.45, 1.55],
      [4.6, 3.6, 14, 2.15, 1.75, 1.8], [4.1, 1.8, 30, 2.3, 1.75, 2.2], [2.9, 0, 40, 2.4, 2, 2.65], [1.8, -1.1, 42, 2.4, 2.1, 2.75],
      [0.2, -2.6, 36, 2.5, 2.2, 2.9]] }],
    limbs: [{ paint: 'ear', sides: 3, open: 'end', path: [[2.1, 9.3, 2.9], [1.65, 7, 3.1, 0.95, 0.42], [1.35, 5.8, 3.2, 1.05, 0.6], [1.2, 5, 3.2]] }]
  },
  legF: {
    spines: [{ paint: 'leg', sides: 4, drawn: [1, 5, 7], start: [7, 0], end: [-5, 0.3], rings: [
      [6.4, 0, 90, 0.8, 1.2, 1.2], [4.4, 0, 90, 1.15, 1.7, 1.7], [2.2, 0, 90, 1, 1.2, 1.2], [0.2, 0, 90, 0.75, 0.85, 0.85],
      [-1.6, 0, 90, 0.62, 0.7, 0.7], [-3.6, 0, 90, 0.55, 0.62, 0.62], [-4.3, 0.3, 90, 0.8, 0.8, 1.2], [-5, 0.3, 90, QUADRUPED_FOOT_R.coyote, 0.9, 1.5]] }]
  },
  legB: {
    spines: [{ paint: 'leg', sides: 4, drawn: [1, 4, 7], start: [7.4, 0], end: [-5, 0.3], rings: [
      [6.8, 0, 90, 0.8, 1.6, 1.6], [4.6, 0.1, 90, 1.3, 2.2, 2.2], [2.4, 0.4, 90, 1.1, 1.6, 1.7], [0.6, -0.4, 90, 0.75, 0.95, 1],
      [-0.9, -1.2, 90, 0.6, 0.75, 0.7], [-3.4, -0.3, 90, 0.55, 0.62, 0.62], [-4.3, 0.2, 90, 0.8, 0.8, 1.2],
      [-5, 0.3, 90, QUADRUPED_FOOT_R.coyote, 0.9, 1.5]] }]
  }
};
export const QUADRUPED_SHAPE = {
  // Head and body share one neck ring, and each runs on just inside the other
  deer: {
    male: {
      ...DEER_LEGS,
      joints: { head: [0, 4.5, 10.4], legF: [2.5, -2, 6], legB: [2.6, -2, -7] },
      body: deerBody([8.5, 11.6], [
        [5.43, 11.07, 22.9, 2.3, 2.74, 2.53],
        [4.38, 10.46, 27.3, 2.75, 3.4, 3.13],
        [1.71, 8.63, 29.8, 3.35, 4.89, 4.16, [0.64, 1, 0.74]],
        [0.23, 6.4, 26.4, 4.1, 5.6, 5.17, [0.66, 1, 0.82]],
        [-0.05, 2.8, 16.9, 4.35, 5.49, 5.49, [0.7, 1, 0.84]]
      ]),
      head: {
        spines: [{ paint: 'head', sides: 8, girth: 4, open: 'end', drawn: DEER_HEAD_DRAWN, skullRings: 7, start: [1.65, 7.7], end: [-2.5, -1.8], rings: [
          [1.61, 7.6, -26, 0.62, 0.57, 0.78],
          [1.91, 6.86, -26, 0.85, 0.76, 0.93, [0.62, 1, 0.7]],
          [2.29, 5.95, -26, 1, 0.92, 1.13, [0.6, 1, 0.74]],
          [2.58, 5.08, -26, 1.32, 1.35, 1.65, [0.66, 1, 0.8]],
          [3.34, 4.19, -26, 1.85, 1.4, 2.6, [0.86, 0.97, 0.82]],
          [3.42, 2.67, -3.7, 1.95, 1.94, 2.67, [0.8, 1, 0.74]],
          [2.35, 1.6, 19.2, 2.1, 2.44, 2.44],
          [1.53, 1.05, 22.6, 2.3, 2.73, 2.73],
          [-0.12, 0.06, 27.3, 2.75, 3.4, 3.13],
          [-1.49, -0.91, 26.2, 2.85, 3.94, 3.64]
        ] }],
        limbs: [{ ...DEER_EAR, path: [[4.6, 7.4, 0.2], [3.7, 6.7, 0.35, 0.8, 0.5], [2.5, 5.7, 0.8, 1.15, 0.6], [0.8, 3.7, 1.3, 0.8, 0.6], [0.5, 3.3, 1.3]] }]
      },
      antlers: {
        limbs: [
          { paint: 'antler', sides: 3, open: 'start', path: DEER_BEAM },
          deerTine(2, [1.7, 9.6, 3.1], 0.36), deerTine(3, [3.7, 13.9, -1], 0.42), deerTine(4, [4.2, 15, 1.7], 0.42), deerTine(5, [4.4, 14.5, 4.4], 0.36)]
      }
    },
    female: {
      ...DEER_LEGS,
      joints: { head: [0, 6, 8.9], legF: [2.35, -2, 6], legB: [2.6, -2, -7] },
      body: deerBody([10, 9.7], [
        [7.23, 9.4, 33.7, 1.45, 1.89, 1.89],
        [6, 8.85, 35.4, 1.75, 2.33, 2.33],
        [3.01, 7.58, 35.3, 2.4, 3.6, 3.32, [0.64, 1, 0.74]],
        [1.15, 6, 29.6, 3.65, 4.66, 4.66, [0.64, 1, 0.82]],
        [0.25, 2.7, 17, 4.2, 5.12, 5.12, [0.7, 1, 0.84]]
      ]),
      head: {
        spines: [{ paint: 'head', sides: 8, girth: 4, open: 'end', drawn: DEER_HEAD_DRAWN, skullRings: 7, start: [2.35, 8.1], end: [-2, -1.5], rings: [
          [2.39, 8.04, -25, 0.55, 0.55, 0.75],
          [2.66, 7.34, -25, 0.74, 0.78, 0.95, [0.62, 1, 0.7]],
          [3.21, 6.08, -25, 0.92, 1.08, 1.32, [0.6, 1, 0.74]],
          [3.71, 4.88, -25, 1.22, 1.49, 1.82, [0.66, 1, 0.8]],
          [4.45, 3.8, -25, 1.58, 1.42, 2.43, [0.86, 0.97, 0.8]],
          [4.41, 2.59, -6.9, 1.6, 1.76, 2.42, [0.8, 1, 0.74]],
          [3.15, 1.53, 29.3, 1.45, 1.89, 1.89],
          [2.03, 0.97, 31.9, 1.55, 2.03, 2.03],
          [0, -0.05, 35.4, 1.75, 2.33, 2.33],
          [-1.25, -0.63, 35.6, 1.85, 2.71, 2.71]
        ] }],
        limbs: [{ ...DEER_EAR, path: [[3.9, 8.6, 0.8], [3.1, 7.8, 0.9, 0.85, 0.5], [2, 6.7, 1.2, 1.2, 0.6], [0.6, 4.6, 1.6, 0.8, 0.55], [0.4, 4.2, 1.6]] }]
      }
    }
  },
  coyote: { male: COYOTE, female: COYOTE }
};
// Fields ending in `Pale` are shares of `pale`, `tailTip` and `hoof` are [darkness, start v], and `At` fields body rings
const DEER_LOOK = {
  pale: 0xe9dfcd, saddle: 0.22, bellyTo: 0.2, rumpPale: 0.9, legPale: 0, innerLegPale: 0.75, tailPale: 0.95, tailTip: [0, 1],
  shadeAt: [3.6, 6.6], saddleAt: [1.5, 4], bellyAt: [3.4, 4.2],
  // In `face`, `greyTo`, `pad`, `band`, `chinTo` and `throat` are head rings
  face: { grey: 0x6a5c4d, greyShare: 0.8, jawPale: 0.35, eyePale: 0.3, greyTo: [2.5, 6], pad: 0.5, band: [0.75, 1.3], chinTo: 2.4, throat: [5.3, 7.3] },
  hoof: [0.8, 0.94], earInner: 0xd9c4ae, antler: 0xb99a70
};
const COYOTE_LOOK = {
  pale: 0xdccfb8, saddle: 0.45, bellyTo: 0.5, rumpPale: 0, legPale: 0.35, innerLegPale: 0, tailPale: 0.4, tailTip: [0.75, 0.7],
  shadeAt: [3.7, 6.4], saddleAt: [1.5, 4], bellyAt: [3, 4],
  muzzle: { paleRing: 2.4, paleTo: 0.6, noseRing: 0.3 }, eye: [3.45, 0.19, 0.036, 0.02], iris: 0x8a6420,
  hoof: [0.6, 0.97], earInner: 0xcdb596
};
// `eye` is [head ring, u, half size in u, half size in v]
export const QUADRUPED_LOOK = {
  deer: { male: { ...DEER_LOOK, eye: [4, 0.2, 0.022, 0.042] }, female: { ...DEER_LOOK, eye: [4, 0.2, 0.024, 0.044], face: { ...DEER_LOOK.face, grey: 0x7c6957, greyShare: 0.7, greyTo: [1.6, 4.6] } } },
  coyote: { male: COYOTE_LOOK, female: COYOTE_LOOK }
};
