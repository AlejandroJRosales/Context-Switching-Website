// Tree shapes and their textures. All of it is plain arrays, so it runs without a GPU
import * as THREE from 'three';
import {
  TREE_MODELS, TREE_TEXTURES
} from './1-config.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// Its own random numbers, so trees never draw from the sim's Math.random
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `part` is 0 for wood and 1 for leaves, and `shade` darkens what sits deep in the crown
class TreeMesh {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.part = []; this.shade = []; }

  vertex(p, n, u, v, part, shade) {
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.part.push(part);
    this.shade.push(shade);
  }

  // A tapering stick with open ends
  limb(from, to, r0, r1, sides, part = 0, shade = [1, 1]) {
    const along = to.clone().sub(from).normalize();
    const a = V(0, 0, 0).crossVectors(along, Math.abs(along.y) > 0.9 ? V(1, 0, 0) : UP).normalize(), b = V(0, 0, 0).crossVectors(along, a);
    const out = k => { const t = k / sides * 2 * Math.PI; return a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t)); };
    for (let k = 0; k < sides; k++) {
      const n0 = out(k), n1 = out(k + 1);
      const p = [from.clone().addScaledVector(n0, r0), from.clone().addScaledVector(n1, r0), to.clone().addScaledVector(n0, r1), to.clone().addScaledVector(n1, r1)];
      for (const [i, n, s] of r1 > 0 ? [[0, n0, 0], [1, n1, 0], [2, n0, 1], [2, n0, 1], [1, n1, 0], [3, n1, 1]] : [[0, n0, 0], [1, n1, 0], [2, n0, 1]]) {
        this.vertex(p[i], n, 0.5, 0.5, part, shade[s]);
      }
    }
  }

  // Corners run around the quad, and `look` gives each corner its normal and shade
  card(corners, uvs, look) {
    for (const i of [0, 1, 2, 2, 3, 0]) {
      const { normal, shade } = look(corners[i]);
      this.vertex(corners[i], normal, uvs[i][0], uvs[i][1], 1, shade);
    }
  }

  // Sizes become shares, x and z of `radius` and y of `height`, so one model fits every tree
  geometry(radius, height) {
    const pos = Float32Array.from(this.pos, (c, i) => c / (i % 3 === 1 ? height : radius));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(this.shade, 1));
    return g;
  }
}

const SQUARE_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

// Evenly spread directions around a ball
function ballDirection(i, n, turn) {
  const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996 + turn;
  return V(Math.cos(a) * r, y, Math.sin(a) * r);
}

function crownLobes(rnd) {
  const M = TREE_MODELS.broadleaf, reach = 1 - M.lobeR, lobes = [];
  for (let i = 0; i < M.lobes; i++) {
    const d = ballDirection(i, M.lobes, rnd() * 0.8), k = reach * (0.85 + rnd() * 0.3);
    lobes.push(V(d.x * k, M.crown.y + d.y * k * M.crown.halfH, d.z * k));
  }
  return lobes;
}

function broadleafMesh(rnd) {
  const M = TREE_MODELS.broadleaf, mesh = new TreeMesh(), lobes = crownLobes(rnd), centre = V(0, M.crown.y, 0);
  const fork = V((rnd() - 0.5) * 0.08, M.forkY, (rnd() - 0.5) * 0.08), top = V(0, M.crown.y + 0.3 * M.crown.halfH, 0);
  mesh.limb(V(0, 0, 0), fork, M.trunkR, M.trunkTopR * 1.25, 7);
  mesh.limb(fork, top, M.trunkTopR * 1.25, 0.02, 5, 0, [0.9, 0.6]);
  // Each limb climbs from the trunk to the middle of a clump, then splits toward its edge
  const byHeight = [...lobes].sort((a, b) => a.y - b.y).slice(0, M.limbs);
  byHeight.forEach((lobe, i) => {
    const start = fork.clone().lerp(top, i / M.limbs * 0.7), bend = start.clone().lerp(lobe, 0.55);
    bend.y += 0.06;
    mesh.limb(start, bend, M.trunkTopR * 0.75, M.trunkTopR * 0.5, 4, 0, [0.85, 0.75]);
    mesh.limb(bend, lobe, M.trunkTopR * 0.5, M.trunkTopR * 0.3, 3, 0, [0.75, 0.65]);
    for (let t = 0; t < M.twigsPerLimb; t++) {
      const tip = ballDirection(t, M.twigsPerLimb, rnd() * 6).multiplyScalar(M.lobeR * 0.85).add(lobe);
      mesh.limb(bend.clone().lerp(lobe, 0.4 + 0.3 * rnd()), tip, M.trunkTopR * 0.28, 0, 3, 0, [0.7, 0.7]);
    }
  });
  const crownShare = p => Math.hypot(p.x, (p.y - centre.y) / M.crown.halfH, p.z);
  for (const lobe of lobes) {
    const turn = rnd() * 6;
    for (let i = 0; i < M.cardsPerLobe; i++) {
      const out = ballDirection(i, M.cardsPerLobe, turn), at = out.clone().multiplyScalar(M.lobeR * (0.55 + 0.35 * rnd())).add(lobe);
      // Tilted at random off the clump's surface, so no angle sees every card edge on
      const face = out.clone().add(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.5)).normalize();
      const side = V(0, 0, 0).crossVectors(face, Math.abs(face.y) > 0.9 ? V(1, 0, 0) : UP).normalize().applyAxisAngle(face, rnd() * 6.283);
      const over = V(0, 0, 0).crossVectors(face, side), half = M.cardHalf * (0.8 + 0.4 * rnd());
      const corners = SQUARE_UV.map(([u, v]) => at.clone().addScaledVector(side, (2 * u - 1) * half).addScaledVector(over, (2 * v - 1) * half));
      mesh.card(corners, SQUARE_UV, p => {
        // Lit as the clump it belongs to, and partly as the whole crown, so the tree keeps one bright side
        const normal = p.clone().sub(lobe).normalize().multiplyScalar(0.7).add(p.clone().sub(centre).normalize()).addScaledVector(UP, 0.25).normalize();
        const depth = THREE.MathUtils.smoothstep(crownShare(p), 0.3, 1.05), low = THREE.MathUtils.smoothstep(p.y - lobe.y, -M.lobeR, M.lobeR);
        return { normal, shade: (0.5 + 0.5 * depth) * (0.72 + 0.28 * low) };
      });
    }
  }
  return mesh;
}

// A bough starts at the trunk, and its two sides hang from the stem like a roof
function pineMesh(rnd) {
  const M = TREE_MODELS.pine, mesh = new TreeMesh();
  mesh.limb(V(0, 0, 0), V(0, 0.95, 0), M.trunkR, 0.002, 6, 0, [1, 0.7]);
  const radiusAt = y => M.radius * Math.pow((1 - y) / (1 - M.firstY), 0.85);
  mesh.limb(V(0, M.firstY + 0.05, 0), V(0, 0.95, 0), radiusAt(M.firstY) * M.core, 0, 7, 1, [0.8, 1]);
  for (let w = 0; w < M.whorls; w++) {
    const t = w / (M.whorls - 1), rowY = M.firstY + (0.93 - M.firstY) * Math.pow(t, 0.9), rowGap = (0.93 - M.firstY) / M.whorls;
    const count = Math.round(THREE.MathUtils.lerp(...M.boughs, t)), turn = rnd() * 6.283;
    for (let b = 0; b < count; b++) {
      // Staggered over the gap to the next row, so the rows do not show as rings
      const y = rowY + (rnd() - 0.5) * rowGap;
      const a = turn + (b + 0.35 * (rnd() - 0.5)) / count * 2 * Math.PI, len = Math.max(0.05, radiusAt(y) * (0.78 + 0.4 * rnd()));
      const slope = THREE.MathUtils.lerp(...M.droop, t) + (rnd() - 0.5) * 0.15;
      const out = V(Math.cos(a), 0, Math.sin(a)), across = V(-out.z, 0, out.x);
      const root = V(0, y, 0), tip = root.clone().addScaledVector(out, len).addScaledVector(UP, -slope * len);
      const half = Math.max(len * M.boughWidth, 0.03);
      for (const s of [-1, 1]) {
        const edge = p => p.clone().addScaledVector(across, s * half).addScaledVector(UP, -half * M.fold);
        mesh.card([root, tip, edge(tip), edge(root)], [[0.5, 0], [0.5, 1], [0.5 + s * 0.5, 1], [0.5 + s * 0.5, 0]], p => {
          const reach = THREE.MathUtils.clamp(Math.hypot(p.x, p.z) / len, 0, 1);
          return {
            normal: V(p.x, 0, p.z).multiplyScalar(1 / len).addScaledVector(across, s * 0.3).addScaledVector(UP, 0.55).normalize(),
            shade: 0.42 + 0.58 * reach
          };
        });
      }
    }
  }
  return mesh;
}

// What casts a tree's shadow. Loose diamonds let light through as a leafy crown does, for about the triangles of a solid ball
function broadleafShadow() {
  const M = TREE_MODELS.broadleaf, mesh = new TreeMesh(), rnd = seededRandom(M.seeds[0]);
  mesh.limb(V(0, 0, 0), V(0, M.crown.y, 0), M.trunkR, M.trunkTopR, 5);
  for (let i = 0; i < M.shadowCards; i++) {
    const d = ballDirection(i, M.shadowCards, 0), k = 0.5 + 0.35 * rnd(), at = V(d.x * k, M.crown.y + d.y * k * M.crown.halfH, d.z * k);
    const side = V(0, 0, 0).crossVectors(d, UP).normalize().applyAxisAngle(d, rnd() * 6.283), over = V(0, 0, 0).crossVectors(d, side);
    const h = M.shadowCardHalf * (0.8 + 0.5 * rnd());
    mesh.card([[1, 0], [0, 1], [-1, 0], [0, -1]].map(([u, v]) => at.clone().addScaledVector(side, u * h).addScaledVector(over, v * h)), SQUARE_UV, () => ({ normal: d, shade: 1 }));
  }
  return mesh.geometry(1, M.height);
}

function pineShadow() {
  const M = TREE_MODELS.pine, mesh = new TreeMesh(), r = M.radius * 0.85;
  mesh.limb(V(0, 0, 0), V(0, 0.3, 0), M.trunkR, M.trunkR, 4);
  for (const [share, y0, y1] of [[1, M.firstY - 0.03, 0.66], [0.66, 0.42, 1]]) mesh.limb(V(0, y0, 0), V(0, y1, 0), r * share, 0, 7);
  return mesh.geometry(M.radius, 1);
}

// One byte of shade and one of cover per texel
class LeafPainter {
  constructor(size) {
    this.size = size;
    this.shade = new Float32Array(size * size).fill(0.8);
    this.cover = new Float32Array(size * size);
  }

  // A blade from `x, y` along `angle`, widest at `widestAt` of its length. Lengths are shares of the texture
  blade(x, y, angle, length, width, shade, widestAt = 0.4, vein = 0) {
    const n = this.size, c = Math.cos(angle), s = Math.sin(angle), reach = length + width;
    const lo = v => Math.max(0, Math.floor((v - reach) * n)), hi = v => Math.min(n - 1, Math.ceil((v + reach) * n));
    for (let j = lo(y); j <= hi(y); j++) for (let i = lo(x); i <= hi(x); i++) {
      const dx = (i + 0.5) / n - x, dy = (j + 0.5) / n - y, along = (dx * c + dy * s) / length, off = Math.abs(dy * c - dx * s);
      if (along < 0 || along > 1) continue;
      const k = along < widestAt ? along / widestAt : (1 - along) / (1 - widestAt), w = width * Math.sqrt(Math.max(0, k * (2 - k)));
      const cover = Math.min(1, Math.max(0, (w - off) * n + 0.5)), at = j * n + i;
      if (cover <= 0) continue;
      this.shade[at] += (shade * (off < vein ? 0.8 : 1) * (0.9 + 0.1 * along) - this.shade[at]) * cover;
      this.cover[at] = Math.max(this.cover[at], cover);
    }
  }

  bytes() {
    const out = new Uint8Array(this.size * this.size * 4);
    for (let i = 0; i < this.cover.length; i++) {
      const shade = Math.round(Math.min(1, this.shade[i]) * 255);
      out.set([shade, shade, shade, Math.round(this.cover[i] * 255)], i * 4);
    }
    return out;
  }
}

function paintLeaves(size) {
  const p = new LeafPainter(size), rnd = seededRandom(5);
  const twigs = Array.from({ length: 6 }, (_, k) => k / 6 * 2 * Math.PI + (rnd() - 0.5) * 0.6);
  for (const a of twigs) p.blade(0.5, 0.5, a, 0.36, 0.007, 0.4, 0.1);
  // Leaves sit in pairs along each twig, the darker inner ones first so the bright ones lie on top
  for (let ring = 0; ring < 5; ring++) for (const a of twigs) for (const s of [-1, 1]) {
    const r = 0.05 + ring * 0.068 + rnd() * 0.02, turn = a + s * (0.55 + rnd() * 0.6);
    p.blade(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, turn, 0.115 + rnd() * 0.04, 0.034 + rnd() * 0.012, 0.62 + ring * 0.05 + rnd() * 0.2, 0.42, 0.004);
  }
  return p.bytes();
}

// The stem runs up the middle, from the trunk at v 0 to the tip at v 1
function paintNeedles(size) {
  const p = new LeafPainter(size), rnd = seededRandom(9);
  const needles = (x, y, a, length, shade) => {
    const steps = Math.round(length * 85);
    for (let i = 0; i < steps; i++) for (const s of [-1, 1]) {
      const r = (i + rnd()) / steps * length;
      p.blade(x + Math.cos(a) * r, y + Math.sin(a) * r, a + s * (0.5 + rnd() * 0.35), 0.055 + rnd() * 0.025, 0.0055, shade * (0.75 + rnd() * 0.35), 0.3);
    }
  };
  for (let k = 0; k < 13; k++) for (const s of [-1, 1]) {
    const y = 0.02 + k * 0.068 + rnd() * 0.02, width = 0.44 * Math.min(1, 0.55 + y * 1.6) * Math.pow(1 - y, 0.6), a = Math.PI / 2 - s * (0.95 + rnd() * 0.2);
    const length = Math.max(0.03, width / Math.sin(Math.PI / 2 - Math.abs(Math.PI / 2 - Math.abs(a - Math.PI / 2))));
    p.blade(0.5, y, a, length, 0.005, 0.35, 0.1);
    needles(0.5, y, a, length, 0.9);
  }
  p.blade(0.5, 0, Math.PI / 2, 0.93, 0.009, 0.35, 0.05);
  needles(0.5, 0.55, Math.PI / 2, 0.38, 1);
  return p.bytes();
}

function byteTexture(bytes, width, height) {
  const t = new THREE.DataTexture(bytes, width, height, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Draws one model into one tile of the far picture, looking down from `elevation` radians.
// Red and green hold the normal across and up the tile. Blue holds the shade, from 0 to 0.49 on wood and from 0.5 to 1 on leaves
function pictureModel(geometry, box, leaves, elevation, tile, out, x0, y0, rowTexels) {
  const { position, normal, uv, aPart, aShade } = geometry.attributes, n = position.count, { leafTexels, leafCut } = TREE_TEXTURES;
  const c = Math.cos(elevation), s = Math.sin(elevation), depth = new Float32Array(tile * tile).fill(-Infinity);
  const sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = position.getX(i) * box.radius, y = (position.getY(i) - 0.5) * box.height, z = position.getZ(i) * box.radius;
    sx[i] = (x / box.half * 0.5 + 0.5) * tile;
    sy[i] = ((y * c - z * s) / box.half * 0.5 + 0.5) * tile;
    sz[i] = y * s + z * c;
  }
  for (let t = 0; t < n; t += 3) {
    const a = t, b = t + 1, d = t + 2;
    const area = (sx[b] - sx[a]) * (sy[d] - sy[a]) - (sx[d] - sx[a]) * (sy[b] - sy[a]);
    if (Math.abs(area) < 1e-9) continue;
    const wood = aPart.getX(a) < 0.5;
    const loX = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[d]))), hiX = Math.min(tile - 1, Math.ceil(Math.max(sx[a], sx[b], sx[d])));
    const loY = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[d]))), hiY = Math.min(tile - 1, Math.ceil(Math.max(sy[a], sy[b], sy[d])));
    for (let py = loY; py <= hiY; py++) for (let px = loX; px <= hiX; px++) {
      const qx = px + 0.5, qy = py + 0.5;
      const kb = ((qx - sx[a]) * (sy[d] - sy[a]) - (sx[d] - sx[a]) * (qy - sy[a])) / area;
      const kd = ((sx[b] - sx[a]) * (qy - sy[a]) - (qx - sx[a]) * (sy[b] - sy[a])) / area, ka = 1 - kb - kd;
      if (ka < 0 || kb < 0 || kd < 0) continue;
      const z = ka * sz[a] + kb * sz[b] + kd * sz[d], at = py * tile + px;
      if (z <= depth[at]) continue;
      const mix = (attr, k) => ka * attr.getComponent(a, k) + kb * attr.getComponent(b, k) + kd * attr.getComponent(d, k);
      let shade = mix(aShade, 0);
      if (!wood) {
        const tx = Math.min(leafTexels - 1, Math.floor(mix(uv, 0) * leafTexels)), ty = Math.min(leafTexels - 1, Math.floor(mix(uv, 1) * leafTexels));
        const l = (ty * leafTexels + tx) * 4;
        if (leaves[l + 3] < leafCut * 255) continue;
        shade *= leaves[l] / 255;
      }
      depth[at] = z;
      const nx = mix(normal, 0), ny = mix(normal, 1), nz = mix(normal, 2), len = Math.hypot(nx, ny, nz) || 1;
      const k = ((y0 + py) * rowTexels + x0 + px) * 4;
      out[k] = Math.round((nx / len * 0.5 + 0.5) * 255);
      out[k + 1] = Math.round(((ny * c - nz * s) / len * 0.5 + 0.5) * 255);
      out[k + 2] = Math.round((wood ? 0.49 * shade : 0.5 + 0.5 * shade) * 255);
      out[k + 3] = 255;
    }
  }
}

const KINDS = {
  broadleaf: { mesh: broadleafMesh, paint: paintLeaves, shadow: broadleafShadow, radius: 1, height: TREE_MODELS.broadleaf.height },
  pine: { mesh: pineMesh, paint: paintNeedles, shadow: pineShadow, radius: TREE_MODELS.pine.radius, height: 1 }
};
const made = {};

// Built once per kind and kept, since every world uses the same ones. Positions are shares of a tree's crown radius and height
export function treeModel(kind) {
  if (made[kind]) return made[kind];
  const K = KINDS[kind], { leafTexels, farTexels, farViews } = TREE_TEXTURES, { radius, height } = K;
  const geometries = TREE_MODELS[kind].seeds.map(seed => K.mesh(seededRandom(seed)).geometry(radius, height));
  let wide = 1;
  for (const g of geometries) for (let i = 0, p = g.attributes.position; i < p.count; i++) wide = Math.max(wide, Math.hypot(p.getX(i), p.getZ(i)));
  // Half a tile's width, which holds the model from every view
  const box = { radius, height, half: 1.03 * Math.hypot(wide * radius, height / 2) };
  const leaves = K.paint(leafTexels), width = farTexels * farViews, tall = farTexels * geometries.length;
  const far = new Uint8Array(width * tall * 4);
  for (let i = 0; i < far.length; i += 4) far.set([128, 160, 220, 0], i);   // clear texels still blend into the edges
  geometries.forEach((g, row) => {
    for (let v = 0; v < farViews; v++) {
      pictureModel(g, box, leaves, v / (farViews - 1) * Math.PI / 2, farTexels, far, v * farTexels, row * farTexels, width);
    }
  });
  return made[kind] = {
    geometries, box, shadow: K.shadow(),
    leaves: byteTexture(leaves, leafTexels, leafTexels), far: byteTexture(far, width, tall)
  };
}
