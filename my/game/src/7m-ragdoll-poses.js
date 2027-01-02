import * as THREE from 'three';
import {
  NPC_GETUP_S
} from './1-config.js';
import {
  FIST_FALL_BLEND_S
} from './1h-fist-fight.js';
import {
  clamp01, smooth01
} from './2-core.js';
import {
  HUMAN_RAG_BONES, HUMAN_RAG_TEXELS
} from './7l-figure-materials.js';

// Over the hold's last NPC_GETUP_S
export const ragdollRise = (a, now) => smooth01(clamp01(1 - (a.downUntil - now) / NPC_GETUP_S));

// A person also eases out of the pose they were hit in, from when the fist arrives if it was a punch
export function humanRagdollStand(a, now) {
  const from = Math.max(a.downAt, a.fist.struckAt);
  return Math.max(ragdollRise(a, now), 1 - smooth01(clamp01((now - from) / FIST_FALL_BLEND_S)));
}

export class BoxRagdollPose {
  constructor() {
    this._c = new THREE.Vector3(); this._x = new THREE.Vector3(); this._y = new THREE.Vector3(); this._z = new THREE.Vector3();
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion();
    this._sp = new THREE.Vector3(); this._sq = new THREE.Quaternion(); this._ss = new THREE.Vector3(); this._scale = new THREE.Vector3();
    this._n = new THREE.Vector3(); this._tq = new THREE.Quaternion(); this._hq = new THREE.Quaternion();
  }

  frame(body) {
    const c = this._c, y = this._y, z = this._z;
    body.at(0, this._v); body.at(1, this._w);
    c.addVectors(this._v, this._w).multiplyScalar(0.5);
    z.subVectors(this._w, this._v).normalize();
    body.at(2, y).sub(c);
    y.addScaledVector(z, -y.dot(z)).normalize();
    this._x.crossVectors(y, z);
  }

  pose(fall, rig, im, torsoSlot, legSlot, legNames, toStand) {
    const body = fall.body, kp = body.kp;
    this.frame(body);
    this._m.makeBasis(this._x, this._y, this._z);
    const bodyQ = this._q.setFromRotationMatrix(this._m), [neck, skull] = rig.points.slice(-2);
    this.write(im.body, torsoSlot, this._c, bodyQ, toStand, kp);
    // The head turns from its rest line on the body to where the skull hangs
    const neckAt = body.at(11, this._w), rest = this._n.subVectors(skull, neck).applyQuaternion(this._tq.setFromRotationMatrix(this._m.makeBasis(this._x, this._y, this._z))).normalize();
    const headQ = this._hq.setFromUnitVectors(rest, body.at(12, this._v).sub(neckAt).normalize()).multiply(this._tq);
    this.write(im.head, torsoSlot, neckAt, headQ, toStand, kp);
    for (let l = 0; l < 4; l++) {
      const hip = body.at(3 + l, this._w), dir = body.at(7 + l, this._v).sub(hip).normalize();
      const legQ = this._q.setFromUnitVectors(RAG_DOWN, dir);
      this.write(im[legNames[l]], legSlot, hip.addScaledVector(dir, rig.limbHalf * kp), legQ, toStand, kp);
    }
  }

  write(mesh, i, p, q, toStand, kp) {
    const m = this._m;
    if (toStand > 0) {
      mesh.getMatrixAt(i, m);
      m.decompose(this._sp, this._sq, this._ss);
      p = this._sp.lerp(p, 1 - toStand);
      q = this._sq.slerp(q, 1 - toStand);
    }
    m.compose(p, q, this._scale.setScalar(kp));
    mesh.setMatrixAt(i, m);
  }
}
const RAG_DOWN = new THREE.Vector3(0, -1, 0);

export class HumanRagdollPose {
  constructor() {
    this.local = Array.from({ length: 15 }, () => new THREE.Vector3());   // rig units
    this._v = new THREE.Vector3(); this._d = new THREE.Vector3(); this._r = new THREE.Vector3();
    this._x = new THREE.Vector3(); this._y = new THREE.Vector3(); this._z = new THREE.Vector3();
    this._m = new THREE.Matrix4(); this._torso = new THREE.Quaternion(); this._inv = new THREE.Quaternion();
    this._q = new THREE.Quaternion(); this._limb = new THREE.Quaternion(); this._t = new THREE.Vector3();
  }

  // Rotation then translation, so a point p lands at R p + t
  pose(fall, row, data, ox, oy, oz, facing) {
    const b = fall.body, rest = fall.rest, kp = b.kp, cy = Math.cos(facing), sy = Math.sin(facing), L = this.local;
    // Bones are in rig units, so undo the facing turn and scale
    for (let i = 0; i < 15; i++) {
      const w = b.at(i, this._v), dx = (w.x - ox) / kp, dy = (w.y - oy) / kp, dz = (w.z - oz) / kp;
      L[i].set(dx * cy - dz * sy, dy, dz * cy + dx * sy);
    }
    // y runs pelvis to chest, x right to left shoulder, z forward
    const y = this._y.subVectors(L[1], L[0]).normalize();
    const x = this._x.subVectors(L[3], L[4]);
    x.addScaledVector(y, -x.dot(y)).normalize();
    const z = this._z.crossVectors(x, y);
    this._m.makeBasis(x, y, z);
    const torso = this._torso.setFromRotationMatrix(this._m), inv = this._inv.copy(torso).invert();
    let o = row * HUMAN_RAG_TEXELS * 4;
    for (let k = 0; k < HUMAN_RAG_BONES.length; k++, o += 8) {
      const [j, c] = HUMAN_RAG_BONES[k], q = this._q.copy(torso);
      if (k >= 2) {
        const restDir = this._r.subVectors(rest[c], rest[j]).normalize();
        const nowDir = this._d.subVectors(L[c], L[j]).applyQuaternion(inv).normalize();
        q.multiply(this._limb.setFromUnitVectors(restDir, nowDir));
      }
      const t = this._t.copy(rest[j]).applyQuaternion(q).negate().add(L[j]);
      data[o] = q.x; data[o + 1] = q.y; data[o + 2] = q.z; data[o + 3] = q.w;
      data[o + 4] = t.x; data[o + 5] = t.y; data[o + 6] = t.z; data[o + 7] = 0;
    }
  }
}
