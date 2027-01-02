// The settings sheet, every chip in it and what each one changes. Changes wait as drafts until it closes
import {
  VITALS_CYCLES, TIMES, SKIES, KEY_BINDINGS, GRAPHICS_LEVELS
} from './1-config.js';
import {
  wake, invalidate
} from './2-core.js';
import {
  renderer
} from './3-gfx.js';
import {
  simSky, presetHour
} from './7e-game-sky.js';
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
} from './7s-shown-sky.js';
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
  game
} from './8e-survivor.js';
import {
  pov, povEl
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

export const gearEl = document.getElementById('gear');
const settingsEl = document.getElementById('settings');

// Applied when the sheet closes, so passing through Ultra on the way to Low costs nothing
const drafts = new Set();   // in the order they were last changed
function draftSetting(live, show, apply) {
  let drafted;
  const setting = {
    get value() { return drafts.has(setting) ? drafted : live(); },
    choose(value) {
      show(value);
      if (!settingsOpen()) { apply(value); return; }
      drafted = value;
      drafts.delete(setting);   // re-added at the end, to keep that order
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
export function showPressed(el, on) {
  el.classList.toggle('sel', on);
  el.setAttribute('aria-pressed', String(on));
}
function bindChip(el, setting, next) {
  el.addEventListener('click', () => { setting.choose(next()); el.blur(); });
}
const bindToggle = (el, setting) => bindChip(el, setting, () => !setting.value);
export const settingsOpen = () => settingsEl.classList.contains('on');
export function setSettingsOpen(open) {
  const wasOpen = settingsOpen();
  settingsEl.classList.toggle('on', open);
  gearEl.classList.toggle('open', open);
  gearEl.setAttribute('aria-label', open ? 'Close settings' : 'Settings');
  if (wasOpen && !open) { applyDrafts(); wake(); }
  syncAudioPause();
}

// The audio stops whenever the world does
export function syncAudioPause() {
  audio.setPaused(document.hidden || (!renderer.xr.isPresenting && settingsOpen()));
}

export const timesEl = document.getElementById('times');
export const skiesEl = document.getElementById('skies');
const vitalsEl = document.getElementById('vitals');
export const collisionEl = document.getElementById('collision');   // Ragdoll at load
export const animalDmgEl = document.getElementById('animaldmg');   // off at load
export const hudBtnEl = document.getElementById('hudbtn');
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
// Survivor's clock and weather always run
const pauseTimeEl = document.getElementById('pauseTime');
const pauseSkyEl = document.getElementById('pauseSky');
const pauseChosen = { clock: false, weather: false };
export function applyPause() {
  simSky.clockPaused = pauseChosen.clock && !game.on;
  simSky.weatherPaused = pauseChosen.weather && !game.on;
}
function pauseChip(el, key) {
  bindToggle(el, draftSetting(() => pauseChosen[key], on => showPressed(el, on), on => {
    pauseChosen[key] = on;
    applyPause();
  }));
}

const view = draftSetting(() => pov.mode, mode => pov.showMode(mode), mode => pov.setMode(mode));
const nextView = () => nextIn(pov.modes(), view.value);
const rays = draftSetting(() => rayTargets.rayVisMode, mode => rayTargets.showRayVis(mode), mode => { rayTargets.setRayVis(mode); invalidate(); });
// Only from taps, since iOS starts audio only then, so the chip acts at once rather than as a draft
export function setSound(on) {
  audio.setEnabled(on);
  showPressed(soundEl, audio.enabled);
}
export const vitalsCycle = () => VITALS_CYCLES[game.on ? 'survivor' : 'observer'];
const showVitals = m => { vitalsEl.textContent = `Vitals: ${vitalsCycle().labels[m]}`; };
export function setVitals(m) {
  healthBars.setMode(m);
  showVitals(m);
  invalidate();
}
const vitals = draftSetting(() => healthBars.mode, showVitals, setVitals);
// Disabled while the collision mode has no hits
function setAnimalDamage(on) {
  game.animalDamage = on;
  showPressed(animalDmgEl, on);
}
const animalDamage = draftSetting(() => game.animalDamage, on => showPressed(animalDmgEl, on), setAnimalDamage);
export const weaponEl = document.createElement('button');
function setWeaponChoice(on) {
  game.chooseWeapon(on);
  showPressed(weaponEl, on);
}
const cheatsEl = document.getElementById('cheats');
const cheatCodeEl = document.getElementById('cheatcode');
const CHEAT_CODES = {   // by lowercase code
  // Observer's gun comes from the Weapon chip, so turn it on first
  gun() { if (!game.on && !game.weaponChoice) setWeaponChoice(true); return game.armCheat(); },
  immunity() { game.immune = !game.immune; return true; }
};
// Turning the chip off ends Immunity, but a gun already given stays
function setCheats(on) {
  showPressed(cheatsEl, on);
  cheatCodeEl.hidden = !on;
  if (on) cheatCodeEl.focus();
  else { game.immune = false; cheatCodeEl.value = ''; }
}
export const moreBtnEl = document.getElementById('morebtn');
export function showMoreInfo(on) {
  moreInfo.show(on);
  showPressed(moreBtnEl, on);
}

// The Vitals chip still cycles with the HUD off, and the HUD on restores the vitals it turned off
export let hudOn = true;
let raysBeforeHud = 'off', vitalsBeforeHud = VITALS_CYCLES.observer.start;
export function setWorldRays(mode) {
  rayTargets.setRayVis(hudOn ? mode : 'off');
  raysBeforeHud = mode;
}
export function setHud(on) {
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
// Without `hits` the player and car pass through animals. `deathFall` false leaves a dead player's body standing
const COLLISION_MODES = {
  none: { label: 'None', hits: false, ragdolls: false, deathFall: false },
  fall: { label: 'Fall', hits: true, ragdolls: false, deathFall: true },
  ragdoll: { label: 'Ragdoll', hits: true, ragdolls: true, deathFall: true }
};
const COLLISION_ORDER = Object.keys(COLLISION_MODES);
const SURVIVOR_NO_HITS_MODE = 'ragdoll';   // in place of None
let collisionChoice = 'ragdoll';
function activeCollision() {
  return game.on && !COLLISION_MODES[collisionChoice].hits ? SURVIVOR_NO_HITS_MODE : collisionChoice;
}
function showCollision(choice) {
  collisionEl.textContent = `Collision: ${COLLISION_MODES[choice].label}`;
  animalDmgEl.disabled = !COLLISION_MODES[choice].hits;
}
export function applyCollision() {
  const mode = COLLISION_MODES[activeCollision()];
  ecosystem.setRagdolls(mode.ragdolls);
  game.deathFall = mode.deathFall;
  if (!mode.hits) setAnimalDamage(false);   // showCollision keeps it from being turned on
  for (const hook of [playerBumps, carHits]) {
    const hooked = ecosystem.afterContacts.indexOf(hook);
    if (mode.hits && hooked < 0) ecosystem.afterContacts.push(hook);
    else if (!mode.hits && hooked >= 0) ecosystem.afterContacts.splice(hooked, 1);
  }
  showCollision(collisionChoice);
}
const collisionSetting = draftSetting(() => collisionChoice, showCollision, choice => {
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
  setVitals(vitalsCycle().start);
  bindChip(vitalsEl, vitals, () => nextIn(Object.keys(vitalsCycle().labels), vitals.value));
  bindToggle(animalDmgEl, animalDamage);
  weaponEl.id = 'weapon';
  weaponEl.className = animalDmgEl.className.replace(/\bsel\b/, '').trim();   // styled like the Animal damage chip
  weaponEl.textContent = 'Weapon';
  weaponEl.setAttribute('aria-pressed', 'false');
  animalDmgEl.after(weaponEl);
  bindToggle(weaponEl, draftSetting(() => game.weaponChoice, on => showPressed(weaponEl, on), setWeaponChoice));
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
  moreBtnEl.addEventListener('click', () => {
    showMoreInfo(!moreInfo.shown);
    moreBtnEl.blur();
  });
  bindToggle(hudBtnEl, draftSetting(() => hudOn, on => showPressed(hudBtnEl, on), setHud));
  bindChip(gfxEl, quality, () => nextIn(GRAPHICS_LEVELS, quality.value));
  bindChip(collisionEl, collisionSetting, () => nextIn(COLLISION_ORDER, collisionSetting.value));
  collisionEl.addEventListener('click', () => { if (!COLLISION_MODES[collisionSetting.value].hits) animalDamage.choose(false); });
}
