// 8f-view.js: VIEW, the camera modes and the player's drawn body (pov), the gun in the hand (gunView), VR and the aiming dot.
// Fills gamePorts.gun. May import 1-config.js to 8e-survivor.js and three.
import * as THREE from 'three';
import {
  GLOBAL_VIEW, HUMAN_GAIT_EASE, NPC_TICK_S, HUMAN_LEG, PLAYER_JOG_ANIM, EYE_HEIGHT, NPC_UNIT, SPECIES, CROUCH_DROP,
  TPP_BACK, TPP_UP, LOOK_PITCH_MAX, GUN_RECOIL, CAMERA_FOV, GUN_DRAW, GUN_POSE, GUN_VIEW, GUN_RELOAD
} from './1-config.js';
import {
  footfallBetween, sound, wake, loop
} from './2-core.js';
import {
  scene, camera, renderer, rig, perf
} from './3-gfx-io.js';
import {
  providers, groundAt
} from './4-provider.js';
import {
  supportAt, shellAt, collision, solidOverlap
} from './5-collision.js';
import {
  humanFightAct, ecosystem
} from './7b-sim.js';
import {
  animalRenderer, HUMAN_INSTANCE_ATTRS, writeHumanLook, stepGait, graphics, blobShadows, humanGunPack, populationText,
  buildGunMesh, buildMagMesh, gunDrawShares, GUN_PACK, humanGaitTerms, humanGunWaist, humanGunHand, gunMagShown,
  humanSupportHand, keyAt, gunMagWell
} from './8a-render.js';
import {
  physique, player, play, bodyYaw, controls
} from './8b-player-state.js';
import {
  petting
} from './8d-cat.js';
import {
  game, gamePorts
} from './8e-survivor.js';

export const dotEl = document.getElementById('dot');

// DOM for the view chip and VR.
export const povEl = document.getElementById('pov');
const vrEl = document.getElementById('vr');
const vrOverlayEl = document.getElementById('vr-overlay');
const vrStatsEl = document.getElementById('vr-stats');

// the view modes and the View chip's labels, in cycle order (the chip and the V key); Global is Observer only (pov.modes)
const POV_LABELS = { '3rd': '3rd person', '1st': '1st person', global: 'Global' };

export const pov = {
  mode: '3rd',
  // GLOBAL VIEW (GLOBAL_VIEW): the orbit's yaw and elevation, radians, and its distance in shares of the world's half diagonal
  orbit: { yaw: GLOBAL_VIEW.yaw, elev: GLOBAL_VIEW.elev, share: GLOBAL_VIEW.distShare },
  get global() { return this.mode === 'global'; },
  gait: { x: NaN, z: NaN, speed: 0, phase: 0, swing: 0, run: 0 },

  // one instance of the people rig, posed by its own transform
  build() {
    const H = animalRenderer.human;
    const g = new THREE.InstancedBufferGeometry();
    animalRenderer.addHumanBody(g);   // the rest geometry for the Graphics quality, and follows changes to it
    for (const name of HUMAN_INSTANCE_ATTRS) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
    g.instanceCount = 1;
    const mesh = new THREE.Mesh(g, H.mesh.material);
    mesh.customDepthMaterial = H.mesh.customDepthMaterial;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    physique.mesh = mesh;
    if (!physique.look) this.newBody();
    else this.writeLook();
  },

  // A fresh body (physique.draw), standing still.
  newBody(custom = null) {
    physique.draw(custom);
    const G = this.gait;
    G.x = G.z = NaN; G.speed = G.phase = G.swing = G.run = 0;
    if (physique.mesh) this.writeLook();
  },

  writeLook() {
    const { iLook, iShape } = physique.mesh.geometry.attributes;
    writeHumanLook(physique.look, iLook.array, iShape.array, 0);
    iLook.needsUpdate = iShape.needsUpdate = true;
  },

  // the NPC gait on the frame's step; off a sprint the legs animate at PLAYER_JOG_ANIM
  stepGait(dt, kp) {
    const G = this.gait, phaseBefore = G.phase;
    const ease = 1 - Math.pow(1 - HUMAN_GAIT_EASE, dt / NPC_TICK_S);   // the NPC ease per sim tick, over this frame
    stepGait(G, player.pos.x, player.pos.z, dt, HUMAN_LEG * kp, ease, player.running ? 1 : PLAYER_JOG_ANIM);
    // FOOTSTEP SOUND: a footfall on the ground (not swimming or mid-jump); playback only
    if (player.grounded && !player.swimming && footfallBetween(phaseBefore, G.phase)) {
      sound.emit('footstep', player.pos.x, player.pos.y - EYE_HEIGHT, player.pos.z, game.avatar);
    }
  },

  // the modes a play mode has, the current one's by default (the chip and the V key cycle them)
  modes(survivor = game.on) { return Object.keys(POV_LABELS).filter(m => m !== 'global' || !survivor); },
  setMode(mode) {
    this.mode = mode;
    this.showMode(mode);
    graphics.applyView();   // the Global view's near and far planes and haze, on and off
  },
  // The View chip's label alone.
  showMode(mode) { povEl.textContent = POV_LABELS[mode]; },
  // a mode the play mode lacks (Global in Survivor) plays as 3rd person
  fitMode() { if (!this.modes().includes(this.mode)) this.setMode('3rd'); },

  // GLOBAL VIEW input: turn the orbit by look pixels times `rate`; zoom by a wheel exponent
  turnOrbit(dx, dy, rate) {
    const O = this.orbit, G = GLOBAL_VIEW;
    O.yaw -= dx * rate;
    O.elev = Math.max(G.minElev, Math.min(G.maxElev, O.elev + dy * rate));
    wake();
  },
  zoomOrbit(exponent) { this.setOrbitShare(this.orbit.share * Math.exp(exponent)); },
  // the orbit distance in shares of the world's half diagonal, kept within minShare to maxShare (wheel and pinch)
  setOrbitShare(share) {
    const G = GLOBAL_VIEW;
    this.orbit.share = Math.max(G.minShare, Math.min(G.maxShare, share));
    wake();
  },
  // the vertical fov: GLOBAL_VIEW.fov, widened in portrait so the horizontal view keeps it
  globalFov() {
    const half = GLOBAL_VIEW.fov * Math.PI / 360;
    return camera.aspect < 1 ? 360 / Math.PI * Math.atan(Math.tan(half) / camera.aspect) : GLOBAL_VIEW.fov;
  },
  // After playerStep, in the Global view: the camera circles the world's centre (Tinyworld's orbit camera). The move
  // input (keys, stick) is off meanwhile (playerStep, driveStep, and no stick on touch).
  stepGlobal() {
    const b = providers.active && providers.active.bounds;
    if (!b || renderer.xr.isPresenting) return;
    const O = this.orbit, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const dist = O.share * Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2, ce = Math.cos(O.elev);
    const cy = groundAt(cx, cz);
    camera.position.set(cx + Math.sin(O.yaw) * ce * dist, cy + Math.sin(O.elev) * dist, cz + Math.cos(O.yaw) * ce * dist);
    camera.lookAt(cx, cy, cz);
    loop.sceneDirty = true;
  },

  // Hide the body and its blob.
  hideBody() {
    if (physique.mesh) physique.mesh.visible = false;
    blobShadows.hidePlayer();
  },

  // After step(): step the gait whenever the player is on foot (its footfalls make footstep sounds in either view), then
  // pose the body in 3rd person.
  apply(dt) {
    if (!physique.mesh) this.build();
    const onFoot = !player.inCar && play.active;   // the body walks: its gait (and footsteps) run in either view
    const show = onFoot && this.mode === '3rd' && !renderer.xr.isPresenting;
    const kp = NPC_UNIT * physique.heightScale;
    const G = this.gait;
    if (onFoot) {
      // flying: the standing pose
      if (player.flying) { G.x = player.pos.x; G.z = player.pos.z; G.speed = G.swing = G.run = 0; }
      else this.stepGait(dt, kp);
    }
    if (!show) { this.hideBody(); return; }
    physique.mesh.visible = true;

    const feet = player.pos.y - EYE_HEIGHT;
    const b = physique.mesh;
    b.position.set(player.pos.x, feet + SPECIES.human.lift * kp, player.pos.z);
    b.rotation.y = bodyYaw();
    // no blob for a floating or submerged body
    if (player.flying || player.swimming) blobShadows.hidePlayer();
    else blobShadows.placePlayer(player.pos.x, feet, player.pos.z, b.rotation.y, kp);

    const gait = b.geometry.attributes.iGait;
    // iGait.w: negative crouch share while crouching, else run share
    const crouchShare = player.crouchY / CROUCH_DROP;
    gait.array[0] = kp; gait.array[1] = G.phase; gait.array[2] = G.swing; gait.array[3] = crouchShare > 0 ? -crouchShare : G.run;
    gait.needsUpdate = true;
    const act = b.geometry.attributes.iAct;
    humanFightAct(game.avatar, ecosystem.time, act.array, 0);
    act.array[3] = gunView.inHand ? humanGunPack(gunView.aim, player.pitch, gunView.shares.reach, gunView.shares.hold, gunView.reload) : petting.act();
    act.needsUpdate = true;
    // knocked down: ragdoll or lying pose (AnimalRenderer.bodyDown). Its ground is the feet while braced (standing or
    // swimming); airborne, the surface under the body (supportAt from the feet down), so a mid-jump fall reaches the floor.
    const downGround = game.avatar.braced() ? feet : supportAt(player.pos.x, player.pos.z, feet, -Infinity);
    const down = b.geometry.attributes.iDown;
    animalRenderer.bodyDown(game.avatar, ecosystem.time, kp, b.position.x, b.position.y, b.position.z, b.rotation.y, downGround, down.array);
    down.needsUpdate = true;

    const pitch = Math.max(-Math.PI / 3, Math.min(Math.PI / 6, player.pitch));
    const bx = Math.sin(player.yaw), bz = Math.cos(player.yaw);
    const px = player.pos.x, py = player.pos.y - player.crouchY, pz = player.pos.z;
    let boom = TPP_BACK;
    for (let d = 0.4; d <= TPP_BACK; d += 0.3) {
      const x = px + bx * d, y = py + TPP_UP * d / TPP_BACK, z = pz + bz * d;
      const s = shellAt(x, z);
      if ((s >= 0 && y < collision.shells[s].top + 0.3) || solidOverlap(x, z, 0.2, y - 0.2, y + 0.2)) {
        boom = Math.max(0.3, d - 0.3);
        break;
      }
    }
    const cx = px + bx * boom, cz = pz + bz * boom;
    const cy = Math.max(py + TPP_UP * boom / TPP_BACK, groundAt(cx, cz) + 0.3);
    camera.position.set(cx, cy, cz);
    camera.rotation.set(pitch, player.yaw, 0, 'YXZ');
    loop.sceneDirty = true;
  }
};

// VR: the Arena's WebXR session; the rig carries the headset to the feet.
export const vr = {
  moveX: 0, moveY: 0, turnX: 0,
  jumpPressed: false, resetPressed: false,
  aWasDown: false, bWasDown: false,
  snapCooldown: 0,
  session: null,
  supported: false,

  poll(dt) {
    const session = renderer.xr.getSession();
    if (!session) return;
    this.moveX = this.moveY = this.turnX = 0;
    for (const source of session.inputSources) {
      const gp = source.gamepad;
      if (!gp) continue;
      if (source.handedness === 'left') {
        this.moveX = Math.abs(gp.axes[2] ?? 0) > 0.12 ? (gp.axes[2] ?? 0) : 0;
        this.moveY = Math.abs(gp.axes[3] ?? 0) > 0.12 ? (gp.axes[3] ?? 0) : 0;
        const yDown = gp.buttons[5]?.pressed;
        if (yDown && !this.bWasDown) this.resetPressed = true;
        this.bWasDown = yDown;
      }
      if (source.handedness === 'right') {
        this.turnX = Math.abs(gp.axes[2] ?? 0) > 0.5 ? Math.sign(gp.axes[2]) : 0;
        const aDown = gp.buttons[4]?.pressed;
        if (aDown && !this.aWasDown) this.jumpPressed = true;
        this.aWasDown = aDown;
      }
    }
    this.snapCooldown -= dt;
    if (this.turnX !== 0 && this.snapCooldown <= 0) {
      player.yaw += this.turnX * (Math.PI / 6);
      this.snapCooldown = 0.3;
    }
    if (this.jumpPressed) controls.jumpQueued = true;
    this.jumpPressed = false;
    if (this.resetPressed && ecosystem.ready && providers.active) ecosystem.initialize(providers.active);
    this.resetPressed = false;
  },

  // The head sits EYE_HEIGHT over the rig in local-floor space.
  placeRig() {
    if (!renderer.xr.isPresenting) return;
    rig.position.set(player.pos.x, player.pos.y - EYE_HEIGHT, player.pos.z);
    rig.rotation.set(0, player.yaw, 0);
  },

  updateHud() {
    perf.setText(vrStatsEl, populationText());
  },

  start(session) {
    this.session = session;
    session.addEventListener('end', () => this.end());
    renderer.xr.setReferenceSpaceType('local-floor');
    renderer.xr.setSession(session);
    if (loop.rafId) { cancelAnimationFrame(loop.rafId); loop.rafId = 0; }
    renderer.setAnimationLoop(t => loop.frame(t));
    vrOverlayEl.style.display = 'block';
    vrEl.textContent = 'Exit VR';
  },

  end() {
    this.session = null;
    renderer.setAnimationLoop(null);
    rig.position.set(0, 0, 0);
    rig.rotation.set(0, 0, 0);
    vrOverlayEl.style.display = 'none';
    vrEl.textContent = 'Enter VR';
    loop.last = -1;
    wake();
  },

  bind() {
    vrEl.addEventListener('click', () => {
      vrEl.blur();
      if (this.session) { this.session.end(); return; }
      navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'dom-overlay'],
        domOverlay: { root: vrOverlayEl }
      }).then(s => this.start(s)).catch(err => {
        console.warn('VR session failed:', err);
        vrEl.textContent = 'VR unavailable';
      });
    });
    if ('xr' in navigator) {
      navigator.xr.isSessionSupported('immersive-vr').then(ok => {
        this.supported = ok;
        vrEl.hidden = !ok;
      }).catch(() => { });
    }
  }
};

// GUN VIEW: the gun in the hand (game.weapon, unless petting), else tucked flat at the small of the back while one is
// carried; in 1st person a view model before the camera. draw and holster animate between them (GUN_DRAW); Aim
// (toggleAim: the Aim button, right mouse) raises it along the view and zooms in. A reload (GUN_RELOAD) brings the gun
// in and the support hand to the belt and back with a fresh magazine, which seats in the grip.
export const gunView = {
  hand: null, waist: null, view: null,   // meshes: the hand's and the waistband's on the 3rd-person body, the 1st-person one
  magHand: null, magView: null,   // the fresh magazine: in the 3rd-person support hand, under the 1st-person gun
  reload: -1,            // the reload's share drawn this frame (GUN_PACK's move steps), -1 with none or the gun not all the way in hand
  drawP: 0,              // draw progress, 0 tucked to 1 in hand (gunDrawShares)
  drawDir: 0,            // +1 drawing, -1 holstering, 0 still
  afterHolster: null,    // run once a holster ends (getting in the car)
  carGun: null,          // the gun holstered to get in the car, drawn again on getting out
  shares: { hold: 0, reach: 1, inHand: false },   // gunDrawShares(drawP)
  aim: 0,                // aim share, 0 low ready to 1 aimed
  inHand: false,         // the gun arm is in its gun pose this frame (a gun drawn or being drawn, not petting)
  aimOn: false,          // Aim toggled on; off whenever the gun leaves the hand
  aiming: false,         // Aim is on with the gun drawn and the body free to aim
  recoil: 0,             // radians of the view's recoil climb not yet settled back
  _terms: {}, _at: {}, _atGrab: {}, _w: {}, _sup: {}, _v: new THREE.Vector3(), _p: new THREE.Vector3(), _q: new THREE.Quaternion(), _hq: new THREE.Quaternion(),
  _roll: new THREE.Quaternion(), _rv: [0, 0, 0, 0, 0],
  _flip: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),

  // the meshes, once the body exists
  build() {
    this.hand = buildGunMesh(); this.waist = buildGunMesh(); this.view = buildGunMesh();
    this.magHand = buildMagMesh(); this.magView = buildMagMesh();
    physique.mesh.add(this.hand, this.waist, this.magHand);
    this.view.castShadow = this.magView.castShadow = false;
    this.view.add(this.magView);   // in the gun's frame, below its well
    scene.add(this.view);
  },

  // drawn all the way and still: it may aim and fire
  get ready() { return game.weapon !== null && this.drawP === 1 && this.drawDir === 0; },

  // the gun's place with no animation (game.equip): in hand for a gun, tucked for none
  settle(drawn) { this.drawP = drawn ? 1 : 0; this.drawDir = 0; this.afterHolster = null; },

  // Draw `item` from the back (or turn a holster of it around).
  draw(item) {
    if (game.weapon !== item) { game.equip(item, false); this.drawP = 0; }
    this.drawDir = 1; this.afterHolster = null;
    wake();
  },

  // Put the gun in hand back behind the back; `then` runs once it is there (now, with none in hand).
  holster(then = null) {
    if (game.weapon === null) { if (then) then(); return; }
    this.drawDir = -1; this.afterHolster = then; this.aimOn = false;
    wake();
  },

  // Aim on or off, with a gun drawn.
  toggleAim() { this.aimOn = !this.aimOn && this.ready; wake(); },

  // RECOIL: a shot climbs the view (player.pitch, so the next shot goes higher until it settles); step settles it back.
  kick() {
    const to = Math.min(LOOK_PITCH_MAX, player.pitch + GUN_RECOIL.kick);
    this.recoil += to - player.pitch;
    player.pitch = to;
    wake();
  },

  // the camera's fov before the aim zoom: the Global view's, else CAMERA_FOV
  baseFov() { return pov.global ? pov.globalFov() : CAMERA_FOV; },

  // In the car: no aim and no view model (the body and its guns hide with pov.hideBody).
  stow() {
    this.aimOn = this.aiming = false; this.aim = 0; this.recoil = 0;
    if (this.view) this.view.visible = false;
    const fov = this.baseFov();
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  },

  // Before pov.apply: the draw's progress, what is drawn where, and the aim share and zoom.
  step(dt) {
    game.settleReload(ecosystem.time);
    if (this.drawDir !== 0) {
      this.drawP = Math.min(1, Math.max(0, this.drawP + this.drawDir * dt / GUN_DRAW.drawS));
      if (this.drawP === 1) this.drawDir = 0;
      else if (this.drawP === 0) {   // holstered
        const then = this.afterHolster;
        game.equip(null);
        if (then) then();
      }
    }
    gunDrawShares(this.drawP, this.shares);
    // the reload drawn: only with the gun all the way in hand (it shares the pack's move field with the draw's reach),
    // stepped as the pack steps it so the meshes placed here match the drawn arms
    const reloadShare = game.reloadShare(ecosystem.time), P = GUN_PACK.move[1];
    this.reload = reloadShare >= 0 && this.shares.reach === 0 ? Math.round(reloadShare * P) / P : -1;
    const down = game.avatar.isDown(ecosystem.time);
    this.inHand = game.weapon !== null && !petting.on;
    if (!this.ready) this.aimOn = false;
    // Aim stays on through a reload, the arms lowered until it ends
    this.aiming = this.inHand && this.aimOn && play.active && !player.inCar && !down && this.reload < 0 && !pov.global;   // flying aims too
    if (this.recoil > 0) {
      const settle = this.recoil * (1 - Math.exp(-dt / GUN_RECOIL.recoverS));   // this frame's share back
      player.pitch -= settle; this.recoil -= settle;
      if (this.recoil < 1e-4) { player.pitch -= this.recoil; this.recoil = 0; }
    }
    const to = this.aiming ? 1 : 0, rate = dt / GUN_POSE.aimS;
    this.aim = this.aim < to ? Math.min(to, this.aim + rate) : Math.max(to, this.aim - rate);
    if (this.aiming && !renderer.xr.isPresenting) player.heading = player.yaw;   // the body faces the view to aim
    const fov = this.baseFov() / (1 + (GUN_POSE.zoom - 1) * this.aim);
    if (fov !== camera.fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  },

  // a gun carried but not in hand: Survivor's inventory gun, Observer's chosen one
  carriedTucked() {
    const gun = game.carriedGun();
    return gun !== null && gun !== game.weapon;
  },

  // After pov.apply: the body's guns from the drawn gait, and the view model from the camera.
  place() {
    if (!physique.mesh) return;
    if (!this.hand) this.build();
    const b = physique.mesh, kp = NPC_UNIT * physique.heightScale, down = game.avatar.isDown(ecosystem.time), S = this.shares;
    const terms = humanGaitTerms(b.geometry.attributes.iGait.array, b.geometry.attributes.iAct.array, this._terms);
    const handShown = this.inHand && S.inHand && !down;   // past the draw's grab
    this.hand.visible = handShown;
    this.waist.visible = !handShown && !down && (game.weapon !== null || this.carriedTucked());
    const waist = physique.look ? humanGunWaist(terms, physique.look.shape.waist, this._w) : null;
    if (handShown && physique.look) {
      const h = humanGunHand(this.aim, player.pitch, S.reach, this.reload, terms, physique.look.shape.shoulder, this._at);
      this._hq.setFromAxisAngle(this._v.set(1, 0, 0), Math.atan2(Math.cos(h.angle), -Math.sin(h.angle)));   // barrel along the forearm
      // on the way from the back the gun rides the hand, plus the hand's offset from the tucked grip at the grab (reach 1)
      // faded out by the reach share, so it leaves the waistband without a jump and is all the way in hand at low ready
      const g = humanGunHand(this.aim, player.pitch, 1, this.reload, terms, physique.look.shape.shoulder, this._atGrab);   // the hand at the grab
      this.hand.position.set(h.x + (waist.x - g.x) * S.reach, h.y + (waist.y - g.y) * S.reach, h.z + (waist.z - g.z) * S.reach).multiplyScalar(kp);
      this.hand.quaternion.copy(this._hq).slerp(waist.q, S.reach);
    }
    // the fresh magazine: its base in the support hand, parallel to the grip it seats in
    this.magHand.visible = handShown && physique.look !== null && gunMagShown(this.reload);
    if (this.magHand.visible) {
      const m = humanSupportHand(this.reload, terms, physique.look.shape.shoulder, this._sup);
      this.magHand.position.set(m.x * kp, m.y * kp, m.z * kp);
      this.magHand.quaternion.copy(this.hand.quaternion);
    }
    if (this.waist.visible && waist) {
      this.waist.position.set(waist.x * kp, waist.y * kp, waist.z * kp);
      this.waist.quaternion.copy(waist.q);
    }
    // 1st person: grip low right, moved to under the crosshair by the aim share; a draw brings it up from drawFrom; a
    // reload moves and turns it by GUN_RELOAD.view while the fresh magazine rises into its well
    const firstPerson = pov.mode === '1st' && handShown && play.active && !player.inCar && !renderer.xr.isPresenting;
    this.view.visible = firstPerson;
    if (firstPerson) {
      const k = this.aim, r = S.reach, H = GUN_VIEW.hold, A = GUN_VIEW.aim, F = GUN_VIEW.drawFrom, kicked = this.recoil / GUN_RECOIL.kick;   // kicked: 1 at a shot, to 0 settled
      const RV = GUN_RELOAD.view, u = Math.max(this.reload, 0), rv = this._rv;   // u 0 off a reload: the view keys' ends, no offset
      for (let c = 0; c < rv.length; c++) rv[c] = keyAt(RV, c + 1, u);   // x, y, z, pitch, roll
      const at = i => H[i] + (A[i] - H[i]) * k, from = i => at(i) + (F[i] - at(i)) * r + rv[i];
      this.view.position.set(from(0), from(1), from(2) + GUN_RECOIL.backM * kicked).applyQuaternion(camera.quaternion).add(camera.position);
      this._q.setFromAxisAngle(this._v.set(1, 0, 0), -(GUN_VIEW.holdPitch * (1 - k) + this.recoil + rv[3]));   // muzzle up by the tilt, flipping up with the kick and the reload (+x turns a +z barrel down)
      this._roll.setFromAxisAngle(this._v.set(0, 0, 1), rv[4]);   // the reload's cant about the barrel
      this.view.quaternion.copy(camera.quaternion).multiply(this._flip).multiply(this._q).multiply(this._roll);   // barrel ahead of the camera
      this.magView.visible = gunMagShown(this.reload);
      if (this.magView.visible) {
        const M = GUN_RELOAD.magAt, d = keyAt([[M[0], GUN_RELOAD.viewMagFromM], [M[1], 0]], 1, this.reload);   // metres below the well
        this.magView.position.copy(gunMagWell.at).addScaledVector(gunMagWell.down, d);
      }
    }
    loop.sceneDirty = true;
  }
};

gamePorts.gun = gunView;

// THE DOT in 3rd person shows where shots go in Survivor (game.on); 1st person and Observer keep the stylesheet's
// rule, so the HUD off hides it there.
let dotForced = false;
export function syncDot() {
  const force = game.on && pov.mode === '3rd' && play.active && !player.inCar && dotEl.classList.contains('on');
  if (force === dotForced) return;
  dotForced = force;
  // important, so a stylesheet rule that hides it (the HUD off) cannot win; cleared to give the stylesheet back
  for (const [k, v] of [['display', 'block'], ['visibility', 'visible'], ['opacity', '1']]) {
    if (force) dotEl.style.setProperty(k, v, 'important');
    else dotEl.style.removeProperty(k);
  }
}