// Removes the triangles a mesh can spare, after Garland and Heckbert's quadric error metrics with Hoppe's attribute terms

// Each vertex sums 10 numbers for error in position, its area, and 4 for each attribute
const AREA = 10, FIRST_ATTRIBUTE = 11;
const KEEPS_FACING = 0.3;   // least cosine between a triangle before and after, so none folds over

// Vertices only ever move onto a neighbour, so those left keep their exact position, normal and colour
// `attributes` holds `width` numbers a vertex, scaled so that 1 counts as much as 1 metre out of place
// `fixed` is 1 for a vertex that must stay. Gives the faces left, `most` of them or a few fewer
export function simplifyFaces({ position, attributes, width, faces, fixed, most }) {
  const stride = FIRST_ATTRIBUTE + 4 * width, count = position.length / 3, errors = errorSums(position, attributes, width, faces, count);
  let left = Uint32Array.from(faces);
  for (;;) {
    const spare = left.length / 3 - most;
    if (spare <= 0) return left;
    const around = facesAround(left, count), onto = Int32Array.from({ length: count }, (_, i) => i);
    if (collapsePass(left, around, spare) === 0) return left;
    left = withoutFlat(left.map(v => onto[v]));

    function collapsePass(tris, { start, list }, wanted) {
      const from = [], to = [], cost = [];
      const offer = (a, b) => { if (!fixed[a]) { from.push(a); to.push(b); cost.push(errorAt(a, b)); } };
      for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) offer(tris[t + k], tris[t + (k + 1) % 3]);
      const costs = Float64Array.from(cost), order = Uint32Array.from(costs, (_, i) => i).sort((a, b) => costs[a] - costs[b]);
      // Each collapse takes two triangles. The dearer half waits for later passes, where better ones may come up
      const busy = new Uint8Array(count), cheapHalf = order.length >> 1;
      let removed = 0;
      for (let q = 0; q < cheapHalf && removed < wanted; q++) {
        const a = from[order[q]], b = to[order[q]];
        if (busy[a] || busy[b] || !mayCollapse(tris, start, list, a, b)) continue;
        for (let e = start[a]; e < start[a + 1]; e++) for (let k = 0; k < 3; k++) busy[tris[3 * list[e] + k]] = 1;
        onto[a] = b;
        for (let k = 0; k < stride; k++) errors[b * stride + k] += errors[a * stride + k];
        removed += 2;
      }
      return removed;
    }
  }

  // The squared error were vertex a moved onto b. Between its mean and its total over the area, which looked closest to the original
  function errorAt(a, b) {
    const o = a * stride, x = position[3 * b], y = position[3 * b + 1], z = position[3 * b + 2], E = errors;
    let sum = E[o] * x * x + E[o + 1] * y * y + E[o + 2] * z * z + 2 * (E[o + 3] * x * y + E[o + 4] * x * z + E[o + 5] * y * z
      + E[o + 6] * x + E[o + 7] * y + E[o + 8] * z) + E[o + 9];
    for (let k = 0, g = o + FIRST_ATTRIBUTE; k < width; k++, g += 4) {
      const value = attributes[width * b + k];
      sum += value * (value * E[o + AREA] - 2 * (E[g] * x + E[g + 1] * y + E[g + 2] * z + E[g + 3]));
    }
    return Math.abs(sum) / Math.sqrt(E[o + AREA]);
  }

  function mayCollapse(tris, start, list, a, b) {
    const shared = new Set();
    let onEdge = 0;
    for (let e = start[a]; e < start[a + 1]; e++) {
      const t = 3 * list[e], hasB = tris[t] === b || tris[t + 1] === b || tris[t + 2] === b;
      if (hasB) { onEdge++; continue; }
      if (!staysUp(tris[t], tris[t + 1], tris[t + 2], a, b)) return false;
    }
    if (onEdge !== 2) return false;
    // More than two common neighbours would pinch the surface
    for (let e = start[a]; e < start[a + 1]; e++) for (let k = 0; k < 3; k++) shared.add(tris[3 * list[e] + k]);
    const common = new Set();
    for (let e = start[b]; e < start[b + 1]; e++) for (let k = 0; k < 3; k++) { const v = tris[3 * list[e] + k]; if (v !== a && v !== b && shared.has(v)) common.add(v); }
    return common.size === 2;
  }

  function staysUp(i, j, k, a, b) {
    const [ax, ay, az] = facing(position, i, j, k), [bx, by, bz] = facing(position, i === a ? b : i, j === a ? b : j, k === a ? b : k);
    return ax * bx + ay * by + az * bz > KEEPS_FACING * Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz);
  }
}

// Square to a triangle, and twice its area long
function facing(p, i, j, k) {
  const ux = p[3 * j] - p[3 * i], uy = p[3 * j + 1] - p[3 * i + 1], uz = p[3 * j + 2] - p[3 * i + 2];
  const vx = p[3 * k] - p[3 * i], vy = p[3 * k + 1] - p[3 * i + 1], vz = p[3 * k + 2] - p[3 * i + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

// Every triangle adds its plane, and the slope of each attribute across it, to its three corners
function errorSums(p, attributes, width, faces, count) {
  const stride = FIRST_ATTRIBUTE + 4 * width, sums = new Float64Array(count * stride), one = new Float64Array(stride);
  const addSquare = (x, y, z, w, area) => {
    one[0] += area * x * x; one[1] += area * y * y; one[2] += area * z * z; one[3] += area * x * y; one[4] += area * x * z; one[5] += area * y * z;
    one[6] += area * x * w; one[7] += area * y * w; one[8] += area * z * w; one[9] += area * w * w;
  };
  for (let t = 0; t < faces.length; t += 3) {
    const [i, j, k] = [faces[t], faces[t + 1], faces[t + 2]], [fx, fy, fz] = facing(p, i, j, k), long = Math.hypot(fx, fy, fz);
    if (long < 1e-14) continue;
    const area = long / 2, x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
    one.fill(0);
    addSquare(fx / long, fy / long, fz / long, -(fx * x + fy * y + fz * z) / long, area);
    one[AREA] = area;
    const u = [p[3 * j] - x, p[3 * j + 1] - y, p[3 * j + 2] - z], v = [p[3 * k] - x, p[3 * k + 1] - y, p[3 * k + 2] - z];
    const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], uv = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], scale = 1 / (long * long);
    for (let n = 0; n < width; n++) {
      const s = attributes[width * i + n], alongU = attributes[width * j + n] - s, alongV = attributes[width * k + n] - s;
      const uShare = scale * (vv * alongU - uv * alongV), vShare = scale * (uu * alongV - uv * alongU);
      const gx = u[0] * uShare + v[0] * vShare, gy = u[1] * uShare + v[1] * vShare, gz = u[2] * uShare + v[2] * vShare, g0 = s - gx * x - gy * y - gz * z;
      addSquare(gx, gy, gz, g0, area);
      one.set([area * gx, area * gy, area * gz, area * g0], FIRST_ATTRIBUTE + 4 * n);
    }
    for (const c of [i, j, k]) for (let q = 0, o = c * stride; q < stride; q++) sums[o + q] += one[q];
  }
  return sums;
}

// The triangles at vertex v are list[start[v]] up to list[start[v + 1]]
function facesAround(tris, count) {
  const start = new Uint32Array(count + 1), list = new Uint32Array(tris.length);
  for (const v of tris) start[v + 1]++;
  for (let v = 0; v < count; v++) start[v + 1] += start[v];
  const next = start.slice();
  tris.forEach((v, c) => { list[next[v]++] = Math.floor(c / 3); });
  return { start, list };
}

function withoutFlat(tris) {
  let n = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    if (a === b || b === c || a === c) continue;
    tris[n++] = a; tris[n++] = b; tris[n++] = c;
  }
  return tris.slice(0, n);
}
