// 8i-input.js: INPUT, keyboard, mouse and touch binds, and flying on and off. bind* register listeners, called by 9-main in order.
// May import 1-config.js to 8h-survivor-hud.js.
import {
  KEY_BINDINGS, GLOBAL_VIEW, LOOK_PITCH_MAX, TAP_GAP_MS, FLICK_RADIUS, STICK_RADIUS, TAP_BUTTONS, TAP_SLOP,
  TAP_SWALLOW_MS, HOLD_SAFE
} from './1-config.js';
import {
  wake
} from './2-core.js';
import {
  renderer
} from './3-gfx-io.js';
import {
  controls, keys, play, player, stance, touchKnob, touchMove
} from './8b-player-state.js';
import {
  game
} from './8e-survivor.js';
import {
  pov, gunView
} from './8f-view.js';
import {
  flyEl
} from './8g-buttons.js';

const stickEl = document.getElementById('stick');
export const knobEl = document.getElementById('knob');
export const climbEl = document.getElementById('climb');
const upEl = document.getElementById('up');
const downEl = document.getElementById('down');
// BIND KEYS: pointer type and held keys.
export function bindKeys() {
  addEventListener('pointerdown', e => { controls.pointerType = e.pointerType; }, true);
  addEventListener('keydown', e => {
    keys.add(e.code);
    wake();
    if (KEY_BINDINGS.jump.includes(e.code) && play.active) e.preventDefault();
  });
  addEventListener('keyup', e => { keys.delete(e.code); wake(); });
}

// BIND MOUSE BUTTONS (pointer locked): with a gun in hand, the left button shoots (semi-auto, while aiming) and the right
// button toggles Aim.
const MOUSE_SHOOT = 0, MOUSE_AIM = 2;   // MouseEvent.button values
export function bindMouseButtons() {
  addEventListener('mousedown', e => {
    if (!play.locked || game.weapon === null || pov.global) return;   // no shooting from the Global view
    if (e.button === MOUSE_SHOOT) controls.attackQueued = true;
    else if (e.button === MOUSE_AIM) gunView.toggleAim();
    wake();
  });
}

// BIND MOUSELOOK: look while the pointer is locked; in the Global view it turns the orbit and the wheel zooms.
export function bindMouseLook() {
  addEventListener('mousemove', e => {
    if (!play.locked) return;
    if (pov.global) { pov.turnOrbit(e.movementX, e.movementY, GLOBAL_VIEW.drag); return; }
    player.yaw -= e.movementX * 0.0022;
    player.pitch -= e.movementY * 0.0022;
    player.pitch = Math.max(-LOOK_PITCH_MAX, Math.min(LOOK_PITCH_MAX, player.pitch));
    wake();
  });
  renderer.domElement.addEventListener('wheel', e => {
    if (!play.active || !pov.global) return;
    e.preventDefault();
    pov.zoomOrbit(e.deltaY * GLOBAL_VIEW.zoom);
  }, { passive: false });
}
let stickCx = 0, stickCy = 0;
let lookX = 0, lookY = 0;
// PINCH (Global view): a second finger with the look finger down zooms the orbit, which stops turning until one lifts.
// id, x, y are the second finger's; span and share are the fingers' spread and orbit.share when it landed.
let pinch = null;
const pinchSpan = () => Math.hypot(pinch.x - lookX, pinch.y - lookY);
// double tap toggles crouch
let lastStickTapAt = 0;

// BIND TOUCH: stick, look, tap buttons, climb and fly.
export function bindTouch() {
  {
    const el = renderer.domElement;

    el.addEventListener('pointerdown', e => {
      if (!play.active || e.pointerType !== 'touch') return;

      // no stick in the Global view: a touch on either half turns the orbit
      if (e.clientX < innerWidth / 2 && controls.stickId === null && !pov.global) {
        controls.stickId = e.pointerId;
        stickCx = e.clientX; stickCy = e.clientY;
        stickEl.style.left = stickCx + 'px';
        stickEl.style.top = stickCy + 'px';
        knobEl.style.transform = 'translate(0px, 0px)';
        stickEl.classList.toggle('flick', player.inCar);
        stickEl.classList.add('on');
        const now = performance.now();
        if (now - lastStickTapAt < TAP_GAP_MS) {
          if (!player.inCar && !player.flying) stance.toggleCrouch();
          lastStickTapAt = 0;
        } else lastStickTapAt = now;
      } else if (controls.lookId === null) {
        controls.lookId = e.pointerId;
        lookX = e.clientX; lookY = e.clientY;
      } else if (pov.global && pinch === null) {
        pinch = { id: e.pointerId, x: e.clientX, y: e.clientY, span: 0, share: pov.orbit.share };
        pinch.span = Math.max(pinchSpan(), 1);
      }
      wake();
    });

    el.addEventListener('pointermove', e => {
      if (e.pointerId === controls.stickId) {
        let dx = e.clientX - stickCx, dy = e.clientY - stickCy;
        if (player.inCar) dy = 0;
        const reach = player.inCar ? FLICK_RADIUS : STICK_RADIUS;
        const d = Math.hypot(dx, dy);
        if (d > reach) { dx *= reach / d; dy *= reach / d; }
        touchKnob.dx = dx; touchKnob.dy = dy; touchKnob.dirty = true;
        touchMove.x = dx / reach;
        touchMove.z = -dy / reach;
      } else if (pinch !== null && (e.pointerId === pinch.id || e.pointerId === controls.lookId)) {
        if (e.pointerId === pinch.id) { pinch.x = e.clientX; pinch.y = e.clientY; }
        else { lookX = e.clientX; lookY = e.clientY; }
        pov.setOrbitShare(pinch.share * pinch.span / Math.max(pinchSpan(), 1));   // spread apart to zoom in
      } else if (e.pointerId === controls.lookId && pov.global) {
        pov.turnOrbit(e.clientX - lookX, e.clientY - lookY, GLOBAL_VIEW.drag);
        lookX = e.clientX; lookY = e.clientY;
      } else if (e.pointerId === controls.lookId) {
        player.yaw -= (e.clientX - lookX) * 0.005;
        player.pitch -= (e.clientY - lookY) * 0.005;
        player.pitch = Math.max(-LOOK_PITCH_MAX, Math.min(LOOK_PITCH_MAX, player.pitch));
        lookX = e.clientX; lookY = e.clientY;
      } else {
        return;
      }
      wake();
    });

    const endTouch = e => {
      if (e.pointerId === controls.stickId) {
        controls.stickId = null;
        touchMove.x = touchMove.z = 0;
        touchKnob.dirty = false;
        stickEl.classList.remove('on');
      } else if (e.pointerId === controls.lookId) {
        controls.lookId = null;
      }
      if (pinch !== null && (e.pointerId === pinch.id || controls.lookId === null)) pinch = null;   // either finger up ends the pinch
      wake();
    };
    el.addEventListener('pointerup', endTouch);
    el.addEventListener('pointercancel', endTouch);
  }
  {
    const taps = new Map();   // pointerId -> { btn, x, y }
    let swallowBtn = null, swallowUntil = 0;

    addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      const btn = e.target instanceof Element ? e.target.closest(TAP_BUTTONS) : null;
      if (btn) taps.set(e.pointerId, { btn, x: e.clientX, y: e.clientY });
    }, true);
    addEventListener('pointerup', e => {
      const t = taps.get(e.pointerId);
      if (!t) return;
      taps.delete(e.pointerId);
      if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_SLOP || t.btn.disabled) return;
      // only a tap ending on the button counts
      const under = document.elementFromPoint(e.clientX, e.clientY);
      if (!under || !t.btn.contains(under)) return;
      swallowBtn = null;
      t.btn.click();
      swallowBtn = t.btn;
      swallowUntil = performance.now() + TAP_SWALLOW_MS;
    }, true);
    addEventListener('pointercancel', e => { taps.delete(e.pointerId); }, true);
    addEventListener('click', e => {
      if (swallowBtn && performance.now() < swallowUntil && e.target instanceof Element && swallowBtn.contains(e.target)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        swallowBtn = null;
      }
    }, true);

    // no long-press haptics while playing; cancelled only where touch never scrolls
    addEventListener('contextmenu', e => { if (play.active) e.preventDefault(); });
    addEventListener('touchstart', e => {
      if (!play.active || !(e.target instanceof Element)) return;
      if (e.target === renderer.domElement || e.target.closest(HOLD_SAFE)) e.preventDefault();
    }, { passive: false });
  }
  holdClimb(upEl, 1);
  holdClimb(downEl, -1);
  flyEl.addEventListener('click', toggleFly);
  addEventListener('keydown', e => {
    if (e.code === 'KeyF' && !e.repeat && play.active && !game.on) toggleFly();
  });
}

// FLY

function holdClimb(btn, dir) {
  btn.addEventListener('pointerdown', e => {
    btn.setPointerCapture(e.pointerId);
    controls.climb = dir;
    btn.classList.add('held');
    wake();
  });
  const release = () => {
    if (controls.climb === dir) controls.climb = 0;
    btn.classList.remove('held');
    btn.blur();
    wake();
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
}

export function toggleFly() {
  if (player.inCar) return;
  player.flying = !player.flying;
  stance.stand();
  flyEl.classList.toggle('flying', player.flying);
  climbEl.classList.toggle('on', player.flying);
  controls.climb = 0;
  upEl.classList.remove('held');
  downEl.classList.remove('held');
  // drop focus so space does not re-click
  flyEl.blur();
  player.vel.y = 0;
  player.grounded = false;
  wake();
}
