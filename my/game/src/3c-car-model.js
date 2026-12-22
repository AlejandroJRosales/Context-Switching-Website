// The car's drawn shape, shared by the driven car and the parked ones
import * as THREE from 'three';
import {
  CAR_LEN, CAR_SCALE, CAR_WID, CAR_WHEELBASE, CAR_TRACK, CAR_WHEEL_R, CAR_TOP
} from './1-config.js';
import {
  PaintedParts, softBox, between
} from './3b-painted-parts.js';

// Full-size metres, scaled by CAR_SCALE. The front is at -z, and the bumpers and wheels keep the sizes the physics uses
export const CAR_SHAPE = (() => {
  const S = CAR_SCALE;
  return {
    len: CAR_LEN / S, wid: CAR_WID / S, axles: [-CAR_WHEELBASE / S / 2, CAR_WHEELBASE / S / 2], track: CAR_TRACK / S, wheelR: CAR_WHEEL_R / S,
    archGap: 0.09,
    core: 0.46,                 // half width of the underbody, clear of the front wheels at full lock
    sill: 0.31,
    // [z, height] of the hood, waist and boot, then [z, half width] seen from above
    top: [[-2.15, 0.72], [-2.08, 0.8], [-1.9, 0.85], [-1.0, 0.92], [-0.7, 0.94], [1.5, 0.95], [1.95, 0.91], [2.09, 0.85], [2.15, 0.75]],
    plan: [[-2.15, 0.76], [-2.08, 0.83], [-1.9, 0.875], [-1.6, 0.89], [1.6, 0.89], [1.95, 0.875], [2.09, 0.83], [2.15, 0.77]],
    // [share of the way up the side, share of the half width]
    side: [[0, 0.985], [0.35, 1], [0.7, 1], [0.93, 0.975]],
    deck: [[0.93, -0.012], [0.5, 0.012], [0, 0.02]],   // [share of the half width, height over the side's top]
    // Half width, front z, back z and height of the windows' bottom and top
    windows: [[0.79, -0.98, 1.45, 0.9], [0.66, -0.42, 1.12, 1.39]]
  };
})();
export const CAR_PAINT = { body: 0x9c2f2a, glass: 0x2c3843, trim: 0x2a2c30, dark: 0x141517, tyre: 0x1d1e20, hub: 0x9a9da0, head: 0xf2ecd8, tail: 0xb3261e };
// The driven car is full and the parked ones are light. `tyre` and `hub` are [radius, across] outlines of one side of the wheel
export const CAR_DETAIL = {
  full: {
    archSteps: 10, wheelSides: 12, hubSlots: true,
    tyre: [[0.2, -0.11], [CAR_SHAPE.wheelR - 0.015, -0.1], [CAR_SHAPE.wheelR, -0.06]], hub: [[0, -0.095], [0.11, -0.075], [0.18, -0.08], [0.215, -0.118]]
  },
  light: {
    archSteps: 5, wheelSides: 8, hubSlots: false,
    tyre: [[0.2, -0.1], [CAR_SHAPE.wheelR, -0.1]], hub: [[0, -0.095], [0.215, -0.118]]
  }
};

const GAP = { width: 0.014, proud: 0.006 };   // the door gaps' strips, in metres

// Linear between [x, value] keys
function keyed(keys, x) {
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
  const [x0, a] = keys[i], [x1, b] = keys[i + 1];
  return a + (b - a) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
}

// Rows of points joined into one smooth sheet, with an optional middle point closing each end
function sheet(rows, ends = null) {
  const n = rows[0].length, pos = rows.flat(2), idx = [];
  for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i + 1 < n; i++) {
    const a = r * n + i, b = a + n;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  if (ends) ends.forEach((mid, e) => {
    const c = pos.length / 3, first = e ? (rows.length - 1) * n : 0;
    pos.push(...mid);
    for (let i = 0; i < n; i++) { const a = first + i, b = first + (i + 1) % n; idx.push(c, e ? a : b, e ? b : a); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// `paint` is the body colour, or white for cars that take an instance colour
export function carBodyGeometry(paint, detail) {
  const C = CAR_SHAPE, K = CAR_PAINT, L = C.len / 2, parts = new PaintedParts();
  const archR = C.wheelR + C.archGap, metal = { grain: [2, 2, 2], mottle: 0.1, takesInstanceColor: true }, plain = { grain: [3, 3, 3], mottle: 0.15 };
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const block = (w, h, d, bevel, color, x, y, z, look = plain) => parts.add(softBox(w, h, d, bevel), color, { matrix: at(x, y, z), ...look });
  const trim = (w, h, d, color, x, y, z) => parts.add(new THREE.BoxGeometry(w, h, d), color, { matrix: at(x, y, z), ...plain });
  const bar = (from, to, w, d, color, look) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    parts.add(new THREE.BoxGeometry(w, len, d), color, { matrix: between(from, to), ...look });
  };

  // The side's lower edge follows the sill and climbs over each wheel
  const edgeAt = z => {
    const over = C.axles.map(c => archR * archR - (z - c) * (z - c)).find(h => h > 1e-6);
    return over === undefined ? C.sill : Math.max(C.sill, C.wheelR + Math.sqrt(over));
  };
  const sidePoint = (z, k) => {
    const low = edgeAt(z), [up, out] = C.side[k];
    return [out * keyed(C.plan, z), low + (keyed(C.top, z) - low) * up, z];
  };
  const stations = [...new Set([...C.top, ...C.plan].map(([z]) => z).filter(z => C.axles.every(c => Math.abs(z - c) > archR + 0.03))
    .concat(C.axles.flatMap(c => Array.from({ length: detail.archSteps + 1 }, (_, i) => c - archR * Math.cos(i / detail.archSteps * Math.PI)))))].sort((a, b) => a - b);
  const section = z => {
    const half = [...C.side.map((_, k) => sidePoint(z, k)), ...C.deck.map(([out, lift]) => [out * keyed(C.plan, z), keyed(C.top, z) + lift, z])];
    return [...half, ...half.slice(0, -1).reverse().map(([x, y, w]) => [-x, y, w])];
  };
  parts.add(sheet(stations.map(section), [[0, 0.55, -L - 0.02], [0, 0.55, L + 0.02]]), paint,
    { ...metal, shade: p => 0.72 + 0.28 * Math.min(1, Math.max(0, (p.y - C.sill) / 0.3)) });
  // The floor and wheel wells, from the side's lower edge in to the core and down it
  for (const s of [-1, 1]) {
    const across = stations.map(z => { const y = edgeAt(z); return [[s * 0.98 * keyed(C.plan, z), y, z], [s * C.core, y, z], [s * C.core, C.sill, z]]; });
    parts.add(sheet(s > 0 ? across.reverse() : across), K.dark, plain);   // reversed on the right, so both face outward
  }
  trim(2 * C.core, 0.2, C.len - 0.1, K.dark, 0, C.sill + 0.1, 0);

  const ring = ([half, front, back, y]) => {
    const c = 0.12;
    return [[half, y, front + c], [half, y, back - c], [half - c, y, back], [-half + c, y, back], [-half, y, back - c], [-half, y, front + c], [-half + c, y, front], [half - c, y, front], [half, y, front + c]];
  };
  const [low, high] = C.windows, lowRing = ring(low), highRing = ring(high);
  parts.add(sheet([highRing, lowRing]), K.glass, { grain: [1, 1, 1], mottle: 0.12, shade: p => p.y > 1 ? 1.25 : 0.9 });
  // Pillars at the four corners and between the doors
  for (const i of [0, 1, 4, 5]) bar(lowRing[i], highRing[i], 0.07, 0.09, paint, metal);
  for (const s of [-1, 1]) bar([s * low[0], low[3], 0.45], [s * high[0], high[3], 0.4], 0.05, 0.08, paint, metal);
  const roofLen = high[2] - high[1];
  block(2 * high[0] + 0.06, 0.09, roofLen + 0.08, 0.04, paint, 0, CAR_TOP / CAR_SCALE - 0.045, (high[1] + high[2]) / 2, metal);

  for (const s of [-1, 1]) {
    // The door gaps, laid just proud of the side
    for (const z of [-0.6, 0.45, 0.86]) {
      const edge = dz => C.side.map((_, k) => { const [x, y] = sidePoint(z, k); return [s * (x + GAP.proud), y, z + dz]; });
      parts.add(sheet([edge(-s * GAP.width / 2), edge(s * GAP.width / 2)]), K.dark, plain);   // the row order makes both sides face outward
    }
    for (const z of [0.3, 0.74]) trim(0.03, 0.03, 0.13, K.trim, s * 0.885, 0.8, z);
    block(C.wid + 0.02, 0.17, 0.16, 0.06, K.trim, 0, 0.42, s * (L - 0.02));
    trim(0.32, 0.15, 0.08, K.head, s * 0.57, 0.655, -L + 0.005);
    trim(0.3, 0.13, 0.08, K.tail, s * 0.58, 0.68, L - 0.005);
  }
  trim(0.7, 0.11, 0.06, K.dark, 0, 0.65, -L);
  return parts.geometry();
}

export function carWheelGeometry(detail) {
  const K = CAR_PAINT, parts = new PaintedParts(), look = { grain: [4, 4, 4], mottle: 0.15 };
  const turned = (outline, color) => parts.add(new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), detail.wheelSides), color, look);
  const mirrored = outline => outline.map(([r, y]) => [r, -y]).reverse();
  turned([...detail.tyre, ...mirrored(detail.tyre)], K.tyre);
  for (const outline of [detail.hub, mirrored(detail.hub)]) turned(outline, K.hub);
  // Dark slots, so the wheel can be seen turning
  if (detail.hubSlots) for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
    const a = i / 5 * 2 * Math.PI;
    parts.add(new THREE.PlaneGeometry(0.045, 0.045).rotateX(-s * Math.PI / 2), K.dark, { matrix: new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.145, s * 0.086, Math.sin(a) * 0.145), ...look });
  }
  const g = parts.geometry();
  g.rotateZ(Math.PI / 2);
  return g;
}
