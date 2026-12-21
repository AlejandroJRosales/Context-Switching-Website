// 8m-load-steps.js: LOADING STEPS, the start card's list of a load's stages.
// May import: 1-config.js.
import {
  LOAD_STEPS_SHOWN
} from './1-config.js';

// LOADING STEPS: one row per load() stage, parallel fetches can be active together (wait, active, done, off, error).
// Only LOAD_STEPS_SHOWN rows show (showWindow).
export const cardEl = document.getElementById('card');
const stepsEl = document.getElementById('steps');

export const steps = {
  rows: {}, t0: {}, timer: 0,
  started: [],      // step ids in the order they started
  lastChanged: '',  // the step whose state last changed
  current: '',      // the step the load is on, marked failed when it throws

  reset(list) {
    stepsEl.textContent = '';
    this.rows = {}; this.t0 = {};
    this.started = [];
    this.lastChanged = list.length ? list[0][0] : '';   // the first step shows until one starts
    for (const [id, name, what] of list) {
      const li = document.createElement('li');
      li.className = 'wait';
      li.innerHTML = '<span class="mark"></span><span class="name"></span><span class="time"></span><span class="detail"></span>';
      li.querySelector('.name').textContent = name;
      li.querySelector('.detail').textContent = what;
      stepsEl.appendChild(li);
      this.rows[id] = li;
    }
    this.showWindow();
    stepsEl.hidden = false;
    cardEl.classList.add('loading');
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 100);
  },

  set(id, state, detail) {
    const li = this.rows[id];
    if (!li) return;
    if (state === 'active' && !this.t0[id]) { this.t0[id] = performance.now(); this.started.push(id); }
    li.className = state;
    if (detail != null) li.querySelector('.detail').textContent = detail;
    if (state !== 'active' && state !== 'wait' && this.t0[id]) this.stamp(id);
    this.lastChanged = id;
    this.showWindow();
  },

  // The rows shown, LOAD_STEPS_SHOWN in list order from the one before the focus step (held inside the list
  // at its ends), so with 2 that is the step before it and it. The focus is a failed step first, else the latest started step still active, else
  // the last to change, so a finished step stays in view until the next one starts.
  showWindow() {
    let focus = null;
    for (const id of this.started) if (this.rows[id].className === 'active') focus = id;
    const ids = Object.keys(this.rows);
    focus = ids.find(id => this.rows[id].className === 'error') ?? focus ?? this.lastChanged;
    const first = Math.max(0, Math.min(ids.indexOf(focus) - 1, ids.length - LOAD_STEPS_SHOWN));
    ids.forEach((id, i) => { this.rows[id].hidden = i < first || i >= first + LOAD_STEPS_SHOWN; });
  },
  start(id, detail) { this.set(id, 'active', detail); },
  note(id, detail) { const li = this.rows[id]; if (li) li.querySelector('.detail').textContent = detail; },
  done(id, detail) { this.set(id, 'done', detail); },
  off(id, detail) { this.set(id, 'off', detail); },
  error(id, detail) { this.set(id, 'error', detail); },

  stamp(id) {
    const s = (performance.now() - this.t0[id]) / 1000;
    this.rows[id].querySelector('.time').textContent = `${s.toFixed(1)} s`;
  },
  tick() {
    for (const id in this.rows) if (this.rows[id].className === 'active') this.stamp(id);
  },

  // load ended: stop the clock; a failed load leaves the list showing where it stopped
  finish(ok) {
    clearInterval(this.timer);
    cardEl.classList.remove('loading');
    if (ok) stepsEl.hidden = true;
    else for (const id in this.rows) if (this.rows[id].className === 'active') this.set(id, 'off');
  }
};

// Let a row's change reach the screen before synchronous work blocks it.
export const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
