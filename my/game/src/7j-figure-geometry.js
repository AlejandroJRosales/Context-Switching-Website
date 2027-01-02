// Lofted meshes for people, deer and coyotes
import * as THREE from 'three';
import {
  HUMAN_FACE_TILE, HUMAN_BODY_TILE, HUMAN_RIG, HUMAN_JOINT_BLEND, HUMAN_ARM_FLARE, QUADRUPED_TILE
} from './1-config.js';

// `detail` adds sides without changing parts or uvs
function ringLoft(detail = 1) {
  const pos = [], nrm = [], uv = [], idx = [];
  const oval = (n, cx, y, cz, rx, rz) => Array.from({ length: n * detail }, (_, i) => {
    const a = Math.PI - i * 2 * Math.PI / (n * detail);
    return [cx + rx * Math.sin(a), y, cz + rz * Math.cos(a)];
  });
  // The `girth` ring spaces u around every ring, and a `capEnd` of 'flat' closes the end with its own points
  const part = ({ rings, vs, rect, tile, mirrorU = false, girth = rings[rings.length >> 1], capStart, capEnd, onVertex = () => { } }) => {
    const n = rings[0].length, base = pos.length / 3, idx0 = idx.length, us = [0];
    for (let i = 1; i <= n; i++) {
      const a = girth[i - 1], b = girth[i % n];
      us.push(us[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    const put = (p, u, v, r) => {
      if (mirrorU) u = 1 - u;
      pos.push(p[0], p[1], p[2]);
      uv.push((rect[0] + 0.5 + u * (rect[2] - 1)) / tile[0], (rect[1] + 0.5 + v * (rect[3] - 1)) / tile[1]);
      onVertex(r);
    };
    rings.forEach((ring, r) => { for (let i = 0; i <= n; i++) put(ring[i % n], us[i] / us[n], vs[r], r); });
    for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) {
      const a = base + r * (n + 1) + i, c = a + n + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
    const cap = (c, r, start) => {
      const ci = pos.length / 3, r0 = base + r * (n + 1);
      put(c, 0.5, c[3] ?? vs[r], r);
      for (let i = 0; i < n; i++) start ? idx.push(ci, r0 + i + 1, r0 + i) : idx.push(ci, r0 + i, r0 + i + 1);
    };
    if (capStart) cap(capStart, 0, true);
    if (capEnd === 'flat') for (let i = 1, r0 = base + (rings.length - 1) * (n + 1); i + 1 < n; i++) idx.push(r0, r0 + i, r0 + i + 1);
    else if (capEnd) cap(capEnd, rings.length - 1, false);
    // Welding by position hides the seams between parts
    const acc = new Map(), key = i => `${pos[3 * i].toFixed(3)} ${pos[3 * i + 1].toFixed(3)} ${pos[3 * i + 2].toFixed(3)}`;
    for (let t = idx0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map(i => new THREE.Vector3(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]));
      const fn = b.clone().sub(a).cross(c.clone().sub(a));
      for (const i of [idx[t], idx[t + 1], idx[t + 2]]) {
        const k = key(i);
        acc.set(k, (acc.get(k) || new THREE.Vector3()).add(fn));
      }
    }
    for (let i = base; i < pos.length / 3; i++) {
      const v = (acc.get(key(i)) || new THREE.Vector3(0, 1, 0)).normalize();
      nrm.push(v.x, v.y, v.z);
    }
  };
  const geometry = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  return { oval, part, geometry };
}

// Adds the first `count` points again as a skin-toned inner face, which the shader shows only on an open head
function addInside(g, rig, piv, count, uv) {
  const { position, normal } = g.attributes, outer = Array.from(g.index.array), at = position.count;
  const pos = Array.from(position.array), nrm = Array.from(normal.array), uvs = Array.from(g.attributes.uv.array), inner = [];
  for (let i = 0; i < count * 3; i++) { pos.push(pos[i]); nrm.push(-nrm[i]); piv.push(piv[i]); }
  for (let i = 0; i < count; i++) { uvs.push(...uv); rig.push(rig[i * 4], rig[i * 4 + 1], 1, rig[i * 4 + 3]); }   // a side of 1, which the head and neck lack
  for (let t = 0; t < outer.length; t += 3) {
    const [a, b, c] = outer.slice(t, t + 3);
    if (a < count) inner.push(at + a, at + c, at + b);   // wound the other way, to face inward
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(outer.concat(inner));
}

export function buildHumanGeometry(rings = 1) {
  const R = HUMAN_RIG, at = R.at, W = R.widthAt;
  const rig = [], piv = [], loft = ringLoft(rings), oval = loft.oval;
  // Catmull-Rom, so it passes through the original points
  const rounder = pts => {
    if (rings === 1) return pts;
    const n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      out.push(p1);
      for (let k = 1; k < rings; k++) {
        const t = k / rings, t2 = t * t, t3 = t2 * t;
        out.push([0, 1, 2].map(c => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2
          + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3)));
      }
    }
    return out;
  };
  const boxy = (y, cz, rx, rz) => rounder([[0, -rz], [0.62 * rx, -rz], [rx, -0.58 * rz], [rx, 0.58 * rz], [0.62 * rx, rz], [0, rz],
    [-0.62 * rx, rz], [-rx, 0.58 * rz], [-rx, -0.58 * rz], [-0.62 * rx, -rz]].map(([x, z]) => [x, y, cz + z]));
  // `ringDepth` overrides depth for seam rings, and right limbs mirror so u 0.25 is the outer side
  const part = ({ id, limb = 0, side = 0, depth = 0, ringDepth = {}, pivot = [0, 0, 0], ...shape }) => loft.part({
    ...shape, mirrorU: side < 0,
    onVertex: r => { rig.push(id, limb, side, ringDepth[r] ?? depth); piv.push(pivot[0], pivot[1], pivot[2]); }
  });
  const F = HUMAN_FACE_TILE, B = HUMAN_BODY_TILE, arm = [R.shoulder, R.elbow, 0], leg = [R.hip, R.knee, R.ankle];
  const chin = at(0.864), hv = y => (R.crown - y) / (R.crown - chin);
  const headRing = (f, k, nose, fwd) => {
    const r = oval(8, 0, at(f), fwd - 0.15, 1.72 * k, 2.1 * k), front = r.length / 2;
    for (let d = 1 - rings; d < rings; d++) r[front + d][2] += nose * (1 - Math.abs(d) / rings);
    return r;
  };
  const head = [headRing(0.985, 0.62, 0, 0), headRing(0.945, 1, 0, 0), headRing(0.905, 0.97, 0.32, 0.05), headRing(0.875, 0.78, 0.25, 0.2)];
  part({ rings: head, vs: head.map(r => hv(r[0][1])), rect: [0, 0, 128, 48], tile: F, id: 0, capStart: [0, R.crown, -0.1, 0], capEnd: [0, chin, 0.3, 1] });
  part({ rings: [oval(6, 0, at(R.neck.top), -0.25, 1.36, 1.3), oval(6, 0, at(R.neck.base), -0.25, 1.36, 1.3)], vs: [0, 1], rect: [0, 48, 128, 16], tile: F, id: 1 });
  const headAndNeck = rig.length / 4;
  // A seam ring takes part of the bend so joints stay closed
  const seamDepth = 1 + HUMAN_JOINT_BLEND;
  const waistRing = boxy(W.waist, 0, 3.0, 2.05);
  part({ rings: [boxy(at(R.neck.collar), -0.2, 1.2, 1.1), boxy(W.shoulder, -0.15, 4.4, 2.2), boxy(W.chest, 0.1, 3.75, 2.55), waistRing],
    vs: [0, 0.26, 0.56, 1], rect: [0, 0, 128, 60], tile: B, id: 2, ringDepth: { 3: seamDepth } });
  part({ rings: [waistRing, boxy(W.hip, 0, 3.3, 2.15), boxy(at(0.475), 0, 2.1, 1.35)],
    vs: [0, 0.45, 1], rect: [0, 60, 128, 28], tile: B, id: 3, ringDepth: { 0: seamDepth }, capEnd: [0, at(0.468), 0, 1] });
  for (const s of [1, -1]) {
    const L = s > 0 ? 0 : 1, ax = y => s * (R.shoulderX + (R.shoulder - y) * HUMAN_ARM_FLARE), lx = y => s * (R.legX - (R.hip - y) * R.legSplay);
    // `inward` shifts the ring toward the body, for the hand's curl
    const armRingAt = (y, r, rz, inward = 0) => oval(6, ax(y) - s * inward, y, 0, r, rz);
    const armRing = (f, r, rz = r * 1.05, inward = 0) => armRingAt(at(f), r, rz, inward);
    const elbowRing = armRingAt(R.elbow, 0.85, 0.85 * 1.05);
    part({ rings: [armRing(0.8, 1.28), armRing(0.72, 1.1), elbowRing], vs: [0.12, 0.5, 1], rect: [128, 0, 48, 36], tile: B,
      id: 4 + L, limb: 1, side: s, depth: 1, ringDepth: { 2: seamDepth }, pivot: arm, capStart: [ax(at(0.822)), at(0.822), 0, 0] });
    part({ rings: [elbowRing, armRing(0.58, 0.9, 0.95), armRing(0.49, 0.6, 0.66)], vs: [0, 0.3, 1], rect: [128, 36, 48, 32], tile: B,
      id: 6 + L, limb: 1, side: s, depth: 2, ringDepth: { 0: seamDepth }, pivot: arm });
    // These vs put the knuckles at v 0.48
    part({ rings: [armRing(0.495, 0.4, 0.52), armRing(0.447, 0.36, 0.8, 0.03),
      armRing(0.418, 0.3, 0.7, 0.12), armRing(0.393, 0.2, 0.5, 0.24)], vs: [0, 0.48, 0.75, 0.95], rect: [128, 68, 48, 20], tile: B,
      id: 12 + L, limb: 1, side: s, depth: 2, pivot: arm, capEnd: [ax(at(0.385)) - s * 0.3, at(0.385), 0, 1] });
    // Skinned from the hand's top rows
    const thumbRing = (f, inward, z, r) => oval(4, ax(at(f)) - s * inward, at(f), z, r, r);
    part({ rings: [thumbRing(0.478, 0.12, 0.55, 0.24), thumbRing(0.43, 0.2, 0.86, 0.15)],
      vs: [0, 1], rect: [128, 68, 48, 3], tile: B,
      id: 12 + L, limb: 1, side: s, depth: 2, pivot: arm, capEnd: [ax(at(0.42)) - s * 0.21, at(0.42), 0.88, 1] });
    const legRingAt = (y, rx, rz, cz = 0) => oval(6, lx(y), y, cz, rx, rz);
    const legRing = (f, rx, rz, cz = 0) => legRingAt(at(f), rx, rz, cz);
    const kneeRing = legRingAt(R.knee, 1.17, 1.2);
    part({ rings: [legRing(0.56, 1.64, 1.98, 0.05), legRing(0.43, 1.72, 1.82), kneeRing], vs: [0, 0.5, 1], rect: [176, 0, 80, 40], tile: B,
      id: 8 + L, limb: 2, side: s, depth: 1, ringDepth: { 2: seamDepth }, pivot: leg });
    part({ rings: [kneeRing, legRing(0.2, 1.22, 1.32, -0.18), legRing(0.05, 0.7, 0.74)], vs: [0, 0.42, 1], rect: [176, 40, 80, 48], tile: B,
      id: 10 + L, limb: 2, side: s, depth: 2, ringDepth: { 0: seamDepth }, pivot: leg });
    // Turned out slightly
    const cx = lx(R.ankle), turn = s * 0.1, ct = Math.cos(turn), st = Math.sin(turn);
    const toWorld = (x, y, z) => [cx + x * ct + z * st, y, z * ct - x * st];
    const shoe = (z, w, top) => [[0, 0], [w, 0], [0.78 * w, top], [-0.78 * w, top], [-w, 0]].map(([x, y]) => toWorld(x, R.foot + y, z));
    part({ rings: [shoe(-1.35, 0.9, 1.9), shoe(2.9, 1.2, 1.05), shoe(4.7, 0.85, 0.6)], vs: [0, 0.68, 1], rect: [128, 88, 128, 40], tile: B,
      id: 14 + L, limb: 2, side: s, depth: 3, pivot: leg, capStart: [...toWorld(0, R.foot + 0.9, -1.35), 0], capEnd: [...toWorld(0, R.foot + 0.3, 4.7), 1] });
  }
  const g = loft.geometry();
  addInside(g, rig, piv, headAndNeck, [64 / F[0], 56 / F[1]]);   // the front of the neck's paint
  g.setAttribute('rig', new THREE.Float32BufferAttribute(rig, 4));
  g.setAttribute('pivot', new THREE.Float32BufferAttribute(piv, 3));
  return g;
}

const lengthShares = path => {
  const at = [0];
  for (let i = 1; i < path.length; i++) at.push(at[i - 1] + Math.hypot(...path[i].map((c, k) => c - path[i - 1][k])));
  return at.map(d => d / at[at.length - 1]);
};
const spinePath = ({ start, rings, end }) => [start, ...rings.map(([y, z]) => [y, z]), end];
// Ring indices as v, so paint follows the shape in QUADRUPED_SHAPE
export const ringMarks = spine => {
  const vs = lengthShares(spinePath(spine)).slice(1, -1);
  return i => { const k = Math.min(vs.length - 2, Math.floor(i)); return vs[k] + (vs[k + 1] - vs[k]) * (i - k); };
};

// `left` flips the paint of a `mirrored` spine, so the inner side of both legs gets the same paint
export function buildQuadrupedPart({ spines = [], limbs = [] }, rects, left = false) {
  const loft = ringLoft();
  const place = shape => ({ rect: rects[shape.paint], tile: QUADRUPED_TILE });
  const caps = (shape, start, end) => ({ capStart: shape.open === 'start' ? undefined : start, capEnd: shape.open === 'end' ? undefined : shape.flatEnd ? 'flat' : end });
  for (const spine of spines) {
    const drawn = spine.drawn ?? spine.rings.map((_, i) => i);
    // A six-sided ring has no point at its widest, so it is stretched to reach the half width the hits use
    const widest = Math.max(...loft.oval(spine.sides, 0, 0, 0, 1, 1).map(([x]) => x));
    // u 0 is the back and u 0.5 the belly, and a 90 degree tilt travels straight down with the belly forward
    const ringAt = i => {
      const [y, z, tiltDeg, rx, back, belly, sideWidths] = spine.rings[i];
      const c = Math.cos(tiltDeg * Math.PI / 180), s = Math.sin(tiltDeg * Math.PI / 180);
      return loft.oval(spine.sides, 0, 0, 0, rx / widest, 1).map(([x, , e], k) => {
        const r = e * (e > 0 ? belly : back), side = sideWidths?.[Math.min(k, spine.sides - k) - 1];   // undefined keeps the oval
        return [side === undefined ? x : Math.sign(x) * rx * side, y - r * c, z + r * s];
      });
    };
    const [y0, z0] = spine.start, [y1, z1] = spine.end;
    const shares = lengthShares(spinePath(spine)).slice(1, -1), girth = spine.girth === undefined ? undefined : ringAt(spine.girth);
    loft.part({ rings: drawn.map(ringAt), vs: drawn.map(i => shares[i]), girth, mirrorU: left && spine.mirrored === true, ...caps(spine, [0, y0, z0, 0], [0, y1, z1, 1]), ...place(spine) });
  }
  const t = new THREE.Vector3(), f = new THREE.Vector3(), w = new THREE.Vector3();
  for (const limb of limbs) for (const side of [1, -1]) {
    const path = limb.path.map(([x, y, z]) => [side * x, y, z]), last = path.length - 1, vs = lengthShares(path);
    const [facingX, facingY, facingZ] = limb.facing ?? [0, 0, 1], cup = limb.cup ?? 1;
    // The end points are only caps
    const rings = path.slice(1, last).map((c, k) => {
      const [, , , width, depth] = limb.path[k + 1], a = path[k], b = path[k + 2];
      t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      f.set(side * facingX, facingY, facingZ);
      f.addScaledVector(t, -f.dot(t)).normalize();
      w.crossVectors(f, t);
      return loft.oval(limb.sides, 0, 0, 0, width, depth).map(([x, y, z]) => [x, y, z > 0 ? z * cup : z]).map(([x, , z]) => [c[0] + w.x * x + f.x * z, c[1] + w.y * x + f.y * z, c[2] + w.z * x + f.z * z]);
    });
    loft.part({ rings, vs: vs.slice(1, last), ...caps(limb, [...path[0], 0], [...path[last], 1]), ...place(limb) });
  }
  return loft.geometry();
}
