// Playback only, it reads emitting bodies and never writes them, so sound cannot change the sim
import * as THREE from 'three';
import { SOUND } from './1-config.js';
import { SOUND_MODELS } from './1b-sound-models.js';
import { seededRandom } from './2-core.js';

const _fwd = new THREE.Vector3(), _up = new THREE.Vector3();
// The sim draws from Math.random, so audio drawing there too would shift every creature's draws
const rand = seededRandom(SOUND.randomSeed);

// By the PannerNode's own law, so voices are ranked by what the panner will actually play
function distanceGain(dist, refM = SOUND.distance.refM) {
  const D = SOUND.distance;
  const d = Math.min(Math.max(dist, refM), D.maxM);
  if (D.model === 'linear') return 1 - D.rolloff * (d - refM) / (D.maxM - refM);
  if (D.model === 'exponential') return Math.pow(d / refM, -D.rolloff);
  return refM / (refM + D.rolloff * (d - refM));
}

// Resampled once at the model's smallest breakpoint gap, so a sound sets each band with one setValueCurveAtTime
function curvesOf(model) {
  const bp = model.breakpointsMs, endMs = bp[bp.length - 1];
  let gap = endMs;
  for (let k = 1; k < bp.length; k++) gap = Math.min(gap, bp[k] - bp[k - 1]);
  const n = Math.max(2, Math.round(endMs / Math.max(gap, SOUND.curveMinStepMs)) + 1);
  const curves = model.gains.map(row => {
    const c = new Float32Array(n);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const t = endMs * i / (n - 1);
      while (k < bp.length - 2 && bp[k + 1] < t) k++;
      const s = (t - bp[k]) / (bp[k + 1] - bp[k]);
      c[i] = row[k] + (row[k + 1] - row[k]) * Math.min(1, Math.max(0, s));
    }
    return c;
  });
  return { model, curves, durS: endMs / 1000, versions: [], nextVersion: 0 };   // versions stay empty until renderVersions finishes
}

// White noise through one bandpass and one loudness curve per band, all summed into `into`
function connectBands(ctx, source, played, into, at) {
  const M = played.model;
  for (let i = 0; i < M.bandHz.length; i++) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = M.bandHz[i]; bp.Q.value = M.bandQ;
    const env = ctx.createGain();
    env.gain.setValueCurveAtTime(played.curves[i], at, played.durS);   // holds its last value after the curve ends
    source.connect(bp); bp.connect(env); env.connect(into);
  }
}

// Setting the curves stalls the main thread, so each sound is rendered once at load instead of at every play
function renderVersions(ctx, noise, played, count, tailS) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return;   // every play then sets its own curves
  const rate = ctx.sampleRate, frames = Math.ceil((played.durS + tailS) * rate);
  const offline = new Offline(count, frames, rate);
  // One channel per version, each reading the noise from its own random point
  const from = noise.getChannelData(0), source = offline.createBufferSource();
  source.buffer = offline.createBuffer(count, from.length, rate);
  for (let v = 0; v < count; v++) {
    const start = Math.floor(rand() * from.length), to = source.buffer.getChannelData(v);
    to.set(from.subarray(start));
    to.set(from.subarray(0, start), from.length - start);
  }
  source.loop = true;
  connectBands(offline, source, played, offline.destination, 0);
  source.start(0);
  // The event, not the promise, since older Safari returns none
  offline.oncomplete = ({ renderedBuffer }) => {
    for (let v = 0; v < count; v++) {
      const version = ctx.createBuffer(1, frames, rate);
      version.getChannelData(0).set(renderedBuffer.getChannelData(v));
      played.versions.push(version);
    }
  };
  offline.startRendering();
}

// Integrated from the node's own frequency response up to 100x its cutoff, where it is below -160 dB
function filteredNoiseRms(ctx, filter, cutoffHz) {
  const n = 4096, top = Math.min(ctx.sampleRate / 2, cutoffHz * 100);
  const freqs = new Float32Array(n), mag = new Float32Array(n), phase = new Float32Array(n);
  for (let i = 0; i < n; i++) freqs[i] = (i + 0.5) * top / n;
  filter.getFrequencyResponse(freqs, mag, phase);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += mag[i] ** 4;
  return Math.sqrt((1 / 3) * (2 / ctx.sampleRate) * sum * (top / n));
}

export const audio = {
  ctx: null,
  master: null,
  noise: null,
  enabled: SOUND.onAtLoad,   // off suspends the context, so there is no audio thread work
  paused: false,       // true while settings are open or the tab is hidden
  high: true,          // sets the voice cap and panning model
  voices: [],          // { endS, priority, out, sources } each
  played: {},          // by bandModel name, built at unlock
  lx: 0, ly: 0, lz: 0, // world metres
  // idleAtS is when the start sound hands over to the loop (-1 with none pending), lastSeenS the last carEngine report
  engine: { loop: null, idleAtS: -1, fadeInS: 0, lastSeenS: -Infinity },

  // Must run in a tap, since iOS starts audio only inside a user gesture
  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;   // no Web Audio, so every emit stays a no-op
      const ctx = this.ctx = new Ctx();
      const C = SOUND.compressor, comp = ctx.createDynamicsCompressor();
      comp.threshold.value = C.thresholdDb; comp.knee.value = C.kneeDb; comp.ratio.value = C.ratio;
      comp.attack.value = C.attackS; comp.release.value = C.releaseS;
      this.master = ctx.createGain();
      this.master.gain.value = SOUND.volume;
      this.master.connect(comp);
      comp.connect(ctx.destination);
      // Uniform white noise in [-1, 1], the source every model was fitted against
      const frames = Math.round(SOUND.noiseS * ctx.sampleRate);
      this.noise = ctx.createBuffer(1, frames, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < frames; i++) data[i] = rand() * 2 - 1;
      // The rendered tail must outlast the longest release
      const tailS = Math.max(SOUND.footstep.releaseS, SOUND.gun.releaseS, SOUND.car.releaseS, SOUND.car.startToIdleFadeS);
      for (const name in SOUND_MODELS) {
        if (SOUND_MODELS[name].kind !== 'bandModel') continue;
        this.played[name] = curvesOf(SOUND_MODELS[name]);
        renderVersions(ctx, this.noise, this.played[name], SOUND.readyVersions[name], tailS);
      }
    }
    if (!this.paused && this.ctx.state !== 'running') this.ctx.resume();   // a paused world stays silent until setPaused(false)
  },

  // Suspending stops playing sounds where they are, so unpausing resumes them
  setPaused(paused) {
    this.paused = paused;
    if (!this.ctx) return;
    if (paused) { if (this.ctx.state === 'running') this.ctx.suspend(); }
    else if (this.enabled && this.ctx.state !== 'running') this.ctx.resume();
  },

  setEnabled(on) {
    this.enabled = on;
    if (on) this.unlock();
    else if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  },

  // A reload or reset ends the drive without an exit, so the engine loop stops when the car stops reporting
  update(pos, quat, high) {
    this.high = high;
    const ctx = this.ctx;
    if (!ctx) return;
    const L = ctx.listener;
    _fwd.set(0, 0, -1).applyQuaternion(quat);
    _up.set(0, 1, 0).applyQuaternion(quat);
    if (L.positionX) {
      L.positionX.value = pos.x; L.positionY.value = pos.y; L.positionZ.value = pos.z;
      L.forwardX.value = _fwd.x; L.forwardY.value = _fwd.y; L.forwardZ.value = _fwd.z;
      L.upX.value = _up.x; L.upY.value = _up.y; L.upZ.value = _up.z;
    } else {   // the deprecated setters, for older Safari
      L.setPosition(pos.x, pos.y, pos.z);
      L.setOrientation(_fwd.x, _fwd.y, _fwd.z, _up.x, _up.y, _up.z);
    }
    this.lx = pos.x; this.ly = pos.y; this.lz = pos.z;
    const E = this.engine;
    if (E.loop && ctx.currentTime - E.lastSeenS > SOUND.car.lostAfterS) this.stopEngine(ctx.currentTime, SOUND.car.idleToShutdownFadeS);
  },

  // The flags are checked directly, since suspend() takes effect asynchronously
  emit(type, x, y, z, body) {
    if (!this.enabled || this.paused || !this.ctx || this.ctx.state !== 'running') return;
    if (type === 'footstep') this.footstep(x, y, z, body);
    else if (type === 'gunshot') this.gunshot(x, y, z);
    else if (type === 'carEngine') this.carEngine(x, y, z, body);
    else if (type === 'carStart') this.carStart(x, y, z);
    else if (type === 'carStop') this.carStop(x, y, z);
  },

  reachAt(x, y, z, refM) { return distanceGain(Math.hypot(x - this.lx, y - this.ly, z - this.lz), refM); },

  footstep(x, y, z, body) {
    const F = SOUND.footstep, reach = this.reachAt(x, y, z);
    if (reach * F.outputGain * Math.max(F.gainAtMinMass, F.gainAtMaxMass) < SOUND.cullGain) return;
    const m = F.massRangeKg, share = Math.min(1, Math.max(0, (body.bodyMassKg() - m[0]) / (m[1] - m[0])));
    const gain = F.outputGain * (F.gainAtMinMass + (F.gainAtMaxMass - F.gainAtMinMass) * share);
    if (reach * gain < SOUND.cullGain) return;
    this.playBandModel(this.played[F.model], x, y, z, gain, reach * gain, F.releaseS);
  },

  gunshot(x, y, z) {
    const G = SOUND.gun, heard = this.reachAt(x, y, z, G.refM) * G.outputGain;
    if (heard < SOUND.cullGain) return;
    this.playBandModel(this.played[G.model], x, y, z, G.outputGain, heard, G.releaseS, G.refM);
  },

  carStart(x, y, z) {
    const C = SOUND.car, E = this.engine, now = this.ctx.currentTime;
    if (E.loop) this.stopEngine(now, C.idleToShutdownFadeS);
    const handover = this.playBandModel(this.played[C.startModel], x, y, z, C.outputGain, Infinity, C.startToIdleFadeS);
    E.idleAtS = handover; E.fadeInS = C.startToIdleFadeS;
  },

  // With no loop and no start pending, sound was turned on mid-drive, so the loop starts now
  carEngine(x, y, z, car) {
    const C = SOUND.car, E = this.engine, now = this.ctx.currentTime;
    E.lastSeenS = now;
    if (!E.loop) {
      if (E.idleAtS < 0) { E.idleAtS = now; E.fadeInS = C.lateIdleFadeS; }
      if (now + 0.05 >= E.idleAtS) { E.loop = this.engineLoop(Math.max(now, E.idleAtS), E.fadeInS); E.idleAtS = -1; }
    }
    if (E.loop) E.loop.follow(x, y, z, car.gasShare, now);
  },

  carStop(x, y, z) {
    const C = SOUND.car, now = this.ctx.currentTime;
    this.stopEngine(now, C.idleToShutdownFadeS);
    this.playBandModel(this.played[C.shutdownModel], x, y, z, C.outputGain, Infinity, C.releaseS);
  },

  stopEngine(at, fadeS) {
    const E = this.engine;
    if (E.loop) E.loop.stop(at, fadeS);
    E.loop = null; E.idleAtS = -1;
  },

  // Steals the quietest when full, and false means drop the sound
  takeVoice(priority) {
    const now = this.ctx.currentTime, V = this.voices;
    for (let i = V.length - 1; i >= 0; i--) if (V[i].endS <= now) V.splice(i, 1);
    const cap = this.high ? SOUND.voices.high : SOUND.voices.low;
    if (V.length < cap) return true;
    let q = 0;
    for (let i = 1; i < V.length; i++) if (V[i].priority < V[q].priority) q = i;
    if (V[q].priority >= priority) return false;
    const v = V[q], g = v.out.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now); else g.cancelScheduledValues(now);   // drop its pending release
    g.setTargetAtTime(0, now, SOUND.stealFadeS / 3);   // about 95% gone after stealFadeS
    for (const s of v.sources) s.stop(now + SOUND.stealFadeS);
    V.splice(q, 1);
    return true;
  },

  panner(x, y, z, refM = SOUND.distance.refM) {
    const D = SOUND.distance, p = this.ctx.createPanner();
    p.panningModel = this.high ? SOUND.panning.high : SOUND.panning.low;
    p.distanceModel = D.model; p.refDistance = refM; p.rolloffFactor = D.rolloff; p.maxDistance = D.maxM;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
    p.connect(this.master);
    return p;
  },

  // The release ramps `out`, not the envelopes, since Chrome can start a curve late and a ramp on that param then throws
  playBandModel(played, x, y, z, gain, priority, releaseS, refM = SOUND.distance.refM) {
    if (!this.takeVoice(priority)) return -1;
    const ctx = this.ctx, now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(gain, now);
    out.connect(this.panner(x, y, z, refM));
    const src = ctx.createBufferSource(), ready = played.versions;
    const lastS = now + played.durS, endS = lastS + releaseS;
    out.gain.setValueAtTime(gain, lastS);
    out.gain.linearRampToValueAtTime(0, endS);
    if (ready.length > 0) {
      // Taken in turn, so overlapping sounds never share a version until all have played
      src.buffer = ready[played.nextVersion++ % ready.length];
      src.connect(out);
      src.start(now);
    } else {
      src.buffer = this.noise;
      src.loop = true;
      connectBands(ctx, src, played, out, now);
      src.start(now, rand() * this.noise.duration);   // a random read point keeps overlapping sounds decorrelated
    }
    src.stop(endS);
    this.voices.push({ endS, priority, out, sources: [src] });
    return lastS;
  },

  // The one long-lived chain, outside the voice cap
  engineLoop(when, fadeInS) {
    const ctx = this.ctx, C = SOUND.car, m = SOUND_MODELS[C.idleModel];
    // 1 at idle, and the model's full-gas loudness x drivingGain at revMaxRatio
    const levelExponent = m.levelExponent + Math.log(C.drivingGain) / Math.log(m.revMaxRatio);
    const fade = ctx.createGain();         // fade in and out
    fade.gain.setValueAtTime(0, when);
    fade.gain.linearRampToValueAtTime(C.outputGain, when + Math.max(fadeInS, 0.005));
    const level = ctx.createGain();        // loudness against firing rate
    level.connect(fade);
    const pan = this.panner(this.lx, this.ly, this.lz);
    fade.connect(pan);

    // A sum of A_k cos(k theta + p_k) needs real = A cos p and imag = -A sin p
    const n = m.harmonicAmp.length + 1, real = new Float32Array(n), imag = new Float32Array(n);
    m.harmonicAmp.forEach((a, k) => { real[k + 1] = a * Math.cos(m.harmonicPhase[k]); imag[k + 1] = -a * Math.sin(m.harmonicPhase[k]); });
    const harm = ctx.createOscillator();
    harm.setPeriodicWave(ctx.createPeriodicWave(real, imag, { disableNormalization: true }));
    harm.frequency.value = m.idleHz;
    harm.connect(level);

    // Pulsed at the firing rate, gain = 1 + pulseDepth * cos(theta)
    const src = ctx.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const noiseSum = ctx.createGain();
    for (let i = 0; i < m.bandHz.length; i++) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = m.bandHz[i]; bp.Q.value = m.bandQ;
      const g = ctx.createGain();
      g.gain.value = m.noiseGains[i];
      src.connect(bp); bp.connect(g); g.connect(noiseSum);
    }
    const pulse = ctx.createOscillator();
    pulse.frequency.value = m.idleHz;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = m.pulseDepth;
    pulse.connect(pulseDepth); pulseDepth.connect(noiseSum.gain);
    noiseSum.connect(level);

    // Noise through two lowpasses, scaled so its RMS is wanderFraction of idleHz
    const wanderSrc = ctx.createBufferSource();
    wanderSrc.buffer = this.noise; wanderSrc.loop = true;
    const lp1 = ctx.createBiquadFilter(), lp2 = ctx.createBiquadFilter();
    for (const lp of [lp1, lp2]) { lp.type = 'lowpass'; lp.frequency.value = m.wanderHz; lp.Q.value = Math.SQRT1_2; }
    const wander = ctx.createGain();
    wander.gain.value = (m.wanderFraction * m.idleHz) / filteredNoiseRms(ctx, lp1, m.wanderHz);
    wanderSrc.connect(lp1); lp1.connect(lp2); lp2.connect(wander);
    wander.connect(harm.frequency); wander.connect(pulse.frequency);

    const sources = [harm, pulse, src, wanderSrc];
    let ratioSet = 1;
    harm.start(when); pulse.start(when);
    src.start(when, rand() * this.noise.duration); wanderSrc.start(when, rand() * this.noise.duration);

    return {
      follow(x, y, z, gasShare, at) {
        if (pan.positionX) { pan.positionX.value = x; pan.positionY.value = y; pan.positionZ.value = z; }
        else pan.setPosition(x, y, z);
        const ratio = 1 + (m.revMaxRatio - 1) * gasShare;
        if (Math.abs(ratio - ratioSet) < 1e-3) return;
        ratioSet = ratio;
        harm.frequency.setTargetAtTime(m.idleHz * ratio, at, C.gasSmoothS);
        pulse.frequency.setTargetAtTime(m.idleHz * ratio, at, C.gasSmoothS);
        level.gain.setTargetAtTime(Math.pow(ratio, levelExponent), at, C.gasSmoothS);
      },
      stop(at, fadeS) {
        // Hold whatever the fade-in has reached at `at`, then ramp to 0
        if (fade.gain.cancelAndHoldAtTime) fade.gain.cancelAndHoldAtTime(at);
        else { fade.gain.cancelScheduledValues(at); fade.gain.setValueAtTime(fade.gain.value, at); }
        fade.gain.linearRampToValueAtTime(0, at + fadeS);
        for (const s of sources) s.stop(at + fadeS + 0.05);
      }
    };
  }
};
