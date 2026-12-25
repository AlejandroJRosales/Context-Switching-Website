// Reads the player and game only through renderInputs, so drawing never imports 8b or later
import * as THREE from 'three';
import {
  renderer, camera
} from './3-gfx.js';

// Filled by 8j-player-step.js at load
export const renderInputs = {
  player: null,
  casters: () => [],         // non-animal meshes whose moves redraw shadows
  survivor: () => false,     // true makes the sky ignore Observer presets
  pointerTaken: id => false, // true when the touch stick or look owns this pointer
  locked: () => false,
  globalView: () => false
};

export const npcFrustum = new THREE.Frustum();
const _npcVP = new THREE.Matrix4();
const _npcSphere = new THREE.Sphere();

export function updateNpcFrustum() {
  camera.updateMatrixWorld();
  if (renderer.xr.isPresenting) return;
  _npcVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  npcFrustum.setFromProjectionMatrix(_npcVP);
}

export function npcOnScreen(x, y, z, r) {
  if (renderer.xr.isPresenting) return true;
  _npcSphere.center.set(x, y, z);
  _npcSphere.radius = r;
  return npcFrustum.intersectsSphere(_npcSphere);
}

const geometryViews = new WeakMap();
export function geometryView(geo, slot) {
  let views = geometryViews.get(geo);
  if (!views) geometryViews.set(geo, views = []);
  if (views[slot]) return views[slot];
  const g = new THREE.BufferGeometry();
  g.setIndex(geo.index);
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  for (const gr of geo.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.setDrawRange(geo.drawRange.start, geo.drawRange.count);
  return views[slot] = g;
}
