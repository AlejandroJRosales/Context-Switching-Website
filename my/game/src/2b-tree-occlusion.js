// Screen space ambient occlusion on trees alone, read from the depth of the finished frame
import * as THREE from 'three';
import {
  TREE_OCCLUSION
} from './1-config.js';
import {
  glslNumberFormat
} from './2-core.js';

const glslNumber = glslNumberFormat(4);

export function fullScreenPass(material) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return { uniforms: material.uniforms, material, render: renderer => renderer.render(scene, camera) };
}

export const FULL_SCREEN_VERTEX = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const passMaterial = (uniforms, fragmentShader) => new THREE.ShaderMaterial({
  uniforms, fragmentShader, vertexShader: FULL_SCREEN_VERTEX, depthTest: false, depthWrite: false
});

// Red holds the light left, green and blue the distance that keeps the blur inside one surface
const DISTANCE_GLSL = `const float FADE_END = ${glslNumber(TREE_OCCLUSION.fadeM[1])};
vec2 packDistance(float metres) {
  float share = clamp(metres / FADE_END, 0.0, 1.0) * 255.0;
  return vec2(floor(share) / 255.0, fract(share));
}
float unpackDistance(vec2 code) { return (code.x + code.y / 255.0) * FADE_END; }
`;

// After McGuire's Scalable Ambient Obscurance, with lengths in shares of the radius
function occlusionFragment() {
  const A = TREE_OCCLUSION;
  return `uniform highp sampler2D tDepth;
uniform sampler2D tFrame;
uniform vec2 uPlanes, uHalfTan, uAoSize;
varying vec2 vUv;
${DISTANCE_GLSL}
float distanceAt(ivec2 pixel) {
  float depth = texelFetch(tDepth, pixel, 0).r;
  return uPlanes.x * uPlanes.y / (uPlanes.y - depth * (uPlanes.y - uPlanes.x));
}
vec3 viewAt(ivec2 pixel, ivec2 size) {
  pixel = clamp(pixel, ivec2(0), size - 1);
  float metres = distanceAt(pixel);
  return vec3(((vec2(pixel) + 0.5) / vec2(size) * 2.0 - 1.0) * uHalfTan * metres, -metres);
}
void main() {
  ivec2 size = textureSize(tDepth, 0);
  ivec2 pixel = ivec2(gl_FragCoord.xy / uAoSize * vec2(size));
  // Not a tree, and the far distance this writes keeps it out of the blur
  if (texelFetch(tFrame, pixel, 0).a > 0.99) { gl_FragColor = vec4(1.0); return; }
  vec3 centre = viewAt(pixel, size);
  float metres = -centre.z;
  if (metres >= FADE_END) { gl_FragColor = vec4(1.0); return; }

  // The flatter neighbour on each axis, so the normal does not bend across an edge
  vec3 right = viewAt(pixel + ivec2(1, 0), size) - centre, left = centre - viewAt(pixel - ivec2(1, 0), size);
  vec3 above = viewAt(pixel + ivec2(0, 1), size) - centre, below = centre - viewAt(pixel - ivec2(0, 1), size);
  vec3 normal = normalize(cross(abs(left.z) < abs(right.z) ? left : right, abs(below.z) < abs(above.z) ? below : above));

  float reach = min(${glslNumber(A.radiusM)} * float(size.y) / (2.0 * uHalfTan.y * metres), ${glslNumber(A.maxScreen)} * float(size.y));
  // Interleaved gradient noise, after Jorge Jimenez
  float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float bias = (${glslNumber(A.biasM)} + ${glslNumber(A.biasPerM)} * metres) / ${glslNumber(A.radiusM)};
  float blocked = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float share = (float(i) + 0.5) / float(SAMPLES), angle = turn + share * ${glslNumber(A.turns)} * 6.2831853;
    vec3 toward = (viewAt(pixel + ivec2(reach * share * vec2(cos(angle), sin(angle))), size) - centre) / ${glslNumber(A.radiusM)};
    float far2 = dot(toward, toward), falloff = max(1.0 - far2, 0.0);
    blocked += falloff * falloff * falloff * max(dot(toward, normal) - bias, 0.0) / (far2 + 0.01);
  }
  float light = max(1.0 - ${glslNumber(A.strength)} * blocked / float(SAMPLES), ${glslNumber(A.least)});
  light = mix(light, 1.0, smoothstep(${glslNumber(A.fadeM[0])}, FADE_END, metres));
  gl_FragColor = vec4(light, packDistance(metres), 1.0);
}`;
}

// One axis at a time, weighing each texel by how near its distance is
const BLUR_FRAGMENT = `uniform sampler2D tLight;
uniform ivec2 uAxis;
varying vec2 vUv;
${DISTANCE_GLSL}
void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy), last = textureSize(tLight, 0) - 1;
  vec4 centre = texelFetch(tLight, pixel, 0);
  float metres = unpackDistance(centre.gb), light = centre.r, weights = 1.0;
  for (int i = -BLUR; i <= BLUR; i++) {
    if (i == 0) continue;
    vec4 texel = texelFetch(tLight, clamp(pixel + uAxis * i, ivec2(0), last), 0);
    float steps = abs(float(i));
    float apart = abs(unpackDistance(texel.gb) - metres) / (${glslNumber(TREE_OCCLUSION.blurSlope)} * metres * steps);
    float weight = (1.0 - steps / float(BLUR + 1)) * max(1.0 - apart, 0.0);
    light += texel.r * weight;
    weights += weight;
  }
  gl_FragColor = vec4(light / weights, centre.gb, 1.0);
}`;

export const treeOcclusion = {
  settings: null,   // the level's row of TREE_OCCLUSION_BY_LEVEL
  targets: null,    // the light, then the half blurred light
  occlude: null, blur: null,
  // The last frame's result, for the pass that draws the frame
  uniforms: { tTreeLight: { value: null } },
  // 1 while trees write an alpha of 0 to mark their pixels, and 0 when drawing to the page, which would show through
  mark: { value: 0 },

  get on() { return this.settings !== null; },

  // texelFetch and depth textures need WebGL 2
  use(settings, capabilities) {
    this.settings = capabilities.isWebGL2 ? settings : null;
    if (!this.on) { this.dispose(); return; }
    this.build();
    const { material } = this.occlude;
    if (material.defines.SAMPLES === this.settings.samples) return;
    material.defines.SAMPLES = this.settings.samples;
    material.needsUpdate = true;
  },

  build() {
    if (this.occlude) return;
    const occlude = passMaterial({ tDepth: { value: null }, tFrame: { value: null }, uPlanes: { value: new THREE.Vector2() },
      uHalfTan: { value: new THREE.Vector2() }, uAoSize: { value: new THREE.Vector2() } }, occlusionFragment());
    occlude.defines = { SAMPLES: 0 };
    const blur = passMaterial({ tLight: { value: null }, uAxis: { value: new THREE.Vector2() } }, BLUR_FRAGMENT);
    blur.defines = { BLUR: TREE_OCCLUSION.blurTexels };
    this.occlude = fullScreenPass(occlude);
    this.blur = fullScreenPass(blur);
  },

  fit(width, height) {
    const w = Math.max(1, Math.floor(width * this.settings.scale)), h = Math.max(1, Math.floor(height * this.settings.scale));
    if (!this.targets) {
      this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }));
      this.uniforms.tTreeLight.value = this.targets[0].texture;
    } else for (const target of this.targets) target.setSize(w, h);
  },

  // `frame` is the drawn target with its depthTexture, where an alpha below 1 is a tree
  render(renderer, frame, camera) {
    this.fit(frame.width, frame.height);
    const [light, half] = this.targets, { occlude, blur } = this, inverse = camera.projectionMatrixInverse.elements;
    occlude.uniforms.tDepth.value = frame.depthTexture;
    occlude.uniforms.tFrame.value = frame.texture;
    occlude.uniforms.uPlanes.value.set(camera.near, camera.far);
    occlude.uniforms.uHalfTan.value.set(inverse[0], inverse[5]);
    occlude.uniforms.uAoSize.value.set(light.width, light.height);
    renderer.setRenderTarget(light);
    occlude.render(renderer);
    for (const [from, to, x, y] of [[light, half, 1, 0], [half, light, 0, 1]]) {
      blur.uniforms.tLight.value = from.texture;
      blur.uniforms.uAxis.value.set(x, y);
      renderer.setRenderTarget(to);
      blur.render(renderer);
    }
  },

  // GPU memory for a frame of `pixels`, its depth texture included
  bytes(pixels) { return this.on ? pixels * 4 * (1 + 2 * this.settings.scale ** 2) : 0; },

  dispose() {
    if (!this.targets) return;
    for (const target of this.targets) target.dispose();
    this.targets = null;
    this.uniforms.tTreeLight.value = null;
  }
};

// Only shade should lose sky light, so bright sunlit pixels keep most of theirs
export const SHADE_TREES_GLSL = `uniform sampler2D tTreeLight;
vec3 shadeTrees(vec3 color, float tree, vec2 at) {
  float bright = smoothstep(${glslNumber(TREE_OCCLUSION.sunlit[0])}, ${glslNumber(TREE_OCCLUSION.sunlit[1])}, dot(color, vec3(0.2126, 0.7152, 0.0722)));
  float light = mix(texture2D(tTreeLight, at).r, 1.0, ${glslNumber(TREE_OCCLUSION.sunlitKeep)} * bright);
  return color * mix(1.0, light, tree);
}
`;
