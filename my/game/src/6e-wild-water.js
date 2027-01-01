// The sea and rivers of the wilderness
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  NPC_UNIT, OCEAN_REACH, WILD_LOOK, DAY_SCHEME
} from './1-config.js';
import {
  invalidate, smooth01
} from './2-core.js';
import {
  renderer, scene
} from './3-gfx.js';
import {
  groundLook
} from './6d-ground-look.js';

class WildWater {
  constructor() {
    this.COLOR = 0x276376;
    this.ENV_INTENSITY = 2.0;
    this.TILE_A = 26 * NPC_UNIT;
    this.TILE_B = 11 * NPC_UNIT;
    this.FLOW_A = { x: 0.460, y: 0.270 };
    this.FLOW_B = { x: -0.280, y: -0.350 };
    this.NORMAL_SIZE = 256;
    this.NORMAL_CELLS = 8;
    this.NORMAL_STRENGTH = 6.0;
    this.DEPTH_OFFSET_FACTOR = 1.0;
    this.DEPTH_OFFSET_UNITS = 1.0;
    this.SEGMENTS = 64;
    this.plane = null;      // the water inside the bounds
    this.openSea = [];      // the water past them and its bed
    this.depthTex = null;
    this.time = { value: 0 };       // seconds
    this.cityMaps = null;
    this.normalA = null;
    this.normalB = null;
    this.envMap = null;
  }

  buildNormalTexture(size, cells, strength) {
    const hash2 = (x, y) => {
      const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };
    const wrap = v => ((v % cells) + cells) % cells;
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = fx - ix, ty = fy - iy;
        const ux = smooth01(tx), uy = smooth01(ty);
        const x0 = wrap(ix), x1 = wrap(ix + 1), y0 = wrap(iy), y1 = wrap(iy + 1);
        const a = hash2(x0, y0), b = hash2(x1, y0), c = hash2(x0, y1), d = hash2(x1, y1);
        const top = a + (b - a) * ux, bot = c + (d - c) * ux;
        h[y * size + x] = top + (bot - top) * uy;
      }
    }
    const at = (x, y) => h[((y % size) + size) % size * size + (((x % size) + size) % size)];
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5 * strength;
        const dy = (at(x, y + 1) - at(x, y - 1)) * 0.5 * strength;
        const len = Math.hypot(dx, dy, 1);
        const o = (y * size + x) * 4;
        data[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
        data[o + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
        data[o + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    return tex;
  }

  getEnvMap() {
    if (this.envMap) return this.envMap;
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const ctx = c.getContext('2d');
    const sky = new THREE.Color(DAY_SCHEME.high);
    const grad = ctx.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0, '#' + sky.clone().offsetHSL(0, 0, 0.10).getHexString());
    grad.addColorStop(0.55, '#' + sky.getHexString());
    grad.addColorStop(1, '#' + scene.fog.color.getHexString());
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);
    const equirect = new THREE.CanvasTexture(c);
    equirect.mapping = THREE.EquirectangularReflectionMapping;
    equirect.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envMap = pmrem.fromEquirectangular(equirect).texture;
    pmrem.dispose();
    equirect.dispose();
    return this.envMap;
  }

  ensureNormals() {
    if (this.normalA) return;
    this.normalA = this.buildNormalTexture(this.NORMAL_SIZE, this.NORMAL_CELLS, this.NORMAL_STRENGTH);
    this.normalB = this.normalA.clone();
    this.normalB.needsUpdate = true;
  }

  surfaceMaterial(normalA, normalB, offsetFactor, offsetUnits) {
    return new THREE.MeshPhysicalMaterial({
      color: this.COLOR,
      roughness: 0.18,
      metalness: 0.0,
      normalMap: normalA,
      normalScale: new THREE.Vector2(0.50, 0.50),
      clearcoat: 1.0,
      clearcoatRoughness: 0.14,
      clearcoatNormalMap: normalB,
      clearcoatNormalScale: new THREE.Vector2(0.35, 0.35),
      envMap: this.getEnvMap(),
      envMapIntensity: this.ENV_INTENSITY,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: offsetFactor,
      polygonOffsetUnits: offsetUnits
    });
  }

  // The physical surface adds the sun glint Tinyworld's shading lacks
  wildMaterial(depthTex, box, deep) {
    const W = WILD_LOOK.water, g = c => groundLook.glsl(c), f = x => x.toFixed(5);
    const m = new THREE.MeshPhysicalMaterial({
      roughness: W.roughness,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: W.clearcoatRoughness,
      envMap: this.getEnvMap(),
      envMapIntensity: this.ENV_INTENSITY,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: this.DEPTH_OFFSET_FACTOR,
      polygonOffsetUnits: this.DEPTH_OFFSET_UNITS
    });
    const uniforms = { uDepthMap: { value: depthTex }, uDepthBox: { value: box }, uDeepDepth: { value: deep },
      uWaterTime: this.time };
    const waves = W.waves.map(([dx, dz, freq, speed, amp]) => {
      const l = Math.hypot(dx, dz), d = `vec2(${f(dx / l)}, ${f(dz / l)})`;
      return `${d} * cos(dot(p, ${d}) * ${f(freq)} + uWaterTime * ${f(speed)}) * ${f(amp)}`
        + ` * (1.0 - smoothstep(${f(W.waveAlias[0])}, ${f(W.waveAlias[1])}, ${f(freq)} * px))`;
    }).join('\n    + ');
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = 'varying vec3 vWaterW;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vWaterW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = `uniform sampler2D uDepthMap;
uniform vec4 uDepthBox;
uniform float uDeepDepth, uWaterTime;
varying vec3 vWaterW;
float waterDepthAt(vec2 xz) {
  vec2 uv = (xz - uDepthBox.xy) * uDepthBox.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return uDeepDepth;
  return texture2D(uDepthMap, uv).r;
}
// A wave whose radians per pixel pass waveAlias fades out instead of aliasing far off
vec2 waterSlope(vec2 p) {
  float px = length(fwidth(p));
  return ${waves};
}
` + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  float wDepth = waterDepthAt(vWaterW.xz);
  float wFoam = (1.0 - smoothstep(0.0, ${f(W.foamDepth)}, wDepth)) * (0.55 + 0.45 * sin(wDepth * 8.0 - uWaterTime * 2.0)) * 0.5;
  diffuseColor.rgb = mix(mix(${g(W.shallow)}, ${g(W.deep)}, 1.0 - exp(-wDepth * ${f(W.tintPerMetre)})), ${g(W.foam)}, wFoam);
  diffuseColor.a = mix(${f(W.alpha[0])}, ${f(W.alpha[1])}, 1.0 - exp(-wDepth * ${f(W.alphaPerMetre)}));`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  vec2 wSlope = waterSlope(vWaterW.xz);
  normal = normalize((viewMatrix * vec4(-wSlope.x * ${f(W.waveSlope)}, 1.0, -wSlope.y * ${f(W.waveSlope)}, 0.0)).xyz) * faceDirection;
  // A wave never faces away from the eye, or it would shade dark at grazing angles
  vec3 wView = normalize(vViewPosition);
  normal = normalize(normal + wView * max(0.0, ${f(W.minFacing)} - dot(normal, wView)));`)
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
  #ifdef USE_CLEARCOAT
  clearcoatNormal = normal;
  #endif`)
        // It follows the hour, so it stands in for the sky
        .replace('#include <opaque_fragment>', `#ifdef USE_FOG
  float wFres = 0.02 + 0.98 * pow(1.0 - max(dot(normal, wView), 0.0), 5.0);
  outgoingLight = mix(outgoingLight, fogColor, wFres * ${f(W.skyReflect)});
  #endif
  #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'wildwater';
    return m;
  }

  // Pulled toward the camera so it wins over the ground
  cityMaterial(bias) {
    this.ensureNormals();
    const a = this.normalA.clone(), b = this.normalA.clone();
    a.needsUpdate = b.needsUpdate = true;
    a.repeat.set(1 / this.TILE_A, 1 / this.TILE_A);
    b.repeat.set(1 / this.TILE_B, 1 / this.TILE_B);
    this.cityMaps = [a, b];
    return this.surfaceMaterial(a, b, -bias, -bias);
  }

  // `hole` is the city's square
  createPlane(b, level, hole, grid, floorDepth) {
    this.dispose();
    const piece = (x0, x1, z0, z1, seg) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, seg, seg);
      g.rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      return g;
    };
    let geometry;
    if (hole > 0) {
      geometry = mergeGeometries([
        piece(b.minX, b.maxX, b.minZ, -hole, 24), piece(b.minX, b.maxX, hole, b.maxZ, 24),
        piece(b.minX, -hole, -hole, hole, 16), piece(hole, b.maxX, -hole, hole, 16)
      ], false);
    } else {
      geometry = piece(b.minX, b.maxX, b.minZ, b.maxZ, this.SEGMENTS);
    }
    const R = OCEAN_REACH;
    const sea = () => [
      piece(b.minX - R, b.maxX + R, b.minZ - R, b.minZ, 8), piece(b.minX - R, b.maxX + R, b.maxZ, b.maxZ + R, 8),
      piece(b.minX - R, b.minX, b.minZ, b.maxZ, 8), piece(b.maxX, b.maxX + R, b.minZ, b.maxZ, 8)
    ];
    // Half floats keep the shore foam bands smooth
    const n = grid.nx, depth = new Uint16Array(n * grid.nz);
    for (let k = 0; k < depth.length; k++) depth[k] = THREE.DataUtils.toHalfFloat(Math.max(0, level - grid.data[k]));
    const tex = new THREE.DataTexture(depth, n, grid.nz, THREE.RedFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.depthTex = tex;
    const box = new THREE.Vector4(grid.x0 - grid.step / 2, grid.z0 - grid.step / 2, 1 / (n * grid.step), 1 / (grid.nz * grid.step));

    const material = this.wildMaterial(tex, box, floorDepth);
    const waterMesh = g => {
      const mesh = new THREE.Mesh(g, material);
      mesh.position.y = level;
      mesh.renderOrder = 1;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };
    const mesh = this.plane = waterMesh(geometry);

    // Meets the terrain's own floor at the bounds
    const bed = new THREE.Mesh(mergeGeometries(sea(), false),
      new THREE.MeshLambertMaterial({ color: groundLook.color(WILD_LOOK.colors.seabed) }));
    bed.position.y = level - floorDepth;
    bed.frustumCulled = false;
    scene.add(bed);
    this.openSea = [waterMesh(mergeGeometries(sea(), false)), bed];
    invalidate();
    return mesh;
  }

  // It carries the sea to the horizon from the shore, but from above it dwarfs the island
  showOpenSea(on) { for (const mesh of this.openSea) mesh.visible = on; }

  reset() { this.dispose(); }
  dispose() {
    for (const mesh of this.openSea) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.openSea = [];
    if (this.depthTex) { this.depthTex.dispose(); this.depthTex = null; }
    if (!this.plane) return;
    scene.remove(this.plane);
    this.plane.geometry.dispose();
    this.plane.material.dispose();
    this.plane = null;
  }

  update(timeSeconds) {
    if (this.cityMaps) {
      this.cityMaps[0].offset.set((this.FLOW_A.x * timeSeconds) % 1, (this.FLOW_A.y * timeSeconds) % 1);
      this.cityMaps[1].offset.set((this.FLOW_B.x * timeSeconds) % 1, (this.FLOW_B.y * timeSeconds) % 1);
    }
    this.time.value = timeSeconds;
  }
}
export const wildWater = new WildWater();
