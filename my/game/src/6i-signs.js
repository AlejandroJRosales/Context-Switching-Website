// Building outlines' edges and the signs hung on them
import * as THREE from 'three';
import {
  GRID_CELL, SIGN_CELL_W, SIGN_FONT, SIGN_CELL_H, SIGN_COLS
} from './1-config.js';
import {
  pointInRing, shareAlongSegment, cellKey, closestOnRing, invalidate
} from './2-core.js';
import {
  renderer, scene
} from './3-gfx.js';
import {
  signLabel
} from './3e-map-data.js';
import {
  pointInShell, collision
} from './5-collision.js';
import {
  layers
} from './6b-layers.js';

export function longestEdgeIndex(pts) {
  let longest = -1, longestM = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    const lengthM = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
    if (lengthM > longestM) { longestM = lengthM; longest = i; }
  }
  return longest;
}

function edgeOutward(pts, i) {
  const j = (i + 1) % pts.length;
  const [x0, z0] = pts[i], [x1, z1] = pts[j];
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 1e-4) return null;
  let nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  if (pointInRing(pts, mx + nx * 0.2, mz + nz * 0.2)) { nx = -nx; nz = -nz; }
  return { i, mx, mz, nx, nz, len };
}

function longestEdge(pts) {
  const i = longestEdgeIndex(pts);
  return i < 0 ? null : edgeOutward(pts, i);
}

function edgeNearest(pts, x, z) {
  let bi = -1, best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    const dx = xj - xi, dz = zj - zi;
    const l2 = dx * dx + dz * dz;
    const t = shareAlongSegment((x - xi) * dx + (z - zi) * dz, l2);
    const px = xi + dx * t, pz = zi + dz * t;
    const d = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d < best) { best = d; bi = i; }
  }
  return bi < 0 ? null : edgeOutward(pts, bi);
}

// `lift` is the lowest the sign may hang, above a doorway
export function placeSign(edge, text, kind, eaves, lift, ground = 0) {
  if (!edge || !text) return null;
  const h = kind === 'number' ? 0.3 : 0.55;
  let y = ground + (kind === 'number'
    ? Math.min(2.1, eaves - ground - 0.25)
    : Math.min(3.1, eaves - ground - 0.45));
  if (lift && y - h / 2 < lift) {
    y = lift + h / 2;
    if (y + h / 2 > eaves - 0.05) return null;
  }
  if (y - h / 2 < ground + 0.3) return null;
  if (edge.len < (kind === 'number' ? 0.8 : 1.6)) return null;
  return {
    x: edge.mx + edge.nx * 0.07, y, z: edge.mz + edge.nz * 0.07,
    nx: edge.nx, nz: edge.nz, h, text: String(text), kind
  };
}

export function collectSigns(walls, pois) {
  const names = [], numbers = [];

  for (const w of walls) {
    const tags = w.tags;
    const label = signLabel(tags);
    const edge = longestEdge(w.pts);
    if (!edge) continue;
    if (label) names.push({ w, edge, text: label, kind: 'name' });
    if (tags['addr:housenumber']) numbers.push({ w, edge, text: tags['addr:housenumber'], kind: 'number' });
  }

  // Sorting keeps ties and the early break identical to a full scan
  const REACH = 15;
  const cand = [];
  const mark = new Uint32Array(walls.length);
  let stamp = 0;
  for (const p of pois || []) {
    let hit = null, best = Infinity;
    stamp++;
    cand.length = 0;
    const cx0 = Math.floor((p.x - REACH) / GRID_CELL), cx1 = Math.floor((p.x + REACH) / GRID_CELL);
    const cz0 = Math.floor((p.z - REACH) / GRID_CELL), cz1 = Math.floor((p.z + REACH) / GRID_CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const bucket = collision.shellGrid.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (const idx of bucket) {
          if (mark[idx] === stamp) continue;
          mark[idx] = stamp;
          cand.push(idx);
        }
      }
    }
    cand.sort((a, b) => a - b);
    for (const idx of cand) {
      const w = walls[idx];
      if (p.x < w.minX - REACH || p.x > w.maxX + REACH ||
        p.z < w.minZ - REACH || p.z > w.maxZ + REACH) continue;
      const inside = pointInShell(w, p.x, p.z);
      const c = closestOnRing(w.pts, p.x, p.z);
      const d = inside ? 0 : c.d;
      if (d < best) { best = d; hit = w; }
      if (inside) break;
    }
    if (!hit) continue;
    const edge = edgeNearest(hit.pts, p.x, p.z);
    if (edge) names.push({ w: hit, edge, text: p.label, kind: 'name' });
  }

  return names.concat(numbers);
}

const signMeasure = document.createElement('canvas').getContext('2d');
function signMetrics(text, kind) {
  const PAD = 10, maxW = SIGN_CELL_W - PAD * 2;
  let size = kind === 'number' ? 30 : 26;
  signMeasure.font = `${size}px ${SIGN_FONT}`;
  let w = signMeasure.measureText(text).width;
  if (w > maxW) {
    size = Math.max(13, Math.floor(size * maxW / w));
    signMeasure.font = `${size}px ${SIGN_FONT}`;
    w = signMeasure.measureText(text).width;
    while (w > maxW && text.length > 2) {
      text = text.slice(0, -2) + '\u2026';
      w = signMeasure.measureText(text).width;
    }
  }
  return { text, size, used: Math.min(SIGN_CELL_W, Math.ceil(w + PAD * 2)) };
}

function signsOverlap(a, b) {
  if (a.nx * b.nx + a.nz * b.nz < 0.9) return false;
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(dx * a.nx + dz * a.nz) > 0.3) return false;
  const along = Math.abs(dx * a.nz - dz * a.nx);
  if (along >= a.hw + b.hw + 0.05) return false;
  return Math.abs(b.y - a.y) < (a.h + b.h) / 2 + 0.04;
}

export function fitSign(sg, placed, eaves) {
  sg.m = signMetrics(sg.text, sg.kind);
  sg.hw = sg.h * (sg.m.used / SIGN_CELL_H) / 2;
  for (let guard = 0; guard < 16; guard++) {
    const hit = placed.find(o => signsOverlap(o, sg));
    if (!hit) return true;
    if (hit.text === sg.text) return false;
    sg.y = hit.y + (hit.h + sg.h) / 2 + 0.08;
    if (sg.y + sg.h / 2 > eaves - 0.05) return false;
  }
  return false;
}

// One shared atlas, so a city's signs are one mesh
export function buildSigns(signs) {
  if (!signs.length) return;

  const rows = Math.ceil(signs.length / SIGN_COLS);
  const cv = document.createElement('canvas');
  cv.width = SIGN_COLS * SIGN_CELL_W;
  cv.height = rows * SIGN_CELL_H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const buf = { pos: [], uv: [] };
  const PAD = 10;

  for (let i = 0; i < signs.length; i++) {
    const s = signs[i];
    const ox = (i % SIGN_COLS) * SIGN_CELL_W;
    const oy = ((i / SIGN_COLS) | 0) * SIGN_CELL_H;

    const { text, size, used } = s.m;
    ctx.font = `${size}px ${SIGN_FONT}`;
    ctx.fillStyle = s.kind === 'number' ? '#e8e4dc' : '#1b1f27';
    ctx.fillRect(ox, oy, used, SIGN_CELL_H);
    ctx.fillStyle = s.kind === 'number' ? '#20242c' : '#e8e4dc';
    ctx.fillText(text, ox + PAD, oy + SIGN_CELL_H / 2);

    const u0 = ox / cv.width, u1 = (ox + used) / cv.width;
    const v1 = 1 - oy / cv.height, v0 = 1 - (oy + SIGN_CELL_H) / cv.height;

    const rx = s.nz, rz = -s.nx;
    const hw = s.hw, hh = s.h / 2;
    const bl = [s.x - rx * hw, s.y - hh, s.z - rz * hw];
    const br = [s.x + rx * hw, s.y - hh, s.z + rz * hw];
    const tr = [s.x + rx * hw, s.y + hh, s.z + rz * hw];
    const tl = [s.x - rx * hw, s.y + hh, s.z - rz * hw];

    buf.pos.push(...bl, ...br, ...tr, ...bl, ...tr, ...tl);
    buf.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex }));
  scene.add(mesh);
  layers.push(mesh);
  invalidate();
}
