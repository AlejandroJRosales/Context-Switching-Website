// Paints the skin, clothes and coats into texture atlases
import * as THREE from 'three';
import {
  HUMAN_ATLAS, HUMAN_FACE_VARIANTS, HUMAN_OUTFIT_TILES, HUMAN_HAIR, QUADRUPED_TILE, QUADRUPED_RECTS
} from './1-config.js';
import {
  QUADRUPED_SHAPE, QUADRUPED_LOOK
} from './1d-animal-shapes.js';
import {
  smoothstep
} from './2-core.js';
import {
  ringMarks
} from './7j-figure-geometry.js';

const texelHash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const blotch = (x, y) => {
  const fx = x / 7, fy = y / 7, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const a = texelHash(ix, iy), b = texelHash(ix + 1, iy), c = texelHash(ix, iy + 1), d = texelHash(ix + 1, iy + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
};
const ss = smoothstep;   // kept short, since nearly every term the painters below add uses it
const tent = (x, w) => Math.max(0, 1 - Math.abs(x) / w);
const fold = (u, v) => Math.max(0, Math.sin(u * 47 + v * 13 + Math.sin(u * 9 + v * 5) * 2) - 0.55) * 2.2;

const texel = {
  r: 0, g: 0, b: 0,
  s: 0, t: 0, p: 0,   // skin, shirt and pants shares
  h: 0,
  col: 0              // in scale-1 texels
};
export const tint = (g, ch) => { texel.r = texel.g = texel.b = g; texel.s = +(ch === 0); texel.t = +(ch === 1); texel.p = +(ch === 2); texel.h = 0; };
const over = (hex, a = 1, k = 1) => {
  texel.r += (((hex >> 16) & 255) / 255 * k - texel.r) * a; texel.g += (((hex >> 8) & 255) / 255 * k - texel.g) * a; texel.b += ((hex & 255) / 255 * k - texel.b) * a;
  texel.s *= 1 - a; texel.t *= 1 - a; texel.p *= 1 - a; texel.h *= 1 - a;
};
// Mask alpha is read only by the billboard bake
const overHair = (hex, a = 1, k = 1) => { over(hex, a, k); texel.h += a; };
const shade = k => { texel.r *= k; texel.g *= k; texel.b *= k; };

const IRIS = [0x2a1c12, 0x3b2a1b, 0x41606e, 0x4a3a20];
// 0.5 is the face in u, and hv runs from crown to chin
const paintHead = (u, hv, fem, v4, hair) => {
  const th = (u - 0.5) * 2 * Math.PI, a = Math.abs(th);
  tint(0.86 + 0.05 * ss(0.5, 0, a) - 0.12 * ss(1.0, 2.2, a)
    - 0.12 * tent(hv - 0.5, 0.08) * tent(a - 0.42, 0.26)
    + 0.07 * tent(a, 0.09) * ss(0.45, 0.6, hv) * ss(0.75, 0.68, hv)
    - 0.18 * tent(hv - 0.735, 0.03) * tent(a, 0.16)
    - 0.08 * tent(hv - 0.85, 0.05) * tent(a, 0.25)
    + 0.05 * tent(a - 0.65, 0.25) * tent(hv - 0.64, 0.08)
    - 0.14 * ss(0.86, 1.0, hv), 0);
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
  if (!fem && v4 === 2 && hv > 0.7 && a < 1.5 && !(a < 0.26 && hv > 0.78 && hv < 0.84)) shade(1 - 0.45 * ss(0.7, 0.78, hv));
  const hlAt = a => {
    let l = fem ? 0.17 + 0.83 * ss(0.72, 1.0, a) : 0.2 + 0.28 * ss(0.45, 1.15, a) + 0.4 * ss(1.75, 2.5, a);
    if (!fem && a > 1.12 && a < 1.38) l = Math.max(l, 0.62);
    if (fem && v4 === 1) l = Math.max(l, 0.33 * ss(0.55, 0.25, a));
    return l;
  };
  const hl = hlAt(a);
  // Hair edge texels stay skin-tinted so filtering never greys
  if (hv < hl) {
    if (hv > hl - 0.03 || hv > Math.min(hlAt(a - 0.05), hlAt(a + 0.05))) tint(0.2, 0);
    else overHair(hair, 1, 0.8 + 0.32 * texelHash(texel.col >> 1, v4) - 0.25 * ss(hl - 0.08, hl, hv) + 0.18 * tent(hv - 0.12, 0.08) * ss(1.6, 0, a));
  }
};
const paintNeck = (u, v, fem, hair) => {
  const a = Math.abs((u - 0.5) * 2 * Math.PI);
  tint(0.7 + 0.14 * ss(0, 0.6, v) - 0.08 * ss(1.0, 2.6, a) - 0.1 * ss(0.8, 1, v), 0);
  if ((fem && a > 1.9) || (!fem && a > 2.3 && v < 0.3)) overHair(hair, 1, 0.72 + 0.25 * texelHash(texel.col >> 1, 9));
};

// u is 0 at the back, 0.25 outer, 0.5 front, 0.75 inner
const SHOES = [[0xd8d5ce, 0xe9e7e1], [0x4a2f1d, 0x2a1d14], [0x2c2521, 0x1c1714], [0x484b53, 0xdcdad4], [0xd8d5ce, 0xe9e7e1], [0x1c1a19, 0x131211]];
const sides = u => Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75));
const paintTorso = (u, v, k) => {
  const f = Math.abs(u - 0.5), sd = sides(u), back = Math.min(u, 1 - u);
  let g = 0.88 + 0.08 * ss(0.3, 0.05, v) - 0.08 * ss(0.1, 0, sd)
    - 0.3 * ss(0.07, 0, sd) * tent(v - 0.56, 0.14)
    - 0.07 * tent(v - 0.64, 0.05) * ss(0.2, 0.05, f)
    - 0.12 * ss(0.88, 1, v) - 0.1 * ss(0.72, 0.95, v) * fold(u, v);
  if (k === 2) g *= 0.86;
  tint(g, 1);
  if (k === 0 && v < 0.05) shade(0.8);
  if (k === 1) {
    if (v < 0.13 && f < 0.09) shade(v > 0.11 || f > 0.08 ? 0.72 : 1.06);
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

// `alphaOf` picks what the paint's alpha holds
function atlasPainter(size, scale = 1, alphaOf = () => 1) {
  const S = size * scale, paint = new Uint8ClampedArray(S * S * 4), mask = new Uint8ClampedArray(S * S * 4);
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;   // one sequence, so the regions' order matters
  // Kept in scale-1 texels so stripes and stains keep their size
  const region = (x0, y0, w, h, paintAt) => {
    const W = w * scale, H = h * scale;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      texel.col = Math.floor(x / scale);
      paintAt((x + 0.5) / W, (y + 0.5) / H);
      const X = x0 * scale + x, Y = y0 * scale + y, i = (Y * S + X) * 4;
      const k = (1 + (rnd() - 0.5) * 0.07) * (0.96 + 0.08 * blotch(X / scale, Y / scale)) * 255;
      paint[i] = texel.r * k; paint[i + 1] = texel.g * k; paint[i + 2] = texel.b * k; paint[i + 3] = alphaOf(texel) * 255;
      mask[i] = texel.s * 255; mask[i + 1] = texel.t * 255; mask[i + 2] = texel.p * 255; mask[i + 3] = texel.h * 255;
    }
  };
  const texture = (data, srgb) => {
    const t = new THREE.DataTexture(new Uint8Array(data.buffer), S, S, THREE.RGBAFormat);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  };
  return { region, paint: () => texture(paint, true), mask: () => texture(mask, false) };
}

// Grey, so the mask can tint each person (r skin, g shirt, b pants)
export function paintHumanAtlas(scale = 1) {
  const atlas = atlasPainter(HUMAN_ATLAS, scale), region = atlas.region;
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
  return { paint: atlas.paint(), mask: atlas.mask() };
}

// `back` is 1 along the spine and 0 along the belly, and `at` turns a ring index into v
const QUADRUPED_FACES = {
  deer: look => (u, v, at) => {
    const back = Math.abs(u - 0.5) * 2, around = Math.min(u, 1 - u), F = look.face;
    tint(0.9, 0);
    const grey = F.greyShare * ss(at(F.greyTo[1]), at(F.greyTo[0]), v);
    over(F.grey, grey);
    shade(1 - 0.76 * grey * (1 - grey));   // a half-covered texel is only half tinted by the coat, so it comes out too bright
    over(look.pale, F.jawPale * ss(0.45, 0.15, back) * ss(at(F.greyTo[1]), at(F.greyTo[0]), v), 0.9);
    over(look.pale, 0.95 * ss(0.32, 0.16, back) * ss(at(F.throat[0]), at(F.throat[0] + 0.4), v) * ss(at(F.throat[1]), at(F.throat[1] - 0.6), v), 0.98);
    // It thins out before the bridge, so it has no edge there
    over(look.pale, 0.9 * ss(at(F.band[0] - 0.4), at(F.band[0]), v) * ss(at(F.band[1]), at(F.band[1] - 0.4), v) * ss(0.92, 0.62, back), 0.98);
    over(look.pale, 0.95 * ss(0.36, 0.2, back) * ss(at(F.chinTo), at(F.chinTo - 0.7), v), 0.98);
    shade(1 - 0.5 * tent(back - 0.36, 0.06) * ss(at(1.7), at(1.2), v));
    shade(1 - 0.92 * Math.max(ss(at(0.3), at(0.12), v), ss(at(F.pad), at(F.pad - 0.3), v) * ss(0.34, 0.46, back)));
    // Tapers to its two corners, with the front corner lower
    const [ring, eyeU, h, l] = look.eye, dv = (v - at(ring)) / l, du = (around - eyeU) / h + 0.3 * dv;
    over(look.pale, F.eyePale * ss(2.2, 1.2, Math.hypot(du, dv)), 0.95);
    if (Math.abs(dv) < 1) shade(1 - 0.92 * ss(1.15, 0.75, Math.abs(du) / (1 - dv * dv)));
    over(0xf4f0e8, 0.8 * ss(0.3, 0.12, Math.hypot(0.6 * (du + 0.35), dv + 0.15)));
  },
  coyote: look => (u, v, at) => {
    const back = Math.abs(u - 0.5) * 2, around = Math.min(u, 1 - u), M = look.muzzle;
    tint(0.92 - 0.1 * tent(v - at(4.6), 0.05) * ss(0.7, 0.3, back), 0);
    shade(1 - look.saddle * ss(0.6, 0.95, back) * ss(at(3), at(4.5), v) * ss(at(7), at(5.5), v));
    over(look.pale, 0.8 * ss(M.paleTo, M.paleTo - 0.2, back) * ss(at(M.paleRing + 1), at(M.paleRing), v), 0.93);
    over(look.pale, 0.85 * ss(0.4, 0.15, back) * ss(at(4.8), at(5.6), v) * ss(at(6.3), at(5.4), v), 0.9);
    const [ring, eyeU, w, h] = look.eye, du = (around - eyeU) / w, dv = (v - at(ring)) / h, d = Math.hypot(du, dv);
    over(look.pale, 0.2 * ss(1.7, 1.2, d), 0.9);
    if (d < 1) shade(0.12);
    if (look.iris !== null && d < 0.75 && d > 0.4) over(look.iris);
    if (Math.hypot(du + 0.35, dv + 0.25) < 0.2) over(0xe8e4dc);
    if (v < at(1.2) && Math.abs(back - 0.42) < 0.03) shade(0.6);
    shade(1 - 0.88 * ss(at(M.noseRing + 0.25), at(M.noseRing), v) * ss(0.3, 0.45, back));
  }
};
const quadrupedPainters = (type, look) => ({
  body: (u, v, at) => {
    const back = Math.abs(u - 0.5) * 2, belly = ss(look.bellyTo, look.bellyTo - 0.2, back);
    tint(0.9 - 0.1 * tent(v - at(look.shadeAt[0]), 0.06) * ss(0.85, 0.5, back) - 0.1 * tent(v - at(look.shadeAt[1]), 0.06) * ss(0.85, 0.5, back), 0);
    // The neck stays plain coat, so the two parts meet in one colour
    shade(1 - look.saddle * ss(0.55, 0.95, back + 0.12 * (blotch(u * 128, v * 128) - 0.5)) * ss(at(look.saddleAt[0]), at(look.saddleAt[1]), v));
    over(look.pale, 0.85 * belly * ss(at(look.bellyAt[0]), at(look.bellyAt[1]), v), 0.86);
    over(look.pale, look.rumpPale * ss(0.95, 0.98, v) * ss(0.65, 0.4, back), 0.95);
  },
  head: QUADRUPED_FACES[type](look),
  tail: (u, v) => {
    const back = Math.abs(u - 0.5) * 2;
    tint(0.86, 0);
    over(look.pale, look.tailPale * ss(0.55, 0.35, back), 0.97);
    shade(1 - look.tailTip[0] * ss(look.tailTip[1], look.tailTip[1] + 0.15, v));
  },
  leg: (u, v) => {
    const front = 1 - Math.abs(u - 0.5) * 2;
    tint(0.9 - 0.14 * ss(0.4, 0.75, v) - 0.06 * ss(0.5, 0, front), 0);
    over(look.pale, look.legPale * ss(0.3, 0.7, v), 0.9);
    over(look.pale, look.innerLegPale * ss(0.2, 0.08, Math.abs(u - 0.75)) * ss(0.1, 0.3, v) * ss(look.hoof[1], look.hoof[1] - 0.04, v), 0.92);
    if (v > look.hoof[1]) shade((1 - look.hoof[0]) * (front > 0.94 ? 0.55 : 1));
  },
  ear: (u, v) => {
    const front = 1 - Math.abs(u - 0.5) * 2;
    tint(0.82, 0);
    over(look.earInner, 0.85 * ss(0.45, 0.65, front) * ss(0.05, 0.2, v));
    shade(1 - 0.55 * ss(0.18, 0.04, v));
  },
  antler: (u, v) => {
    tint(0, 0);
    over(look.antler, 1, 0.78 + 0.3 * v);
  }
});
// Darkening uses `shade`, because mips of a dark `over` and bright coat come out pale. Alpha is the coat's share
export function paintQuadrupedAtlas(type, sex) {
  const atlas = atlasPainter(QUADRUPED_TILE[0], 1, t => t.s), painters = quadrupedPainters(type, QUADRUPED_LOOK[type][sex]);
  for (const [name, rect] of Object.entries(QUADRUPED_RECTS[type])) {
    const spine = QUADRUPED_SHAPE[type][sex][name]?.spines[0], at = spine && ringMarks(spine);
    atlas.region(...rect, (u, v) => painters[name](u, v, at));
  }
  return atlas.paint();
}
