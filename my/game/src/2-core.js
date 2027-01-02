// Shared by every layer, so it uses no three and builds no DOM
import {
  MITER_MAX, PERF_PROBE_PARAM, PERF_PROBE_WINDOW
} from './1-config.js';

export const fmt = n => n.toLocaleString('en-US');

export function ringArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][0] * pts[i][1]) - (pts[i][0] * pts[j][1]);
  }
  return a / 2;
}

export function bounds(pts) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

// Rings run so that an edge's left normal points into the wall

export function dedupeRing(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.02) out.push(p);
  }
  while (out.length > 2) {
    const a = out[0], b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.02) break;
    out.pop();
  }
  return out;
}

export function orientRing(pts, positive) {
  return (ringArea(pts) > 0) === positive ? pts : pts.slice().reverse();
}

// An edge whose inner side reverses is unusable
export function offsetRing(pts, t) {
  const n = pts.length, E = new Array(n), inner = new Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = pts[j][0] - pts[i][0], dz = pts[j][1] - pts[i][1];
    const L = Math.hypot(dx, dz);
    E[i] = { i, L, ux: dx / L, uz: dz / L, nx: -dz / L, nz: dx / L, a0: 0, a1: 0 };
  }
  for (let i = 0; i < n; i++) {
    const e0 = E[(i - 1 + n) % n], e1 = E[i];
    const d = 1 + e0.nx * e1.nx + e0.nz * e1.nz;
    let mx, mz;
    if (d < 0.05) { mx = e1.nx * t; mz = e1.nz * t; }   // edge doubles back on itself
    else { mx = (e0.nx + e1.nx) / d * t; mz = (e0.nz + e1.nz) / d * t; }
    const ml = Math.hypot(mx, mz), cap = MITER_MAX * t;
    if (ml > cap) { mx *= cap / ml; mz *= cap / ml; }
    inner[i] = [pts[i][0] + mx, pts[i][1] + mz];
  }
  let ok = true;
  for (let i = 0; i < n; i++) {
    const e = E[i], j = (i + 1) % n;
    e.a0 = (inner[i][0] - pts[i][0]) * e.ux + (inner[i][1] - pts[i][1]) * e.uz;
    e.a1 = (inner[j][0] - pts[j][0]) * e.ux + (inner[j][1] - pts[j][1]) * e.uz;
    if (e.L + e.a1 - e.a0 < 0.02) ok = false;
  }
  return { pts, inner, E, t, ok };
}

// The list filed under `key`, made on first use
function listAt(grid, key) {
  let list = grid.get(key);
  if (!list) grid.set(key, list = []);
  return list;
}

// Files each item's index, counted from `first`, under every cell its box touches
export function fileInGrid(grid, items, cell, first = 0) {
  for (let i = 0; i < items.length; i++) {
    const w = items[i];
    const x0 = Math.floor(w.minX / cell), x1 = Math.floor(w.maxX / cell);
    const z0 = Math.floor(w.minZ / cell), z1 = Math.floor(w.maxZ / cell);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) listAt(grid, cellKey(cx, cz)).push(first + i);
    }
  }
  return grid;
}

export function gridOf(items, cell) { return fileInGrid(new Map(), items, cell); }

// Tells whether a spot is within `reachM` of any point added so far. Cells are as wide as the reach, so only the nine around a spot matter
export class NearPoints {
  constructor(reachM) { this.reachM = reachM; this.cells = new Map(); }
  add(x, z) { listAt(this.cells, cellKey(Math.floor(x / this.reachM), Math.floor(z / this.reachM))).push([x, z]); }
  has(x, z) {
    const cx = Math.floor(x / this.reachM), cz = Math.floor(z / this.reachM);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const points = this.cells.get(cellKey(cx + i, cz + j));
      if (points && points.some(([px, pz]) => Math.hypot(px - x, pz - z) < this.reachM)) return true;
    }
    return false;
  }
}

export function hash01(i) {
  const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

// Repeatable random numbers from 0 to 1, by Tommy Ettinger's mulberry32
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// For small seeds that count up, such as a building's index, which the multiplier spreads far apart
export const seededRandom = seed => mulberry32(seed * 2654435761);

// An integer key avoids string building, and is unique while |cx| and |cz| stay under CELL_LIMIT
const CELL_LIMIT = 8192, CELL_SPAN = 2 * CELL_LIMIT;
export function cellKey(cx, cz) { return (cx + CELL_LIMIT) * CELL_SPAN + (cz + CELL_LIMIT); }
function cellOfKey(key) { return [Math.floor(key / CELL_SPAN) - CELL_LIMIT, key % CELL_SPAN - CELL_LIMIT]; }

// Lays a cellKey map out as rows of `cols`, so a hot lookup indexes an array instead of hashing a key
export function flattenCells(map) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const key of map.keys()) {
    const [cx, cz] = cellOfKey(key);
    x0 = Math.min(x0, cx); x1 = Math.max(x1, cx);
    z0 = Math.min(z0, cz); z1 = Math.max(z1, cz);
  }
  if (x0 > x1) return { x0: 0, z0: 0, cols: 0, rows: 0, cells: [] };
  const cols = x1 - x0 + 1, rows = z1 - z0 + 1, cells = new Array(cols * rows).fill(null);
  for (const [key, value] of map) {
    const [cx, cz] = cellOfKey(key);
    cells[(cz - z0) * cols + (cx - x0)] = value;
  }
  return { x0, z0, cols, rows, cells };
}

export function pointInRing(pts, x, z) {
  let inside = false;
  // Indexed reads, not destructuring, because this runs in the per-tick footing and wall tests
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const pi = pts[i], pj = pts[j];
    const xi = pi[0], zi = pi[1], xj = pj[0], zj = pj[1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function rowCrossings(pts, z, out) {
  out.length = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const pi = pts[i], pj = pts[j];
    const xi = pi[0], zi = pi[1], xj = pj[0], zj = pj[1];
    if ((zi > z) !== (zj > z)) out.push(xi + (z - zi) * (xj - xi) / (zj - zi));
  }
  if (out.length > 2) return out.sort((a, b) => a - b);
  // A wall crosses a row twice, and a swap costs far less than a sort
  if (out.length === 2 && out[0] > out[1]) out.push(out.shift());
  return out;
}

// `dot` is start-to-point dotted with start-to-end, and 0 to 1 is how far along the closest point lies
export function shareAlongSegment(dot, lengthSq) { return clamp01(lengthSq > 0 ? dot / lengthSq : 0); }

const near = { x: 0, z: 0, d: 0, inside: false };   // `inside` is filled by wallContact in 5-collision
export function closestOnRing(pts, x, z) {
  let best = Infinity, bx = x, bz = z;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const pi = pts[i], pj = pts[j];
    const xi = pi[0], zi = pi[1], xj = pj[0], zj = pj[1];
    const dx = xi - xj, dz = zi - zj;
    const len2 = dx * dx + dz * dz;
    const t = shareAlongSegment((x - xj) * dx + (z - zj) * dz, len2);
    const px = xj + dx * t, pz = zj + dz * t;
    const d = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d < best) { best = d; bx = px; bz = pz; }
  }
  near.x = bx; near.z = bz; near.d = Math.sqrt(best);
  return near;
}

export function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
export function smooth01(x) { return x * x * (3 - 2 * x); }
export function smoothstep(from, to, x) { return smooth01(clamp01((x - from) / (to - from))); }

// Numbers written into shaders, always with a decimal point as GLSL floats need
export const glslNumberFormat = digits => value => value.toFixed(digits);
export const TWO_PI = Math.PI * 2;

export function wrapAngle(a) {
  a %= TWO_PI;
  return a < 0 ? a + TWO_PI : a;
}

// The player and the vehicles face -z at a yaw of 0, and a positive yaw turns them left. Both give a unit [x, z]
export const aheadOf = yaw => [-Math.sin(yaw), -Math.cos(yaw)];
export const rightOf = yaw => [Math.cos(yaw), -Math.sin(yaw)];
// The signed turn within half a circle, so nothing turns the long way round
export function shortestTurn(angle) { return Math.atan2(Math.sin(angle), Math.cos(angle)); }

export function turnToward(from, to, maxStep) {
  let d = (to - from) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  else if (d < -Math.PI) d += TWO_PI;
  if (d > maxStep) d = maxStep; else if (d < -maxStep) d = -maxStep;
  return wrapAngle(from + d);
}

class MathTools {
  distSq(x1, y1, x2, y2) {
    return (x2 - x1) ** 2 + (y2 - y1) ** 2;
  }

  clamp(value, minimum, maximum) {
    return Math.max(Math.min(value, maximum), minimum);
  }

  wrap(value, size) {
    return ((value % size) + size) % size;
  }

  random(min = 0, max = 1) {
    return Math.random() * (max - min) + min;
  }

  gauss() {
    let u;
    do { u = Math.random(); } while (u === 0);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  }
}

// Must exceed the fullest bucket's length, since keys order entries by cell, then by place in the bucket
const BUCKET_KEY_SPAN = 1048576;
const GRID_BLOCK_BITS = 6, GRID_BLOCK = 1 << GRID_BLOCK_BITS;

export class SpatialGrid {
  constructor(worldW, worldH, cellSize) {
    this.cellSize = cellSize;
    this.cols = Math.ceil(worldW / cellSize);
    this.rows = Math.ceil(worldH / cellSize);
    // Blocks are made on first use, since a fine grid over a whole world is nearly all empty
    this.blocks = null;
    // One bit per cell, so a search opens no empty cell
    this.filled = null;
    this.rb = { cx0: 0, cx1: 0, cy0: 0, cy1: 0, ccx: 0, ccy: 0, K: 0, edge: 0, W: 0, nested: false };
    // Reused, so searches allocate nothing
    this.ringBuckets = [];
    this.ringKeys = [];
    this.nearD2 = Infinity;
    this.inserts = 0;
  }

  _key(cx, cy) { return cy * this.cols + cx; }

  _cell(x, z) {
    const cx = Math.floor(x / this.cellSize) % this.cols;
    const cy = Math.floor(z / this.cellSize) % this.rows;
    return this._key((cx + this.cols) % this.cols, (cy + this.rows) % this.rows);
  }

  _alloc() {
    this.blocks = new Array((this.cols * this.rows + GRID_BLOCK - 1) >>> GRID_BLOCK_BITS).fill(null);
    this.filled = new Int32Array((this.cols * this.rows + 31) >>> 5);
  }

  // Only for a cell whose filled bit is set
  bucketAt(k) { return this.blocks[k >>> GRID_BLOCK_BITS][k & (GRID_BLOCK - 1)]; }

  insert(entity) {
    const k = this._cell(entity.position.x, entity.position.z);
    this.place(entity, k);
    return k;
  }

  // For callers that already know k
  place(entity, k) {
    if (this.blocks === null) this._alloc();
    const block = this.blocks[k >>> GRID_BLOCK_BITS] ??= new Array(GRID_BLOCK).fill(null);
    const bucket = block[k & (GRID_BLOCK - 1)] ??= [];
    bucket.push(entity);
    this.inserts++;
    this.filled[k >>> 5] |= 1 << (k & 31);
  }

  remove(entity, k) {
    if (this.blocks === null || (this.filled[k >>> 5] & (1 << (k & 31))) === 0) return;
    const bucket = this.bucketAt(k);
    const i = bucket.indexOf(entity);
    if (i < 0) return;
    bucket.splice(i, 1);
    if (bucket.length === 0) this.filled[k >>> 5] &= ~(1 << (k & 31));
  }

  ringBox(x, z, r) {
    const cs = this.cellSize, b = this.rb;
    b.cx0 = Math.floor((x - r) / cs); b.cx1 = Math.floor((x + r) / cs);
    b.cy0 = Math.floor((z - r) / cs); b.cy1 = Math.floor((z + r) / cs);
    b.ccx = Math.floor(x / cs); b.ccy = Math.floor(z / cs);
    b.K = Math.max(b.ccx - b.cx0, b.cx1 - b.ccx, b.ccy - b.cy0, b.cy1 - b.ccy);
    b.edge = Math.min(x - b.ccx * cs, (b.ccx + 1) * cs - x, z - b.ccy * cs, (b.ccy + 1) * cs - z);
    b.W = b.cx1 - b.cx0 + 1;
    b.nested = b.W <= this.cols && b.cy1 - b.cy0 < this.rows;   // true if no cell repeats by wrapping, so a search may stop at a ring
    return b;
  }

  ringFloor(k) { return (k - 1) * this.cellSize + this.rb.edge - 1e-6; }

  ringInto(k) {
    const cols = this.cols, rows = this.rows, filled = this.filled;
    const { cx0, cx1, cy0, cy1, ccx, ccy, W } = this.rb;
    const buckets = this.ringBuckets, keys = this.ringKeys;
    let n = 0;
    const j0 = Math.max(cy0, ccy - k), j1 = Math.min(cy1, ccy + k);
    for (let j = j0; j <= j1; j++) {
      const row = (((j % rows) + rows) % rows) * cols;
      const full = j === ccy - k || j === ccy + k;   // true on the ring's top and bottom rows, false on its two side cells
      const step = full ? 1 : 2 * k;
      const iEnd = Math.min(cx1, ccx + k);
      for (let i = full ? Math.max(cx0, ccx - k) : ccx - k; i <= iEnd; i += step) {
        if (i < cx0) continue;
        const cell = row + ((i % cols) + cols) % cols;
        if ((filled[cell >>> 5] & (1 << (cell & 31))) === 0) continue;
        buckets[n] = this.bucketAt(cell);
        keys[n++] = ((j - cy0) * W + (i - cx0)) * BUCKET_KEY_SPAN;
      }
    }
    return n;
  }

  nearest(x, z, r, maxD2, live, beat = Infinity) {
    this.nearD2 = beat;
    if (this.blocks === null) return null;
    const { K, nested } = this.ringBox(x, z, r);
    let best = null, bestD2 = beat, bestKey = -1;
    for (let k = 0; k <= K; k++) {
      if (k > 0 && nested) {
        const L = this.ringFloor(k);
        if (L > 0 && (L * L > maxD2 || bestD2 < L * L)) break;
      }
      const n = this.ringInto(k);
      for (let q = 0; q < n; q++) {
        const bucket = this.ringBuckets[q], base = this.ringKeys[q];
        for (let b = 0; b < bucket.length; b++) {
          const it = bucket[b];
          if (live && !it.alive) continue;
          const p = it.position, dx = p.x - x, dz = p.z - z, d2 = dx * dx + dz * dz;
          if (d2 > maxD2 || d2 > bestD2) continue;
          if (d2 < bestD2 || base + b > bestKey) { best = it; bestD2 = d2; bestKey = base + b; }
        }
      }
    }
    this.nearD2 = bestD2;
    return best;
  }

  holdsAny(x, z, r) {
    if (this.blocks === null) return false;
    const cs = this.cellSize, cols = this.cols, rows = this.rows;
    const cx0 = Math.floor((x - r) / cs), cx1 = Math.floor((x + r) / cs), cy1 = Math.floor((z + r) / cs);
    for (let cy = Math.floor((z - r) / cs); cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = this._key(((cx % cols) + cols) % cols, ((cy % rows) + rows) % rows);
        if ((this.filled[k >>> 5] & (1 << (k & 31))) !== 0) return true;
      }
    }
    return false;
  }

  // NaN with anything in or next to the cell, else a number that holds until an insert or a new cell, so a walker passes it back as `known`
  emptyAround(x, z, known) {
    const k = this.inserts * CELL_SPAN * CELL_SPAN + cellKey(Math.floor(x / this.cellSize), Math.floor(z / this.cellSize));
    return k === known || !this.holdsAny(x, z, this.cellSize) ? k : NaN;
  }

  queryInto(out, x, z, r) {
    if (this.blocks === null) return 0;
    let n = 0;
    const cs = this.cellSize, cols = this.cols, rows = this.rows, filled = this.filled;
    const cx0 = Math.floor((x - r) / cs), cx1 = Math.floor((x + r) / cs);
    const cy0 = Math.floor((z - r) / cs), cy1 = Math.floor((z + r) / cs);
    for (let cy = cy0; cy <= cy1; cy++) {
      const row = (((cy % rows) + rows) % rows) * cols;
      // A word of empty cells is skipped with one read
      let c = ((cx0 % cols) + cols) % cols;
      for (let left = cx1 - cx0 + 1; left > 0;) {
        const k0 = row + c;
        const run = Math.min(32 - (k0 & 31), cols - c, left);
        const word = filled[k0 >>> 5];
        if (word !== 0) for (let k = k0, kEnd = k0 + run; k < kEnd; k++) {
          if ((word & (1 << (k & 31))) === 0) continue;
          const bucket = this.bucketAt(k);
          for (let i = 0; i < bucket.length; i++) out[n++] = bucket[i];
        }
        left -= run;
        c += run;
        if (c === cols) c = 0;
      }
    }
    return n;
  }
}

// Cells share slots, which only adds candidates from hundreds of metres away
export class ContactGrid {
  constructor(cellSize, bits = 16, rowBits = 8) {
    this.cellSize = cellSize;
    this.rowBits = rowBits;
    this.inv = 1 / cellSize;
    this.mask = (1 << bits) - 1;
    this.start = new Int32Array(this.mask + 2);
    this.cursor = new Int32Array(this.mask + 1);
    this.cellOf = new Int32Array(1024);
    this.items = [];
    // Filled by runsFor
    this.runStart = [];
    this.runEnd = [];
  }

  slot(cx, cz) { return ((cz << this.rowBits) + cx) & this.mask; }

  rebuild(list) {
    const n = list.length, start = this.start, cursor = this.cursor, inv = this.inv;
    if (this.cellOf.length < n) this.cellOf = new Int32Array(n * 2);
    const cellOf = this.cellOf;
    start.fill(0);
    let m = 0;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      if (!a.alive) { cellOf[i] = -1; continue; }
      const h = this.slot(Math.floor(a.position.x * inv), Math.floor(a.position.z * inv));
      cellOf[i] = h; start[h + 1]++; m++;
    }
    const M = this.mask + 1;
    for (let h = 0; h < M; h++) { start[h + 1] += start[h]; cursor[h] = start[h]; }
    const items = this.items;
    items.length = m;
    for (let i = 0; i < n; i++) {
      const h = cellOf[i];
      if (h >= 0) items[cursor[h]++] = list[i];
    }
  }

  // Returns how many runs of `items` hold everything filed within r
  runsFor(x, z, r) {
    const inv = this.inv, slots = this.mask + 1;
    const cx0 = Math.floor((x - r) * inv), wide = Math.floor((x + r) * inv) - cx0 + 1;
    const cz0 = Math.floor((z - r) * inv), cz1 = Math.floor((z + r) * inv);
    let n = 0;
    for (let cz = cz0; cz <= cz1; cz++) {
      const first = this.slot(cx0, cz), end = first + wide;
      n = this.addRun(n, first, Math.min(end, slots));
      if (end > slots) n = this.addRun(n, 0, end - slots);   // the row wraps past the last slot
    }
    return n;
  }

  addRun(n, slot, slotEnd) {
    const from = this.start[slot], to = this.start[slotEnd];
    if (from === to) return n;
    this.runStart[n] = from; this.runEnd[n] = to;
    return n + 1;
  }
}

// Bodies sorted by cell into flat arrays, so a wide search reads memory in order and loads only the bodies it wants
export class BodyGrid {
  constructor(bounds, cellSize) {
    this.cellSize = cellSize;
    // One spare cell all round, for a body pushed just past the edge
    this.col0 = Math.floor(bounds.minX / cellSize) - 1; this.cols = Math.floor(bounds.maxX / cellSize) + 2 - this.col0;
    this.row0 = Math.floor(bounds.minZ / cellSize) - 1; this.rows = Math.floor(bounds.maxZ / cellSize) + 2 - this.row0;
    this.rowStart = new Int32Array(this.rows + 1);   // row j is entries rowStart[j] to rowStart[j + 1]
    this.colNext = new Int32Array(this.cols + 1);
    this.rowNext = new Int32Array(this.rows + 1);
    this.filings = 0;
    this.incoming = [];
    this.body = [];
    this.makeRoom(1024);
  }

  makeRoom(size) {
    // As read from the list, then in cell order
    this.inX = new Float64Array(size); this.inZ = new Float64Array(size); this.inCell = new Int32Array(size); this.inFiled = new Float64Array(size);
    this.byCol = new Int32Array(size); this.order = new Int32Array(size);
    this.x = new Float64Array(size); this.z = new Float64Array(size); this.col = new Int32Array(size); this.kind = new Uint8Array(size);
  }

  rowOf(z) { return Math.floor(z / this.cellSize) - this.row0; }
  colOf(x) { return Math.floor(x / this.cellSize) - this.col0; }

  rebuild(list) {
    if (this.order.length < list.length) this.makeRoom(list.length * 2);
    const { cols, rows, incoming, inX, inZ, inCell, inFiled, byCol, order, body, colNext, rowNext, rowStart } = this;
    colNext.fill(0); rowNext.fill(0);
    let n = 0;
    for (const a of list) {
      if (!a.alive) continue;
      const x = a._fx = a.position.x, z = a._fz = a.position.z;
      const col = Math.max(0, Math.min(cols - 1, this.colOf(x))), row = Math.max(0, Math.min(rows - 1, this.rowOf(z)));
      const cell = row * cols + col;
      if (a._cell !== cell) { a._cell = cell; a._filed = ++this.filings; }
      incoming[n] = a; inX[n] = x; inZ[n] = z; inCell[n] = cell; inFiled[n++] = a._filed;
      colNext[col + 1]++; rowNext[row + 1]++;
    }
    for (let c = 0; c < cols; c++) colNext[c + 1] += colNext[c];
    for (let r = 0; r < rows; r++) rowNext[r + 1] += rowNext[r];
    rowStart.set(rowNext);
    // By column, then by row, which keeps the columns in order
    for (let i = 0; i < n; i++) byCol[colNext[inCell[i] % cols]++] = i;
    for (let k = 0; k < n; k++) { const i = byCol[k]; order[rowNext[Math.floor(inCell[i] / cols)]++] = i; }
    // Bodies sharing a cell stand in the order they entered it, which settles ties between equals
    for (let e = 1; e < n; e++) {
      const i = order[e];
      let to = e;
      while (to > 0 && inCell[order[to - 1]] === inCell[i] && inFiled[order[to - 1]] > inFiled[i]) { order[to] = order[to - 1]; to--; }
      order[to] = i;
    }
    for (let e = 0; e < n; e++) {
      const i = order[e], a = incoming[i];
      body[e] = a; this.x[e] = inX[i]; this.z[e] = inZ[i]; this.col[e] = inCell[i] % cols; this.kind[e] = a.kindId;
    }
    body.length = incoming.length = n;
  }

  queryInto(out, x, z, r) {
    const { col, body, rowStart } = this;
    const c0 = this.colOf(x - r), c1 = this.colOf(x + r);
    let n = 0;
    for (let row = Math.max(0, this.rowOf(z - r)), last = Math.min(this.rows - 1, this.rowOf(z + r)); row <= last; row++) {
      for (let e = rowStart[row], end = rowStart[row + 1]; e < end && col[e] <= c1; e++) if (col[e] >= c0) out[n++] = body[e];
    }
    return n;
  }
}

export const tools = new MathTools();

// Playback only, so it must never affect the sim. A no-op until main attaches the backend
export const sound = { emit(type, x, y, z, body) {} };

// The leg swing peaks at pi/2 + k*pi, and a p1 below p0 has wrapped at 2 pi
export function footfallBetween(p0, p1) {
  if (p1 < p0) p1 += TWO_PI;
  return Math.floor((p1 - Math.PI / 2) / Math.PI) !== Math.floor((p0 - Math.PI / 2) / Math.PI);
}

export const loop = { last: -1, rafId: 0, sceneDirty: true, frame: null };

const PERF_URL_ON = typeof location !== 'undefined' && new URLSearchParams(location.search).has(PERF_PROBE_PARAM);
export const perfProbe = {
  urlOn: PERF_URL_ON,
  on: PERF_URL_ON,
  cur: {},       // this frame's sums by bucket
  rows: [],      // finished frames
  last: null,
  // `last` holds the last full window until the next completes
  setOn(on) {
    if (on && !this.on) { this.rows.length = 0; this.cur = {}; }
    this.on = on;
  },
  t() { return this.on ? performance.now() : 0; },
  add(name, t0) { if (this.on) this.cur[name] = (this.cur[name] || 0) + performance.now() - t0; },
  count(name) { if (this.on) this.cur[name] = (this.cur[name] || 0) + 1; },
  frameEnd() {
    if (!this.on) return;
    this.rows.push(this.cur);
    this.cur = {};
    if (this.rows.length >= PERF_PROBE_WINDOW) {
      this.last = { median: this.stat('median'), p95: this.stat('p95'), mean: this.stat('mean') };
      this.rows.length = 0;
    }
  },
  SUMMARY_ORDER: ['interval', 'frame', 'step', 'animals', 'collisions', 'drawEcosystem', 'render', 'ticks'],
  summary() {
    if (!this.on) return [`Perf: off (turn Debug on, or add ?${PERF_PROBE_PARAM} to the URL)`];
    if (!this.last) return [`Perf: collecting, ${this.rows.length} of ${PERF_PROBE_WINDOW} frames`];
    const names = this.SUMMARY_ORDER.concat(Object.keys(this.last.median).filter(k => k !== 'frames' && !this.SUMMARY_ORDER.includes(k)));
    const row = st => names.filter(k => k in st).map(k => `${k} ${st[k]}`).join(', ');
    return [`Perf, last ${this.last.median.frames} frames (ms per frame; ticks = sim ticks per frame):`,
      `  median: ${row(this.last.median)}`, `  p95: ${row(this.last.p95)}`, `  mean: ${row(this.last.mean)}`];
  },
  // A bucket missing in a frame counts as 0, and mean and p95 show hitches the median hides
  stat(kind) {
    const names = new Set();
    for (const r of this.rows) for (const k in r) names.add(k);
    const out = { frames: this.rows.length };
    for (const k of names) {
      const v = this.rows.map(r => r[k] || 0);
      let x;
      if (kind === 'mean') x = v.reduce((a, b) => a + b, 0) / v.length;
      else {
        v.sort((a, b) => a - b);
        x = v[Math.min(v.length - 1, Math.floor(v.length * (kind === 'p95' ? 0.95 : 0.5)))];
      }
      out[k] = +x.toFixed(2);
    }
    return out;
  }
};

export function wake() {
  if (document.hidden) return;
  if (!loop.rafId) loop.rafId = requestAnimationFrame(loop.frame);
}

// Call after adding, removing or re-texturing anything
export function invalidate() {
  loop.sceneDirty = true;
  wake();
}

const daysSinceJ2000 = date => date.getTime() / 86400000 - 10957.5;
// From a body's place among the stars, in radians, to a unit vector from a spot on the ground, whose `lat` and `lon` are in degrees
function overHorizon(ra, dec, lat, lon, d) {
  const R = Math.PI / 180, siderealHours = 18.697374558 + 24.06570982441908 * d;
  const H = (siderealHours * 15 + lon) * R - ra, phi = lat * R;   // hour angle and latitude
  return {
    east: -Math.cos(dec) * Math.sin(H),
    north: Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.cos(H) * Math.sin(phi),
    up: Math.sin(dec) * Math.sin(phi) + Math.cos(dec) * Math.cos(H) * Math.cos(phi)
  };
}

// NOAA low precision, about 0.1 degree, from the true UTC instant
export function solarVector(lat, lon, date) {
  const R = Math.PI / 180;
  const d = daysSinceJ2000(date);

  const L = (280.460 + 0.9856474 * d) * R;            // mean longitude
  const g = (357.528 + 0.9856003 * d) * R;            // mean anomaly
  const lam = L + 1.915 * R * Math.sin(g) + 0.020 * R * Math.sin(2 * g);
  const eps = (23.439 - 0.0000004 * d) * R;           // obliquity

  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));

  const { east, north, up } = overHorizon(ra, dec, lat, lon, d);
  return { east, north, up, altDeg: Math.asin(up) / R };
}

// Low-precision lunar series, about 0.3 degree, plus parallax
export function moonVector(lat, lon, date) {
  const R = Math.PI / 180;
  const d = daysSinceJ2000(date);
  const T = d / 36525;
  const S = x => Math.sin(x * R);

  const lam = (218.32 + 481267.881 * T
    + 6.29 * S(135.0 + 477198.87 * T) - 1.27 * S(259.3 - 413335.36 * T)
    + 0.66 * S(235.7 + 890534.22 * T) + 0.21 * S(269.9 + 954397.74 * T)
    - 0.19 * S(357.5 + 35999.05 * T) - 0.11 * S(186.5 + 966404.03 * T)) * R;
  const bet = (5.13 * S(93.3 + 483202.02 * T) + 0.28 * S(228.2 + 960400.89 * T)
    - 0.28 * S(318.3 + 6003.15 * T) - 0.17 * S(217.6 - 407332.21 * T)) * R;
  const eps = (23.439 - 0.013 * T) * R;

  const x = Math.cos(bet) * Math.cos(lam);
  const y = Math.cos(eps) * Math.cos(bet) * Math.sin(lam) - Math.sin(eps) * Math.sin(bet);
  const z = Math.sin(eps) * Math.cos(bet) * Math.sin(lam) + Math.cos(eps) * Math.sin(bet);
  const ra = Math.atan2(y, x), dec = Math.asin(z);

  let { east, north, up } = overHorizon(ra, dec, lat, lon, d);
  // Seen from the surface the moon sits lower by about 0.95 deg * cos(alt)
  const alt = Math.asin(up) - 0.95 * R * Math.cos(Math.asin(up));
  const h = Math.hypot(east, north) || 1, ch = Math.cos(alt);
  east = east / h * ch; north = north / h * ch; up = Math.sin(alt);

  return { east, north, up, altDeg: alt / R };
}
