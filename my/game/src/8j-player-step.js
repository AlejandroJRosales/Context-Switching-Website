// Fills 7h-view-frustum's renderInputs and the sim's car box
import * as THREE from 'three';
import {
  SOUND, CAR_R, NPC_RADIUS, CAR_CIRCLES, NPC_UNIT, CAR_STEP_UP, CAR_TOP, CAR_HEALTH_PER_J, CAR_DOOR_SPOTS, CAR_SCALE,
  CAR_TRANSIT, PLAYER_HEIGHT, CROUCH_DROP, EYE_HEIGHT, WALK_SPEED, JOG_SPEED, PLAYER_RADIUS, HEAD_CLEAR, CAM_PITCH,
  CAM_PIVOT, CAM_DIST, FOOT_TURN_RATE, STEP_UP, SWIM_DRAG, SWIM_JUMP, SWIM_FLOAT, GRAVITY, GROUND_SNAP, SWIM_DEPTH,
  bodyJumpSpeed, JUMP_SPEED, SWIM_SPEED, CROUCH_SPEED, RUN_SPEED, FLY_SPEED, CROUCH_RATE, DOWN_VIEW, CAR_LEN, CAR_WID
} from './1-config.js';
import {
  SURVIVOR_CONFIG
} from './1f-survivor-config.js';
import {
  SOUND_MODELS
} from './1b-sound-models.js';
import {
  wake, sound, shortestTurn, smooth01, clamp01, tools, aheadOf, rightOf
} from './2-core.js';
import {
  FIST_STICK
} from './2e-fist-fight.js';
import {
  camera, renderer
} from './3-gfx.js';
import {
  groundAt, providers, _surf
} from './4-provider.js';
import {
  occ, shellAt, solidOverlap, collision, moveAndCollide, ceilingAt, supportAt
} from './5-collision.js';
import {
  ecosystem, Ecosystem
} from './7f-sim.js';
import {
  renderInputs
} from './7h-view-frustum.js';
import {
  play, player, stance, chaseCam, controls, touchMove, facePlayer, held, pedal, physique
} from './8b-player-state.js';
import {
  car, carMassKg, carNear, setPlayerInCar, carPhysics, pushPlayerFromCar
} from './8c-car.js';
import {
  cat, petting
} from './8d-cat.js';
import {
  game
} from './8e-survivor.js';
import {
  gunView, pov, vr, syncDot
} from './8f-view.js';
import {
  updatePlayButtons
} from './8g-buttons.js';

// Its last breakpoint is where the engine loop takes over
const CAR_START_S = SOUND_MODELS[SOUND.car.startModel].breakpointsMs.at(-1) / 1000;

// One impact at the first touch, whose impulse pushes the animal and slows the car's speed and slide by their shares
const _carQ = [], _carHitter = { type: 'car', position: new THREE.Vector3() };   // the car as applyHit's attacker
export function carHits() {
  if (!car.placed || !ecosystem.ready) return;
  const [fx, fz] = aheadOf(car.yaw), [rx, rz] = rightOf(car.yaw);
  const vx = fx * car.speed + rx * car.slip, vz = fz * car.speed + rz * car.slip;
  const touch = CAR_R + NPC_RADIUS, reach = Math.max(...CAR_CIRCLES.map(Math.abs)) + touch + Math.sqrt(ecosystem.drift2);
  const n = ecosystem.animalGrid.queryInto(_carQ, car.x, car.z, reach);
  if (n === 0) return;
  const carKg = carMassKg(), now = ecosystem.time;
  const hurtsAnimal = game.playerHurtsAnimals(), hurtsCar = game.carTakesDamage();   // true means impacts cost that one health
  _carHitter.position.set(car.x, car.y, car.z);
  for (let i = 0; i < n; i++) {
    const a = _carQ[i];
    if (!a.alive) continue;
    const feet = a.position.y - a.footLift() * NPC_UNIT;
    if (feet < car.y - CAR_STEP_UP || feet > car.y + CAR_TOP) continue;   // another floor or a roof
    for (const o of CAR_CIRCLES) {
      const cx = car.x + fx * o, cz = car.z + fz * o;
      const dx = a.position.x - cx, dz = a.position.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= touch * touch) continue;
      const d = Math.sqrt(d2), nx = d > 1e-6 ? dx / d : -fz, nz = d > 1e-6 ? dz / d : fx;   // dead centre, so out the side
      const ox = ecosystem.fitX(cx + nx * touch), oz = ecosystem.fitZ(cz + nz * touch);
      // A falling body is pushed by the car's box in its own physics (Ecosystem.fallBox), not moved out here
      if (!a.fall && !occ.blockedAt(ox, oz)) { a.position.x = ox; a.position.z = oz; }
      if (!ecosystem.freshContact(a)) break;
      const closing = vx * nx + vz * nz - a.speedAlong(nx, nz, now);   // m/s toward each other
      if (closing <= 0) break;
      const hit = Ecosystem.impact(carKg, a.bodyMassKg(), closing);
      ecosystem.applyHit(a, _carHitter, hurtsAnimal ? hit.damage : 0, hit.pushN, false);
      car.speed -= hit.impulseNs * (fx * nx + fz * nz) / carKg;
      car.slip -= hit.impulseNs * (rx * nx + rz * nz) / carKg;
      if (hurtsCar) car.hurt(Ecosystem.impactDamage(hit.energyJ, CAR_HEALTH_PER_J));
      break;
    }
  }
}

// A dead player's body bumps no one, since a looter stands over it
export function playerBumps(dt) {
  if (!play.active || player.inCar || player.flying || game.dead || !ecosystem.ready) { game._bumpX = game._bumpZ = NaN; return; }
  game.placeAvatar();
  game.bumpAnimals(player.pos.x, player.pos.z, dt, SURVIVOR_CONFIG.reach);
}

const _carAt = { x: 0, z: 0 };
function carPoint(l, f, out) {
  out.x = car.x + Math.cos(car.yaw) * l - Math.sin(car.yaw) * f;
  out.z = car.z - Math.sin(car.yaw) * l - Math.cos(car.yaw) * f;
  return out;
}
const carDoor = out => carPoint(CAR_DOOR_SPOTS[0][0] * CAR_SCALE, CAR_DOOR_SPOTS[0][1] * CAR_SCALE, out);
const carSeat = out => carPoint(CAR_TRANSIT.seat[0], CAR_TRANSIT.seat[1], out);
const seatFeetY = () => car.y + CAR_TOP - CAR_TRANSIT.headroomM - (PLAYER_HEIGHT - CROUCH_DROP);

function stepCarTransit(dt) {
  const T = car.transit;
  T.t += dt;
  let x, z, feet, heading = player.heading;
  if (T.entering && T.t < T.walkS) {
    const u = T.t / T.walkS, d = carDoor(_carAt);
    x = T.x0 + (d.x - T.x0) * u; z = T.z0 + (d.z - T.z0) * u; feet = groundAt(x, z);
    if (d.x !== T.x0 || d.z !== T.z0) heading = Math.atan2(T.x0 - d.x, T.z0 - d.z);
  } else {
    const u = smooth01(Math.min(1, (T.t - (T.entering ? T.walkS : 0)) / CAR_TRANSIT.slideS)), k = T.entering ? u : 1 - u;   // 0 outside, 1 seated
    const out = T.entering ? carDoor(_carAt) : { x: T.x1, z: T.z1 }, ox = out.x, oz = out.z, s = carSeat(_carAt);
    x = ox + (s.x - ox) * k; z = oz + (s.z - oz) * k;
    feet = groundAt(ox, oz) + (seatFeetY() - groundAt(ox, oz)) * k;
    heading = car.yaw;
    stance.squat(dt * 2);   // ducked for the slide
    if (u >= 1) { car.transit = null; if (T.entering) boardCar(); else landFromCar(); }
  }
  if (car.transit === null && T.entering) return true;
  player.pos.set(x, feet + EYE_HEIGHT, z);
  player.vel.set(0, 0, 0);
  player.heading = heading;
  return false;
}

function enterCar() {
  if (player.inCar || car.transit || !carNear()) return;
  // A gun in hand goes behind the back first
  if (game.weapon !== null) {
    if (gunView.drawDir !== -1) { gunView.carGun = game.weapon; gunView.holster(enterCar); }
    return;
  }
  const d = carDoor(_carAt);
  car.transit = { entering: true, t: 0, x0: player.pos.x, z0: player.pos.z, x1: 0, z1: 0,
    walkS: Math.min(CAR_TRANSIT.walkMaxS, Math.hypot(d.x - player.pos.x, d.z - player.pos.z) / WALK_SPEED) };
  stance.stand();
  wake();
}

function boardCar() {
  setPlayerInCar(true);
  car.startLeftS = CAR_START_S;   // counted with or without sound, so driving never depends on the Sound setting
  car.gasShare = 0;
  sound.emit('carStart', car.x, car.y, car.z, car);
  stance.stand(); player.crouchY = 0; player.downY = 0;
  chaseCam.reset(car.yaw);
  player.vel.set(0, 0, 0);
  controls.jumpQueued = false;
  touchMove.z = 0;
  cat.board();
  updatePlayButtons();
  wake();
}

function exitCar() {
  if (!player.inCar || car.transit) return;
  const [fx, fz] = aheadOf(car.yaw), [rx, rz] = rightOf(car.yaw);
  for (const [l0, f0] of CAR_DOOR_SPOTS) {
    const l = l0 * CAR_SCALE, f = f0 * CAR_SCALE;
    const px = car.x + rx * l + fx * f, pz = car.z + rz * l + fz * f, g = groundAt(px, pz);
    if (shellAt(px, pz) >= 0) continue;
    if (solidOverlap(px, pz, PLAYER_RADIUS + 0.05, g, g + EYE_HEIGHT + HEAD_CLEAR)) continue;
    setPlayerInCar(false);
    sound.emit('carStop', car.x, car.y, car.z, car);
    const s = carSeat(_carAt);
    player.pos.set(s.x, seatFeetY() + EYE_HEIGHT, s.z);
    player.vel.set(0, 0, 0);
    facePlayer(car.yaw, 0);
    stance.squat(CAR_TRANSIT.slideS);
    car.transit = { entering: false, t: 0, walkS: 0, x0: s.x, z0: s.z, x1: px, z1: pz };
    cat.alight();
    updatePlayButtons();
    wake();
    return;
  }
}

function landFromCar() {
  stance.stand();
  player.grounded = false;
  const gun = gunView.carGun;
  gunView.carGun = null;
  if (gun && (game.on ? game.inventory.includes(gun) : game.weaponChoice)) gunView.draw(gun);
  updatePlayButtons();
  wake();
}

export function toggleCar() {
  if (player.inCar) exitCar(); else enterCar();
}

function driveStep(dt) {
  controls.jumpQueued = false;

  const starting = car.startLeftS > 0;
  car.startLeftS = Math.max(0, car.startLeftS - dt);
  let throttle = 0, steer = 0;
  const driving = play.active && !starting && !pov.global;
  if (driving) {
    if (held('forward')) throttle += 1;
    if (held('back')) throttle -= 1;
    if (held('left')) steer += 1;
    if (held('right')) steer -= 1;
    if (controls.stickId !== null) steer -= touchMove.x;
    if (pedal.brake) throttle -= 1;
    else if (pedal.gas) throttle += 1;
  }
  // The engine sound's only input
  const gasHeld = driving && (held('forward') || (pedal.gas && !pedal.brake));
  car.gasShare = clamp01(car.gasShare + (gasHeld ? dt / SOUND.car.gasRiseS : -dt / SOUND.car.gasFallS));
  sound.emit('carEngine', car.x, car.y, car.z, car);   // every driving frame, since the engine follows the car
  throttle = tools.clamp(throttle, -1, 1);
  steer = tools.clamp(steer, -1, 1);
  carPhysics(dt, throttle, steer, play.active && held('jump'));

  chaseCam.step(dt, car.yaw, Math.abs(car.speed) > 1, CAM_PITCH, -1.1, 0.5);
  const yaw = player.yaw, pitch = player.pitch;

  // Shortened before walls
  const px = car.x, py = car.y + CAM_PIVOT, pz = car.z;
  const bx = Math.sin(yaw) * Math.cos(pitch), by = -Math.sin(pitch), bz = Math.cos(yaw) * Math.cos(pitch);
  let boom = CAM_DIST;
  for (let d = 0.6; d <= CAM_DIST; d += 0.4) {
    const x = px + bx * d, y = py + by * d, z = pz + bz * d;
    const s = shellAt(x, z);
    if ((s >= 0 && y < collision.shells[s].top + 0.3) || solidOverlap(x, z, 0.3, y - 0.3, y + 0.3)) {
      boom = Math.max(1.0, d - 0.5);
      break;
    }
  }
  const cx = px + bx * boom, cz = pz + bz * boom;
  const cy = Math.max(py + by * boom, groundAt(cx, cz) + 0.4);

  player.pos.set(cx, cy, cz);
  camera.position.copy(player.pos);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
}

const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
// Shares, then metres
const _move = { ahead: 0, right: 0, dx: 0, dy: 0, dz: 0 };

function moveInput(out) {
  out.ahead = out.right = 0;
  if (!pov.global) {
    if (held('forward')) out.ahead += 1;
    if (held('back')) out.ahead -= 1;
    if (held('right')) out.right += 1;
    if (held('left')) out.right -= 1;
    if (controls.stickId !== null) { out.right += touchMove.x; out.ahead += touchMove.z; }
  }
  if (renderer.xr.isPresenting) { out.right += vr.moveX; out.ahead -= vr.moveY; }
}

// The movement stick picks the hand and only the attack button throws it
// While a person the player has punched is in range and the hands are empty, left and right stop walking, and ahead and back still do, so the player can step away
const boxing = {
  // The person it is squared up to, or null while the stick walks. Kept on the avatar, whose hands block while it is set
  get target() { return game.avatar.squaredUpTo; },
  set target(person) { game.avatar.squaredUpTo = person; },
  pushed: 0,      // the side the stick is pushed to, 1 right, -1 left, 0 neither

  stop() { this.target = null; },

  // The opposite hand to the push, as a `side` of startFightMove. That counts left as 1, so the signs already cross
  // Undefined with the stick centred, which alternates the hands
  pickedHand() { return this.pushed === 0 ? undefined : this.pushed; },

  inRange(person) {
    const reach = SURVIVOR_CONFIG.punch.reachM + FIST_STICK.leaveM, { x, y, z } = person.position, at = game.avatar.position;
    return person.alive && person.boxedUntil > ecosystem.time && Math.hypot(x - player.pos.x, z - player.pos.z) <= reach && Math.abs(y - at.y) <= SURVIVOR_CONFIG.reach.height;
  },

  step(m, canBox) {
    const { x, z } = touchMove, off = Math.abs(x), pushedBefore = this.pushed;
    if (controls.stickId === null || off < FIST_STICK.centre) this.pushed = 0;
    else if (off >= FIST_STICK.pickAt && off >= Math.abs(z)) this.pushed = Math.sign(x);
    if (!canBox || controls.stickId === null || !game.punchesLand()) { this.stop(); return; }
    if (this.target !== null && !this.inRange(this.target)) this.stop();

    const newPush = this.pushed !== 0 && this.pushed !== pushedBefore, centred = Math.hypot(x, z) < FIST_STICK.centre;
    // Only a new push or a centred stick squares up, so running past someone neither stops nor hits them
    if (this.target === null && (newPush || centred)) this.target = game.punchTarget(true);
    if (this.target === null) return;
    m.right = 0;
    if (centred || Math.abs(z) <= off) m.ahead = 0;
  }
};

// A swimmer goes where the view points, up and down too
function moveVector(m, speed, dt) {
  m.dx = m.dy = m.dz = 0;
  const len = Math.hypot(m.right, m.ahead);
  if (len === 0) return;
  const scale = Math.min(len, 1) / len;
  const ahead = m.ahead * scale, side = m.right * scale;
  fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const level = player.swimming ? Math.cos(player.pitch) : 1;
  m.dx = (fwd.x * ahead * level + right.x * side) * speed * dt;
  m.dz = (fwd.z * ahead * level + right.z * side) * speed * dt;
  if (player.swimming) m.dy = Math.sin(player.pitch) * ahead * speed * dt;
}

const inThirdPerson = () => pov.mode === '3rd' && !renderer.xr.isPresenting;

// In 1st person, in a headset and while aiming, moving must not turn the view
function turnView(m, dt) {
  const amount = Math.hypot(m.right, m.ahead), follows = inThirdPerson() && !gunView.aiming && amount > 0;
  // A swimmer steers up and down with the view, so levelling it would end a dive
  chaseCam.stepOnFoot(dt, follows ? m.right / Math.max(1, amount) : 0, follows && !player.swimming);
}

function turnBody(dx, dz, knockedDown, dt) {
  if (!inThirdPerson()) { if (!knockedDown) player.heading = player.yaw; return; }
  // Boxing, the body faces the other person even while stepping back
  if (boxing.target !== null) { dx = boxing.target.position.x - player.pos.x; dz = boxing.target.position.z - player.pos.z; }
  if (dx !== 0 || dz !== 0) {
    const dh = shortestTurn(Math.atan2(-dx, -dz) - player.heading);
    const maxTurn = FOOT_TURN_RATE * dt;
    player.heading += tools.clamp(dh, -maxTurn, maxTurn);
  }
}

// A gun fires once per tap while aiming. The attack button keeps punching on a hold, with the hand the stick picks
function attackStep(knockedDown) {
  const av = game.avatar;
  if (play.active && !knockedDown) {
    if (game.weapon) { if (controls.attackQueued && gunView.aiming) game.fire(); }
    else {
      if (boxing.target !== null) av.holdGuard();
      if ((controls.attackQueued || pedal.attack) && av.punchReady()) game.punch(boxing.pickedHand());
    }
  }
  controls.attackQueued = false;
}

function takeJump(canAct) {
  const asked = canAct && (held('jump') || controls.jumpQueued || pedal.jump);
  controls.jumpQueued = false;
  return asked;
}

// No collision but the ground
function flyStep(m, speed, dt) {
  controls.jumpQueued = false;
  player.pos.x += m.dx;
  player.pos.z += m.dz;
  player.vel.y = 0;
  player.grounded = false;
  const keyClimb = play.active ? (held('jump') ? 1 : 0) - (held('run') ? 1 : 0) : 0;
  const vy = tools.clamp(controls.climb + keyClimb, -1, 1);
  player.pos.y += vy * speed * dt;
  player.pos.y = Math.max(player.pos.y, groundAt(player.pos.x, player.pos.z) + EYE_HEIGHT);
}

// Walls stop a swimmer, and drag, float cap and bed bound the vertical
function swimStep(m, waterTop, waterDip, jumpSpeed, canAct, dt) {
  moveAndCollide(player.pos, m.dx, m.dz, STEP_UP);
  player.vel.y *= Math.max(0, 1 - SWIM_DRAG * dt);
  if (takeJump(canAct)) player.vel.y = jumpSpeed * SWIM_JUMP;
  player.pos.y += player.vel.y * dt + m.dy;
  const cap = waterTop + SWIM_FLOAT;
  if (player.pos.y > cap) { player.pos.y = cap; if (player.vel.y > 0) player.vel.y = 0; }
  const bed = waterTop + waterDip + EYE_HEIGHT;
  if (player.pos.y < bed) { player.pos.y = bed; player.vel.y = 0; }
  player.grounded = false;
}

function walkStep(m, jumpSpeed, canAct, dt) {
  // Horizontal first, so the roof lookup starts clear of walls
  const wasGrounded = player.grounded, stepUp = wasGrounded ? STEP_UP : 0;
  moveAndCollide(player.pos, m.dx, m.dz, stepUp);
  if (pushPlayerFromCar()) moveAndCollide(player.pos, 0, 0, stepUp);

  if (takeJump(canAct) && player.grounded) {
    player.vel.y = jumpSpeed;
    player.grounded = false;
  }
  player.vel.y -= GRAVITY * dt;

  const fromFeet = player.pos.y - EYE_HEIGHT;
  player.pos.y += player.vel.y * dt;
  if (player.vel.y > 0) {
    const c = ceilingAt(player.pos.x, player.pos.z,
      fromFeet + EYE_HEIGHT + HEAD_CLEAR, player.pos.y + HEAD_CLEAR);
    if (c < Infinity) { player.pos.y = c - HEAD_CLEAR; player.vel.y = 0; }
  }

  // Decided again each frame, so walking off an edge falls
  player.grounded = false;
  if (player.vel.y > 0) return;
  const lowest = player.pos.y - EYE_HEIGHT - (wasGrounded ? GROUND_SNAP : 0);   // snaps down a little while walking
  const floorY = supportAt(player.pos.x, player.pos.z, fromFeet, lowest, stepUp);
  if (lowest > floorY) return;
  if (!wasGrounded) game.land(-player.vel.y);
  player.pos.y = floorY + EYE_HEIGHT;
  player.vel.y = 0;
  player.grounded = true;
}

function transitStep(dt) {
  player.running = false; player.swimming = false;
  if (car.speed !== 0 || car.slip !== 0) carPhysics(dt, 0, 0, true);
  if (stepCarTransit(dt)) { playerStep(0); return; }   // boarded this frame, so one car step places the camera
  gunView.step(dt);
  controls.attackQueued = controls.jumpQueued = false;
  boxing.stop();
  poseFrame(dt);
}

function inCarStep(dt) {
  player.running = false; player.swimming = false;
  boxing.stop();
  pov.hideBody();
  gunView.stow();
  syncDot();
  driveStep(dt);
  updatePlayButtons();
  vr.placeRig();
}

export function playerStep(dt) {
  petting.update(dt, game.dead);
  if (player.inCar) { inCarStep(dt); return; }
  if (car.transit) { transitStep(dt); return; }
  if (car.speed !== 0 || car.slip !== 0) carPhysics(dt, 0, 0, true);

  // Until the hold ends
  const knockedDown = game.avatar.isDown(ecosystem.time), canAct = play.active && !knockedDown;
  const m = _move;
  moveInput(m);

  if (providers.active) providers.active.surface(player.pos.x, player.pos.z, _surf);
  else { _surf.base = 0; _surf.dip = 0; }
  const waterTop = _surf.base, waterDip = _surf.dip;
  player.swimming = !!providers.active && !player.flying && -waterDip > SWIM_DEPTH && player.pos.y - EYE_HEIGHT < waterTop;

  // In flight the run key means down
  const mayRun = play.active && !player.flying && !player.swimming && game.canRun();
  const sprint = stance.sprinting(mayRun && (held('run') || pedal.sprint));
  // The body's pace scales the speed on foot only
  const pace = physique.look ? physique.look.pace : 1;
  const jumpSpeed = bodyJumpSpeed(JUMP_SPEED, pace);
  const footSpeed = player.swimming ? WALK_SPEED * SWIM_SPEED :
    stance.low ? CROUCH_SPEED :
      sprint ? RUN_SPEED : JOG_SPEED;
  const speed = player.flying ? FLY_SPEED : footSpeed * pace;
  player.running = sprint && !stance.low && (m.right !== 0 || m.ahead !== 0) && play.active;
  if (!canAct) m.right = m.ahead = 0;
  boxing.step(m, canAct && !sprint && !player.flying && !player.swimming && !pov.global && game.weapon === null);   // holding sprint always runs
  moveVector(m, speed, dt);
  turnBody(m.dx, m.dz, knockedDown, dt);
  turnView(m, dt);
  gunView.step(dt);
  attackStep(knockedDown);

  if (player.flying) flyStep(m, speed, dt);
  else if (player.swimming) swimStep(m, waterTop, waterDip, jumpSpeed, canAct, dt);
  else walkStep(m, jumpSpeed, canAct, dt);
  if (ecosystem.ready) { player.pos.x = ecosystem.fitX(player.pos.x); player.pos.z = ecosystem.fitZ(player.pos.z); }

  poseFrame(dt);
}

function poseFrame(dt) {
  stance.tick(dt);
  const crouchTo = stance.low && !player.flying ? CROUCH_DROP : 0;
  player.crouchY = player.crouchY < crouchTo ? Math.min(crouchTo, player.crouchY + CROUCH_RATE * dt)
    : Math.max(crouchTo, player.crouchY - CROUCH_RATE * dt);
  const lying = pov.mode === '1st' && !renderer.xr.isPresenting && !player.inCar && game.avatar.isDown(ecosystem.time);
  const downTo = lying ? EYE_HEIGHT - DOWN_VIEW.eyeM : 0;
  player.downY = player.downY < downTo ? Math.min(downTo, player.downY + DOWN_VIEW.rate * dt) : Math.max(downTo, player.downY - DOWN_VIEW.rate * dt);
  camera.position.copy(player.pos);
  camera.position.y -= Math.max(player.crouchY, player.downY);   // the lower of a crouch and lying down
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  pov.apply(dt);
  gunView.place();
  syncDot();
  vr.placeRig();
  updatePlayButtons();
}

export function movementHeld() {
  return controls.stickId !== null || controls.climb !== 0 || controls.jumpQueued || controls.attackQueued || pedal.gas || pedal.brake || pedal.jump || pedal.attack ||
    gunView.aim !== (gunView.aiming ? 1 : 0) || gunView.recoil > 0 || gunView.drawDir !== 0 || game.reloadUntil >= 0 || car.transit !== null ||
    ['forward', 'back', 'left', 'right', 'jump'].some(held) || (player.flying && held('run'));
}

renderInputs.player = player;
renderInputs.casters = () => [cat.mesh, physique.mesh, car.mesh];
renderInputs.survivor = () => game.on;
renderInputs.pointerTaken = id => id === controls.stickId || id === controls.lookId;
renderInputs.locked = () => play.locked;
renderInputs.globalView = () => pov.global;
// Centre, ground, front and right axes, half sizes and top
const _carFallBox = { cx: 0, cz: 0, y: 0, fx: 0, fz: 1, sx: 1, sz: 0, halfLen: CAR_LEN / 2, halfWid: CAR_WID / 2, top: CAR_TOP };
ecosystem.fallBox = () => {
  if (!car.placed) return null;
  const b = _carFallBox;
  b.cx = car.x; b.cz = car.z; b.y = car.y;
  [b.fx, b.fz] = aheadOf(car.yaw);
  [b.sx, b.sz] = rightOf(car.yaw);
  return b;
};
ecosystem.carHull = () => car.placed ? car.hull : null;
