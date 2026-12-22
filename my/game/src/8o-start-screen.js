import {
  DEFAULT_SEED, WORLD_SIZES, MAP_SIZE_SCALES, CITY_LADDER, M_PER_IN, LB_PER_KG, PLAYER_CUSTOM
} from './1-config.js';
import {
  feetInches, humanLook
} from './7b-sim.js';
import {
  cardEl
} from './8m-load-steps.js';
import {
  saveChoice, loadChoice, restoreChoice, radioRow
} from './8l-saved-choices.js';

const cardPages = [...document.querySelectorAll('#card .cardpage')];
export const firstPage = document.getElementById('modepage'), launchPage = document.getElementById('playerpage');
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
function setNextMode(m) {
  nextMode = m;
  const pm = PLAY_MODES[m];
  loadOpts.zombies = pm.zombies;
  loadOpts.apocalypse = pm.apocalypse;
  loadOpts.brainless = pm.brainless;
  loadOpts.armed = pm.armed;
}
export const nextPlayMode = () => PLAY_MODES[nextMode];

// Picking a card shows its description and says where Next goes. Settings is a card but no mode
const modeCards = [...document.querySelectorAll('#modecards .pickcard')];
const modeNextEl = document.getElementById('modeNext');
function pickModeCard(picked) {
  for (const card of modeCards) {
    const on = card === picked;
    card.classList.toggle('on', on);
    card.setAttribute('aria-checked', String(on));
    document.getElementById(card.getAttribute('aria-describedby')).classList.toggle('on', on);
  }
  modeNextEl.dataset.page = picked.dataset.next;
  if (picked.dataset.play) setNextMode(picked.dataset.play);
}

let playerBody = document.querySelector('.pickcard.on[data-player]').dataset.player;
let playerSex = document.querySelector('.sizebtn.on[data-sex]').dataset.sex;
let playerType = document.querySelector('.sizebtn.on[data-type]').dataset.type;
// Range and start come from PLAYER_CUSTOM
const pAgeEl = document.getElementById('pAge'), pFatEl = document.getElementById('pFat'), pHeightEl = document.getElementById('pHeight'), pWeightEl = document.getElementById('pWeight');
// Clicks and slider input bubble up here after each control's own handler, so one listener saves every change
const PLAYER_BODY_KEY = 'playerBody';
export const playerPickEl = document.getElementById('playerpick');   // both player cards and the custom rows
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
// One face, skin and outfit per sex for the visit, so the person on the card is the one who is played
const customLooks = { male: humanLook('male'), female: humanLook('female') };
// Null for Random
export const playerBodyChoice = () => playerBody === 'custom' ? customBody() : null;
// The weight becomes BMI at its height
export function customBody() {
  const heightM = +pHeightEl.value * M_PER_IN, kg = +pWeightEl.value / LB_PER_KG;
  return {
    look: customLooks[playerSex], sex: playerSex, bodyType: playerType, bodyFat: +pFatEl.value / 100, heightM, bmi: kg / (heightM * heightM),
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
  for (const el of document.querySelectorAll('#worldoptions .switch')) {
    if (el.dataset.opt === 'city') continue;   // the City switch picks the world (9-main's setMode), not a build option
    el.addEventListener('click', () => {
      const k = el.dataset.opt;
      loadOpts[k] = !loadOpts[k];
      el.classList.toggle('on', loadOpts[k]);
      el.setAttribute('aria-checked', String(loadOpts[k]));
      el.blur();
    });
  }
  for (const card of modeCards) card.addEventListener('click', () => pickModeCard(card));
  pickModeCard(modeCards.find(card => card.dataset.play === nextMode));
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
  playerPickEl.addEventListener('click', e => { if (e.target.closest('button')) savePlayerBody(); });
  playerPickEl.addEventListener('input', savePlayerBody);
  restorePlayerBody();
  for (const opener of document.querySelectorAll('#card [data-page]')) {
    opener.addEventListener('click', () => { showCardPage(document.getElementById(opener.dataset.page)); opener.blur(); });
  }
  for (const page of cardPages) {
    const backBtn = page.querySelector('.back');
    if (!backBtn) continue;   // the first page has none
    backBtn.addEventListener('click', () => { showCardPage(document.getElementById(page.dataset.back)); backBtn.blur(); });
    // Enter in a page's text field is done with the page, as Back is
    page.querySelector('input[type="text"]')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); backBtn.click(); } });
  }
  document.getElementById('sizerow').addEventListener('click', e => { if (e.target.closest('.sizebtn')) saveWorldSize(); });
  restoreWorldSize();
}