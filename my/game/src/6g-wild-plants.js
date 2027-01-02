import * as THREE from 'three';
import {
  NPC_UNIT, CONFIG, WILD_LOOK, TREE_TEXTURES, TREES_BY_LEVEL, TREE_NEAR_STEP
} from './1-config.js';
import {
  bounds, invalidate, glslNumberFormat
} from './2-core.js';
import {
  treeOcclusion
} from './2b-tree-occlusion.js';
import {
  scene, perf, castStaticShadow
} from './3-gfx.js';
import {
  treeModel
} from './3f-tree-models.js';
import {
  groundLook
} from './6d-ground-look.js';

export function poleSolid(x, z, r, base, top) {
  const pts = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
  return { pts, ...bounds(pts), base: base - 0.05, top, tags: null };
}

class PebbleRenderer {
  constructor() {
    this.MAX_INSTANCES = 4000;
    this.GEOMETRIES = [
      new THREE.SphereGeometry(1, 6, 4),
      new THREE.SphereGeometry(1, 8, 5),
      new THREE.SphereGeometry(1, 10, 6)
    ];
    this.MATERIALS = [
      new THREE.MeshStandardMaterial({ color: 0x888070, roughness: 0.95, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x706858, roughness: 0.92, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x5a5248, roughness: 0.90, metalness: 0.05 })
    ];
    this.data = [];
    this.meshes = null;

    this._pos = new THREE.Vector3();
    this._pquat = new THREE.Quaternion();
    this._pscale = new THREE.Vector3();
    this._pmat4 = new THREE.Matrix4();
    this._paxis = new THREE.Vector3(0, 1, 0);
  }

  init() {
    this.dispose();
    this.meshes = this.GEOMETRIES.map((geo, i) => {
      const mesh = new THREE.InstancedMesh(geo, this.MATERIALS[i], this.MAX_INSTANCES);
      castStaticShadow(mesh).receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
  }

  reset() { this.dispose(); }
  dispose() {
    if (!this.meshes) return;
    for (const mesh of this.meshes) { scene.remove(mesh); mesh.dispose(); }
    this.meshes = null;
    this.data = [];
  }

  place(pick, heightAt) {
    this.data = [];
    const count = Math.floor(60 * Math.log1p(CONFIG.scale));
    for (let i = 0; i < count && this.data.length < this.MAX_INSTANCES; i++) {
      const c = pick();
      if (!c) continue;
      const [cx, cz] = c;
      const clusterSize = Math.random() < 0.6 ? Math.floor(Math.random() * 4) + 2 : 1;
      for (let j = 0; j < clusterSize && this.data.length < this.MAX_INSTANCES; j++) {
        const spread = clusterSize > 1 ? 30 * NPC_UNIT : 0;
        const px = cx + (Math.random() - 0.5) * spread;
        const pz = cz + (Math.random() - 0.5) * spread;
        const radius = (2 + Math.random() * 10) * NPC_UNIT;
        const squashY = 0.5 + Math.random() * 0.5;
        const rotY = Math.random() * Math.PI * 2;
        this.data.push({ x: px, z: pz, radius, squashY, rotY });
      }
    }
    this.update(heightAt);
  }

  update(heightAt) {
    if (!this.meshes) return;
    const counts = [0, 0, 0];
    for (const p of this.data) {
      const tier = p.radius < 5 * NPC_UNIT ? 0 : p.radius < 9 * NPC_UNIT ? 1 : 2;
      const idx = counts[tier];
      const groundY = heightAt(p.x, p.z);
      this._pos.set(p.x, groundY + p.radius * p.squashY * 0.5, p.z);
      this._pquat.setFromAxisAngle(this._paxis, p.rotY);
      this._pscale.set(p.radius, p.radius * p.squashY, p.radius);
      this._pmat4.compose(this._pos, this._pquat, this._pscale);
      this.meshes[tier].setMatrixAt(idx, this._pmat4);
      counts[tier]++;
    }
    for (let i = 0; i < 3; i++) perf.instances(this.meshes[i], counts[i]);
    invalidate();
  }
}
export const pebbles = new PebbleRenderer();
const glslNumber = glslNumberFormat(4);

// Shared by the wild pines and the city's trees, so both shade alike.
// Near trees draw their model, and far ones a picture of it on a card that faces the camera
const treeLook = {
  nearest: { value: new THREE.Vector4() },   // the centre and radius inside which trees are near

  placing: `attribute vec4 aTreeBase;   // the foot, and the tint
attribute vec3 aTreeSize;   // crown radius, height and turn
uniform vec3 uSunShadeSun;
// Metres toward the sun until a point is out of its own crown, where it reads what else shades the tree
float treeExit(vec3 fromCentre) {
  vec3 r = vec3(1.25, 0.55, 1.25) * aTreeSize.xyx, q = fromCentre / r, s = uSunShadeSun / r;
  float a = dot(s, s), b = dot(q, s), c = dot(q, q) - 1.0;
  return max(0.0, (sqrt(max(0.0, b * b - a * c)) - b) / a);
}
`,

  near() {
    return {
      attributes: `attribute float aPart, aShade;
vec3 treeTurned(vec3 v) {
  float c = cos(aTreeSize.z), s = sin(aTreeSize.z);
  return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
}
`,
      varyings: 'varying vec2 vTreeUv;\nvarying float vTreePart, vTreeShade, vTreeTint, vTreeRise;\n',
      normal: 'objectNormal = treeTurned(objectNormal);',
      place: `transformed = treeTurned(position * aTreeSize.xyx);
  vec3 treeLit = aTreeBase.xyz + transformed;
  // Wood sits under the crown, so only leaves step out of it
  treeLit += uSunShadeSun * aPart * treeExit(transformed - vec3(0.0, 0.5 * aTreeSize.y, 0.0));
  transformed += aTreeBase.xyz;
  vTreeUv = uv; vTreePart = aPart; vTreeShade = aShade; vTreeRise = position.y;`,
      sample: `vec4 treeTexel = texture2D(uTreeMap, vTreeUv);
  if (vTreePart > 0.5 && treeTexel.a < ${glslNumber(TREE_TEXTURES.leafCut)}) discard;
  float treeLeaf = vTreePart, treeShade = vTreeShade * mix(1.0, treeTexel.r, vTreePart);`,
      // Undoes the flip on back faces, since a leaf's normal is its crown's
      shadeNormal: 'normal = normalize(vNormal);'
    };
  },

  far(box, rows) {
    const views = glslNumber(TREE_TEXTURES.farViews), lastView = glslNumber(TREE_TEXTURES.farViews - 1), quarterTurn = glslNumber(Math.PI / 2);
    return {
      attributes: 'attribute float aTreeRow;\nuniform vec4 uTreesNear;\n',
      varyings: 'varying vec2 vTreeUv;\nvarying float vTreeTint, vTreeRise;\nvarying vec3 vTreeRight, vTreeUp;\n',
      normal: 'objectNormal = vec3(0.0, 1.0, 0.0);',
      place: `vec3 treeCentre = aTreeBase.xyz + vec3(0.0, 0.5 * aTreeSize.y, 0.0);
  vec3 treeToEye = cameraPosition - treeCentre;
  treeToEye.y = max(treeToEye.y, 0.0);   // no picture is from below
  treeToEye = normalize(treeToEye);
  vTreeRight = normalize(vec3(treeToEye.z + 0.00001, 0.0, -treeToEye.x));
  vTreeUp = cross(treeToEye, vTreeRight);
  float treeView = floor(asin(min(treeToEye.y, 1.0)) / ${quarterTurn} * ${lastView} + 0.5);
  float treePitch = treeView / ${lastView} * ${quarterTurn};
  vec2 treeScale = aTreeSize.xy / vec2(${glslNumber(box.radius)}, ${glslNumber(box.height)});
  vec2 treeHalf = ${glslNumber(box.half)} * vec2(treeScale.x, mix(treeScale.y, treeScale.x, sin(treePitch)));
  transformed = treeCentre + vTreeRight * position.x * treeHalf.x + vTreeUp * position.y * treeHalf.y;
  // A near tree's card shrinks to nothing, since its model is drawn
  if (distance(aTreeBase.xyz, uTreesNear.xyz) < uTreesNear.w) transformed = treeCentre;
  vec3 treeLit = treeCentre + uSunShadeSun * treeExit(vec3(0.0));
  vTreeUv = (vec2(treeView, aTreeRow) + 0.5 * position.xy + 0.5) / vec2(${views}, ${glslNumber(rows)});
  vTreeRise = clamp(0.5 + position.y * treeHalf.y * cos(treePitch) / aTreeSize.y, 0.0, 1.0);`,
      sample: `vec4 treeTexel = texture2D(uTreeMap, vTreeUv);
  if (treeTexel.a < ${glslNumber(TREE_TEXTURES.farCut)}) discard;
  float treeLeaf = step(0.5, treeTexel.b), treeShade = mix(treeTexel.b / 0.49, 2.0 * treeTexel.b - 1.0, treeLeaf);`,
      shadeNormal: `vec3 treeNormal = vec3(2.0 * treeTexel.rg - 1.0, 0.0);
  treeNormal.z = sqrt(max(0.0, 1.0 - dot(treeNormal.xy, treeNormal.xy)));
  treeNormal = treeNormal.x * vTreeRight + treeNormal.y * vTreeUp + treeNormal.z * cross(vTreeRight, vTreeUp);
  normal = normalize((viewMatrix * vec4(treeNormal, 0.0)).xyz);`
    };
  },

  // `foliage` is 'needles' or 'leaves', naming its dark and light colours in WILD_LOOK
  material(foliage, key, map, parts, side) {
    const C = WILD_LOOK.colors, S = WILD_LOOK.treeShade, color = c => groundLook.glsl(c);
    const mat = groundLook.apply(new THREE.MeshLambertMaterial({ side }), groundLook.TREE);
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      sh.uniforms.uTreeMap = { value: map };
      sh.uniforms.uTreesNear = this.nearest;
      sh.uniforms.uTreeMark = treeOcclusion.mark;
      sh.vertexShader = this.placing + parts.attributes + parts.varyings + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  ${parts.normal}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  vTreeTint = aTreeBase.w;
  ${parts.place}`)
        // Lambert reads this only to place shadows
        .replace('vViewPosition = - mvPosition.xyz;', 'vViewPosition = -(viewMatrix * vec4(treeLit, 1.0)).xyz;');
      sh.fragmentShader = 'uniform sampler2D uTreeMap;\nuniform float uTreeMark;\n' + parts.varyings + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  ${parts.sample}
  diffuseColor.rgb = mix(${color(C.trunk)}, mix(${color(C[foliage + 'Dark'])}, ${color(C[foliage + 'Light'])}, vTreeTint), treeLeaf)
    * (${glslNumber(S.mottle[0])} + ${glslNumber(S.mottle[1])} * lookNoise(vLookW.xz * 2.0 + vLookW.y)) * ${glslNumber(S.gain)} * treeShade;`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  ${parts.shadeNormal}`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= mix(${glslNumber(S.foot)}, 1.0, vTreeRise);`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
  gl_FragColor.a = 1.0 - uTreeMark;`);
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + `|tree${foliage}${key}`;
    return mat;
  }
};

const NEAR_CAPACITY = Math.max(...Object.values(TREES_BY_LEVEL).map(l => l.max));

const _matrix = new THREE.Matrix4(), _turn = new THREE.Quaternion(), _place = new THREE.Vector3(), _size = new THREE.Vector3();

// One kind's trees in one world. `list` holds { x, y, z, radius, height, tint, turn }
class TreeField {
  constructor(kind, foliage, list) {
    const model = treeModel(kind), rows = model.geometries.length;
    this.list = list;
    this.rowOf = i => i % rows;
    this.near = model.geometries.map(g => this.instanced(g, Math.min(list.length, NEAR_CAPACITY),
      treeLook.material(foliage, 'near', model.leaves, treeLook.near(), THREE.DoubleSide)));

    const card = new THREE.PlaneGeometry(2, 2);
    this.far = this.instanced(card, list.length, treeLook.material(foliage, 'far', model.far, treeLook.far(model.box, rows), THREE.FrontSide));
    this.far.geometry.setAttribute('aTreeRow', new THREE.InstancedBufferAttribute(Float32Array.from(list, (_, i) => this.rowOf(i)), 1));
    this.fill(this.far, list);

    // Kept apart from both, so shadows do not change as a tree goes from near to far
    this.shadow = new THREE.InstancedMesh(model.shadow.clone(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), list.length);
    this.shadow.count = 0;   // until castNear picks them
    this.shadow.frustumCulled = false;   // its bounds would be those of the first trees picked
    castStaticShadow(this.shadow).layers.disable(0);   // never drawn itself
    this.meshes = [...this.near, this.far, this.shadow];
  }

  instanced(geometry, capacity, material) {
    const g = new THREE.InstancedBufferGeometry().copy(geometry);
    for (const [name, size] of [['aTreeBase', 4], ['aTreeSize', 3]]) {
      g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size));
    }
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;   // its bounds are one tree's
    mesh.receiveShadow = true;
    return mesh;
  }

  fill(mesh, list) {
    const { aTreeBase, aTreeSize } = mesh.geometry.attributes;
    list.forEach((t, i) => {
      aTreeBase.setXYZW(i, t.x, t.y, t.z, t.tint);
      aTreeSize.setXYZ(i, t.radius, t.height, t.turn);
    });
    aTreeBase.needsUpdate = aTreeSize.needsUpdate = true;
    mesh.geometry.instanceCount = list.length;
    mesh.visible = list.length > 0;
  }

  inScene() {
    let top = this.far;
    while (top.parent) top = top.parent;
    return top === scene;
  }

  // Trees within `reach` of the eye with their distances, nearest first
  around(eye, reach) {
    const found = [];
    this.list.forEach((t, i) => {
      const d = Math.hypot(t.x - eye.x, t.y - eye.y, t.z - eye.z);
      if (d < reach) found.push({ t, d, row: this.rowOf(i) });
    });
    return found.sort((a, b) => a.d - b.d);
  }

  castNear(centre, reach) {
    const found = this.around(centre, reach);
    found.forEach(({ t }, i) => this.shadow.setMatrixAt(i, _matrix.compose(_place.set(t.x, t.y, t.z),
      _turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.turn), _size.set(t.radius, t.height, t.radius))));
    this.shadow.count = found.length;
    this.shadow.instanceMatrix.needsUpdate = true;
  }

  showNear(found) {
    this.near.forEach((mesh, row) => this.fill(mesh, found.filter(f => f.row === row).map(f => f.t)));
  }
}

export const trees = {
  fields: [],
  limits: null,                          // the TREES_BY_LEVEL row last used, or null to pick again
  eye: new THREE.Vector3(),

  // Gives the meshes for the caller to add to its layers
  build(kind, foliage, list) {
    const field = new TreeField(kind, foliage, list);
    this.fields.push(field);
    this.limits = null;
    return field.meshes;
  },

  // Runs before the static shadow map is drawn
  castNear(centre, reach) {
    for (const field of this.fields) field.castNear(centre, reach);
  },

  // Runs before each draw, and picks the near trees again only after the eye has moved a few metres
  update(eye, limits) {
    if (limits === this.limits && eye.distanceTo(this.eye) < TREE_NEAR_STEP) return;
    this.limits = limits;
    this.eye.copy(eye);
    this.fields = this.fields.filter(f => f.inScene());
    const around = this.fields.map(f => f.around(eye, limits.dist));
    // A crowded forest pulls the edge in, to midway between the last tree that fits and the next
    const edge = Math.min(limits.dist, ...around.filter(a => a.length > limits.max).map(a => (a[limits.max - 1].d + a[limits.max].d) / 2));
    this.fields.forEach((f, i) => f.showNear(around[i].filter(a => a.d < edge)));
    treeLook.nearest.value.set(eye.x, eye.y, eye.z, edge);
  }
};
