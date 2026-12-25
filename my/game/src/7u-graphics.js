import * as THREE from 'three';
import {
  EYE_HEIGHT, LOW_PIXEL_RATIO, CAMERA_NEAR, GLOBAL_VIEW, FOG_EDGE, SHADOW_BY_LEVEL, VIEW_BY_LEVEL, LOW_NPC_LOD_DIST,
  LOW_FAR_STAT_DIST, GRAPHICS_KEY, SHADOW_AHEAD, HIGH_NPC_LOD_DIST, HIGH_FAR_STAT_DIST, SHADOW_FOLLOW_STEP, SUN_DIST,
  SHADOWS_ENABLED, DETAIL
} from './1-config.js';
import {
  invalidate
} from './2-core.js';
import {
  renderer, scene, camera, sun, msaa, perf, detailOn, sunShade, savedGraphics, hazeOff, snapToTexels
} from './3-gfx.js';
import {
  providers
} from './4-provider.js';
import {
  ecosystem
} from './7f-sim.js';
import {
  renderInputs
} from './7h-view-frustum.js';
import {
  animalRenderer
} from './7n-animal-renderer.js';

export const gfxEl = document.getElementById('gfx');
export const avgFpsEl = document.getElementById('avg-fps');

export const graphics = {
  level: savedGraphics() ?? 'high',
  get highOrUltra() { return this.level !== 'low'; },
  sunStepCos: 1,       // cosine of the turn before the maps redraw
  _nearBox: { target: new THREE.Vector3() },
  _worldBox: { target: new THREE.Vector3() },
  staticCentreY: 0,    // the player's ground when it was taken
  staticCentreVersion: -1,   // providers.version at that time
  anchor: new THREE.Vector3(Infinity, 0, Infinity),
  sunDir: new THREE.Vector3(-0.5, 1, 0.4).normalize(),
  staticSunDir: new THREE.Vector3(),   // at the last redraw of every static map
  lastRefresh: -1e9,
  force: true,
  staticVersion: -1,
  // At the last map drawn
  nearAnimals: -1,
  _casterSnaps: [],   // one per renderInputs.casters entry, compared exactly
  _aim: new THREE.Vector3(),

  onApply: null,

  shadowsOn() { return SHADOWS_ENABLED && SHADOW_BY_LEVEL[this.level].maps && !!providers.active && providers.active.shadows; },

  showLevel(level) { gfxEl.textContent = `Graphics: ${level}`; },

  apply() {
    const on = this.shadowsOn(), high = this.highOrUltra, S = SHADOW_BY_LEVEL[this.level];
    this.showLevel(this.level);
    const detail = DETAIL.on[this.level];
    detailOn.value = detail ? 1 : 0;
    animalRenderer.humanDetail(detail);
    const pr = Math.min(devicePixelRatio, high ? 2 : LOW_PIXEL_RATIO);
    if (renderer.getPixelRatio() !== pr) renderer.setPixelRatio(pr);
    if (!high) msaa.dispose();
    perf.lowPower = !high;
    perf.npcLodDist = high ? HIGH_NPC_LOD_DIST : LOW_NPC_LOD_DIST;
    perf.farStatDist = high ? HIGH_FAR_STAT_DIST : LOW_FAR_STAT_DIST;
    this.applyView();
    sunShade.uniforms.uHorizonSoft.value = S.hillSoftness;
    if (S.maps) {
      sunShade.setMoverMap(S);
      this.sunStepCos = Math.cos(S.sunStepDeg * Math.PI / 180);
    }
    if (renderer.shadowMap.enabled !== on) {
      renderer.shadowMap.enabled = on;
      scene.traverse(o => { if (o.material) { for (const m of [].concat(o.material)) m.needsUpdate = true; } });
    }
    sun.castShadow = on;
    if (!on) sunShade.staticOff();
    else if (!S.worldMapMax) sunShade.staticOff('world');
    this.force = true;
    this.placeSun();
    invalidate();
    if (this.onApply) this.onApply();
  },

  // The Global view has its own planes and no haze
  applyView() {
    const V = VIEW_BY_LEVEL[this.level], global = renderInputs.globalView();
    const b = providers.active && providers.active.bounds;
    const diagonal = b ? Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) : 0;   // 0 before any world is loaded
    const levelFar = V.far ?? (b ? diagonal + V.farMargin : VIEW_BY_LEVEL.high.far);
    const far = global ? Math.max(levelFar, diagonal / 2 * (GLOBAL_VIEW.maxShare + 1)) : levelFar;
    const near = global ? GLOBAL_VIEW.near : CAMERA_NEAR;
    if (camera.far !== far || camera.near !== near) { camera.far = far; camera.near = near; camera.updateProjectionMatrix(); }
    // With haze off neither the ramp nor Tinyworld's haze applies
    scene.fog.near = far * FOG_EDGE[0];
    scene.fog.far = far * FOG_EDGE[1];
    hazeOff.value = V.haze && !global ? 0 : 1;
    invalidate();
  },

  set(level) {
    if (level === this.level) return;
    this.level = level;
    avgFps.reset();
    this.apply();
  },

  choose(level) {
    this.set(level);
    try { localStorage.setItem(GRAPHICS_KEY, this.level); } catch (e) { }
  },

  // Snapped to whole texels, so shadow edges hold still as the box moves
  placeSun() {
    const a = Number.isFinite(this.anchor.x) ? this.anchor : this.anchor.set(0, 0, 0);
    const texelM = 2 * sun.shadow.camera.right / sun.shadow.mapSize.x;
    snapToTexels(sun.target.position.copy(a), this.sunDir, texelM);
    sun.target.updateMatrixWorld();
    sun.position.copy(sun.target.position).addScaledVector(this.sunDir, SUN_DIST);
  },

  sunTurned() {
    if (this.sunDir.dot(this.staticSunDir) < this.sunStepCos) this.force = true;
  },

  // Holds every caster that can shade its box, at any sun direction
  staticReach(centre, S) {
    const b = providers.active.bounds;
    const farX = Math.max(centre.x - b.minX, b.maxX - centre.x), farZ = Math.max(centre.z - b.minZ, b.maxZ - centre.z);
    return Math.hypot(farX, farZ, S.staticHeightM);
  },

  // Reaches as far toward the sun as the world map's, so ridge trees up-sun shade the box too
  nearBox(S) {
    const box = this._nearBox;
    box.sunDir = this.sunDir;
    box.size = Math.min(S.nearMapMax, renderer.capabilities.maxTextureSize);
    box.softness = S.softness;
    box.target.copy(this.anchor);
    box.half = S.boxHalf;
    const depthPastCentre = sun.shadow.camera.far - SUN_DIST;
    box.distance = this.staticReach(box.target, S) + 1;
    box.near = 1;
    box.far = box.distance + depthPastCentre;
    return box;
  },

  // The centre's height is held for the world, since following the player would shift the map each redraw
  worldBox(S) {
    const box = this._worldBox, b = providers.active.bounds;
    box.sunDir = this.sunDir;
    box.size = Math.min(S.worldMapMax, renderer.capabilities.maxTextureSize);
    box.softness = S.softness;
    if (providers.version !== this.staticCentreVersion) {
      this.staticCentreY = renderInputs.player.pos.y - EYE_HEIGHT;
      this.staticCentreVersion = providers.version;
    }
    box.target.set((b.minX + b.maxX) / 2, this.staticCentreY, (b.minZ + b.maxZ) / 2);
    const reach = this.staticReach(box.target, S);
    box.half = reach;
    box.distance = reach + 1;
    box.near = 1;
    box.far = 2 * reach + 2;
    return box;
  },

  animalsChanged(record) {
    const player = renderInputs.player;
    const moverDist = SHADOW_BY_LEVEL[this.level].moverDist;
    const px = player.pos.x, pz = player.pos.z, r2 = moverDist * moverDist;
    let near = 0, moving = false;
    if (ecosystem.ready) for (const a of ecosystem.animals) {
      if (!a.alive) continue;
      const dx = a.position.x - px, dz = a.position.z - pz;
      if (dx * dx + dz * dz > r2) continue;
      near++;
      if (a.moving) moving = true;
    }
    const changed = moving || near !== this.nearAnimals;
    if (record) this.nearAnimals = near;
    return changed;
  },

  castersChanged(record) {
    let changed = false;
    const movers = renderInputs.casters();
    for (let i = 0; i < movers.length; i++) {
      const o = movers[i], snap = this._casterSnaps[i] ??= new Float64Array(8).fill(NaN);
      const vis = o && o.visible ? 1 : 0;
      const p = o ? o.position : null, q = o ? o.quaternion : null;
      if (record) {
        snap[0] = vis;
        if (vis) { snap[1] = p.x; snap[2] = p.y; snap[3] = p.z; snap[4] = q.x; snap[5] = q.y; snap[6] = q.z; snap[7] = q.w; }
      } else if (snap[0] !== vis || (vis && (snap[1] !== p.x || snap[2] !== p.y || snap[3] !== p.z ||
        snap[4] !== q.x || snap[5] !== q.y || snap[6] !== q.z || snap[7] !== q.w))) changed = true;
    }
    return changed;
  },

  update(now) {
    if (!renderer.shadowMap.enabled) return;
    // No shadows with the sun down, and a redraw when it returns
    if (sun.intensity <= 0) { this.force = true; return; }
    const player = renderInputs.player;
    const aim = this._aim.set(player.pos.x - Math.sin(player.yaw) * SHADOW_AHEAD, player.pos.y - EYE_HEIGHT,
      player.pos.z - Math.cos(player.yaw) * SHADOW_AHEAD);
    const dx = aim.x - this.anchor.x, dz = aim.z - this.anchor.z;
    const moved = !(dx * dx + dz * dz <= SHADOW_FOLLOW_STEP * SHADOW_FOLLOW_STEP);
    const S = SHADOW_BY_LEVEL[this.level];
    // Static maps redraw only when the sun turns, the world changes or the near box moves
    const sunOrWorld = this.force || providers.version !== this.staticVersion;
    const nearDue = sunOrWorld || moved, worldDue = sunOrWorld && S.worldMapMax > 0;
    const due = nearDue || this.castersChanged(false) ||
      (now - this.lastRefresh >= 1000 / S.moverHz && this.animalsChanged(false));
    if (!due) return;
    if (this.force || moved) {
      this.anchor.copy(aim);
      this.placeSun();
      sun.shadow.camera.updateProjectionMatrix();
    }
    sun.shadow.needsUpdate = true;
    // Set here so the record is in the new map's space
    sun.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);
    if (nearDue) sunShade.drawStatic('near', this.nearBox(S));
    if (worldDue) sunShade.drawStatic('world', this.worldBox(S));
    this.staticVersion = providers.version;
    this.animalsChanged(true);
    this.castersChanged(true);
    // Frequent small redraws would otherwise keep the world map behind the sun
    if (sunOrWorld) this.staticSunDir.copy(this.sunDir);
    this.lastRefresh = now;
    this.force = false;
  }
};
// Excludes sleep and pause
export const avgFps = {
  frames: 0, ms: 0,
  reset() { this.frames = 0; this.ms = 0; this.show(); },
  show() {
    perf.setText(avgFpsEl, this.ms < 1000 ? 'Average fps: measuring' :
      `Average ${Math.round(this.frames * 1000 / this.ms)} fps`);
  }
};
