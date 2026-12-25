import * as THREE from 'three';
import {
  MSAA_HALF_FLOAT, DEBUG_PROBE_LAYER, DEBUG_PROBE_PX, HUMAN_TYPE_ID, NPC_BODY_R, NPC_TYPE_IDS, DEBUG_COPY_FEEDBACK_MS
} from './1-config.js';
import {
  perfProbe
} from './2-core.js';
import {
  renderer, scene, MSAA_SAMPLES, sun, sunShade, hemi, moon, camera, msaa, viewPos
} from './3-gfx.js';
import {
  providers
} from './4-provider.js';
import {
  ecosystem
} from './7f-sim.js';
import {
  npcOnScreen
} from './7h-view-frustum.js';
import {
  animalRenderer
} from './7n-animal-renderer.js';
import {
  graphics
} from './7u-graphics.js';

const debugEl = document.getElementById('debug');
const debugInfoEl = document.getElementById('debuginfo');
const debugCopyEl = document.getElementById('debugcopy');
const settingsEl = document.getElementById('settings');
const GAME_VERSION = document.getElementById('gameversion').textContent;
const DEBUG_PROBE_BG = new THREE.Color(1, 0, 1);   // magenta, so any drawn texel counts
const debugErrors = [];
const debugError = msg => { debugErrors.push(msg); if (debugErrors.length > 5) debugErrors.shift(); };
const debugReadout = {
  timer: 0,
  baseRender: null,     // as the game set it up, wrapped only while Debug is on
  mainCalls: -1,        // -1 when none are drawn yet
  mainTris: 0,
  linked: new Map(),    // program id to { ok, log }
  battery: null,        // a BatteryManager, 'reading', 'unavailable', or null when not asked yet
  probe: null,

  show(on) {
    debugInfoEl.hidden = !on;
    debugCopyEl.hidden = !on;
    // On with Debug, so the readout has timings to show
    perfProbe.setOn(on || perfProbe.urlOn);
    // Read once, since its level and charging update live on the object
    if (on && this.battery === null && navigator.getBattery) {
      this.battery = 'reading';
      navigator.getBattery().then(b => { this.battery = b; }, () => { this.battery = 'unavailable'; });
    }
    debugEl.classList.toggle('sel', on);
    debugEl.setAttribute('aria-pressed', String(on));
    clearInterval(this.timer);
    if (!this.baseRender) this.baseRender = renderer.render;
    if (!on) { renderer.render = this.baseRender; return; }
    const base = this.baseRender, self = this;
    renderer.render = function (s, c) {
      base.call(this, s, c);
      if (s === scene) { self.mainCalls = renderer.info.render.calls; self.mainTris = renderer.info.render.triangles; }
    };
    this.refresh();
    this.timer = setInterval(() => this.refresh(), 1000);
  },

  // Estimates are marked est, and Chromium-only reports say so where missing
  quickProbe(size) {
    const P = perfProbe.last;
    const mb = b => (b / 1048576).toFixed(0);
    const busy = P && P.mean.interval > 0 ? `${Math.round(100 * P.mean.frame / P.mean.interval)}% of each frame in its JS (mean)` :
      'frame share needs a perf window';
    // Above one display refresh a large wait points at the GPU, otherwise it is idle
    const wait = P ? `interval - JS = ${Math.max(0, P.median.interval - P.median.frame).toFixed(1)} ms (median; GPU, display sync or idle)` :
      'interval - JS needs a perf window';
    // High draws into the MSAA target, low straight to the canvas
    const samples = graphics.highOrUltra ? MSAA_SAMPLES : 1, px = size.x * size.y;
    // 0 while a map is not made
    const side = target => renderer.shadowMap.enabled && target ? target.width : 0;
    const moverSide = side(sun.shadow.map), nearSide = side(sunShade.statics.near.target);
    const worldSide = side(sunShade.statics.world.target);
    const shadowPx = moverSide * moverSide + nearSide * nearSide + worldSide * worldSide;
    // Two canvas buffers of 4 B, the MSAA samples plus their resolved copy, and shadow maps at 8 B a texel
    const colorB = MSAA_HALF_FLOAT ? 8 : 4;
    const fbBytes = px * 8 + (graphics.highOrUltra ? px * samples * (colorB + 4) + px * colorB : 0) + shadowPx * 8;
    const heap = performance.memory ? `JS heap ${mb(performance.memory.usedJSHeapSize)} of ${mb(performance.memory.jsHeapSizeLimit)} MB` :
      'JS heap: not reported by this browser';
    const B = this.battery;
    const battery = B === null || B === 'reading' ? (navigator.getBattery ? 'reading' : 'not reported by this browser') :
      B === 'unavailable' ? 'not reported' :
      `${Math.round(B.level * 100)}%, ${B.charging ? 'charging' : 'on battery'}` +
      (!B.charging && isFinite(B.dischargingTime) ? `, ~${Math.round(B.dischargingTime / 60)} min left` : '');
    const m = renderer.info.memory;
    return [
      `CPU: ${navigator.hardwareConcurrency || '?'} logical cores | ${busy}`,
      `GPU: ${wait} | ${(px / 1e6).toFixed(2)} M px x ${samples} sample${samples > 1 ? 's' : ''} = ` +
      `${(px * samples / 1e6).toFixed(1)} M samples per frame | shadow maps ${shadowPx ? `movers ${moverSide}^2, near ${nearSide}^2, world ${worldSide ? `${worldSide}^2` : 'off'}` : 'off'}`,
      `Memory: ${heap} | device ${navigator.deviceMemory ? `~${navigator.deviceMemory} GB` : 'not reported'} | ` +
      `framebuffers ~${mb(fbBytes)} MB (est.) | three: ${m.geometries} geometries, ${m.textures} textures`,
      `Battery: ${battery}`
    ];
  },

  glErrors() {
    const gl = renderer.getContext(), out = [];
    let e;
    while ((e = gl.getError()) !== gl.NO_ERROR && out.length < 4) out.push('0x' + e.toString(16));
    return out.join(' ') || 'none';
  },

  // Read once per program, so the game can keep three's own checks off
  link(p) {
    let r = this.linked.get(p.id);
    if (!r) {
      const gl = renderer.getContext(), ok = !!gl.getProgramParameter(p.program, gl.LINK_STATUS);
      const log = ok ? '' : [gl.getProgramInfoLog(p.program), ...(gl.getAttachedShaders(p.program) || []).map(sh => gl.getShaderInfoLog(sh))]
        .filter(Boolean).join(' | ').slice(0, 1500);
      this.linked.set(p.id, r = { ok, log });
    }
    return r;
  },

  programInfo(mat) {
    const p = renderer.properties.get(mat).currentProgram;
    if (!p) return 'not compiled yet';
    const r = this.link(p);
    return `program ${p.id}, linked ${r.ok ? 'yes' : 'NO: ' + r.log}, inputs ` +
      Object.entries(p.getAttributes()).map(([k, v]) => `${k}@${v.location}`).join(' ');
  },

  runProbe(n) {
    if (n === 0) return 'Probe: no detailed people to draw this tick';
    if (renderer.xr.isPresenting) return 'Probe: skipped in VR';
    if (sun.shadow.needsUpdate) return 'Probe: skipped while the shadow map redraws';
    if (!this.probe) {
      animalRenderer.human.mesh.layers.enable(DEBUG_PROBE_LAYER);
      for (const l of [hemi, sun, moon]) l.layers.enable(DEBUG_PROBE_LAYER);
      this.probe = {
        target: new THREE.WebGLRenderTarget(DEBUG_PROBE_PX, DEBUG_PROBE_PX), cam: new THREE.PerspectiveCamera(),
        px: new Uint8Array(DEBUG_PROBE_PX * DEBUG_PROBE_PX * 4)
      };
    }
    const { target, cam, px } = this.probe;
    cam.copy(camera, false);
    cam.layers.set(DEBUG_PROBE_LAYER);
    cam.updateMatrixWorld();
    // The same output encoding as the real frame, so the probe uses the same shader variant
    target.texture.colorSpace = graphics.highOrUltra ? msaa.ensure().texture.colorSpace : THREE.SRGBColorSpace;
    const bg = scene.background, prevTarget = renderer.getRenderTarget();
    scene.background = DEBUG_PROBE_BG;
    this.glErrors();
    renderer.setRenderTarget(target);
    this.baseRender.call(renderer, scene, cam);
    renderer.readRenderTargetPixels(target, 0, 0, DEBUG_PROBE_PX, DEBUG_PROBE_PX, px);
    renderer.setRenderTarget(prevTarget);
    scene.background = bg;
    let drawn = 0;
    for (let i = 0; i < px.length; i += 4) if (!(px[i] > 235 && px[i + 1] < 20 && px[i + 2] > 235)) drawn++;
    return `Probe (detailed people only, your camera, ${DEBUG_PROBE_PX}x${DEBUG_PROBE_PX}): ${drawn} px drawn, GL errors ${this.glErrors()}`;
  },

  refresh() {
    // Held still while you select
    if (!settingsEl.classList.contains('on') || document.activeElement === debugInfoEl) return;
    const lines = [];
    try {
      const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      const yn = b => (b ? 'yes' : 'no'), f3 = a => Array.from(a, v => +v.toFixed(3)).join(', ');
      lines.push(`Nova Orbis ${GAME_VERSION} debug, ${new Date().toISOString()}`,
        `GPU: ${ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)} | ${gl.getParameter(gl.VERSION)} | context lost: ${yn(gl.isContextLost())}`,
        `Browser: ${navigator.userAgent}`,
        `Screen: ${innerWidth}x${innerHeight} css, dpr ${devicePixelRatio}, render scale ${renderer.getPixelRatio()}, buffer ${size.x}x${size.y}`,
        `Limits: attributes ${gl.getParameter(gl.MAX_VERTEX_ATTRIBS)}, texture units ${gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)}, MSAA ${renderer.capabilities.maxSamples}`,
        `Graphics: ${graphics.level} | shadow map ${renderer.shadowMap.enabled ? 'on' : 'off'} | world ${providers.active ? providers.active.kind : 'none'}`,
        `Main render: ${this.mainCalls < 0 ? 'no frame drawn since Debug was turned on' : `${this.mainCalls} draw calls, ${this.mainTris} triangles in the last frame`}`,
        ...perfProbe.summary(),
        ...this.quickProbe(size),
        `GL errors since last refresh: ${this.glErrors()}`);
      if (ecosystem.ready) {
        const H = animalRenderer.human, g = H.geometry, n = g.instanceCount;
        let alive = 0, near = Infinity, nearest = null;
        for (const a of ecosystem.animals) {
          if (!a.alive || a.typeId !== HUMAN_TYPE_ID) continue;
          alive++;
          const d = Math.hypot(a.position.x - viewPos.x, a.position.z - viewPos.z);
          if (d < near) { near = d; nearest = a; }
        }
        const p = nearest && nearest.position;
        lines.push(`People: ${alive} alive, ${n} detailed and ${animalRenderer.passById[HUMAN_TYPE_ID].billboarded} billboards drawn this tick, nearest ` +
          (p ? `${near.toFixed(1)} m, on screen ${yn(npcOnScreen(p.x, p.y, p.z, NPC_BODY_R))}` : 'none'),
          `People mesh: in scene ${yn(H.mesh.parent === scene)}, visible ${yn(H.mesh.visible)}, instance count ${n}, max ${g._maxInstanceCount ?? 'unset'}`,
          `Slot 0: pose [${f3(H.pose.array.subarray(0, 4))}] gait [${f3(H.gait.array.subarray(0, 4))}] look [${f3(H.look.array.subarray(0, 4))}] shape [${f3(H.shape.array.subarray(0, 4))}]`,
          'People shader (lit): ' + this.programInfo(H.mesh.material),
          'People shader (shadow): ' + this.programInfo(H.mesh.customDepthMaterial));
        let failed = 0;
        for (const prog of renderer.info.programs) {
          const r = this.link(prog);
          if (!r.ok) { failed++; lines.push(`FAILED program ${prog.id} (${prog.name}): ${r.log}`); }
        }
        lines.push(`Shaders: ${renderer.info.programs.length} programs, ${failed} failed to link`, this.runProbe(n));
        const rig = t => animalRenderer.meshes[t] ? `near ${animalRenderer.meshes[t].female.legFL.count}, billboards ${animalRenderer.passById[NPC_TYPE_IDS[t]].billboarded}` : 'none';
        lines.push(`Deer drawn: ${rig('deer')} | Coyotes drawn: ${rig('coyote')}`);
      } else lines.push('World: not loaded yet');
    } catch (e) {
      lines.push('Readout error: ' + e.message);
    }
    lines.push('Script errors: ' + (debugErrors.length ? '\n  ' + debugErrors.join('\n  ') : 'none'));
    debugInfoEl.value = lines.join('\n');
  }
};

// The clipboard API is missing or refused on http pages other than localhost, so fall back to the copy command
const debugCopyLabel = debugCopyEl.textContent;
let debugCopyTimer = 0;
function debugCopyDone(ok) {
  debugCopyEl.textContent = ok ? 'Copied' : 'Copy failed';
  clearTimeout(debugCopyTimer);
  debugCopyTimer = setTimeout(() => { debugCopyEl.textContent = debugCopyLabel; }, DEBUG_COPY_FEEDBACK_MS);
}

export function bindDebugReadout() {
  addEventListener('error', e => debugError(`${e.message} (line ${e.lineno})`));
  addEventListener('unhandledrejection', e => debugError('unhandled: ' + (e.reason && e.reason.message || e.reason)));
  debugEl.addEventListener('click', () => {
    debugReadout.show(debugInfoEl.hidden);
    debugEl.blur();
  });
  debugCopyEl.addEventListener('click', () => {
    const text = debugInfoEl.value;
    const fallback = () => {
      debugInfoEl.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      debugCopyDone(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => debugCopyDone(true), fallback);
    else fallback();
    debugCopyEl.blur();
  });
  debugInfoEl.addEventListener('focus', () => debugInfoEl.select());                // one tap selects it all for copying
  debugInfoEl.addEventListener('contextmenu', e => e.stopPropagation());           // keeps the long-press copy menu while playing
  debugInfoEl.addEventListener('keydown', e => { if (e.code !== 'Escape') e.stopPropagation(); });   // keys here do not steer the player
}
