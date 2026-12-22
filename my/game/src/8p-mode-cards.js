// The start cards' pictures, photographed once from the intro scene so they show the game's own people
import {
  MODE_PORTRAIT, BRAIN_SCALE, BRAIN_HALF_H, BRAIN_ABOVE, NPC_UNIT, NPC_FIGHT_MOVES, RULE_PEOPLE, WEAPONS
} from './1-config.js';
import {
  renderer, camera, msaa, scene, viewPos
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

function photograph(canvas) {
  const P = MODE_PORTRAIT, shot = P.shots[canvas.dataset.portrait], source = renderer.domElement;
  const person = new Animal([P.x, 0, P.z], 'human');
  person.position.y = person.footLift() * NPC_UNIT;
  person.heading = person.targetHeading = person.facingAngle = shot.facing;
  const prop = DRESS[canvas.dataset.portrait](person);

  // The largest crop of the card's shape at the middle of the frame, and the distance that fits viewM into it
  const cropW = Math.min(source.width, source.height * canvas.width / canvas.height), cropH = cropW * canvas.height / canvas.width;
  const dist = shot.viewM / (2 * Math.tan(P.fov * Math.PI / 360) * cropH / source.height);
  const aimY = person.bodyHeightM() + shot.aboveHeadM - shot.viewM / 2;
  camera.position.set(P.x, aimY, P.z + dist);
  camera.rotation.set(0, 0, 0);
  camera.updateMatrixWorld();
  camera.getWorldPosition(viewPos);

  const cast = [person];
  animalRenderer.update(cast, 0, []);
  blobShadows.update(cast);
  graphics.force = true;   // the shadow map redraws with only this person in it
  graphics.update(performance.now());
  BrainView.syncViewport();
  if (graphics.highOrUltra) msaa.render();
  else renderer.render(scene, camera);
  // Copied before the browser shows the frame, since the drawing buffer is not kept after that
  canvas.getContext('2d').drawImage(source, (source.width - cropW) / 2, (source.height - cropH) / 2, cropW, cropH, 0, 0, canvas.width, canvas.height);
  if (prop) prop.dispose();
}

// Needs the intro scene loaded, and leaves the scene and camera as the next frame expects them
export function photographModes() {
  const { fov } = camera;
  camera.fov = MODE_PORTRAIT.fov;
  camera.updateProjectionMatrix();
  for (const canvas of document.querySelectorAll('#modecards [data-portrait]')) photograph(canvas);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  animalRenderer.update(ecosystem.animals, 0);
  blobShadows.update(ecosystem.animals);
  graphics.force = true;
}
