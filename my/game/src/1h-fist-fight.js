// How people fight with their fists, heavy, close and guarded. Change the style here, since 7i and the shader only read it
// Lengths are rig units and angles radians. Everything is written for the left fist and mirrored for the right

// The stance between blows. A hand is [inward, up, forward] of its own shoulder
export const FIST_STANCE = {
  twist: 0.22,                 // the left shoulder leads
  lean: 0.1, sink: 1.3, chinDown: 0.14,
  feetApart: 2.6,              // the left foot this far ahead and the right this far behind
  lead: { hand: [2.3, 2.1, 7.0], elbow: 0.25 }, rear: { hand: [2.7, 1.8, 5.0], elbow: 0.2 },
  sway: { perS: 5.5, sink: 0.35, roll: 0.035 }
};
// The shares of one body angle that reach other parts
export const FIST_BODY = {
  hipShare: 0.5,               // of the chest's twist
  shiftPerLean: 5,             // the hips go forward with the lean, over planted feet
  stillSwing: 0.3,             // a walk swing this wide hands the legs back to the walk
  headKeeps: 0.85              // of the twist the head turns back, so the eyes stay on the other person
};
// `elbow` runs from 0 tucked down to 1 raised level
// `aim` moves the hand from its place on the body to the target, and `past` is [outward, up, forward] of the target
// `snap` speeds up into its key, so a blow is fastest as it lands
export const FIST_LAND_AT = 0.38;   // share of the move
const LOADED_AT = 0.15, THROUGH_AT = 0.5;
// The target is a share of the other person's height, with how far out to the side and how far short of their middle
export const FIST_PUNCHES = [
  {
    name: 'straight', target: { height: 0.878, out: 0.3, short: 3.0 }, keys: [
      { t: LOADED_AT, twist: -0.3, lean: 0, roll: 0, sink: 0.4, hand: [1.2, 0.9, 3.2], elbow: 0.3, aim: 0, past: [0, 0, 0] },
      { t: FIST_LAND_AT, twist: 0.5, lean: 0.04, roll: 0.05, sink: 0.6, hand: [2, 2, 8], elbow: 0.6, aim: 1, past: [0, 0, 0], snap: true },
      { t: THROUGH_AT, twist: 0.62, lean: 0.08, roll: 0.06, sink: 0.7, hand: [2, 2, 8], elbow: 0.55, aim: 1, past: [-0.4, -0.3, 1.2] }
    ]
  },
  {
    name: 'hook', target: { height: 0.878, out: 2.5, short: 0.9 }, keys: [
      { t: LOADED_AT, twist: -0.55, lean: 0.03, roll: 0.06, sink: 1.1, hand: [-3.2, 0.2, 3.0], elbow: 0.8, aim: 0, past: [0, 0, 0] },
      { t: FIST_LAND_AT, twist: 0.7, lean: 0.1, roll: -0.08, sink: 0.7, hand: [0, 2, 7], elbow: 1, aim: 1, past: [0, 0, 0], snap: true },
      { t: THROUGH_AT, twist: 0.95, lean: 0.12, roll: -0.1, sink: 0.9, hand: [4, 2, 6], elbow: 1, aim: 1, past: [-4.5, -0.6, -1.2] }
    ]
  },
  {
    name: 'body', target: { height: 0.66, out: 1.6, short: 3.2 }, keys: [
      { t: LOADED_AT, twist: -0.4, lean: 0.12, roll: -0.2, sink: 2.4, hand: [-1.0, -4.6, 1.6], elbow: 0.3, aim: 0, past: [0, 0, 0] },
      { t: FIST_LAND_AT, twist: 0.45, lean: 0.18, roll: -0.14, sink: 2.6, hand: [1, -4, 6], elbow: 0.35, aim: 1, past: [0, 0, 0], snap: true },
      { t: THROUGH_AT, twist: 0.6, lean: 0.2, roll: -0.1, sink: 2.2, hand: [2, -3, 6], elbow: 0.4, aim: 1, past: [-1.0, 0.8, 1.0] }
    ]
  },
  {
    name: 'uppercut', target: { height: 0.838, out: 0.2, short: 2.2 }, keys: [
      { t: LOADED_AT, twist: -0.4, lean: 0.16, roll: -0.12, sink: 2.9, hand: [1.0, -6.4, 2.2], elbow: 0.1, aim: 0, past: [0, 0, 0] },
      { t: FIST_LAND_AT, twist: 0.45, lean: 0.02, roll: 0.06, sink: 0.3, hand: [2, 0, 6], elbow: 0.15, aim: 1, past: [0, 0, 0], snap: true },
      { t: THROUGH_AT, twist: 0.6, lean: -0.06, roll: 0.1, sink: -0.3, hand: [2, 4, 6], elbow: 0.25, aim: 1, past: [-0.5, 2.3, 0.2] }
    ]
  },
  {
    name: 'overhand', target: { height: 0.9, out: 1.2, short: 2.2 }, keys: [
      { t: LOADED_AT, twist: -0.75, lean: -0.1, roll: -0.08, sink: 0.6, hand: [-3.4, 2.8, -1.6], elbow: 0.9, aim: 0, past: [0, 0, 0] },
      { t: FIST_LAND_AT, twist: 0.6, lean: 0.24, roll: 0.16, sink: 1.5, hand: [1, 3, 7], elbow: 0.8, aim: 1, past: [0, 0, 0], snap: true },
      { t: THROUGH_AT, twist: 0.85, lean: 0.34, roll: 0.2, sink: 2.4, hand: [3, -1, 6], elbow: 0.6, aim: 1, past: [-2.2, -4.5, 0.6] }
    ]
  }
];
// What a landed blow does to the person hit, in the same order. `back` goes the way the blow does and `across` with its swing
// `fold` bends the body forward whichever way the blow came from
export const FIST_HITS = {
  inS: 0.05, outS: 0.42,
  guard: 0.75,                 // how far someone who was not fighting brings their hands up
  handsDrop: [0, -2.6, -1.2],
  byPunch: [
    { back: 0.2, across: 0.06, spin: 0.15, fold: 0, sink: 0.5, headBack: 0.5, headAcross: 0.15, headDown: 0 },
    { back: 0.08, across: 0.2, spin: 0.42, fold: 0.04, sink: 0.9, headBack: 0.1, headAcross: 0.85, headDown: 0.1 },
    { back: 0, across: 0.1, spin: 0.15, fold: 0.28, sink: 1.9, headBack: 0, headAcross: 0.1, headDown: 0.3 },
    { back: 0.26, across: 0.04, spin: 0.08, fold: 0, sink: -0.2, headBack: 0.72, headAcross: 0.1, headDown: 0 },
    { back: 0.04, across: 0.14, spin: 0.3, fold: 0.2, sink: 2.0, headBack: 0, headAcross: 0.4, headDown: 0.5 }
  ]
};
// The sim lets people fight nearly chest to chest, so they are drawn stepped back to `apart`, or stepping in from farther off
// `emptyAir` is how far a punch at nobody goes, and `aside` how far off straight ahead one can
export const FIST_REACH = { apart: 17.2, stepIn: 7, emptyAir: 17.2, aside: 0.8 };
export const FIST_TURN_RATE = 9;       // rad/s, a fighter squaring up
export const FIST_FALL_BLEND_S = 0.1;  // from the last pose into the ragdoll
// A closed hand, by what is left of the finger length and how much wider it gets
export const FIST_CLOSED = { knuckles: 0.45, fingers: 0.15, width: 2.5, centre: 0.452 };
