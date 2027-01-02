// Bodies that fall, as particles joined by links
import * as THREE from 'three';
import {
  RAGDOLL_SOFT_DEG, NPC_TICK_S, RAGDOLL_G, RAGDOLL_DAMP, RAGDOLL_ITERS, RAGDOLL_FRICTION, RAGDOLL_STATIC_MS,
  RAGDOLL_NEUTRAL_K, RAGDOLL_NEUTRAL_DAMPING, RAGDOLL_MAX_DV, NPC_RADIUS, NPC_SIZE, NPC_SIZE_Z_MAX, RAGDOLL_TOP_SHARE,
  RAGDOLL_BASE_SHARE, BOX_RAGDOLL, RAGDOLL_MASS_SHARES, RAGDOLL_ARM_SWING, RAGDOLL_LEG_SWING, RAGDOLL_SWING_SPREAD,
  HUMAN_RIG, HIT_POSE_ROOM
} from './1-config.js';

const RAGDOLL_SOFT_RAD = RAGDOLL_SOFT_DEG * Math.PI / 180;
function softShare(angle, spin, lo, hi) {
  if (spin > 0 && angle > hi - RAGDOLL_SOFT_RAD) return Math.min(1, (angle - hi + RAGDOLL_SOFT_RAD) / RAGDOLL_SOFT_RAD);
  if (spin < 0 && angle < lo + RAGDOLL_SOFT_RAD) return Math.min(1, (lo + RAGDOLL_SOFT_RAD - angle) / RAGDOLL_SOFT_RAD);
  return 0;
}
class VerletBody {
  // `links` are [a, b, aShare, bShare], and the centre of the `anchors` particles is the animal's place
  constructor(n, links, radii, anchors, hinges = [], cones = [], frame = null) {
    this.n = n; this.radii = radii; this.anchors = anchors;
    this.nLinks = links.length;
    this.la = Int32Array.from(links, l => l[0] * 3);
    this.lb = Int32Array.from(links, l => l[1] * 3);
    this.sa = Float64Array.from(links, l => l[2]);
    this.sb = Float64Array.from(links, l => l[3]);
    this.nHinges = hinges.length;
    this.hParent = Int32Array.from(hinges, h => h[0] * 3);
    this.hJoint = Int32Array.from(hinges, h => h[1] * 3);
    this.hChild = Int32Array.from(hinges, h => h[2] * 3);
    this.hAxisFrom = Int32Array.from(hinges, h => h[3] * 3);
    this.hAxisTo = Int32Array.from(hinges, h => h[4] * 3);
    this.hMin = Float64Array.from(hinges, h => h[5]);
    this.hMax = Float64Array.from(hinges, h => h[6]);
    this.hAxis = new Float64Array(hinges.length * 3);   // fallback while a limb is nearly straight
    this.hNeutral = Float64Array.from(hinges, h => h[7] ?? 0);
    this.hLast = new Float64Array(hinges.length);       // at the last muscles pass
    this.nCones = cones.length;
    this.cJoint = Int32Array.from(cones, c => c[0] * 3);
    this.cChild = Int32Array.from(cones, c => c[1] * 3);
    this.cCarry = Int32Array.from(cones, c => c[2] < 0 ? -1 : c[2] * 3);   // turned with the child, or -1
    this.cDir = Float64Array.from(cones.flatMap(c => [c[3], c[4], c[5]]));  // side, up, forward in the torso frame
    this.cMax = Float64Array.from(cones, c => c[6]);
    this.cLast = new Float64Array(cones.length);
    this.cCosClear = this.cMax.map(max => Math.cos(max) + 1e-9);   // a cosine above it is surely inside the cone
    this.frame = frame ? Int32Array.from(frame, i => i * 3) : null;
    this.frameDirs = new Float64Array(9);   // the torso's side, up and forward, or NaN when it has no length
    this._u = new Float64Array(3); this._w = new Float64Array(3);
    this._n = new Float64Array(3); this._d = new Float64Array(3);
    this._vl = 0;
    this.pos = new Float64Array(n * 3);
    this.prev = new Float64Array(n * 3);   // holds the velocity, as Verlet does
    this.len = new Float64Array(links.length);   // as placed
    this.floor = new Float64Array(n);      // lowest height per particle
    this.limp = false;                     // true leaves limbs to their limits, with no pull toward the rest pose
    this.grounded = new Uint8Array(n);     // 1 for a particle the ground held in any pass this step
    this.kp = 0; this.ground = 0;
    this.boundX = 0; this.boundY = 0; this.boundZ = 0; this.boundR = 0;
    this.cx = 0; this.cz = 0;
    this.hitPart = -1;
  }

  place(i, v, lx, lz) {
    const o = i * 3, pos = this.pos, prev = this.prev;
    pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
    prev[o] = v.x - lx; prev[o + 1] = v.y; prev[o + 2] = v.z - lz;
  }

  begin(kp, ground) {
    this.kp = kp; this.ground = ground;
    for (let k = 0; k < this.nLinks; k++) this.len[k] = this.dist(this.la[k] / 3, this.lb[k] / 3);
    for (let i = 0; i < this.n; i++) this.floor[i] = ground + this.radii[i] * kp;
    // Seeded from the placed pose, so a straight limb has an axis from the start
    for (let k = 0, o = 0; k < this.nHinges; k++, o += 3) {
      const p = this.pos, a = this.hAxisFrom[k], b = this.hAxisTo[k];
      const ax = p[a] - p[b], ay = p[a + 1] - p[b + 1], az = p[a + 2] - p[b + 2], al = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
      this.hAxis[o] = ax / al; this.hAxis[o + 1] = ay / al; this.hAxis[o + 2] = az / al;
    }
    // Without this the first step would read the placed pose as spin
    for (let k = 0; k < this.nHinges; k++) this.hLast[k] = this.hingeAngle(k) || 0;
    if (this.nCones) this.aimFrame();
    for (let k = 0; k < this.nCones; k++) this.cLast[k] = this.coneAngle(k) || 0;
    this.fitBounds();
  }

  fitBounds() {
    const pos = this.pos, n = this.n, kp = this.kp;
    let cx = 0, cy = 0, cz = 0;
    for (let o = 0; o < n * 3; o += 3) { cx += pos[o]; cy += pos[o + 1]; cz += pos[o + 2]; }
    cx /= n; cy /= n; cz /= n;
    let rMax = 0;
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      const dx = pos[o] - cx, dy = pos[o + 1] - cy, dz = pos[o + 2] - cz, r = Math.sqrt(dx * dx + dy * dy + dz * dz) + this.radii[i] * kp;
      if (r > rMax) rMax = r;
    }
    this.boundX = cx; this.boundY = cy; this.boundZ = cz; this.boundR = rMax;
  }

  dist(i, j) {
    const p = this.pos, a = i * 3, b = j * 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  step(box) {
    const pos = this.pos, prev = this.prev, h = NPC_TICK_S, n3 = this.n * 3, fall = RAGDOLL_G * h * h;
    for (let o = 0; o < n3; o++) {
      const v = (pos[o] - prev[o]) * RAGDOLL_DAMP;
      prev[o] = pos[o];
      pos[o] += v;
    }
    for (let o = 1; o < n3; o += 3) pos[o] -= fall;
    if (!this.limp && (this.nHinges || this.nCones)) this.muscles();
    const la = this.la, lb = this.lb, sa = this.sa, sb = this.sb, len = this.len, floor = this.floor, nLinks = this.nLinks;
    const grounded = this.grounded;
    grounded.fill(0);
    for (let it = 0; it < RAGDOLL_ITERS; it++) {
      for (let k = 0; k < nLinks; k++) {
        const a = la[k], b = lb[k];
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-9) continue;
        const f = (d - len[k]) / d, fa = f * sa[k], fb = f * sb[k];
        pos[a] += dx * fa; pos[a + 1] += dy * fa; pos[a + 2] += dz * fa;
        pos[b] -= dx * fb; pos[b + 1] -= dy * fb; pos[b + 2] -= dz * fb;
      }
      for (let k = 0; k < this.nHinges; k++) this.solveHinge(k);
      if (this.nCones) this.aimFrame();
      for (let k = 0; k < this.nCones; k++) this.solveCone(k);
      for (let i = 0, o = 0; i < this.n; i++, o += 3) {
        if (pos[o + 1] >= floor[i]) continue;
        pos[o + 1] = floor[i];
        grounded[i] = 1;
      }
      if (box) for (let i = 0; i < this.n; i++) this.outOfBox(i, box);
    }
    // For every particle the ground held in any pass, or one resting on the floor would slide unchecked
    const stickSq = (RAGDOLL_STATIC_MS * h) * (RAGDOLL_STATIC_MS * h);
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      if (!grounded[i]) continue;
      const dx = pos[o] - prev[o], dz = pos[o + 2] - prev[o + 2];
      if (dx * dx + dz * dz < stickSq) { pos[o] = prev[o]; pos[o + 2] = prev[o + 2]; continue; }
      prev[o] += dx * RAGDOLL_FRICTION;
      prev[o + 2] += dz * RAGDOLL_FRICTION;
    }
    this.fitBounds();
  }

  // The speed is kept
  pullToward(ax, az, perS) {
    this.anchorCentre();
    const pull = Math.min(1, perS * NPC_TICK_S);
    this.translate((ax - this.cx) * pull, (az - this.cz) * pull);
    this.fitBounds();
  }

  // Springs are weaker than gravity, and spin toward a hard limit fades over the last RAGDOLL_SOFT_DEG
  muscles() {
    const h = NPC_TICK_S, pull = RAGDOLL_NEUTRAL_K * h * h, damp = 2 * RAGDOLL_NEUTRAL_DAMPING * Math.sqrt(RAGDOLL_NEUTRAL_K) * h;
    const pos = this.pos, n3 = this.n * 3;
    let sx = 0, sy = 0, sz = 0;   // taken first so muscles move limbs, not the whole body
    for (let o = 0; o < n3; o += 3) { sx += pos[o]; sy += pos[o + 1]; sz += pos[o + 2]; }
    for (let k = 0; k < this.nHinges; k++) {
      const angle = this.hingeAngle(k);
      if (Number.isNaN(angle)) continue;
      const spin = angle - this.hLast[k];
      this.hLast[k] = angle;
      const turn = (this.hNeutral[k] - angle) * pull - spin * (damp + softShare(angle, spin, this.hMin[k], this.hMax[k]));
      this.setHinge(k, angle + turn);
    }
    if (this.nCones) this.aimFrame();
    for (let k = 0; k < this.nCones; k++) {
      const angle = this.coneAngle(k);
      if (Number.isNaN(angle)) continue;
      const spin = angle - this.cLast[k];
      this.cLast[k] = angle;
      const grow = -angle * pull - spin * (damp + softShare(angle, spin, -Infinity, this.cMax[k]));
      this.turnCone(k, -grow);
    }
    for (let o = 0; o < n3; o += 3) { sx -= pos[o]; sy -= pos[o + 1]; sz -= pos[o + 2]; }
    sx /= this.n; sy /= this.n; sz /= this.n;
    for (let o = 0; o < n3; o += 3) { pos[o] += sx; pos[o + 1] += sy; pos[o + 2] += sz; }
  }

  // NaN when a segment has no length. Near-parallel segments give no axis, so the last good one stays
  hingeAngle(k) {
    const pos = this.pos, p = this.hParent[k], j = this.hJoint[k], c = this.hChild[k], h3 = k * 3, last = this.hAxis;
    let ux = pos[j] - pos[p], uy = pos[j + 1] - pos[p + 1], uz = pos[j + 2] - pos[p + 2];
    const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-9) return NaN;
    ux /= ul; uy /= ul; uz /= ul;
    const f = this.hAxisFrom[k], t = this.hAxisTo[k];
    let ax = pos[f] - pos[t], ay = pos[f + 1] - pos[t + 1], az = pos[f + 2] - pos[t + 2];
    const rawLen = Math.sqrt(ax * ax + ay * ay + az * az);
    let along = ax * ux + ay * uy + az * uz;
    ax -= along * ux; ay -= along * uy; az -= along * uz;
    let al = Math.sqrt(ax * ax + ay * ay + az * az);
    const axisFromPair = al >= HUMAN_RAG_HINGE_MIN_AXIS * rawLen;   // true means the pair gives the axis
    if (!axisFromPair) {
      ax = last[h3]; ay = last[h3 + 1]; az = last[h3 + 2];
      along = ax * ux + ay * uy + az * uz;
      ax -= along * ux; ay -= along * uy; az -= along * uz;
      al = Math.sqrt(ax * ax + ay * ay + az * az);
      if (al < 1e-6) return NaN;
    }
    ax /= al; ay /= al; az /= al;
    if (axisFromPair) { last[h3] = ax; last[h3 + 1] = ay; last[h3 + 2] = az; }
    const wx = ay * uz - az * uy, wy = az * ux - ax * uz, wz = ax * uy - ay * ux;
    const vx = pos[c] - pos[j], vy = pos[c + 1] - pos[j + 1], vz = pos[c + 2] - pos[j + 2];
    const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (vl < 1e-9) return NaN;
    const u = this._u, w = this._w;
    u[0] = ux; u[1] = uy; u[2] = uz; w[0] = wx; w[1] = wy; w[2] = wz; this._vl = vl;
    return Math.atan2(vx * wx + vy * wy + vz * wz, vx * ux + vy * uy + vz * uz);
  }

  setHinge(k, angle) {
    const pos = this.pos, j = this.hJoint[k], c = this.hChild[k], u = this._u, w = this._w;
    const cu = Math.cos(angle) * this._vl, cw = Math.sin(angle) * this._vl;
    pos[c] = pos[j] + u[0] * cu + w[0] * cw;
    pos[c + 1] = pos[j + 1] + u[1] * cu + w[1] * cw;
    pos[c + 2] = pos[j + 2] + u[2] * cu + w[2] * cw;
  }

  solveHinge(k) {
    const angle = this.hingeAngle(k);
    if (!Number.isNaN(angle)) this.setHinge(k, Math.min(this.hMax[k], Math.max(this.hMin[k], angle)));
  }

  // Once per pass, since cones turn limbs and never the torso
  aimFrame() {
    const pos = this.pos, f = this.frame, out = this.frameDirs;
    let ux = pos[f[1]] - pos[f[0]], uy = pos[f[1] + 1] - pos[f[0] + 1], uz = pos[f[1] + 2] - pos[f[0] + 2];
    const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-9) { out.fill(NaN); return; }
    ux /= ul; uy /= ul; uz /= ul;
    let sx = pos[f[2]] - pos[f[3]], sy = pos[f[2] + 1] - pos[f[3] + 1], sz = pos[f[2] + 2] - pos[f[3] + 2];
    const along = sx * ux + sy * uy + sz * uz;
    sx -= along * ux; sy -= along * uy; sz -= along * uz;
    const sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
    if (sl < 1e-9) { out.fill(NaN); return; }
    sx /= sl; sy /= sl; sz /= sl;
    out[0] = sx; out[1] = sy; out[2] = sz;
    out[3] = ux; out[4] = uy; out[5] = uz;
    out[6] = sy * uz - sz * uy; out[7] = sz * ux - sx * uz; out[8] = sx * uy - sy * ux;
  }

  // NaN when a segment has no length. aimFrame runs first
  coneCos(k) {
    const pos = this.pos, n = this._n, d = this._d, t = this.frameDirs;
    const sx = t[0], sy = t[1], sz = t[2], ux = t[3], uy = t[4], uz = t[5], fx = t[6], fy = t[7], fz = t[8];
    const o = k * 3, lx = this.cDir[o], ly = this.cDir[o + 1], lz = this.cDir[o + 2];
    n[0] = lx * sx + ly * ux + lz * fx; n[1] = lx * sy + ly * uy + lz * fy; n[2] = lx * sz + ly * uz + lz * fz;
    const j = this.cJoint[k], c = this.cChild[k];
    d[0] = pos[c] - pos[j]; d[1] = pos[c + 1] - pos[j + 1]; d[2] = pos[c + 2] - pos[j + 2];
    const dl = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
    if (dl < 1e-9) return NaN;
    return Math.min(1, Math.max(-1, (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / dl));
  }
  coneAngle(k) { return Math.acos(this.coneCos(k)); }

  // Runs after coneCos, whose _n and _d it reads
  turnCone(k, turn) {
    const n = this._n, d = this._d;
    let ax = d[1] * n[2] - d[2] * n[1], ay = d[2] * n[0] - d[0] * n[2], az = d[0] * n[1] - d[1] * n[0];
    const al = Math.sqrt(ax * ax + ay * ay + az * az);
    if (al < 1e-9) return;   // on the neutral line, so no single way to turn
    ax /= al; ay /= al; az /= al;
    const cos = Math.cos(turn), sin = Math.sin(turn), j = this.cJoint[k];
    this.rotateAbout(j, this.cChild[k], ax, ay, az, cos, sin);
    if (this.cCarry[k] >= 0) this.rotateAbout(j, this.cCarry[k], ax, ay, az, cos, sin);
  }

  // Rodrigues' rotation
  rotateAbout(j, i, ax, ay, az, cos, sin) {
    const pos = this.pos, x = pos[i] - pos[j], y = pos[i + 1] - pos[j + 1], z = pos[i + 2] - pos[j + 2];
    const k = (ax * x + ay * y + az * z) * (1 - cos);
    pos[i] = pos[j] + x * cos + (ay * z - az * y) * sin + ax * k;
    pos[i + 1] = pos[j + 1] + y * cos + (az * x - ax * z) * sin + ay * k;
    pos[i + 2] = pos[j + 2] + z * cos + (ax * y - ay * x) * sin + az * k;
  }

  solveCone(k) {
    const cos = this.coneCos(k);
    if (cos > this.cCosClear[k]) return;
    const angle = Math.acos(cos);
    if (angle > this.cMax[k]) this.turnCone(k, angle - this.cMax[k]);
  }

  // The shallowest way out lets bodies go over the car
  outOfBox(i, box) {
    const pos = this.pos, o = i * 3, r = this.radii[i] * this.kp;
    const dx = pos[o] - box.cx, dz = pos[o + 2] - box.cz, h = pos[o + 1] - box.y;
    const u = dx * box.fx + dz * box.fz, w = dx * box.sx + dz * box.sz;
    const penU = box.halfLen + r - Math.abs(u), penW = box.halfWid + r - Math.abs(w), penTop = box.top + r - h;
    if (penU <= 0 || penW <= 0 || penTop <= 0 || h < -r) return;
    if (penTop <= penU && penTop <= penW) pos[o + 1] += penTop;
    else if (penU <= penW) { const k = Math.sign(u) * penU; pos[o] += box.fx * k; pos[o + 2] += box.fz * k; }
    else { const k = Math.sign(w) * penW; pos[o] += box.sx * k; pos[o + 2] += box.sz * k; }
  }

  nearBox(box) {
    const dx = this.boundX - box.cx, dz = this.boundZ - box.cz, r = this.boundR;
    return Math.abs(dx * box.fx + dz * box.fz) < box.halfLen + r && Math.abs(dx * box.sx + dz * box.sz) < box.halfWid + r &&
      this.boundY - r < box.y + box.top;
  }

  anchorCentre() {
    const pos = this.pos, an = this.anchors;
    let cx = 0, cz = 0;
    for (let k = 0; k < an.length; k++) { cx += pos[an[k] * 3]; cz += pos[an[k] * 3 + 2]; }
    this.cx = cx / an.length; this.cz = cz / an.length;
  }

  lowestY() {
    let y = Infinity;
    for (let i = 0, o = 1; i < this.n; i++, o += 3) y = Math.min(y, this.pos[o] - this.radii[i] * this.kp);
    return y;
  }

  // Squared metres per step
  maxStepSq() {
    const pos = this.pos, prev = this.prev;
    let m = 0;
    for (let o = 0; o < this.n * 3; o += 3) {
      const dx = pos[o] - prev[o], dy = pos[o + 1] - prev[o + 1], dz = pos[o + 2] - prev[o + 2], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > m) m = d2;
    }
    return m;
  }

  translate(dx, dz) {
    const pos = this.pos, prev = this.prev;
    for (let o = 0; o < this.n * 3; o += 3) { pos[o] += dx; prev[o] += dx; pos[o + 2] += dz; prev[o + 2] += dz; }
  }

  stopAxis(x, z) {
    const pos = this.pos, prev = this.prev;
    for (let o = 0; o < this.n * 3; o += 3) { if (x) prev[o] = pos[o]; if (z) prev[o + 2] = pos[o + 2]; }
  }

  at(i, out) { const o = i * 3; return out.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]); }

  // Verlet velocity is the gap to the last position, so moving that back is the kick
  kick(i, dvx, dvy, dvz) {
    const o = i * 3, h = NPC_TICK_S;
    this.prev[o] -= dvx * h; this.prev[o + 1] -= dvy * h; this.prev[o + 2] -= dvz * h;
  }

  nearest(x, y, z) {
    const pos = this.pos;
    let best = 0, bestSq = Infinity;
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      const dx = pos[o] - x, dy = pos[o + 1] - y, dz = pos[o + 2] - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestSq) { bestSq = d2; best = i; }
    }
    return best;
  }

  // Infinity on a miss
  segmentHit(ax, ay, az, dx, dy, dz) {
    if (sphereHit(ax, ay, az, dx, dy, dz, this.boundX, this.boundY, this.boundZ, this.boundR) === Infinity) return Infinity;
    const pos = this.pos, kp = this.kp;
    let best = Infinity;
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      const t = sphereHit(ax, ay, az, dx, dy, dz, pos[o], pos[o + 1], pos[o + 2], this.radii[i] * kp);
      if (t < best) { best = t; this.hitPart = i; }
    }
    return best;
  }
}

function fallLaunch(a) {
  const dv = Math.min(a.downDV, RAGDOLL_MAX_DV) * NPC_TICK_S;
  return [Math.sin(a.downYaw) * dv, Math.cos(a.downYaw) * dv];
}

function placeFromRest(body, rest, shares, world, quat, a, v) {
  const [lx, lz] = fallLaunch(a);
  for (let i = 0; i < rest.length; i++) {
    v.copy(rest[i]).multiplyScalar(body.kp).applyQuaternion(quat).add(world);
    body.place(i, v, lx * shares[i], lz * shares[i]);
  }
}

// Filled by the renderer, by type then sex, for falls and bullet hits
const fallRigs = {};
export const fallRigOf = a => fallRigs[a.type]?.[a.sex];
export let hitReachM = NPC_RADIUS;
// Rig units round the middle that hold every hit shape of a rig in any pose
export const hitReachOf = hits => HIT_POSE_ROOM + Math.max(...hits.flatMap(h => [h.from, h.to].map(p => Math.hypot(...p) + h.r)));
export function registerRigs(type, rigs) {
  fallRigs[type] = rigs;
  const S = NPC_SIZE[type], tallest = Math.max(...[S.male, S.female].map(([mean, sd]) => mean + NPC_SIZE_Z_MAX * sd));
  hitReachM = Math.max(hitReachM, Math.max(rigs.male.hitR, rigs.female.hitR) * tallest / S.rig);
  return rigs;
}
// The top takes the full launch, so a body rolls toward the push
const BOX_RAG_NECK = 11, BOX_RAG_SKULL = 12;
const BOX_RAG_CORE = [0, 1, 2, 3, 4, 5, 6, BOX_RAG_NECK];   // rigid
const BOX_RAG_LINKS = (() => {
  const links = [];
  for (let i = 0; i < BOX_RAG_CORE.length; i++) for (let j = i + 1; j < BOX_RAG_CORE.length; j++) links.push([BOX_RAG_CORE[i], BOX_RAG_CORE[j], 0.5, 0.5]);
  for (let l = 0; l < 4; l++) links.push([3 + l, 7 + l, 0, 1]);   // only the foot moves, so the legs give way under the body
  links.push([BOX_RAG_NECK, BOX_RAG_SKULL, 0, 1]);
  return links;
})();
const BOX_RAG_SHARES = [RAGDOLL_BASE_SHARE, RAGDOLL_BASE_SHARE, RAGDOLL_TOP_SHARE, ...Array(4).fill(RAGDOLL_BASE_SHARE), ...Array(4).fill(0), RAGDOLL_BASE_SHARE, RAGDOLL_BASE_SHARE];
const BOX_RAG_FRAME = [0, 1, 3, 4];   // rear to front, and right to left hip
// Each joint's rest direction in the frame's own axes, side, rear to front, then their cross product
function boxCones(points) {
  const [rear, front, left, right] = BOX_RAG_FRAME.map(i => points[i]);
  const along = front.clone().sub(rear).normalize(), side = left.clone().sub(right).normalize(), third = side.clone().cross(along);
  const cone = (joint, child, deg) => {
    const d = points[child].clone().sub(points[joint]).normalize();
    return [joint, child, -1, d.dot(side), d.dot(along), d.dot(third), deg * Math.PI / 180];
  };
  return [...[0, 1, 2, 3].map(l => cone(3 + l, 7 + l, BOX_RAGDOLL.hipDeg)), cone(BOX_RAG_NECK, BOX_RAG_SKULL, BOX_RAGDOLL.neckDeg)];
}
class Fall {
  constructor(body, massShares) {
    this.body = body; this.massShares = massShares;
    this.owner = null; this.stillS = 0; this.asleep = false;
    this._v = new THREE.Vector3();
  }

  // Runs before each physics step
  steer() { }

  // The bullet stops in the body, so the particle takes all its momentum
  shot(i, kg, vx, vy, vz, bodyKg) {
    const perKg = kg / (this.massShares[i] * bodyKg);
    this.body.kick(i, vx * perKg, vy * perKg, vz * perKg);
    this.asleep = false; this.stillS = 0;
  }

  // Every particle gets the same push, so the body moves whole
  push(dvx, dvy, dvz) {
    for (let i = 0; i < this.body.n; i++) this.body.kick(i, dvx, dvy, dvz);
    this.asleep = false; this.stillS = 0;
  }
}
export class BoxFall extends Fall {
  constructor(rig) {
    // Hips and neck are inside the body, so they are kept small enough not to prop it up partway over
    const inner = rig.footR / 2, radii = [rig.bodyR, rig.bodyR, rig.bodyR, ...Array(4).fill(inner), ...Array(4).fill(rig.footR), inner, rig.skullR];
    super(new VerletBody(radii.length, BOX_RAG_LINKS, radii, [0, 1], [], boxCones(rig.points), BOX_RAG_FRAME), RAGDOLL_MASS_SHARES.box);
    this.body.limp = true;
    this.rig = rig;
    this.rollSide = 1;   // 1 rolls toward the animal's left, -1 toward its right
  }

  start(a, world, quat, kp, ground) {
    this.body.kp = kp;
    placeFromRest(this.body, this.rig.points, BOX_RAG_SHARES, world, quat, a, this._v);
    this.body.begin(kp, ground);
    const across = Math.sin(a.downYaw - a.facingAngle) * a.downDV;
    this.rollSide = Math.abs(across) > 0.1 ? Math.sign(across) : Math.random() < 0.5 ? 1 : -1;
  }

  // Twists the back over sideways, fading to none once the animal lies on its side. The spine takes the opposite push, so it never slides
  steer() {
    const p = this.body.pos, ax = p[3] - p[0], az = p[5] - p[2], flat = Math.hypot(ax, az);
    if (flat < 1e-6) return;
    const midY = (p[1] + p[4]) / 2, backUp = (p[7] - midY) / (this.rig.points[2].y * this.body.kp);   // 1 upright, 0 on its side
    const dv = BOX_RAGDOLL.rollMS2 * NPC_TICK_S * Math.min(1, 4 * Math.abs(backUp)) * this.rollSide / flat;
    this.body.kick(2, az * dv, 0, -ax * dv);
    for (const i of [0, 1]) this.body.kick(i, -az * dv / 2, 0, ax * dv / 2);
  }
}

// Rigid, while limbs bend on one-way hinges
const HUMAN_RAG_CORE = [0, 1, 2, 3, 4, 9, 10];
const HUMAN_RAG_LINKS = (() => {
  const links = [];
  for (let i = 0; i < HUMAN_RAG_CORE.length; i++) for (let j = i + 1; j < HUMAN_RAG_CORE.length; j++) links.push([HUMAN_RAG_CORE[i], HUMAN_RAG_CORE[j], 0.5, 0.5]);
  // The end nearer the torso is heavier
  for (const s of [0, 1]) links.push([3 + s, 5 + s, 0.2, 0.8], [5 + s, 7 + s, 0.5, 0.5], [9 + s, 11 + s, 0.3, 0.7], [11 + s, 13 + s, 0.5, 0.5]);
  return links;
})();
// Loosely NASA's neutral body posture, as estimates to tune rather than measured values
const HUMAN_RAG_JOINTS = {
  elbow: { flexDeg: 145, flexDir: -1, neutralDeg: 80 },
  knee: { flexDeg: 150, flexDir: 1, neutralDeg: 50 },
  shoulder: { forwardDeg: 40, outDeg: 25, coneDeg: 130 },   // from hanging down
  hip: { forwardDeg: 40, outDeg: 8, coneDeg: 70 }
};
// Under this axis share a hinge keeps its last good axis
const HUMAN_RAG_HINGE_MIN_AXIS = 0.1;
const RAD_PER_DEG = Math.PI / 180;
const hingeRange = ({ flexDeg, flexDir, neutralDeg }) => {
  const flex = flexDir * flexDeg * RAD_PER_DEG;
  return [Math.min(0, flex), Math.max(0, flex), flexDir * neutralDeg * RAD_PER_DEG];
};
// `out` is the side, +1 or -1
const coneRange = ({ forwardDeg, outDeg, coneDeg }, out) => {
  const x = out * Math.tan(outDeg * RAD_PER_DEG), z = Math.tan(forwardDeg * RAD_PER_DEG), l = Math.sqrt(x * x + 1 + z * z);
  return [x / l, -1 / l, z / l, coneDeg * RAD_PER_DEG];
};
const HUMAN_RAG_HINGES = (() => {
  const elbow = hingeRange(HUMAN_RAG_JOINTS.elbow), knee = hingeRange(HUMAN_RAG_JOINTS.knee), hinges = [];
  for (const s of [0, 1]) hinges.push([3 + s, 5 + s, 7 + s, 3, 4, ...elbow], [9 + s, 11 + s, 13 + s, 9, 10, ...knee]);
  return hinges;
})();
// [joint, child, carried], so a hand or foot turns with its limb
const HUMAN_RAG_CONES = (() => {
  const cones = [];
  for (const s of [0, 1]) {
    const out = s === 0 ? 1 : -1;
    cones.push([3 + s, 5 + s, 7 + s, ...coneRange(HUMAN_RAG_JOINTS.shoulder, out)], [9 + s, 11 + s, 13 + s, ...coneRange(HUMAN_RAG_JOINTS.hip, out)]);
  }
  return cones;
})();
const HUMAN_RAG_FRAME = [0, 1, 3, 4];
// Rig units
const HUMAN_RAG_RADII = [2.3, 2.3, 1.9, 1.5, 1.5, 0.9, 0.9, 0.6, 0.6, 1.8, 1.8, 1.2, 1.2, 0.9, 0.9];
// The upper body leads, so it topples toward the push. Limbs are 0 here because humanLaunchShares sets them
const HUMAN_RAG_SHARES = [RAGDOLL_BASE_SHARE, RAGDOLL_TOP_SHARE, RAGDOLL_TOP_SHARE, RAGDOLL_TOP_SHARE, RAGDOLL_TOP_SHARE,
  0, 0, 0, 0, RAGDOLL_BASE_SHARE, RAGDOLL_BASE_SHARE, 0, 0, 0, 0];
// Arms go with the push and legs against it, at random strength
function humanLaunchShares(out) {
  out.set(HUMAN_RAG_SHARES);
  for (const s of [0, 1]) {
    const arm = RAGDOLL_ARM_SWING * (1 + RAGDOLL_SWING_SPREAD * (2 * Math.random() - 1));
    const leg = RAGDOLL_LEG_SWING * (1 + RAGDOLL_SWING_SPREAD * (2 * Math.random() - 1));
    out[5 + s] = RAGDOLL_TOP_SHARE + arm / 2; out[7 + s] = RAGDOLL_TOP_SHARE + arm;
    out[11 + s] = -leg / 2; out[13 + s] = -leg;
  }
  return out;
}
function humanRagRest(shape) {
  const R = HUMAN_RIG, at = R.at;
  const arm = (s, y) => new THREE.Vector3(s * R.armXAt(y) * shape.shoulder, y, 0);
  const leg = (s, y) => new THREE.Vector3(s * R.legXAt(y) * shape.hip, y, 0);
  return [new THREE.Vector3(0, R.hip, 0), new THREE.Vector3(0, at(0.84), 0), new THREE.Vector3(0, at(0.94), 0),
    arm(1, R.shoulder), arm(-1, R.shoulder), arm(1, R.elbow), arm(-1, R.elbow), arm(1, at(0.44)), arm(-1, at(0.44)),
    leg(1, R.hip), leg(-1, R.hip), leg(1, R.knee), leg(-1, R.knee), leg(1, R.ankle), leg(-1, R.ankle)];
}
export class HumanFall extends Fall {
  constructor() {
    super(new VerletBody(15, HUMAN_RAG_LINKS, HUMAN_RAG_RADII, [0, 1], HUMAN_RAG_HINGES, HUMAN_RAG_CONES, HUMAN_RAG_FRAME), RAGDOLL_MASS_SHARES.human);
    this.rest = null;
    this.lieReach = 0;
    this.shares = new Float64Array(HUMAN_RAG_SHARES.length);
  }

  start(a, world, quat, kp, ground) {
    this.rest = humanRagRest(a.look.shape);
    this.body.kp = kp;
    const an = this.body.anchors;
    this.lieReach = an.reduce((sum, i) => sum + this.rest[i].y - HUMAN_RIG.foot, 0) / an.length * kp;
    placeFromRest(this.body, this.rest, humanLaunchShares(this.shares), world, quat, a, this._v);
    this.body.begin(kp, ground);
  }
}

export function sphereHit(ax, ay, az, dx, dy, dz, cx, cy, cz, r) {
  const fx = ax - cx, fy = ay - cy, fz = az - cz, c = fx * fx + fy * fy + fz * fz - r * r;
  if (c <= 0) return 0;
  const a2 = dx * dx + dy * dy + dz * dz, b = fx * dx + fy * dy + fz * dz, disc = b * b - a2 * c;
  if (a2 < 1e-12 || b >= 0 || disc < 0) return Infinity;   // no length, heading away or passing wide
  const t = (-b - Math.sqrt(disc)) / a2;
  return t <= 1 ? t : Infinity;
}
