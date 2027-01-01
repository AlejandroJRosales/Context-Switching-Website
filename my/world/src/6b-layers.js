// Every mesh a world adds, so the next world can clear them
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  invalidate
} from './2-core.js';
import {
  scene
} from './3-gfx.js';

export const layers = [];

export function clearLayers() {
  invalidate();
  for (const m of layers) {
    scene.remove(m);
    // Instance buffers live on the mesh, and three frees them only on mesh dispose
    if (m.isInstancedMesh) m.dispose();
    if (m.geometry) m.geometry.dispose();
    if (m.material) {
      if (m.material.map) m.material.map.dispose();
      if (m.material.normalMap) m.material.normalMap.dispose();
      if (m.material.clearcoatNormalMap) m.material.clearcoatNormalMap.dispose();
      m.material.dispose();   // chunks share one material, and disposing it again is a no-op
    }
  }
  layers.length = 0;
}

export function addLayer(geoms, material) {
  if (!geoms.length) return null;
  let merged;
  try {
    merged = mergeGeometries(geoms, false);
  } catch (e) {
    merged = null;
  }
  for (const g of geoms) g.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, material);
  scene.add(mesh);
  layers.push(mesh);
  invalidate();
  return mesh;
}

export function litMaterial(bias) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (bias) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -bias;
    m.polygonOffsetUnits = -bias;
  }
  return m;
}

const wildLayers = [];

export function addWildLayer(obj) {
  scene.add(obj);
  wildLayers.push(obj);
  invalidate();
  return obj;
}

export function clearWildLayers() {
  const mats = new Set();
  for (const o of wildLayers) {
    scene.remove(o);
    o.traverse(n => {
      if (n.isInstancedMesh) n.dispose();
      if (n.geometry) n.geometry.dispose();
      if (n.material) mats.add(n.material);
    });
  }
  for (const m of mats) m.dispose();
  wildLayers.length = 0;
  invalidate();
}
