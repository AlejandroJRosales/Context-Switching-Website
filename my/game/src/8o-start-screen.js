import {
  DEFAULT_SEED, WORLD_SIZES, MAP_SIZE_SCALES, CITY_LADDER, M_PER_IN, LB_PER_KG, PLAYER_CUSTOM
} from './1-config.js';
import {
  feetInches
} from './7b-sim.js';
import {
  cardEl
} from './8m-load-steps.js';
import {
  saveChoice, loadChoice, restoreChoice, radioRow
} from './8l-saved-choices.js';

const cardPages = [...document.querySelectorAll('#card .cardpage')];
export const landingPage = document.getElementById('landingpage');
export function showCardPage(page) {
  for (const p of cardPages) p.classList.toggle('open', p === page);
  cardEl.parentElement.scrollTop = 0;   // the panel scrolls on a short screen, so each page starts at its top
}

let worldSize = 'medium';   // a WORLD_SIZES key
export const seedEl = document.getElementById('seed');

export function seedValue() {
  return seedEl.value || DEFAULT_SEED;
}

export function worldSizeChoice() {
  const { mapSize, people } = WORLD_SIZES[worldSize];
  return { scale: MAP_SIZE_SCALES[mapSize - 1], people, ladder: CITY_LADDER };
}

// Zombies, apocalypse, armed and brainless have no switch, since setNextMode sets them
export const loadOpts = { car: true, terrain: true, people: true, deer: true, plants: true, buildings: true, zombies: false, apocalypse: false, armed: false, brainless: false };
// Survivor false plays Observer, and brainless puts every person on the rule AI
const PLAY_MODES = {
  observer: { survivor: false, zombies: false, apocalypse: false, brainless: false, armed: false },
  zombies: { survivor: true, zombies: true, apocalypse: false, brainless: true, armed: true },
  apocalypse: { survivor: true, zombies: false, apocalypse: true, brainless: true, armed: true }
};
let nextMode = 'observer';   // a PLAY_MODES key
const modeBtns = [...document.querySelectorAll('#moderow .sizebtn[data-play]')];
const modeNotes = [...document.querySelectorAll('#modenotes [data-mode-note]')];
function setNextMode(m) {
  nextMode = m;
  for (const b of modeBtns) {
    const on = b.dataset.play === m;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
  for (const note of modeNotes) note.classList.toggle('on', note.dataset.modeNote === m);
  const pm = PLAY_MODES[m];
  loadOpts.zombies = pm.zombies;
  loadOpts.apocalypse = pm.apocalypse;
  loadOpts.brainless = pm.brainless;
  loadOpts.armed = pm.armed;
}
export const nextPlayMode = () => PLAY_MODES[nextMode];

let playerBody = document.querySelector('.sizebtn.on[data-player]').dataset.player;
let playerSex = document.querySelector('.sizebtn.on[data-sex]').dataset.sex;
let playerType = document.querySelector('.sizebtn.on[data-type]').dataset.type;
const playerCustomEl = document.getElementById('playercustom');
// Range and start come from PLAYER_CUSTOM
const pAgeEl = document.getElementById('pAge'), pFatEl = document.getElementById('pFat'), pHeightEl = document.getElementById('pHeight'), pWeightEl = document.getElementById('pWeight');
// Clicks and slider input bubble up here after each control's own handler, so one listener saves every change
const PLAYER_BODY_KEY = 'playerBody';
const playerRowEl = document.getElementById('playerrow');
const playerSliders = { age: pAgeEl, fat: pFatEl, height: pHeightEl, weight: pWeightEl };
function savePlayerBody() {
  const saved = { body: playerBody, sex: playerSex, type: playerType };
  for (const k in playerSliders) saved[k] = +playerSliders[k].value;
  saveChoice(PLAYER_BODY_KEY, saved);
}
function restorePlayerBody() {
  const saved = loadChoice(PLAYER_BODY_KEY);
  if (saved) restoreChoice([['player', saved.body], ['sex', saved.sex], ['type', saved.type]], playerSliders, saved);
}
// Null for Random, and Custom's weight becomes BMI at its height
export function playerBodyChoice() {
  if (playerBody !== 'custom') return null;
  const heightM = +pHeightEl.value * M_PER_IN, kg = +pWeightEl.value / LB_PER_KG;
  return {
    sex: playerSex, bodyType: playerType, bodyFat: +pFatEl.value / 100, heightM, bmi: kg / (heightM * heightM),
    age: +pAgeEl.value
  };
}
const WORLD_SIZE_KEY = 'worldSize';
function saveWorldSize() {
  saveChoice(WORLD_SIZE_KEY, { size: worldSize });
}
function restoreWorldSize() {
  const saved = loadChoice(WORLD_SIZE_KEY);
  if (saved) restoreChoice([['size', saved.size]], {}, saved);
}

export function bindStartScreen() {
  for (const el of document.querySelectorAll('#more .switch')) {
    if (el.dataset.opt === 'city') continue;   // the City switch picks the world (9-main's setMode), not a build option
    el.addEventListener('click', () => {
      const k = el.dataset.opt;
      loadOpts[k] = !loadOpts[k];
      el.classList.toggle('on', loadOpts[k]);
      el.setAttribute('aria-checked', String(loadOpts[k]));
      el.blur();
    });
  }
  for (const b of modeBtns) b.addEventListener('click', () => { setNextMode(b.dataset.play); b.blur(); });
  setNextMode(nextMode);
  // Digits only, with the default seed when left empty
  seedEl.addEventListener('input', () => {
    const cleaned = seedEl.value.replace(/[^0-9]/g, '');
    if (cleaned !== seedEl.value) seedEl.value = cleaned;
  });
  seedEl.addEventListener('blur', () => { if (!seedEl.value) seedEl.value = DEFAULT_SEED; });
  radioRow('size', v => { worldSize = v; });
  radioRow('player', v => { playerBody = v; });
  radioRow('sex', v => { playerSex = v; });
  radioRow('type', v => { playerType = v; });
  for (const [el, out, [min, max, start], show] of [
    [pAgeEl, 'pAgeOut', PLAYER_CUSTOM.age, v => String(v)],
    [pFatEl, 'pFatOut', PLAYER_CUSTOM.bodyFat, v => `${v}%`],
    [pHeightEl, 'pHeightOut', PLAYER_CUSTOM.heightIn, feetInches],
    [pWeightEl, 'pWeightOut', PLAYER_CUSTOM.weightLb, v => `${v} lb`]
  ]) {
    const outEl = document.getElementById(out);
    el.min = min; el.max = max; el.value = start;
    const sync = () => { outEl.textContent = show(+el.value); };
    el.addEventListener('input', sync);
    sync();
  }
  for (const el of [playerRowEl, playerCustomEl]) {
    el.addEventListener('click', e => { if (e.target.closest('.sizebtn')) savePlayerBody(); });
    el.addEventListener('input', savePlayerBody);
  }
  restorePlayerBody();
  for (const opener of document.querySelectorAll('#card [data-page]')) {
    opener.addEventListener('click', () => { showCardPage(document.getElementById(opener.dataset.page)); opener.blur(); });
  }
  for (const backBtn of document.querySelectorAll('#card .cardpage .back')) {
    backBtn.addEventListener('click', () => { showCardPage(landingPage); backBtn.blur(); });
  }
  document.getElementById('sizerow').addEventListener('click', e => { if (e.target.closest('.sizebtn')) saveWorldSize(); });
  restoreWorldSize();
}