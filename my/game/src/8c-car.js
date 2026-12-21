// 8c-car.js: CAR, the car's data, mesh, parking and physics, and pushing the player out of it.
// May import 1-config.js to 8b-player-state.js and three.
import * as THREE from 'three';
import {
  CAR_MAX_HEALTH, CAR_LEN, CAR_SCALE, CAR_WID, CAR_WHEELBASE, CAR_TRACK, CAR_WHEEL_R, CAR_CIRCLES, CAR_R, CAR_STEP_UP,
  CAR_TOP, PATH_KINDS, ROAD_WIDTH, STREET_STEP, CABIN_SCALE, CABIN_M, CABIN_CAR_GAP, CABIN_CAR_WALKWAY, CAR_MASS_KG,
  CAR_STEER_MAX, CAR_STEER_FALL, CAR_STEER_RATE, CAR_BRAKE, CAR_ACCEL_MAX, CAR_POWER, CAR_REV_MAX, CAR_REV_ACCEL,
  CAR_ROLL, carDragPerM, CAR_ENGINE_BRK, CAR_HANDBRAKE, CAR_G, CAR_DRIFT, CAR_GRIP, CAR_SUBSTEP, CAR_GLANCE, CAR_ALIGN,
  EYE_HEIGHT, CAR_REACH, LAND_EPS, HEAD_CLEAR, PLAYER_RADIUS
} from './1-config.js';
import {
  loop, invalidate
} from './2-core.js';
import {
  scene
} from './3-gfx-io.js';
import {
  groundAt, isWaterAt
} from './4-provider.js';
import {
  shellAt, solidOverlap, resolveCollisions
} from './5-collision.js';
import {
  ecosystem
} from './7b-sim.js';
import {
  graphics
} from './8a-render.js';
import {
  player, physique, pedal
} from './8b-player-state.js';

export const car = {
  reset() { setPlayerInCar(false); this.placed = false; this.mesh.visible = false; this.speed = this.slip = this.steer = this.spin = 0; this.startLeftS = 0; this.gasShare = 0; },   // teardownWorld's entry
  startLeftS: 0,            // seconds until the engine has started (boardCar sets CAR_START_S); no throttle or steering until 0
  placed: false,
  transit: null,            // getting in or out, else null; { entering, t, walkS, x0, z0 (where the walk starts), x1, z1 (the place found to get out at) }
  health: CAR_MAX_HEALTH,   // a placed car starts full (setCar)
  hurt(amount) { this.health = Math.max(0, this.health - amount); },
  wrecked() { return this.health <= 0; },   // no throttle or steering (carPhysics); it coasts to a stop
  x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
  speed: 0,        // m/s, negative in reverse
  slip: 0,         // m/s sideways, along carRight (DRIFT: the slide; it bleeds to 0 at the tyres' grip)
  gasShare: 0,     // ENGINE SOUND only: 0 idle to 1 after SOUND.car.gasRiseS on the gas, back over gasFallS off it
  steer: 0,        // front wheel angle, rad, + left
  spin: 0,
  mesh: null, front: [], wheels: []
};

// Mesh: body, glasshouse, roof, lamps, wheels (front on pivots).
{
  const mat = c => new THREE.MeshLambertMaterial({ color: c });
  const paint = mat(0x9c2f2a), glass = mat(0x28313b), trim = mat(0x1d1f22);
  const tyre = mat(0x151617), head = mat(0xf2ecd8), tail = mat(0xb3261e);
  // built full size, scaled by CAR_SCALE
  const LEN = CAR_LEN / CAR_SCALE, WID = CAR_WID / CAR_SCALE, WB = CAR_WHEELBASE / CAR_SCALE;
  const TRACK = CAR_TRACK / CAR_SCALE, WR = CAR_WHEEL_R / CAR_SCALE;
  const root = new THREE.Group();
  const g = new THREE.Group();
  g.scale.setScalar(CAR_SCALE);
  root.add(g);
  const part = (w, h, d, x, y, z, m) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    g.add(b);
    return b;
  };
  // Lower body: core plus arched side panels and liners.
  {
    const yb = 0.31, yt = 0.93, L = LEN / 2, R = WR + 0.09;
    const arches = [-WB / 2, WB / 2];
    const core = 0.46;                 // core half-width, clear at full lock
    const side = WID / 2 - core;   // side panel thickness
    // profile in (z, y)
    const prof = new THREE.Shape();
    prof.moveTo(-L, yb);
    for (const c of arches) {
      prof.lineTo(c - R, yb);
      prof.lineTo(c - R, WR);
      prof.absarc(c, WR, R, Math.PI, 0, true);
      prof.lineTo(c + R, yb);
    }
    prof.lineTo(L, yb);
    prof.lineTo(L, yt);
    prof.lineTo(-L, yt);
    prof.closePath();
    const panelGeo = new THREE.ExtrudeGeometry(prof, { depth: side, bevelEnabled: false, curveSegments: 12 });
    panelGeo.rotateY(Math.PI / 2);     // profile z to car z; extrusion to +x
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(panelGeo, paint);
      m.position.x = sx > 0 ? core : -WID / 2;
      g.add(m);
    }
    part(core * 2, yt - yb, LEN, 0, (yb + yt) / 2, 0, paint);
    const liner = new THREE.MeshLambertMaterial({ color: 0x0d0e10, side: THREE.DoubleSide });
    for (const c of arches) {
      const well = new THREE.Shape();
      well.moveTo(c - R, yb);
      well.lineTo(c + R, yb);
      well.lineTo(c + R, WR);
      well.absarc(c, WR, R, 0, Math.PI, false);
      well.closePath();
      const wellGeo = new THREE.ShapeGeometry(well, 12);
      wellGeo.rotateY(Math.PI / 2);
      for (const sx of [-1, 1]) {
        const m = new THREE.Mesh(wellGeo, liner);
        m.position.x = sx * (core + 0.005);
        g.add(m);
      }
    }
  }
  part(WID - 0.2, 0.5, 2.2, 0, 1.18, 0.25, glass);
  part(WID - 0.24, 0.05, 2.0, 0, 1.44, 0.25, paint);
  part(WID + 0.02, 0.18, 0.12, 0, 0.42, -LEN / 2, trim);
  part(WID + 0.02, 0.18, 0.12, 0, 0.42, LEN / 2, trim);
  for (const s of [-1, 1]) {
    part(0.34, 0.14, 0.04, s * 0.62, 0.72, -LEN / 2 - 0.01, head);
    part(0.34, 0.12, 0.04, s * 0.62, 0.74, LEN / 2 + 0.01, tail);
  }
  const wheelGeo = new THREE.CylinderGeometry(WR, WR, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * TRACK / 2, WR, sz * WB / 2);
    const w = new THREE.Mesh(wheelGeo, tyre);
    w.rotation.order = 'YXZ';
    pivot.add(w);
    g.add(pivot);
    car.wheels.push(w);
    if (sz < 0) car.front.push(pivot);
  }
  root.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });   // a mover, in three's sun.shadow map
  root.rotation.order = 'YXZ';
  root.visible = false;
  scene.add(root);
  car.mesh = root;
}

// Ground under axles and sides sets height, pitch, roll.
function settleCar() {
  const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
  const rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
  const hb = CAR_WHEELBASE / 2, ht = CAR_TRACK / 2;
  const hf = groundAt(car.x + fx * hb, car.z + fz * hb);
  const hr = groundAt(car.x - fx * hb, car.z - fz * hb);
  const hR = groundAt(car.x + rx * ht, car.z + rz * ht);
  const hL = groundAt(car.x - rx * ht, car.z - rz * ht);
  car.y = (hf + hr + hR + hL) / 4;
  car.pitch = Math.atan2(hf - hr, CAR_WHEELBASE);
  car.roll = Math.atan2(hR - hL, CAR_TRACK);
}

function syncCarMesh() {
  const m = car.mesh;
  m.position.set(car.x, car.y, car.z);
  m.rotation.set(car.pitch, car.yaw, car.roll);
  for (const p of car.front) p.rotation.y = car.steer;
  for (const w of car.wheels) w.rotation.x = -car.spin;
  loop.sceneDirty = true;
}

function carFits(x, z, yaw, margin = 0.2) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  for (const o of CAR_CIRCLES) {
    const cx = x + fx * o, cz = z + fz * o, g = groundAt(cx, cz);
    if (shellAt(cx, cz) >= 0 || isWaterAt(cx, cz)) return false;
    if (solidOverlap(cx, cz, CAR_R + margin, g + CAR_STEP_UP, g + CAR_TOP)) return false;
  }
  return true;
}

// Parked on the right of the nearest street, off the player.
export function placeCar(roads, x, z) {
  const cands = [];
  for (const r of roads || []) {
    if (PATH_KINDS.has(r.kind)) continue;
    const half = (r.width || ROAD_WIDTH[r.kind]) / 2;
    const side = Math.max(0, half - CAR_WID / 2 - 0.3);
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.01) continue;
      const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
      const yaw = Math.atan2(-ux, -uz);
      const n = Math.max(1, Math.ceil(len / STREET_STEP));
      for (let k = 0; k <= n; k++) {
        const px = x0 + (x1 - x0) * k / n - uz * side;
        const pz = z0 + (z1 - z0) * k / n + ux * side;
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < 25 || d > 150 * 150) continue;
        cands.push({ px, pz, yaw, d });
      }
    }
  }
  cands.sort((a, b) => a.d - b.d);
  let spot = cands.find(c => carFits(c.px, c.pz, c.yaw));
  if (!spot) {
    // no street: nearest open ground
    for (let d = 5; d <= 80 && !spot; d += 1) {
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * 2 * Math.PI, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (carFits(px, pz, player.yaw)) { spot = { px, pz, yaw: player.yaw }; break; }
      }
    }
  }
  setCar(spot);
}

function setCar(spot) {
  car.placed = !!spot;
  car.mesh.visible = car.placed;
  car.speed = car.steer = car.spin = 0;
  car.health = CAR_MAX_HEALTH;
  if (!spot) return;
  car.x = spot.px; car.z = spot.pz; car.yaw = spot.yaw;
  settleCar();
  syncCarMesh();
  invalidate();
}
export function parkBesideCabin(c, yaw) {
  const s = CABIN_SCALE * CABIN_M;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const halfDoor = 9 * s;   // Cabin DOOR_WIDTH / 2 in metres
  const floorFront = 34 * s;   // cabin floor's front edge
  const carBack = -CAR_CIRCLES[0] + CAR_R;   // car centre to its rear
  const ahead = floorFront + CABIN_CAR_GAP + carBack;
  const side = halfDoor + CABIN_CAR_WALKWAY + CAR_WID / 2;
  // only step out or aside, never into the doorway's lane
  for (let df = 0; df <= 6; df += 0.5) {
    for (let ds = 0; ds <= 3; ds += 0.5) {
      for (const sign of [1, -1]) {
        const lat = sign * (side + ds), fwd = ahead + df;
        const px = c.x + rx * lat + fx * fwd, pz = c.z + rz * lat + fz * fwd;
        if (carFits(px, pz, yaw)) { setCar({ px, pz, yaw }); return true; }
      }
    }
  }
  return false;
}

const _carPos = new THREE.Vector3();

// Move by (dx, dz), push circles out of walls; returns the push or null.
const _push = { x: 0, z: 0 };
function moveCar(dx, dz) {
  car.x += dx; car.z += dz;
  let any = false;
  _push.x = _push.z = 0;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
    for (const o of CAR_CIRCLES) {
      const cx = car.x + fx * o, cz = car.z + fz * o, g = groundAt(cx, cz);
      _carPos.set(cx, g, cz);
      if (resolveCollisions(_carPos, CAR_R, g, g + CAR_TOP, CAR_STEP_UP)) {
        const px = _carPos.x - cx, pz = _carPos.z - cz;
        car.x += px; car.z += pz;
        _push.x += px; _push.z += pz;
        moved = any = true;
      }
    }
    if (!moved) break;
  }
  return any ? _push : null;
}

// Car mass in kg: curb mass, plus the player when in it.
export function carMassKg() { return CAR_MASS_KG + (player.inCar ? physique.massKg() : 0); }
// The car's right, across its heading (-sin yaw, -cos yaw): car.slip runs along it.
export function carRight(yaw) { return [Math.cos(yaw), -Math.sin(yaw)]; }

// One physics step; throttle, steer in [-1, 1], + left; ignored once the car is wrecked.
export function carPhysics(dt, throttle, steer, handbrake) {
  if (dt <= 0) return;
  const v = car.speed;
  // a wrecked car takes no throttle or steering; it coasts to a stop on its resistance
  if (car.wrecked()) throttle = steer = 0;

  const lock = CAR_STEER_MAX / (1 + Math.abs(v) / CAR_STEER_FALL);
  const target = steer * lock;
  const ds = target - car.steer, maxDs = CAR_STEER_RATE * dt;
  car.steer += Math.max(-maxDs, Math.min(maxDs, ds));

  let a = 0;
  if (throttle > 0) {
    if (v < -0.3) a = CAR_BRAKE * throttle;
    else a = throttle * Math.min(CAR_ACCEL_MAX, CAR_POWER / Math.max(v, 1));
  } else if (throttle < 0) {
    if (v > 0.3) a = CAR_BRAKE * throttle;
    else if (v > -CAR_REV_MAX) a = CAR_REV_ACCEL * throttle;
  }
  let resist = CAR_ROLL + carDragPerM(carMassKg()) * v * v + (throttle === 0 ? CAR_ENGINE_BRK : 0);
  if (handbrake) resist += CAR_HANDBRAKE;
  const slope = -CAR_G * Math.sin(car.pitch);

  let nv = v + (a + slope) * dt;
  // resistance never reverses motion, so a stopped car stays on gentle slopes
  const r = resist * dt;
  if (nv > 0) nv = Math.max(0, nv - r);
  else if (nv < 0) nv = Math.min(0, nv + r);
  if (nv < -CAR_REV_MAX) nv = -CAR_REV_MAX;
  car.speed = nv;

  const drifting = pedal.drift;   // true: DRIFT MODE (the Drift button held)
  // bicycle-model yaw, capped at tyre slide (DRIFT: a higher cap, so the body can turn faster than its path)
  let yawRate = car.speed * Math.tan(car.steer) / CAR_WHEELBASE;
  const s = Math.abs(car.speed);
  if (s > 0.5) {
    const cap = (drifting ? CAR_DRIFT.yawGrip : CAR_GRIP) / s;
    yawRate = Math.max(-cap, Math.min(cap, yawRate));
  }
  // DRIFT: the velocity keeps its world direction through the turn, split again along the new heading and side;
  // outside drift mode it turns with the car, as the bicycle model has it
  const [rx0, rz0] = carRight(car.yaw);
  const wx = -Math.sin(car.yaw) * car.speed + rx0 * car.slip, wz = -Math.cos(car.yaw) * car.speed + rz0 * car.slip;
  car.yaw += yawRate * dt;
  if (drifting) {
    const [rx1, rz1] = carRight(car.yaw);
    car.speed = -wx * Math.sin(car.yaw) - wz * Math.cos(car.yaw);
    car.slip = wx * rx1 + wz * rz1;
  }
  // the sideways slide bleeds off at the tyres' grip: full grip outside drift mode, less drifting, least on the handbrake
  const grip = (drifting ? (handbrake ? CAR_DRIFT.handbrakeGrip : CAR_DRIFT.grip) : CAR_GRIP) * dt;
  car.slip = car.slip > 0 ? Math.max(0, car.slip - grip) : Math.min(0, car.slip + grip);
  const slipMax = Math.abs(car.speed) * Math.tan(CAR_DRIFT.maxSlideDeg * Math.PI / 180);   // the widest slide angle
  car.slip = Math.max(-slipMax, Math.min(slipMax, car.slip));

  const along = car.speed * dt, side = car.slip * dt;   // metres this step, ahead and sideways
  const n = Math.max(1, Math.ceil(Math.hypot(along, side) / CAR_SUBSTEP));
  for (let k = 0; k < n; k++) {
    const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw), [rx, rz] = carRight(car.yaw);
    const hit = moveCar((fx * along + rx * side) / n, (fz * along + rz * side) / n);
    if (hit) {
      const len = Math.hypot(hit.x, hit.z);
      if (len > 1e-6) {
        const nx = hit.x / len, nz = hit.z / len;
        const dot = fx * nx + fz * nz;
        if (car.speed * dot < 0) car.speed *= 1 - dot * dot;
        const sdot = rx * nx + rz * nz;   // the slide into the wall stops the same way
        if (car.slip * sdot < 0) car.slip *= 1 - sdot * sdot;
        // a glancing hit turns along the wall
        if (Math.abs(dot) < CAR_GLANCE) {
          let tx = -nz, tz = nx;
          if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
          let dy = Math.atan2(-tx, -tz) - car.yaw;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          car.yaw += dy * CAR_ALIGN;
        }
      }
    }
  }

  car.spin += (car.speed * dt) / CAR_WHEEL_R;
  if (ecosystem.ready) { car.x = ecosystem.fitX(car.x); car.z = ecosystem.fitZ(car.z); }
  settleCar();
  syncCarMesh();
}

export function carNear() {
  if (!car.placed || player.flying) return false;
  const d = Math.hypot(player.pos.x - car.x, player.pos.z - car.z);
  const feet = player.pos.y - EYE_HEIGHT;
  return d < CAR_REACH && feet > car.y - 1 && feet < car.y + CAR_TOP;
}

export function pushPlayerFromCar() {
  if (!car.placed) return false;
  const feet = player.pos.y - EYE_HEIGHT;
  if (feet >= car.y + CAR_TOP - LAND_EPS || player.pos.y + HEAD_CLEAR <= car.y) return false;
  let pushed = false;
  const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw), min = CAR_R + PLAYER_RADIUS;
  for (const o of CAR_CIRCLES) {
    const cx = car.x + fx * o, cz = car.z + fz * o;
    let dx = player.pos.x - cx, dz = player.pos.z - cz;
    const d = Math.hypot(dx, dz);
    if (d < min) {
      if (d < 1e-6) { dx = -fz; dz = fx; } else { dx /= d; dz /= d; }
      player.pos.x = cx + dx * min;
      player.pos.z = cz + dz * min;
      pushed = true;
    }
  }
  return pushed;
}

// In or out of the car: no body shadow inside.
export function setPlayerInCar(on) {
  player.inCar = on;
  if (physique.mesh) physique.mesh.castShadow = !on;
  graphics.force = true;
}
