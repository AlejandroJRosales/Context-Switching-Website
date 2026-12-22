// The start cards' pictures, photographed with the intro scene's renderer so they show the game's own people
import * as THREE from 'three';
import {
  MODE_PORTRAIT, PLAYER_FIGURE, BRAIN_SCALE, BRAIN_HALF_H, BRAIN_ABOVE, NPC_UNIT, NPC_FIGHT_MOVES, RULE_PEOPLE, WEAPONS
} from './1-config.js';
import {
  invalidate
} from './2-core.js';
import {
  renderer, camera, msaa, scene, viewPos, rig, sun, moon, hemi, hazeOff
} from './3-gfx-io.js';
import {
  Animal, ecosystem
} from './7b-sim.js';
import {
  BrainView
} from './7c-brain-view.js';
import {
  animalRenderer, blobShadows, graphics
} from './8a-render.js';
import {
  playerBodyOf
} from './8b-player-state.js';
import {
  customBody
} from './8o-start-screen.js';

// What each mode's person carries or is, keyed by data-portrait. Returns a prop to dispose of, or null
const DRESS = {
  observer(person) {
    const nn = person.brain, view = new BrainView(nn), P = MODE_PORTRAIT;
    for (let i = 0; i < P.decisions; i++) {
      nn.think(Float32Array.from({ length: nn.inputDims }, () => Math.random() * 2 - 1));
      view.recordSpikes(-P.spikeAgeS);
    }
    view.decisionsSeen = nn.decisions;   // already recorded, so update adds none
    view.update(true, 0);
    view.place(P.x, person.bodyHeightM() + BRAIN_ABOVE + BRAIN_HALF_H * BRAIN_SCALE, P.z, P.brainFacing);
    return view;
  },
  apocalypse(person) {
    person.brain = null;
    person.gun = WEAPONS[RULE_PEOPLE.weapon];
    person.lastShotAt = ecosystem.time;   // a recent shot holds the gun up
    return null;
  },
  zombies(person) {
    const punch = NPC_FIGHT_MOVES.human;
    person.turn();
    person.playing = punch;
    person.moveAt = person.fightFrom = ecosystem.time - punch.moveS * punch.peak;   // held at full reach
    person.fightUntil = ecosystem.time + punch.moveS;
    return null;
  }
};

function personAt(facing) {
  const P = MODE_PORTRAIT, person = new Animal([P.x, 0, P.z], 'human');
  person.heading = person.targetHeading = person.facingAngle = facing;
  return person;
}

// Runs `shoot` through the pictures' camera, then leaves the scene and camera as the next frame expects them
const _eye = new THREE.Vector3(), _turn = new THREE.Quaternion(), _view = new THREE.Vector3();
function withPhotoCamera(shoot) {
  const { fov } = camera;
  _eye.copy(camera.position); _turn.copy(camera.quaternion); _view.copy(viewPos);
  camera.fov = MODE_PORTRAIT.fov;
  camera.updateProjectionMatrix();
  shoot();
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.copy(_eye); camera.quaternion.copy(_turn); viewPos.copy(_view);
  camera.updateMatrixWorld();
  animalRenderer.update(ecosystem.animals, 0);
  blobShadows.update(ecosystem.animals);
}

// The frame spans viewM of height round aimY. `beforeDraw` runs once the person and camera are in place
function photograph(canvas, person, viewM, aimY, beforeDraw = () => {}) {
  const P = MODE_PORTRAIT, source = renderer.domElement;
  // The largest crop of the card's shape at the middle of the frame, and the distance that fits viewM into it
  const cropW = Math.min(source.width, source.height * canvas.width / canvas.height), cropH = cropW * canvas.height / canvas.width;
  const dist = viewM / (2 * Math.tan(P.fov * Math.PI / 360) * cropH / source.height);
  camera.position.set(P.x, aimY, P.z + dist);
  camera.rotation.set(0, 0, 0);
  camera.updateMatrixWorld();
  camera.getWorldPosition(viewPos);

  person.position.y = person.footLift() * NPC_UNIT;
  const cast = [person];
  animalRenderer.update(cast, 0, []);
  blobShadows.update(cast);
  beforeDraw();
  BrainView.syncViewport();
  if (graphics.highOrUltra) msaa.render();
  else renderer.render(scene, camera);
  // Copied before the browser shows the frame, since the drawing buffer is not kept after that
  canvas.getContext('2d').drawImage(source, (source.width - cropW) / 2, (source.height - cropH) / 2, cropW, cropH, 0, 0, canvas.width, canvas.height);
}

function photographMode(canvas) {
  const mode = canvas.dataset.portrait, { viewM, aboveHeadM, facing } = MODE_PORTRAIT.shots[mode];
  const person = personAt(facing), prop = DRESS[mode](person);
  photograph(canvas, person, viewM, person.bodyHeightM() + aboveHeadM - viewM / 2, () => {
    graphics.force = true;   // the shadow map redraws with only this person in it
    graphics.update(performance.now());
  });
  if (prop) prop.dispose();
}

const LIGHTS = [sun, moon, hemi];
const figureCanvas = body => document.querySelector(`#playercards [data-player="${body}"] canvas`);
const backdrop = new THREE.Color(PLAYER_FIGURE.backdrop);
// Everything but the person is hidden, and with the lights out the person is a black silhouette
function photographFigure(canvas, body, silhouette) {
  const F = PLAYER_FIGURE, person = Object.assign(personAt(F.facing), body);
  const hidden = scene.children.filter(o => o.visible && !o.isLight && o !== rig && o !== animalRenderer.human.mesh);
  const { background } = scene, powers = LIGHTS.map(light => light.intensity), haze = hazeOff.value;
  for (const o of hidden) o.visible = false;
  scene.background = backdrop;
  hazeOff.value = 1;   // haze would grey the black
  if (silhouette) for (const light of LIGHTS) light.intensity = 0;
  photograph(canvas, person, F.viewM, F.viewM / 2 - F.underFeetM, () => {
    for (const o of hidden) o.visible = false;   // placing the person shows some again
  });
  for (const o of hidden) o.visible = true;
  scene.background = background;
  hazeOff.value = haze;
  LIGHTS.forEach((light, i) => { light.intensity = powers[i]; });
}

// Needs the intro scene loaded
export function drawCardPictures() {
  withPhotoCamera(() => {
    for (const canvas of document.querySelectorAll('#modecards [data-portrait]')) photographMode(canvas);
    photographFigure(figureCanvas('random'), playerBodyOf(null), true);
    photographFigure(figureCanvas('custom'), playerBodyOf(customBody()), false);
  });
  graphics.force = true;
}

// Many changes between two frames cost one picture. It is drawn just before the frame's own draw, which covers it
export const customFigure = {
  due: false,
  change() { this.due = true; invalidate(); },
  redraw() {
    if (!this.due) return;
    this.due = false;
    withPhotoCamera(() => photographFigure(figureCanvas('custom'), playerBodyOf(customBody()), false));
  }
};
