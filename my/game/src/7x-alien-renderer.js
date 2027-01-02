// Poses and draws the aliens, each as one skinned mesh whose feet reach for the ground under them
import * as THREE from 'three';
import {
  ALIEN_BODY, ALIEN_GAIT, ALIEN_SKIN, ALIEN_STAND, HIT_POSE_ROOM, NPC_TICK_S, NPC_TYPE_IDS
} from './1-config.js';
import {
  ALIEN_JOINTS, headPoint
} from './1g-alien-shape.js';
import {
  clamp01, smooth01, shortestTurn, sound, TWO_PI
} from './2-core.js';
import {
  scene
} from './3-gfx.js';
import {
  ALIEN_BONES, sculptAlien
} from './3g-alien-sculpt.js';
import {
  alienHide
} from './3h-alien-hide.js';
import {
  surfaceY
} from './4-provider.js';
import {
  registerRigs
} from './7b-ragdoll.js';
import {
  boxRigPose
} from './7c-body-poses.js';
import {
  ecosystem
} from './7f-sim.js';
import {
  ragdollRise
} from './7m-ragdoll-poses.js';
import {
  graphics
} from './7u-graphics.js';

// From metres as sculpted to rig units round the body's centre
const toRig = ([x, y, z]) => new THREE.Vector3(x, y - ALIEN_STAND.centreM, z - ALIEN_STAND.centreZ).divideScalar(ALIEN_SKIN.unitM);
// In the order the falls keep their hips and feet, where `bend` is the way the middle joint points, 1 forward and -1 back
const LEGS = [
  ['frontL', 'L', ['shoulder', 'elbow', 'wrist', 'frontToes'], -1], ['frontR', 'R', ['shoulder', 'elbow', 'wrist', 'frontToes'], -1],
  ['hindL', 'L', ['hip', 'knee', 'hock', 'hindToes'], 1], ['hindR', 'R', ['hip', 'knee', 'hock', 'hindToes'], 1]
].map(([name, side, joints, bend]) => {
  const at = joints.map(j => { const [x, y, z] = ALIEN_JOINTS[j]; return toRig([side === 'L' ? x : -x, y, z]); });
  return { name, bones: joints.map(j => j + side), at, bend, front: bend < 0, offset: ALIEN_GAIT.offsets[name] };
});

// What falls and bullets need to know, in rig units, shaped as the deer's and coyote's rigs are
function simRig() {
  const perM = 1 / ALIEN_SKIN.unitM, B = ALIEN_BODY, [halfX, halfY, halfZ] = B.half.map(v => v * perM), J = ALIEN_JOINTS;
  const capsule = (from, to, r, joint, zone) => ({ from: toRig(from).toArray(), to: toRig(to).toArray(), r: r * perM, joint, zone });
  const neck = toRig(J.head), nod = { y: neck.y, z: neck.z, sign: 0, front: false };   // a sign of 0 marks the head
  const hits = [
    capsule([0, 2.25, 0.6], [0, 2.3, J.hip[2]], 0.48, null, 'body'), capsule([0, 1.9, 0.6], [0, 2.05, J.hips[2] + 0.25], 0.34, null, 'body'),
    capsule([0, 2.6, 0.6], [0, 2.7, 1.1], 0.34, null, 'body'),
    capsule(headPoint([0, 0.08, -0.1]), headPoint([0, 0.05, 0.5]), 0.33, nod, 'head'), capsule(headPoint([0, 0.05, 0.5]), headPoint([0, -0.03, 1.12]), 0.23, nod, 'head'),
    ...LEGS.flatMap(({ at, front }, l) => {
      const joint = { y: at[0].y, z: at[0].z, sign: [1, -1, -1, 1][l], front }, radii = [0.2, 0.12, 0.1];
      return radii.map((r, i) => ({ from: at[i].toArray(), to: at[i + 1].toArray(), r: r * perM, joint, zone: i === 0 ? 'body' : 'limb' }));
    })
  ];
  return {
    points: [new THREE.Vector3(0, 0, -halfZ), new THREE.Vector3(0, 0, halfZ), new THREE.Vector3(0, halfY, 0),
      ...LEGS.map(leg => leg.at[0]), ...LEGS.map(leg => leg.at[3]), neck, toRig(headPoint([0, 0.05, 0.5]))],
    skullR: B.skullR * perM, bodyR: Math.min(halfX, halfY), footR: B.footR * perM, walkSwing: B.walkSwing, runSwing: B.runSwing, fightAnchor: null,
    lieDrop: ALIEN_STAND.centreM * perM - halfX,
    hits, hitR: HIT_POSE_ROOM + Math.max(...hits.flatMap(h => [h.from, h.to].map(p => Math.hypot(...p) + h.r)))
  };
}
const RIG = simRig();
registerRigs('alien', { male: RIG, female: RIG });

const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
const mix = (a, b, t) => a + (b - a) * t;

// One alien's bones and how it has been moving
class AlienBody {
  constructor(geometry, material) {
    this.bone = {};
    for (const { name, parent, at } of ALIEN_BONES) {
      const bone = this.bone[name] = new THREE.Bone(), p = toRig(at);
      bone.name = name;
      if (parent) { bone.position.copy(p).sub(toRig(ALIEN_BONES.find(b => b.name === parent).at)); this.bone[parent].add(bone); }
      else bone.position.copy(p);
    }
    this.mesh = new THREE.SkinnedMesh(geometry, material);
    this.mesh.add(this.bone.body);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(ALIEN_BONES.map(b => this.bone[b.name])), new THREE.Matrix4());
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;   // its bounds are the resting pose's
    this.rootRest = this.bone.body.position.clone();
    this.cycle = Math.random();
    this.speed = 0; this.yawRate = 0; this.pitch = 0; this.sink = 0; this.jaw = 0;
    this.x = NaN; this.z = NaN; this.facing = 0;
    this.drop = [0, 0, 0, 0];          // each foot's ground over the body's, in metres
    this.down = [true, true, true, true];
    this.foot = LEGS.map(() => new THREE.Vector3());
    this.fold = [0, 0, 0, 0];
  }
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _hip = new THREE.Vector3(), _mid = new THREE.Vector3(), _ankle = new THREE.Vector3();
const _pole = new THREE.Vector3(), _q = new THREE.Quaternion(), _turn = new THREE.Quaternion(), _parent = new THREE.Quaternion(), _fallQ = new THREE.Quaternion();
const _up = new THREE.Vector3(), _ahead = new THREE.Vector3(), _side = new THREE.Vector3(), _basis = new THREE.Matrix4(), _at = new THREE.Vector3();

class AlienRenderer {
  constructor() {
    this.geometry = null;
    this.material = null;
    this.bodies = new Map();   // animal to AlienBody
    this._move = { keys: {} };
  }

  // Called while a world loads, since it takes a second or more
  sculpt() {
    this.material ??= alienHide();
    this.geometry = sculptAlien(ALIEN_SKIN.detailByLevel[graphics.level]);
    this.update(0);   // so the shader warm-up sees the meshes
  }

  clear() {
    for (const body of this.bodies.values()) this.drop(body);
    this.bodies.clear();
    this.geometry?.dispose();
    this.geometry = null;
  }
  drop(body) { scene.remove(body.mesh); body.mesh.skeleton.dispose(); }

  update(dt) {
    if (this.geometry === null) return;
    const shown = new Set(), now = ecosystem.time;
    for (const list of [ecosystem.animals, ecosystem.corpses]) for (const a of list) {
      if (a.typeId !== NPC_TYPE_IDS.alien || (list === ecosystem.animals && !a.alive)) continue;
      let body = this.bodies.get(a);
      if (!body) { this.bodies.set(a, body = new AlienBody(this.geometry, this.material)); scene.add(body.mesh); }
      shown.add(a);
      this.track(a, body, dt);
      this.pose(a, body, now, dt);
    }
    for (const [a, body] of this.bodies) if (!shown.has(a)) { this.drop(body); this.bodies.delete(a); }
  }

  // Reads speed and turning from where the sim moved it
  track(a, body, dt) {
    const G = ALIEN_GAIT, { x, z } = a.position, elapsed = dt > 0 ? NPC_TICK_S : 0;
    const moved = Math.hypot(x - body.x, z - body.z), still = !(moved < 1) || elapsed === 0;   // true on the first look or after a jump
    const ease = 1 - Math.exp(-elapsed / G.easeS), turned = shortestTurn(a.facingAngle - body.facing);
    body.speed += ((still || a.fall ? 0 : moved / elapsed) - body.speed) * ease;
    body.yawRate += ((still ? 0 : turned / elapsed) - body.yawRate) * ease;
    body.x = x; body.z = z; body.facing = a.facingAngle;
    body.ease = ease;
    // A smaller body strides as a large one does at a speed greater by the root of the size between them (Froude)
    const grown = a.rigScale() / ALIEN_SKIN.unitM, sculptedSpeed = body.speed / Math.sqrt(grown);
    body.gallop = smooth01(clamp01((sculptedSpeed - G.gallopFrom) / (G.gallopAt - G.gallopFrom)));
    body.stride = Math.min(G.strideMax, G.strideBase + G.stridePerV * sculptedSpeed) * grown;
    body.cycle = (body.cycle + body.speed * elapsed / body.stride) % 1;
    a.animTime = body.cycle * TWO_PI;   // so the legs bullets test swing with the drawn ones
  }

  pose(a, body, now, dt) {
    const { mesh, bone } = body, kp = a.rigScale(), perM = 1 / ALIEN_SKIN.unitM, move = boxRigPose(a, now, RIG, this._move);
    const fallen = a.fall ? 1 - ragdollRise(a, now) : 0;   // 1 lies as the fall has it and 0 stands
    const planted = (1 - fallen) * (1 - Math.abs(move.roll) / (Math.PI / 2));   // share of the feet's reach for the ground
    this.placeFeet(a, body, kp, planted);

    mesh.scale.setScalar(kp);
    mesh.position.set(a.position.x, a.originY(), a.position.z);
    mesh.quaternion.setFromAxisAngle(Y_AXIS, a.facingAngle);
    if (move.roll !== 0) {
      mesh.quaternion.multiply(_q.setFromAxisAngle(Z_AXIS, move.roll));
      mesh.position.y -= move.sink * kp;
    }
    if (fallen > 0) this.leanOnFall(a, mesh, fallen);
    this.poseTrunk(a, body, move.move, now, perM, planted, dt);
    mesh.updateMatrixWorld(true);
    LEGS.forEach((leg, l) => {
      const foot = body.foot[l];
      // Off the ground the feet hang from the body as they rest
      if (planted < 1) foot.lerp(_v.copy(leg.at[3]).applyMatrix4(mesh.matrixWorld), 1 - planted);
      if (a.fall) foot.lerp(a.fall.body.at(7 + l, _v), fallen);
      this.reach(body, leg, foot, body.fold[l] * planted, kp);
    });
    if (fallen > 0) {
      // The head hangs from the neck to where the fall has the skull
      const neck = a.fall.body.at(11, _hip), want = a.fall.body.at(12, _w).sub(neck).normalize();
      const rest = _mid.subVectors(RIG.points[12], RIG.points[11]).applyQuaternion(mesh.quaternion).normalize();
      _turn.setFromUnitVectors(rest, want).multiply(mesh.quaternion);
      bone.head.parent.getWorldQuaternion(_parent).invert();
      bone.head.quaternion.slerp(_parent.multiply(_turn), fallen);
    }
  }

  // Each foot's spot in the world, on the ground through its stance and arcing forward between steps
  placeFeet(a, body, kp, planted) {
    const G = ALIEN_GAIT, grown = kp / ALIEN_SKIN.unitM, { gallop } = body;
    const longest = G.reachMaxM * grown, duty = Math.min(mix(G.duty[0], G.duty[1], gallop), longest / body.stride);   // a planted foot never slides
    const c = Math.cos(a.facingAngle), s = Math.sin(a.facingAngle), feetY = a.position.y - a.footLift() * ALIEN_SKIN.unitM;
    const dropMax = G.footDropM * grown, going = clamp01(body.speed / 0.8), reach = duty * body.stride * going, lift = mix(G.liftM[0], G.liftM[1], gallop) * going * grown;
    LEGS.forEach((leg, l) => {
      const at = (body.cycle + mix(leg.offset[0], leg.offset[1], gallop)) % 1, rest = leg.at[3];
      const stance = at / duty, swing = (at - duty) / (1 - duty);   // under 1 the foot is down, and past that swing runs 0 to 1
      const down = stance < 1;
      const along = reach * (down ? 0.5 - stance : smooth01(swing) - 0.5), up = down ? 0 : lift * Math.sin(Math.PI * swing);
      const x = a.position.x + rest.x * kp * c + (rest.z * kp + along) * s, z = a.position.z - rest.x * kp * s + (rest.z * kp + along) * c;
      const ground = a.floating ? 0 : Math.max(-dropMax, Math.min(dropMax, surfaceY(x, z) - feetY));
      body.drop[l] += (ground - body.drop[l]) * Math.max(body.ease, body.ease === 0 ? 1 : 0);
      body.foot[l].set(x, a.originY() + rest.y * kp + up + body.drop[l], z);
      // The heel peels up late in the stance, folds through the swing and straightens to land
      body.fold[l] = going * (down ? -0.1 + 0.5 * stance * stance : 0.4 + 0.7 * Math.sin(Math.PI * swing) - 0.5 * smooth01(swing));
      if (down && !body.down[l] && planted === 1 && going > 0.3) sound.emit('footstep', x, feetY + body.drop[l], z, a);
      body.down[l] = down;
    });
    const [fl, fr, hl, hr] = body.drop, length = (LEGS[0].at[3].z - LEGS[2].at[3].z) * kp;
    body.pitch = -Math.atan2((fl + fr - hl - hr) / 2, length) * 0.8;
    body.sink = (fl + fr + hl + hr) / 4;
  }

  leanOnFall(a, mesh, fallen) {
    const f = a.fall.body;
    f.at(0, _v); f.at(1, _w);
    _ahead.subVectors(_w, _v).normalize();
    _at.addVectors(_v, _w).multiplyScalar(0.5);
    f.at(2, _up).sub(_at);
    _up.addScaledVector(_ahead, -_up.dot(_ahead)).normalize();
    _side.crossVectors(_up, _ahead);
    _fallQ.setFromRotationMatrix(_basis.makeBasis(_side, _up, _ahead));
    mesh.position.lerp(_at, fallen);
    mesh.quaternion.slerp(_fallQ, fallen);
  }

  // Back, neck, head, jaws and tail. A positive turn about x tips a part's front down
  poseTrunk(a, body, attack, now, perM, planted, dt) {
    const G = ALIEN_GAIT, { bone, gallop } = body, wave = k => Math.sin(TWO_PI * (body.cycle + k)), going = clamp01(body.speed / 1.5) * planted;
    const breath = Math.sin(now / G.breathS * TWO_PI) * planted, bob = mix(wave(0) * wave(0) * 2 - 1, wave(0.3), gallop) * mix(G.bobM[0], G.bobM[1], gallop) * going;
    const flex = G.spineFlex * gallop * planted * wave(0.05), sway = G.sway * (1 - gallop) * going, turn = Math.max(-0.5, Math.min(0.5, body.yawRate * 0.22)) * planted;
    const root = bone.body, lunge = attack ? attack.forward : 0, rise = attack ? attack.up : 0;
    root.position.copy(body.rootRest).add(_v.set(sway * wave(0.1) * perM, (bob + body.sink * planted) * perM + rise, lunge));
    const tip = body.pitch * planted + (attack ? attack.pitch : 0);
    root.quaternion.setFromAxisAngle(X_AXIS, tip).multiply(_q.setFromAxisAngle(Z_AXIS, sway * wave(0.35)));
    bone.chest.rotation.set(-flex + 0.008 * breath, turn * 0.4 + sway * wave(0.1), 0);
    bone.hips.rotation.set(flex, -turn * 0.3 - sway * wave(0.1), sway * wave(0.2));
    // The head stays level while the back moves under it, and looks into a turn
    const nod = attack ? attack.head : 0, calm = 1 - clamp01(body.speed / 2);
    bone.neck.rotation.set(flex * 0.5 - tip * 0.5 + nod * 0.35 + 0.05 * gallop, turn * 0.6 + 0.12 * calm * planted * Math.sin(now * 0.37), 0);
    bone.head.rotation.set(flex * 0.5 - tip * 0.3 + nod * 0.65 + 0.02 * breath - 0.12 * gallop + 0.03 * going * wave(0.15) * (1 - gallop), turn * 0.5 + 0.1 * calm * planted * Math.sin(now * 0.53 + 1), 0);
    const wide = attack ? G.jawOpen : G.jawOpen * 0.35 * gallop + G.jawIdle * (1 + breath);
    body.jaw += (wide - body.jaw) * (dt > 0 ? Math.min(1, dt / 0.08) : 1);
    bone.jawL.rotation.set(body.jaw, body.jaw * 0.55, 0);
    bone.jawR.rotation.set(body.jaw, -body.jaw * 0.55, 0);
    for (let i = 0; i < 5; i++) {
      const late = i * 0.11, swish = (0.05 + 0.03 * i) * (going * wave(0.1 - late) + 0.6 * calm * Math.sin(now * 1.1 - i * 0.8)) * planted;
      bone[`tail${i}`].rotation.set((0.2 * gallop + 0.05 * gallop * wave(0.4 - late)) * planted, swish - turn * 0.45, 0);
    }
  }

  // Bends a leg so its foot lands on `foot`, with the last bone folded by `fold` about the body's side
  reach(body, leg, foot, fold, kp) {
    const { mesh, bone } = body, [upper, lower, last, toes] = leg.bones.map(name => bone[name]), rest = leg.at, facing = mesh.quaternion;
    upper.getWorldPosition(_hip);
    _ankle.subVectors(rest[2], rest[3]).applyAxisAngle(X_AXIS, fold).multiplyScalar(kp).applyQuaternion(facing).add(foot);
    const a = rest[0].distanceTo(rest[1]) * kp, b = rest[1].distanceTo(rest[2]) * kp;
    _v.subVectors(_ankle, _hip);
    const far = Math.max(Math.abs(a - b) * 1.05, Math.min((a + b) * 0.998, _v.length()));
    _v.normalize();
    _ankle.copy(_hip).addScaledVector(_v, far);
    // The middle joint leans forward or back, square to the line from hip to ankle
    _pole.set(0, 0, leg.bend).applyQuaternion(facing);
    _pole.addScaledVector(_v, -_pole.dot(_v)).normalize();
    const along = (a * a - b * b + far * far) / (2 * far), out = Math.sqrt(Math.max(0, a * a - along * along));
    _mid.copy(_hip).addScaledVector(_v, along).addScaledVector(_pole, out);
    this.aim(upper, rest[0], rest[1], _hip, _mid, facing);
    this.aim(lower, rest[1], rest[2], _mid, _ankle, facing);
    this.aim(last, rest[2], rest[3], _ankle, foot, facing);
    // Toes lie flat under a planted foot and curl as it lifts
    last.getWorldQuaternion(_parent).invert();
    toes.quaternion.copy(_parent.multiply(facing)).multiply(_q.setFromAxisAngle(X_AXIS, Math.max(0, fold - 0.4) * 0.9));
  }

  // Turns a bone from its resting line onto the line between two spots
  aim(bone, restFrom, restTo, from, to, facing) {
    _up.subVectors(restTo, restFrom).applyQuaternion(facing).normalize();
    _ahead.subVectors(to, from).normalize();
    _turn.setFromUnitVectors(_up, _ahead).multiply(facing);
    bone.parent.getWorldQuaternion(_parent).invert();
    bone.quaternion.copy(_parent.multiply(_turn));
    bone.updateMatrixWorld(true);
  }
}
export const alienRenderer = new AlienRenderer();
