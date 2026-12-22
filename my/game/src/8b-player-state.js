// Owns no DOM and draws nothing, and the other player files read and write it
import * as THREE from 'three';
import {
  PLAYER_HS, NPC_ADULT_AGE, NPC_SIZE, NPC_SIZE_Z_MAX, NPC_UNIT, NPC_START_AGE, NPC_TICKS_PER_YEAR, EYE_HEIGHT,
  KEY_BINDINGS, CAM_FOLLOW, CAM_LOOK_HOLD, CAM_PITCH, CAM_SETTLE_RATE, FOOT_CAM_TURN_RATE
} from './1-config.js';
import {
  tools, wake
} from './2-core.js';
import {
  humanLook, customizeHumanLook, ecosystem, humanMassKg, humanFightMassKg, personInfoKey
} from './7b-sim.js';

// Null for Random, or Custom with only its choices drawn. The look is a copy, so a later change to the choices leaves this body as it is
export function playerBodyOf(custom) {
  const sex = custom ? custom.sex : (Math.random() < 0.5 ? 'male' : 'female');
  const look = custom ? structuredClone(custom.look) : humanLook(sex);
  if (custom) customizeHumanLook(look, custom);
  const sizes = NPC_SIZE.human, [mean, std] = sizes[sex];
  const heightM = custom ? custom.heightM : mean + std * Math.max(-NPC_SIZE_Z_MAX, Math.min(NPC_SIZE_Z_MAX, tools.gauss()));
  return { sex, look, heightScale: heightM / (sizes.rig * NPC_UNIT) };
}

// The eye and collision stay at PLAYER_HEIGHT whatever body is drawn
export const physique = {
  look: null,
  sex: null,
  heightScale: PLAYER_HS,
  ageBase: NPC_ADULT_AGE,   // at tick 0, aging on the people's clock
  mesh: null,

  draw(custom) {
    Object.assign(this, playerBodyOf(custom));
    this.ageBase = custom ? custom.age : NPC_START_AGE[0] + Math.random() * (NPC_START_AGE[1] - NPC_START_AGE[0]);
  },

  ageYears() { return this.ageBase + ecosystem.ticks / NPC_TICKS_PER_YEAR; },
  heightM() { return this.heightScale * NPC_SIZE.human.rig * NPC_UNIT; },
  massKg() { return humanMassKg(this.sex, this.look, this.heightM()); },
  fightMassKg() { return humanFightMassKg(this.sex, this.look, this.heightM()); },
  infoKey() { return this.look ? personInfoKey(Math.floor(this.ageYears()), this.sex, this.look, this.heightM()) : -1; }
};

// The rig faces +z at 0, the camera -z
export const bodyYaw = () => player.heading + Math.PI;

export const player = {
  pos: new THREE.Vector3(0, EYE_HEIGHT, 0),
  vel: new THREE.Vector3(),
  yaw: 0,            // view direction
  pitch: 0,
  heading: 0,        // body facing on foot, turning toward the move
  grounded: true,
  running: false,
  inCar: false,      // the cat has its own cat.inCar
  flying: false,
  swimming: false,
  crouchY: 0,        // metres the eye has dropped into a crouch
  downY: 0           // metres the 1st-person eye has dropped while knocked down or dead
};
export const controls = {
  jumpQueued: false,      // a tap to jump, used by the next step
  attackQueued: false,    // a tap to punch or shoot, used by the next step
  climb: 0,               // 1 up, -1 down, 0 none
  stickId: null,          // the pointer on the move stick, or null
  lookId: null,           // the pointer turning the view, or null
  pointerType: 'mouse'    // so a tap load skips pointer lock
};
export const keys = new Set();   // by KeyboardEvent.code
export const held = action => KEY_BINDINGS[action].some(code => keys.has(code));
export const play = {
  active: false,
  locked: false
};

export const touchMove = { x: 0, z: 0 };

// Crouch and sprint exclude each other, and the latest wins
export const stance = {
  crouched: false,
  squatLeft: 0,
  sprintBlocked: false,   // true when it crouched while sprint was held
  _sprintWas: false,

  get squatting() { return this.squatLeft > 0; },
  get low() { return this.crouched || this.squatting; },

  toggleCrouch() {
    this.crouched = !this.crouched;
    if (this.crouched) this.sprintBlocked = true;
  },
  stand() { this.crouched = false; this.squatLeft = 0; },
  squat(seconds) { this.squatLeft = Math.max(this.squatLeft, seconds); wake(); },   // a longer squat stands
  unsquat() { this.squatLeft = 0; },
  tick(dt) { this.squatLeft = Math.max(0, this.squatLeft - dt); },

  sprinting(held) {
    if (held && !this._sprintWas) { this.crouched = false; this.sprintBlocked = false; }
    if (!held) this.sprintBlocked = false;
    this._sprintWas = held;
    return held && !this.sprintBlocked;
  }
};
// Px, drawn once per frame
export const touchKnob = {
  dx: 0,
  dy: 0,
  dirty: false
};

// Turns the view the way the car or the walking body goes, once CAM_LOOK_HOLD has passed since the last look
export const chaseCam = {
  camYaw: 0, lookYaw: 0, lookPitch: 0, lookAt: 0, shownYaw: 0, shownPitch: 0, settling: false,

  reset(heading) {
    this.camYaw = heading;
    this.lookYaw = this.lookPitch = this.lookAt = 0;
    this.shownYaw = player.yaw; this.shownPitch = player.pitch;
    this.settling = false;
  },

  // Any view change since the last frame was the person looking
  lookIdle() {
    const now = performance.now();
    if (player.yaw !== this.shownYaw || player.pitch !== this.shownPitch) this.lookAt = now;
    return now - this.lookAt > CAM_LOOK_HOLD;
  },

  // Called every frame on foot. `sideways` is the move's share to the right, -1 to 1, so straight back gives 0 and never spins the view.
  // `levels` eases the up and down angle to CAM_PITCH
  stepOnFoot(dt, sideways, levels) {
    if (this.lookIdle()) {
      player.yaw -= sideways * FOOT_CAM_TURN_RATE * dt;
      if (levels) player.pitch = CAM_PITCH + (player.pitch - CAM_PITCH) * Math.exp(-CAM_SETTLE_RATE * dt);
    }
    this.shownYaw = player.yaw; this.shownPitch = player.pitch;
    this.settling = false;
  },

  step(dt, heading, moving, basePitch, minPitch, maxPitch) {
    const dYaw = player.yaw - this.shownYaw, dPitch = player.pitch - this.shownPitch;
    const lookIdle = this.lookIdle();
    this.lookYaw += dYaw;
    this.lookPitch += dPitch;

    let dy = heading - this.camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.camYaw += dy * (1 - Math.exp(-CAM_FOLLOW * dt));
    if (lookIdle && moving) {
      const k = Math.exp(-CAM_SETTLE_RATE * dt);
      this.lookYaw *= k; this.lookPitch *= k;
      if (Math.abs(this.lookYaw) < 1e-4) this.lookYaw = 0;
      if (Math.abs(this.lookPitch) < 1e-4) this.lookPitch = 0;
    }
    this.lookPitch = Math.max(minPitch - basePitch, Math.min(maxPitch - basePitch, this.lookPitch));
    player.yaw = this.shownYaw = this.camYaw + this.lookYaw;
    player.pitch = this.shownPitch = basePitch + this.lookPitch;
    this.settling = Math.abs(dy) > 1e-4 || this.lookYaw !== 0 || this.lookPitch !== 0;
  }
};

export function facePlayer(yaw, pitch) {
  player.yaw = player.heading = yaw;
  player.pitch = pitch;
  chaseCam.reset(yaw);
}
export const pedal = { gas: false, brake: false, sprint: false, jump: false, attack: false, drift: false };
export const touchUi = () => matchMedia('(pointer: coarse)').matches || controls.pointerType === 'touch';
