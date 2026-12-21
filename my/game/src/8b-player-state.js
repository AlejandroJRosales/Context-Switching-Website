// 8b-player-state.js: PLAYER STATE, the player, their body, held keys and controls, stance and the driving camera's follow.
// Owns no DOM and draws nothing; the other player files read and write it.
// May import 1-config.js to 8a-render.js.
import * as THREE from 'three';
import {
  PLAYER_HS, NPC_ADULT_AGE, NPC_SIZE, NPC_SIZE_Z_MAX, NPC_UNIT, NPC_START_AGE, NPC_TICKS_PER_YEAR, EYE_HEIGHT,
  KEY_BINDINGS, CAM_FOLLOW, CAM_LOOK_HOLD
} from './1-config.js';
import {
  tools, wake
} from './2-core.js';
import {
  humanLook, customizeHumanLook, ecosystem, humanMassKg, humanFightMassKg, personInfoKey
} from './7b-sim.js';

// PHYSIQUE: the player's body, a random person drawn each spawn or the start screen's Custom one; eye and collision stay
// PLAYER_HEIGHT's.
export const physique = {
  look: null,
  sex: null,
  heightScale: PLAYER_HS,
  ageBase: NPC_ADULT_AGE,   // years at tick 0, aging on the people's clock
  mesh: null,               // the drawn body (pov.build)

  // A new body: null for Random, or Custom with only its looks drawn.
  draw(custom) {
    this.sex = custom ? custom.sex : (Math.random() < 0.5 ? 'male' : 'female');
    this.look = humanLook(this.sex);
    if (custom) customizeHumanLook(this.look, custom);
    const sizes = NPC_SIZE.human, [mean, std] = sizes[this.sex];
    const heightM = custom ? custom.heightM : mean + std * Math.max(-NPC_SIZE_Z_MAX, Math.min(NPC_SIZE_Z_MAX, tools.gauss()));
    this.heightScale = heightM / (sizes.rig * NPC_UNIT);
    this.ageBase = custom ? custom.age : NPC_START_AGE[0] + Math.random() * (NPC_START_AGE[1] - NPC_START_AGE[0]);
  },

  ageYears() { return this.ageBase + ecosystem.ticks / NPC_TICKS_PER_YEAR; },
  heightM() { return this.heightScale * NPC_SIZE.human.rig * NPC_UNIT; },
  massKg() { return humanMassKg(this.sex, this.look, this.heightM()); },
  fightMassKg() { return humanFightMassKg(this.sex, this.look, this.heightM()); },
  // stats readout key, or -1 before the first body
  infoKey() { return this.look ? personInfoKey(Math.floor(this.ageYears()), this.sex, this.look, this.heightM()) : -1; }
};

// The body's facing: the rig faces +z at 0, the camera -z.
export const bodyYaw = () => player.heading + Math.PI;

export const player = {
  pos: new THREE.Vector3(0, EYE_HEIGHT, 0),
  vel: new THREE.Vector3(),
  yaw: 0,            // view direction
  pitch: 0,
  heading: 0,        // body facing on foot, turning toward the move
  grounded: true,
  running: false,    // sprinting this frame
  inCar: false,      // driving; the cat's is cat.inCar
  flying: false,
  swimming: false,   // this frame, in deep water
  crouchY: 0,        // metres the eye has dropped into a crouch
  downY: 0           // DOWN VIEW: metres the 1st-person eye has dropped toward the ground while knocked down or dead
};
// CONTROLS: input the binds write and playerStep reads.
export const controls = {
  jumpQueued: false,      // a tap to jump, used by the next step
  attackQueued: false,    // a tap to punch or shoot, used by the next step
  climb: 0,               // the held climb button while flying, 1 up, -1 down, 0 none
  stickId: null,          // the pointer on the move stick, or null
  lookId: null,           // the pointer turning the view, or null
  pointerType: 'mouse'    // the last pointer used, so a tap load skips pointer lock
};
export const keys = new Set();   // KeyboardEvent.code of every key down
export const held = action => KEY_BINDINGS[action].some(code => keys.has(code));   // true while a key of this KEY_BINDINGS action is down
// In play: input accepted (active), pointer locked (locked); main sets both.
export const play = {
  active: false,
  locked: false
};

export const touchMove = { x: 0, z: 0 };

// STANCE: crouch and sprint exclude each other, latest wins. squat(seconds) holds the body low. `low`: crouched or
// squatting.
export const stance = {
  crouched: false,
  squatLeft: 0,           // squat seconds left
  sprintBlocked: false,   // crouched while sprint was held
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

  // sprint input to running
  sprinting(held) {
    if (held && !this._sprintWas) { this.crouched = false; this.sprintBlocked = false; }
    if (!held) this.sprintBlocked = false;
    this._sprintWas = held;
    return held && !this.sprintBlocked;
  }
};
// knob offset (px), drawn once per frame
export const touchKnob = {
  dx: 0,
  dy: 0,
  dirty: false
};

// CHASE CAMERA (the car only): driving swings the view behind the heading CAM_LOOK_HOLD after the last look.
export const chaseCam = {
  camYaw: 0, lookYaw: 0, lookPitch: 0, lookAt: 0, shownYaw: 0, shownPitch: 0, settling: false,

  // behind `heading`
  reset(heading) {
    this.camYaw = heading;
    this.lookYaw = this.lookPitch = this.lookAt = 0;
    this.shownYaw = player.yaw; this.shownPitch = player.pitch;
    this.settling = false;
  },

  // Follow `heading`, pitch within [minPitch, maxPitch]; writes player.yaw and pitch.
  step(dt, heading, moving, basePitch, minPitch, maxPitch) {
    const dYaw = player.yaw - this.shownYaw, dPitch = player.pitch - this.shownPitch;
    const now = performance.now();
    if (dYaw !== 0 || dPitch !== 0) this.lookAt = now;
    this.lookYaw += dYaw;
    this.lookPitch += dPitch;

    let dy = heading - this.camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.camYaw += dy * (1 - Math.exp(-CAM_FOLLOW * dt));
    if (now - this.lookAt > CAM_LOOK_HOLD && moving) {
      const k = Math.exp(-2 * dt);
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

// Face body and view along `yaw`.
export function facePlayer(yaw, pitch) {
  player.yaw = player.heading = yaw;
  player.pitch = pitch;
  chaseCam.reset(yaw);
}
export const pedal = { gas: false, brake: false, sprint: false, jump: false, attack: false, drift: false };   // drift: DRIFT MODE while held
export const touchUi = () => matchMedia('(pointer: coarse)').matches || controls.pointerType === 'touch';
