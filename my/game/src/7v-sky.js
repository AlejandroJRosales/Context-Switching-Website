import * as THREE from 'three';
import {
  SKY_SCHEMES, DAY_SCHEME, WEATHER_SCHEMES, WEATHER_BLEND, SKY_GRADIENT, SKY_DIST, SKY_BODY_DEG, SKY_TEX,
  SUN_DISC_WHITE, SKY_FAR_FRACTION, SKY_FADE_S, FACADE_LIGHTS_DEG, MOON_MAX, MOON_BLEND_DEG
} from './1-config.js';
import {
  invalidate, solarVector, moonVector
} from './2-core.js';
import {
  scene, radialAlphaCanvas, camera, LIGHT_UNIT, hemi, sun, MOON_FALLBACK, moon
} from './3-gfx.js';
import {
  groundBake
} from './6d-ground-look.js';
import {
  facadeLit
} from './6j-building-shells.js';
import {
  streets
} from './6k-streets.js';
import {
  simSky
} from './7e-sky-clock.js';
import {
  skyInstant, conditions, daylight
} from './7s-weather-clock.js';
import {
  syncRain
} from './7t-rain.js';
import {
  graphics
} from './7u-graphics.js';

const SCHEME_COLORS = ['high', 'haze', 'glow', 'sun', 'fill', 'bounce'];
const SCHEME_POWERS = ['sunPower', 'fillPower'];
const parseScheme = scheme => ({ ...scheme,
  ...Object.fromEntries(SCHEME_COLORS.filter(name => scheme[name]).map(name => [name, new THREE.Color(scheme[name])])) });
const schemes = SKY_SCHEMES.map(parseScheme);
const weatherSchemes = Object.fromEntries(Object.entries(WEATHER_SCHEMES).map(([name, rows]) => [name, rows.map(parseScheme)]));
const shown = parseScheme(DAY_SCHEME);
const WHITE = new THREE.Color(0xffffff);
const veil = { high: new THREE.Color(), haze: new THREE.Color() };

// Fills whichever of the scheme's fields the rows have
function sampleScheme(rows, deg, out) {
  let i = 0;
  while (i < rows.length - 2 && deg > rows[i + 1].deg) i++;
  const a = rows[i], b = rows[i + 1], t = Math.min(Math.max((deg - a.deg) / (b.deg - a.deg), 0), 1);
  for (const name of SCHEME_COLORS) if (a[name]) out[name].lerpColors(a[name], b[name], t);
  for (const name of SCHEME_POWERS) if (name in a) out[name] = a[name] + (b[name] - a[name]) * t;
  return out;
}

// The glow sinks into the haze, since cloud and fog hide the sun
function veilSky(weather, deg, share) {
  const amount = share * WEATHER_BLEND[weather];
  if (amount <= 0) return;
  sampleScheme(weatherSchemes[weather], deg, veil);
  shown.high.lerp(veil.high, amount);
  shown.haze.lerp(veil.haze, amount);
  shown.glow.lerp(shown.haze, amount);
}

const sunDir = new THREE.Vector3();
const moonDir = new THREE.Vector3();

// Drawn behind everything and after it, so only open sky pays for its pixels
const skyDome = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
  uniforms: { uHigh: { value: shown.high }, uHaze: { value: shown.haze }, uGlow: { value: shown.glow }, uSun: { value: sunDir } },
  vertexShader: `varying vec3 vSkyDir;
void main() {
  vSkyDir = position;
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
}`,
  fragmentShader: `uniform vec3 uHigh, uHaze, uGlow, uSun;
varying vec3 vSkyDir;
void main() {
  vec3 dir = normalize(vSkyDir);
  vec3 sky = mix(uHaze, uHigh, pow(max(dir.y, 0.0), ${SKY_GRADIENT.horizon.toFixed(3)}));
  gl_FragColor = vec4(mix(sky, uGlow, pow(max(dot(dir, uSun), 0.0), ${SKY_GRADIENT.glow.toFixed(3)})), 1.0);
  #include <colorspace_fragment>
}`,
  side: THREE.BackSide, depthWrite: false
}));
skyDome.frustumCulled = false;
skyDome.renderOrder = 1;
scene.add(skyDome);

function skyDisc(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const size = 2 * SKY_DIST * Math.tan(SKY_BODY_DEG * Math.PI / 360);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false
  }));
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

const sunCanvas = radialAlphaCanvas(SKY_TEX, [[0, 1], [0.30, 1], [0.36, 0.45], [1, 0]]);
const sunDisc = skyDisc(sunCanvas);

const moonCanvas = document.createElement('canvas');
moonCanvas.width = moonCanvas.height = SKY_TEX;
const moonDisc = skyDisc(moonCanvas);
let moonShape = NaN;

// The terminator is x = e * sqrt(r^2 - y^2)
function drawMoon(e) {
  const g = moonCanvas.getContext('2d'), c = SKY_TEX / 2, r = c - 2;
  g.clearRect(0, 0, SKY_TEX, SKY_TEX);
  g.beginPath();
  g.arc(c, c, r, -Math.PI / 2, Math.PI / 2, false);
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const y = r - (2 * r * i) / n;
    g.lineTo(c + e * Math.sqrt(Math.max(r * r - y * y, 0)), c + y);
  }
  g.closePath();
  g.fillStyle = '#e6e9ee';
  g.fill();
  moonDisc.material.map.needsUpdate = true;
  moonShape = e;
}

const _mx = new THREE.Vector3(), _my = new THREE.Vector3(), _mz = new THREE.Vector3();
const _mBasis = new THREE.Matrix4();

function updateSkyBodies(day, cloud) {
  const e = sunDir.dot(moonDir);
  if (!(Math.abs(e - moonShape) < 0.01)) drawMoon(e);

  const clear = 1 - 0.85 * cloud;
  sunDisc.material.color.copy(shown.sun).lerp(WHITE, SUN_DISC_WHITE);
  sunDisc.material.opacity = clear;
  moonDisc.material.opacity = clear * (1 - 0.55 * day);
  sunDisc.visible = moonDisc.visible = true;

  _mz.copy(moonDir).negate();
  _mx.copy(sunDir).addScaledVector(moonDir, -e);
  if (_mx.lengthSq() < 1e-8) _mx.set(1, 0, 0).addScaledVector(moonDir, -moonDir.x);
  _mx.normalize();
  _my.crossVectors(_mz, _mx);
  moonDisc.quaternion.setFromRotationMatrix(_mBasis.makeBasis(_mx, _my, _mz));
}

export function placeSkyBodies() {
  if (!sunDisc.visible) return;
  // A shorter far plane brings the discs in, keeping their angular size
  const dist = Math.min(SKY_DIST, camera.far * SKY_FAR_FRACTION), k = dist / SKY_DIST;
  sunDisc.scale.setScalar(k);
  moonDisc.scale.setScalar(k);
  sunDisc.position.copy(camera.position).addScaledVector(sunDir, dist);
  sunDisc.lookAt(camera.position);
  moonDisc.position.copy(camera.position).addScaledVector(moonDir, dist);
}

export const skyFade = {
  cloud: 0, fog: 0,
  c0: 0, f0: 0, c1: 0, f1: 0,        // fade start and end
  t0: 0, fading: false, set: false, drawn: 0,

  reset() { this.set = false; this.fading = false; },

  aim(cloud, fog) {
    const now = performance.now();
    if (!this.set) {
      this.set = true;
      this.cloud = this.c1 = cloud; this.fog = this.f1 = fog;
      return;
    }
    if (cloud !== this.c1 || fog !== this.f1) {
      this.c0 = this.cloud; this.f0 = this.fog;
      this.c1 = cloud; this.f1 = fog;
      this.t0 = now; this.fading = true;
    }
    if (!this.fading) return;
    const t = Math.min((now - this.t0) / (SKY_FADE_S * 1000), 1);
    this.cloud = this.c0 + (this.c1 - this.c0) * t;
    this.fog = this.f0 + (this.f1 - this.f0) * t;
    if (t === 1) this.fading = false;
  },

  // About 15 redraws a second while fading
  tick(now) {
    if (!this.fading || now - this.drawn < 66) return;
    this.drawn = now;
    updateSky();
  }
};

export function updateSky() {
  if (!simSky.site) return;

  const inst = skyInstant();
  const s = solarVector(simSky.site.lat, simSky.site.lon, inst);
  simSky.sunAltDeg = s.altDeg;
  sampleScheme(schemes, s.altDeg, shown);

  const day = Math.min(Math.max((s.altDeg + 6) / 12, 0), 1);
  daylight.share = day;
  const c = conditions();
  skyFade.aim(c ? c.cloud / 100 : 0, c && c.kind === 'fog' ? 1 : 0);
  const cloud = skyFade.cloud, fog = skyFade.fog;

  veilSky('overcast', s.altDeg, cloud * day);
  veilSky('fog', s.altDeg, fog * day);

  // Below the horizon the light is off but keeps its direction
  graphics.sunDir.set(s.east, s.up, -s.north).normalize();
  graphics.placeSun();
  graphics.sunTurned();
  groundBake.aim(graphics.sunDir, simSky.site.lat);   // the site places its bins
  sun.color.copy(shown.sun);
  sun.intensity = shown.sunPower * LIGHT_UNIT * (1 - 0.7 * cloud - 0.2 * fog);
  // Not dimmed by cloud, so facades stay readable
  moon.intensity = MOON_MAX * (1 - day);
  // On at dusk and under heavy cloud
  streets.setGlow(Math.min(Math.max(((1 - day) + 0.35 * cloud - 0.3) / 0.45, 0), 1));
  hemi.color.copy(shown.fill);
  hemi.groundColor.copy(shown.bounce);
  hemi.intensity = shown.fillPower * LIGHT_UNIT;

  const hour = simSky.hour;
  const late = hour >= 22 ? 1 - 0.3 * (hour - 22) : hour < 5 ? 0.25 : hour < 7 ? 0.25 + 0.3 * (hour - 5) : 1;
  // A quarter stay on by day
  const [litFrom, litFull] = FACADE_LIGHTS_DEG;
  const dark = Math.max(Math.min(Math.max((litFrom - s.altDeg) / (litFrom - litFull), 0), 1), 0.25);
  facadeLit.value.set(dark * 0.1375 * late, dark * (hour >= 22 || hour < 6 ? 0.3 : 0.9));

  const m = moonVector(simSky.site.lat, simSky.site.lon, inst);
  sunDir.set(s.east, s.up, -s.north).normalize();
  moonDir.set(m.east, m.up, -m.north).normalize();
  const tm = Math.min(Math.max(m.altDeg / MOON_BLEND_DEG, 0), 1);
  moon.position.copy(MOON_FALLBACK).lerp(moonDir, tm).normalize().multiplyScalar(100);
  updateSkyBodies(day, cloud);

  scene.background.copy(shown.haze);
  scene.fog.color.copy(shown.haze);
  syncRain(day);
  invalidate();
}