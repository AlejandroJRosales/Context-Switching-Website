import * as THREE from 'three';
import {
  BULLET_MAX, TRACER_M, TRACER_COLOR
} from './1-config.js';
import {
  scene
} from './3-gfx.js';

class TracerRenderer {
  constructor() {
    this.positions = new Float32Array(BULLET_MAX * 2 * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setDrawRange(0, 0);
    this.lines = new THREE.LineSegments(this.geo, new THREE.LineBasicMaterial({ color: TRACER_COLOR, transparent: true, opacity: 0.8 }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  update(bullets) {
    const n = Math.min(bullets.length, BULLET_MAX), P = this.positions;
    for (let i = 0; i < n; i++) {
      const b = bullets[i], back = TRACER_M / (Math.hypot(b.vx, b.vy, b.vz) || 1);   // seconds of flight the streak spans
      const o = i * 6;
      P[o] = b.x - b.vx * back; P[o + 1] = b.y - b.vy * back; P[o + 2] = b.z - b.vz * back;
      P[o + 3] = b.x; P[o + 4] = b.y; P[o + 5] = b.z;
    }
    const attr = this.geo.attributes.position;
    if (n > 0) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * 6); attr.needsUpdate = true; }
    this.geo.setDrawRange(0, n * 2);
    this.lines.visible = n > 0;
  }
}
export const tracers = new TracerRenderer();
