import {
  HEAD_CLEAR, EYE_HEIGHT, PLAYER_RADIUS, GRID_CELL, NEAR_WALL_CELL, LAND_EPS, SUBSTEP, STEP_UP, PATH_KINDS, SHELL_CELL,
  SHELL_MAX_CELLS, SHELL_OUT, SHELL_AMBIG, SHELL_EPS, NPC_RADIUS, NPC_COLLIDE_H, OCC_CELL, OCC_INV, OCC_CARVE_KEEP,
  COVER_CELL, OCC_TILE_BITS, OCC_TILE_MASK, OCC_TILE_WORDS, SPAWN_CLEAR, STREET_STEP
} from './1-config.js';
import {
  gridOf, fileInGrid, flattenCells, cellKey, bounds, ringArea, pointInRing, closestOnRing, rowCrossings, shareAlongSegment
} from './2-core.js';
import {
  groundAt, isWaterAt, baseAt
} from './4-provider.js';

// A quick no for anything with bounds, before the exact ring test
export function outsideBounds(box, x, z) { return x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ; }

export function pointInShell(s, x, z) {
  if (!pointInRing(s.pts, x, z)) return false;
  for (const h of s.holes) if (pointInRing(h, x, z)) return false;
  return true;
}

// Solids are pushed against and stood on, while shells are footprints for roofs and floors.
// A solid with a `hull` stops bullets on that finer shape instead of its box

export const collision = {
  wallGrid: new Map(),
  gridWalls: [],   // wallGrid buckets index into it
  shellGrid: new Map(),
  shells: [],   // shellGrid buckets index into it
  solidStamp: new Uint32Array(0),
  // A flat copy, so resolveCollisions rejects a solid without loading its object
  wallBox: new Float64Array(0),
  stampNo: 0,   // marks solids already visited this query
  obstacleThroats: [],   // doorways for the occupancy grid
  openBounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }   // the ecosystem's bounds, for isOpen
};
const shellRas = { cells: null, x0: 0, z0: 0, cols: 0, rows: 0, cell: SHELL_CELL, inv: 1 / SHELL_CELL };

const WALL_BOX_STRIDE = 6;
function fileWallBoxes() {
  const walls = collision.gridWalls, box = collision.wallBox = new Float64Array(walls.length * WALL_BOX_STRIDE);
  for (let i = 0, o = 0; i < walls.length; i++, o += WALL_BOX_STRIDE) {
    const w = walls[i];
    box[o] = w.minX; box[o + 1] = w.maxX; box[o + 2] = w.minZ; box[o + 3] = w.maxZ; box[o + 4] = w.base; box[o + 5] = w.top;
  }
  nearWalls.stale = true;
}

export function buildGrid(solids) {
  collision.gridWalls = solids;
  collision.wallGrid = gridOf(solids, GRID_CELL);
  collision.solidStamp = new Uint32Array(solids.length);
  collision.stampNo = 0;
  fileWallBoxes();
}

export function resetObstacles() {
  collision.obstacleThroats = [];
  collision.wallGrid = new Map(); collision.gridWalls = [];
  collision.shellGrid = new Map(); collision.shells = [];
  shellRas.cells = null; shellRas.cols = 0; shellRas.rows = 0;
  collision.solidStamp = new Uint32Array(0); collision.stampNo = 0;
  fileWallBoxes();
}

export function addSolids(list) {
  if (!list.length) return;
  const first = collision.gridWalls.length;
  collision.gridWalls = collision.gridWalls.concat(list);
  fileInGrid(collision.wallGrid, list, GRID_CELL, first);
  collision.solidStamp = new Uint32Array(collision.gridWalls.length);
  collision.stampNo = 0;
  fileWallBoxes();
}

// A new number marks every solid as not yet visited. At the largest the array holds, the marks are wiped to start over
function newSolidStamp() {
  if (++collision.stampNo >= 0xffffffff) { collision.solidStamp.fill(0); collision.stampNo = 1; }
}

const bitCount = v => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};

// Most creatures are in the open, so one bit per cell clears them
const nearWalls = {
  stale: true, x0: 0, z0: 0, cols: 0, rows: 0,
  bits: new Int32Array(0),    // one per cell, set where the cell has a list
  rank: new Int32Array(1),    // lists before each word of bits, so empty cells store nothing
  start: new Int32Array(1),   // list n is walls[start[n]] to walls[start[n + 1]]
  walls: new Int32Array(0),

  build() {
    this.stale = false;
    const box = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (const w of collision.gridWalls) {
      box.minX = Math.min(box.minX, w.minX); box.maxX = Math.max(box.maxX, w.maxX);
      box.minZ = Math.min(box.minZ, w.minZ); box.maxZ = Math.max(box.maxZ, w.maxZ);
    }
    this.cols = this.rows = 0;
    if (box.minX > box.maxX) return;
    const cell = NEAR_WALL_CELL, reach = NPC_RADIUS + cell * Math.SQRT1_2 + LAND_EPS;   // from a cell's centre, so its corners are covered
    this.x0 = Math.floor((box.minX - reach) / cell); this.z0 = Math.floor((box.minZ - reach) / cell);
    this.cols = Math.floor((box.maxX + reach) / cell) - this.x0 + 1; this.rows = Math.floor((box.maxZ + reach) / cell) - this.z0 + 1;

    const cellOf = [], wallOf = [];
    collision.gridWalls.forEach((w, i) => {
      const cx1 = Math.floor((w.maxX + reach) / cell), cz1 = Math.floor((w.maxZ + reach) / cell);
      for (let cz = Math.floor((w.minZ - reach) / cell); cz <= cz1; cz++) {
        for (let cx = Math.floor((w.minX - reach) / cell); cx <= cx1; cx++) {
          const x = (cx + 0.5) * cell, z = (cz + 0.5) * cell;
          if (closestOnRing(w.pts, x, z).d > reach && !pointInRing(w.pts, x, z)) continue;
          cellOf.push((cz - this.z0) * this.cols + cx - this.x0); wallOf.push(i);
        }
      }
    });
    const bits = this.bits = new Int32Array((this.cols * this.rows + 31) >>> 5), rank = this.rank = new Int32Array(bits.length + 1);
    for (const k of cellOf) bits[k >>> 5] |= 1 << (k & 31);
    for (let i = 0; i < bits.length; i++) rank[i + 1] = rank[i] + bitCount(bits[i]);
    const start = this.start = new Int32Array(rank[bits.length] + 1), walls = this.walls = new Int32Array(wallOf.length);
    for (const k of cellOf) start[this.listOf(k) + 1]++;
    for (let n = 1; n < start.length; n++) start[n] += start[n - 1];
    const next = start.slice();
    cellOf.forEach((k, i) => { walls[next[this.listOf(k)]++] = wallOf[i]; });
  },

  // -1 for a cell with no list
  listOf(k) {
    const word = this.bits[k >>> 5], bit = 1 << (k & 31);
    return (word & bit) === 0 ? -1 : this.rank[k >>> 5] + bitCount(word & (bit - 1));
  },

  // -1 past the walls' bounds
  cellAt(x, z) {
    if (this.stale) this.build();
    const cx = Math.floor(x / NEAR_WALL_CELL) - this.x0, cz = Math.floor(z / NEAR_WALL_CELL) - this.z0;
    return cx >= 0 && cz >= 0 && cx < this.cols && cz < this.rows ? cz * this.cols + cx : -1;
  },

  // Moves the body out of the first solid past index `tried` that it touches, and gives that solid's index or -1
  pushFrom(tried, pos, r, solidFrom, headY) {
    const k = this.cellAt(pos.x, pos.z), n = k < 0 ? -1 : this.listOf(k);
    if (n < 0) return -1;
    for (let i = this.start[n], iEnd = this.start[n + 1]; i < iEnd; i++) {
      const idx = this.walls[i];
      if (idx > tried && pushOut(idx, pos, r, solidFrom, headY)) return idx;
    }
    return -1;
  },

  touch(x, z, r, solidFrom, headY) {
    const k = this.cellAt(x, z), n = k < 0 ? -1 : this.listOf(k);
    if (n < 0) return false;
    for (let i = this.start[n], iEnd = this.start[n + 1]; i < iEnd; i++) if (wallContact(this.walls[i], x, z, r, solidFrom, headY) !== null) return true;
    return false;
  }
};

// The cell at x, z if no wall reaches a body in it, else NaN. A body's last answer as `known` spares the lookup within one cell
export function wallFreeCell(x, z, known) {
  const k = nearWalls.cellAt(x, z);
  return k === known || k < 0 || nearWalls.listOf(k) < 0 ? k : NaN;
}

// Null without a touch. Below solidFrom a body steps onto the piece instead
function wallContact(idx, x, z, r, solidFrom, headY) {
  const box = collision.wallBox, o = idx * WALL_BOX_STRIDE;
  if (solidFrom >= box[o + 5] - LAND_EPS || headY <= box[o + 4]) return null;
  if (x < box[o] - r || x > box[o + 1] + r || z < box[o + 2] - r || z > box[o + 3] + r) return null;
  const w = collision.gridWalls[idx];
  // Most hits are decided by distance, so the crossing test only runs inside the box
  const inside = x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ && pointInRing(w.pts, x, z);
  const c = closestOnRing(w.pts, x, z);
  c.inside = inside;
  return inside || c.d < r ? c : null;
}

// Moves the body out of one solid, and gives whether it touched
function pushOut(idx, pos, r, solidFrom, headY) {
  const c = wallContact(idx, pos.x, pos.z, r, solidFrom, headY);
  if (c === null) return false;
  const dx = c.inside ? c.x - pos.x : pos.x - c.x, dz = c.inside ? c.z - pos.z : pos.z - c.z;
  const len = Math.hypot(dx, dz) || 1;
  pos.x = c.x + (dx / len) * r;
  pos.z = c.z + (dz / len) * r;
  return true;
}

// Callers substep so thin walls are not skipped
export function resolveCollisions(pos, r = PLAYER_RADIUS,
  feetY = pos.y - EYE_HEIGHT, headY = pos.y + HEAD_CLEAR, stepUp = 0) {
  const solidFrom = feetY + stepUp;
  let pushed = false;

  for (let pass = 0; pass < 4; pass++) {
    // Solids are filed under every cell they touch, so only the circle's own cells matter
    const cx0 = Math.floor((pos.x - r) / GRID_CELL), cx1 = Math.floor((pos.x + r) / GRID_CELL);
    const cz0 = Math.floor((pos.z - r) / GRID_CELL), cz1 = Math.floor((pos.z + r) / GRID_CELL);
    const oneCell = cx0 === cx1 && cz0 === cz1;   // true means no solid can come up twice, so none is stamped
    let moved = false, settled = false, tried = -1;   // solids up to index `tried` are done in this pass
    if (r <= NPC_RADIUS) {
      if (!oneCell) { if (!nearWalls.touch(pos.x, pos.z, r, solidFrom, headY)) break; }
      // The short list runs in the same order as the wide cell's, and holds all a body can touch while it stays in that cell
      else while (!settled && Math.floor((pos.x - r) / GRID_CELL) === cx0 && Math.floor((pos.x + r) / GRID_CELL) === cx0 &&
        Math.floor((pos.z - r) / GRID_CELL) === cz0 && Math.floor((pos.z + r) / GRID_CELL) === cz0) {
        const hit = nearWalls.pushFrom(tried, pos, r, solidFrom, headY);
        if (hit < 0) settled = true;
        else { tried = hit; moved = true; }
      }
    }
    if (!settled) {
      if (!oneCell) newSolidStamp();
      for (let gx = cx0; gx <= cx1; gx++) {
        for (let gz = cz0; gz <= cz1; gz++) {
          const bucket = collision.wallGrid.get(cellKey(gx, gz));
          if (!bucket) continue;

          for (const idx of bucket) {
            if (idx <= tried) continue;
            if (!oneCell) {
              if (collision.solidStamp[idx] === collision.stampNo) continue;
              collision.solidStamp[idx] = collision.stampNo;
            }
            if (pushOut(idx, pos, r, solidFrom, headY)) moved = true;
          }
        }
      }
    }
    if (!moved) break;
    pushed = true;
  }
  return pushed;
}

export function moveAndCollide(pos, dx, dz, stepUp = 0) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SUBSTEP));
  for (let k = 0; k < n; k++) {
    pos.x += dx / n;
    pos.z += dz / n;
    resolveCollisions(pos, PLAYER_RADIUS, pos.y - EYE_HEIGHT, pos.y + HEAD_CLEAR, stepUp);
  }
}

// Only surfaces the feet started above count
export function supportAt(x, z, fromFeet, toFeet, stepUp = 0) {
  let best = groundAt(x, z);
  const cx = Math.floor(x / GRID_CELL), cz = Math.floor(z / GRID_CELL);
  const ok = y => y > best && y <= fromFeet + LAND_EPS + stepUp && y >= toFeet;

  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const key = cellKey(cx + ox, cz + oz);

      const bucket = collision.wallGrid.get(key);
      if (bucket) {
        for (const idx of bucket) {
          const w = collision.gridWalls[idx];
          if (!ok(w.top)) continue;
          if (outsideBounds(w, x, z)) continue;
          if (pointInRing(w.pts, x, z)) best = w.top;
        }
      }

      const sb = collision.shellGrid.get(key);
      if (sb) {
        for (const idx of sb) {
          const w = collision.shells[idx];
          const roof = ok(w.top), floor = ok(w.floor);
          if (!roof && !floor) continue;
          if (outsideBounds(w, x, z)) continue;
          if (!pointInShell(w, x, z)) continue;
          if (roof) best = w.top;
          else best = w.floor;
        }
      }
    }
  }
  return best;
}

export function ceilingAt(x, z, fromHead, toHead) {
  let best = Infinity;
  const g = groundAt(x, z);
  const cx = Math.floor(x / GRID_CELL), cz = Math.floor(z / GRID_CELL);
  const ok = y => y < best && y >= fromHead - LAND_EPS && y < toHead;

  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const key = cellKey(cx + ox, cz + oz);

      const bucket = collision.wallGrid.get(key);
      if (bucket) {
        for (const idx of bucket) {
          const w = collision.gridWalls[idx];
          if (w.base <= g + 0.05 || !ok(w.base)) continue;
          if (outsideBounds(w, x, z)) continue;
          if (pointInRing(w.pts, x, z)) best = w.base;
        }
      }

      const sb = collision.shellGrid.get(key);
      if (sb) {
        for (const idx of sb) {
          const w = collision.shells[idx];
          const ceil = ok(w.ceil), under = w.raised && ok(w.base);
          if (!ceil && !under) continue;
          if (outsideBounds(w, x, z)) continue;
          if (!pointInShell(w, x, z)) continue;
          if (under) best = w.base;
          else best = w.ceil;
        }
      }
    }
  }
  return best;
}

export function clipSpanY(t0, t1, ay, dy, lo, hi) {
  if (dy === 0) return ay >= lo && ay <= hi && t0 <= t1 ? t0 : Infinity;
  const u = (lo - ay) / dy, v = (hi - ay) / dy;
  const s0 = Math.max(t0, Math.min(u, v)), s1 = Math.min(t1, Math.max(u, v));
  return s0 <= s1 ? s0 : Infinity;
}

function ringCrossings(pts, ax, az, dx, dz, out) {
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ex = pts[i][0] - pts[j][0], ez = pts[i][1] - pts[j][1];
    const den = dx * ez - dz * ex;
    if (den === 0) continue;   // parallel to the edge
    const qx = pts[j][0] - ax, qz = pts[j][1] - az;
    const t = (qx * ez - qz * ex) / den, s = (qx * dz - qz * dx) / den;
    if (t >= 0 && t <= 1 && s >= 0 && s < 1) out.push(t);
  }
}

function firstInside(ts, in0, ay, dy, lo, hi) {
  let inside = in0, from = 0;
  for (let k = 0; k <= ts.length; k++) {
    const to = k < ts.length ? ts[k] : 1;
    if (inside) { const t = clipSpanY(from, to, ay, dy, lo, hi); if (t < Infinity) return t; }
    inside = !inside; from = to;
  }
  return Infinity;
}

function prismHit(w, ax, ay, az, dx, dy, dz) {
  _ts.length = 0;
  ringCrossings(w.pts, ax, az, dx, dz, _ts);
  _ts.sort((p, q) => p - q);
  return firstInside(_ts, pointInRing(w.pts, ax, az), ay, dy, w.base, w.top);
}

// Amanatides-Woo. Use cx and cz first, then advance until false
const CELL_WALK_MAX = 1024;   // so a bad segment cannot loop forever
class CellWalk {
  constructor() {
    this.cx = 0; this.cz = 0; this.endX = 0; this.endZ = 0; this.stepX = 0; this.stepZ = 0;
    this.nextX = 0; this.nextZ = 0; this.deltaX = 0; this.deltaZ = 0; this.left = 0;
  }

  start(ax, az, bx, bz, cellSize) {
    const dx = bx - ax, dz = bz - az;
    const cx = this.cx = Math.floor(ax / cellSize), cz = this.cz = Math.floor(az / cellSize);
    this.endX = Math.floor(bx / cellSize); this.endZ = Math.floor(bz / cellSize);
    this.stepX = dx > 0 ? 1 : -1; this.stepZ = dz > 0 ? 1 : -1;
    this.deltaX = dx !== 0 ? cellSize / Math.abs(dx) : Infinity;
    this.deltaZ = dz !== 0 ? cellSize / Math.abs(dz) : Infinity;
    this.nextX = dx !== 0 ? (dx > 0 ? (cx + 1) * cellSize - ax : ax - cx * cellSize) / Math.abs(dx) : Infinity;
    this.nextZ = dz !== 0 ? (dz > 0 ? (cz + 1) * cellSize - az : az - cz * cellSize) / Math.abs(dz) : Infinity;
    this.left = CELL_WALK_MAX;
  }

  // Stops once a found hit lies in the cells already walked
  advance(foundT = Infinity) {
    if (this.cx === this.endX && this.cz === this.endZ) return false;
    const exitT = Math.min(this.nextX, this.nextZ);
    if (foundT <= exitT || exitT > 1 || --this.left === 0) return false;
    if (this.nextX < this.nextZ) { this.nextX += this.deltaX; this.cx += this.stepX; }
    else { this.nextZ += this.deltaZ; this.cz += this.stepZ; }
    return true;
  }
}
const _solidWalk = new CellWalk(), _coverWalk = new CellWalk();

const _ts = [];
let _shellStamp = new Uint32Array(0), _shellStampNo = 0;
export function segmentHit(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  if (_shellStamp.length !== collision.shells.length) { _shellStamp = new Uint32Array(collision.shells.length); _shellStampNo = 0; }
  newSolidStamp();
  if (++_shellStampNo >= 0xffffffff) { _shellStamp.fill(0); _shellStampNo = 1; }
  const walk = _solidWalk;
  walk.start(ax, az, bx, bz, GRID_CELL);
  let best = Infinity;
  do {
    const key = cellKey(walk.cx, walk.cz);
    const bucket = collision.wallGrid.get(key);
    if (bucket) {
      for (const idx of bucket) {
        if (collision.solidStamp[idx] === collision.stampNo) continue;
        collision.solidStamp[idx] = collision.stampNo;
        const w = collision.gridWalls[idx];
        if (Math.max(ax, bx) < w.minX || Math.min(ax, bx) > w.maxX || Math.max(az, bz) < w.minZ || Math.min(az, bz) > w.maxZ) continue;
        const t = w.hull ? w.hull.segmentHit(ax, ay, az, dx, dy, dz) : prismHit(w, ax, ay, az, dx, dy, dz);
        if (t < best) best = t;
      }
    }
    const sb = collision.shellGrid.get(key);
    if (sb) {
      for (const idx of sb) {
        if (_shellStamp[idx] === _shellStampNo) continue;
        _shellStamp[idx] = _shellStampNo;
        const s = collision.shells[idx];
        if (Math.max(ax, bx) < s.minX || Math.min(ax, bx) > s.maxX || Math.max(az, bz) < s.minZ || Math.min(az, bz) > s.maxZ) continue;
        _ts.length = 0;
        ringCrossings(s.pts, ax, az, dx, dz, _ts);
        for (const h of s.holes) ringCrossings(h, ax, az, dx, dz, _ts);
        _ts.sort((p, q) => p - q);
        const in0 = pointInShell(s, ax, az);
        // The ground under a raised floor counts as solid too
        const t = Math.min(firstInside(_ts, in0, ay, dy, s.ceil, s.top),
          firstInside(_ts, in0, ay, dy, s.raised ? s.base : -Infinity, s.floor));
        if (t < best) best = t;
      }
    }
  } while (walk.advance(best));
  return best;
}

// Doorways are gaps between wall pieces, so NPCs see through open doors
export const cover = {
  items: [], grid: new Map(), stamp: new Uint32Array(0), no: 0,
  // Flat per piece, so blocks() stays in cache. Base, top, then per edge n.x, n.z and c, with inside where n . p <= c
  pieces: new Float64Array(0),
  pieceStart: new Int32Array(1),   // piece k is pieces[pieceStart[k]] to pieces[pieceStart[k + 1]]
  // Flat, so blocks() indexes an array instead of hashing a key per cell
  flat: [], fx0: 0, fz0: 0, fw: 0, fh: 0,
  filled: new Int32Array(0),   // one bit per cell of flat, so a line over open ground reads almost no memory
  // Per piece its circle's x, z and radius, which clear most pieces a line only passes near
  circles: new Float64Array(0),

  reset() { this.clear(); },
  clear() { this.items = []; this.grid = new Map(); this.stamp = new Uint32Array(0); this.no = 0; this.filled = new Int32Array(0); this.circles = new Float64Array(0); this.flat = []; this.fw = this.fh = 0; this.pieces = new Float64Array(0); this.pieceStart = new Int32Array(1); },

  add(list) {
    if (!list.length) return;
    const first = this.items.length;
    const start = new Int32Array(first + list.length + 1);
    start.set(this.pieceStart);
    list.forEach((w, i) => { start[first + i + 1] = start[first + i] + 2 + 3 * w.pts.length; });
    const pieces = new Float64Array(start[start.length - 1]);
    pieces.set(this.pieces);
    this.pieces = pieces; this.pieceStart = start;
    let o = start[first];
    for (const w of list) {
      pieces[o++] = w.base; pieces[o++] = w.top;
      let cx = 0, cz = 0;
      for (const p of w.pts) { cx += p[0]; cz += p[1]; }
      cx /= w.pts.length; cz /= w.pts.length;
      for (let i = 0, j = w.pts.length - 1; i < w.pts.length; j = i++) {
        const a = w.pts[j], b = w.pts[i];
        let nx = b[1] - a[1], nz = a[0] - b[0];
        if (nx * (cx - a[0]) + nz * (cz - a[1]) > 0) { nx = -nx; nz = -nz; }
        pieces[o++] = nx; pieces[o++] = nz; pieces[o++] = nx * a[0] + nz * a[1];
      }
    }
    this.items = this.items.concat(list);
    fileInGrid(this.grid, list, COVER_CELL, first);
    this.stamp = new Uint32Array(this.items.length);
    this.no = 0;
    this.index();
  },

  index() {
    ({ x0: this.fx0, z0: this.fz0, cols: this.fw, rows: this.fh, cells: this.flat } = flattenCells(this.grid));
    this.filled = new Int32Array((this.flat.length + 31) >>> 5);
    this.flat.forEach((bucket, k) => { if (bucket !== null) this.filled[k >>> 5] |= 1 << (k & 31); });
    this.circles = new Float64Array(3 * this.items.length);
    this.items.forEach(({ pts, minX, maxX, minZ, maxZ }, i) => {
      // The sides of a piece that is not convex can close off ground outside it, so a circle would miss some
      const radius = this.isConvex(i, pts) ? Math.hypot(maxX - minX, maxZ - minZ) / 2 + LAND_EPS : Infinity;
      this.circles.set([(minX + maxX) / 2, (minZ + maxZ) / 2, radius], 3 * i);
    });
  },

  // True when every corner lies inside every side and the piece has some area
  isConvex(i, pts) {
    for (let e = this.pieceStart[i] + 2; e < this.pieceStart[i + 1]; e += 3) {
      for (const [x, z] of pts) if (this.pieces[e] * x + this.pieces[e + 1] * z > this.pieces[e + 2] + 1e-6) return false;
    }
    return Math.abs(ringArea(pts)) > 1e-4;
  },

  // Cyrus-Beck clip against each piece on the line's cells
  blocks(ax, ay, az, bx, by, bz) {
    if (this.items.length === 0) return false;
    const dx = bx - ax, dz = bz - az, dy = by - ay;
    if (++this.no >= 0xffffffff) { this.stamp.fill(0); this.no = 1; }
    const flat = this.flat, fx0 = this.fx0, fz0 = this.fz0, fw = this.fw, fh = this.fh, pieces = this.pieces, pieceStart = this.pieceStart;
    const filled = this.filled, circles = this.circles, length = Math.sqrt(dx * dx + dz * dz);
    const walk = _coverWalk;
    walk.start(ax, az, bx, bz, COVER_CELL);
    do {
      const fc = walk.cx - fx0, fr = walk.cz - fz0;
      const cell = fr * fw + fc;
      if (fc >= 0 && fr >= 0 && fc < fw && fr < fh && (filled[cell >>> 5] & (1 << (cell & 31))) !== 0) {
        for (const k of flat[cell]) {
          const c = 3 * k;
          if (Math.abs((circles[c] - ax) * dz - (circles[c + 1] - az) * dx) > circles[c + 2] * length) continue;
          if (this.stamp[k] === this.no) continue;
          this.stamp[k] = this.no;
          const first = pieceStart[k], end = pieceStart[k + 1];
          let t0 = 0, t1 = 1;
          for (let e = first + 2; e < end && t0 <= t1; e += 3) {
            const nx = pieces[e], nz = pieces[e + 1];
            const num = pieces[e + 2] - (nx * ax + nz * az);
            const den = nx * dx + nz * dz;
            if (den === 0) { if (num < 0) t1 = -1; }
            else if (den > 0) { const t = num / den; if (t < t1) t1 = t; }
            else { const t = num / den; if (t > t0) t0 = t; }
          }
          if (t0 > t1) continue;
          const y0 = ay + dy * t0, y1 = ay + dy * t1;
          if (Math.min(y0, y1) < pieces[first + 1] && Math.max(y0, y1) > pieces[first]) return true;
        }
      }
    } while (walk.advance());
    return false;
  }
};
// Where a cell's tile is filed, and its bit within that tile
const occTileKey = (c, r) => cellKey(c >> OCC_TILE_BITS, r >> OCC_TILE_BITS);
const occBit = (c, r) => ((r & OCC_TILE_MASK) << OCC_TILE_BITS) | (c & OCC_TILE_MASK);

export const occ = {
  tiles: new Map(),
  _lk: NaN, _lt: null,

  // Built once at the end of build(), since tiles are only created there
  flat: null, fc0: 0, fr0: 0, fw: 0, fh: 0,

  // A cell with no tile is open, and Animal.move keeps to the provider's bounds
  blockedAt(x, z) {
    const c = Math.floor(x * OCC_INV), r = Math.floor(z * OCC_INV);
    let t;
    if (this.flat !== null) {
      const tc = (c >> OCC_TILE_BITS) - this.fc0, tr = (r >> OCC_TILE_BITS) - this.fr0;
      if (tc < 0 || tr < 0 || tc >= this.fw || tr >= this.fh) return false;
      t = this.flat[tr * this.fw + tc];
      if (t === null) return false;
    } else {
      t = this.tiles.get(occTileKey(c, r));
      if (t === undefined) return false;
    }
    const i = occBit(c, r);
    return ((t[i >>> 5] >>> (i & 31)) & 1) === 1;
  },

  reset() { this.clear(); },
  clear() {
    this.tiles = new Map();
    this._lk = NaN; this._lt = null;
    this.flat = null;
  },

  index() {
    ({ x0: this.fc0, z0: this.fr0, cols: this.fw, rows: this.fh, cells: this.flat } = flattenCells(this.tiles));
  },

  build() {
    this.clear();
    if (nearWalls.stale) nearWalls.build();   // while loading, or the first tick would stall on it
    for (const w of collision.gridWalls) {
      if (w.walkable) continue;
      const gp = groundAt((w.minX + w.maxX) / 2, (w.minZ + w.maxZ) / 2);
      if (w.top <= gp + LAND_EPS || w.base >= gp + NPC_COLLIDE_H) continue;
      const pts = w.pts;
      this.fillRing(pts);
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) this.stampSeg(pts[j], pts[i], NPC_RADIUS);
    }

    // Lanes run a cell past the grown wall on both sides
    const ext = NPC_RADIUS + OCC_CELL;
    const lane = ([ox, oz, qx, qz]) => {
      const len = Math.hypot(qx - ox, qz - oz);
      if (len < 1e-6) return;
      const ux = (qx - ox) / len, uz = (qz - oz) / len;
      this.carve(ox - ux * ext, oz - uz * ext, qx + ux * ext, qz + uz * ext);
    };
    for (const s of collision.shells) for (const t of s.throats) lane(t);
    for (const t of collision.obstacleThroats) lane(t);
    this.index();
  },

  set(c, r) {
    const k = occTileKey(c, r);
    let t;
    if (k === this._lk) t = this._lt;
    else {
      t = this.tiles.get(k);
      if (t === undefined) { this.tiles.set(k, t = new Uint32Array(OCC_TILE_WORDS)); this.flat = null; }
      this._lk = k; this._lt = t;
    }
    const i = occBit(c, r);
    t[i >>> 5] |= 1 << (i & 31);
  },

  fillRing(pts) {
    const { minZ, maxZ } = bounds(pts);
    const r0 = Math.floor(minZ * OCC_INV), r1 = Math.floor(maxZ * OCC_INV);
    const xs = [];
    for (let r = r0; r <= r1; r++) {
      rowCrossings(pts, (r + 0.5) * OCC_CELL, xs);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.ceil(xs[k] * OCC_INV - 0.5);
        const c1 = Math.floor(xs[k + 1] * OCC_INV - 0.5);
        for (let c = c0; c <= c1; c++) this.set(c, r);
      }
    }
  },

  stampSeg(a, b, half) {
    const [x0, z0] = a, [x1, z1] = b;
    const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz, h2 = half * half;
    const c0 = Math.floor((Math.min(x0, x1) - half) * OCC_INV);
    const c1 = Math.floor((Math.max(x0, x1) + half) * OCC_INV);
    const r0 = Math.floor((Math.min(z0, z1) - half) * OCC_INV);
    const r1 = Math.floor((Math.max(z0, z1) + half) * OCC_INV);
    for (let r = r0; r <= r1; r++) {
      const zc = (r + 0.5) * OCC_CELL, along = (zc - z0) * dz;
      for (let c = c0; c <= c1; c++) {
        const xc = (c + 0.5) * OCC_CELL;
        const t = shareAlongSegment((xc - x0) * dx + along, l2);
        const ex = xc - (x0 + dx * t), ez = zc - (z0 + dz * t);
        if (ex * ex + ez * ez < h2) this.set(c, r);
      }
    }
  },

  // Growing walls by the body radius would close narrow doors, so carve a 4-connected lane
  carve(ax, az, bx, bz) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) * OCC_INV * 4));
    let pc = 0, pr = 0;
    for (let k = 0; k <= n; k++) {
      const c = Math.floor((ax + (bx - ax) * k / n) * OCC_INV);
      const r = Math.floor((az + (bz - az) * k / n) * OCC_INV);
      if (k > 0) {
        if (c === pc && r === pr) continue;
        if (c !== pc && r !== pr) this.unblock(c, pr);
      }
      this.unblock(c, r);
      pc = c; pr = r;
    }
  },

  unblock(c, r) {
    const t = this.tiles.get(occTileKey(c, r));
    if (t === undefined) return;
    const x = (c + 0.5) * OCC_CELL, z = (r + 0.5) * OCC_CELL;
    const f = baseAt(x, z) + STEP_UP;
    if (solidOverlap(x, z, OCC_CARVE_KEEP, f, f + NPC_COLLIDE_H)) return;
    const i = occBit(c, r);
    t[i >>> 5] &= ~(1 << (i & 31));
  }
};

export function solidOverlap(x, z, r, feetY, headY) {
  const cx0 = Math.floor((x - r) / GRID_CELL), cx1 = Math.floor((x + r) / GRID_CELL);
  const cz0 = Math.floor((z - r) / GRID_CELL), cz1 = Math.floor((z + r) / GRID_CELL);
  for (let gx = cx0; gx <= cx1; gx++) {
    for (let gz = cz0; gz <= cz1; gz++) {
      const bucket = collision.wallGrid.get(cellKey(gx, gz));
      if (!bucket) continue;
      for (const idx of bucket) {
        const w = collision.gridWalls[idx];
        if (feetY >= w.top - LAND_EPS || headY <= w.base) continue;
        if (x < w.minX - r || x > w.maxX + r || z < w.minZ - r || z > w.maxZ + r) continue;
        if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ &&
          pointInRing(w.pts, x, z)) return true;
        if (closestOnRing(w.pts, x, z).d < r) return true;
      }
    }
  }
  return false;
}

// The raster answers most queries, and only edge cells need the exact test
export function shellAt(x, z) {
  const R = shellRas;
  if (R.cells === null) return shellAtExact(x, z);
  const c = Math.floor((x - R.x0) * R.inv), r = Math.floor((z - R.z0) * R.inv);
  if (c >= 0 && r >= 0 && c < R.cols && r < R.rows) {
    const v = R.cells[r * R.cols + c];
    return v === SHELL_AMBIG ? shellAtExact(x, z) : v;
  }
  return -1;
}

// True where no footprint can touch the box
export function shellFree(x0, z0, x1, z1) {
  const R = shellRas;
  if (R.cells === null) return collision.shells.length === 0;
  const c0 = Math.max(0, Math.floor((x0 - R.x0) * R.inv)), c1 = Math.min(R.cols - 1, Math.floor((x1 - R.x0) * R.inv));
  const r0 = Math.max(0, Math.floor((z0 - R.z0) * R.inv)), r1 = Math.min(R.rows - 1, Math.floor((z1 - R.z0) * R.inv));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (R.cells[r * R.cols + c] !== SHELL_OUT) return false;
  return true;
}

// Once edge cells are marked AMBIG, one centre test per run of cells is enough
export function buildShellRaster(list) {
  const R = shellRas;
  R.cells = null; R.cols = 0; R.rows = 0;
  if (!list.length) return;

  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const s of list) {
    if (s.minX < minX) minX = s.minX;
    if (s.maxX > maxX) maxX = s.maxX;
    if (s.minZ < minZ) minZ = s.minZ;
    if (s.maxZ > maxZ) maxZ = s.maxZ;
  }
  const area = (maxX - minX + 2) * (maxZ - minZ + 2);
  const cell = Math.max(SHELL_CELL, Math.sqrt(area / SHELL_MAX_CELLS));
  const inv = 1 / cell;
  const x0 = minX - cell, z0 = minZ - cell;
  const cols = Math.ceil((maxX - x0) * inv) + 2;
  const rows = Math.ceil((maxZ - z0) * inv) + 2;
  const cells = new (list.length < 32767 ? Int16Array : Int32Array)(cols * rows).fill(SHELL_OUT);
  const E = SHELL_EPS;

  const markEdge = (ax, az, bx, bz) => {
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - E - x0) * inv));
    const c1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + E - x0) * inv));
    const r0 = Math.max(0, Math.floor((Math.min(az, bz) - E - z0) * inv));
    const r1 = Math.min(rows - 1, Math.floor((Math.max(az, bz) + E - z0) * inv));
    const dx = bx - ax, dz = bz - az;
    for (let r = r0; r <= r1; r++) {
      const zlo = z0 + r * cell - E - az, zhi = zlo + cell + 2 * E;
      for (let c = c0; c <= c1; c++) {
        const xlo = x0 + c * cell - E - ax, xhi = xlo + cell + 2 * E;
        const s1 = dx * zlo - dz * xlo, s2 = dx * zlo - dz * xhi;
        const s3 = dx * zhi - dz * xlo, s4 = dx * zhi - dz * xhi;
        if ((s1 > 0 && s2 > 0 && s3 > 0 && s4 > 0) || (s1 < 0 && s2 < 0 && s3 < 0 && s4 < 0)) continue;
        cells[r * cols + c] = SHELL_AMBIG;
      }
    }
  };
  const markRing = pts => {
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      markEdge(pts[j][0], pts[j][1], pts[i][0], pts[i][1]);
    }
  };
  for (const s of list) {
    markRing(s.pts);
    for (const h of s.holes) markRing(h);
  }

  for (let idx = 0; idx < list.length; idx++) {
    const s = list[idx];
    const c0 = Math.floor((s.minX - x0) * inv), c1 = Math.floor((s.maxX - x0) * inv);
    const r0 = Math.floor((s.minZ - z0) * inv), r1 = Math.floor((s.maxZ - z0) * inv);
    for (let r = r0; r <= r1; r++) {
      const zc = z0 + (r + 0.5) * cell;
      let inRun = false, inside = false;
      for (let c = c0; c <= c1; c++) {
        const k = r * cols + c, v = cells[k];
        if (v === SHELL_AMBIG) { inRun = false; continue; }
        if (!inRun) { inside = pointInShell(s, x0 + (c + 0.5) * cell, zc); inRun = true; }
        if (inside) cells[k] = v === SHELL_OUT ? idx : SHELL_AMBIG;
      }
    }
  }

  R.cells = cells; R.x0 = x0; R.z0 = z0; R.cols = cols; R.rows = rows;
  R.cell = cell; R.inv = inv;
}

function shellAtExact(x, z) {
  const bucket = collision.shellGrid.get(cellKey(Math.floor(x / GRID_CELL), Math.floor(z / GRID_CELL)));
  if (!bucket) return -1;
  for (const idx of bucket) {
    const s = collision.shells[idx];
    if (outsideBounds(s, x, z)) continue;
    if (pointInShell(s, x, z)) return idx;
  }
  return -1;
}

// Catches doorways the solid test misses
function nearShell(x, z, m) {
  const cx0 = Math.floor((x - m) / GRID_CELL), cx1 = Math.floor((x + m) / GRID_CELL);
  const cz0 = Math.floor((z - m) / GRID_CELL), cz1 = Math.floor((z + m) / GRID_CELL);
  for (let gx = cx0; gx <= cx1; gx++) {
    for (let gz = cz0; gz <= cz1; gz++) {
      const bucket = collision.shellGrid.get(cellKey(gx, gz));
      if (!bucket) continue;
      for (const idx of bucket) {
        const s = collision.shells[idx];
        if (x < s.minX - m || x > s.maxX + m || z < s.minZ - m || z > s.maxZ + m) continue;
        if (closestOnRing(s.pts, x, z).d < m) return true;
      }
    }
  }
  return false;
}

// Falls back to (x, z) when no ring has a fit
function spawnOk(px, pz) {
  const g = groundAt(px, pz);
  return shellAt(px, pz) < 0 && !isWaterAt(px, pz) &&
    !nearShell(px, pz, SPAWN_CLEAR) &&
    !solidOverlap(px, pz, PLAYER_RADIUS + 0.1, g, g + EYE_HEIGHT + HEAD_CLEAR);
}

export function streetSpawn(roads, x, z) {
  const cands = [];
  for (const r of roads || []) {
    if (PATH_KINDS.has(r.kind)) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / STREET_STEP));
      for (let k = 0; k <= n; k++) {
        const px = x0 + (x1 - x0) * k / n, pz = z0 + (z1 - z0) * k / n;
        cands.push({ px, pz, d: (px - x) ** 2 + (pz - z) ** 2 });
      }
    }
  }
  cands.sort((a, b) => a.d - b.d);
  for (const c of cands) if (spawnOk(c.px, c.pz)) return [c.px, c.pz];
  return null;
}

export function outdoorSpawn(x, z, maxR = 200) {
  const ok = spawnOk;
  if (ok(x, z)) return [x, z];
  for (let d = 0.5; d <= maxR; d += 0.5) {
    const n = Math.max(8, Math.ceil(2 * Math.PI * d / 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (ok(px, pz)) return [px, pz];
    }
  }
  return [x, z];
}

export function isOpen(x, z) {
  const b = collision.openBounds;
  const m = 1;
  if (x < b.minX + m || x > b.maxX - m || z < b.minZ + m || z > b.maxZ - m) return false;
  if (isWaterAt(x, z)) return false;
  if (shellAt(x, z) >= 0) return false;
  if (occ.blockedAt(x, z)) return false;
  const g = groundAt(x, z);
  return !solidOverlap(x, z, NPC_RADIUS + 0.15, g, g + NPC_COLLIDE_H);
}
