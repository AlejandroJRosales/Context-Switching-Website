// The line that counts the living, for More and the headset
import {
  fmt
} from './2-core.js';
import {
  providers
} from './4-provider.js';
import {
  simSky
} from './7e-game-sky.js';
import {
  ecosystem
} from './7f-sim.js';

export function populationText() {
  let people = 0, coyotes = 0, deer = 0, aliens = 0;
  for (const a of ecosystem.animals) {
    if (!a.alive) continue;
    if (a.type === 'human') people++; else if (a.type === 'coyote') coyotes++; else if (a.type === 'deer') deer++; else aliens++;
  }
  const parts = [`${fmt(people)} people`];
  if (coyotes || providers.active) parts.push(`${fmt(coyotes)} coyotes`);
  if (deer) parts.push(`${fmt(deer)} deer`);
  if (aliens) parts.push(`${fmt(aliens)} ${aliens === 1 ? 'alien' : 'aliens'}`);
  parts.push(`${fmt(ecosystem.plants.length)} plants`, `day ${simSky.day}`);
  return parts.join(', ');
}
