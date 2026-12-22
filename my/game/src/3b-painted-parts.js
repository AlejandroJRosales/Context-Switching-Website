// Soft-edged, painted building blocks for the cabins and the car, so they match the people, animals and terrain
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _color = new THREE.Color(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0), _mid = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);

// A box with cut edges. Each face keeps its own flat normal, so the shading rolls smoothly across the edges.
// `hidden` is [axis, side 1 or -1] of a face against something else, left out along with its edges
export function softBox(w, h, d, bevel, hidden = null) {
  const half = [w / 2, h / 2, d / 2], cut = Math.min(bevel, ...half), pos = [], nrm = [], idx = [];
  const signs = c => [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
  const at = (axis, corner) => axis * 8 + corner;   // the corner's point that lies on the face across `axis`
  for (let axis = 0; axis < 3; axis++) for (let c = 0; c < 8; c++) {
    const s = signs(c);
    for (let k = 0; k < 3; k++) { pos.push(s[k] * (k === axis ? half[k] : half[k] - cut)); nrm.push(k === axis ? s[k] : 0); }
  }
  const point = i => new THREE.Vector3(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
  const isHidden = i => hidden !== null && Math.floor(i / 8) === hidden[0] && signs(i % 8)[hidden[0]] === hidden[1];
  const tri = (a, b, c) => {
    if (isHidden(a) || isHidden(b) || isHidden(c)) return;
    const A = point(a), B = point(b), C = point(c), out = B.clone().sub(A).cross(C.clone().sub(A)).dot(A.add(B).add(C)) > 0;
    idx.push(a, out ? b : c, out ? c : b);
  };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  for (let axis = 0; axis < 3; axis++) {
    const u = 1 << (axis + 1) % 3, v = 1 << (axis + 2) % 3, far = 1 << axis;
    for (const side of [0, far]) quad(at(axis, side), at(axis, side | u), at(axis, side | u | v), at(axis, side | v));
    // The four edges that run along this axis
    const a = (axis + 1) % 3, b = (axis + 2) % 3;
    for (const c of [0, u, v, u | v]) quad(at(a, c), at(a, c | far), at(b, c | far), at(b, c));
  }
  for (let c = 0; c < 8; c++) tri(at(0, c), at(1, c), at(2, c));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

// `soft` false gives the 12-triangle version, for small or many parts
export const edgedBox = (soft, w, h, d, bevel) => soft ? softBox(w, h, d, bevel) : new THREE.BoxGeometry(w, h, d);

// A roof shingle lying along x with its lower end at -x. It has no underside or upper end, since the roof and the next row cover them
export function shingle(w, h, d, bevel) {
  const x = w / 2, y = h / 2, z = d / 2, pos = [], nrm = [], idx = [];
  const point = (px, py, pz, nx, ny, nz) => { pos.push(px, py, pz); nrm.push(nx, ny, nz); };
  // Across the lower end and over the top, where the cut edge blends the two normals
  for (const side of [-z, z]) {
    point(-x, -y, side, -1, 0, 0); point(-x, y - bevel, side, -1, 0, 0);
    point(-x + bevel, y, side, 0, 1, 0); point(x, y, side, 0, 1, 0);
  }
  for (let k = 0; k < 3; k++) idx.push(k, k + 4, k + 1, k + 1, k + 4, k + 5);
  for (const s of [-1, 1]) {
    const a = pos.length / 3;
    for (const [px, py] of [[-x, -y], [-x, y - bevel], [-x + bevel, y], [x, y]]) point(px, py, s * z, 0, 0, s);
    for (const k of [1, 2]) idx.push(a, a + (s < 0 ? k : k + 1), a + (s < 0 ? k + 1 : k));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

// Places a part built along y so it runs from one point to another
export function between(from, to) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  _q.setFromUnitVectors(_up, _n.subVectors(b, a).normalize());
  return new THREE.Matrix4().compose(_mid.addVectors(a, b).multiplyScalar(0.5), _q, _one);
}

const UNDERSIDE = 0.3;   // how much darker a face gets as it turns to the ground

// Gathers painted parts into one geometry, so a whole cabin or car body is one draw
export class PaintedParts {
  constructor() { this.parts = []; }

  // `grain` is noise cells per unit along the part's own axes, `mottle` how strong the noise is, and `shade` maps
  // a vertex's own position and normal to a brightness. `takesInstanceColor` parts are recoloured per instance
  add(g, color, { matrix = null, grain = [1, 1, 1], mottle = 0.3, shade = null, tint = 1, takesInstanceColor = false } = {}) {
    const P = g.attributes.position, N = g.attributes.normal, n = P.count;
    const col = new Float32Array(n * 3), noise = new Float32Array(n * 4), offset = this.parts.length * 7.31;
    const brightness = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      _p.fromBufferAttribute(P, i); _n.fromBufferAttribute(N, i);
      brightness[i] = tint * (shade ? shade(_p, _n) : 1);
      noise.set([_p.x * grain[0] + offset, _p.y * grain[1] + offset, _p.z * grain[2], mottle], i * 4);
    }
    if (matrix) g.applyMatrix4(matrix);
    _color.setHex(color);
    for (let i = 0; i < n; i++) {
      const k = brightness[i] * (1 - UNDERSIDE * Math.max(0, -N.getY(i)));
      col[3 * i] = _color.r * k; col[3 * i + 1] = _color.g * k; col[3 * i + 2] = _color.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aGrain', new THREE.BufferAttribute(noise, 4));
    g.setAttribute('aRecolor', new THREE.BufferAttribute(new Float32Array(n).fill(takesInstanceColor ? 1 : 0), 1));
    g.deleteAttribute('uv');
    this.parts.push(g);
    return this;
  }

  geometry() {
    const g = mergeGeometries(this.parts, false);
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    return g;
  }
}

// Lambert like the people, animals, terrain and trees. The noise is fixed to the part, so it moves with the car
export function paintedMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute vec4 aGrain;\nattribute float aRecolor;\nvarying vec4 vGrain;\n' + sh.vertexShader
      .replace('#include <color_vertex>', `vColor = color;
  #ifdef USE_INSTANCING_COLOR
  vColor *= mix(vec3(1.0), instanceColor, aRecolor);
  #endif`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGrain = aGrain;');
    sh.fragmentShader = `varying vec4 vGrain;
float paintHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float paintNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(mix(mix(paintHash(i), paintHash(i + e.yxx), f.x), mix(paintHash(i + e.xyx), paintHash(i + e.yyx), f.x), f.y),
    mix(mix(paintHash(i + e.xxy), paintHash(i + e.yxy), f.x), mix(paintHash(i + e.xyy), paintHash(i + e.yyy), f.x), f.y), f.z);
}
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb *= 1.0 + vGrain.w * (paintNoise(vGrain.xyz) * 0.65 + paintNoise(vGrain.xyz * 3.1) * 0.35 - 0.5) * 2.0;`);
  };
  m.customProgramCacheKey = () => 'painted-parts';
  return m;
}
