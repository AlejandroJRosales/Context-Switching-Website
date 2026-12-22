// Usage is in tools/README.md
import fs from 'node:fs';
import { openGame } from './lib/game-page.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const rootDir = args[0];
if (!rootDir) { console.error('usage: node fingerprint.mjs <rootDir> [--three <dir>] [--scene <mode-city|mode-wild>] [--ticks <n>] [--save <file>] [--against <file>]'); process.exit(2); }
const threeDir = option('--three', null), ticks = Number(option('--ticks', 1200));
const saveFile = option('--save', null), againstFile = option('--against', null);
const scenes = ['observer', 'zombies', 'apocalypse'].flatMap(mode => [true, false].map(city => ({ name: `${mode}-${city ? 'city' : 'wild'}`, mode, city })))
  .filter(scene => [scene.name, 'all'].includes(option('--scene', 'all')));
const against = againstFile ? JSON.parse(fs.readFileSync(againstFile, 'utf8')) : null;
const CHECKPOINTS = 6;   // hashes along the run, so a difference can be placed in time

async function runInPage({ ticks, checkpoints }) {
  const NEED_AT_START = 60;
  const [{ ecosystem, simSky }, { collision, occ, cover }, { NPC_TICK_S }, { foodBoxes }, { surfaceY }] =
    await Promise.all(['7b-sim', '5-collision', '1-config', '5b-food-boxes', '4-provider'].map(name => import(`/src/${name}.js`)));
  // Two 32-bit FNV-1a sums over the exact bits of every number
  const float = new Float64Array(1), words = new Uint32Array(float.buffer);
  let h1, h2;
  const restart = () => { h1 = 0x811C9DC5; h2 = 0x01234567; };
  const add = (...values) => {
    for (const value of values) {
      float[0] = value;
      for (const word of words) { h1 = Math.imul(h1 ^ word, 16777619); h2 = Math.imul(h2 ^ (word >>> 7) ^ (word << 11), 1540483477); }
    }
  };
  const digest = () => (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');

  const worldHash = () => {
    restart();
    for (const [key, tile] of occ.tiles) add(key, ...tile);
    for (const w of collision.gridWalls) add(w.minX, w.maxX, w.minZ, w.maxZ, w.base, w.top);
    for (const w of cover.items) add(w.minX, w.maxX, w.minZ, w.maxZ, w.base, w.top);
    for (let x = ecosystem.minX; x <= ecosystem.maxX; x += 7) for (let z = ecosystem.minZ; z <= ecosystem.maxZ; z += 7) add(surfaceY(x, z));
    for (const p of ecosystem.plants) add(p.position.x, p.position.y, p.position.z);
    return digest();
  };
  const stateHash = () => {
    restart();
    add(window.randomState(), ecosystem.animals.length, ecosystem.corpses.length, ecosystem.plants.length, ecosystem.projectiles.list.length, ecosystem.drift2);
    for (const a of [...ecosystem.animals, ...ecosystem.corpses]) {
      add(a.position.x, a.position.y, a.position.z, a.heading, a.targetHeading, a.facingAngle, a.health, a.foodNeed, a.waterNeed, a.reproductionNeed,
        a.kindId, a.alive, a.moving, a.sprinting, a.bumpScale, a.focusX, a.focusZ, a.downUntil, a.actionTimer, a.inventory.length);
      for (const target of Object.values(a.targets)) add(target.known, target.x, target.z, target.dist);
      if (a.brain) add(...a.brain.wIA, ...a.brain.wAO, ...a.brain.hA, ...a.brain.hB);
      if (a.fall) add(...a.fall.body.pos);
    }
    for (const p of ecosystem.plants) add(p.position.x, p.position.z, p.health);
    for (const crate of foodBoxes.list) add(crate.position.x, crate.position.z);
    for (const b of ecosystem.projectiles.list) add(b.x, b.y, b.z);
    const player = ecosystem.avatar;
    add(player.position.x, player.position.z, player.health);
    return digest();
  };

  const out = { world: worldHash(), states: [] };
  const seen = { deaths: 0, births: 0, shots: 0 };
  const fire = ecosystem.projectiles.fire;
  ecosystem.projectiles.fire = function (...shot) { seen.shots++; return fire.apply(this, shot); };
  const people = new Set(ecosystem.animals), startCount = people.size;
  // Needs start high and mating is due, so meals, drinks and births fall inside a short run
  for (const a of ecosystem.animals) {
    a.foodNeed = Math.random() * NEED_AT_START; a.waterNeed = Math.random() * NEED_AT_START;
    a.lastChildTime = -Infinity;
  }
  const every = Math.round(ticks / checkpoints);
  for (let t = 1; t <= ticks; t++) {
    simSky.sunAltDeg = t <= ticks / 2 ? 40 : -20;   // day, then night, when coyotes hunt
    ecosystem.step(NPC_TICK_S);
    ecosystem.endTick();
    if (t % every !== 0) continue;
    out.states.push(stateHash());
    for (const a of ecosystem.animals) people.add(a);
  }
  seen.births = people.size - startCount;
  seen.deaths = people.size - ecosystem.animals.length;
  return { ...out, animals: ecosystem.animals.length, ...seen };
}

const results = {};
let failed = false;
for (const { name, mode, city } of scenes) {
  const game = await openGame({ rootDir, threeDir, mode, city, size: option('--size', 'medium'), fixedRun: true });
  const result = results[name] = await game.page.evaluate(runInPage, { ticks, checkpoints: CHECKPOINTS });
  await game.close();
  const { world, states, ...counts } = result;
  let verdict = '';
  if (against) {
    const old = against[name], step = states.findIndex((state, i) => state !== old?.states[i]);
    const same = old && old.world === world && step < 0;
    verdict = same ? 'SAME' : old?.world !== world ? 'WORLD DIFFERS' : `DIFFERS from checkpoint ${step + 1} of ${CHECKPOINTS}`;
    failed ||= !same;
  }
  if (game.errors.length) failed = true;
  console.log(`${name.padEnd(16)} world ${world} end ${states.at(-1)} ${JSON.stringify(counts)} ${verdict}`);
  for (const e of game.errors) console.log('  ' + e);
}
if (saveFile) fs.writeFileSync(saveFile, JSON.stringify(results, null, 1));
process.exit(failed ? 1 : 0);
