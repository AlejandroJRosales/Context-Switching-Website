// The game's hour and weather
import {
  SKIES, DAY_S, GAME_START_HOUR, GAME_START_SKY, FALLBACK_HOURS
} from './1-config.js';
import {
  tools
} from './2-core.js';

// An Observer preset overrides it
export const simSky = {
  running: false,              // true while a world is in play
  DAY_S,                       // real seconds per game day
  SPAN: [60, 180],             // seconds each weather lasts
  STEP_S: 0.25,
  KINDS: ['Clear', 'Cloudy', 'Overcast', 'Fog', 'Rain', 'Snow', 'Storm'],
  hour: 15, day: 0, kind: 'Rain', timer: 0, acc: 0, lastNow: 0, shownMinute: -1,
  // Observer only, while people, animals and plants go on
  clockPaused: false,     // the hour holds, and so does the sun
  weatherPaused: false,

  site: null,   // { lat, lon, offset }
  sunAltDeg: 90,
  onSkyStep: null, onMinute: null,   // for the sky redraw and More's minute
  get on() { return this.running; },

  start() {
    this.running = true;
    this.hour = GAME_START_HOUR;
    this.day = 0;
    this.startWeather(GAME_START_SKY);
    this.acc = 0;
    this.lastNow = 0;
    this.shownMinute = -1;
  },
  stop() { this.running = false; },

  startWeather(kind) {
    this.kind = kind;
    this.timer = tools.random(this.SPAN[0], this.SPAN[1]);
  },
  randomizeWeather() {
    this.startWeather(this.KINDS[Math.floor(Math.random() * this.KINDS.length)]);
  },
  setHour(hour) {
    this.hour = hour;
    this.shownMinute = -1;
  },

  conditions() { return SKIES[this.kind]; },

  // Real time, so a slow frame rate cannot stretch the day
  update(now) {
    if (!this.running || document.hidden) { this.lastNow = 0; return; }
    const dt = this.lastNow ? tools.clamp((now - this.lastNow) / 1000, 0, 5) : 0;
    this.lastNow = now;
    if (!this.clockPaused) {
      const hours = this.hour + dt * 24 / this.DAY_S;
      this.day += Math.floor(hours / 24);
      this.hour = hours % 24;
    }
    if (!this.weatherPaused) this.timer -= dt;
    let changed = false;
    if (this.timer <= 0) {
      this.randomizeWeather();
      changed = true;
    }
    this.acc += dt;
    if (changed || this.acc >= this.STEP_S) {
      this.acc = 0;
      this.onSkyStep();
    }
    const minute = Math.floor(this.hour * 60);
    if (changed || minute !== this.shownMinute) { this.shownMinute = minute; this.onMinute(); }
  }
};

export function presetHour(name) { return FALLBACK_HOURS[name]; }
