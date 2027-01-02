// Sculpts the alien's skin once per world load, as a distance field of its muscles turned into one skinned mesh
import * as THREE from 'three';
import {
  ALIEN_SKIN, ALIEN_STAND
} from './1-config.js';
import {
  ALIEN_JOINTS, ALIEN_PARENTS, ALIEN_PAIRED, ALIEN_FLESH, ALIEN_LINES, ALIEN_HORN, ALIEN_TEETH, ALIEN_WARTS, ALIEN_COLORS,
  ALIEN_PALE, ALIEN_STRUT, ALIEN_MOUTH, ALIEN_EYE, ALIEN_TOES, headPoint, toHead
} from './1g-alien-shape.js';
import {
  clamp01, smooth01
} from './2-core.js';
import {
  simplifyFaces
} from './2c-mesh-simplify.js';

// One entry per drawn bone, with paired ones split into L and R
export const ALIEN_BONES = Object.keys(ALIEN_JOINTS).flatMap(name => {
  const [x, y, z] = ALIEN_JOINTS[name], parent = ALIEN_PARENTS[name];
  if (!ALIEN_PAIRED.has(name)) return [{ name, parent, at: [x, y, z] }];
  return [['L', 1], ['R', -1]].map(([side, sign]) => ({ name: name + side, parent: ALIEN_PAIRED.has(parent) ? parent + side : parent, at: [sign * x, y, z] }));
});
const BONE_INDEX = new Map(ALIEN_BONES.map((bone, i) => [bone.name, i]));
const boneOn = (name, x) => BONE_INDEX.get(ALIEN_PAIRED.has(name) ? name + (x >= 0 ? 'L' : 'R') : name);

const FAR = 1e3;
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); };
const crossed = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647 - 1103515245) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Smooth value noise from -1 to 1
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = smooth01(x - ix), fy = smooth01(y - iy), fz = smooth01(z - iz);
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = k >> 1 & 1, dz = k >> 2;
    sum += hash3(ix + dx, iy + dy, iz + dz) * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
  }
  return 2 * sum - 1;
}

// Every piece becomes an ellipsoid or a tapered limb in its own axes, with a distance function
function prepare(piece) {
  const shared = { bone: piece.bone, blend: piece.blend, cut: piece.cut === true };
  if (piece.kind === 'limb') {
    const axis = piece.to.map((v, i) => v - piece.from[i]), length = Math.hypot(...axis), lean = (piece.fromR - piece.toR) / length;
    return { ...shared, limb: true, c: piece.from, axis: unit(axis), length, fromR: piece.fromR, toR: piece.toR, lean, cosLean: Math.sqrt(1 - lean * lean),
      softness: Math.max(piece.fromR, piece.toR) };
  }
  let side, up, along, r, c;
  if (piece.kind === 'ball') {
    const a = piece.tilt * Math.PI / 180;
    [side, up, along] = [[1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)]];
    r = piece.r; c = piece.at;
  } else {
    along = unit(piece.to.map((v, i) => v - piece.from[i]));
    side = unit(crossed(along, unit(piece.facing)));
    up = crossed(side, along);
    // The belly runs a little past its tendons, so its thin ends sink into the body
    r = [piece.wide, piece.thick, Math.hypot(...piece.to.map((v, i) => v - piece.from[i])) * 0.56];
    c = piece.from.map((v, i) => (v + piece.to[i]) / 2);
  }
  return { ...shared, limb: false, c, side, up, along, r, inv: r.map(v => 1 / v), softness: Math.min(...r) };
}

function distanceTo(s, x, y, z) {
  const dx = x - s.c[0], dy = y - s.c[1], dz = z - s.c[2];
  if (s.limb) {
    const t = dx * s.axis[0] + dy * s.axis[1] + dz * s.axis[2];
    const q = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - t * t)), k = t * s.cosLean - q * s.lean;
    if (k < 0) return Math.sqrt(q * q + t * t) - s.fromR;
    if (k > s.cosLean * s.length) return Math.sqrt(q * q + (t - s.length) * (t - s.length)) - s.toR;
    return q * s.cosLean + t * s.lean - s.fromR;
  }
  const { side, up, along, inv } = s;
  const a = (dx * side[0] + dy * side[1] + dz * side[2]) * inv[0], b = (dx * up[0] + dy * up[1] + dz * up[2]) * inv[1];
  const c = (dx * along[0] + dy * along[1] + dz * along[2]) * inv[2];
  const k0 = Math.sqrt(a * a + b * b + c * c);
  if (k0 < 1e-6) return -s.softness;
  const k1 = Math.sqrt(a * a * inv[0] * inv[0] + b * b * inv[1] * inv[1] + c * c * inv[2] * inv[2]);
  return k0 * (k0 - 1) / k1;
}

// The height of the skin's folds and lumps at a spot, in metres
function relief(lines, x, y, z) {
  let h = ALIEN_SKIN.lumpM * (noise3(x * 8, y * 8, z * 8) + 0.5 * noise3(x * 19, y * 19, z * 19));
  for (const l of lines) {
    const dx = (x - l.at[0]) / l.reach[0], dy = (y - l.at[1]) / l.reach[1], dz = (z - l.at[2]) / l.reach[2], d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= 1) continue;
    const fade = (1 - d2) * (1 - d2), s = (x * l.dir[0] + y * l.dir[1] + z * l.dir[2]) / l.period + l.wander * 2 * noise3(x * 9, y * 9, z * 9);
    const wave = l.round ? Math.abs(Math.sin(Math.PI * s)) - 0.64 : 0.5 * Math.cos(2 * Math.PI * s);
    h += l.depth * fade * wave;
  }
  return h;
}

// Cells get finer toward the feet and the head
function axisNodes(spans, scale) {
  const nodes = [spans[0][0]];
  for (const [from, to, cellM] of spans) {
    const n = Math.max(1, Math.round((to - from) / (cellM * scale)));
    for (let i = 1; i <= n; i++) nodes.push(from + (to - from) * i / n);
  }
  return Float64Array.from(nodes);
}

const BLOCK = 8;   // cells along a block's side
class Flesh {
  constructor() {
    this.pieces = ALIEN_FLESH.map(prepare);
    this.lines = ALIEN_LINES.map(l => ({ ...l, dir: unit(l.across) }));
  }

  // The pieces and lines that can matter within r of a spot
  near(x, y, z, r) {
    const keep = this.pieces.filter(s => distanceTo(s, x, y, z) * (s.limb ? 1 : 0.6) < r + s.blend);
    const lines = this.lines.filter(l => Math.hypot(...[x, y, z].map((v, i) => Math.max(0, Math.abs(v - l.at[i]) - r) / l.reach[i])) < 1);
    return { pieces: keep, lines, empty: !keep.some(s => !s.cut) };
  }

  smooth(near, x, y, z) {
    let d = FAR;
    for (const s of near.pieces) {
      const e = distanceTo(s, x, y, z), k = s.blend;
      if (s.cut) { const h = Math.max(0, k - Math.abs(d + e)) / k; d = Math.max(d, -e) + h * h * k / 4; }
      else if (k === 0 || Math.abs(d - e) >= k) d = Math.min(d, e);
      else { const h = (k - Math.abs(d - e)) / k; d = Math.min(d, e) - h * h * k / 4; }
    }
    return d;
  }
  distance(near, x, y, z) {
    const d = this.smooth(near, x, y, z);
    return Math.abs(d) < ALIEN_SKIN.reliefBandM ? d - relief(near.lines, x, y, z) : d;
  }
  // `e` is half the span the slope is read over
  slope(near, x, y, z, e, out) {
    const at = (dx, dy, dz) => this.distance(near, Math.abs(x + dx), y + dy, z + dz);
    const a = at(e, -e, -e), b = at(-e, -e, e), c = at(-e, e, -e), d = at(e, e, e);
    out[0] = a - b - c + d; out[1] = -a - b + c + d; out[2] = -a + b - c + d;
    const l = Math.hypot(out[0], out[1], out[2]) || 1;
    out[0] /= l; out[1] /= l; out[2] /= l;
    return out;
  }
}

// Gathers the sculpted skin and the small hard parts into one mesh
class MeshParts {
  constructor() { this.position = []; this.normal = []; this.color = []; this.gloss = []; this.bones = []; this.weights = []; this.index = []; }
  get count() { return this.position.length / 3; }
  // `gloss` is 0 for dry hide and 1 for a wet eye, and `skin` holds four [bone, weight] pairs at most
  vertex(p, n, rgb, gloss, skin) {
    this.position.push(p[0], p[1], p[2]); this.normal.push(n[0], n[1], n[2]); this.color.push(rgb[0], rgb[1], rgb[2]); this.gloss.push(gloss);
    for (let k = 0; k < 4; k++) { this.bones.push(skin[k]?.[0] ?? 0); this.weights.push(skin[k]?.[1] ?? 0); }
    return this.count - 1;
  }
  geometry() {
    const g = new THREE.BufferGeometry(), perM = 1 / ALIEN_SKIN.unitM, centre = [0, ALIEN_STAND.centreM, ALIEN_STAND.centreZ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position.map((v, i) => (v - centre[i % 3]) * perM), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('gloss', new THREE.Float32BufferAttribute(this.gloss, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.bones, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weights, 4));
    g.setIndex(new THREE.Uint32BufferAttribute(this.index, 1));
    return g;
  }
}

const paint = Object.fromEntries(Object.entries(ALIEN_COLORS).map(([k, hex]) => [k, new THREE.Color(hex).toArray()]));
const mixed = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function hideColor(p, n, open, raised) {
  const [x, y, z] = p, blotch = noise3(x * 2.6, y * 2.6, z * 2.6), fleck = noise3(x * 11, y * 11, z * 11);
  let rgb = mixed(paint.hide, paint.hideWarm, clamp01(0.35 + 0.9 * blotch));
  rgb = mixed(rgb, paint.hideCool, clamp01(0.3 - 0.8 * fleck) * 0.6);
  const [side, up, forward] = toHead(p);
  const face = smooth01(clamp01((forward + 0.42 + 0.14 * blotch) / 0.3)) * smooth01(clamp01((up + 0.16 + 0.42 * Math.max(0, forward - 0.3) + 0.08 * fleck) / 0.14));
  let pale = face * 0.95;
  for (const [at, reach, strength] of ALIEN_PALE) {
    const d = Math.hypot((x - at[0]) / reach[0], (y - at[1]) / reach[1], (z - at[2]) / reach[2]);
    pale = Math.max(pale, strength * smooth01(clamp01(1.15 - d + 0.15 * blotch)));
  }
  rgb = mixed(rgb, mixed(paint.pale, paint.rose, clamp01(0.3 + 0.7 * fleck + 0.5 * blotch)), pale);
  rgb = mixed(rgb, paint.hideWarm, pale * clamp01(0.5 * blotch + 0.35 * fleck));   // stains on the pale skin
  const M = ALIEN_MOUTH, m = Math.hypot(side / (M.r[0] * 1.06), (up - M.at[1]) / (M.r[1] * 1.06), (forward - M.at[2]) / (M.r[2] * 1.02));
  const inside = smooth01(clamp01((1.1 - m) / 0.14));
  rgb = mixed(rgb, paint.wet, inside);
  // Creases gather dirt and raised skin is worn lighter
  rgb = mixed(rgb, paint.crease, clamp01(0.95 * (1 - open) + 7 * Math.max(0, -raised)) * (1 - 0.35 * pale));
  const worn = 1 + clamp01(raised * 5) * 0.45 - 0.16 * clamp01(-n[1]);
  return { rgb: rgb.map(c => Math.min(1, c * worn)), gloss: 0.75 * inside };
}

// The left half of the skin in full detail, as spots, faces between them and the seam that joins the right half
function sculptSkin(cellScale) {
  const flesh = new Flesh(), S = ALIEN_SKIN, [X, Y, Z] = [S.cells.x, S.cells.y, S.cells.z].map(spans => axisNodes(spans, cellScale));
  const nx = X.length, ny = Y.length, nz = Z.length, field = new Float32Array(nx * ny * nz).fill(FAR);
  const bx = Math.ceil(nx / BLOCK), by = Math.ceil(ny / BLOCK), bz = Math.ceil(nz / BLOCK), blocks = new Array(bx * by * bz).fill(null);
  for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
    const lo = [i * BLOCK, j * BLOCK, k * BLOCK], hi = [Math.min(nx - 1, lo[0] + BLOCK), Math.min(ny - 1, lo[1] + BLOCK), Math.min(nz - 1, lo[2] + BLOCK)];
    const a = [X[lo[0]], Y[lo[1]], Z[lo[2]]], b = [X[hi[0]], Y[hi[1]], Z[hi[2]]], c = a.map((v, q) => (v + b[q]) / 2);
    const near = flesh.near(c[0], c[1], c[2], Math.hypot(...a.map((v, q) => b[q] - v)) / 2 + S.reliefBandM);
    if (near.empty) continue;
    blocks[(k * by + j) * bx + i] = near;
    for (let z = lo[2]; z < Math.min(nz, lo[2] + BLOCK); z++) for (let y = lo[1]; y < Math.min(ny, lo[1] + BLOCK); y++) for (let x = lo[0]; x < Math.min(nx, lo[0] + BLOCK); x++) {
      field[(z * ny + y) * nx + x] = flesh.distance(near, X[x], Y[y], Z[z]);
    }
  }
  const blockAt = (x, y, z) => blocks[((z / BLOCK | 0) * by + (y / BLOCK | 0)) * bx + (x / BLOCK | 0)];

  // Surface nets, with one vertex per cell the skin passes through
  const vertexOf = new Map(), cellKey = (x, y, z) => (z * ny + y) * nx + x, slope = [0, 0, 0], corner = new Float64Array(8);
  const vertices = [];
  const addVertex = (x, y, z) => {
    let found = 0, px = 0, py = 0, pz = 0;
    for (let q = 0; q < 8; q++) corner[q] = field[((z + (q >> 2)) * ny + y + (q >> 1 & 1)) * nx + x + (q & 1)];
    for (let q = 0; q < 8; q++) for (const bit of [1, 2, 4]) {
      if (q & bit) continue;
      const a = corner[q], b = corner[q | bit];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      px += (q & 1) + (bit === 1 ? t : 0); py += (q >> 1 & 1) + (bit === 2 ? t : 0); pz += (q >> 2) + (bit === 4 ? t : 0);
      found++;
    }
    if (found === 0) return -1;
    const p = [X[x] + (X[x + 1] - X[x]) * px / found, Y[y] + (Y[y + 1] - Y[y]) * py / found, Z[z] + (Z[z + 1] - Z[z]) * pz / found];
    const near = blockAt(x, y, z) ?? blockAt(x + 1, y + 1, z + 1);
    if (near) for (let step = 0; step < 2; step++) {
      const d = flesh.distance(near, p[0], p[1], p[2]);
      if (Math.abs(d) > 0.02) break;
      flesh.slope(near, p[0], p[1], p[2], S.slopeM, slope);
      for (let q = 0; q < 3; q++) p[q] -= slope[q] * d * 0.8;
    }
    vertices.push({ p, near });
    return vertices.length - 1;
  };
  const vertexAt = (x, y, z) => {
    const k = cellKey(x, y, z);
    let v = vertexOf.get(k);
    if (v === undefined) vertexOf.set(k, v = addVertex(x, y, z));
    return v;
  };
  // Faces as vertex indices for the left side. The right side is its mirror image, sharing the vertices in the first column of cells
  const faces = [];
  const quad = (a, b, c, d, out) => { if (Math.min(a, b, c, d) >= 0) out ? faces.push(a, b, c, a, c, d) : faces.push(a, c, b, a, d, c); };
  const middle = [];   // faces across x 0, as [y, z, axis, out]
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const i = (z * ny + y) * nx + x, d = field[i], inside = d < 0;
    if (d === FAR && field[i + 1] === FAR) continue;
    if (inside !== field[i + 1] < 0) quad(vertexAt(x, y - 1, z - 1), vertexAt(x, y, z - 1), vertexAt(x, y, z), vertexAt(x, y - 1, z), inside);
    if (x === 0) {
      if (inside !== field[i + nx] < 0) middle.push([y, z, 1, inside]);
      if (inside !== field[i + nx * ny] < 0) middle.push([y, z, 2, inside]);
      continue;
    }
    if (inside !== field[i + nx] < 0) quad(vertexAt(x - 1, y, z - 1), vertexAt(x - 1, y, z), vertexAt(x, y, z), vertexAt(x, y, z - 1), inside);
    if (inside !== field[i + nx * ny] < 0) quad(vertexAt(x - 1, y - 1, z), vertexAt(x, y - 1, z), vertexAt(x, y, z), vertexAt(x - 1, y, z), inside);
  }
  const middleFaces = middle.map(([y, z, axis, out]) => axis === 1 ? [vertexAt(0, y, z - 1), vertexAt(0, y, z), out] : [vertexAt(0, y, z), vertexAt(0, y - 1, z), out]);

  const n = [0, 0, 0];
  const spots = vertices.map(({ p, near }) => {
    p[0] = Math.max(p[0], 1e-4);
    flesh.slope(near, p[0], p[1], p[2], S.slopeM, n);
    // 1 is open skin and less is a crease, where going out from the skin soon nears another part of it
    let open = 1;
    for (const [reachM, share] of S.creaseReach) {
      const d = flesh.smooth(near, Math.abs(p[0] + n[0] * reachM), p[1] + n[1] * reachM, p[2] + n[2] * reachM);
      open -= share * (1 - clamp01(d / reachM));
    }
    const wide = flesh.smooth(near, p[0], p[1], p[2]) / ALIEN_SKIN.lumpM / 12;   // over 0 where relief lifts the skin
    const { rgb, gloss } = hideColor(p, n, clamp01(open), wide);
    const pulls = new Map();
    let closest = FAR;
    const reach = near.pieces.filter(s => !s.cut).map(s => { const d = distanceTo(s, p[0], p[1], p[2]); closest = Math.min(closest, d); return [s, d]; });
    for (const [s, d] of reach) {
      const pull = Math.exp(-(d - closest) / (S.boneBlendM + S.boneBlendShare * s.softness));
      pulls.set(s.bone, Math.max(pulls.get(s.bone) ?? 0, pull));
    }
    const best = [...pulls].sort((a, b) => b[1] - a[1]).slice(0, 4), total = best.reduce((sum, e) => sum + e[1], 0);
    return { p, n: [...n], rgb, gloss, pulls: best.map(([bone, w]) => [bone, w / total]) };
  });
  const seam = middleFaces.filter(([a, b]) => a >= 0 && b >= 0), onSeam = new Uint8Array(spots.length);
  for (const [a, b] of seam) onSeam[a] = onSeam[b] = 1;
  return { spots, faces, seam, onSeam };
}
// Adds both halves with the triangles that don't show left out, so the whole mesh has `maxTriangles` at most
function addSkin(parts, { spots, faces, seam, onSeam }, maxTriangles) {
  const spared = simplifyFaces({
    position: Float64Array.from(spots.flatMap(spot => spot.p)), faces, fixed: onSeam,   // so the halves still meet
    most: Math.floor((maxTriangles - parts.index.length / 3) / 2) - seam.length,
    attributes: Float64Array.from(spots.flatMap(looksOf)), width: looksOf(spots[0]).length
  });
  // Each spot kept becomes a vertex on both sides
  const sides = new Map();
  const on = (i, side) => {
    if (!sides.has(i)) sides.set(i, [addSpot(parts, spots[i], 1), addSpot(parts, spots[i], -1)]);
    return sides.get(i)[side];
  };
  for (let i = 0; i < spared.length; i += 3) {
    const [a, b, c] = [spared[i], spared[i + 1], spared[i + 2]];
    parts.index.push(on(a, 0), on(b, 0), on(c, 0), on(a, 1), on(c, 1), on(b, 1));
  }
  for (const [a, b, out] of seam) {
    const ring = [on(a, 1), on(b, 1), on(b, 0), on(a, 0)];
    parts.index.push(...(out ? [ring[0], ring[1], ring[2], ring[0], ring[2], ring[3]] : [ring[0], ring[2], ring[1], ring[0], ring[3], ring[2]]));
  }
}
// What shows on a spot besides its place, weighed for the simplifier
function looksOf({ n, rgb, gloss }) {
  const { normal, color, gloss: wet } = ALIEN_SKIN.looksWeight;
  return [...n.map(v => v * normal), ...rgb.map(v => Math.sqrt(v) * color), gloss * wet];
}
// `side` is 1 for the left and -1 for its mirror image
const addSpot = (parts, { p, n, rgb, gloss, pulls }, side) =>
  parts.vertex(mirrored(p, side), mirrored(n, side), rgb, gloss, skinOn(pulls, side));
const skinOn = (pulls, side) => pulls.map(([bone, weight]) => [boneOn(bone, side), weight]);

// A tube along points, where `radiusAt`, `colorAt` and `glossAt` take the share of its length
function tube(parts, points, steps, sides, radiusAt, colorAt, gloss, bone) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), frames = curve.computeFrenetFrames(steps, false);
  const base = parts.count, skin = [[bone, 1]], c = new THREE.Vector3(), n = new THREE.Vector3(), length = curve.getLength();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, r = radiusAt(t), lean = (radiusAt(Math.min(1, t + 0.5 / steps)) - radiusAt(Math.max(0, t - 0.5 / steps))) * steps / length;
    curve.getPointAt(t, c);
    for (let k = 0; k < sides; k++) {
      const a = k / sides * 2 * Math.PI;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      const p = [c.x + n.x * r, c.y + n.y * r, c.z + n.z * r];
      n.addScaledVector(frames.tangents[i], -lean).normalize();
      parts.vertex(p, n.toArray(), colorAt(t), gloss, skin);
    }
  }
  const tip = parts.vertex(curve.getPointAt(1, c).addScaledVector(frames.tangents[steps], radiusAt(1)).toArray(), frames.tangents[steps].toArray(), colorAt(1), gloss, skin);
  for (let i = 0; i < steps; i++) for (let k = 0; k < sides; k++) {
    const a = base + i * sides + k, b = base + i * sides + (k + 1) % sides;
    parts.index.push(a, b, a + sides, b, b + sides, a + sides);
  }
  for (let k = 0; k < sides; k++) parts.index.push(base + steps * sides + k, base + steps * sides + (k + 1) % sides, tip);
}

// A ball's corners, each listed once, and its faces. Corners double as normals
function ballOf(detail) {
  const p = new THREE.IcosahedronGeometry(1, detail).attributes.position, corners = [], faces = [], seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const n = [p.getX(i), p.getY(i), p.getZ(i)], key = n.map(v => v.toFixed(4)).join();
    if (!seen.has(key)) seen.set(key, corners.push(n) - 1);
    faces.push(seen.get(key));
  }
  return { corners, faces };
}
const WART = ballOf(0);   // too small to show its edges
function pebble(parts, at, r, rgb, gloss, skin, { corners, faces } = WART) {
  const base = parts.count;
  for (const n of corners) parts.vertex(n.map((v, k) => at[k] + v * r), n, rgb, gloss, skin);
  for (const corner of faces) parts.index.push(base + corner);
}

const mirrored = ([x, y, z], side) => [side * x, y, z];
function addHorns(parts) {
  const H = ALIEN_HORN, path = H.path.map(headPoint);
  // Saw-shaped rings that fade toward a smooth tip
  const radiusAt = t => {
    const ring = t * H.rings % 1, plain = H.baseR + (H.tipR - H.baseR) * Math.pow(t, 0.85);
    return plain * (1 + H.ringDepth * (ring < 0.7 ? ring / 0.7 : (1 - ring) / 0.3) * (1 - smooth01(clamp01((t - 0.7) / 0.25))));
  };
  const colorAt = t => mixed(mixed(paint.horn, paint.hornTip, smooth01(clamp01(t * 1.3))), paint.crease, 0.6 * (1 - clamp01(t * H.rings % 1 * 3)));
  for (const side of [1, -1]) tube(parts, path.map(p => mirrored(p, side)), H.rings * H.stepsPerRing, H.sides, radiusAt, colorAt, 0.45, BONE_INDEX.get('head'));
}
function addClaws(parts) {
  for (const { bone, claw, r } of ALIEN_TOES) for (const side of [1, -1]) {
    tube(parts, claw.map(p => mirrored(p, side)), 6, 8, t => r * 0.78 * Math.pow(1 - 0.97 * t, 0.8), t => mixed(paint.claw, paint.clawTip, t * t), 0.45, boneOn(bone, side));
  }
}
function addTeeth(parts) {
  const T = ALIEN_TEETH, head = BONE_INDEX.get('head');
  const cone = (at, way, length, r) => tube(parts, [at, at.map((v, k) => v + way[k] * length * 0.55), at.map((v, k) => v + way[k] * length)], 2, 5,
    t => r * (1 - 0.9 * t), t => mixed(paint.tooth, paint.hornTip, 0.5 * (1 - t)), 0.4, head);
  const origin = headPoint([0, 0, 0]), toWorld = v => unit(headPoint(v).map((c, k) => c - origin[k]));
  const strut = new THREE.CatmullRomCurve3(ALIEN_STRUT.map(([x, up, forward]) => new THREE.Vector3(x, up, forward)));
  for (const side of [1, -1]) {
    for (let i = 0; i < T.strut; i++) {
      const t = 0.24 + 0.7 * i / (T.strut - 1), p = strut.getPointAt(t), r = 0.05 + 0.03 * t;
      cone(mirrored(headPoint([p.x - r * 0.72, p.y - r * 0.5, p.z]), side), mirrored(toWorld(unit([-0.8, -0.6, 0])), side), T.strutLength * (0.7 + 0.5 * t), 0.014);
    }
    const M = ALIEN_MOUTH;
    for (let i = 0; i < T.mouth; i++) {
      const a = Math.PI * (0.06 + 0.5 * i / (T.mouth - 1)), depth = 1.15 - 0.012 * i;
      const rim = [Math.sin(a) * M.r[0] * 1.02, M.at[1] + Math.cos(a) * M.r[1] * 1.0, depth];
      cone(mirrored(headPoint(rim), side), mirrored(toWorld(unit([-Math.sin(a), -Math.cos(a), 0.45])), side), T.mouthLength * (i % 2 ? 0.7 : 1), 0.0095);
    }
  }
}
// Warts sit half sunk on random spots of the skin, the same on both sides
function addWarts(parts, spots) {
  let seed = 1;
  const random = () => hash3(seed++, 17, 5);
  for (const patch of ALIEN_WARTS) {
    const centre = headPoint(patch.at), near = spots.filter(({ p }) => Math.hypot(...p.map((c, k) => (c - centre[k]) / patch.reach[k])) < 1);
    for (let i = 0; i < patch.count && near.length; i++) {
      const spot = near[Math.floor(random() * near.length)], size = patch.size[0] + (patch.size[1] - patch.size[0]) * random() ** 2;
      if (spot.gloss > 0.3) continue;   // none inside the mouth
      const sunk = spot.p.map((c, k) => c - 0.35 * size * spot.n[k]), rgb = mixed(spot.rgb, paint.rose, 0.35);
      for (const side of [1, -1]) pebble(parts, mirrored(sunk, side), size, rgb, 0.2, skinOn(spot.pulls, side));
    }
  }
}
function addEyes(parts) {
  const eye = ballOf(2);
  for (const side of [1, -1]) pebble(parts, mirrored(headPoint(ALIEN_EYE.at), side), ALIEN_EYE.r, paint.eye, 1, [[BONE_INDEX.get('head'), 1]], eye);
}

// `detail` is a row of ALIEN_SKIN.detailByLevel
export function sculptAlien(detail) {
  const parts = new MeshParts(), skin = sculptSkin(detail.cellScale);
  addWarts(parts, skin.spots);
  addHorns(parts);
  addClaws(parts);
  addTeeth(parts);
  addEyes(parts);
  addSkin(parts, skin, detail.maxTriangles);   // last, with what the small parts leave of the budget
  return parts.geometry();
}
