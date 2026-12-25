import * as THREE from 'three';
import {
  HEMI_NIGHT, SKY_DIST, SKY_BODY_DEG, SKY_TEX, SKY_FAR_FRACTION, SKY, SKY_FADE_S, FACADE_LIGHTS_DEG, MOON_MAX,
  MOON_BLEND_DEG
} from './1-config.js';
import {
  invalidate, solarVector, moonVector
} from './2-core.js';
import {
  scene, radialAlphaCanvas, camera, lightUnits, hemi, sun, MOON_FALLBACK, moon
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

const skyCol = new THREE.Color();
const sunCol = new THREE.Color();
const scratch = new THREE.Color();
const OVERCAST = new THREE.Color(0x8b8f96);
// By day the hemisphere light is Tinyworld's ambient
const NIGHT_SKY = new THREE.Color(HEMI_NIGHT.sky), NIGHT_GROUND = new THREE.Color(HEMI_NIGHT.ground);
const FOGGY = new THREE.Color(0xb9bcc0);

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

const sunDir = new THREE.Vector3();
const moonDir = new THREE.Vector3();
const _mx = new THREE.Vector3(), _my = new THREE.Vector3(), _mz = new THREE.Vector3();
const _mBasis = new THREE.Matrix4();

function updateSkyBodies(day, cloud) {
  const e = sunDir.dot(moonDir);
  if (!(Math.abs(e - moonShape) < 0.01)) drawMoon(e);

  const clear = 1 - 0.85 * cloud;
  sunDisc.material.color.copy(sunCol);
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

// A null colour in SKY is Tinyworld's
function sampleSky(alt) {
  let i = 0;
  while (i < SKY.length - 2 && alt > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1];
  const t = Math.min(Math.max((alt - a[0]) / (b[0] - a[0]), 0), 1);
  const pick = (out, hex, tiny) => hex === null ? out.copy(tiny) : out.setHex(hex);
  pick(skyCol, a[1], lightUnits.horizon).lerp(pick(scratch, b[1], lightUnits.horizon), t);
  pick(sunCol, a[2], lightUnits.sunColor).lerp(pick(scratch, b[2], lightUnits.sunColor), t);
  return (a[3] + (b[3] - a[3]) * t) * lightUnits.sunPower;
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
  let power = sampleSky(s.altDeg);

  const day = Math.min(Math.max((s.altDeg + 6) / 12, 0), 1);
  daylight.share = day;
  const c = conditions();
  skyFade.aim(c ? c.cloud / 100 : 0, c && c.kind === 'fog' ? 1 : 0);
  const cloud = skyFade.cloud, fog = skyFade.fog;

  skyCol.lerp(OVERCAST, cloud * 0.65 * day);
  skyCol.lerp(FOGGY, 0.6 * day * fog);
  power *= 1 - 0.7 * cloud - 0.2 * fog;

  // Below the horizon the light is off but keeps its direction
  graphics.sunDir.set(s.east, s.up, -s.north).normalize();
  graphics.placeSun();
  graphics.sunTurned();
  groundBake.aim(graphics.sunDir, simSky.site.lat);   // the site places its bins
  sun.color.copy(sunCol);
  sun.intensity = power;
  // Not dimmed by cloud, so facades stay readable
  moon.intensity = MOON_MAX * (1 - day);
  // On at dusk and under heavy cloud
  streets.setGlow(Math.min(Math.max(((1 - day) + 0.35 * cloud - 0.3) / 0.45, 0), 1));
  hemi.color.copy(NIGHT_SKY).lerp(lightUnits.ambientColor, day);
  hemi.groundColor.copy(NIGHT_GROUND).lerp(lightUnits.bounceColor, day);
  hemi.intensity = HEMI_NIGHT.intensity + (lightUnits.ambientPower - HEMI_NIGHT.intensity) * day;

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

  scene.background.copy(skyCol);
  scene.fog.color.copy(skyCol);
  syncRain(day);
  invalidate();
}
