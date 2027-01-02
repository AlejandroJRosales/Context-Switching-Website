// Top-down maps of the city's water, floors, paving and lamplight, read by the ground's shaders and by feet
import * as THREE from 'three';
import {
  WATER_CELL, INDOOR_CELL, WATER_AREA_KINDS, roadWidth, LAYER_Y, PAVING_CELL, LAMP_REACH, LAMP_MAP_CELL, LAMP_GAIN
} from './1-config.js';
import {
  bounds, rowCrossings, shareAlongSegment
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

  show(data, cols, rows, x0, z0, cell) {
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RedFormat);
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
    if (!elevation.active || !elevation.data) return 0;
    const wm = Object.create(this);
    wm.x0 = -h; wm.z0 = -h;
    wm.cols = wm.rows = Math.ceil(2 * h / WATER_CELL);
    wm.mask = new Uint8Array(wm.cols * wm.rows);
    for (const a of features.areas) {
      if (WATER_AREA_KINDS.has(a.kind)) wm.fillRing(a.pts);
    }

    const n = elevation.n, st = elevation.step, half = elevation.half, last = n - 1, M = this.LEVEL_MARGIN;
    const flat = new Uint8Array(n * n);
    const node = v => { const i = Math.floor((v + half) / st); return i < 0 ? 0 : i > last ? last : i; };
    let any = false;
    for (let r = 0; r < wm.rows; r++) {
      const row = r * wm.cols, z = wm.z0 + (r + 0.5) * WATER_CELL;
      const j0 = node(z - M), j1 = Math.min(last, node(z + M) + 1);
      for (let c = 0; c < wm.cols; c++) {
        if (!wm.mask[row + c]) continue;
        const x = wm.x0 + (c + 0.5) * WATER_CELL;
        const i0 = node(x - M), i1 = Math.min(last, node(x + M) + 1);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) flat[j * n + i] = 1;
        any = true;
      }
    }
    if (!any) return 0;

    const data = elevation.data = elevation.data.slice();
    const NX = [-1, 1, 0, 0, -1, 1, -1, 1], NZ = [0, 0, -1, 1, -1, -1, 1, 1];
    const queue = [];
    let bodies = 0;
    for (let k0 = 0; k0 < flat.length; k0++) {
      if (flat[k0] !== 1) continue;
      const members = [k0];
      flat[k0] = 2;
      let low = data[k0], high = data[k0];
      for (let q = 0; q < members.length; q++) {
        const k = members[q], i = k % n, j = (k - i) / n;
        if (data[k] < low) low = data[k];
        if (data[k] > high) high = data[k];
        for (let d = 0; d < 8; d++) {
          const a = i + NX[d], b = j + NZ[d];
          if (a < 0 || b < 0 || a > last || b > last) continue;
          const m = b * n + a;
          if (flat[m] === 1) { flat[m] = 2; members.push(m); }
        }
      }
      const level = (low + high) / 2;
      for (const k of members) { data[k] = level; queue.push(k); }
      bodies++;
    }

    for (const sign of [1, -1]) {
      const work = queue.slice();
      for (let q = 0; q < work.length; q++) {
        const k = work[q], i = k % n, j = (k - i) / n;
        for (let d = 0; d < 8; d++) {
          const a = i + NX[d], b = j + NZ[d];
          if (a < 0 || b < 0 || a > last || b > last) continue;
          const m = b * n + a;
          if (flat[m]) continue;
          const lim = data[k] + sign * st * (d < 4 ? 1 : Math.SQRT2) * this.BANK_SLOPE;
          if ((data[m] - lim) * sign > 1e-4) { data[m] = lim; work.push(m); }
        }
      }
    }

    let min = Infinity, max = -Infinity;
    for (let k = 0; k < data.length; k++) { if (data[k] < min) min = data[k]; if (data[k] > max) max = data[k]; }
    elevation.min = min; elevation.max = max;
    return bodies;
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

// Filled from the drawn triangles, so feet and wheels stand on the road surface instead of sinking into it
export const paving = {
  LIFTS: [0, LAYER_Y.road, LAYER_Y.path],   // metres, by a cell's value
  ROAD: 1,
  PATH: 2,
  half: 0, size: 0, cells: new Uint8Array(0),

  reset() { this.half = this.size = 0; this.cells = new Uint8Array(0); },

  // Paths go last because they are drawn over roads
  build(half, roadTriangles, pathTriangles) {
    this.half = half;
    this.size = Math.ceil(2 * half / PAVING_CELL);
    this.cells = new Uint8Array(this.size * this.size);
    this.stamp(roadTriangles, this.ROAD);
    this.stamp(pathTriangles, this.PATH);
  },

  stamp(positions, value) {
    const last = this.size - 1, toCell = metres => (metres + this.half) / PAVING_CELL - 0.5;   // whole numbers are cell centres
    for (let t = 0; t < positions.length; t += 9) {
      const corners = [0, 3, 6].map(k => [toCell(positions[t + k]), toCell(positions[t + k + 2])]);
      const rows = corners.map(corner => corner[1]);
      const firstRow = Math.max(0, Math.ceil(Math.min(...rows))), lastRow = Math.min(last, Math.floor(Math.max(...rows)));
      for (let row = firstRow; row <= lastRow; row++) {
        let left = Infinity, right = -Infinity;
        for (let k = 0; k < 3; k++) {
          const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 3];
          if (row < Math.min(az, bz) || row > Math.max(az, bz)) continue;
          for (const x of az === bz ? [ax, bx] : [ax + (bx - ax) * (row - az) / (bz - az)]) {
            left = Math.min(left, x);
            right = Math.max(right, x);
          }
        }
        const firstColumn = Math.max(0, Math.ceil(left)), lastColumn = Math.min(last, Math.floor(right));
        if (firstColumn <= lastColumn) this.cells.fill(value, row * this.size + firstColumn, row * this.size + lastColumn + 1);
      }
    }
  },

  cellLift(column, row) {
    const inside = column >= 0 && row >= 0 && column < this.size && row < this.size;
    return inside ? this.LIFTS[this.cells[row * this.size + column]] : 0;
  },

  // True where liftAt is 0 all over the box
  bareOver(x0, z0, x1, z1) {
    const first = metres => Math.floor((metres + this.half) / PAVING_CELL - 0.5);
    for (let row = first(z0), lastRow = first(z1) + 1; row <= lastRow; row++) {
      for (let column = first(x0), lastColumn = first(x1) + 1; column <= lastColumn; column++) if (this.cellLift(column, row) !== 0) return false;
    }
    return true;
  },

  // Blended between cells, so walking onto a path is a short ramp and the view does not jump
  liftAt(x, z) {
    const fx = (x + this.half) / PAVING_CELL - 0.5, fz = (z + this.half) / PAVING_CELL - 0.5;
    const column = Math.floor(fx), row = Math.floor(fz), tx = fx - column, tz = fz - row;
    const near = this.cellLift(column, row) * (1 - tx) + this.cellLift(column + 1, row) * tx;
    const far = this.cellLift(column, row + 1) * (1 - tx) + this.cellLift(column + 1, row + 1) * tx;
    return near + (far - near) * tz;
  }
};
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
