// 8o-start-screen.js: START SCREEN, the choices made before a load (options, mode, seed, world size, player body), saved
// between visits. Main reads them through worldSizeChoice, seedValue, loadOpts, nextPlayMode and playerBodyChoice.
// May import 1-config.js to 8n-debug-readout.js.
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

// CARD PAGES. Play, Options and Credits open in place of the main menu, and Custom city, Custom player and world Options in
// place of Play. Back returns to the page named in data-parent, or to the main menu without one.
const cardPages = [...document.querySelectorAll('#card .cardpage')];
export const playPage = document.getElementById('playpage');
// Shows `page` (a .cardpage element), or the main menu for null.
export function showCardPage(page) {
  cardEl.classList.toggle('paged', page !== null);
  for (const p of cardPages) p.classList.toggle('open', p === page);
  cardEl.parentElement.scrollTop = 0;   // the panel scrolls on a short screen, so each page starts at its top
}

// FOLDED ROWS: each .fold row's name opens it, closing any other, or closes it. A pick closes its row.
function bindFoldRows() {
  const rows = [...document.querySelectorAll('#card .fold')];
  const openOnly = row => {   // null closes them all
    for (const r of rows) {
      r.classList.toggle('open', r === row);
      r.querySelector('.rowname').setAttribute('aria-expanded', String(r === row));
    }
  };
  for (const row of rows) {
    row.querySelector('.rowname').addEventListener('click', () => openOnly(row.classList.contains('open') ? null : row));
    row.addEventListener('click', e => { if (e.target.closest('[role="radio"], [data-page]')) openOnly(null); });
  }
}

let worldSize = 'medium';   // a WORLD_SIZES key
export const seedEl = document.getElementById('seed');

export function seedValue() {
  return seedEl.value || DEFAULT_SEED;
}

// The chosen size as { scale, people, ladder }.
export function worldSizeChoice() {
  const { mapSize, people } = WORLD_SIZES[worldSize];
  return { scale: MAP_SIZE_SCALES[mapSize - 1], people, ladder: CITY_LADDER };
}

// START-UP OPTIONS: the More toggles; a load reads a copy when it starts.
// zombies, armed and brainless have no switch: setNextMode sets them by the Mode row (below)
export const loadOpts = { car: true, terrain: true, people: true, deer: true, plants: true, buildings: true, zombies: false, armed: false, brainless: false };
// PLAY MODES: the intro card's Mode row (its data-play keys). survivor: the player plays Survivor, else Observer.
// zombies: the world starts with an outbreak (RULE_PEOPLE.zombieShare). brainless: every person runs the rule AI
// (RULE_PEOPLE). armed: RULE_PEOPLE.armedShare of people carry a gun (armed people have no brain).
const PLAY_MODES = {
  observer: { survivor: false, zombies: false, brainless: false, armed: false },
  zombies: { survivor: true, zombies: true, brainless: true, armed: true }
};
// MODE FOR THE NEXT LOAD: Go starts the world in it (setPlayMode), and New game or New ecosystem keeps it.
let nextMode = 'observer';   // a PLAY_MODES key
const modeBtns = [...document.querySelectorAll('#moderow .sizebtn[data-play]')];
const modeNoteEl = document.getElementById('modenote');   // the chosen mode's description (its button's data-note)
function setNextMode(m) {
  nextMode = m;
  for (const b of modeBtns) {
    const on = b.dataset.play === m;   // true: this button is the chosen mode
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
    if (on) modeNoteEl.textContent = b.dataset.note;
  }
  const pm = PLAY_MODES[m];
  loadOpts.zombies = pm.zombies;
  loadOpts.brainless = pm.brainless;
  loadOpts.armed = pm.armed;
}
// The Mode row's choice, a PLAY_MODES entry.
export const nextPlayMode = () => PLAY_MODES[nextMode];

// PLAYER BODY: Random, or Custom's sex, body type and sliders; read by playerBodyChoice.
let playerBody = document.querySelector('.sizebtn.on[data-player]').dataset.player;
let playerSex = document.querySelector('.sizebtn.on[data-sex]').dataset.sex;
let playerType = document.querySelector('.sizebtn.on[data-type]').dataset.type;
const playerCustomEl = document.getElementById('playercustom');
// Custom's sliders: range and start from PLAYER_CUSTOM, each with its readout
const pAgeEl = document.getElementById('pAge'), pFatEl = document.getElementById('pFat'), pHeightEl = document.getElementById('pHeight'), pWeightEl = document.getElementById('pWeight');
// SAVED CHOICE: the preset and Custom's settings live in one localStorage entry, written on every change in the
// Player body rows (their clicks and slider input bubble up here, after each control's own handler) and restored at load.
const PLAYER_BODY_KEY = 'playerBody';
const playerRowEl = document.getElementById('playerrow');
const playerSliders = { age: pAgeEl, fat: pFatEl, height: pHeightEl, weight: pWeightEl };   // saved field -> its slider
function savePlayerBody() {
  const saved = { body: playerBody, sex: playerSex, type: playerType };
  for (const k in playerSliders) saved[k] = +playerSliders[k].value;
  saveChoice(PLAYER_BODY_KEY, saved);
}
function restorePlayerBody() {
  const saved = loadChoice(PLAYER_BODY_KEY);
  if (saved) restoreChoice([['player', saved.body], ['sex', saved.sex], ['type', saved.type]], playerSliders, saved);
}
// The chosen body for pov.newBody: null for Random, or Custom with its weight turned into BMI at its height.
export function playerBodyChoice() {
  if (playerBody !== 'custom') return null;
  const heightM = +pHeightEl.value * M_PER_IN, kg = +pWeightEl.value / LB_PER_KG;
  return {
    sex: playerSex, bodyType: playerType, bodyFat: +pFatEl.value / 100, heightM, bmi: kg / (heightM * heightM),
    age: +pAgeEl.value
  };
}
// WORLD SIZE, saved like the player body: the preset, written on every click in its row.
const WORLD_SIZE_KEY = 'worldSize';
function saveWorldSize() {
  saveChoice(WORLD_SIZE_KEY, { size: worldSize });
}
function restoreWorldSize() {
  const saved = loadChoice(WORLD_SIZE_KEY);
  if (saved) restoreChoice([['size', saved.size]], {}, saved);
}

// BIND START SCREEN: the options, modes, seed, world size and player body, then their saved choices put back.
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
  bindFoldRows();
  for (const b of modeBtns) b.addEventListener('click', () => { setNextMode(b.dataset.play); b.blur(); });
  setNextMode(nextMode);
  // the Arena's seed field: digits only, the default seed when left empty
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
  // the main menu's entries and the Options and Edit buttons, each naming its page in data-page
  for (const opener of document.querySelectorAll('#card [data-page]')) {
    opener.addEventListener('click', () => { showCardPage(document.getElementById(opener.dataset.page)); opener.blur(); });
  }
  for (const page of cardPages) {
    const parent = document.getElementById(page.dataset.parent);   // null for a page opened from the main menu
    page.querySelector('.back').addEventListener('click', e => { showCardPage(parent); e.currentTarget.blur(); });
  }
  document.getElementById('sizerow').addEventListener('click', e => { if (e.target.closest('.sizebtn')) saveWorldSize(); });
  restoreWorldSize();
}