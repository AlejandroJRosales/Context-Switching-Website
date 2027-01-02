// Builds, fills and clears a world, reporting each step on the loading list
import * as THREE from 'three';
import {
  EYE_HEIGHT, CONFIG, MIX_HABITAT, MIX_BLEND
} from './1-config.js';
import {
  fmt
} from './2-core.js';
import {
  resetGroundPlane
} from './3-gfx.js';
import {
  providers, groundAt
} from './4-provider.js';
import {
  resetObstacles, occ, cover, streetSpawn, outdoorSpawn, resolveCollisions
} from './5-collision.js';
import {
  elevation
} from './6a-heights.js';
import {
  clearLayers, clearWildLayers
} from './6b-layers.js';
import {
  cityWater, paving, waterClip, indoorClip, lampLight
} from './6c-ground-maps.js';
import {
  groundBake, groundMatch, groundLook
} from './6d-ground-look.js';
import {
  wildWater
} from './6e-wild-water.js';
import {
  shelters
} from './6f-cabins.js';
import {
  pebbles
} from './6g-wild-plants.js';
import {
  streets
} from './6k-streets.js';
import {
  buildCity, buildTerrainBase
} from './6l-city.js';
import {
  WildernessWorld, CityWorld
} from './6n-worlds.js';
import {
  simSky
} from './7e-game-sky.js';
import {
  ecosystem
} from './7f-sim.js';
import {
  animalRenderer
} from './7n-animal-renderer.js';
import {
  plantRenderer
} from './7o-plant-renderer.js';
import {
  rayTargets
} from './7p-vision-rays.js';
import {
  tracers
} from './7q-tracers.js';
import {
  healthBars
} from './7r-health-bars.js';
import {
  disposeRain
} from './7t-rain.js';
import {
  graphics
} from './7u-graphics.js';
import {
  skyFade
} from './7v-sky.js';
import {
  blobShadows
} from './7w-blob-shadows.js';
import {
  alienRenderer
} from './7x-alien-renderer.js';
import {
  foodBoxView
} from './7y-food-box-renderer.js';
import {
  player, facePlayer
} from './8b-player-state.js';
import {
  car, setPlayerInCar, parkBesideCabin, placeCar
} from './8c-car.js';
import {
  cat
} from './8d-cat.js';
import {
  game
} from './8e-survivor.js';
import {
  pov
} from './8f-view.js';
import {
  steps, paint
} from './8m-load-steps.js';
import {
  playerBodyChoice
} from './8o-start-screen.js';
import {
  moreInfo
} from './8q-more-info.js';

const statEl = document.getElementById('status');

export function say(msg, isError) {
  statEl.textContent = msg;
  statEl.className = isError ? 'error' : '';
}

// The renderers must be ready before the first plant
export function populate(provider) {
  game.reset();
  pov.newBody(playerBodyChoice());
  animalRenderer.init();
  plantRenderer.init(provider.bounds);
  ecosystem.initialize(provider);
  // Written now so compileAsync warms the instance-colour shader
  animalRenderer.update(ecosystem.animals, 0);
  blobShadows.update(ecosystem.animals);
  foodBoxView.render();
  plantRenderer.update(ecosystem.plants);
  if (ecosystem.populationChanged()) moreInfo.refresh();
}

function clearEcosystem() {
  ecosystem.clear();
  animalRenderer.update(ecosystem.animals, 0);
  blobShadows.update(ecosystem.animals);
  plantRenderer.rebuild(ecosystem.plants);
  plantRenderer.update(ecosystem.plants);
  healthBars.update(ecosystem.animals);
  tracers.update(ecosystem.projectiles.list);
  if (ecosystem.populationChanged()) moreInfo.refresh();
}

export function teardownWorld() {
  clearEcosystem();
  alienRenderer.clear();
  if (providers.active && providers.active.teardown) providers.active.teardown();
  providers.active = null;
  clearLayers();
  clearWildLayers();
  resetObstacles();
  for (const part of [wildWater, groundBake, pebbles, shelters, occ, cityWater, paving, waterClip, indoorClip, streets, cover, lampLight, elevation]) part.reset();
  resetGroundPlane();
  simSky.stop();
  skyFade.reset();
  simSky.site = null;
  disposeRain();
  cat.reset();
  car.reset();
  rayTargets.reset();
  moreInfo.placeLabel = ''; moreInfo.buildingCount = 0;
  providers.version++;
  graphics.apply();
}

function populationMade() {
  const made = { human: 0, coyote: 0, deer: 0, alien: 0, ruled: 0, armed: 0 };
  for (const a of ecosystem.animals) {
    made[a.type]++;
    if (a.type === 'human' && !a.brain) { made.ruled++; if (a.gun) made.armed++; }
  }
  return made;
}
export const peopleText = m =>
  `${fmt(m.human)} people: ${fmt(m.human - m.ruled)} with a two-lobe brain, ${fmt(m.ruled)} without (${fmt(m.armed)} armed)`;

const plannedCount = (plan, type) => plan.reduce((n, g) => n + (g.type === type ? g.count : 0), 0);

// planText gets the planned count per type, and madeText the made one
export async function populateWorld(provider, plan, planText, madeText) {
  steps.current = 'people';
  steps.start('people', planText(type => plannedCount(plan, type)));
  await paint();
  populate(provider);
  if (ecosystem.animals.some(a => a.type === 'alien')) alienRenderer.sculpt();
  steps.done('people', madeText(populationMade()));
}

export function startInCabin(world, pitch, roads, withCar) {
  setPlayerInCar(false);
  const st = world.playerStart();
  player.pos.set(st.x, st.y + EYE_HEIGHT, st.z);
  player.vel.set(0, 0, 0);
  facePlayer(st.yaw, pitch);
  player.grounded = false;
  if (withCar && !parkBesideCabin(world.cabins[0], st.yaw)) placeCar(roads, player.pos.x, player.pos.z);
}

export function startOnStreet(roads, withCar) {
  setPlayerInCar(false);
  const [sx, sz] = streetSpawn(roads, 0, 0) ?? outdoorSpawn(0, 0);
  player.pos.set(sx, groundAt(sx, sz) + EYE_HEIGHT, sz);
  player.vel.set(0, 0, 0);
  facePlayer(0, 0);
  player.grounded = false;
  resolveCollisions(player.pos);
  if (withCar) placeCar(roads, player.pos.x, player.pos.z);
}

export async function buildWilderness(seed, o) {
  steps.current = 'terrain';
  const w = new WildernessWorld(null, seed, o);
  steps.start('terrain', `Seed ${seed}, map size ${CONFIG.scale}\u2026`);
  await paint();
  w.terrainStep();
  providers.active = w;
  const b = w.bounds;
  steps.done('terrain', `${Math.round(b.maxX - b.minX)} \u00d7 ${Math.round(b.maxZ - b.minZ)} m of land from seed ${seed}.`);

  steps.current = 'water';
  steps.start('water');
  await paint();
  w.waterStep();
  steps.done('water', `${w.locations.length} shore points where the water can be seen.`);

  steps.current = 'cabins';
  steps.start('cabins');
  await paint();
  w.cabinStep();
  const pines = w.treeStep();
  steps.done('cabins', `${w.cabins.length} cabins, ${fmt(pines)} pines, ` +
    `${fmt(pebbles.data.length)} pebbles.`);
  return w;
}

// Null when none are mapped there
export async function buildMeasuredCity(features, radius, o) {
  const measuredHalf = elevation.halfFor(radius);
  // Before anything is draped on it
  if (elevation.active) cityWater.levelGround(features, measuredHalf);

  steps.current = 'build';
  steps.start('build');
  await paint();
  resetObstacles();
  groundMatch.half = measuredHalf;
  const { count, skipped } = buildCity(o.buildings ? features : { ...features, buildings: [] }, measuredHalf);
  // Painted like the wild ground, so the city sits in the same land
  buildTerrainBase(radius, () => groundLook.apply(new THREE.MeshLambertMaterial(), groundLook.TERRAIN));

  if (!o.buildings) steps.done('build', 'Buildings turned off; streets, ground and trees only.');
  else if (count) {
    steps.done('build', `${fmt(count)} buildings standing` +
      (skipped ? `, ${fmt(skipped)} skipped (slivers or broken outlines).` : '.'));
  } else {
    steps.error('build', `No mapped buildings within ${radius} m.`);
    say(`That spot has no mapped buildings within ${radius} m. Try somewhere more built up.`, true);
    steps.finish(false);
    teardownWorld();
    return null;
  }
  return { count, skipped };
}

export async function growWilderness(features, radius, o, seed) {
  const city = new CityWorld(features, radius, o, MIX_HABITAT);
  city.build();
  providers.active = city;
  steps.current = 'wilderness';
  steps.start('wilderness', `Seed ${seed}, map size ${CONFIG.scale}\u2026`);
  await paint();
  const world = new WildernessWorld(city, seed);
  world.terrainStep();
  providers.active = world;
  world.waterStep();
  world.cabinStep();
  const pines = world.treeStep();
  const b = world.bounds;
  steps.done('wilderness', `${Math.round(b.maxX - b.minX)} m square of wilderness from seed ${seed}, blended into the ` +
    `measured ground over ${MIX_BLEND} m; ${world.cabins.length} cabins, ${world.locations.length} shore points, ` +
    `${fmt(pines)} pines.`);
  return world;
}

export async function populateCity(world) {
  const plan = world.population();
  if (!plan.some(g => g.count > 0)) {
    clearEcosystem();
    steps.off('people', 'Turned off.');
    return;
  }
  const kinds = [['human', 'people'], ['coyote', 'coyotes'], ['deer', 'deer'], ['alien', 'aliens'], ['plant', 'plants']];
  await populateWorld(world, plan,
    planned => `Spawning up to ${kinds.filter(([type]) => planned(type)).map(([type, name]) => `${fmt(planned(type))} ${name}`).join(', ')}\u2026`,
    made => [
      made.human && peopleText(made),
      made.coyote && `${fmt(made.coyote)} coyotes`,
      made.deer && `${fmt(made.deer)} deer`,
      made.alien && `${fmt(made.alien)} aliens`,
      `${fmt(ecosystem.plants.length)} plants`
    ].filter(Boolean).join(', ') + '.');
}
