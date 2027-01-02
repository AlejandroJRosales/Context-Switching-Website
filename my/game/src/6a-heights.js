// The measured ground, and geometry laid over it
import * as THREE from 'three';
import {
  ELEV_STEP, ELEV_MARGIN, ELEV_FLAT_M
} from './1-config.js';
import {
  bounds, pointInRing
} from './2-core.js';

// Split along the ground meshes' diagonal, so everything sits on the triangle that is seen
export function gridHeight(data, columns, rows, fx, fz) {
  const lastX = columns - 1, lastZ = rows - 1;
  fx = Math.max(0, Math.min(lastX, fx));
  fz = Math.max(0, Math.min(lastZ, fz));
  const i = Math.min(Math.floor(fx), lastX - 1), j = Math.min(Math.floor(fz), lastZ - 1);
  const tx = fx - i, tz = fz - j, k = j * columns + i;
  const right = data[k + 1], below = data[k + columns];
  if (tx + tz <= 1) return data[k] + (right - data[k]) * tx + (below - data[k]) * tz;
  const far = data[k + columns + 1];
  return far + (below - far) * (1 - tx) + (right - far) * (1 - tz);
}

export const elevation = {
  active: false, half: 0, step: ELEV_STEP, n: 0, data: null, min: 0, max: 0,

  set(g) {
    if (!g) { this.clear(); return; }
    Object.assign(this, g);
    this.active = true;
  },
  reset() { this.clear(); },
  clear() {
    this.active = false; this.data = null; this.n = 0; this.min = 0; this.max = 0;
  },

  // The square a world of this radius builds on, up to ELEV_MARGIN past it where heights were measured
  halfFor(radius) { return this.active ? Math.min(radius + ELEV_MARGIN, this.half) : radius; },

  at(x, z) { return this.active ? this.sample(this.data, x, z) : 0; },

  // `nodes` holds one value per measured height
  sample(nodes, x, z) { return gridHeight(nodes, this.n, this.n, (x + this.half) / this.step, (z + this.half) / this.step); },

  // Taken across a whole step each side, so shading flows over the triangles instead of showing each one
  normalAt(x, z, out, o) {
    const st = this.step;
    const nx = this.at(x - st, z) - this.at(x + st, z), nz = this.at(x, z - st) - this.at(x, z + st), ny = 2 * st;
    const len = Math.hypot(nx, ny, nz);
    out[o] = nx / len; out[o + 1] = ny / len; out[o + 2] = nz / len;
  },

  // Interior samples count too, not only the corners
  span(pts) {
    if (!this.active) return [0, 0];
    let lo = Infinity, hi = -Infinity;
    const take = h => { if (h < lo) lo = h; if (h > hi) hi = h; };
    for (const [x, z] of pts) take(this.at(x, z));
    const b = bounds(pts), st = this.step;
    for (let z = b.minZ + st / 2; z < b.maxZ; z += st) {
      for (let x = b.minX + st / 2; x < b.maxX; x += st) {
        if (pointInRing(pts, x, z)) take(this.at(x, z));
      }
    }
    return [lo, hi];
  }
};

function clipPolygon(polygon, a, b, c) {
  const kept = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    const dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp >= 0) kept.push(p);
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
      const t = dp / (dp - dq);
      kept.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return kept;
}

// Cut along the ground mesh's own triangles, so the ground cannot show through on a slope.
// `rise` is an optional extra height per measured node
export function drape(g, rise = null) {
  const P = g.attributes.position.array, C = g.attributes.color.array;
  const { half, step } = elevation, last = elevation.n - 1;
  let pos = new Float32Array(Math.max(1024, P.length * 2)), col = new Float32Array(pos.length), nor = new Float32Array(pos.length);
  let n = 0;
  const grown = array => { const bigger = new Float32Array(array.length * 2); bigger.set(array); return bigger; };

  const emit = (polygon, t) => {
    for (let k = 1; k < polygon.length - 1; k++) {
      const [a, b, c] = [polygon[0], polygon[k], polygon[k + 1]];
      if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) < 1e-9) continue;   // no area
      if (n + 9 > pos.length) { pos = grown(pos); col = grown(col); nor = grown(nor); }
      for (const [u, v] of [a, b, c]) {
        const x = u * step - half, z = v * step - half;
        pos[n] = x; pos[n + 1] = P[t + 1] + elevation.at(x, z) + (rise ? elevation.sample(rise, x, z) : 0); pos[n + 2] = z;
        col[n] = C[t]; col[n + 1] = C[t + 1]; col[n + 2] = C[t + 2];
        elevation.normalAt(x, z, nor, n);
        n += 3;
      }
    }
  };

  for (let t = 0; t < P.length; t += 9) {
    // In grid squares, where the ground's triangle edges are whole u, whole v and whole u + v
    const triangle = [0, 3, 6].map(k => [(P[t + k] + half) / step, (P[t + k + 2] + half) / step]);
    const us = triangle.map(p => p[0]);
    const i0 = Math.max(0, Math.floor(Math.min(...us))), i1 = Math.min(last - 1, Math.floor(Math.max(...us)));
    for (let i = i0; i <= i1; i++) {
      const column = clipPolygon(clipPolygon(triangle, 1, 0, i), -1, 0, -i - 1);
      if (column.length < 3) continue;
      const cv = column.map(p => p[1]);
      const j0 = Math.max(0, Math.floor(Math.min(...cv))), j1 = Math.min(last - 1, Math.floor(Math.max(...cv)));
      for (let j = j0; j <= j1; j++) {
        const square = clipPolygon(clipPolygon(column, 0, 1, j), 0, -1, -j - 1);
        // Close to flat needs no diagonal cut, which saves triangles on level streets
        const k = j * (last + 1) + i;
        const flat = D => Math.abs(D[k] + D[k + last + 2] - D[k + 1] - D[k + last + 1]) < ELEV_FLAT_M;
        if (flat(elevation.data) && (!rise || flat(rise))) { emit(square, t); continue; }
        emit(clipPolygon(square, -1, -1, -i - j - 1), t);
        emit(clipPolygon(square, 1, 1, i + j + 1), t);
      }
    }
  }
  g.dispose();
  if (!n) return null;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos.slice(0, n), 3));
  out.setAttribute('color', new THREE.BufferAttribute(col.slice(0, n), 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor.slice(0, n), 3));
  return out;
}

export function terrainGrid(westX, eastX, northZ, southZ, y) {
  const segX = elevation.active ? Math.max(1, Math.round((eastX - westX) / ELEV_STEP)) : 1;
  const segZ = elevation.active ? Math.max(1, Math.round((southZ - northZ) / ELEV_STEP)) : 1;
  const g = new THREE.PlaneGeometry(eastX - westX, southZ - northZ, segX, segZ);
  g.rotateX(-Math.PI / 2);
  g.translate((westX + eastX) / 2, y, (northZ + southZ) / 2);
  if (elevation.active) {
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) a.setY(i, y + elevation.at(a.getX(i), a.getZ(i)));
    g.computeVertexNormals();
  }
  return g;
}
