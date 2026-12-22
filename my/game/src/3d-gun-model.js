// The Glock and its magazine as drawn, for the player and for armed people
import * as THREE from 'three';
import {
  GUN_MODEL, GUN_MAG
} from './1-config.js';
import {
  PaintedParts, paintedMaterial, edgedBox, between
} from './3b-painted-parts.js';

const GRAIN = { grain: [140, 140, 140], mottle: 0.2 };   // cells per metre, so the mottling is finger sized
const _euler = new THREE.Euler();
const placed = (x, y, z, rake = 0) => new THREE.Matrix4().makeRotationFromEuler(_euler.set(rake, 0, 0)).setPosition(x, y, z);

function paintedMesh(parts) {
  const mesh = new THREE.Mesh(parts.geometry(), paintedMaterial());
  mesh.castShadow = true;
  mesh.visible = false;
  return mesh;
}

// Where the magazine's base sits when seated, and the way it drops
export const gunMagWell = (() => {
  const [, h, , x, y, z, rake] = GUN_MODEL.grip, turn = new THREE.Euler(rake, 0, 0);
  return {
    at: new THREE.Vector3(0, -h / 2, 0).applyEuler(turn).add(new THREE.Vector3(x, y, z)),
    down: new THREE.Vector3(0, -1, 0).applyEuler(turn)
  };
})();

// `full` true is the player's gun, seen up close, and false is the light one that armed people hold
export function buildGunMesh(full = true) {
  const M = GUN_MODEL, parts = new PaintedParts();
  const block = ([w, h, d, x, y, z, rake], bevel, color, look = GRAIN) => parts.add(edgedBox(full, w, h, d, bevel), color, { matrix: placed(x, y, z, rake), ...look });
  const small = ([w, h, d, x, y, z, rake = 0], color) => parts.add(new THREE.BoxGeometry(w, h, d), color, { matrix: placed(x, y, z, rake), ...GRAIN });
  const strip = (path, width, depth, color) => {
    for (let i = 0; i + 1 < path.length; i++) {
      const from = [0, ...path[i]], to = [0, ...path[i + 1]], len = Math.hypot(to[1] - from[1], to[2] - from[2]);
      parts.add(edgedBox(full, width, len + depth * 0.7, depth, depth * 0.3), color, { matrix: between(from, to), ...GRAIN });
    }
  };
  block(M.grip, 0.009, M.frameColor);
  block(M.slide, 0.005, M.slideColor);
  block(M.frame, 0.004, M.frameColor);
  strip(M.guard, 0.011, 0.005, M.frameColor);
  small(M.frontSight, M.darkColor);
  for (const post of M.rearSights) small(post, M.darkColor);

  // The barrel's mouth, set in the slide's front
  const [slideW, slideH, slideD, , slideY, slideZ] = M.slide, front = slideZ + slideD / 2;
  const mouth = (radius, y, reach, color) => {
    const g = new THREE.CylinderGeometry(radius, radius, 0.006, full ? 12 : 6);
    g.rotateX(Math.PI / 2);
    parts.add(g, color, { matrix: placed(0, y, front - 0.003 + reach), ...GRAIN });
  };
  mouth(0.0068, slideY + 0.004, 0.002, M.steelColor);
  mouth(0.0045, slideY + 0.004, 0.0023, M.darkColor);
  if (!full) return paintedMesh(parts);

  mouth(0.0035, slideY - 0.0095, 0.0004, M.darkColor);
  strip(M.trigger, 0.007, 0.0045, M.panelColor);
  // Grip panels and the magazine's base, turned with the grip
  const [gripW, gripH, gripD, , , , rake] = M.grip;
  const onGrip = (w, h, d, y, z, bevel, color, look) => parts.add(edgedBox(true, w, h, d, bevel), color, { matrix: placed(0, 0, 0, rake).multiply(placed(0, y, z)), ...GRAIN, ...look });
  onGrip(gripW + 0.0012, gripH * 0.6, gripD * 0.62, -0.006, 0, 0.004, M.panelColor, { grain: [600, 600, 600], mottle: 0.45 });
  onGrip(...GUN_MAG.base, -gripH / 2 - 0.002, 0, 0.003, M.panelColor);
  // Grooves at the back of the slide, the chamber in its port, and the slide lock
  for (let i = 0; i < 6; i++) small([slideW + 0.0006, slideH * 0.68, 0.0016, 0, slideY - 0.001, slideZ - slideD / 2 + 0.01 + i * 0.0045], M.darkColor);
  small([0.0135, 0.0125, 0.031, -0.0067, slideY + 0.0102, 0.052], M.steelColor);
  small([slideW + 0.001, 0.003, 0.02, 0, M.frame[4] + 0.005, 0.02], M.panelColor);
  // White dots on the faces toward the shooter
  const dot = ([, , d, x, y, z], size) => small([size, size, 0.0004, x, y, z - d / 2], M.dotColor);
  dot(M.frontSight, 0.0022);
  for (const post of M.rearSights) dot(post, 0.002);
  return paintedMesh(parts);
}

// The origin is the base, so it is seated when its base sits one length below the well
export function buildMagMesh() {
  const [w, h, d] = GUN_MAG.size, [baseW, baseH, baseD] = GUN_MAG.base, rake = GUN_MODEL.grip[6], parts = new PaintedParts();
  const add = (size, y, bevel, color) => parts.add(edgedBox(true, ...size, bevel), color, { matrix: placed(0, 0, 0, rake).multiply(placed(0, y, 0)), ...GRAIN });
  add([w, h, d], h / 2, 0.004, GUN_MODEL.slideColor);
  add([baseW, baseH, baseD], baseH / 2, 0.003, GUN_MODEL.panelColor);
  return paintedMesh(parts);
}
