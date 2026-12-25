// The hour and weather being shown, whether from the game or an Observer preset
import {
  SKIES
} from './1-config.js';
import {
  simSky
} from './7e-sky-clock.js';
import {
  renderInputs
} from './7h-view-frustum.js';

// The time chips set the game clock itself, so only weather is a preset
export const skyChoice = {
  sky: 'Game'
};

export function skyInstant() {
  const d = cityNow();
  const now = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  return new Date(Date.now() + (simSky.hour - now) * 3600000);
}

export function conditions() {
  const preset = renderInputs.survivor() ? null : SKIES[skyChoice.sky];
  if (preset) return preset;
  return simSky.on ? simSky.conditions() : null;
}

// Read it with getUTC methods, since the offset comes from the site's longitude
function zoneOffset() {
  return (simSky.site && simSky.site.offset) || 0;
}

function cityNow() {
  return new Date(Date.now() + zoneOffset() * 1000);
}

export function clockText(date) {
  const d = new Date(date.getTime() + zoneOffset() * 1000);
  const h = d.getUTCHours();
  return `${(h + 11) % 12 + 1}:${String(d.getUTCMinutes()).padStart(2, '0')}` +
    ` ${h < 12 ? 'AM' : 'PM'}`;
}

export const daylight = { share: 1 };   // 0 at night to 1 by day
