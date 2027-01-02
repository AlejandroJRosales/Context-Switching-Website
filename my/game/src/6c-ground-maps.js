// Top-down maps of the city's water, floors, paving and lamplight, read by the ground's shaders and by feet
import * as THREE from 'three';
import {
  WATER_CELL, INDOOR_CELL, WATER_AREA_KINDS, PATH_KINDS, roadWidth, MIN_WAY_WIDTH, LAYER_Y, LAYER_TUCK_M, PAVING_CELL,
  PAVING_REACH_M, CURB_RAMP_M, CURB_TOLERANCE_M, ELEV_STEP, LAMP_REACH, LAMP_MAP_CELL, LAMP_GAIN
} from './1-config.js';
import {
  bounds, rowCrossings, shareAlongSegment, tools, clamp01
} from './2-core.js';
import {
  renderer
} from './3-gfx.js';
import {
  elevation
} from './6a-heights.js';

// One byte per ground cell, sampled by world position in any material it is applied to
class GroundMask {
  constructor(name, filter, uniforms = {}) {
    this.name = name;
    this.filter = filter;
    this.mapUniform = { value: null };
    this.rectUniform = { value: new THREE.Vector4(0, 0, 0, 0) };   // corner x and z, then 1 over the width and depth
    this.uniforms = { [`u${name}Map`]: this.mapUniform, [`u${name}Rect`]: this.rectUniform, ...uniforms };
    this.tex = null;
    this.blank = null;
  }

  reset() {
    if (this.tex) { this.tex.dispose(); this.tex = null; }
    if (!this.blank) {
      this.blank = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat);
      this.blank.needsUpdate = true;
    }
    this.mapUniform.value = this.blank;
    this.rectUniform.value.set(0, 0, 0, 0);
  }

  show(data, cols, rows, x0, z0, cell, format = THREE.RedFormat) {
    const tex = new THREE.DataTexture(data, cols, rows, format);
    tex.unpackAlignment = 1;
    tex.minFilter = tex.magFilter = this.filter;
    tex.needsUpdate = true;
    this.tex = tex;
    this.mapUniform.value = tex;
    this.rectUniform.value.set(x0, z0, 1 / (cols * cell), 1 / (rows * cell));
  }

  // Puts `glsl` after the fragment shader's `chunk`, keeping any onBeforeCompile the material already has
  shade(mat, chunk, glsl, programKey, extraUniforms = '') {
    if (!this.mapUniform.value) this.reset();
    const prev = mat.onBeforeCompile, varying = `v${this.name}XZ`, include = `#include <${chunk}>`;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = `varying vec2 ${varying};\n` + sh.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>\n  ${varying} = (modelMatrix * vec4(transformed, 1.0)).xz;`);
      sh.fragmentShader = `uniform sampler2D u${this.name}Map;\nuniform vec4 u${this.name}Rect;\n${extraUniforms}varying vec2 ${varying};\n` +
        sh.fragmentShader.replace(include, include + glsl);
    };
    mat.customProgramCacheKey = programKey;
    return mat;
  }
}

const WET_MIN = 2;   // half cells, which keeps the shore cells
// So the ground never pokes through painted water
class WaterClip extends GroundMask {
  constructor() { super('Wet', THREE.NearestFilter); }

  set(w) {
    this.reset();
    if (!w.cols || !w.rows) return;
    const data = new Uint8Array(w.cols * w.rows);
    let any = false;
    for (let i = 0; i < data.length; i++) if (w.dist[i] > WET_MIN) { data[i] = 255; any = true; }
    if (!any) return;
    this.show(data, w.cols, w.rows, w.x0, w.z0, WATER_CELL);
  }

  apply(mat) {
    const prev = mat.onBeforeCompile;
    return this.shade(mat, 'map_fragment', `
  {
    vec2 wuv = (vWetXZ - uWetRect.xy) * uWetRect.zw;
    if (wuv.x > 0.0 && wuv.y > 0.0 && wuv.x < 1.0 && wuv.y < 1.0 && texture2D(uWetMap, wuv).r > 0.5) discard;
  }`, () => 'wetclip|' + prev.toString());
  }
}
export const waterClip = new WaterClip();

// Cut where a building's own floor shows instead
class IndoorClip extends GroundMask {
  constructor() {
    super('Indoor', THREE.NearestFilter);
    this.data = null; this.x0 = 0; this.z0 = 0; this.cols = 0; this.rows = 0; this.cell = INDOOR_CELL;
  }

  reset() {
    super.reset();
    this.data = null; this.cols = this.rows = 0;
  }

  // Coarsened to fit the GPU's texture limit
  begin(list) {
    this.reset();
    if (!list.length) return;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const s of list) {
      if (s.minX < minX) minX = s.minX; if (s.maxX > maxX) maxX = s.maxX;
      if (s.minZ < minZ) minZ = s.minZ; if (s.maxZ > maxZ) maxZ = s.maxZ;
    }
    const lim = renderer.capabilities.maxTextureSize;
    const cell = Math.max(INDOOR_CELL, (maxX - minX + 2) / lim, (maxZ - minZ + 2) / lim);
    this.cell = cell;
    this.x0 = minX - 1; this.z0 = minZ - 1;
    this.cols = Math.min(lim, Math.ceil((maxX - minX + 2) / cell));
    this.rows = Math.min(lim, Math.ceil((maxZ - minZ + 2) / cell));
    this.data = new Uint8Array(this.cols * this.rows);
  }

  // Even-odd fill leaves courtyards open
  fill(rings) {
    if (!this.data) return;
    let zMin = Infinity, zMax = -Infinity;
    for (const p of rings[0]) { if (p[1] < zMin) zMin = p[1]; if (p[1] > zMax) zMax = p[1]; }
    const cell = this.cell, cols = this.cols;
    const r0 = Math.max(0, Math.floor((zMin - this.z0) / cell));
    const r1 = Math.min(this.rows - 1, Math.floor((zMax - this.z0) / cell));
    const xs = [];
    for (let r = r0; r <= r1; r++) {
      const zc = this.z0 + (r + 0.5) * cell;
      xs.length = 0;
      for (const pts of rings) {
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
          if ((zi > zc) !== (zj > zc)) xs.push(xi + (zc - zi) * (xj - xi) / (zj - zi));
        }
      }
      xs.sort((a, b) => a - b);
      const row = r * cols;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - this.x0) / cell - 0.5));
        const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - this.x0) / cell - 0.5));
        for (let c = c0; c <= c1; c++) this.data[row + c] = 255;
      }
    }
  }

  finish() {
    if (!this.data) return;
    this.show(this.data, this.cols, this.rows, this.x0, this.z0, this.cell);
    this.data = null;
  }

  apply(mat) {
    const prevKey = mat.customProgramCacheKey;
    return this.shade(mat, 'map_fragment', `
  {
    vec2 iuv = (vIndoorXZ - uIndoorRect.xy) * uIndoorRect.zw;
    if (iuv.x > 0.0 && iuv.y > 0.0 && iuv.x < 1.0 && iuv.y < 1.0 && texture2D(uIndoorMap, iuv).r > 0.5) discard;
  }`, () => prevKey.call(mat) + '|indoor');
  }
}
export const indoorClip = new IndoorClip();

// Calls visit(node, stepLength) for the up to 8 nodes around node k on an n by n grid, with the length in grid steps
const NEIGHBOURS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => [i, j, i && j ? Math.SQRT2 : 1]);
function eachNeighbour(k, n, visit) {
  const i = k % n, j = (k - i) / n;
  for (const [di, dj, stepLength] of NEIGHBOURS) {
    const a = i + di, b = j + dj;
    if (a >= 0 && b >= 0 && a < n && b < n) visit(b * n + a, stepLength);
  }
}
// Puts each body of water's nodes, joined by neighbours, at the middle of its lowest and highest. Gives all the nodes, body by body
function levelBodies(data, wet) {
  const n = elevation.n, seen = new Uint8Array(wet.length), levelled = [];
  for (let first = 0; first < wet.length; first++) {
    if (!wet[first] || seen[first]) continue;
    const body = [first];
    seen[first] = 1;
    let low = data[first], high = data[first];
    for (const k of body) {   // it grows as the loop runs
      if (data[k] < low) low = data[k];
      if (data[k] > high) high = data[k];
      eachNeighbour(k, n, m => { if (wet[m] && !seen[m]) { seen[m] = 1; body.push(m); } });
    }
    const level = (low + high) / 2;
    for (const k of body) { data[k] = level; levelled.push(k); }
  }
  return levelled;
}
// Spreads out from the water, first cutting dry ground that rises faster than `slope`, then filling ground that falls faster
function easeBanks(data, wet, levelled, slope) {
  const { n, step } = elevation;
  for (const sign of [1, -1]) {
    const work = levelled.slice();
    for (const k of work) {   // it grows as the loop runs
      eachNeighbour(k, n, (m, stepLength) => {
        if (wet[m]) return;
        const limit = data[k] + sign * step * stepLength * slope;
        if ((data[m] - limit) * sign > 1e-4) { data[m] = limit; work.push(m); }
      });
    }
  }
}

// Roads are stamped dry, which makes them bridges
export const cityWater = {
  MAX_DEPTH: 4,
  SHORE_SLOPE: 0.35,
  BED_SINK: 0.05,
  BED_STEP: 2,
  BED_MAX_TRIS: 300000,
  BED_COLOR: 0x4b5a48,
  locations: [],
  mask: new Uint8Array(0), x0: 0, z0: 0, cols: 0, rows: 0,
  // Taken before roads are stamped, so beds run under bridges
  dist: new Uint8Array(0),

  reset() { this.clear(); },
  clear() {
    this.mask = new Uint8Array(0); this.dist = new Uint8Array(0); this.cols = this.rows = 0; this.locations = [];
  },

  wetAt(x, z) {
    const c = Math.floor((x - this.x0) / WATER_CELL);
    const r = Math.floor((z - this.z0) / WATER_CELL);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return false;
    return this.mask[r * this.cols + c] === 1;
  },

  // True where no cell the box touches is wet
  dryOver(x0, z0, x1, z1) {
    const c0 = Math.max(0, Math.floor((x0 - this.x0) / WATER_CELL)), c1 = Math.min(this.cols - 1, Math.floor((x1 - this.x0) / WATER_CELL));
    const r0 = Math.max(0, Math.floor((z0 - this.z0) / WATER_CELL)), r1 = Math.min(this.rows - 1, Math.floor((z1 - this.z0) / WATER_CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (this.mask[r * this.cols + c] === 1) return false;
    return true;
  },

  cellDepth(c, r) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 0;
    const v = this.dist[r * this.cols + c];
    return v ? Math.min(this.MAX_DEPTH, (v * 0.5 - 0.5) * this.SHORE_SLOPE) : 0;
  },

  bedDepthAt(x, z) {
    if (!this.dist.length) return 0;
    const fx = (x - this.x0) / WATER_CELL - 0.5, fz = (z - this.z0) / WATER_CELL - 0.5;
    const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r;
    const a = this.cellDepth(c, r), b = this.cellDepth(c + 1, r);
    const d = this.cellDepth(c, r + 1), e = this.cellDepth(c + 1, r + 1);
    const top = a + (b - a) * tx, bot = d + (e - d) * tx;
    return top + (bot - top) * tz;
  },

  depthAt(x, z) { return this.wetAt(x, z) ? this.bedDepthAt(x, z) : 0; },

  build(features, minX, minZ, maxX, maxZ) {
    this.x0 = minX; this.z0 = minZ;
    this.cols = Math.ceil((maxX - minX) / WATER_CELL);
    this.rows = Math.ceil((maxZ - minZ) / WATER_CELL);
    this.mask = new Uint8Array(this.cols * this.rows);

    for (const a of features.areas) {
      if (WATER_AREA_KINDS.has(a.kind)) this.fillRing(a.pts);
    }
    for (const w of features.waterways) this.stampLine(w.pts, w.width / 2, 1);
    this.buildDist();
    for (const r of features.roads) this.stampLine(r.pts, roadWidth(r) / 2, 0);

    // Coarse and capped, since these are only perception targets
    const pts = [];
    const every = 10;
    for (let r = every >> 1; r < this.rows; r += every) {
      for (let c = every >> 1; c < this.cols; c += every) {
        if (this.mask[r * this.cols + c]) {
          const x = this.x0 + (c + 0.5) * WATER_CELL, z = this.z0 + (r + 0.5) * WATER_CELL;
          pts.push([x, z, elevation.at(x, z)]);
        }
      }
    }
    const cap = 400;
    const stride = Math.max(1, Math.ceil(pts.length / cap));
    this.locations = stride === 1 ? pts : pts.filter((_, i) => i % stride === 0);
  },

  // Off-grid counts as dry, so water shoals at the edges
  buildDist() {
    const cols = this.cols, rows = this.rows, m = this.mask;
    const d = this.dist = new Uint8Array(cols * rows);
    for (let i = 0; i < d.length; i++) d[i] = m[i] ? 255 : 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (!d[i]) continue;
        const up = r > 0, lf = c > 0, rt = c < cols - 1;
        let v = d[i];
        v = Math.min(v, (lf ? d[i - 1] : 0) + 2, (up ? d[i - cols] : 0) + 2,
          (up && lf ? d[i - cols - 1] : 0) + 3, (up && rt ? d[i - cols + 1] : 0) + 3);
        d[i] = v;
      }
    }
    for (let r = rows - 1; r >= 0; r--) {
      for (let c = cols - 1; c >= 0; c--) {
        const i = r * cols + c;
        if (!d[i]) continue;
        const dn = r < rows - 1, lf = c > 0, rt = c < cols - 1;
        let v = d[i];
        v = Math.min(v, (rt ? d[i + 1] : 0) + 2, (dn ? d[i + cols] : 0) + 2,
          (dn && rt ? d[i + cols + 1] : 0) + 3, (dn && lf ? d[i + cols - 1] : 0) + 3);
        d[i] = v;
      }
    }
  },

  // Painted water is flat, so the ground under it is levelled and the banks eased
  BANK_SLOPE: 0.5,
  LEVEL_MARGIN: 1.5,             // metres past a wet cell's centre
  levelGround(features, h) {
    if (!elevation.active || !elevation.data) return;
    const wet = this.wetNodes(features, h);
    if (!wet.includes(1)) return;
    const data = elevation.data = elevation.data.slice();
    easeBanks(data, wet, levelBodies(data, wet), this.BANK_SLOPE);
    let min = Infinity, max = -Infinity;
    for (let k = 0; k < data.length; k++) { if (data[k] < min) min = data[k]; if (data[k] > max) max = data[k]; }
    elevation.min = min; elevation.max = max;
  },

  // 1 for each measured node within LEVEL_MARGIN of an area of water
  wetNodes(features, h) {
    const wm = Object.create(this);
    wm.x0 = -h; wm.z0 = -h;
    wm.cols = wm.rows = Math.ceil(2 * h / WATER_CELL);
    wm.mask = new Uint8Array(wm.cols * wm.rows);
    for (const a of features.areas) {
      if (WATER_AREA_KINDS.has(a.kind)) wm.fillRing(a.pts);
    }

    const n = elevation.n, st = elevation.step, half = elevation.half, last = n - 1, M = this.LEVEL_MARGIN;
    const wet = new Uint8Array(n * n);
    const node = v => { const i = Math.floor((v + half) / st); return i < 0 ? 0 : i > last ? last : i; };
    for (let r = 0; r < wm.rows; r++) {
      const row = r * wm.cols, z = wm.z0 + (r + 0.5) * WATER_CELL;
      const j0 = node(z - M), j1 = Math.min(last, node(z + M) + 1);
      for (let c = 0; c < wm.cols; c++) {
        if (!wm.mask[row + c]) continue;
        const x = wm.x0 + (c + 0.5) * WATER_CELL;
        const i0 = node(x - M), i1 = Math.min(last, node(x + M) + 1);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) wet[j * n + i] = 1;
      }
    }
    return wet;
  },

  bedGeometry() {
    const d = this.dist, cols = this.cols, rows = this.rows;
    if (!d.length) return null;
    let c0 = Infinity, c1 = -1, r0 = Infinity, r1 = -1, wetCells = 0;
    for (let r = 0; r < rows; r++) {
      const row = r * cols;
      for (let c = 0; c < cols; c++) {
        if (!d[row + c]) continue;
        wetCells++;
        if (c < c0) c0 = c; if (c > c1) c1 = c;
        if (r < r0) r0 = r; if (r > r1) r1 = r;
      }
    }
    if (c1 < 0) return null;

    // Coarser over very large water, so the bed stays near BED_MAX_TRIS triangles
    const s = Math.max(this.BED_STEP, Math.sqrt(2 * wetCells * WATER_CELL * WATER_CELL / this.BED_MAX_TRIS));
    const xa = this.x0 + c0 * WATER_CELL - s, za = this.z0 + r0 * WATER_CELL - s;
    const nx = Math.ceil((this.x0 + (c1 + 1) * WATER_CELL + s - xa) / s);
    const nz = Math.ceil((this.z0 + (r1 + 1) * WATER_CELL + s - za) / s);
    const wet = (x, z) => {
      const c = Math.floor((x - this.x0) / WATER_CELL), r = Math.floor((z - this.z0) / WATER_CELL);
      return c >= 0 && r >= 0 && c < cols && r < rows && d[r * cols + c] > 0;
    };

    const vid = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
    const pos = [], idx = [];
    let minY = Infinity;
    const vert = (i, j) => {
      const k = j * (nx + 1) + i;
      if (vid[k] < 0) {
        const x = xa + i * s, z = za + j * s;
        const y = elevation.at(x, z) - this.BED_SINK - this.bedDepthAt(x, z);
        if (y < minY) minY = y;
        vid[k] = pos.length / 3;
        pos.push(x, y, z);
      }
      return vid[k];
    };
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = xa + i * s, z = za + j * s, h = s / 2;
        if (!(wet(x + h, z + h) || wet(x + 0.25, z + 0.25) || wet(x + s - 0.25, z + 0.25) ||
          wet(x + 0.25, z + s - 0.25) || wet(x + s - 0.25, z + s - 0.25))) continue;
        const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), e = vert(i, j + 1);
        idx.push(a, e, c, a, c, b);
      }
    }
    if (!idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return { geometry: g, minY };
  },

  fillRing(pts) {
    const { minZ, maxZ } = bounds(pts);
    const r0 = Math.max(0, Math.floor((minZ - this.z0) / WATER_CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((maxZ - this.z0) / WATER_CELL));
    const xs = [];
    for (let r = r0; r <= r1; r++) {
      rowCrossings(pts, this.z0 + (r + 0.5) * WATER_CELL, xs);
      const row = r * this.cols;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - this.x0) / WATER_CELL - 0.5));
        const c1 = Math.min(this.cols - 1, Math.floor((xs[k + 1] - this.x0) / WATER_CELL - 0.5));
        for (let c = c0; c <= c1; c++) this.mask[row + c] = 1;
      }
    }
  },

  stampLine(pts, half, v) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz;
      const c0 = Math.max(0, Math.floor((Math.min(x0, x1) - half - this.x0) / WATER_CELL));
      const c1 = Math.min(this.cols - 1, Math.floor((Math.max(x0, x1) + half - this.x0) / WATER_CELL));
      const r0 = Math.max(0, Math.floor((Math.min(z0, z1) - half - this.z0) / WATER_CELL));
      const r1 = Math.min(this.rows - 1, Math.floor((Math.max(z0, z1) + half - this.z0) / WATER_CELL));
      for (let r = r0; r <= r1; r++) {
        const zc = this.z0 + (r + 0.5) * WATER_CELL;
        for (let c = c0; c <= c1; c++) {
          const xc = this.x0 + (c + 0.5) * WATER_CELL;
          const t = shareAlongSegment((xc - x0) * dx + (zc - z0) * dz, l2);
          const ex = xc - (x0 + dx * t), ez = zc - (z0 + dz * t);
          if (ex * ex + ez * ez <= half * half) this.mask[r * this.cols + c] = v;
        }
      }
    }
  }
};

const pavingByte = metres => Math.round((tools.clamp(metres / PAVING_REACH_M, -1, 1) + 1) * 127.5);

// How far inside the nearest road and the nearest path each spot is, negative outside. The grass, the paved surfaces,
// the curbs and feet all read this one map, so their edges agree
class Paving extends GroundMask {
  constructor() {
    super('Paving', THREE.LinearFilter);
    this.ROAD = 0;   // channels
    this.PATH = 1;
    // What each layer covers, on roadIn and pathIn in metres. `touches` picks the squares to draw from cell centres,
    // so it is wider by a cell's diagonal, and the GLSL then cuts the exact outline
    const tuck = LAYER_TUCK_M.toFixed(3), near = PAVING_CELL * Math.SQRT2;
    this.SHOWS = {
      grass: { key: 'grass', glsl: `roadIn <= 0.0 && pathIn <= ${tuck}` },
      road: { key: 'road', glsl: `roadIn > -${tuck}`, touches: roadIn => roadIn > -LAYER_TUCK_M - near },
      sidewalk: { key: 'sidewalk', glsl: 'pathIn > 0.0 && roadIn <= 0.0', touches: (roadIn, pathIn) => pathIn > 0 && roadIn <= near },
      crossing: { key: 'crossing', glsl: 'pathIn > 0.0 && roadIn > 0.0', touches: (roadIn, pathIn) => pathIn > 0 && roadIn > -near }
    };
    this.empty();
  }

  empty() {
    this.half = this.size = 0;
    this.cell = PAVING_CELL;
    this.data = new Uint8Array(0);
    this.rise = null;   // per measured node, which lifts a road to deck height over water
  }

  reset() {
    super.reset();
    this.empty();
  }

  build(half, roads) {
    this.reset();
    // Coarsened to fit the GPU's texture limit
    this.cell = Math.max(PAVING_CELL, 2 * half / renderer.capabilities.maxTextureSize);
    this.half = half;
    this.size = Math.ceil(2 * half / this.cell - 1e-9);
    this.data = new Uint8Array(this.size * this.size * 2);
    for (const way of this.waysOf(roads)) this.stamp(way);
    this.buildRise();
    this.show(this.data, this.size, this.size, -half, -half, this.cell, THREE.RGFormat);
  }

  // OSM splits a street into many ways, so an end shared with another way's end is rounded to leave no seam
  waysOf(roads) {
    const ways = [], ends = new Map(), keyOf = ([x, z]) => `${Math.round(x * 20)},${Math.round(z * 20)}`;
    for (const road of roads) {
      const pts = road.pts.filter((p, i) => i === 0 || Math.hypot(p[0] - road.pts[i - 1][0], p[1] - road.pts[i - 1][1]) >= 0.05);
      if (pts.length < 2) continue;
      const way = { pts, channel: PATH_KINDS.has(road.kind) ? this.PATH : this.ROAD, half: Math.max(roadWidth(road), MIN_WAY_WIDTH) / 2 };
      way.endKeys = [pts[0], pts[pts.length - 1]].map(p => `${way.channel}|${keyOf(p)}`);
      for (const key of way.endKeys) ends.set(key, (ends.get(key) ?? 0) + 1);
      ways.push(way);
    }
    for (const way of ways) [way.roundStart, way.roundEnd] = way.endKeys.map(key => ends.get(key) > 1);
    return ways;
  }

  stamp({ pts, channel, half, roundStart, roundEnd }) {
    const { cell, size, data } = this, reach = half + PAVING_REACH_M, CHUNK_M = 8;   // short boxes, so a diagonal wastes little
    const toIndex = metres => tools.clamp(Math.round((metres + this.half) / cell - 0.5), 0, size - 1);
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], length = Math.hypot(x1 - x0, z1 - z0);
      const ux = (x1 - x0) / length, uz = (z1 - z0) / length;
      const flatStart = i === 0 && !roundStart, flatEnd = i === pts.length - 2 && !roundEnd;
      const chunks = Math.ceil(length / CHUNK_M);
      for (let c = 0; c < chunks; c++) {
        const ax = x0 + (x1 - x0) * c / chunks, bx = x0 + (x1 - x0) * (c + 1) / chunks;
        const az = z0 + (z1 - z0) * c / chunks, bz = z0 + (z1 - z0) * (c + 1) / chunks;
        if (Math.max(ax, bx) < -this.half - reach || Math.min(ax, bx) > this.half + reach ||
          Math.max(az, bz) < -this.half - reach || Math.min(az, bz) > this.half + reach) continue;
        const column0 = toIndex(Math.min(ax, bx) - reach), column1 = toIndex(Math.max(ax, bx) + reach);
        const row0 = toIndex(Math.min(az, bz) - reach), row1 = toIndex(Math.max(az, bz) + reach);
        for (let row = row0; row <= row1; row++) {
          const dz = (row + 0.5) * cell - this.half - z0;
          for (let column = column0; column <= column1; column++) {
            const dx = (column + 0.5) * cell - this.half - x0;
            const along = dx * ux + dz * uz, across = Math.abs(dz * ux - dx * uz);
            const beyond = Math.max(0, -along, along - length);
            let inside = half - Math.hypot(across, beyond);
            if (flatStart) inside = Math.min(inside, along);
            if (flatEnd) inside = Math.min(inside, length - along);
            const k = (row * size + column) * 2 + channel, byte = pavingByte(inside);
            if (byte > data[k]) data[k] = byte;
          }
        }
      }
    }
  }

  // Whole ground squares rise, so the ramps to a deck follow the ground's own triangles
  buildRise() {
    if (!elevation.active || !cityWater.dist.length) return;
    const { n, step, half } = elevation, rise = new Float32Array(n * n);
    const node = metres => tools.clamp(Math.floor((metres + half) / step), 0, n - 1);
    let any = false;
    for (let row = 0, k = 0; row < cityWater.rows; row++) {
      for (let column = 0; column < cityWater.cols; column++, k++) {
        if (!cityWater.dist[k]) continue;
        const x = cityWater.x0 + (column + 0.5) * WATER_CELL, z = cityWater.z0 + (row + 0.5) * WATER_CELL;
        if (this.insideBy(x, z, this.ROAD) <= 0) continue;
        for (let j = node(z - WATER_CELL); j <= Math.min(n - 1, node(z + WATER_CELL) + 1); j++) {
          for (let i = node(x - WATER_CELL); i <= Math.min(n - 1, node(x + WATER_CELL) + 1); i++) rise[j * n + i] = LAYER_Y.deck - LAYER_Y.road;
        }
        any = true;
      }
    }
    if (any) this.rise = rise;
  }

  riseAt(x, z) { return this.rise ? elevation.sample(this.rise, x, z) : 0; }

  cellInside(column, row, channel) {
    const { size } = this;
    column = column < 0 ? 0 : column >= size ? size - 1 : column;
    row = row < 0 ? 0 : row >= size ? size - 1 : row;
    return (this.data[(row * size + column) * 2 + channel] / 127.5 - 1) * PAVING_REACH_M;
  }

  // Blended as the GPU blends the texture, in metres up to PAVING_REACH_M
  insideBy(x, z, channel) {
    if (!this.size || Math.abs(x) >= this.half || Math.abs(z) >= this.half) return -PAVING_REACH_M;
    const fx = (x + this.half) / this.cell - 0.5, fz = (z + this.half) / this.cell - 0.5;
    const column = Math.floor(fx), row = Math.floor(fz), tx = fx - column, tz = fz - row;
    const near = this.cellInside(column, row, channel) * (1 - tx) + this.cellInside(column + 1, row, channel) * tx;
    const far = this.cellInside(column, row + 1, channel) * (1 - tx) + this.cellInside(column + 1, row + 1, channel) * tx;
    return near + (far - near) * tz;
  }

  // Each climb is on its lower side, so nothing sinks into a curb
  liftAt(x, z) {
    const onto = metres => clamp01(metres / CURB_RAMP_M);
    const beside = LAYER_Y.path * onto(this.insideBy(x, z, this.PATH) + CURB_RAMP_M);
    const intoRoad = onto(this.insideBy(x, z, this.ROAD));
    return intoRoad === 0 ? beside : beside + (LAYER_Y.road + this.riseAt(x, z) - beside) * intoRoad;
  }

  // Where feet stand outdoors on dry land
  topAt(x, z) { return elevation.at(x, z) + this.liftAt(x, z); }

  // True where liftAt is 0 all over the box
  bareOver(x0, z0, x1, z1) {
    const first = metres => Math.floor((metres + this.half) / this.cell - 0.5);
    for (let row = first(z0), lastRow = first(z1) + 1; row <= lastRow; row++) {
      for (let column = first(x0), lastColumn = first(x1) + 1; column <= lastColumn; column++) {
        if (this.cellInside(column, row, this.ROAD) > 0 || this.cellInside(column, row, this.PATH) > -CURB_RAMP_M) return false;
      }
    }
    return true;
  }

  // Draws the material only where `shows` holds, before any other work is done on the pixel
  clip(mat, shows) {
    const prevKey = mat.customProgramCacheKey;
    return this.shade(mat, 'clipping_planes_fragment', `
  {
    float roadIn = -1.0, pathIn = -1.0;
    vec2 puv = (vPavingXZ - uPavingRect.xy) * uPavingRect.zw;
    if (puv.x > 0.0 && puv.y > 0.0 && puv.x < 1.0 && puv.y < 1.0) {
      vec2 inside = (texture2D(uPavingMap, puv).rg * 2.0 - 1.0) * ${PAVING_REACH_M.toFixed(3)};
      roadIn = inside.r; pathIn = inside.g;
    }
    if (!(${shows.glsl})) discard;
  }`, () => prevKey.call(mat) + '|paving-' + shows.key);
  }

  // The ground's own squares wherever the layer reaches, cut to its outline by clip
  sheet(shows, y, color, rises) {
    const grid = elevation.active ? elevation : { half: this.half, step: ELEV_STEP };
    const squares = Math.ceil(2 * grid.half / grid.step - 1e-9), used = new Uint8Array(squares * squares);
    const square = metres => tools.clamp(Math.floor((metres + grid.half) / grid.step), 0, squares - 1);
    for (let row = 0; row < this.size; row++) {
      const z = (row + 0.5) * this.cell - this.half;
      for (let column = 0; column < this.size; column++) {
        if (!shows.touches(this.cellInside(column, row, this.ROAD), this.cellInside(column, row, this.PATH))) continue;
        const x = (column + 0.5) * this.cell - this.half;   // blending reaches one cell each way
        for (let j = square(z - this.cell); j <= square(z + this.cell); j++) {
          for (let i = square(x - this.cell); i <= square(x + this.cell); i++) used[j * squares + i] = 1;
        }
      }
    }
    const pos = [], col = [], nor = [], normal = [0, 1, 0];
    for (let k = 0; k < used.length; k++) {
      if (!used[k]) continue;
      const i = k % squares, j = (k - i) / squares;
      // Split on the same diagonal as gridHeight
      for (const [di, dj] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
        const x = (i + di) * grid.step - grid.half, z = (j + dj) * grid.step - grid.half;
        pos.push(x, y + elevation.at(x, z) + (rises ? this.riseAt(x, z) : 0), z);
        col.push(...color);
        if (elevation.active) elevation.normalAt(x, z, normal, 0);
        nor.push(...normal);
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    for (const [name, values] of Object.entries({ position: pos, color: col, normal: nor })) g.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
    return g;
  }

  // Closed loops where the channel crosses 0, by marching squares. Inside is on the (dz, -dx) side
  outline(channel) {
    const { size, cell, half } = this, wide = size + 2, next = new Map(), points = new Map();
    // Off the map counts as outside, and mirroring the last cell puts the edge right on the map's border
    const value = (i, j) => {
      const v = this.cellInside(i, j, channel);
      return v > 0 && (i < 0 || j < 0 || i >= size || j >= size) ? -v : v;
    };
    const point = (i0, j0, v0, i1, j1, v1) => {
      const key = ((Math.min(j0, j1) + 1) * wide + Math.min(i0, i1) + 1) * 2 + (i0 === i1 ? 1 : 0);
      if (!points.has(key)) {
        const t = v0 / (v0 - v1);
        points.set(key, [(i0 + (i1 - i0) * t + 0.5) * cell - half, (j0 + (j1 - j0) * t + 0.5) * cell - half]);
      }
      return key;
    };
    for (let j = -1; j < size; j++) {
      let b = value(-1, j), c = value(-1, j + 1);
      for (let i = -1; i < size; i++) {
        const a = b, d = c;   // a to d go around the square
        b = value(i + 1, j); c = value(i + 1, j + 1);
        if (a > 0 === b > 0 && b > 0 === c > 0 && c > 0 === d > 0) continue;
        const corners = [[i, j, a], [i + 1, j, b], [i + 1, j + 1, c], [i, j + 1, d]];
        // Each way in around the square joins the next way out
        for (let k = 0; k < 4; k++) {
          const [from, to] = [corners[k], corners[(k + 1) % 4]];
          if (from[2] > 0 || to[2] <= 0) continue;
          let m = k + 1;
          while (corners[(m + 1) % 4][2] > 0) m++;
          next.set(point(...from, ...to), point(...corners[m % 4], ...corners[(m + 1) % 4]));
        }
      }
    }
    const loops = [];
    for (const start of next.keys()) {
      const loop = [];
      for (let key = start; next.has(key);) {
        const following = next.get(key);
        loop.push(points.get(key));
        next.delete(key);
        key = following;
      }
      if (loop.length > 2) loops.push(loop);
    }
    return loops;
  }

  // Drops points that lie on a straight run
  straighten(loop) {
    const LONGEST = 16, kept = [], n = loop.length;
    for (let i = 0; i < n;) {
      kept.push(loop[i]);
      const [ax, az] = loop[i];
      let reach = 1;
      for (let far = 2; far <= LONGEST && i + far <= n; far++) {
        const [bx, bz] = loop[(i + far) % n], length = Math.hypot(bx - ax, bz - az);
        let fits = length > 0;
        for (let m = 1; fits && m < far; m++) {
          const [px, pz] = loop[i + m];
          fits = Math.abs((px - ax) * (bz - az) - (pz - az) * (bx - ax)) / length <= CURB_TOLERANCE_M;
        }
        if (!fits) break;
        reach = far;
      }
      i += reach;
    }
    return kept;
  }

  // Straight pieces of the channel's outline, cut where the ground bends and where the other channel begins
  *edges(channel, other) {
    for (const loop of this.outline(channel)) {
      const corners = this.straighten(loop);
      for (let i = 0; i < corners.length; i++) {
        const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % corners.length], length = Math.hypot(x1 - x0, z1 - z0);
        if (length < 1e-4) continue;
        const at = t => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t], inward = [(z1 - z0) / length, (x0 - x1) / length];
        const cuts = [0, ...this.bendCuts(x0, z0, x1, z1), ...this.channelCuts(at, length, other), 1].sort((a, b) => a - b);
        for (let k = 0; k < cuts.length - 1; k++) {
          if ((cuts[k + 1] - cuts[k]) * length < 1e-4) continue;
          const besideOther = this.insideBy(...at((cuts[k] + cuts[k + 1]) / 2), other) > 0;
          yield { from: at(cuts[k]), to: at(cuts[k + 1]), inward, besideOther };
        }
      }
    }
  }

  bendCuts(x0, z0, x1, z1) {
    if (!elevation.active) return [];
    const cuts = [], u0 = (x0 + elevation.half) / elevation.step, v0 = (z0 + elevation.half) / elevation.step;
    const u1 = (x1 + elevation.half) / elevation.step, v1 = (z1 + elevation.half) / elevation.step;
    for (const [a, b] of [[u0, u1], [v0, v1], [u0 + v0, u1 + v1]]) {
      for (let line = Math.floor(Math.min(a, b)) + 1; line < Math.max(a, b); line++) cuts.push((line - a) / (b - a));
    }
    // Straight enough already when no cut is off the line between the ends
    const heightAt = t => { const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; return elevation.at(x, z) + this.riseAt(x, z); };
    const h0 = heightAt(0), h1 = heightAt(1);
    return cuts.some(t => Math.abs(heightAt(t) - h0 - (h1 - h0) * t) > CURB_TOLERANCE_M) ? cuts : [];
  }

  channelCuts(at, length, other) {
    const cuts = [], steps = Math.ceil(length / (this.cell / 2));
    let before = this.insideBy(...at(0), other);
    for (let k = 1; k <= steps; k++) {
      const now = this.insideBy(...at(k / steps), other);
      if (now > 0 !== before > 0) cuts.push((k - 1 + before / (before - now)) / steps);
      before = now;
    }
    return cuts;
  }
}
export const paving = new Paving();
export const LAMP_COLOR = new THREE.Color(0xffc98a);

// One map for every lamp, so night only scales it
class LampLight extends GroundMask {
  constructor() {
    super('Lamp', THREE.LinearFilter, { uLampGlow: { value: 0 }, uLampColor: { value: LAMP_COLOR.clone().multiplyScalar(LAMP_GAIN) } });
  }

  build(heads, h) {
    this.reset();
    if (!heads.length) return;
    const cell = LAMP_MAP_CELL, n = Math.ceil(2 * h / cell), x0 = -h, z0 = -h;
    const acc = new Float32Array(n * n), R = LAMP_REACH;
    for (const [hx, hz] of heads) {
      const c0 = Math.max(0, Math.floor((hx - R - x0) / cell)), c1 = Math.min(n - 1, Math.floor((hx + R - x0) / cell));
      const r0 = Math.max(0, Math.floor((hz - R - z0) / cell)), r1 = Math.min(n - 1, Math.floor((hz + R - z0) / cell));
      for (let r = r0; r <= r1; r++) {
        const z = z0 + (r + 0.5) * cell;
        for (let c = c0; c <= c1; c++) {
          const x = x0 + (c + 0.5) * cell;
          const q = 1 - ((x - hx) ** 2 + (z - hz) ** 2) / (R * R);
          if (q > 0) acc[r * n + c] += q * q;
        }
      }
    }
    const data = new Uint8Array(n * n);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.min(1, acc[i]) * 255);
    this.show(data, n, n, x0, z0, cell);
  }

  apply(mat) {
    const prevKey = mat.customProgramCacheKey;
    return this.shade(mat, 'emissivemap_fragment', `
  if (uLampGlow > 0.0) {
    vec2 luv = (vLampXZ - uLampRect.xy) * uLampRect.zw;
    if (luv.x > 0.0 && luv.y > 0.0 && luv.x < 1.0 && luv.y < 1.0)
      totalEmissiveRadiance += diffuseColor.rgb * uLampColor * (uLampGlow * texture2D(uLampMap, luv).r);
  }`, () => prevKey.call(mat) + '|lamplit', 'uniform float uLampGlow;\nuniform vec3 uLampColor;\n');
  }
}
export const lampLight = new LampLight();
