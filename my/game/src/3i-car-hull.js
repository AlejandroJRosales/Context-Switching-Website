import * as THREE from 'three';
import {
  parkedCarGeometry
} from './3c-car-model.js';

// What bullets hit on a car, made from the drawn triangles so the two cannot drift apart

const TRI_STRIDE = 9;   // three corners
const _from = new THREE.Vector3(), _dir = new THREE.Vector3();

// Shared by every car of a shape, in the car's own frame
class HullTriangles {
  constructor(geometry) {
    const P = geometry.attributes.position, index = geometry.index;
    this.corners = new Float32Array(index.count * 3);
    for (let i = 0; i < index.count; i++) {
      const v = index.getX(i);
      this.corners.set([P.getX(v), P.getY(v), P.getZ(v)], i * 3);
    }
    this.box = new THREE.Box3().setFromBufferAttribute(P);
  }

  missesBox(p, d) {
    let t0 = 0, t1 = 1;
    for (const axis of ['x', 'y', 'z']) {
      const lo = this.box.min[axis] - p[axis], hi = this.box.max[axis] - p[axis];
      if (d[axis] === 0) { if (lo > 0 || hi < 0) return true; continue; }
      const u = lo / d[axis], v = hi / d[axis];
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
      if (t0 > t1) return true;
    }
    return false;
  }

  // Moller-Trumbore against both faces, with Infinity on a miss
  segmentHit(p, d) {
    if (this.missesBox(p, d)) return Infinity;
    const C = this.corners;
    let best = Infinity;
    for (let o = 0; o < C.length; o += TRI_STRIDE) {
      const ax = C[o], ay = C[o + 1], az = C[o + 2];
      const ux = C[o + 3] - ax, uy = C[o + 4] - ay, uz = C[o + 5] - az;
      const vx = C[o + 6] - ax, vy = C[o + 7] - ay, vz = C[o + 8] - az;
      const hx = d.y * vz - d.z * vy, hy = d.z * vx - d.x * vz, hz = d.x * vy - d.y * vx;
      const det = ux * hx + uy * hy + uz * hz;
      if (det === 0) continue;   // parallel to the triangle
      const sx = p.x - ax, sy = p.y - ay, sz = p.z - az;
      const a = (sx * hx + sy * hy + sz * hz) / det;
      if (a < 0 || a > 1) continue;
      const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
      const b = (d.x * qx + d.y * qy + d.z * qz) / det;
      if (b < 0 || a + b > 1) continue;
      const t = (vx * qx + vy * qy + vz * qz) / det;
      if (t >= 0 && t <= 1 && t < best) best = t;
    }
    return best;
  }
}

const trianglesOf = new Map();   // by car shape

export class CarHull {
  constructor(shape) {
    if (!trianglesOf.has(shape)) trianglesOf.set(shape, new HullTriangles(parkedCarGeometry(shape)));
    this.triangles = trianglesOf.get(shape);
    this.toCar = new THREE.Matrix4();
  }

  // `matrix` is the one the car is drawn with
  place(matrix) { this.toCar.copy(matrix).invert(); return this; }

  // The share of the way along the segment, or Infinity on a miss
  segmentHit(ax, ay, az, dx, dy, dz) {
    _from.set(ax, ay, az).applyMatrix4(this.toCar);
    _dir.set(ax + dx, ay + dy, az + dz).applyMatrix4(this.toCar).sub(_from);
    return this.triangles.segmentHit(_from, _dir);
  }
}
