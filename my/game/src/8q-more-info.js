// The text under More, which names the world, the hour and who is alive
import {
  fmt
} from './2-core.js';
import {
  perf
} from './3-gfx.js';
import {
  providers
} from './4-provider.js';
import {
  personInfoFields, personBodyFields
} from './7d-human-body.js';
import {
  simSky
} from './7e-sky-clock.js';
import {
  populationText
} from './7r-health-bars.js';
import {
  conditions, clockText, skyInstant
} from './7s-weather-clock.js';
import {
  physique
} from './8b-player-state.js';
import {
  game
} from './8e-survivor.js';

const moreInfoEl = document.getElementById('moreinfo');

export const moreInfo = {
  placeLabel: '', buildingCount: 0, fps: 0,

  get shown() { return !moreInfoEl.hidden; },
  show(on) { moreInfoEl.hidden = !on; },

  refresh() {
    if (!providers.active || providers.active.details === false) { perf.setText(moreInfoEl, ''); return; }
    let head;
    if (!providers.active.city) head = `Wilderness, seed ${providers.active.seed}`;
    else {
      head = `${fmt(this.buildingCount)} buildings ${this.placeLabel}`;
      head += `, wilderness seed ${providers.active.seed}`;
    }
    const c = conditions(), info = game.on ? -1 : physique.infoKey();
    const sky = simSky.site ? `${clockText(skyInstant())}${c ? '  ' + c.label : ''}` : '';
    const stats = info >= 0 ? [...personInfoFields(info, physique.sex), ...personBodyFields(info, physique.sex, physique.look)] : [];
    const last = [sky, ...stats].filter(Boolean).join(', ');
    const fps = !game.on && this.fps ? `, ${this.fps} fps` : '';
    perf.setText(moreInfoEl, head + '\n' + populationText() + fps + (last ? '\n' + last : ''));
  }
};
