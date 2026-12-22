// Imports point down only. Files 1 to 8 declare, and this one starts the game
import * as THREE from 'three';
import {
  EYE_HEIGHT, GAME_START_HOUR, TIMES, SKIES, VITALS_CYCLES, LOW_LABEL_TICKS, HIGH_LABEL_TICKS, LOW_MORE_INFO_TICKS, HIGH_MORE_INFO_TICKS, NPC_TICK_S,
  NPC_TICK_SLACK, LOW_RENDER_FPS, LOW_WATER_FPS, CONFIG, WILDERNESS_STEPS, CITY_STEPS, FEATURES_VERSION,
  CITY_FILE_RADIUS, ELEV_MARGIN, MIX_HABITAT, MIX_BLEND, PICKS, RANDOM_CITIES, KEY_BINDINGS, GRAPHICS_LEVELS
} from './1-config.js';
import {
  loop, sound, invalidate, wake, perfProbe, fmt
} from './2-core.js';
import {
  renderer, camera, perf, msaa, scene, viewPos, viewQuat, resetGroundPlane, cityFileFor, geocode, fetchTerrain,
  fetchCityFile, featuresFrom, makeProjector, fetchBuildings
} from './3-gfx-io.js';
import {
  providers, _surf, groundAt
} from './4-provider.js';
import {
  resetObstacles, occ, cover, streetSpawn, outdoorSpawn, resolveCollisions
} from './5-collision.js';
import {
  IntroWorld, INTRO_SCENE, wildWater, clearLayers, clearWildLayers, groundBake, pebbles, shelters, cityWater, waterClip,
  indoorClip, streets, lampLight, elevation, layers, WildernessWorld, groundMatch, buildCity, buildTerrainBase,
  groundLook, CityWorld
} from './6-worlds.js';
import {
  simSky, plantView, ecosystem, presetHour, personInfoFields, personBodyFields
} from './7b-sim.js';
import {
  updateSky, graphics, plantRenderer, skyChoice, raysEl, RAY_VIS_MODES, labels, healthBars, gfxEl, animalRenderer, blobShadows,
  foodBoxView, visionRays, tracers, placeSkyBodies, avgFps, skyFade, rainTick, rainClock, rainAnimating, conditions,
  clockText, skyInstant, populationText, disposeRain, avgFpsEl
} from './8a-render.js';
import {
  player, facePlayer, play, keys, touchKnob, chaseCam, stance, physique, controls
} from './8b-player-state.js';
import {
  car, setPlayerInCar, parkBesideCabin, placeCar
} from './8c-car.js';
import {
  cat
} from './8d-cat.js';
import {
  game
} from './8e-survivor.js';
import {
  dotEl, povEl, pov, vr
} from './8f-view.js';
import {
  bindCar, updateCarButton
} from './8g-buttons.js';
import {
  bindInventory, survivorHud
} from './8h-survivor-hud.js';
import {
  bindKeys, bindMouseLook, bindMouseButtons, bindTouch, climbEl, knobEl, toggleFly
} from './8i-input.js';
import {
  toggleCar, playerBumps, carHits, playerStep, movementHeld
} from './8j-player-step.js';
import {
  audio
} from './8k-audio.js';
import {
  radioRow
} from './8l-saved-choices.js';
import {
  steps, paint, cardEl
} from './8m-load-steps.js';
import {
  bindDebugReadout
} from './8n-debug-readout.js';
import {
  playerBodyChoice, nextPlayMode, worldSizeChoice, loadOpts, seedValue, seedEl, bindStartScreen, showCardPage, playPage
} from './8o-start-screen.js';

// wake() schedules loop.frame
loop.frame = frame;
// Only a world in play has sound, so the intro scene stays silent
const playSound = audio.emit.bind(audio), noSound = () => {};
function soundInPlay(on) { sound.emit = on ? playSound : noSound; }
simSky.onSkyStep = updateSky;
simSky.onMinute = refreshMoreInfo;

let storedPlace = localStorage.getItem('lastPlace') ? JSON.parse(localStorage.getItem('lastPlace')) : null;
if (storedPlace) {
  document.getElementById('addr').value = storedPlace.label;
}

const panel = document.getElementById('panel');
const addrEl = document.getElementById('addr');
const goEl = document.getElementById('go');
const goLabel = goEl.textContent;   // put back after a 'Try again'
const statEl = document.getElementById('status');
const moreInfoEl = document.getElementById('moreinfo');
const gearEl = document.getElementById('gear');
const settingsEl = document.getElementById('settings');
const timesEl = document.getElementById('times');
const skiesEl = document.getElementById('skies');

function say(msg, isError) {
  statEl.textContent = msg;
  statEl.className = isError ? 'error' : '';
}

document.body.appendChild(renderer.domElement);

// A resize or a restored context loses the picture, so it is drawn again even behind the open settings sheet
let repaintPaused = false;   // true until frame() has redrawn a paused world
function repaint() {
  repaintPaused = settingsOpen();
  invalidate();
}
addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  repaint();
});
renderer.domElement.addEventListener('webglcontextrestored', repaint);
const vitalsEl = document.getElementById('vitals');
const collisionEl = document.getElementById('collision');   // a COLLISION_MODES key, Ragdoll at load
const animalDmgEl = document.getElementById('animaldmg');   // off at load
const hudBtnEl = document.getElementById('hudbtn');
const fsEl = document.getElementById('fs');
const soundEl = document.getElementById('sound');
const newEcoEl = document.getElementById('neweco');
const tintEl = document.getElementById('water-tint');

function loadIntroScene() {
  soundInPlay(false);
  teardownWorld();
  const iw = new IntroWorld();
  iw.build();
  providers.active = iw;
  populate(iw);
  const tz = -new Date().getTimezoneOffset();
  simSky.site = { lat: 40, lon: tz / 60 * 15, offset: tz * 60 };
  iw.prevHour = simSky.hour;
  iw.clock = simSky;   // the clock whose hour teardown gives back
  simSky.hour = GAME_START_HOUR;   // the hour a new game starts at, so the intro has its sun and shadows
  updateSky();
  player.pos.set(0, EYE_HEIGHT, 0);
  player.vel.set(0, 0, 0);
  facePlayer(0, INTRO_SCENE.eye.pitch);
  graphics.apply();
  wake();
}
// The sim's plants report to this renderer
plantView.add = p => plantRenderer.add(p);
plantView.remove = p => plantRenderer.remove(p);
plantView.touch = p => plantRenderer.touch(p);

// Survivor rules run after each tick's contacts. applyCollision adds and removes playerBumps and carHits
ecosystem.afterContacts.push(dt => game.update(dt));
ecosystem.avatar = game.avatar;
bindInventory();   // called here to keep the original listener order
document.getElementById('runNew').addEventListener('click', e => {
  e.currentTarget.blur();
  newEcosystem();   // back to the intro's loading view, which hides the summary
});

bindKeys();   // called here to keep the original listener order

renderer.domElement.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'mouse') return;
  if (!panel.classList.contains('hidden')) return;
  renderer.domElement.requestPointerLock();
});

document.addEventListener('pointerlockchange', () => {
  play.locked = document.pointerLockElement === renderer.domElement;
  if (!play.locked) keys.clear();
  // Esc releasing pointer lock never reaches the page, so losing the lock opens settings
  if (!play.locked && play.active && !game.dead) setSettingsOpen(true);
  wake();
});
bindMouseLook();   // called here to keep the original listener order
bindMouseButtons();

// newEcosystem then loads the next one
function returnToIntro() {
  if (!play.active) return;
  if (play.locked) document.exitPointerLock();
  play.active = false;
  dotEl.classList.remove('on');
  panel.classList.remove('hidden');
  showControls(false);
  syncLaunchChoices();   // the settings may have changed them during play
}

// While the pointer is locked Esc only releases it, which opens the sheet
addEventListener('keydown', e => {
  if (e.code === 'Escape' && !e.repeat && !play.locked && play.active) setSettingsOpen(!settingsOpen());
});
bindTouch();   // called here to keep the original listener order

bindCar(toggleCar);   // called here to keep the original listener order

// A chip applies when the sheet closes, so passing through Ultra on the way to Low costs nothing
const drafts = new Set();   // since the sheet opened, last changed last
function draftSetting(live, show, apply) {
  let drafted;
  const setting = {
    get value() { return drafts.has(setting) ? drafted : live(); },
    choose(value) {
      show(value);
      if (!settingsOpen()) { apply(value); return; }
      drafted = value;
      drafts.delete(setting);   // re-added at the end, so drafts apply in the order they were made
      drafts.add(setting);
    },
    commit() { apply(drafted); }
  };
  return setting;
}
function applyDrafts() {
  const changed = [...drafts];
  drafts.clear();
  for (const setting of changed) setting.commit();
}
const nextIn = (list, current) => list[(list.indexOf(current) + 1) % list.length];
function showPressed(el, on) {
  el.classList.toggle('sel', on);
  el.setAttribute('aria-pressed', String(on));
}
function bindChip(el, setting, next) {
  el.addEventListener('click', () => { setting.choose(next()); el.blur(); });
}
const bindToggle = (el, setting) => bindChip(el, setting, () => !setting.value);

function chips(host, names, live, pick) {
  const showChosen = name => { for (const b of host.children) b.classList.toggle('sel', b.textContent === name); };
  const setting = draftSetting(live, showChosen, name => { pick(name); updateSky(); refreshMoreInfo(); });
  for (const name of names) {
    const b = document.createElement('button');
    b.textContent = name;
    bindChip(b, setting, () => name);
    host.appendChild(b);
  }
  showChosen(live());
}

let timeChoice = 'Game';
chips(timesEl, TIMES, () => timeChoice, n => { timeChoice = n; if (n !== 'Game') simSky.setHour(presetHour(n)); });
chips(skiesEl, Object.keys(SKIES), () => skyChoice.sky, n => { skyChoice.sky = n; });

// Survivor's clock and weather always run, so the choices apply only in Observer
const pauseTimeEl = document.getElementById('pauseTime');
const pauseSkyEl = document.getElementById('pauseSky');
const pauseChosen = { clock: false, weather: false };
function applyPause() {
  simSky.clockPaused = pauseChosen.clock && !game.on;
  simSky.weatherPaused = pauseChosen.weather && !game.on;
}
function pauseChip(el, key) {
  bindToggle(el, draftSetting(() => pauseChosen[key], on => showPressed(el, on), on => {
    pauseChosen[key] = on;
    applyPause();
  }));
}
pauseChip(pauseTimeEl, 'clock');
pauseChip(pauseSkyEl, 'weather');

function backToIntro() {
  if (!play.active || busy) return;
  setSettingsOpen(false);
  returnToIntro();
  showCardPage(null);
  loadIntroScene();   // populate resets the game later
}

for (const id of ['tomenu', 'runIntro']) {
  document.getElementById(id).addEventListener('click', e => {
    e.currentTarget.blur();
    backToIntro();
  });
}

const settingsOpen = () => settingsEl.classList.contains('on');
// Closing applies the drafts and resumes the paused world
function setSettingsOpen(open) {
  const wasOpen = settingsOpen();
  settingsEl.classList.toggle('on', open);
  gearEl.classList.toggle('open', open);
  gearEl.setAttribute('aria-label', open ? 'Close settings' : 'Settings');
  if (wasOpen && !open) { applyDrafts(); wake(); }
  syncAudioPause();
}

// The audio stops whenever the world does
function syncAudioPause() {
  audio.setPaused(document.hidden || (!renderer.xr.isPresenting && settingsOpen()));
}

gearEl.addEventListener('click', () => {
  setSettingsOpen(!settingsOpen());
  gearEl.blur();
});

const view = draftSetting(() => pov.mode, mode => pov.showMode(mode), mode => pov.setMode(mode));
const nextView = () => nextIn(pov.modes(), view.value);
bindChip(povEl, view, nextView);
addEventListener('keydown', e => {
  if (KEY_BINDINGS.view.includes(e.code) && !e.repeat && !e.ctrlKey && !e.metaKey && play.active) view.choose(nextView());
});
const rays = draftSetting(() => labels.rayVisMode, mode => labels.showRayVis(mode), mode => { labels.setRayVis(mode); invalidate(); });
bindChip(raysEl, rays, () => nextIn(RAY_VIS_MODES, rays.value));
// Called from taps only, since iOS starts audio only then, so the chip acts at once rather than as a draft
function setSound(on) {
  audio.setEnabled(on);
  showPressed(soundEl, audio.enabled);
}
showPressed(soundEl, audio.enabled);
soundEl.addEventListener('click', () => { setSound(!audio.enabled); soundEl.blur(); });
const vitalsCycle = () => VITALS_CYCLES[game.on ? 'survivor' : 'observer'];
const showVitals = m => { vitalsEl.textContent = `Vitals: ${vitalsCycle().labels[m]}`; };
function setVitals(m) {
  healthBars.setMode(m);
  showVitals(m);
  invalidate();
}
setVitals(vitalsCycle().start);
const vitals = draftSetting(() => healthBars.mode, showVitals, setVitals);
bindChip(vitalsEl, vitals, () => nextIn(Object.keys(vitalsCycle().labels), vitals.value));
// Off and disabled while the collision mode has no hits
function setAnimalDamage(on) {
  game.animalDamage = on;
  showPressed(animalDmgEl, on);
}
const animalDamage = draftSetting(() => game.animalDamage, on => showPressed(animalDmgEl, on), setAnimalDamage);
bindToggle(animalDmgEl, animalDamage);
const weaponEl = document.createElement('button');
weaponEl.id = 'weapon';
weaponEl.className = animalDmgEl.className.replace(/\bsel\b/, '').trim();   // styled like the Animal damage chip
weaponEl.textContent = 'Weapon';
weaponEl.setAttribute('aria-pressed', 'false');
animalDmgEl.after(weaponEl);
function setWeaponChoice(on) {
  game.chooseWeapon(on);
  showPressed(weaponEl, on);
}
bindToggle(weaponEl, draftSetting(() => game.weaponChoice, on => showPressed(weaponEl, on), setWeaponChoice));

// Turning the chip off ends Immunity, but a gun already given stays
const cheatsEl = document.getElementById('cheats');
const cheatCodeEl = document.getElementById('cheatcode');
const CHEAT_CODES = {   // lowercase code to what it does
  // Observer's gun comes from the Weapon chip, so turn it on first
  gun() { if (!game.on && !game.weaponChoice) setWeaponChoice(true); return game.armCheat(); },
  // Entered again, it turns off
  immunity() { game.immune = !game.immune; return true; }
};
function setCheats(on) {
  cheatsEl.classList.toggle('sel', on);
  cheatsEl.setAttribute('aria-pressed', String(on));
  cheatCodeEl.hidden = !on;
  if (on) cheatCodeEl.focus();
  else { game.immune = false; cheatCodeEl.value = ''; }
}
cheatsEl.addEventListener('click', () => {
  setCheats(cheatCodeEl.hidden);
  cheatsEl.blur();
});
cheatCodeEl.addEventListener('keydown', e => {
  if (e.code !== 'Escape') e.stopPropagation();   // keys here do not steer the player
  if (e.key !== 'Enter') return;
  const code = cheatCodeEl.value.trim().toLowerCase();
  if (Object.hasOwn(CHEAT_CODES, code) && CHEAT_CODES[code]()) cheatCodeEl.value = '';
});

const moreBtnEl = document.getElementById('morebtn');
function showMoreInfo(on) {
  moreInfoEl.hidden = !on;
  showPressed(moreBtnEl, on);
}
moreBtnEl.addEventListener('click', () => {
  showMoreInfo(moreInfoEl.hidden);
  moreBtnEl.blur();
});

bindDebugReadout();   // called here to keep the original listener order

// The Vitals chip still cycles with the HUD off, and the HUD on restores the vitals it turned off
let hudOn = true, raysBeforeHud = 'off', vitalsBeforeHud = VITALS_CYCLES.observer.start;
function setHud(on) {
  if (on === hudOn) return;
  hudOn = on;
  document.body.classList.toggle('hud-off', !hudOn);
  showPressed(hudBtnEl, hudOn);
  if (!hudOn) { vitalsBeforeHud = healthBars.mode; setVitals('off'); }
  else setVitals(vitalsBeforeHud);
  if (!hudOn) { raysBeforeHud = labels.rayVisMode; labels.setRayVis('off'); }
  else labels.setRayVis(raysBeforeHud);
  invalidate();
}
bindToggle(hudBtnEl, draftSetting(() => hudOn, on => showPressed(hudBtnEl, on), setHud));
const quality = draftSetting(() => graphics.level, level => graphics.showLevel(level), level => graphics.choose(level));
bindChip(gfxEl, quality, () => nextIn(GRAPHICS_LEVELS, quality.value));
// Without `hits` the player and car pass through animals. `deathFall` false leaves a dead player's body standing
const COLLISION_MODES = {
  none: { label: 'None', hits: false, ragdolls: false, deathFall: false },
  fall: { label: 'Fall', hits: true, ragdolls: false, deathFall: true },
  ragdoll: { label: 'Ragdoll', hits: true, ragdolls: true, deathFall: true }
};
const COLLISION_ORDER = Object.keys(COLLISION_MODES);
const SURVIVOR_NO_HITS_MODE = 'ragdoll';   // so Survivor plays Ragdoll when None is chosen
let collisionChoice = 'ragdoll';   // a COLLISION_MODES key
function activeCollision() {
  return game.on && !COLLISION_MODES[collisionChoice].hits ? SURVIVOR_NO_HITS_MODE : collisionChoice;
}
function showCollision(choice) {
  collisionEl.textContent = `Collision: ${COLLISION_MODES[choice].label}`;
  animalDmgEl.disabled = !COLLISION_MODES[choice].hits;
}
function applyCollision() {
  const mode = COLLISION_MODES[activeCollision()];
  ecosystem.setRagdolls(mode.ragdolls);
  game.deathFall = mode.deathFall;
  if (!mode.hits) setAnimalDamage(false);   // and showCollision keeps it from being turned on
  for (const hook of [playerBumps, carHits]) {
    const hooked = ecosystem.afterContacts.indexOf(hook);   // -1 while this hook is not registered
    if (mode.hits && hooked < 0) ecosystem.afterContacts.push(hook);
    else if (!mode.hits && hooked >= 0) ecosystem.afterContacts.splice(hooked, 1);
  }
  showCollision(collisionChoice);
}
const collision = draftSetting(() => collisionChoice, showCollision, choice => {
  collisionChoice = choice;
  applyCollision();
  invalidate();
});
bindChip(collisionEl, collision, () => nextIn(COLLISION_ORDER, collision.value));
collisionEl.addEventListener('click', () => { if (!COLLISION_MODES[collision.value].hits) animalDamage.choose(false); });

function fullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
// Landscape lock needs fullscreen, and is skipped where the device has none
const so = screen.orientation;
const canLock = !!(so && typeof so.lock === 'function' && matchMedia('(pointer: coarse)').matches);   // desktop Chrome has lock() but always rejects it
fsEl.addEventListener('click', () => {
  fsEl.blur();
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (fullscreenElement()) { if (exit) Promise.resolve(exit.call(document)).catch(() => { }); return; }
  const root = document.documentElement;
  const req = root.requestFullscreen || root.webkitRequestFullscreen;
  if (req) Promise.resolve(req.call(root)).then(() => { if (canLock) return so.lock('landscape'); }).catch(() => { });
});
const syncFullscreen = () => showPressed(fsEl, !!fullscreenElement());
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('webkitfullscreenchange', syncFullscreen);
newEcoEl.addEventListener('click', () => { newEcoEl.blur(); newEcosystem(); });

function showControls(on) {
  survivorHud.showPanel(on);
  climbEl.classList.toggle('on', on && player.flying);
  gearEl.classList.toggle('on', on);
  if (!on) setSettingsOpen(false);
  updateCarButton();
}
const drawnPos = new THREE.Vector3(NaN, NaN, NaN);
let drawnYaw = NaN, drawnPitch = NaN, drawnCrouch = NaN;
// A draw wanted inside the frame cap waits for the next allowed frame, and sim ticks are unaffected
let drawPending = false, drawnAt = -1e9;
// When the water flow last advanced on Graphics low (LOW_WATER_FPS)
let waterAt = -1e9;
let npcAcc = 0;
let npcElapsed = 0;

// Drawn frames in the current one-second window
let fpsFrames = 0, fpsAt = 0;
let shownFps = 0;

// Runs before endTick, so everything drawn reads the same tick
function drawEcosystem(dt) {
  animalRenderer.update(ecosystem.animals, dt);
  blobShadows.update(ecosystem.animals);
  foodBoxView.render();
  plantRenderer.update(ecosystem.plants);
  healthBars.update(ecosystem.animals);
  if (ecosystem.ticks % (perf.lowPower ? LOW_LABEL_TICKS : HIGH_LABEL_TICKS) === 0) labels.updateTarget();
  visionRays.update(ecosystem.animals);
  tracers.update(ecosystem.projectiles.list);
  if (ecosystem.populationChanged()) refreshMoreInfo();
  if (ecosystem.ticks % (perf.lowPower ? LOW_MORE_INFO_TICKS : HIGH_MORE_INFO_TICKS) === 0) refreshMoreInfo();
}

function frame(now) {
  // JS time from here to the end of the draw
  const tFrame = perfProbe.t();
  loop.rafId = 0;
  const xr = renderer.xr.isPresenting;
  // The world is paused with its last picture up, and a change made in the sheet is drawn once it closes
  if (!xr && settingsOpen()) {
    loop.last = -1;
    simSky.lastNow = 0;
    if (repaintPaused) {
      placeSkyBodies();
      graphics.update(now);
      if (graphics.highOrUltra) msaa.render();
      else renderer.render(scene, camera);
      repaintPaused = false;
    }
    return;
  }
  // The first frame after a sleep has no elapsed time to integrate
  const resumed = loop.last < 0;
  // Unclamped, unlike dt, for avgFps and the perf probe
  const sinceLastMs = resumed ? 0 : now - loop.last;
  const dt = resumed ? 0 : Math.min(Math.max(sinceLastMs / 1000, 0), 0.05);
  // A fresh window after a sleep or pause, so the time asleep is not counted as slow frames
  if (resumed) { fpsFrames = 0; fpsAt = now; }
  else avgFps.ms += sinceLastMs;
  loop.last = now;
  if (xr) vr.poll(dt);
  playerStep(dt);
  if (pov.global) pov.stepGlobal();   // the orbit camera over the player's own placement
  camera.updateMatrixWorld();
  camera.getWorldPosition(viewPos);
  camera.getWorldQuaternion(viewQuat);
  audio.update(viewPos, viewQuat, graphics.highOrUltra);
  if (providers.active) cat.update(dt);
  simSky.update(now);
  skyFade.tick(now);

  const rainDue = rainTick(dt, now);
  // False from a world's load until Go, so the simulation starts only once the player has chosen
  const simRuns = play.active || !!(providers.active && providers.active.drive);
  const npcLive = simRuns && ecosystem.ready && ecosystem.animals.length > 0;
  let npcDue = false;
  if (npcLive) {
    npcAcc += dt;
    npcElapsed += dt;
    if (npcAcc >= NPC_TICK_S - NPC_TICK_SLACK) {
      const tStep = perfProbe.t();
      npcDue = ecosystem.step(npcElapsed);
      perfProbe.add('step', tStep);
      if (npcDue) perfProbe.count('ticks');
      // A provider that drives its own walkers (the intro) only moves them, so only they are drawn
      if (npcDue && providers.active && providers.active.drive) { animalRenderer.update(ecosystem.animals, npcElapsed); blobShadows.update(ecosystem.animals); }
      else if (npcDue) {
        const tDraw = perfProbe.t();
        drawEcosystem(npcElapsed);
        perfProbe.add('drawEcosystem', tDraw);
        ecosystem.endTick();
      }
      // Bank at most one tick, so there is no burst to catch up
      npcAcc = Math.max(-NPC_TICK_SLACK, Math.min(npcAcc - NPC_TICK_S, NPC_TICK_S));
      npcElapsed = 0;
    }
  }
  const posed = !player.pos.equals(drawnPos) || player.yaw !== drawnYaw || player.pitch !== drawnPitch ||
    player.crouchY !== drawnCrouch;
  const wantDraw = xr || posed || loop.sceneDirty || rainDue || npcDue || drawPending;
  const capped = !xr && !graphics.highOrUltra && now - drawnAt < 1000 / LOW_RENDER_FPS - NPC_TICK_SLACK * 1000;
  drawPending = wantDraw && capped;
  // A capped frame leaves the knob dirty for the next draw
  if (touchKnob.dirty && !capped) {
    knobEl.style.transform = `translate(${touchKnob.dx}px, ${touchKnob.dy}px)`;
    touchKnob.dirty = false;
  }
  if (wantDraw && !capped) {
    drawnAt = now;
    placeSkyBodies();
    if (graphics.highOrUltra || now - waterAt >= 1000 / LOW_WATER_FPS) {
      waterAt = now;
      wildWater.update(now * 0.001);
    }
    graphics.update(now);
    if (providers.active) {
      providers.active.surface(viewPos.x, viewPos.z, _surf);
      tintEl.classList.toggle('on', _surf.dip < 0 && viewPos.y < _surf.base);
    }
    const tRender = perfProbe.t();
    if (graphics.highOrUltra && !xr) msaa.render();
    else renderer.render(scene, camera);
    perfProbe.add('render', tRender);
    drawnPos.copy(player.pos); drawnYaw = player.yaw; drawnPitch = player.pitch; drawnCrouch = player.crouchY;
    loop.sceneDirty = false;
    rainClock.drawn = now;
    fpsFrames++;
    avgFps.frames++;
  }
  // 0 on the first frame after a sleep
  if (perfProbe.on) {
    perfProbe.add('frame', tFrame);
    perfProbe.cur.interval = sinceLastMs;
    perfProbe.frameEnd();
  }
  if (now - fpsAt >= 1000) {
    const fps = Math.round(fpsFrames * 1000 / (now - fpsAt));
    if (game.on) avgFps.show();
    else if (fps !== shownFps) { shownFps = fps; refreshMoreInfo(); }
    if (xr) vr.updateHud();
    fpsFrames = 0; fpsAt = now;
  }
  if (xr) return;

  // Falling rain and live NPCs keep the loop awake
  const settled = !posed && (player.grounded || player.flying || player.inCar) && player.vel.y === 0 &&
    car.speed === 0 && !chaseCam.settling && !cat.boarding && !stance.squatting;
  if (settled && !drawPending && !movementHeld() && !rainAnimating() && !npcLive && !simSky.on && !skyFade.fading) {
    loop.last = -1;
    return;
  }
  // A redraw requested during this frame may have scheduled the next one already
  if (!loop.rafId) loop.rafId = requestAnimationFrame(frame);
}

// A hidden tab stops the game outright, and it picks up where it left off
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (loop.rafId) { cancelAnimationFrame(loop.rafId); loop.rafId = 0; }
    loop.last = -1;
    simSky.lastNow = 0;
  } else wake();
  syncAudioPause();
});
wake();

let placeLabel = '';
let buildingCount = 0;

function refreshMoreInfo() {
  if (!providers.active || providers.active.details === false) { perf.setText(moreInfoEl, ''); return; }
  let head;
  if (!providers.active.city) head = `Wilderness, seed ${providers.active.seed}`;
  else {
    head = `${fmt(buildingCount)} buildings ${placeLabel}`;
    head += `, wilderness seed ${providers.active.seed}`;
  }
  const c = conditions(), info = game.on ? -1 : physique.infoKey();
  const sky = simSky.site ? `${clockText(skyInstant())}${c ? '  ' + c.label : ''}` : '';
  const stats = info >= 0 ? [...personInfoFields(info, physique.sex), ...personBodyFields(info, physique.sex, physique.look)] : [];
  const last = [sky, ...stats].filter(Boolean).join(', ');
  const fps = !game.on && shownFps ? `, ${shownFps} fps` : '';
  perf.setText(moreInfoEl, head + '\n' + populationText() + fps + (last ? '\n' + last : ''));
}

let busy = false;
let lastTerrain = null;
let lastQuery = '';
let startMode = 'city';

// The renderers must be ready before the first plant
function populate(provider) {
  game.reset();
  // Each spawned world gives the player a new body
  pov.newBody(playerBodyChoice());
  animalRenderer.init();
  plantRenderer.init(provider.bounds);
  ecosystem.initialize(provider);
  // Write instance data now so compileAsync warms the instance-colour shader
  animalRenderer.update(ecosystem.animals, 0);
  blobShadows.update(ecosystem.animals);
  foodBoxView.render();
  plantRenderer.update(ecosystem.plants);
  if (ecosystem.populationChanged()) refreshMoreInfo();
}

function clearEcosystem() {
  ecosystem.clear();
  animalRenderer.update(ecosystem.animals, 0);
  blobShadows.update(ecosystem.animals);
  plantRenderer.rebuild(ecosystem.plants);
  plantRenderer.update(ecosystem.plants);
  healthBars.update(ecosystem.animals);
  tracers.update(ecosystem.projectiles.list);
  if (ecosystem.populationChanged()) refreshMoreInfo();
}

function teardownWorld() {
  clearEcosystem();
  if (providers.active && providers.active.teardown) providers.active.teardown();
  providers.active = null;
  clearLayers();
  clearWildLayers();
  wildWater.reset();
  groundBake.reset();
  pebbles.reset();
  shelters.reset();
  resetObstacles();
  occ.reset();
  cityWater.reset();
  waterClip.reset();
  indoorClip.reset();
  streets.reset();
  cover.reset();
  lampLight.reset();
  elevation.reset();
  resetGroundPlane();
  simSky.stop();
  skyFade.reset();
  simSky.site = null;
  disposeRain();
  cat.reset();
  car.reset();
  labels.reset();
  placeLabel = ''; buildingCount = 0;
  providers.version++;
  graphics.apply();
}

function setBusy(on) {
  busy = on;
  goEl.disabled = on;
  for (const b of picksEl.querySelectorAll('button')) b.disabled = on;
}

async function finishLoad(provider) {
  steps.start('scene');
  await paint();
  cat.place(provider.companion);
  labels.setRayVis(hudOn ? provider.rays : 'off');
  raysBeforeHud = provider.rays;
  graphics.apply();
  camera.position.copy(player.pos);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  camera.getWorldPosition(viewPos);
  camera.getWorldQuaternion(viewQuat);
  try {
    // High draws into the MSAA target, a different shader variant, so compile for where the scene will be drawn
    if (graphics.highOrUltra && !renderer.xr.isPresenting) renderer.setRenderTarget(msaa.ensure());
    try { await renderer.compileAsync(scene, camera); } finally { renderer.setRenderTarget(null); }
    for (const m of layers) if (m.material && m.material.map) renderer.initTexture(m.material.map);
  } catch (e) {
    // Only the warm-up failed, so the scene still draws and compiles on first use
    console.warn('Shader warm-up failed:', e);
  }
  refreshMoreInfo();
  steps.done('scene');
  steps.finish(true);
  await waitForGo();
  const survivor = nextPlayMode().survivor;
  if (survivor !== game.on) setPlayMode(survivor);
  simSky.start();
  syncSkyset();
  // Every start shows the game's own weather and hour
  timesEl.children[0].click();                                  // the Game chip, which leaves the clock
  if (skyChoice.sky !== 'Game') skiesEl.children[0].click();
  updateSky();
  panel.classList.add('hidden');
  showControls(true);
  say('');
  play.active = true;
  soundInPlay(true);
  dotEl.classList.add('on');
  if (controls.pointerType === 'mouse') renderer.domElement.requestPointerLock();
  invalidate();
}

function populationMade() {
  const made = { human: 0, coyote: 0, deer: 0, zombie: 0, ruled: 0, armed: 0 };
  for (const a of ecosystem.animals) {
    made[a.type]++;
    if (a.zombie) made.zombie++;
    else if (a.type === 'human' && !a.brain) { made.ruled++; if (a.gun) made.armed++; }
  }
  return made;
}
const peopleText = m =>
  `${fmt(m.human)} people: ${fmt(m.human - m.ruled - m.zombie)} with a two-lobe brain, ${fmt(m.ruled)} without (${fmt(m.armed)} armed), ` +
  `${fmt(m.zombie)} zombies`;

// A failure shows on the step it was on, with failText
async function runLoad(stepList, failText, build, onFail = () => {}) {
  setBusy(true);
  say('');
  steps.reset(stepList);
  try {
    teardownWorld();
    const size = worldSizeChoice();
    CONFIG.applySize(size.scale, size.people);
    await build(size.ladder);
  } catch (err) {
    console.error(err);
    const reason = err.message || String(err);
    steps.error(steps.current, reason);
    steps.finish(false);
    say(`${failText} ${reason}`, true);
    onFail();
  } finally {
    setBusy(false);
  }
}

const plannedCount = (plan, type) => plan.reduce((n, g) => n + (g.type === type ? g.count : 0), 0);

// planText gets the planned count per type, and madeText the made one
async function populateWorld(provider, plan, planText, madeText) {
  steps.current = 'people';
  steps.start('people', planText(type => plannedCount(plan, type)));
  await paint();
  populate(provider);
  steps.done('people', madeText(populationMade()));
}

// The car goes beside the doorway, else on the nearest road
function startInCabin(world, pitch, roads, withCar) {
  setPlayerInCar(false);
  const st = world.playerStart();
  player.pos.set(st.x, st.y + EYE_HEIGHT, st.z);
  player.vel.set(0, 0, 0);
  facePlayer(st.yaw, pitch);
  player.grounded = false;
  if (withCar && !parkBesideCabin(world.cabins[0], st.yaw)) placeCar(roads, player.pos.x, player.pos.z);
}

// Open ground when there is no street
function startOnStreet(roads, withCar) {
  setPlayerInCar(false);
  const [sx, sz] = streetSpawn(roads, 0, 0) ?? outdoorSpawn(0, 0);
  player.pos.set(sx, groundAt(sx, sz) + EYE_HEIGHT, sz);
  player.vel.set(0, 0, 0);
  facePlayer(0, 0);
  player.grounded = false;
  resolveCollisions(player.pos);
  if (withCar) placeCar(roads, player.pos.x, player.pos.z);
}

// Nothing is downloaded
async function loadWilderness(seed) {
  if (busy) return;
  const o = { ...loadOpts };
  await runLoad(WILDERNESS_STEPS, 'Failed to build the world.', async () => {
    const w = await buildWilderness(seed, o);
    await populateWorld(w, w.population(),
      planned => `Spawning up to ${fmt(planned('human'))} people, ${fmt(planned('coyote'))} coyotes, ` +
        `${fmt(planned('deer'))} deer and ${fmt(planned('plant'))} plants\u2026`,
      made => `${peopleText(made)}; ${fmt(made.coyote)} coyotes and ` +
        `${fmt(made.deer)} deer; ${fmt(ecosystem.plants.length)} plants.`);

    // With no place, this device's time zone places the sun
    const tz = -new Date().getTimezoneOffset();
    simSky.site = { lat: 40, lon: tz / 60 * 15, offset: tz * 60 };
    updateSky();
    startInCabin(w, -0.3, [], o.car);

    steps.current = 'scene';
    await finishLoad(w);
  });
}

async function buildWilderness(seed, o) {
  steps.current = 'terrain';
  const w = new WildernessWorld(null, seed, o);
  steps.start('terrain', `Seed ${seed}, map size ${CONFIG.scale}\u2026`);
  await paint();
  w.terrainStep();
  providers.active = w;
  const b = w.bounds;
  steps.done('terrain', `${Math.round(b.maxX - b.minX)} \u00d7 ${Math.round(b.maxZ - b.minZ)} m of land from seed ${seed}.`);

  steps.current = 'water';
  steps.start('water');
  await paint();
  w.waterStep();
  steps.done('water', `${w.locations.length} shore points where the water can be seen.`);

  steps.current = 'cabins';
  steps.start('cabins');
  await paint();
  w.cabinStep();
  const pines = w.treeStep();
  steps.done('cabins', `${w.cabins.length} cabins, ${fmt(pines)} pines, ` +
    `${fmt(pebbles.data.length)} pebbles.`);
  return w;
}

// The wilderness grows around the finished city, before the population
async function loadPlace(query) {
  if (busy || !query.trim()) return;
  const o = { ...loadOpts };
  const seed = seedValue();
  lastQuery = query;
  await runLoad(CITY_STEPS, 'Failed to load.', async ladder => {
    const { place, pick } = await resolvePlace(query);
    // Terrain for the largest radius, so it covers whichever Overpass settles on
    const pendingTerrain = startTerrain(place, ladder[0], o.terrain);
    const { features, radius } = await loadFeatures(place, pick, ladder);
    elevation.set(await pendingTerrain);
    const built = await buildMeasuredCity(features, radius, o);
    if (!built) return;
    const world = await growWilderness(features, radius, o, seed);
    await populateCity(world);

    // No time zone is fetched, so estimate it from the longitude to match the sun
    simSky.site = { lat: place.lat, lon: place.lon, offset: Math.round(place.lon / 15) * 3600 };
    updateSky();
    if (world.cabins.length) startInCabin(world, 0, features.roads, o.car);
    else startOnStreet(features.roads, o.car);

    buildingCount = built.count;
    placeLabel = `for ${shortLabel(place)} (${built.skipped} skipped)`;

    steps.current = 'scene';
    await finishLoad(world);
    goEl.textContent = goLabel;
  }, () => { goEl.textContent = 'Try again'; });
}

const shortLabel = place => place.label.split(',').slice(0, 3).join(',').trim();

async function resolvePlace(query) {
  steps.current = 'address';
  // A suggested place carries its own coordinates, so it needs no geocoder
  const pick = cityFileFor(query);
  if (pick) {
    steps.done('address', 'Suggested place, no lookup needed.');
    return { place: { lat: pick.lat, lon: pick.lon, label: pick.label }, pick };
  }
  // The saved label is Nominatim's own, so submitting it again skips the geocoder
  if (storedPlace && storedPlace.v === FEATURES_VERSION && query.trim() === storedPlace.label) {
    steps.done('address', 'Saved place, no lookup needed.');
    return { place: { lat: storedPlace.lat, lon: storedPlace.lon, label: storedPlace.label }, pick };
  }
  steps.start('address', `Looking up "${query.trim()}"\u2026`);
  const place = await geocode(query);
  steps.done('address', `${shortLabel(place)} ` +
    `(${place.lat.toFixed(4)}, ${place.lon.toFixed(4)})`);
  return { place, pick };
}

// Runs beside the map's download, and resolves to null for flat ground
function startTerrain(place, radius, wanted) {
  if (!wanted) {
    steps.off('terrain', 'Turned off; the ground stays flat.');
    return Promise.resolve(null);
  }
  const key = `${place.lat},${place.lon},${radius}`;
  const reused = lastTerrain && lastTerrain.key === key;
  steps.start('terrain', reused ? 'Reusing heights from the last load.' : undefined);
  const grid = reused ? Promise.resolve(lastTerrain.grid) : fetchTerrain(place.lat, place.lon, radius, d => steps.note('terrain', d));
  return grid.then(g => {
    if (g) {
      lastTerrain = { key, grid: g };
      steps.done('terrain', `${g.tiles} tiles, ground from ${g.min.toFixed(1)} to ` +
        `${g.max.toFixed(1)} m around the start, sampled every ${g.step} m.`);
    } else {
      const why = steps.rows.terrain.querySelector('.detail').textContent;
      steps.off('terrain', `${why} Unavailable; the ground stays flat.`);
    }
    return g;
  }).catch(() => { steps.off('terrain', 'Unavailable; the ground stays flat.'); return null; });
}

function cachedFeatures(place, wantedRadius) {
  // Entries saved without `want` were Medium
  const fits = storedPlace && (storedPlace.want ?? 500) === wantedRadius && place.label === storedPlace.label &&
    storedPlace.v === FEATURES_VERSION;
  return fits ? localStorage.getItem('lastFeatures') : null;
}

function cacheFeatures(place, radius, wantedRadius, features) {
  try {
    storedPlace = { label: place.label, lat: place.lat, lon: place.lon, radius, want: wantedRadius, v: FEATURES_VERSION };
    localStorage.setItem('lastPlace', JSON.stringify(storedPlace));
    localStorage.setItem('lastFeatures', JSON.stringify(features));
  } catch (e) {
    // Over quota, so nothing is cached for next time
    localStorage.removeItem('lastFeatures');
    storedPlace = null;
  }
}

// This site's own file or the device cache first, so the public map servers are asked last
async function loadFeatures(place, pick, ladder) {
  steps.current = 'map';
  const cityFile = pick && ladder[0] === CITY_FILE_RADIUS ? pick.file : null;
  let hosted = null;
  if (cityFile) {
    steps.start('map', `Looking for ${cityFile} on this site\u2026`);
    hosted = await fetchCityFile(cityFile);
  }
  const cached = hosted ? null : cachedFeatures(place, ladder[0]);
  let features, radius;
  if (cached) {
    radius = storedPlace.radius;
    steps.done('map', `Loaded from this device's cache (${radius} m radius).`);
    steps.current = 'sort';
    steps.start('sort', 'Reading the cached features\u2026');
    await paint();
    features = JSON.parse(cached);
  } else {
    const map = await fetchMap(place, cityFile, hosted, ladder);
    radius = map.radius;
    steps.current = 'sort';
    steps.start('sort');
    await paint();
    features = featuresFrom(map.json, makeProjector(place.lat, place.lon));
    cacheFeatures(place, radius, ladder[0], features);
  }
  steps.done('sort', `${fmt(features.buildings.length)} buildings, ${fmt(features.roads.length)} roads and paths, ` +
    `${fmt(features.trees.length)} trees, ${fmt(features.places.length)} places.`);
  return { features, radius };
}

async function fetchMap(place, cityFile, hosted, ladder) {
  if (hosted) {
    steps.done('map', `${fmt(hosted.elements.length)} map elements within ${CITY_FILE_RADIUS} m, from ${cityFile} on this site.`);
    return { json: hosted, radius: CITY_FILE_RADIUS };
  }
  if (!cityFile) steps.start('map');
  const map = await fetchBuildings(place.lat, place.lon, ladder, msg => steps.note('map',
    cityFile ? `${cityFile} is not on this site. ${msg}` : msg));
  steps.done('map', `${fmt((map.json.elements || []).length)} map elements within ${map.radius} m.`);
  return map;
}

// Null when none are mapped there
async function buildMeasuredCity(features, radius, o) {
  const measuredHalf = elevation.active ? Math.min(radius + ELEV_MARGIN, elevation.half) : radius;
  // Level the ground under mapped water before anything is draped on it
  if (elevation.active) cityWater.levelGround(features, measuredHalf);

  steps.current = 'build';
  steps.start('build');
  await paint();
  resetObstacles();
  groundMatch.half = measuredHalf;
  const { count, skipped } = buildCity(o.buildings ? features : { ...features, buildings: [] });
  // Painted like the wild ground, so the city sits in the same land
  buildTerrainBase(radius, () => groundLook.apply(new THREE.MeshLambertMaterial(), groundLook.TERRAIN));

  if (!o.buildings) steps.done('build', 'Buildings turned off; streets, ground and trees only.');
  else if (count) {
    steps.done('build', `${fmt(count)} buildings standing` +
      (skipped ? `, ${fmt(skipped)} skipped (slivers or broken outlines).` : '.'));
  } else {
    steps.error('build', `No mapped buildings within ${radius} m.`);
    say(`That spot has no mapped buildings within ${radius} m. Try somewhere more built up.`, true);
    steps.finish(false);
    teardownWorld();
    return null;
  }
  return { count, skipped };
}

async function growWilderness(features, radius, o, seed) {
  const city = new CityWorld(features, radius, o, MIX_HABITAT);
  city.build();
  providers.active = city;
  steps.current = 'wilderness';
  steps.start('wilderness', `Seed ${seed}, map size ${CONFIG.scale}\u2026`);
  await paint();
  const world = new WildernessWorld(city, seed);
  world.terrainStep();
  providers.active = world;
  world.waterStep();
  world.cabinStep();
  const pines = world.treeStep();
  const b = world.bounds;
  steps.done('wilderness', `${Math.round(b.maxX - b.minX)} m square of wilderness from seed ${seed}, blended into the ` +
    `measured ground over ${MIX_BLEND} m; ${world.cabins.length} cabins, ${world.locations.length} shore points, ` +
    `${fmt(pines)} pines.`);
  return world;
}

async function populateCity(world) {
  const plan = world.population();
  if (!plan.some(g => g.count > 0)) {
    clearEcosystem();
    steps.off('people', 'Turned off.');
    return;
  }
  const kinds = [['human', 'people'], ['coyote', 'coyotes'], ['deer', 'deer'], ['plant', 'plants']];
  await populateWorld(world, plan,
    planned => `Spawning up to ${kinds.filter(([type]) => planned(type)).map(([type, name]) => `${fmt(planned(type))} ${name}`).join(', ')}\u2026`,
    made => [
      made.human && peopleText(made),
      made.coyote && `${fmt(made.coyote)} coyotes`,
      made.deer && `${fmt(made.deer)} deer`,
      `${fmt(ecosystem.plants.length)} plants`
    ].filter(Boolean).join(', ') + '.');
}

// The fresh seed is used up when the next world loads
function newEcosystem() {
  if (!providers.active || busy) return;
  const noCity = !providers.active.city;
  const seed = String(Math.floor(Math.random() * 1e12));
  seedEl.value = seed;
  returnToIntro();
  setMode(noCity ? 'wilderness' : 'city');
  if (noCity) loadWilderness(seed);
  else loadPlace(lastQuery);
}

const skysetEl = document.getElementById('skyset');
function syncSkyset() {
  skysetEl.hidden = game.on;
}
let hudBeforeGame = true;
function setPlayMode(survivor) {
  game.on = survivor;
  pov.fitMode();   // Survivor has no Global view
  game.applyWeaponChoice();
  survivorHud.showPanel();
  // A mode without hits plays as SURVIVOR_NO_HITS_MODE in Survivor
  applyCollision();
  // The HUD comes back as it was on leaving Survivor
  if (game.on) { hudBeforeGame = hudOn; setHud(false); }
  else setHud(hudBeforeGame);
  setVitals(vitalsCycle().start);
  syncSkyset();
  applyPause();   // Survivor's clock runs, while Observer's follows the Pause chip
  raysEl.hidden = hudBtnEl.hidden = collisionEl.hidden = animalDmgEl.hidden = weaponEl.hidden = moreBtnEl.hidden = game.on;
  if (game.on) showMoreInfo(false);
  // Observer shows the fps under More instead
  avgFpsEl.hidden = !game.on;
  if (game.on) avgFps.show();
  newEcoEl.textContent = game.on ? 'New game' : 'New ecosystem';
  updateSky();
  refreshMoreInfo();
  // No flying in Survivor
  if (game.on && player.flying) toggleFly();
  updateCarButton();
  wake();
}

applyCollision();

let launchFs = false, launchSound = false;   // the marked choices, applied at Go
radioRow('fullscreen', v => { launchFs = v === 'on'; });
radioRow('sound', v => { launchSound = v === 'on'; });
const markOnOff = (field, on) => document.querySelector(`.sizebtn[data-${field}="${on ? 'on' : 'off'}"]`).click();
const viewBtns = [...document.querySelectorAll('#viewrow .sizebtn[data-view]')];
let launchView = pov.mode;   // a pov.modes key
radioRow('view', mode => { launchView = mode; });
const markView = mode => viewBtns.find(b => b.dataset.view === mode).click();
// A marked view the mode lacks (Global in Zombies) becomes Third, as pov.fitMode does
function fitViewRow() {
  const modes = pov.modes(nextPlayMode().survivor);
  for (const b of viewBtns) b.hidden = !modes.includes(b.dataset.view);
  if (!modes.includes(launchView)) markView('3rd');
}
document.getElementById('moderow').addEventListener('click', fitViewRow);   // after the mode buttons' own handlers
// Shows what is in use, at load and on every return to the intro
function syncLaunchChoices() {
  markOnOff('fullscreen', !!fullscreenElement());
  markOnOff('sound', audio.enabled);
  markView(pov.mode);
  fitViewRow();
}
syncLaunchChoices();

const chooseGoEl = document.getElementById('chooseGo');
function waitForGo() {
  cardEl.classList.add('choosing');
  return new Promise(resolve => {
    chooseGoEl.onclick = () => {
      cardEl.classList.remove('choosing');
      chooseGoEl.onclick = null;
      // Go is the user gesture fullscreen needs
      if (launchFs !== !!fullscreenElement()) fsEl.click();
      if (launchView !== pov.mode) pov.setMode(launchView);
      if (launchSound !== audio.enabled) setSound(!audio.enabled);   // Go is the tap audio needs
      resolve();
    };
  });
}

bindStartScreen();

// Every graphics.apply marks the quality in use, so a settings chip change keeps the row in step
const qualityBtns = [...document.querySelectorAll('#graphicsrow .sizebtn[data-quality]')];
let launchQuality = graphics.level;   // a data-quality key
function markQuality(level) {
  launchQuality = level;
  for (const b of qualityBtns) {
    const on = b.dataset.quality === level;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
}
for (const b of qualityBtns) b.addEventListener('click', () => { markQuality(b.dataset.quality); b.blur(); });
graphics.onApply = () => markQuality(graphics.level);
markQuality(launchQuality);

const citySwitchEl = document.querySelector('#more .switch[data-opt="city"]');
function setMode(m) {
  startMode = m;
  cardEl.dataset.mode = m;
  const on = m === 'city';
  citySwitchEl.classList.toggle('on', on);
  citySwitchEl.setAttribute('aria-checked', String(on));
  say('');
}
function startWorld() {
  graphics.choose(launchQuality);
  showCardPage(playPage);   // a failed load shows Launch again
  audio.unlock();   // inside the tap, so iOS lets the audio context start
  if (startMode === 'wilderness') loadWilderness(seedValue());
  else loadPlace(addrEl.value);
}
citySwitchEl.addEventListener('click', () => {
  if (busy) return;
  setMode(startMode === 'city' ? 'wilderness' : 'city');
  citySwitchEl.blur();
});

seedEl.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  startWorld();
});
goEl.addEventListener('click', startWorld);
// Data-place is the preset's query, or 'custom'
const picksEl = document.getElementById('picks');
const placeCustomEl = picksEl.querySelector('.sizebtn[data-place="custom"]');
for (const [label, query] of PICKS) {
  const b = document.createElement('button');
  b.className = 'sizebtn';
  b.dataset.place = query;
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', 'false');
  b.textContent = label;
  picksEl.insertBefore(b, placeCustomEl);
}
radioRow('place', place => { if (place !== 'custom') addrEl.value = place; });
// The field can hold a file key, an alias or a saved label, so match a preset by its city file's label
const openingLabel = cityFileFor(addrEl.value)?.label ?? addrEl.value;
([...picksEl.querySelectorAll('.sizebtn[data-place]')].find(b => cityFileFor(b.dataset.place)?.label === openingLabel)
  ?? placeCustomEl).click();
const randomCityEl = document.getElementById('randomcity');
randomCityEl.addEventListener('click', () => {
  const otherCities = RANDOM_CITIES.filter(city => city !== addrEl.value);   // so every press changes the address
  addrEl.value = otherCities[Math.floor(Math.random() * otherCities.length)];
  randomCityEl.blur();
});
addrEl.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  startWorld();
});

setMode('city');
loadIntroScene();
graphics.apply();
labels.bind();
vr.bind();