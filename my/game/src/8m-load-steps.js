import {
  LOAD_STEPS_SHOWN
} from './1-config.js';

// Parallel fetches can be active together, so a step has its own state
export const cardEl = document.getElementById('card');
const stepsEl = document.getElementById('steps');

// Minutes, tens of seconds, seconds and tenths, each as its digit count and the seconds one digit lasts
const CLOCK_PLACES = [{ digits: 10, digitS: 60 }, ':', { digits: 6, digitS: 10 }, { digits: 10, digitS: 1 }, '.', { digits: 10, digitS: 0.1 }];

// Transform animations run off the main thread, so the time keeps counting while a step's own work blocks it
function startStopwatch(host) {
  const clock = document.createElement('span');
  clock.className = 'clock';
  const startedAt = performance.now();
  const animations = [];
  host.replaceChildren(clock);
  for (const place of CLOCK_PLACES) {
    if (typeof place === 'string') { clock.append(place); continue; }
    const { digits, digitS } = place;
    const digitWindow = document.createElement('span'), column = document.createElement('span');
    digitWindow.className = 'digit';
    column.textContent = Array.from({ length: digits }, (_, i) => i).join('\n');
    digitWindow.append(column);
    clock.append(digitWindow);
    // Held keyframes instead of steps() easing, which Safari may run on the main thread
    const keyframes = Array.from({ length: digits }, (_, i) => {
      const transform = `translateY(${-100 * i / digits}%)`;
      return [{ offset: i / digits, transform }, { offset: (i + 1) / digits, transform }];
    }).flat();
    animations.push(column.animate(keyframes, { duration: digits * digitS * 1000, iterations: Infinity }));
  }
  return {
    stop() {
      const elapsedMs = performance.now() - startedAt;
      for (const animation of animations) { animation.pause(); animation.currentTime = elapsedMs; }
    }
  };
}

export const steps = {
  rows: {},
  stopwatches: {},  // by step id, for the steps that have started
  started: [],      // in the order they started
  lastChanged: '',  // its state changed last
  current: '',      // marked failed when a load throws

  reset(list) {
    stepsEl.textContent = '';
    this.rows = {}; this.stopwatches = {};
    this.started = [];
    this.lastChanged = list.length ? list[0][0] : '';   // the first step shows until one starts
    for (const [id, name, what] of list) {
      const li = document.createElement('li');
      li.className = 'wait';
      li.innerHTML = '<span class="mark"></span><span class="name"></span><span class="time" aria-hidden="true"></span><span class="detail"></span>';
      li.querySelector('.name').textContent = name;
      li.querySelector('.detail').textContent = what;
      stepsEl.appendChild(li);
      this.rows[id] = li;
    }
    this.showWindow();
    stepsEl.hidden = false;
    cardEl.classList.add('loading');
  },

  set(id, state, detail) {
    const li = this.rows[id];
    if (!li) return;
    if (state === 'active' && !this.stopwatches[id]) {
      this.stopwatches[id] = startStopwatch(li.querySelector('.time'));
      this.started.push(id);
    }
    li.className = state;
    if (detail != null) li.querySelector('.detail').textContent = detail;
    if (state !== 'active' && state !== 'wait') this.stopwatches[id]?.stop();
    this.lastChanged = id;
    this.showWindow();
  },

  // A failed step is the focus, then the latest active one, then the last to change, so a finished step stays until the next starts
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

  finish(ok) {
    cardEl.classList.remove('loading');
    if (ok) stepsEl.hidden = true;
    else for (const id in this.rows) if (this.rows[id].className === 'active') this.set(id, 'off');
  }
};

// Lets a row's change reach the screen before synchronous work blocks it
export const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
