// Every chip in the settings sheet and what it changes
import {
  VITALS_CYCLE, TIMES, SKIES, KEY_BINDINGS, GRAPHICS_LEVELS
} from './1-config.js';
import {
  invalidate
} from './2-core.js';
import {
  simSky, presetHour
} from './7e-sky-clock.js';
import {
  ecosystem
} from './7f-sim.js';
import {
  rayTargets, raysEl, RAY_VIS_MODES
} from './7p-vision-rays.js';
import {
  healthBars
} from './7r-health-bars.js';
import {
  skyChoice
} from './7s-weather-clock.js';
import {
  graphics, gfxEl
} from './7u-graphics.js';
import {
  updateSky
} from './7v-sky.js';
import {
  play
} from './8b-player-state.js';
import {
  playerContact
} from './8e-player-contact.js';
import {
  pov, povEl, POV_MODES
} from './8f-view.js';
import {
  playerBumps, carHits
} from './8j-player-step.js';
import {
  audio
} from './8k-audio.js';
import {
  moreInfo
} from './8q-more-info.js';
import {
  draftSetting, bindChip, showPressed, bindToggle, nextIn, gearEl, settingsOpen, setSettingsOpen
} from './8r-settings-sheet.js';

export const timesEl = document.getElementById('times');
export const skiesEl = document.getElementById('skies');
const vitalsEl = document.getElementById('vitals');
const collisionEl = document.getElementById('collision');   // Ragdoll at load
const animalDmgEl = document.getElementById('animaldmg');   // off at load
const hudBtnEl = document.getElementById('hudbtn');
const soundEl = document.getElementById('sound');

function chips(host, names, live, pick) {
  const showChosen = name => { for (const b of host.children) b.classList.toggle('sel', b.textContent === name); };
  const setting = draftSetting(live, showChosen, name => { pick(name); updateSky(); moreInfo.refresh(); });
  for (const name of names) {
    const b = document.createElement('button');
    b.textContent = name;
    bindChip(b, setting, () => name);
    host.appendChild(b);
  }
  showChosen(live());
}

let timeChoice = 'Game';
const pauseTimeEl = document.getElementById('pauseTime');
const pauseSkyEl = document.getElementById('pauseSky');
const pauseChosen = { clock: false, weather: false };
function applyPause() {
  simSky.clockPaused = pauseChosen.clock;
  simSky.weatherPaused = pauseChosen.weather;
}
function pauseChip(el, key) {
  bindToggle(el, draftSetting(() => pauseChosen[key], on => showPressed(el, on), on => {
    pauseChosen[key] = on;
    applyPause();
  }));
}

const view = draftSetting(() => pov.mode, mode => pov.showMode(mode), mode => pov.setMode(mode));
const nextView = () => nextIn(POV_MODES, view.value);
const rays = draftSetting(() => rayTargets.rayVisMode, mode => rayTargets.showRayVis(mode), mode => { rayTargets.setRayVis(mode); invalidate(); });
// Only from taps, since iOS starts audio only then, so the chip acts at once rather than as a draft
export function setSound(on) {
  audio.setEnabled(on);
  showPressed(soundEl, audio.enabled);
}
const showVitals = m => { vitalsEl.textContent = `Vitals: ${VITALS_CYCLE.labels[m]}`; };
function setVitals(m) {
  healthBars.setMode(m);
  showVitals(m);
  invalidate();
}
const vitals = draftSetting(() => healthBars.mode, showVitals, setVitals);
// Disabled while the collision mode has no hits
function setAnimalDamage(on) {
  playerContact.animalDamage = on;
  showPressed(animalDmgEl, on);
}
const animalDamage = draftSetting(() => playerContact.animalDamage, on => showPressed(animalDmgEl, on), setAnimalDamage);
const moreBtnEl = document.getElementById('morebtn');
function showMoreInfo(on) {
  moreInfo.show(on);
  showPressed(moreBtnEl, on);
}

// The Vitals chip still cycles with the HUD off, and the HUD on restores the vitals it turned off
let hudOn = true, raysBeforeHud = 'off', vitalsBeforeHud = VITALS_CYCLE.start;
export function setWorldRays(mode) {
  rayTargets.setRayVis(hudOn ? mode : 'off');
  raysBeforeHud = mode;
}
function setHud(on) {
  if (on === hudOn) return;
  hudOn = on;
  document.body.classList.toggle('hud-off', !hudOn);
  showPressed(hudBtnEl, hudOn);
  if (!hudOn) { vitalsBeforeHud = healthBars.mode; setVitals('off'); }
  else setVitals(vitalsBeforeHud);
  if (!hudOn) { raysBeforeHud = rayTargets.rayVisMode; rayTargets.setRayVis('off'); }
  else rayTargets.setRayVis(raysBeforeHud);
  invalidate();
}
const quality = draftSetting(() => graphics.level, level => graphics.showLevel(level), level => graphics.choose(level));
// Without `hits` the player and car pass through animals
const COLLISION_MODES = {
  none: { label: 'None', hits: false, ragdolls: false },
  fall: { label: 'Fall', hits: true, ragdolls: false },
  ragdoll: { label: 'Ragdoll', hits: true, ragdolls: true }
};
const COLLISION_ORDER = Object.keys(COLLISION_MODES);
let collisionChoice = 'ragdoll';
function showCollision(choice) {
  collisionEl.textContent = `Collision: ${COLLISION_MODES[choice].label}`;
  animalDmgEl.disabled = !COLLISION_MODES[choice].hits;
}
export function applyCollision() {
  const mode = COLLISION_MODES[collisionChoice];
  ecosystem.setRagdolls(mode.ragdolls);
  if (!mode.hits) setAnimalDamage(false);   // showCollision keeps it from being turned on
  for (const hook of [playerBumps, carHits]) {
    const hooked = ecosystem.afterContacts.indexOf(hook);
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
// Called where the listeners belong in the page's order, since they run in the order they were added
export function bindSettingsChips() {
  gearEl.addEventListener('click', () => {
    setSettingsOpen(!settingsOpen());
    gearEl.blur();
  });
  chips(timesEl, TIMES, () => timeChoice, n => { timeChoice = n; if (n !== 'Game') simSky.setHour(presetHour(n)); });
  chips(skiesEl, Object.keys(SKIES), () => skyChoice.sky, n => { skyChoice.sky = n; });
  pauseChip(pauseTimeEl, 'clock');
  pauseChip(pauseSkyEl, 'weather');
  bindChip(povEl, view, nextView);
  addEventListener('keydown', e => {
    if (KEY_BINDINGS.view.includes(e.code) && !e.repeat && !e.ctrlKey && !e.metaKey && play.active) view.choose(nextView());
  });
  bindChip(raysEl, rays, () => nextIn(RAY_VIS_MODES, rays.value));
  showPressed(soundEl, audio.enabled);
  soundEl.addEventListener('click', () => { setSound(!audio.enabled); soundEl.blur(); });
  setVitals(VITALS_CYCLE.start);
  bindChip(vitalsEl, vitals, () => nextIn(Object.keys(VITALS_CYCLE.labels), vitals.value));
  bindToggle(animalDmgEl, animalDamage);
  moreBtnEl.addEventListener('click', () => {
    showMoreInfo(!moreInfo.shown);
    moreBtnEl.blur();
  });
  bindToggle(hudBtnEl, draftSetting(() => hudOn, on => showPressed(hudBtnEl, on), setHud));
  bindChip(gfxEl, quality, () => nextIn(GRAPHICS_LEVELS, quality.value));
  bindChip(collisionEl, collision, () => nextIn(COLLISION_ORDER, collision.value));
  collisionEl.addEventListener('click', () => { if (!COLLISION_MODES[collision.value].hits) animalDamage.choose(false); });
}
