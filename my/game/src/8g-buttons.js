import {
  ICON_STYLE, ICONS, GUN_BUTTON_FACE, AIM_BUTTON_GAP_PX
} from './1-config.js';
import {
  wake
} from './2-core.js';
import {
  ecosystem
} from './7b-sim.js';
import {
  pedal, controls, play, player, touchUi
} from './8b-player-state.js';
import {
  car, carNear
} from './8c-car.js';
import {
  game, SURVIVOR_FIELD_ACTIONS
} from './8e-survivor.js';
import {
  gunView, pov
} from './8f-view.js';

export const flyEl = document.getElementById('fly');
const sizeIcon = (svg, px) => Object.assign(svg.style, {
  display: 'block', width: px + 'px', height: px + 'px', margin: '0 auto', pointerEvents: 'none'
});
// ICONS markup goes in as markup, anything else as text. Icons come only from 1-config.js, so this is safe
export function showIcon(el, icon, px) {
  if (!icon.startsWith('<svg')) { el.textContent = icon; return; }
  el.innerHTML = icon;
  sizeIcon(el.firstElementChild, px);
}

const carEl = document.getElementById('car');
const driftEl = document.getElementById('drift');
const useEl = document.getElementById('use');

// Brake reverses once stopped
const gasEl = document.getElementById('gas');
const brakeEl = document.getElementById('brake');
const sprintEl = document.getElementById('sprint');
const jumpEl = document.getElementById('jump');
const attackEl = document.getElementById('attack');
// A `label` is its accessible name, and `face` is what it shows
function setButtonFace(b, { label, face }) { b.setAttribute('aria-label', label); showIcon(b, face, ICON_STYLE.buttonPx); }
function gunButton(id, face) {
  const b = document.createElement('button');
  b.id = id;
  b.className = attackEl.className.replace(/\b(on|held)\b/g, '').trim();
  setButtonFace(b, face);
  b.style.display = 'none';
  attackEl.before(b);
  return b;
}
// Keyed by whether the button holsters now
const DRAW_FACES = { true: { label: 'Holster', face: ICONS.holster }, false: { label: 'Draw', face: ICONS.draw } };
const aimEl = gunButton('aim', { label: 'Aim', face: ICONS.aim });
const drawEl = gunButton('draw', DRAW_FACES[false]);
const fistHtml = attackEl.innerHTML, fistLabel = attackEl.getAttribute('aria-label');
// Built once and swapped in for the fist. Inline styles, since the stylesheet's `#attack svg` size is the fist's
const gunFace = (() => {
  const F = GUN_BUTTON_FACE, c = F.ringPx / 2, r = (F.ringPx - F.ringStrokePx) / 2;
  const host = document.createElement('span');
  host.innerHTML = ICONS.fire + `<svg viewBox="0 0 ${F.ringPx} ${F.ringPx}" aria-hidden="true">` +
    `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${F.ringColor}" stroke-width="${F.ringStrokePx}" ` +
    'stroke-linecap="round" pathLength="1" stroke-dasharray="1"/></svg>';
  const [fire, ring] = host.querySelectorAll('svg');
  sizeIcon(fire, ICON_STYLE.firePx);
  Object.assign(ring.style, {
    position: 'absolute', left: '50%', top: '50%', width: F.ringPx + 'px', height: F.ringPx + 'px',
    margin: `${-c}px 0 0 ${-c}px`, transform: 'rotate(-90deg)', display: 'none'   // rotated so it fills from the top
  });
  const ammo = document.createElement('span');
  Object.assign(ammo.style, {
    position: 'absolute', left: '0', right: '0', top: F.ammoTopPx + 'px', textAlign: 'center',
    font: `400 ${F.ammoFontPx}px/1 var(--font-ui)`, letterSpacing: '0', pointerEvents: 'none'
  });
  return { fire, ring, arc: ring.querySelector('circle'), ammo };
})();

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
  aimEl.addEventListener('pointerdown', () => { gunView.toggleAim(); aimEl.blur(); });
  drawEl.addEventListener('pointerdown', () => {
    if (gunHolsters()) gunView.holster();
    else { const gun = game.weapon ?? game.carriedGun(); if (gun) gunView.draw(gun); }   // a holster under way turns around
    drawEl.blur();
  });
  addEventListener('resize', () => { if (drawShown || aimShown) placeGunButtons(); });
  // A short tap still jumps or punches, and holding attack keeps punching
  jumpEl.addEventListener('pointerdown', () => { controls.jumpQueued = true; });
  attackEl.addEventListener('pointerdown', () => { controls.attackQueued = true; });
  carEl.addEventListener('click', () => { toggleCar(); carEl.blur(); });
  holdPedal(driftEl, 'drift');
  // On its own pointer, so a hold lasts until release
  useEl.addEventListener('pointerdown', e => {
    useEl.setPointerCapture(e.pointerId);   // before the action, which may hide the button
    game.pressField();
    updateCarButton();
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) useEl.addEventListener(ev, () => game.releaseField());
  // The car wins when its button shows, else the action
  addEventListener('keydown', e => {
    if (e.code !== 'KeyE' || e.repeat || !play.active) return;
    if (carBtnState !== '') toggleCar();
    else { game.pressField(); updateCarButton(); }
  });
  addEventListener('keyup', e => { if (e.code === 'KeyE') game.releaseField(); });
  addEventListener('blur', () => game.releaseField());
}

let footTouch = false, sprintShown = false, attackShown = false;
function updateSprintButton() {
  const foot = play.active && !player.inCar && touchUi();
  if (foot !== footTouch) {
    footTouch = foot;
    document.body.classList.toggle('foot-touch', foot);
  }
  // An injury that stops running disables the button, so no presses reach it
  const runBlocked = !game.canRun();
  if (sprintEl.disabled !== runBlocked) {
    sprintEl.disabled = runBlocked;
    if (runBlocked) { pedal.sprint = false; sprintEl.classList.remove('held'); }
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

let aimShown = false, drawShown = false, gunFaceShown = false, aimLit = false, holsterShown = false;
// As last drawn, with -1 for no reload, and NaN redraws both
let shownReloadStep = NaN, shownMag = NaN;
// A gun in hand, not already going back
const gunHolsters = () => game.weapon !== null && gunView.drawDir >= 0;
// Sized as the attack button, AIM_BUTTON_GAP_PX apart
function placeGunButtons() {
  const r = attackEl.getBoundingClientRect(), left = r.left - r.width - AIM_BUTTON_GAP_PX;
  [[drawEl, r.top], [aimEl, r.top - r.height - AIM_BUTTON_GAP_PX]].forEach(([el, top]) => {
    const st = el.style;
    st.position = 'fixed';
    st.left = left + 'px'; st.top = top + 'px';
    st.width = r.width + 'px'; st.height = r.height + 'px';
  });
}
function showGunButton(el, show) {
  el.style.display = show ? '' : 'none';
  el.classList.toggle('on', show);
  if (show) placeGunButtons();
  return show;
}
function updateGunButtons() {
  const inHand = game.weapon !== null;   // also while it is being drawn or holstered
  if (inHand !== gunFaceShown) {
    gunFaceShown = inHand;
    if (inHand) { attackEl.replaceChildren(gunFace.fire, gunFace.ring, gunFace.ammo); shownReloadStep = shownMag = NaN; }
    else attackEl.innerHTML = fistHtml;
    if (inHand) attackEl.setAttribute('aria-label', 'Shoot');
    else if (fistLabel === null) attackEl.removeAttribute('aria-label');
    else attackEl.setAttribute('aria-label', fistLabel);
  }
  if (inHand) {
    const F = GUN_BUTTON_FACE, share = game.reloadShare(ecosystem.time);
    const step = share < 0 ? -1 : Math.round(share * F.ringSteps);
    if (step !== shownReloadStep) {
      shownReloadStep = step;
      const loading = step >= 0, done = loading ? step / F.ringSteps : 1;
      gunFace.ring.style.display = loading ? '' : 'none';
      gunFace.arc.setAttribute('stroke-dashoffset', String(1 - done));
      gunFace.fire.style.opacity = String(F.loadingAlpha + (1 - F.loadingAlpha) * done);
    }
    const mag = game.weapon.mag;
    if (mag !== shownMag) { shownMag = mag; gunFace.ammo.textContent = String(mag); }
  }
  const holsters = gunHolsters();
  if (holsters !== holsterShown) { holsterShown = holsters; setButtonFace(drawEl, DRAW_FACES[holsters]); }
  if (gunView.aimOn !== aimLit) { aimLit = gunView.aimOn; aimEl.classList.toggle('held', aimLit); }
  const touchFoot = attackShown && car.transit === null;
  const draw = touchFoot && (inHand || game.carriedGun() !== null), aim = touchFoot && inHand;
  if (draw !== drawShown) drawShown = showGunButton(drawEl, draw);
  if (aim !== aimShown) aimShown = showGunButton(aimEl, aim);
}

// The car takes its slot when in reach
let flyShown = false;
function updateFlyButton(carState) {
  const show = play.active && !game.on && carState === '' && !pov.global;
  if (show === flyShown) return;
  flyShown = show;
  flyEl.classList.toggle('on', show);
}

// The car takes its slot when in reach
let useShown = '';
function updateUseButton(carState) {
  const a = carState === '' ? game.fieldAction() : null;
  const id = a ? a.id : '';
  if (id === useShown) return;
  useShown = id;
  useEl.classList.toggle('on', id !== '');
  const def = id ? SURVIVOR_FIELD_ACTIONS[id] : null;
  if (def && def.icon) setButtonFace(useEl, { label: def.label, face: def.icon });
  else { useEl.textContent = def ? def.label : ''; useEl.removeAttribute('aria-label'); }
}

let carBtnState = '';
// By carBtnState
const CAR_FACES = { enter: { label: 'Drive', face: ICONS.door }, exit: { label: 'Exit', face: ICONS.door } };
export function updateCarButton() {
  updateSprintButton();
  updateGunButtons();
  const state = !play.active ? '' : player.inCar ? 'exit' : carNear() ? 'enter' : '';
  updateFlyButton(state);
  updateUseButton(state);
  if (state === carBtnState) return;
  carBtnState = state;
  carEl.classList.toggle('on', state !== '');
  if (state !== '') setButtonFace(carEl, CAR_FACES[state]);
  driftEl.classList.toggle('on', state === 'exit');
  if (state !== 'exit') { pedal.drift = false; driftEl.classList.remove('held'); }   // out of the car, so no drift is held
  const pedals = state === 'exit' && touchUi();
  for (const el of [gasEl, brakeEl]) {
    el.classList.toggle('on', pedals);
    if (!pedals) el.classList.remove('held');
  }
  if (!pedals) pedal.gas = pedal.brake = false;
}
