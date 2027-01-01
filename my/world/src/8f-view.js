import * as THREE from 'three';
import {
  GLOBAL_VIEW, HUMAN_GAIT_EASE, NPC_TICK_S, HUMAN_LEG, EYE_HEIGHT, NPC_UNIT, SPECIES, CROUCH_DROP, TPP_BACK, TPP_UP,
  CAMERA_FOV
} from './1-config.js';
import {
  footfallBetween, sound, wake, loop
} from './2-core.js';
import {
  scene, camera, renderer, rig, perf
} from './3-gfx.js';
import {
  providers, groundAt
} from './4-provider.js';
import {
  supportAt, shellAt, collision, solidOverlap
} from './5-collision.js';
import {
  humanFightAct
} from './7c-body-poses.js';
import {
  ecosystem
} from './7f-sim.js';
import {
  stepGait
} from './7i-human-pose.js';
import {
  HUMAN_INSTANCE_ATTRS, writeHumanLook
} from './7l-figure-materials.js';
import {
  animalRenderer
} from './7n-animal-renderer.js';
import {
  populationText
} from './7r-health-bars.js';
import {
  graphics
} from './7u-graphics.js';
import {
  blobShadows
} from './7w-blob-shadows.js';
import {
  physique, player, play, bodyYaw, controls
} from './8b-player-state.js';
import {
  petting
} from './8d-cat.js';
import {
  playerContact
} from './8e-player-contact.js';

export const dotEl = document.getElementById('dot');

export const povEl = document.getElementById('pov');
const vrEl = document.getElementById('vr');
const vrOverlayEl = document.getElementById('vr-overlay');
const vrStatsEl = document.getElementById('vr-stats');

const POV_LABELS = { '3rd': '3rd person', '1st': '1st person', global: 'Global' };
export const POV_MODES = Object.keys(POV_LABELS);   // in cycle order

export const pov = {
  mode: '3rd',
  orbit: { yaw: GLOBAL_VIEW.yaw, elev: GLOBAL_VIEW.elev, share: GLOBAL_VIEW.distShare },
  get global() { return this.mode === 'global'; },
  gait: { x: NaN, z: NaN, speed: 0, phase: 0, swing: 0, run: 0 },

  build() {
    const H = animalRenderer.human;
    const g = new THREE.InstancedBufferGeometry();
    animalRenderer.addHumanBody(g);   // follows changes of the Graphics quality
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

  stepGait(dt, kp) {
    const G = this.gait, phaseBefore = G.phase;
    const ease = 1 - Math.pow(1 - HUMAN_GAIT_EASE, dt / NPC_TICK_S);   // per frame, matching the NPC ease per sim tick
    stepGait(G, player.pos.x, player.pos.z, dt, HUMAN_LEG * kp, ease);
    // Playback only
    if (player.grounded && !player.swimming && footfallBetween(phaseBefore, G.phase)) {
      sound.emit('footstep', player.pos.x, player.pos.y - EYE_HEIGHT, player.pos.z, playerContact.avatar);
    }
  },

  setMode(mode) {
    this.mode = mode;
    this.showMode(mode);
    graphics.applyView();
  },
  showMode(mode) { povEl.textContent = POV_LABELS[mode]; },

  turnOrbit(dx, dy, rate) {
    const O = this.orbit, G = GLOBAL_VIEW;
    O.yaw -= dx * rate;
    O.elev = Math.max(G.minElev, Math.min(G.maxElev, O.elev + dy * rate));
    wake();
  },
  zoomOrbit(exponent) { this.setOrbitShare(this.orbit.share * Math.exp(exponent)); },
  setOrbitShare(share) {
    const G = GLOBAL_VIEW;
    this.orbit.share = Math.max(G.minShare, Math.min(G.maxShare, share));
    wake();
  },
  // Widened in portrait so the horizontal view keeps it
  globalFov() {
    const half = GLOBAL_VIEW.fov * Math.PI / 360;
    return camera.aspect < 1 ? 360 / Math.PI * Math.atan(Math.tan(half) / camera.aspect) : GLOBAL_VIEW.fov;
  },
  applyFov() {
    const fov = this.global ? this.globalFov() : CAMERA_FOV;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  },
  // The move input is off meanwhile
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

  hideBody() {
    if (physique.mesh) physique.mesh.visible = false;
    blobShadows.hidePlayer();
  },

  // Stepped in either view, since its footfalls make the footstep sounds
  apply(dt) {
    if (!physique.mesh) this.build();
    const onFoot = !player.inCar && play.active;
    const show = onFoot && this.mode === '3rd' && !renderer.xr.isPresenting;
    const kp = NPC_UNIT * physique.heightScale;
    const G = this.gait;
    if (onFoot) {
      if (player.flying) { G.x = player.pos.x; G.z = player.pos.z; G.speed = G.swing = G.run = 0; }
      else this.stepGait(dt, kp);
    }
    if (!show) { this.hideBody(); return; }
    physique.mesh.visible = true;

    const feet = player.pos.y - EYE_HEIGHT;
    const b = physique.mesh;
    b.position.set(player.pos.x, feet + SPECIES.human.lift * kp, player.pos.z);
    b.rotation.y = bodyYaw();
    // No blob for a floating or submerged body
    if (player.flying || player.swimming) blobShadows.hidePlayer();
    else blobShadows.placePlayer(player.pos.x, feet, player.pos.z, b.rotation.y, kp);

    const gait = b.geometry.attributes.iGait;
    // The shader reads a negative iGait.w as crouch and a positive one as run
    const crouchShare = player.crouchY / CROUCH_DROP;
    gait.array[0] = kp; gait.array[1] = G.phase; gait.array[2] = G.swing; gait.array[3] = crouchShare > 0 ? -crouchShare : G.run;
    gait.needsUpdate = true;
    const act = b.geometry.attributes.iAct;
    humanFightAct(playerContact.avatar, ecosystem.time, act.array, 0);
    act.array[3] = petting.act();
    act.needsUpdate = true;
    // Airborne it falls to the surface under the body, so a mid-jump fall reaches the floor
    const downGround = playerContact.avatar.braced() ? feet : supportAt(player.pos.x, player.pos.z, feet, -Infinity);
    const down = b.geometry.attributes.iDown;
    animalRenderer.bodyDown(playerContact.avatar, ecosystem.time, kp, b.position.x, b.position.y, b.position.z, b.rotation.y, downGround, down.array);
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

// The rig carries the headset to the feet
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
