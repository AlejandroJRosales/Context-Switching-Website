// The wild terrain's shape, its baked light and the colours painted on it
import * as THREE from 'three';
import {
  MIX_GREEN_PULL, MIX_EDGE_FADE, WILD_LOOK, DEFAULT_SEED, TERRAIN_CELL_M, NPC_UNIT, COAST_SEA, COAST_LAND, COAST_WOBBLE, ISLAND_SHARE
} from './1-config.js';
import {
  clamp01, smooth01, smoothstep, wrapAngle, solarVector, invalidate
} from './2-core.js';
import {
  renderer, sunShade, cellCull, groundDetail, SURFACE
} from './3-gfx.js';
import {
  gridHeight
} from './6a-heights.js';

export const groundMatch = {
  half: 0
};

// Mixed per pixel, so dry grass runs on under a park's outline, which one colour per vertex could not
export function matchWildGround(g, green) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, c = g.attributes.color.array;
  const r = groundLook.color(WILD_LOOK.colors.rock), half = groundMatch.half || 1;
  const wild = new Float32Array(n.length / 3);
  for (let i = 0; i < n.length; i += 3) {
    if (green) {
      const d = Math.min(1, Math.max(Math.abs(p[i]), Math.abs(p[i + 2])) / half);
      const e = smooth01(clamp01((d - (1 - MIX_EDGE_FADE)) / MIX_EDGE_FADE));
      wild[i / 3] = MIX_GREEN_PULL + (1 - MIX_GREEN_PULL) * e;
    }
    const t = smoothstep(0.28, 0.45, 1 - n[i + 1]);   // without Tinyworld's noise
    c[i] += (r.r - c[i]) * t;
    c[i + 1] += (r.g - c[i + 1]) * t;
    c[i + 2] += (r.b - c[i + 2]) * t;
  }
  g.attributes.color.needsUpdate = true;
  g.setAttribute('aWild', new THREE.BufferAttribute(wild, 1));
}

// A grid, not a formula, because erosion works on the grid
class WildTerrain {
  constructor() {
    this.hashSeed = 1337;   // for the coast wobble and the city blend
    this.rnd = Math.random;
    this.noise = null;      // warp, coast, range and forest tables
  }

  // FNV-1a, so leading zeros and arbitrary length both survive
  seedToInt(str) {
    let h = 2166136261 >>> 0;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  // mulberry32
  makeRNG(seedInt) {
    let a = seedInt >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  initSeed(seedText) {
    const rnd = this.makeRNG(this.seedToInt(seedText || DEFAULT_SEED));
    this.hashSeed = (rnd() * 0x7fffffff) | 0;
    this.rnd = rnd;
    this.noise = { warp: this.perlin(rnd), coast: this.perlin(rnd), range: this.perlin(rnd), forest: this.perlin(rnd) };
  }

  hash2(ix, iz) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)
      + Math.imul(this.hashSeed, 1274126177)) | 0;
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177) | 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967295;
  }

  valueNoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const n00 = this.hash2(ix, iz);
    const n10 = this.hash2(ix + 1, iz);
    const n01 = this.hash2(ix, iz + 1);
    const n11 = this.hash2(ix + 1, iz + 1);
    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return nx0 + (nx1 - nx0) * uz;
  }

  perlin(rnd) {
    const perm = [...Array(256).keys()];
    for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    const GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];
    const grad = (h, x, y) => GX[h & 7] * x + GY[h & 7] * y;
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    return (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
      const a = grad(p[p[X] + Y], xf, yf), b = grad(p[p[X + 1] + Y], xf - 1, yf);
      const c = grad(p[p[X] + Y + 1], xf, yf - 1), d = grad(p[p[X + 1] + Y + 1], xf - 1, yf - 1);
      const u = fade(xf), v = fade(yf), top = a + u * (b - a);
      return top + v * (c + u * (d - c) - top);
    };
  }

  fbm(n, x, y, oct) {
    let s = 0, amp = 1, f = 1, total = 0;
    for (let o = 0; o < oct; o++) { s += amp * n(x * f, y * f); total += amp; f *= 2; amp *= 0.5; }
    return s / total;
  }

  // Each octave is weighted by the previous, so peaks get detail and valleys stay smooth
  ridged(n, x, y, oct) {
    let s = 0, amp = 0.5, f = 1, w = 1;
    for (let o = 0; o < oct; o++) {
      let r = 1 - Math.abs(n(x * f, y * f));
      r *= r * w;
      w = Math.max(0, Math.min(1, r * 2));
      s += r * amp; f *= 2; amp *= 0.5;
    }
    return s;
  }

  // Tinyworld's shape(), with its constants kept inline, as how far out the point is and its height as dry land.
  // `clear` keeps the range out of a city's square
  shape(u, v, clear) {
    const nz = this.noise;
    const x = u + 0.45 * this.fbm(nz.warp, u * 1.2 + 3.1, v * 1.2 - 1.7, 4);
    const y = v + 0.45 * this.fbm(nz.warp, u * 1.2 - 5.3, v * 1.2 + 2.9, 4);
    // A rounded square, so a large island fills the corners instead of being cut off straight at the sides
    const r = Math.pow(x ** 4 + y ** 4, 0.25) + 0.35 * this.fbm(nz.coast, u * 2.5, v * 2.5, 5);
    const hills = this.fbm(nz.coast, x * 4, y * 4, 6) + 0.5;
    const fade = clear ? smoothstep(clear[0], clear[1], Math.max(Math.abs(u), Math.abs(v))) : 1;
    const range = smoothstep(0.0, 0.35, this.fbm(nz.range, x * 1.3 + 7, y * 1.3 - 3, 3)) * fade;
    const h = 0.02 + 0.12 * hills * hills + 0.9 * range * this.ridged(nz.range, x * 2.2, y * 2.2, 7);
    return { r, h };
  }

  // `grow` moves the coast outward
  heightOf({ r, h }, grow) {
    const land = 1 - smoothstep(0.7 + grow, 1.05 + grow, r);
    return land * h + (1 - land) * WILD_LOOK.oceanFloor;
  }

  // The growth that makes dry land ISLAND_SHARE of the bounds, since each seed's coast covers a different share
  growthFor(half, clear) {
    const n = 96, samples = [], bounds = { minX: -half, maxX: half, minZ: -half, maxZ: half };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) * 2 / n - 1, v = (j + 0.5) * 2 / n - 1;
        samples.push({ ...this.shape(u, v, clear), x: u * half, z: v * half });
      }
    }
    const washedAway = 0.015;   // beaches lower than this go under as erosion cuts them
    const dry = s => coastHeight(s.x, s.z, this.heightOf(s, grow), bounds, WILD_LOOK.oceanFloor) > washedAway;
    let low = -0.5, high = 1.5, grow = 0;
    for (let k = 0; k < 16; k++) {
      grow = (low + high) / 2;
      if (samples.filter(dry).length < ISLAND_SHARE * n * n) low = grow; else high = grow;
    }
    return grow;
  }

  peak(half) { return WILD_LOOK.peakPerHalf * half; }

  // Scaled to a peak of 1 before and after erosion
  island(grid, half, clear = null) {
    const { nx, x0, z0, step, data } = grid, c = clear && [clear[0] / half, (clear[0] + clear[1]) / half];
    const grow = this.growthFor(half, c);
    for (let j = 0; j < nx; j++) {
      for (let i = 0; i < nx; i++) data[j * nx + i] = this.heightOf(this.shape((x0 + i * step) / half, (z0 + j * step) / half, c), grow);
    }
    const normalizePeak = () => {
      let max = 0;
      for (const h of data) if (h > max) max = h;
      for (let k = 0; k < data.length; k++) if (data[k] > 0) data[k] /= max;
    };
    normalizePeak();
    this.erode(data, nx);
    normalizePeak();
    const H = this.peak(half);
    for (let k = 0; k < data.length; k++) data[k] *= H;
  }

  // After Sebastian Lague and Hans Beyer
  erode(map, n) {
    const E = WILD_LOOK.erosion, R = E.radius, brush = [];
    let wsum = 0;
    for (let oy = -R; oy <= R; oy++) {
      for (let ox = -R; ox <= R; ox++) {
        const w = R - Math.hypot(ox, oy);
        if (w > 0) { brush.push([ox, oy, w]); wsum += w; }
      }
    }
    // Flat, since this loop runs millions of times at load
    const brushX = Int32Array.from(brush, b => b[0]), brushY = Int32Array.from(brush, b => b[1]);
    const brushAt = Int32Array.from(brush, b => b[1] * n + b[0]), brushShare = Float64Array.from(brush, b => b[2] / wsum), brushN = brush.length;

    const heightAt = (x, y) => {
      const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * n + i;
      return map[k] * (1 - fx) * (1 - fy) + map[k + 1] * fx * (1 - fy) + map[k + n] * (1 - fx) * fy + map[k + n + 1] * fx * fy;
    };

    const rnd = this.rnd, drops = Math.floor(n * n * E.dropsPerCell);
    for (let d = 0; d < drops; d++) {
      let x = rnd() * (n - 1), y = rnd() * (n - 1), dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
      for (let life = 0; life < E.lifetime; life++) {
        const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * n + i;
        const h = heightAt(x, y), a = map[k], b = map[k + 1], c = map[k + n], e = map[k + n + 1];
        dx = dx * E.inertia - ((b - a) * (1 - fy) + (e - c) * fy) * (1 - E.inertia);
        dy = dy * E.inertia - ((c - a) * (1 - fx) + (e - b) * fx) * (1 - E.inertia);
        const len = Math.hypot(dx, dy);
        if (len === 0) break;
        dx /= len; dy /= len; x += dx; y += dy;
        if (x < 0 || y < 0 || x >= n - 1 || y >= n - 1) break;
        const dh = heightAt(x, y) - h;
        const cap = Math.max(-dh * speed * water * E.capacity, E.minCapacity);
        if (sed > cap || dh > 0) {
          const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * E.deposit;
          sed -= amt;
          map[k] += amt * (1 - fx) * (1 - fy); map[k + 1] += amt * fx * (1 - fy);
          map[k + n] += amt * (1 - fx) * fy; map[k + n + 1] += amt * fx * fy;
        } else {
          const amt = Math.min((cap - sed) * E.erode, -dh);
          const whole = i >= R && j >= R && i + R < n && j + R < n;   // true means no part of the brush is off the map
          for (let q = 0; q < brushN; q++) {
            if (!whole) {
              const bi = i + brushX[q], bj = j + brushY[q];
              if (bi < 0 || bj < 0 || bi >= n || bj >= n) continue;
            }
            const take = amt * brushShare[q];   // not clamped to the cell's height, since sea floor heights are negative
            map[k + brushAt[q]] -= take; sed += take;
          }
        }
        speed = Math.sqrt(Math.max(0, speed * speed - dh * E.gravity));
        water *= 1 - E.evaporate;
      }
    }
  }

  forestNoise(u, v) {
    return smoothstep(0.02, 0.2, this.fbm(this.noise.forest, (u + 1) * 6, (v + 1) * 6, 4));
  }
}

export class HeightGrid {
  constructor(x0, z0, step, nx, nz) {
    this.x0 = x0; this.z0 = z0; this.step = step; this.nx = nx; this.nz = nz;
    this.data = new Float32Array(nx * nz);
  }

  fill(fn) {
    const { x0, z0, step, nx, nz, data } = this;
    for (let j = 0; j < nz; j++) {
      const z = z0 + j * step;
      for (let i = 0; i < nx; i++) data[j * nx + i] = fn(x0 + i * step, z);
    }
  }

  at(x, z) {
    return gridHeight(this.data, this.nx, this.nz, (x - this.x0) / this.step, (z - this.z0) / this.step);
  }
}

export function boxBlur(src, n, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const pass = (a, b, step, stride) => {
    for (let line = 0; line < n; line++) {
      for (let p = 0; p < n; p++) {
        let s = 0, c = 0;
        for (let o = -r; o <= r; o++) { const q = p + o; if (q >= 0 && q < n) { s += a[line * stride + q * step]; c++; } }
        b[line * stride + p * step] = s / c;
      }
    }
  };
  pass(src, tmp, 1, n); pass(tmp, out, n, 1);
  return out;
}

// Runs in the bake worker from its own source text, so it can use no outer names or string literals
function bakeHorizons(H, n, cell, angles, cols, near, bias, none, out) {
  const mid = (n - 1) / 2, R = mid * Math.SQRT2, M = Math.ceil(2 * R) + 2;   // covers the grid at any rotation
  const last = n - 1.001, width = cols * n;
  const at = (x, z) => {
    x = x < 0 ? 0 : x > last ? last : x; z = z < 0 ? 0 : z > last ? last : z;
    const i = x | 0, j = z | 0, fx = x - i, fz = z - j, k = j * n + i;
    return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fz) + (H[k + n] * (1 - fx) + H[k + n + 1] * fx) * fz;
  };
  // Below half's normal range reads as 0, above it as its largest value
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const toHalf = v => {
    f32[0] = v;
    const x = u32[0], sign = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112;
    if (e <= 0) return sign;
    const bits = (e << 10) + (((x & 0x7fffff) + 0x1000) >> 13);   // a mantissa carry moves into the exponent
    return sign | (bits >= 0x7c00 ? 0x7bff : bits);
  };
  const lineH = new Float32Array(M * M), tanU = new Float32Array(M * M), tanH = new Float32Array(M * M);
  const hullU = new Float32Array(M), hullH = new Float32Array(M);
  for (let d = 0; d < angles.length; d++) {
    const dx = Math.cos(angles[d]), dz = Math.sin(angles[d]);
    for (let l = 0; l < M; l++) {
      let top = -1;
      for (let m = M - 1; m >= 0; m--) {
        const x = mid + dx * (m - R) - dz * (l - R), z = mid + dz * (m - R) + dx * (l - R), q = l * M + m;
        if (x < 0 || z < 0 || x > n - 1 || z > n - 1) { lineH[q] = NaN; continue; }
        const h = at(x, z);
        lineH[q] = h;
        // Hull points below the line to the point after them can never be the horizon
        while (top >= 1 && (hullH[top] - h) / (hullU[top] - m) <= (hullH[top - 1] - h) / (hullU[top - 1] - m)) top--;
        tanU[q] = top >= 0 ? hullU[top] : NaN;
        tanH[q] = top >= 0 ? hullH[top] : 0;
        hullU[++top] = m; hullH[top] = h;
      }
    }
    const base = Math.floor(d / cols) * n * width + (d % cols) * n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const h0 = H[j * n + i] + bias;
        let s = none;
        for (let t = 1; t <= near; t++) {
          const x = i + dx * t, z = j + dz * t;
          if (x < 0 || z < 0 || x > n - 1 || z > n - 1) break;
          s = Math.max(s, (at(x, z) - h0) / (t * cell));
        }
        const ci = i - mid, cj = j - mid, u = ci * dx + cj * dz + R;
        const m = Math.floor(u + near) + 1, q = Math.round(cj * dx - ci * dz + R) * M + m;
        if (m < M && !Number.isNaN(lineH[q])) {
          s = Math.max(s, (lineH[q] - h0) / ((m - u) * cell));
          if (!Number.isNaN(tanU[q])) s = Math.max(s, (tanH[q] - h0) / ((tanU[q] - u) * cell));
        }
        out[base + j * width + i] = toHalf(s);
      }
    }
  }
}

// Low sun makes a horizon error move shadows most, so bins crowd sunrise and sunset, weighted 1 / tan(elevation)
function sunBins(lat, count) {
  const P = WILD_LOOK.horizon.sunPath, BUCKETS = 1440, weight = new Float64Array(BUCKETS);
  const minTan = Math.tan(P.lowSunDeg * Math.PI / 180), stepMs = P.stepMinutes * 60000, yearStart = Date.UTC(2026, 0, 1);
  for (let day = 0; day < 365; day += P.stepDays) {
    for (let t = 0; t < 86400000; t += stepMs) {
      const s = solarVector(lat, 0, new Date(yearStart + day * 86400000 + t));
      const across = Math.hypot(s.east, s.north);
      if (s.up <= 0 || across < 1e-9) continue;
      // World x is east and z is south
      const b = Math.floor(wrapAngle(Math.atan2(-s.north, s.east)) / (2 * Math.PI) * BUCKETS) % BUCKETS;
      weight[b] += 1 / Math.max(s.up / across, minTan);
    }
  }
  // Twice around, to catch an empty run that wraps
  let gap = 0, gapEnd = -1, run = 0;
  for (let i = 0; i < 2 * BUCKETS; i++) {
    if (weight[i % BUCKETS] > 0) run = 0;
    else if (++run > gap) { gap = Math.min(run, BUCKETS); gapEnd = i; }
  }
  const wraps = gap === 0, first = wraps ? 0 : (gapEnd + 1) % BUCKETS, span = BUCKETS - gap;
  let total = 0;
  for (let i = 0; i < span; i++) total += weight[(first + i) % BUCKETS];
  const offsets = new Float64Array(count), share = wraps ? 1 / count : 1 / (count - 1);
  let k = 0, below = 0;
  for (let i = 0; i < span && k < count; i++) {
    const w = weight[(first + i) % BUCKETS];
    while (k < count && (below + w >= k * share * total || i === span - 1)) {
      const frac = w > 0 ? Math.min(1, Math.max(0, (k * share * total - below) / w)) : 1;
      offsets[k++] = (i + frac) / BUCKETS * 2 * Math.PI;
    }
    below += w;
  }
  return { start: first / BUCKETS * 2 * Math.PI, offsets, wraps };
}

// Baked once per world, so the sun can move with no rebake, but only after aim() brings the latitude
export const groundBake = {
  uniforms: {
    uBakeMap: { value: null },
    uBakeBox: { value: new THREE.Vector4(0, 0, 0, 0) }    // xy the map's corner, zw 1 / its size
  },
  neutral: null,
  tex: null,
  horizon: null,
  n: 0, dirs: 0, cols: 0, rows: 0,   // vertices a side, directions, and atlas tiles across and down
  job: null,         // waits for the site's latitude
  bins: null,        // { start, offsets, wraps } from sunBins
  world: 0,          // counts builds, so a bake that lands after its world is gone is dropped
  sunDir: new THREE.Vector3(0, 1, 0),   // kept for a bake that lands later
  worker: undefined, // undefined before it is made, null when workers are unavailable

  reset() {
    this.world++;
    this.job = null;
    this.bins = null;
    if (this.tex) { this.tex.dispose(); this.tex = null; }
    if (this.horizon) { this.horizon.dispose(); this.horizon = null; }
    if (!this.neutral) {
      this.neutral = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1, THREE.RGBAFormat);
      this.neutral.needsUpdate = true;
    }
    const u = this.uniforms, s = sunShade.uniforms;
    u.uBakeMap.value = this.neutral;
    u.uBakeBox.value.set(0, 0, 0, 0);
    s.uHorizonOn.value = 0;
    s.uHorizonMap.value = null;
  },

  // The hills read lit until the bake lands
  build(grid, ao, forest, shore) {
    this.reset();
    const n = grid.nx, data = new Uint8Array(n * n * 4);
    for (let k = 0; k < n * n; k++) {
      data[k * 4] = 255;
      data[k * 4 + 1] = Math.round(ao[k] * 255);
      data[k * 4 + 2] = Math.round(forest[k] * 255);
      data[k * 4 + 3] = Math.round(shore[k] * 255);
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.tex = tex;
    const size = n * grid.step;
    this.uniforms.uBakeMap.value = tex;
    this.uniforms.uBakeBox.value.set(grid.x0 - grid.step / 2, grid.z0 - grid.step / 2, 1 / size, 1 / size);

    // As many directions as fit the GPU's largest texture
    const Hz = WILD_LOOK.horizon, perSide = Math.floor(renderer.capabilities.maxTextureSize / n);
    this.n = n;
    this.dirs = Math.min(Hz.directions, perSide * perSide);
    this.cols = Math.min(this.dirs, perSide);
    this.rows = Math.ceil(this.dirs / this.cols);
    if (this.dirs < Hz.directions) console.warn(`Hill shadows baked for ${this.dirs} directions: the GPU's textures are too small for more`);
    sunShade.uniforms.uHorizonGrid.value.set(grid.x0, grid.z0, 1 / grid.step, n - 1);
    this.job = { world: this.world, heights: grid.data, n, cell: grid.step, angles: null, cols: this.cols,
      near: Hz.near, bias: Hz.bias, none: Hz.openSky, size: this.cols * n * this.rows * n };
  },

  bake(lat) {
    const job = this.job;
    this.job = null;
    this.bins = sunBins(lat, this.dirs);
    job.angles = Float32Array.from(this.bins.offsets, o => this.bins.start + o);
    const w = this.ensureWorker();
    if (w) { w.postMessage(job); return; }
    const out = new Uint16Array(job.size);
    bakeHorizons(job.heights, job.n, job.cell, job.angles, job.cols, job.near, job.bias, job.none, out);
    this.receive(job.world, out);
  },

  ensureWorker() {
    if (this.worker !== undefined) return this.worker;
    try {
      const src = `const bake = ${bakeHorizons.toString()};
onmessage = e => {
  const m = e.data, out = new Uint16Array(m.size);
  bake(m.heights, m.n, m.cell, m.angles, m.cols, m.near, m.bias, m.none, out);
  postMessage({ world: m.world, horizon: out }, [out.buffer]);
};`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      URL.revokeObjectURL(url);
      this.worker.onmessage = e => this.receive(e.data.world, e.data.horizon);
    } catch (e) {
      console.warn('Hill shadows bake on the main thread: no worker', e);
      this.worker = null;
    }
    return this.worker;
  },

  receive(world, horizon) {
    if (world !== this.world || !this.tex) return;
    const tex = new THREE.DataTexture(horizon, this.cols * this.n, this.rows * this.n, THREE.RedFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.unpackAlignment = 2;   // half float rows are 2-byte aligned
    // The atlas never changes, so its large CPU copy is dropped after upload
    tex.onUpdate = () => { tex.image.data = null; };
    tex.needsUpdate = true;
    this.horizon = tex;
    const s = sunShade.uniforms;
    s.uHorizonMap.value = tex;
    s.uHorizonOn.value = 1;
    this.aim(this.sunDir);
    invalidate();
  },

  aim(sunDir, lat) {
    this.sunDir.copy(sunDir);
    const s = sunShade.uniforms;
    s.uSunShadeSun.value.copy(sunDir);
    if (this.job && Number.isFinite(lat)) this.bake(lat);
    if (!this.horizon) return;
    const { start, offsets, wraps } = this.bins, last = offsets.length - 1, n = this.n;
    const past = wrapAngle(Math.atan2(sunDir.z, sunDir.x) - start);
    let d0, d1, blend;
    if (past >= offsets[last] && wraps) {
      d0 = last; d1 = 0;
      blend = (past - offsets[last]) / (2 * Math.PI - offsets[last] + offsets[0]);
    } else if (past >= offsets[last]) {
      // The sun never crosses the gap by day, so hold the nearer end of the arc
      d0 = d1 = past - offsets[last] < 2 * Math.PI - past ? last : 0;
      blend = 0;
    } else {
      let lo = 0, hi = last;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (offsets[mid] <= past) lo = mid; else hi = mid; }
      const width = offsets[lo + 1] - offsets[lo];
      d0 = lo; d1 = lo + 1;
      blend = width > 0 ? Math.max(0, (past - offsets[lo]) / width) : 0;
    }
    const across = Math.hypot(sunDir.x, sunDir.z);
    s.uHorizonTiles.value.set((d0 % this.cols) * n, Math.floor(d0 / this.cols) * n, (d1 % this.cols) * n, Math.floor(d1 / this.cols) * n);
    // Overhead the slope is as steep as half floats hold, so every vertex is lit
    s.uHorizonSun.value.set(blend, across > 1e-6 ? sunDir.y / across : 65504, 1 / (this.cols * n), 1 / (this.rows * n));
  }
};

// Apply it first, since later patches (waterClip, lampLight, groundDetail) build on its colour
export const groundLook = {
  uniforms: { uLookSea: { value: 0 }, uLookPeak: { value: 1 } },   // metres
  TERRAIN: { palette: true, relief: true, ao: true },
  LAYER: { palette: false, ao: true },   // for city ground layers
  AREA: { palette: false, blend: true, ao: true },   // for land cover, mixed toward the palette by aWild
  TREE: { palette: false, ao: false },

  // Tinyworld's colours are sRGB
  color(rgb) { return new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace); },
  glsl(rgb) { const c = this.color(rgb); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; },

  fragmentHeader() {
    const C = WILD_LOOK.colors, B = WILD_LOOK.biome, R = WILD_LOOK.rockRelief, g = c => this.glsl(c), f = x => x.toFixed(5);
    return `uniform sampler2D uBakeMap;
uniform vec4 uBakeBox;
uniform float uLookSea, uLookPeak;
varying vec3 vLookW, vLookN;
vec4 lookBakeAt(vec2 xz) {
  vec2 uv = (xz - uBakeBox.xy) * uBakeBox.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(1.0, 1.0, 0.0, 1.0);
  return texture2D(uBakeMap, uv);
}
float lookHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float lookNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lookHash(i), lookHash(i + vec2(1, 0)), f.x), mix(lookHash(i + vec2(0, 1)), lookHash(i + 1.0), f.x), f.y);
}
float rockHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
// Value noise in w and its exact slope in xyz, after Inigo Quilez
vec4 rockNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  vec2 e = vec2(0.0, 1.0);
  float a = rockHash(i), b = rockHash(i + e.yxx), c = rockHash(i + e.xyx), d = rockHash(i + e.yyx);
  float a1 = rockHash(i + e.xxy), b1 = rockHash(i + e.yxy), c1 = rockHash(i + e.xyy), d1 = rockHash(i + e.yyy);
  float x = b - a, y = c - a, z = a1 - a, xy = a - b - c + d, yz = a - c - a1 + c1, zx = a - b - a1 + b1;
  float xyz = b + c + a1 + d1 - a - d - b1 - c1;
  return vec4(du * vec3(x + xy * u.y + zx * u.z + xyz * u.y * u.z, y + yz * u.z + xy * u.x + xyz * u.z * u.x,
    z + zx * u.x + yz * u.y + xyz * u.x * u.y),
    a + x * u.x + y * u.y + z * u.z + xy * u.x * u.y + yz * u.y * u.z + zx * u.z * u.x + xyz * u.x * u.y * u.z);
}
// Adds one size of crag. Each is pushed along the slope so far, which breaks the noise up into ledges
void addRockLayer(inout vec4 relief, vec3 w, float size, float share, float pixelM) {
  // Turned off the axes, so the noise's grid does not show, and squashed in height into strata
  const mat3 turn = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
  const vec3 strata = vec3(1.0, ${f(R.strata)}, 1.0);
  vec4 n = rockNoise(turn * (w * strata / size + ${f(R.warp)} * relief.xyz));
  relief += share * (1.0 - smoothstep(${f(R.pixelFade[0])}, ${f(R.pixelFade[1])}, pixelM / size))
    * vec4(2.0 * (n.xyz * turn) * strata, 2.0 * n.w - 1.0);
}
// The slope in xyz, and the height from -1 to 1 in w. In 3D, so cliffs do not stretch it
vec4 rockRelief(vec3 w, float pixelM) {
  vec4 relief = vec4(0.0);
${R.sizes.map((size, k) => `  addRockLayer(relief, w, ${f(size)}, ${f(R.shares[k])}, pixelM);`).join('\n')}
  return relief;
}
// Sand and seabed only where shore, rock on slopes and above the treeline. The last argument gives the share of bare rock
vec3 lookGround(vec3 w, vec3 n, float forest, float shore, out float rock) {
  float y = w.y - uLookSea, slope = 1.0 - n.y;
  float d = lookNoise(w.xz * 2.0) * 0.15 + lookNoise(w.xz * 0.35) * 0.35 + lookNoise(w.xz * 0.06) * 0.3 + lookNoise(w.xz * 0.012) * 0.2;
  vec3 c = mix(${g(C.grass)}, ${g(C.dry)}, smoothstep(0.45, 0.8, d) * 0.8);
  c = mix(c, ${g(C.forest)}, forest);
  c = mix(c, ${g(C.sand)}, (1.0 - smoothstep(${f(B.beach * 0.5)}, ${f(B.beach)} + d * 3.0, y)) * shore);
  c = mix(c, ${g(C.seabed)}, (1.0 - smoothstep(-4.0, 0.0, y)) * shore);
  float alpine = smoothstep(uLookPeak * ${f(B.treeline * 0.85)}, uLookPeak * ${f(B.treeline * 1.2)}, y + d * 40.0);
  rock = max(smoothstep(0.28, 0.45, slope + d * 0.1), alpine * 0.7);
  c = mix(c, ${g(C.rock)} * (0.75 + 0.5 * d), rock);
  float snow = smoothstep(uLookPeak * ${f(B.snowline)}, uLookPeak * ${f(B.snowline * 1.12)}, y + d * 60.0)
    * (1.0 - smoothstep(0.45, 0.65, slope));
  rock *= 1.0 - snow;
  return mix(c, ${g(C.snow)}, snow);
}
`;
  },

  apply(mat, opts) {
    if (!groundBake.uniforms.uBakeMap.value) groundBake.reset();
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    const u = { ...groundBake.uniforms, ...this.uniforms }, header = this.fragmentHeader(), relief = WILD_LOOK.rockRelief;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      Object.assign(sh.uniforms, u);
      const wildVarying = opts.blend ? 'varying float vWild;\n' : '';
      sh.vertexShader = (opts.blend ? 'attribute float aWild;\n' : '') + wildVarying + 'varying vec3 vLookW, vLookN;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  vLookN = mat3(modelMatrix) * objectNormal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec4 lookW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  lookW = instanceMatrix * lookW;
  #endif
  vLookW = (modelMatrix * lookW).xyz;${opts.blend ? '\n  vWild = aWild;' : ''}`);
      let fs = wildVarying + header + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  vec4 lookBake = lookBakeAt(vLookW.xz);` + (opts.palette ? `
  float lookRock;
  diffuseColor.rgb = lookGround(vLookW, normalize(vLookN), lookBake.b, lookBake.a, lookRock);` : '') + (opts.relief ? `
  vec4 lookRelief = vec4(0.0);
  float lookPixelM = length(fwidth(vLookW));
  if (lookRock > 0.0) {
    lookRelief = rockRelief(vLookW, lookPixelM) * lookRock;
    diffuseColor.rgb *= max(0.0, 1.0 + ${relief.crevice.toFixed(3)} * lookRelief.w);
  }` : ''));
      if (opts.relief) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (lookRock > 0.0) {
    vec3 lookN = normalize(vLookN), lookTilt = lookRelief.xyz - lookN * dot(lookRelief.xyz, lookN);
    normal = normalize((viewMatrix * vec4(lookN - ${relief.steepness.toFixed(3)} * lookTilt, 0.0)).xyz);
  }`);
      if (opts.blend) fs = fs.replace('#include <color_fragment>', `#include <color_fragment>
  if (vWild > 0.0) {
    float lookRock;
    diffuseColor.rgb = mix(diffuseColor.rgb, lookGround(vLookW, normalize(vLookN), lookBake.b, lookBake.a, lookRock), vWild);
  }`);
      if (opts.ao) fs = fs.replace('#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= lookBake.g;`);
      sh.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + `|groundlook${opts.palette ? 'p' : ''}${opts.relief ? 'r' : ''}${opts.blend ? 'b' : ''}${opts.ao ? 'a' : ''}`;
    return mat;
  }
};

// `skip(i, j)` drops a quad and `sink(x, z)` lowers a vertex, so the city's mesh fits in the hole
export function heightMesh(grid, skip = null, sink = null) {
  const { nx, nz, x0, z0, step, data } = grid;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0, k = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++, k++) {
      const x = x0 + i * step, z = z0 + j * step;
      pos[k * 3] = x; pos[k * 3 + 1] = data[k] - (sink ? sink(x, z) : 0); pos[k * 3 + 2] = z;
    }
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      if (skip && skip(i, j)) continue;
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(nx * nz > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mat = groundDetail(groundLook.apply(new THREE.MeshLambertMaterial(), groundLook.TERRAIN), SURFACE.natural);
  const mesh = cellCull(new THREE.Mesh(g, mat), false, TERRAIN_CELL_M);
  mesh.receiveShadow = true;
  return mesh;
}

export function shoreline(grid, level, skip = null) {
  const out = [];
  const N = 128;
  const b = { minX: grid.x0, minZ: grid.z0, maxX: grid.x0 + (grid.nx - 1) * grid.step, maxZ: grid.z0 + (grid.nz - 1) * grid.step };
  const dx = (b.maxX - b.minX) / (N - 1), dz = (b.maxZ - b.minZ) / (N - 1);
  const h = new Float64Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) h[iz * N + ix] = grid.at(b.minX + ix * dx, b.minZ + iz * dz);
  }
  const cand = [];
  for (let iz = 1; iz < N - 1; iz++) {
    for (let ix = 1; ix < N - 1; ix++) {
      if (h[iz * N + ix] >= level) continue;
      if (h[iz * N + ix - 1] < level && h[iz * N + ix + 1] < level &&
        h[(iz - 1) * N + ix] < level && h[(iz + 1) * N + ix] < level) continue;
      const x = b.minX + ix * dx, z = b.minZ + iz * dz;
      if (skip && skip(x, z)) continue;
      cand.push(x, z);
    }
  }
  const order = new Uint32Array(cand.length / 2);
  for (let i = 0; i < order.length; i++) order[i] = i;
  for (let i = order.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  const minSep = Math.max(18 * NPC_UNIT, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * 0.035);
  const minSepSq = minSep * minSep;
  const MAX_POINTS = 160;
  for (let o = 0; o < order.length && out.length < MAX_POINTS; o++) {
    const wx = cand[order[o] * 2], wz = cand[order[o] * 2 + 1];
    let ok = true;
    for (let k = 0; k < out.length; k++) {
      const ddx = wx - out[k][0], ddz = wz - out[k][1];
      if (ddx * ddx + ddz * ddz < minSepSq) { ok = false; break; }
    }
    if (ok) out.push([wx, wz, level]);
  }
  return out;
}

// Narrower on small worlds
export function coastHeight(x, z, h, b, floor) {
  const k = Math.min(1, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) / 500);
  const d = Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
  const w = (wildTerrain.valueNoise(x / 90 + 3.7, z / 90 - 5.2) * 2 - 1) * COAST_WOBBLE * k;
  const t = smoothstep(COAST_SEA * k, (COAST_SEA + COAST_LAND) * k, d + w);
  return floor + (h - floor) * t;
}

export const wildTerrain = new WildTerrain();
