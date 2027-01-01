import {
  ICON_STYLE
} from './1-config.js';
import {
  ICONS
} from './1e-icons.js';
import {
  wake
} from './2-core.js';
import {
  pedal, controls, play, player, touchUi
} from './8b-player-state.js';
import {
  carNear
} from './8c-car.js';
import {
  playerContact
} from './8e-player-contact.js';
import {
  pov
} from './8f-view.js';

export const flyEl = document.getElementById('fly');

const carEl = document.getElementById('car');
const driftEl = document.getElementById('drift');
const petEl = document.getElementById('pet');

const gasEl = document.getElementById('gas');
const brakeEl = document.getElementById('brake');
const sprintEl = document.getElementById('sprint');
const jumpEl = document.getElementById('jump');
const attackEl = document.getElementById('attack');
// Icons come only from 1e-icons.js, so setting them as markup is safe. `label` is the accessible name
function setButtonFace(el, { label, face }) {
  el.setAttribute('aria-label', label);
  el.innerHTML = face;
  Object.assign(el.firstElementChild.style, {
    display: 'block', width: ICON_STYLE.buttonPx + 'px', height: ICON_STYLE.buttonPx + 'px', margin: '0 auto', pointerEvents: 'none'
  });
}

function holdPedal(btn, name) {
  btn.addEventListener('pointerdown', e => {
    btn.setPointerCapture(e.pointerId);
    pedal[name] = true;
    btn.classList.add('held');
    wake();
  });
  const release = () => {
    pedal[name] = false;
    btn.classList.remove('held');
    wake();
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('lostpointercapture', release);
}
export function bindCar(toggleCar) {
  holdPedal(gasEl, 'gas');
  holdPedal(brakeEl, 'brake');
  holdPedal(sprintEl, 'sprint');
  holdPedal(jumpEl, 'jump');
  holdPedal(attackEl, 'attack');
  // A short tap still jumps or punches, and holding attack keeps punching
  jumpEl.addEventListener('pointerdown', () => { controls.jumpQueued = true; });
  attackEl.addEventListener('pointerdown', () => { controls.attackQueued = true; });
  carEl.addEventListener('click', () => { toggleCar(); carEl.blur(); });
  holdPedal(driftEl, 'drift');
  petEl.addEventListener('pointerdown', () => { playerContact.pet(); updatePlayButtons(); });
  addEventListener('keydown', e => {
    if (e.code !== 'KeyE' || e.repeat || !play.active) return;
    if (carBtnState !== '') toggleCar();
    else { playerContact.pet(); updatePlayButtons(); }
  });
}

let footTouch = false, sprintShown = false, attackShown = false;
function updateSprintButton() {
  const foot = play.active && !player.inCar && touchUi();
  if (foot !== footTouch) {
    footTouch = foot;
    document.body.classList.toggle('foot-touch', foot);
  }
  const footButtons = foot && !pov.global;   // the Global view has no move input
  const sprintShow = footButtons && !player.flying;   // the climb buttons take their slots in flight
  if (sprintShow !== sprintShown) {
    sprintShown = sprintShow;
    for (const el of [sprintEl, jumpEl]) {
      el.classList.toggle('on', sprintShow);
      if (!sprintShow) el.classList.remove('held');
    }
    if (!sprintShow) pedal.sprint = pedal.jump = false;
  }
  if (footButtons !== attackShown) {
    attackShown = footButtons;
    attackEl.classList.toggle('on', footButtons);
    if (!footButtons) { attackEl.classList.remove('held'); pedal.attack = controls.attackQueued = false; }
  }
}

// The car takes its slot when in reach
let flyShown = false;
function updateFlyButton(carState) {
  const show = play.active && carState === '' && !pov.global;
  if (show === flyShown) return;
  flyShown = show;
  flyEl.classList.toggle('on', show);
}

let petShown = false;
function updatePetButton(carState) {
  const show = carState === '' && !pov.global && playerContact.canPet();
  if (show === petShown) return;
  petShown = show;
  petEl.classList.toggle('on', show);
}

let carBtnState = '';
// By carBtnState
const CAR_FACES = { enter: { label: 'Drive', face: ICONS.door }, exit: { label: 'Exit', face: ICONS.door } };
export function updatePlayButtons() {
  updateSprintButton();
  const state = !play.active ? '' : player.inCar ? 'exit' : carNear() ? 'enter' : '';
  updateFlyButton(state);
  updatePetButton(state);
  if (state === carBtnState) return;
  carBtnState = state;
  carEl.classList.toggle('on', state !== '');
  if (state !== '') setButtonFace(carEl, CAR_FACES[state]);
  driftEl.classList.toggle('on', state === 'exit');
  if (state !== 'exit') { pedal.drift = false; driftEl.classList.remove('held'); }
  const pedals = state === 'exit' && touchUi();
  for (const el of [gasEl, brakeEl]) {
    el.classList.toggle('on', pedals);
    if (!pedals) el.classList.remove('held');
  }
  if (!pedals) pedal.gas = pedal.brake = false;
}
