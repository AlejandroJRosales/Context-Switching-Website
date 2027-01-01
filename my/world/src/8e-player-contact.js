// How the player touches the animals and the cat, by bumps, punches, knockdowns and petting. Draws nothing
import * as THREE from 'three';
import {
  PLAYER_HEALTH, PLAYER_REACH, PLAYER_PUNCH, NPC_GENE_START, NPC_FIGHT_MOVES, EYE_HEIGHT, HEAD_CLEAR, HUMAN_GAIT_JUMP,
  PLAYER_RADIUS, NPC_RADIUS, NPC_ATTACK_COOLDOWN_S
} from './1-config.js';
import {
  tools
} from './2-core.js';
import {
  occ
} from './5-collision.js';
import {
  shelters
} from './6f-cabins.js';
import {
  startFightMove
} from './7c-body-poses.js';
import {
  ecosystem, Ecosystem
} from './7f-sim.js';
import {
  play, player, bodyYaw, physique
} from './8b-player-state.js';
import {
  petting, cat
} from './8d-cat.js';

function cabinAt(x, y, z) {
  for (const c of shelters.list) {
    const qx = x - c.cx, qz = z - c.cz;
    const lx = qx * c.cosR - qz * c.sinR, lz = qx * c.sinR + qz * c.cosR;
    if (Math.abs(lx) < c.inHalfX && Math.abs(lz) < c.inHalfZ && y >= c.floorY - 0.5 && y < c.ceilY) return true;
  }
  return false;
}

// Each world's sim clock starts at 0, and a stale stamp would block the fists
const AVATAR_CLOCKS = { nextAttackAt: 0, moveAt: -Infinity, fightFrom: 0, fightUntil: 0, downAt: -Infinity, downUntil: 0 };

export const playerContact = {
  sheltered: false,       // where nothing knocks the player down
  animalDamage: false,    // true lets punches, bumps and the car cost animals health
  _qPunch: [], _qBump: [],
  _bumpX: NaN, _bumpZ: NaN,   // at the last bumpAnimals, for velocity

  // The player as the sim's hits and knockdowns see it
  avatar: {
    type: 'player', position: new THREE.Vector3(),
    strength: NPC_GENE_START.strength,   // the player has no genes, so a founder's
    startHealth: PLAYER_HEALTH, maxHealth: PLAYER_HEALTH, health: PLAYER_HEALTH,   // never changes, and sets how hard a punch lands
    ...AVATAR_CLOCKS,
    playing: null, moveSide: 1,
    // As an animal's, so the same knockdown code runs on it
    downYaw: 0, downDV: 0,
    isDown(now) { return now < this.downUntil; },
    knockable() { return play.active && !playerContact.sheltered; },   // not in the car or a cabin
    braced() { return player.grounded || player.swimming; },          // no hold mid-jump or falling
    get facingAngle() { return bodyYaw(); },
    get look() { return physique.look; },
    strike() { startFightMove(this, NPC_FIGHT_MOVES.human, ecosystem.time); },
    bodyMassKg() { return physique.massKg(); },
    fightMassKg() { return physique.fightMassKg(); },
    condition() { return 1; },   // always rested, since the player has no needs
    feedOn() { }                 // a punch can kill, but the player does not eat
  },

  reset() { Object.assign(this.avatar, AVATAR_CLOCKS); },

  update() {
    const feet = this.placeAvatar();
    this.sheltered = player.inCar || cabinAt(player.pos.x, feet, player.pos.z);
  },

  placeAvatar() {
    const feet = player.pos.y - EYE_HEIGHT;
    this.avatar.position.set(player.pos.x, feet + (EYE_HEIGHT + HEAD_CLEAR) / 2, player.pos.z);
    return feet;
  },

  // The animal is moved out and the player is not, though both take the same push
  bumpAnimals(px, pz, dt) {
    const av = this.avatar, now = ecosystem.time, playerKg = av.bodyMassKg();
    const mx = px - this._bumpX, mz = pz - this._bumpZ, moved = Math.hypot(mx, mz);
    const still = !(moved < HUMAN_GAIT_JUMP) || !(dt > 0);   // true means no velocity, on a first call, a teleport or no time
    const pvx = still ? 0 : mx / dt, pvz = still ? 0 : mz / dt;
    this._bumpX = px; this._bumpZ = pz;
    const touch = PLAYER_RADIUS + NPC_RADIUS;
    const n = ecosystem.animalGrid.queryInto(this._qBump, px, pz, touch + Math.sqrt(ecosystem.drift2));
    for (let i = 0; i < n; i++) {
      const d = this._qBump[i];
      if (!d.alive || Math.abs(d.position.y - av.position.y) > PLAYER_REACH.height) continue;
      const dx = d.position.x - px, dz = d.position.z - pz, d2 = dx * dx + dz * dz;
      if (d2 >= touch * touch) continue;
      const dist = Math.sqrt(d2), nx = dist > 1e-6 ? dx / dist : Math.sin(d.heading), nz = dist > 1e-6 ? dz / dist : Math.cos(d.heading);
      const ox = ecosystem.fitX(px + nx * touch), oz = ecosystem.fitZ(pz + nz * touch);
      if (!occ.blockedAt(ox, oz)) ecosystem.shove(d, ox, oz);
      if (!ecosystem.freshContact(d)) continue;
      const playerClosing = pvx * nx + pvz * nz;          // m/s into the animal
      const animalClosing = -d.speedAlong(nx, nz, now);   // m/s it moves into the player
      const closing = playerClosing + animalClosing;
      if (closing <= 0) continue;
      const hit = Ecosystem.impact(playerKg, d.bodyMassKg(), closing);
      ecosystem.applyHit(d, av, this.animalDamage ? hit.damage : 0, hit.pushN, false);
      ecosystem.applyHit(av, d, 0, hit.pushN, false);   // the player is pushed but never hurt
    }
  },

  // Once per cooldown
  punch() {
    const av = this.avatar, now = ecosystem.time;
    av.strike();
    if (!play.active || !this.animalDamage || this.sheltered || av.nextAttackAt > now) return;
    const P = PLAYER_PUNCH;
    const px = player.pos.x, pz = player.pos.z;
    const fx = -Math.sin(player.heading), fz = -Math.cos(player.heading);
    const n = ecosystem.animalGrid.queryInto(this._qPunch, px, pz, P.reachM);
    let target = null, best = P.reachM * P.reachM;
    for (let i = 0; i < n; i++) {
      const d = this._qPunch[i];
      if (!d.alive || Math.abs(d.position.y - av.position.y) > PLAYER_REACH.height) continue;
      const dx = d.position.x - px, dz = d.position.z - pz, d2 = dx * dx + dz * dz;
      if (d2 > best || dx * fx + dz * fz < P.coneCos * Math.sqrt(d2)) continue;
      best = d2;
      target = d;
    }
    if (!target) return;
    av.nextAttackAt = now + NPC_ATTACK_COOLDOWN_S;
    ecosystem.fightHit(av, target);   // every animal alike, by the player's strength
  },

  // True while the cat is in reach and can be petted
  canPet() {
    if (!play.active || player.inCar || player.flying || !petting.canPet()) return false;
    const R = PLAYER_REACH, c = cat.position, feet = player.pos.y - EYE_HEIGHT;
    return Math.abs(c.y - feet) <= R.height && tools.distSq(player.pos.x, player.pos.z, c.x, c.z) <= R.radius * R.radius;
  },

  pet() { if (this.canPet()) petting.start(); }
};
