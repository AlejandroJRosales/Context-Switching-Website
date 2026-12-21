// 8d-cat.js: CAT, the companion and petting it. May import 1-config.js to 8c-car.js and three.
import * as THREE from 'three';
import {
  NPC_UNIT, CAT_RADIUS, CAT_BODY_H, STEP_UP, CAT_SCALE, CAT_RUN_FROM, CAR_LEN, CAT_DOOR, CAR_WID, CAT_BOARD_TIMEOUT,
  CAT_WALK_WITHIN, CAT_RUN_SPEED, CAT_BOARD_SPEED, CAT_JUMP_TIME, CAT_SEAT, EYE_HEIGHT, CAT_PET_STEP_SPEED,
  CAT_PET_SETTLED, CAT_PET_TURN_RATE, HUMAN_PET, CAT_HEAD_TOP, SPECIES, PET_BEND_LEVELS, CAT_HEAD_FWD
} from './1-config.js';
import {
  loop, fightEase, fightClamp01
} from './2-core.js';
import {
  scene
} from './3-gfx-io.js';
import {
  providers, _surf
} from './4-provider.js';
import {
  resolveCollisions, shellAt, solidOverlap
} from './5-collision.js';
import {
  ecosystem
} from './7b-sim.js';
import {
  graphics, humanPetHand, petBendAt, humanPetPack
} from './8a-render.js';
import {
  player, physique, stance
} from './8b-player-state.js';
import {
  car
} from './8c-car.js';

class CatCompanion {
  constructor() {
    this.mesh = this.build();
    this.mesh.visible = false;
    scene.add(this.mesh);

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.animTime = 0;
    this.WATER_SPEED_FACTOR = 0.45;
    this.FLOAT = 1.5 * NPC_UNIT;
    this.active = false;
    this.inCar = false;
    this.boarding = null;          // walk-to-the-door state while boarding
    this.held = null;              // { x, z, yaw } while petted
    this._w = new THREE.Vector3();
    this._seat = new THREE.Vector3();
  }

  // Walls push him out, and the world's edge keeps him in (x, z only; footing is the caller's).
  blockByWalls() {
    const feet = this.position.y;
    this._w.set(this.position.x, 0, this.position.z);
    resolveCollisions(this._w, CAT_RADIUS, feet, feet + CAT_BODY_H, STEP_UP);
    this.position.x = ecosystem.fitX(this._w.x);
    this.position.z = ecosystem.fitZ(this._w.z);
  }

  build() {
    const group = new THREE.Group();
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x88ee00,
      emissive: 0x66cc00,
      emissiveIntensity: 1.2,
      roughness: 0.2,
      metalness: 0.1
    });
    const pupilMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 1 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0xff8888, roughness: 1 });

    const body = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 10), blackMat);
    body.scale.set(0.72, 0.78, 1.9);
    body.position.set(0, 5, 0);
    body.castShadow = true;
    group.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(4.5, 12, 10), blackMat);
    head.position.set(0, 8, 9);
    head.castShadow = true;
    group.add(head);

    const earGeo = new THREE.ConeGeometry(1.5, 3.5, 4);
    const earL = new THREE.Mesh(earGeo, blackMat);
    earL.position.set(-2.5, 11.5, 9);
    earL.rotation.z = 0.25;
    group.add(earL);
    const earR = new THREE.Mesh(earGeo, blackMat);
    earR.position.set(2.5, 11.5, 9);
    earR.rotation.z = -0.25;
    group.add(earR);

    const irisGeo = new THREE.SphereGeometry(1.1, 8, 8);
    const pupilGeo = new THREE.SphereGeometry(0.55, 6, 6);

    const eyeL = new THREE.Mesh(irisGeo, eyeMat);
    eyeL.position.set(-1.7, 8.6, 13.2);
    group.add(eyeL);
    const pupilL = new THREE.Mesh(pupilGeo, pupilMat);
    pupilL.position.set(-1.7, 8.6, 13.7);
    group.add(pupilL);

    const eyeR = new THREE.Mesh(irisGeo, eyeMat);
    eyeR.position.set(1.7, 8.6, 13.2);
    group.add(eyeR);
    const pupilR = new THREE.Mesh(pupilGeo, pupilMat);
    pupilR.position.set(1.7, 8.6, 13.7);
    group.add(pupilR);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.5, 6, 6), noseMat);
    nose.position.set(0, 7.5, 13.5);
    group.add(nose);

    const legGeo = new THREE.CylinderGeometry(1.2, 1.0, 7, 6);
    const legPositions = [
      [-3.2, 1, 5],
      [3.2, 1, 5],
      [-3.2, 1, -4],
      [3.2, 1, -4],
    ];
    group.userData.legs = [];
    for (const pos of legPositions) {
      const leg = new THREE.Mesh(legGeo, blackMat);
      leg.position.set(...pos);
      leg.castShadow = true;
      group.add(leg);
      group.userData.legs.push(leg);
    }

    const tailSegGeo = new THREE.SphereGeometry(1.0, 6, 6);
    group.userData.tailSegments = [];
    const tailCount = 7;
    for (let i = 0; i < tailCount; i++) {
      const t = i / (tailCount - 1);
      const seg = new THREE.Mesh(tailSegGeo, blackMat);
      const radius = 1.0 - t * 0.55;
      seg.scale.setScalar(radius);
      seg.position.set(0, 5 + t * 11, -9 - t * t * 6);
      group.add(seg);
      group.userData.tailSegments.push(seg);
    }

    const eyeGlow = new THREE.PointLight(0x88ee00, 0.3, 30);
    eyeGlow.position.set(0, 9, 13);
    group.add(eyeGlow);

    group.scale.setScalar(CAT_SCALE);
    return group;
  }

  // Boards with the player: round to the passenger door, onto the seat.
  board() {
    if (!this.active || this.inCar || this.boarding) return;
    const [cx, cf] = this.carLocal(this.position.x, this.position.z);
    this.boarding = { t: 0, jump: -1, from: new THREE.Vector3(), run: Math.hypot(cx, cf) > CAT_RUN_FROM };
    loop.sceneDirty = true;
  }

  // car frame (x, z): [right, forward]
  carLocal(x, z) {
    const dx = x - car.x, dz = z - car.z, c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    return [dx * c - dz * s, -dx * s - dz * c];
  }

  // car frame to world
  carWorld(lx, lf, out) {
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    out.x = car.x + c * lx - s * lf; out.z = car.z - s * lx - c * lf;
    return out;
  }

  // Next point toward the passenger door in the car's frame, round the nearer end.
  boardTarget(lx, lf) {
    const L = CAR_LEN / 2 + 0.5, end = lf >= 0 ? L : -L;
    if (lx >= CAT_DOOR - 0.15) return [CAT_DOOR, 0];
    if (Math.abs(lf) >= L - 0.15) return [CAT_DOOR, end];
    if (lx < CAR_WID / 2 + 0.1) return [Math.min(lx, -CAT_DOOR), end];
    return [CAT_DOOR, 0];
  }

  static wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  legs(swing, tuck) {
    const legs = this.mesh.userData.legs;
    legs[0].rotation.x = swing - tuck;
    legs[1].rotation.x = -swing - tuck;
    legs[2].rotation.x = -swing + tuck;
    legs[3].rotation.x = swing + tuck;
  }

  // hop start, kept in the car's frame so a moving car carries it
  startJump() {
    const b = this.boarding;
    b.jump = 0;
    car.mesh.updateMatrixWorld();
    car.mesh.worldToLocal(b.from.copy(this.position));
  }

  updateBoarding(dt) {
    const b = this.boarding;
    b.t += dt;
    this.animTime += dt;
    if (b.jump < 0) {
      // too long: appear at the door and hop in
      if (b.t > CAT_BOARD_TIMEOUT) {
        const p = this.carWorld(CAT_DOOR, 0, this._w);
        this.position.set(p.x, this.groundAt(p.x, p.z), p.z);
        this.yaw = car.yaw - Math.PI / 2;
        this.startJump();
      } else {
        const [cx, cf] = this.carLocal(this.position.x, this.position.z);
        const [lx, lf] = this.boardTarget(cx, cf);
        const tg = this.carWorld(lx, lf, this._seat);
        const tx = tg.x, tz = tg.z;
        const dx = tx - this.position.x, dz = tz - this.position.z, d = Math.hypot(dx, dz);
        const atDoor = lx === CAT_DOOR && lf === 0;
        // run while far or the car moves, walk the rest
        if (car.speed !== 0) b.run = true;
        else if (Math.hypot(cx, cf) < CAT_WALK_WITHIN) b.run = false;
        const running = b.run;
        const speed = running ? CAT_RUN_SPEED : CAT_BOARD_SPEED;
        if (atDoor && d < (car.speed !== 0 ? 0.35 : 0.1)) {
          this.startJump();
        } else {
          const step = Math.min(d, speed * dt);
          if (d > 1e-6) {
            this.position.x += dx / d * step;
            this.position.z += dz / d * step;
            this.yaw += CatCompanion.wrap(Math.atan2(dx, dz) - this.yaw) * Math.min(1, dt * 10);
          }
          this.blockByWalls();
          this.position.y = this.groundAt(this.position.x, this.position.z);
        }
        this.legs(running ? Math.sin(this.animTime * 18) * 0.55 : Math.sin(this.animTime * 12) * 0.35, 0);
      }
    }
    if (b.jump >= 0) {
      b.jump = Math.min(1, b.jump + dt / CAT_JUMP_TIME);
      const k = b.jump, e = k * k * (3 - 2 * k);
      car.mesh.updateMatrixWorld();
      const f = b.from;
      this._seat.set(f.x + (CAT_SEAT.x - f.x) * e, f.y + (CAT_SEAT.y - f.y) * e + Math.sin(Math.PI * k) * 0.45,
        f.z + (CAT_SEAT.z - f.z) * e);
      this.position.copy(car.mesh.localToWorld(this._seat));
      // leap in, settle facing forward
      const target = k < 0.5 ? car.yaw - Math.PI / 2 : car.yaw + Math.PI;
      this.yaw += CatCompanion.wrap(target - this.yaw) * Math.min(1, dt * 12);
      this.legs(0, Math.sin(Math.PI * k) * 0.6);
      if (k >= 1) { this.seat(); return; }
    }
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    loop.sceneDirty = true;
  }

  // No shadow while riding.
  setCastShadow(on) {
    this.mesh.traverse(o => {
      if (!o.isMesh) return;
      if (o.userData.builtCastShadow === undefined) o.userData.builtCastShadow = o.castShadow;
      o.castShadow = on && o.userData.builtCastShadow;
    });
    graphics.force = true;
  }

  // A still passenger on the car's mesh.
  seat() {
    this.boarding = null;
    this.inCar = true;
    car.mesh.add(this.mesh);
    this.setCastShadow(false);
    this.mesh.position.set(CAT_SEAT.x, CAT_SEAT.y, CAT_SEAT.z);
    this.mesh.rotation.set(0, Math.PI, 0);   // his forward +z, the car's -z
    for (const leg of this.mesh.userData.legs) leg.rotation.x = 0;
    loop.sceneDirty = true;
  }

  // Gets out by the passenger door if there is room, else beside the player.
  alight() {
    if (this.boarding) { this.boarding = null; return; }   // player left before he boarded
    if (!this.inCar) return;
    this.inCar = false;
    scene.add(this.mesh);
    this.setCastShadow(true);
    const rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
    let x = car.x + rx * CAT_DOOR, z = car.z + rz * CAT_DOOR;
    const g = this.groundAt(x, z);
    if (shellAt(x, z) >= 0 || solidOverlap(x, z, 0.2, g, g + 0.35)) { x = player.pos.x; z = player.pos.z; }
    this.position.set(x, this.groundAt(x, z), z);
    this.yaw = car.yaw + Math.PI;
    this.velocity.set(0, 0, 0);
    this.update(0);
  }

  // Petting: he steps to (x, z), faces yaw and stays until release().
  hold(x, z, yaw) { this.held = { x, z, yaw }; }
  release() { this.held = null; }

  // In front of the player, a little right, facing them.
  reset() { this.place(false); }   // teardownWorld's entry
  place(show) {
    this.boarding = null;
    this.held = null;
    if (this.inCar) { this.inCar = false; scene.add(this.mesh); this.setCastShadow(true); }
    this.active = show;
    this.mesh.visible = show;
    if (!show) return;
    const feet = player.pos.y - EYE_HEIGHT;
    const fx = -Math.sin(player.heading), fz = -Math.cos(player.heading);   // player forward
    const rx = Math.cos(player.heading), rz = -Math.sin(player.heading);    // player right
    const ahead = 28 * NPC_UNIT, side = 10 * NPC_UNIT;
    this.position.set(player.pos.x + fx * ahead + rx * side, feet,
      player.pos.z + fz * ahead + rz * side);
    this.yaw = Math.atan2(player.pos.x - this.position.x, player.pos.z - this.position.z);
    this.velocity.set(0, 0, 0);
    this.update(0);
  }

  // Footing, floating a little under water.
  groundAt(x, z) {
    providers.active.surface(x, z, _surf);
    return _surf.base + Math.max(_surf.dip, -this.FLOAT);
  }

  update(deltaTime) {
    if (!this.active || this.inCar) return;
    if (this.boarding) { this.updateBoarding(deltaTime); return; }
    this.animTime += deltaTime;
    providers.active.surface(this.position.x, this.position.z, _surf);
    const waterFactor = _surf.dip < 0 ? this.WATER_SPEED_FACTOR : 1;

    const px = player.pos.x;
    const pz = player.pos.z;
    const dx = px - this.position.x;
    const dz = pz - this.position.z;
    const distToPlayer = Math.sqrt(dx * dx + dz * dz);

    const followDist = 100 * NPC_UNIT;
    const catchUpDist = 360 * NPC_UNIT;
    let speed = 0;

    if (this.held) {
      // petted: step to the held spot, then still
      const h = this.held, hx = h.x - this.position.x, hz = h.z - this.position.z, hd = Math.hypot(hx, hz);
      const step = Math.min(hd, CAT_PET_STEP_SPEED * deltaTime);
      if (hd > 1e-6) {
        this.position.x += hx / hd * step;
        this.position.z += hz / hd * step;
      }
      if (hd > CAT_PET_SETTLED) speed = CAT_PET_STEP_SPEED;
      this.yaw += CatCompanion.wrap(h.yaw - this.yaw) * Math.min(1, deltaTime * CAT_PET_TURN_RATE);
    } else if (distToPlayer > catchUpDist) {
      // too far behind: appear behind the player
      const warpX = px + Math.sin(player.heading) * followDist * 0.3;
      const warpZ = pz + Math.cos(player.heading) * followDist * 0.3;
      this.position.set(warpX, this.groundAt(warpX, warpZ), warpZ);
      this.velocity.y = 0;
      this.yaw = player.heading;
    } else if (distToPlayer + 50 * NPC_UNIT > followDist) {
      speed = (distToPlayer > 80 * NPC_UNIT ? 250 : 25) * NPC_UNIT * waterFactor;
      const dxRounded = Math.round(dx / (10 * NPC_UNIT)) * 10;
      const dzRounded = Math.round(dz / (10 * NPC_UNIT)) * 10;
      const angle = Math.atan2(dxRounded, dzRounded);
      this.yaw += (angle - this.yaw) * Math.min(1, deltaTime * 6);
      this.position.x += Math.sin(this.yaw) * speed * deltaTime;
      this.position.z += Math.cos(this.yaw) * speed * deltaTime;
    } else if (distToPlayer < 12 * NPC_UNIT) {
      speed = 20 * NPC_UNIT * waterFactor;
      const angle = Math.atan2(-dx, -dz);
      this.yaw += (angle - this.yaw) * Math.min(1, deltaTime * 5);
      this.position.x += Math.sin(this.yaw) * speed * deltaTime;
      this.position.z += Math.cos(this.yaw) * speed * deltaTime;
    } else {
      const faceAngle = Math.atan2(dx, dz);
      this.yaw += (faceAngle - this.yaw) * Math.min(1, deltaTime * 2);
    }

    this.blockByWalls();

    // gravity to the footing
    const ground = this.groundAt(this.position.x, this.position.z);
    this.velocity.y -= 400 * NPC_UNIT * deltaTime;
    this.position.y += this.velocity.y * deltaTime;
    if (this.position.y <= ground || ground - this.position.y > -STEP_UP) {
      this.position.y = ground;
      this.velocity.y = 0;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;

    const legs = this.mesh.userData.legs;
    const walkFreq = speed > 50 * NPC_UNIT ? 12 : 7;
    const walkAmp = speed > 0 ? 0.35 : 0;
    legs[0].rotation.x = Math.sin(this.animTime * walkFreq) * walkAmp;
    legs[1].rotation.x = -Math.sin(this.animTime * walkFreq) * walkAmp;
    legs[2].rotation.x = -Math.sin(this.animTime * walkFreq) * walkAmp;
    legs[3].rotation.x = Math.sin(this.animTime * walkFreq) * walkAmp;
    loop.sceneDirty = true;
  }
}

export const cat = new CatCompanion();

// PETTING: the player squats and turns so the hand comes over the cat, who steps under it; moving off, the car, flying
// or dying ends it.
export const petting = {
  t: -1,                       // seconds in; -1: not petting
  bendLevel: 0,                // bend level and shoulder angle for this pet
  a1: 0,
  turnAmp: 0,                  // sweep angle for sweepM either side
  at: new THREE.Vector3(),     // where the player stands
  get on() { return this.t >= 0; },
  get duration() { const P = HUMAN_PET; return 2 * P.reachS + P.strokes * P.strokeS; },

  // the cat can be petted
  canPet() { return !this.on && cat.active && !cat.inCar && !cat.boarding; },

  start() {
    if (!this.canPet() || !physique.look) return;
    const P = HUMAN_PET, kp = NPC_UNIT * physique.heightScale, shoulderW = physique.look.shape.shoulder;
    // hand height meeting his head, rig units
    const want = (cat.position.y + CAT_HEAD_TOP - (player.pos.y - EYE_HEIGHT)) / kp - SPECIES.human.lift;
    // shallowest bend that brings the hand to the head; nearest wins
    let best = null, bestErr = Infinity;
    search: for (let b = 0; b < PET_BEND_LEVELS; b++) {
      for (let k = 0; k <= 255; k++) {
        const a = P.shoulder[0] + (P.shoulder[1] - P.shoulder[0]) * k / 255, h = humanPetHand(petBendAt(b), a, 0, shoulderW);
        if (h.z <= 0) continue;
        const err = Math.abs(h.y - want);
        if (err < bestErr) { bestErr = err; best = [b, a]; }
        if (h.y <= want) break search;
      }
    }
    if (!best) return;
    [this.bendLevel, this.a1] = best;
    const bend = petBendAt(this.bendLevel), hand = humanPetHand(bend, this.a1, 0, shoulderW);
    // sweep angle reaching sweepM (bisection)
    const side = P.sweepM / kp, reachAt = a => hand.x - humanPetHand(bend, this.a1, a, shoulderW).x;
    let lo = 0, hi = P.turnMax;
    if (reachAt(hi) <= side) lo = hi;
    else for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (reachAt(m) < side) lo = m; else hi = m; }
    this.turnAmp = lo;
    // his centre under the hand; the player turns toward the cat
    const ox = hand.x * kp, oz = hand.z * kp + CAT_HEAD_FWD;
    const toWorld = h => [-Math.cos(h) * ox - Math.sin(h) * oz, Math.sin(h) * ox - Math.cos(h) * oz];
    const [wx, wz] = toWorld(player.heading);
    player.heading += CatCompanion.wrap(Math.atan2(cat.position.x - player.pos.x, cat.position.z - player.pos.z) - Math.atan2(wx, wz));
    const [cx, cz] = toWorld(player.heading);
    cat.hold(player.pos.x + cx, player.pos.z + cz, player.heading);
    this.at.copy(player.pos);
    this.t = 0;
    stance.squat(this.duration);
  },

  update(dt, playerDead) {
    if (!this.on) return;
    this.t += dt;
    const dx = player.pos.x - this.at.x, dz = player.pos.z - this.at.z, stay = HUMAN_PET.stayM;
    if (this.t >= this.duration) this.end(false);
    else if (dx * dx + dz * dz > stay * stay || !player.grounded || player.inCar || player.flying || playerDead ||
      !cat.active || cat.inCar || cat.boarding) this.end(true);
  },

  // cut short, so the squat ends too
  end(early) {
    this.t = -1;
    cat.release();
    if (early) stance.unsquat();
  },

  // iAct.w pose: reach eases, sweep runs left, right, left per stroke
  act() {
    if (!this.on) return 0;
    const P = HUMAN_PET, t = this.t;
    const share = fightEase(fightClamp01(Math.min(t, this.duration - t) / P.reachS));
    const strokes = Math.max(0, Math.min(P.strokes, (t - P.reachS) / P.strokeS));
    return humanPetPack(share, this.bendLevel, this.a1, -this.turnAmp * Math.cos(2 * Math.PI * strokes));
  }
};
