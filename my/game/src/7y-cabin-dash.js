// Apocalypse's opening, an alien that runs past the player's cabin to the city and on after a person
import {
  CABIN_DASH, CABIN_SIDE_REACH, CABIN_SCALE, CABIN_M
} from './1-config.js';
import {
  groundAt
} from './4-provider.js';
import {
  cover, isOpen, outdoorSpawn
} from './5-collision.js';
import {
  ecosystem
} from './7f-sim.js';

const along = (from, angle, metres) => [from[0] + Math.sin(angle) * metres, from[1] + Math.cos(angle) * metres];
const spawnAt = (type, point) => ecosystem.spawn(type, 1, { spawnPoint: () => point }) === 1 ? ecosystem.animals.at(-1) : null;

// Whether the parked car stands wholly to one side of the lane
function missesCar(start, angle, clearM) {
  const box = ecosystem.fallBox();
  if (box === null) return true;
  const offs = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, w]) => {
    const x = box.cx + box.fx * box.halfLen * u + box.sx * box.halfWid * w - start[0];
    const z = box.cz + box.fz * box.halfLen * u + box.sz * box.halfWid * w - start[1];
    return x * Math.cos(angle) - z * Math.sin(angle);   // metres to the side of the lane
  });
  return Math.min(...offs) > clearM || Math.max(...offs) < -clearM;
}

export const cabinDash = {
  cabin: null,   // the player's cabin until the alien has run, else null

  arm(cabin) { this.cabin = cabin; },
  reset() { this.cabin = null; },

  // `sheltered` is whether the player is still inside
  step(sheltered) {
    if (this.cabin === null || sheltered) return;
    this.run(this.cabin);
    this.reset();
  },

  // Left is the player's as they step out. The door faces along the cabin's yaw, to the city
  run(cabin) {
    const D = CABIN_DASH, door = [cabin.x, cabin.z], left = cabin.yaw + Math.PI / 2;
    const angle = cabin.yaw - D.angleDeg * Math.PI / 180;   // from the left side, across the front
    const wallM = CABIN_SIDE_REACH * CABIN_SCALE * CABIN_M, [nearest, farthest] = D.besideM;
    let start = null;
    for (let m = nearest; m <= farthest && start === null; m += 0.5) {
      const spot = along(door, left, wallM + m);
      if (isOpen(...spot) && missesCar(spot, angle, D.carClearM)) start = spot;
    }
    const alien = spawnAt('alien', start ?? outdoorSpawn(...along(door, left, wallM + nearest)));
    if (alien === null) return;
    const from = [alien.position.x, alien.position.z], end = outdoorSpawn(...along(from, angle, D.runM));
    alien.startDash(...end);

    const person = spawnAt('human', this.preySpot(end, angle, alien));
    if (person === null) return;
    person.gun = null; person.looter = false;   // the armed stand and shoot, while the unarmed flee on down the lane
    person.standFor(D.runM / alien.sprintSpeed());   // or they could wander out of the alien's sight before it is there
    alien.mark = person;
  },

  // Past the run's end and in sight of it, as near straight on as there is room
  preySpot(end, angle, alien) {
    const { preyAheadM: [nearest, farthest], preySpreadDeg } = CABIN_DASH;
    const eyeM = alien.eyeY() - groundAt(alien.position.x, alien.position.z), eyeY = groundAt(...end) + eyeM;
    for (let off = 0; off <= preySpreadDeg; off += 5) for (const side of off === 0 ? [1] : [1, -1]) {
      for (let m = farthest; m >= nearest; m -= 2) {
        const spot = along(end, angle + side * off * Math.PI / 180, m);
        if (isOpen(...spot) && !cover.blocks(end[0], eyeY, end[1], spot[0], groundAt(...spot) + 1, spot[1])) return spot;
      }
    }
    return outdoorSpawn(...along(end, angle, nearest));
  }
};
