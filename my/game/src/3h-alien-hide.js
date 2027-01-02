// The alien's hide material. The mesh carries its colours, and this adds the cracks and pores too fine to sculpt
import * as THREE from 'three';
import {
  ALIEN_HIDE
} from './1-config.js';

// A tiling map with cracked plates in red, a finer grain in green and the cracks alone in blue
function hideMap() {
  const size = ALIEN_HIDE.texels, data = new Uint8Array(size * size * 4);
  let seed = 7;
  const random = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 1013904223 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  // Points on a jittered grid, and the gap between the nearest two at a texel, which is 0 on a crack
  const cracked = plates => {
    const spots = Array.from({ length: plates * plates }, () => [random(), random()]), gap = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size * plates, v = y / size * plates, cx = Math.floor(u), cy = Math.floor(v);
      let near = Infinity, next = Infinity;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const [sx, sy] = spots[(cy + j + plates) % plates * plates + (cx + i + plates) % plates];
        const d = Math.hypot(cx + i + sx - u, cy + j + sy - v);
        if (d < near) { next = near; near = d; } else if (d < next) next = d;
      }
      gap[y * size + x] = next - near;
    }
    return gap;
  };
  const wide = cracked(ALIEN_HIDE.plates), fine = cracked(ALIEN_HIDE.grain);
  for (let i = 0; i < size * size; i++) {
    const plate = Math.min(1, wide[i] * 2.6), grain = Math.min(1, fine[i] * 2.2);
    data[4 * i] = 255 * Math.sqrt(plate); data[4 * i + 1] = 255 * Math.sqrt(grain);
    data[4 * i + 2] = 255 * Math.min(1, wide[i] * 7); data[4 * i + 3] = 255;
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

const f = v => v.toFixed(5);
// Read from the resting body, so the cracks stretch with the skin instead of sliding over it
const HIDE_PARS = `uniform sampler2D hideMap;
varying vec3 vRestPosition, vRestNormal;
varying float vGloss;
vec3 hideAt(vec3 p, vec3 w) {
  return texture2D(hideMap, p.zy).rgb * w.x + texture2D(hideMap, p.xz).rgb * w.y + texture2D(hideMap, p.xy).rgb * w.z;
}
float hideHeight(vec3 p, vec3 w) {
  vec3 near = hideAt(p * ${f(1 / ALIEN_HIDE.tileUnits)}, w), broad = hideAt(p.yzx * ${f(1 / ALIEN_HIDE.broadUnits)} + 0.37, w.yzx);
  return near.r * ${f(ALIEN_HIDE.plateDepth)} + near.g * ${f(ALIEN_HIDE.grainDepth)} + broad.r * ${f(ALIEN_HIDE.broadDepth)};
}
`;
const HIDE_COLOR = `#include <color_fragment>
  vec3 hideWeights = pow(abs(vRestNormal), vec3(4.0));
  hideWeights /= hideWeights.x + hideWeights.y + hideWeights.z + 1e-4;
  vec3 hideTone = hideAt(vRestPosition * ${f(1 / ALIEN_HIDE.tileUnits)}, hideWeights);
  float hideDry = 1.0 - clamp(vGloss * 2.2, 0.0, 1.0);
  diffuseColor.rgb *= mix(1.0, mix(${f(1 - ALIEN_HIDE.crackDark)}, 1.0 + ${f(ALIEN_HIDE.plateLight)} * hideTone.r, hideTone.b) * (0.86 + 0.2 * hideTone.g), hideDry);`;
// three's own bump maths, fed by the height of the hide
const HIDE_NORMAL = `#include <normal_fragment_maps>
  {
    vec3 stepX = dFdx(vRestPosition), stepY = dFdy(vRestPosition);
    float here = hideHeight(vRestPosition, hideWeights);
    vec2 rise = hideDry * vec2(hideHeight(vRestPosition + stepX, hideWeights) - here, hideHeight(vRestPosition + stepY, hideWeights) - here);
    vec3 alongX = dFdx(-vViewPosition), alongY = dFdy(-vViewPosition);
    vec3 acrossX = cross(alongY, normal), acrossY = cross(normal, alongX);
    float area = dot(alongX, acrossX) * faceDirection;
    vec3 lean = sign(area) * (rise.x * acrossX + rise.y * acrossY);
    normal = normalize(abs(area) * normal - lean);
  }`;

export function alienHide() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: ALIEN_HIDE.roughness, metalness: 0 });
  const map = { value: hideMap() };
  material.onBeforeCompile = sh => {
    sh.uniforms.hideMap = map;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float gloss;\nvarying vec3 vRestPosition, vRestNormal;\nvarying float vGloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRestPosition = position; vRestNormal = normal; vGloss = gloss;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${HIDE_PARS}`)
      .replace('#include <color_fragment>', HIDE_COLOR).replace('#include <normal_fragment_maps>', HIDE_NORMAL)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, ${f(ALIEN_HIDE.wetRoughness)}, vGloss);`);
  };
  material.customProgramCacheKey = () => 'alien-hide';
  return material;
}
