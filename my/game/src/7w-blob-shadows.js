import * as THREE from 'three';
import {
  NPC_UNIT, NPC_TYPES, NPC_BODY_R, BLOB_DIST, BLOB_MAX, BLOB_OPACITY, BLOB_FULL_SUN, BLOB_LIFT, BLOB_SPREAD, DETAIL,
  SUN_POWER_MAX
} from './1-config.js';
import {
  scene, viewPos, sun, perf, radialAlphaCanvas, LIGHT_UNIT
} from './3-gfx.js';
import {
  providers
} from './4-provider.js';
import {
  updateNpcFrustum, npcOnScreen
} from './7h-view-frustum.js';
import {
  animalRenderer
} from './7n-animal-renderer.js';
import {
  graphics
} from './7u-graphics.js';

class BlobShadows {
  constructor() {
    const tex = new THREE.CanvasTexture(radialAlphaCanvas(64, [[0, 1], [0.55, 0.7], [1, 0]]));
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000, map: tex, transparent: true, depthWrite: false, opacity: BLOB_OPACITY,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, BLOB_MAX);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    // Its own mesh, so it follows every frame
    this.playerMesh = new THREE.Mesh(geo, this.material);
    this.playerMesh.matrixAutoUpdate = false;
    this.playerMesh.visible = false;
    this.playerMesh.frustumCulled = false;
    scene.add(this.playerMesh);
    // x across, z along
    this.foot = {};
    for (const type of NPC_TYPES) {
      const footOf = sex => { const bb = animalRenderer.restBox(type, sex); return { x: bb.max.x - bb.min.x, z: bb.max.z - bb.min.z }; };
      this.foot[type] = { male: footOf('male'), female: footOf('female') };
    }
    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._y = new THREE.Vector3(0, 1, 0);
  }

  hide() {
    perf.instances(this.mesh, 0);
    this.hidePlayer();
  }

  hidePlayer() {
    this.playerMesh.visible = false;
  }

  applyLight() {
    // On High and Ultra only, a floor share stays with no sun (overcast, night)
    const sunShare = Math.min(1, sun.intensity / (BLOB_FULL_SUN * SUN_POWER_MAX * LIGHT_UNIT));
    const light = providers.active ? (graphics.highOrUltra ? Math.max(sunShare, DETAIL.blobFloor) : sunShare) : 0;
    this.material.opacity = BLOB_OPACITY * light;
    return light;
  }

  compose(x, feetY, z, facing, foot, kp) {
    const k = kp * BLOB_SPREAD;
    this._p.set(x, feetY + BLOB_LIFT, z);
    this._q.setFromAxisAngle(this._y, facing);
    this._s.set(foot.x * k, 1, foot.z * k);
    this._m.compose(this._p, this._q, this._s);
  }

  placePlayer(x, feetY, z, facing, kp) {
    if (this.applyLight() <= 0) { this.hidePlayer(); return; }
    this.compose(x, feetY, z, facing, this.foot.human.male, kp);   // one body mesh serves every person
    this.playerMesh.matrix.copy(this._m);
    this.playerMesh.matrixWorldNeedsUpdate = true;
    this.playerMesh.visible = true;
  }

  update(animals) {
    if (this.applyLight() <= 0) { this.hide(); return; }
    updateNpcFrustum();
    const mesh = this.mesh;
    const cx = viewPos.x, cy = viewPos.y, cz = viewPos.z, d2 = BLOB_DIST * BLOB_DIST;
    let n = 0;
    for (const a of animals) {
      if (n >= BLOB_MAX) break;
      if (!a.alive || a.submerged || a.floating) continue;
      const ex = a.position.x - cx, ey = a.position.y - cy, ez = a.position.z - cz;
      if (ex * ex + ey * ey + ez * ez > d2) continue;
      const hs = a.heightScale;
      if (!npcOnScreen(a.position.x, a.position.y, a.position.z, NPC_BODY_R * hs)) continue;
      const kp = a.rigScale();
      this.compose(a.position.x, a.position.y - a.footLift() * NPC_UNIT, a.position.z, a.facingAngle, this.foot[a.type][a.sex], kp);
      mesh.setMatrixAt(n++, this._m);
    }
    perf.instances(mesh, n);
  }
}
export const blobShadows = new BlobShadows();
