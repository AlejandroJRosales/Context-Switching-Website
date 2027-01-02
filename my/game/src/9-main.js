// Imports point down only. Files 1 to 8 declare, and this one starts the game
import * as THREE from 'three';
import {
  EYE_HEIGHT, GAME_START_HOUR, LOW_RAY_TARGET_TICKS, HIGH_RAY_TARGET_TICKS, LOW_MORE_INFO_TICKS, HIGH_MORE_INFO_TICKS,
  NPC_TICK_S, NPC_TICK_SLACK, LOW_WATER_FPS, LOW_RENDER_FPS, CONFIG, WILDERNESS_STEPS, CITY_STEPS, PICKS, RANDOM_CITIES,
  TREES_BY_LEVEL
} from './1-config.js';
import {
  loop, sound, invalidate, wake, perfProbe, fmt
} from './2-core.js';
import {
  renderer, camera, perf, msaa, scene, viewPos, viewQuat
} from './3-gfx.js';
import {
  cityFileFor
} from './3e-map-data.js';
import {
  providers, _surf
} from './4-provider.js';
import {
  elevation
} from './6a-heights.js';
import {
  layers
} from './6b-layers.js';
import {
  wildWater
} from './6e-wild-water.js';
import {
  trees
} from './6g-wild-plants.js';
import {
  IntroWorld, INTRO_SCENE
} from './6n-worlds.js';
import {
  simSky
} from './7e-sky-clock.js';
import {
  plantView, ecosystem
} from './7f-sim.js';
import {
  animalRenderer
} from './7n-animal-renderer.js';
import {
  plantRenderer, foodBoxView
} from './7o-plant-renderer.js';
import {
  rayTargets, visionRays, raysEl
} from './7p-vision-rays.js';
import {
  tracers
} from './7q-tracers.js';
import {
  healthBars
} from './7r-health-bars.js';
import {
  skyChoice
} from './7s-weather-clock.js';
import {
  rainTick, rainClock, rainAnimating
} from './7t-rain.js';
import {
  graphics, avgFps, avgFpsEl
} from './7u-graphics.js';
import {
  updateSky, placeSkyBodies, skyFade
} from './7v-sky.js';
import {
  blobShadows
} from './7w-blob-shadows.js';
import {
  alienRenderer
} from './7x-alien-renderer.js';
import {
  player, facePlayer, play, keys, touchKnob, chaseCam, stance, controls
} from './8b-player-state.js';
import {
  car
} from './8c-car.js';
import {
  cat
} from './8d-cat.js';
import {
  game
} from './8e-survivor.js';
import {
  dotEl, vr, pov
} from './8f-view.js';
import {
  bindCar, updatePlayButtons
} from './8g-buttons.js';
import {
  bindInventory, survivorHud
} from './8h-survivor-hud.js';
import {
  bindKeys, bindMouseLook, bindMouseButtons, bindTouch, climbEl, knobEl, toggleFly
} from './8i-input.js';
import {
  toggleCar, playerStep, movementHeld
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
  showCardPage, firstPage, nextPlayMode, worldSizeChoice, loadOpts, seedValue, seedEl, bindStartScreen, launchPage,
  playerPickEl
} from './8o-start-screen.js';
import {
  customFigure, drawCardPictures
} from './8p-card-pictures.js';
import {
  moreInfo
} from './8q-more-info.js';
import {
  settingsOpen, setSettingsOpen, showPressed, gearEl, syncAudioPause
} from './8r-settings-sheet.js';
import {
  bindSettingsChips, timesEl, skiesEl, setWorldRays, collisionEl, animalDmgEl, hudBtnEl, applyPause, vitalsCycle,
  setVitals, weaponEl, moreBtnEl, showMoreInfo, hudOn, setHud, applyCollision, setSound
} from './8s-settings-chips.js';
import {
  storedPlace, shortLabel, resolvePlace, startTerrain, loadFeatures
} from './8t-place-data.js';
import {
  populate, teardownWorld, say, peopleText, populateWorld, startInCabin, buildWilderness, startOnStreet,
  buildMeasuredCity, growWilderness, populateCity
} from './8u-world-builder.js';

loop.frame = frame;
// Only a world in play has sound, so the intro scene stays silent
const playSound = audio.emit.bind(audio), noSound = () => {};
function soundInPlay(on) { sound.emit = on ? playSound : noSound; }
simSky.onSkyStep = updateSky;
simSky.onMinute = () => moreInfo.refresh();
if (storedPlace) {
  document.getElementById('addr').value = storedPlace.label;
}

const panel = document.getElementById('panel');
const addrEl = document.getElementById('addr');
const goEl = document.getElementById('go');
const goLabel = goEl.textContent;   // put back after a 'Try again'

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
const fsEl = document.getElementById('fs');
const newEcoEl = document.getElementById('neweco');
const tintEl = document.getElementById('water-tint');

// With no place known, this device's time zone places the sun
function deviceSite() {
  const minutesEast = -new Date().getTimezoneOffset();
  return { lat: 40, lon: minutesEast / 60 * 15, offset: minutesEast * 60 };
}

function loadIntroScene() {
  soundInPlay(false);
  teardownWorld();
  const iw = new IntroWorld();
  iw.build();
  providers.active = iw;
  populate(iw);
  simSky.site = deviceSite();
  iw.prevHour = simSky.hour;
  iw.clock = simSky;   // gets its hour back at teardown
  simSky.hour = GAME_START_HOUR;   // so the intro has its sun and shadows
  updateSky();
  player.pos.set(0, EYE_HEIGHT, 0);
  player.vel.set(0, 0, 0);
  facePlayer(0, INTRO_SCENE.eye.pitch);
  graphics.apply();
  wake();
}
plantView.add = p => plantRenderer.add(p);
plantView.remove = p => plantRenderer.remove(p);
plantView.touch = p => plantRenderer.touch(p);

// applyCollision adds playerBumps and carHits to the same list
ecosystem.afterContacts.push(dt => game.update(dt));
ecosystem.avatar = game.avatar;
bindInventory();   // the binds sit between other listeners, since listeners run in the order they were added
document.getElementById('runNew').addEventListener('click', e => {
  e.currentTarget.blur();
  newEcosystem();   // back to the intro's loading view, which hides the summary
});

bindKeys();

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
bindMouseLook();
bindMouseButtons();

function returnToIntro() {
  if (!play.active) return;
  if (play.locked) document.exitPointerLock();
  play.active = false;
  dotEl.classList.remove('on');
  panel.classList.remove('hidden');
  showControls(false);
  syncStartSettings();   // the settings may have changed them during play
}

// While the pointer is locked Esc only releases it, which opens the sheet
addEventListener('keydown', e => {
  if (e.code === 'Escape' && !e.repeat && !play.locked && play.active) setSettingsOpen(!settingsOpen());
});
bindTouch();

bindCar(toggleCar);

bindSettingsChips();
bindDebugReadout();

function fullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
// Landscape lock needs fullscreen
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
const syncFullscreen = () => { showPressed(fsEl, !!fullscreenElement()); markFullscreen(); };
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('webkitfullscreenchange', syncFullscreen);
function backToIntro() {
  if (!play.active || busy) return;
  setSettingsOpen(false);
  returnToIntro();
  showCardPage(firstPage);
  loadIntroScene();   // populate resets the game later
}

for (const id of ['tomenu', 'runIntro']) {
  document.getElementById(id).addEventListener('click', e => {
    e.currentTarget.blur();
    backToIntro();
  });
}

newEcoEl.addEventListener('click', () => { newEcoEl.blur(); newEcosystem(); });

function showControls(on) {
  survivorHud.showPanel(on);
  climbEl.classList.toggle('on', on && player.flying);
  gearEl.classList.toggle('on', on);
  if (!on) setSettingsOpen(false);
  updatePlayButtons();
}
const drawnPos = new THREE.Vector3(NaN, NaN, NaN);
let drawnYaw = NaN, drawnPitch = NaN, drawnCrouch = NaN;
// A draw wanted inside the frame cap waits for the next allowed frame, and sim ticks are unaffected
let drawPending = false, drawnAt = -1e9;
let waterAt = -1e9;
let npcAcc = 0;
let npcElapsed = 0;

let fpsFrames = 0, fpsAt = 0;

// Runs before endTick, so everything drawn reads the same tick
function drawEcosystem(dt) {
  animalRenderer.update(ecosystem.animals, dt);
  alienRenderer.update(dt);
  blobShadows.update(ecosystem.animals);
  foodBoxView.render();
  plantRenderer.update(ecosystem.plants);
  healthBars.update(ecosystem.animals);
  if (ecosystem.ticks % (perf.lowPower ? LOW_RAY_TARGET_TICKS : HIGH_RAY_TARGET_TICKS) === 0) rayTargets.updateTarget();
  visionRays.update(ecosystem.animals);
  tracers.update(ecosystem.projectiles.list);
  if (ecosystem.populationChanged()) moreInfo.refresh();
  if (ecosystem.ticks % (perf.lowPower ? LOW_MORE_INFO_TICKS : HIGH_MORE_INFO_TICKS) === 0) moreInfo.refresh();
}

// Gives whether a tick ran
function stepEcosystem(dt) {
  npcAcc += dt;
  npcElapsed += dt;
  if (npcAcc < NPC_TICK_S - NPC_TICK_SLACK) return false;
  const tStep = perfProbe.t();
  const ticked = ecosystem.step(npcElapsed);
  perfProbe.add('step', tStep);
  if (ticked) {
    perfProbe.count('ticks');
    // A provider that drives its own walkers (the intro) only moves them, so only they are drawn
    if (providers.active && providers.active.drive) { animalRenderer.update(ecosystem.animals, npcElapsed); blobShadows.update(ecosystem.animals); }
    else {
      const tDraw = perfProbe.t();
      drawEcosystem(npcElapsed);
      perfProbe.add('drawEcosystem', tDraw);
      ecosystem.endTick();
    }
  }
  // Bank at most one tick, so there is no burst to catch up
  npcAcc = Math.max(-NPC_TICK_SLACK, Math.min(npcAcc - NPC_TICK_S, NPC_TICK_S));
  npcElapsed = 0;
  return ticked;
}

function renderScene(xr) {
  if (graphics.highOrUltra && !xr) msaa.render();
  else renderer.render(scene, camera);
}

function drawWorld(now, xr) {
  customFigure.redraw();
  placeSkyBodies();
  if (graphics.highOrUltra || now - waterAt >= 1000 / LOW_WATER_FPS) {
    waterAt = now;
    wildWater.update(now * 0.001);
  }
  graphics.update(now);
  trees.update(viewPos, TREES_BY_LEVEL[graphics.level]);
  if (providers.active) {
    providers.active.surface(viewPos.x, viewPos.z, _surf);
    tintEl.classList.toggle('on', _surf.dip < 0 && viewPos.y < _surf.base);
  }
  const tRender = perfProbe.t();
  renderScene(xr);
  perfProbe.add('render', tRender);
}

function showFps(now, xr) {
  const fps = Math.round(fpsFrames * 1000 / (now - fpsAt));
  if (game.on) avgFps.show();
  else if (fps !== moreInfo.fps) { moreInfo.fps = fps; moreInfo.refresh(); }
  if (xr) vr.updateHud();
  fpsFrames = 0; fpsAt = now;
}

function frame(now) {
  const tFrame = perfProbe.t();
  loop.rafId = 0;
  const xr = renderer.xr.isPresenting;
  // The last picture stays up, and a change made in the sheet is drawn once it closes
  if (!xr && settingsOpen()) {
    loop.last = -1;
    simSky.lastNow = 0;
    if (repaintPaused) {
      placeSkyBodies();
      graphics.update(now);
      renderScene(xr);
      repaintPaused = false;
    }
    return;
  }
  // The first frame after a sleep has no elapsed time to integrate
  const resumed = loop.last < 0;
  // Unclamped, unlike dt, for avgFps and the perf probe
  const sinceLastMs = resumed ? 0 : now - loop.last;
  const dt = resumed ? 0 : Math.min(Math.max(sinceLastMs / 1000, 0), 0.05);
  // A fresh window, so the time asleep is not counted as slow frames
  if (resumed) { fpsFrames = 0; fpsAt = now; }
  else avgFps.ms += sinceLastMs;
  loop.last = now;
  if (xr) vr.poll(dt);
  playerStep(dt);
  if (pov.global) pov.stepGlobal();
  camera.updateMatrixWorld();
  camera.getWorldPosition(viewPos);
  camera.getWorldQuaternion(viewQuat);
  audio.update(viewPos, viewQuat, graphics.highOrUltra);
  if (providers.active) cat.update(dt);
  simSky.update(now);
  skyFade.tick(now);

  const rainDue = rainTick(dt, now);
  // False until Go, so the simulation starts only once the player has chosen
  const simRuns = play.active || !!(providers.active && providers.active.drive);
  const npcLive = simRuns && ecosystem.ready && ecosystem.animals.length > 0;
  const npcDue = npcLive && stepEcosystem(dt);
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
    drawWorld(now, xr);
    drawnPos.copy(player.pos); drawnYaw = player.yaw; drawnPitch = player.pitch; drawnCrouch = player.crouchY;
    loop.sceneDirty = false;
    rainClock.drawn = now;
    fpsFrames++;
    avgFps.frames++;
  }
  if (perfProbe.on) {
    perfProbe.add('frame', tFrame);
    perfProbe.cur.interval = sinceLastMs;
    perfProbe.frameEnd();
  }
  if (now - fpsAt >= 1000) showFps(now, xr);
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

let busy = false;
let lastQuery = '';
let startMode = 'city';

function setBusy(on) {
  busy = on;
  goEl.disabled = on;
  for (const b of picksEl.querySelectorAll('button')) b.disabled = on;
}

async function finishLoad(provider) {
  steps.start('scene');
  await paint();
  cat.place(provider.companion);
  setWorldRays(provider.rays);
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
  moreInfo.refresh();
  steps.done('scene');
  steps.finish(true);
  await waitForGo();
  const survivor = nextPlayMode().survivor;
  if (survivor !== game.on) setPlayMode(survivor);
  simSky.start();
  syncSkyset();
  // Every start shows the game's own weather and hour
  timesEl.children[0].click();                                  // leaves the clock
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

// `failText` shows on the step it failed on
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

async function loadWilderness(seed) {
  if (busy) return;
  const o = { ...loadOpts };
  await runLoad(WILDERNESS_STEPS, 'Failed to build the world.', async () => {
    const w = await buildWilderness(seed, o);
    await populateWorld(w, w.population(),
      planned => `Spawning up to ${fmt(planned('human'))} people, ${fmt(planned('coyote'))} coyotes, ` +
        `${fmt(planned('deer'))} deer and ${fmt(planned('plant'))} plants\u2026`,
      made => `${peopleText(made)}; ${fmt(made.coyote)} coyotes and ` +
        `${fmt(made.deer)} deer${made.alien ? `; ${fmt(made.alien)} aliens` : ''}; ${fmt(ecosystem.plants.length)} plants.`);

    simSky.site = deviceSite();
    updateSky();
    startInCabin(w, -0.3, [], o.car);

    steps.current = 'scene';
    await finishLoad(w);
  });
}

async function loadPlace(query) {
  if (busy || !query.trim()) return;
  const o = { ...loadOpts };
  const seed = seedValue();
  lastQuery = query;
  await runLoad(CITY_STEPS, 'Failed to load.', async ladder => {
    const { place, pick } = await resolvePlace(query);
    // For the largest radius, so it covers whichever Overpass settles on
    const pendingTerrain = startTerrain(place, ladder[0], o.terrain);
    const { features, radius } = await loadFeatures(place, pick, ladder);
    elevation.set(await pendingTerrain);
    const built = await buildMeasuredCity(features, radius, o);
    if (!built) return;
    const world = await growWilderness(features, radius, o, seed);
    await populateCity(world);

    // Estimated from the longitude to match the sun, since no time zone is fetched
    simSky.site = { lat: place.lat, lon: place.lon, offset: Math.round(place.lon / 15) * 3600 };
    updateSky();
    if (world.cabins.length) startInCabin(world, 0, features.roads, o.car);
    else startOnStreet(features.roads, o.car);

    moreInfo.buildingCount = built.count;
    moreInfo.placeLabel = `for ${shortLabel(place)} (${built.skipped} skipped)`;

    steps.current = 'scene';
    await finishLoad(world);
    goEl.textContent = goLabel;
  }, () => { goEl.textContent = 'Try again'; });
}

// The fresh seed is for the next world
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
  applyCollision();
  // Comes back as it was on leaving Survivor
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
  newEcoEl.hidden = !game.on;
  updateSky();
  moreInfo.refresh();
  if (game.on && player.flying) toggleFly();
  updatePlayButtons();
  wake();
}

applyCollision();

let goFullscreen = false, goSound = false;   // applied at Go
radioRow('fullscreen', v => { goFullscreen = v === 'on'; });
radioRow('sound', v => { goSound = v === 'on'; });
const markChoice = (field, value) => document.querySelector(`button[data-${field}="${value}"]`).click();
const markFullscreen = () => markChoice('fullscreen', fullscreenElement() ? 'on' : 'off');
let goView = pov.mode;   // applied at Go, because Global would take over the intro's camera
radioRow('view', mode => { goView = mode; });
function syncStartSettings() {
  markFullscreen();
  markChoice('sound', audio.enabled ? 'on' : 'off');
  markChoice('view', pov.mode);
}
syncStartSettings();

const chooseGoEl = document.getElementById('chooseGo');
function waitForGo() {
  cardEl.classList.add('choosing');
  return new Promise(resolve => {
    chooseGoEl.onclick = () => {
      cardEl.classList.remove('choosing');
      chooseGoEl.onclick = null;
      // Go is the tap that fullscreen and audio need
      if (goFullscreen !== !!fullscreenElement()) fsEl.click();
      if (goSound !== audio.enabled) setSound(goSound);
      pov.setMode(pov.modes(nextPlayMode().survivor).includes(goView) ? goView : '3rd');   // only Observer has Global
      resolve();
    };
  });
}

bindStartScreen();

// Every graphics.apply marks the quality in use, so a settings chip change keeps the row in step
const qualityBtns = [...document.querySelectorAll('#graphicsrow .sizebtn[data-quality]')];
function markQuality(level) {
  for (const b of qualityBtns) {
    const on = b.dataset.quality === level;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
}
for (const b of qualityBtns) b.addEventListener('click', () => { graphics.choose(b.dataset.quality); b.blur(); });
graphics.onApply = () => markQuality(graphics.level);
markQuality(graphics.level);

const citySwitchEl = document.querySelector('#worldoptions .switch[data-opt="city"]');
function setMode(m) {
  startMode = m;
  cardEl.dataset.mode = m;
  const on = m === 'city';
  citySwitchEl.classList.toggle('on', on);
  citySwitchEl.setAttribute('aria-checked', String(on));
  say('');
}
function startWorld() {
  showCardPage(launchPage);   // shows Launch again
  audio.unlock();   // inside the tap, so iOS lets the audio context start
  if (startMode === 'wilderness') loadWilderness(seedValue());
  else loadPlace(addrEl.value);
}
citySwitchEl.addEventListener('click', () => {
  if (busy) return;
  setMode(startMode === 'city' ? 'wilderness' : 'city');
  citySwitchEl.blur();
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

setMode('city');
loadIntroScene();
graphics.apply();
drawCardPictures();
for (const change of ['click', 'input']) playerPickEl.addEventListener(change, () => customFigure.change());   // after the rows' own handlers
rayTargets.bind();
vr.bind();
