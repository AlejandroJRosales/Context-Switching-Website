// Textures made from plain arrays. It needs no GPU, so the models that run without one can use it
import * as THREE from 'three';

// Smoothed near and far. `tiles` true repeats the picture, and false holds its edge
export function smoothTexture(data, width, height, { tiles = false, anisotropy = 1 } = {}) {
  const t = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  if (tiles) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}
