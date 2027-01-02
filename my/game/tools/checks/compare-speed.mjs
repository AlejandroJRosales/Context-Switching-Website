// Usage is in tools/README.md
import { openGame } from './lib/game-page.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const [oldRoot, newRoot] = args;
if (!newRoot) { console.error('usage: node compare-speed.mjs <oldRoot> <newRoot> [--three <dir>] [--mode <play mode>] [--wild] [--loads <n>] [--blocks <n>] [--steps-only]'); process.exit(2); }
const threeDir = option('--three', null), mode = option('--mode', 'apocalypse'), city = !args.includes('--wild');
const loads = Number(option('--loads', 8)), blocks = Number(option('--blocks', 25)), stepsOnly = args.includes('--steps-only');
const BLOCK_TICKS = 20, WARM_BLOCKS = 12;   // the first blocks run while the browser still compiles

// Every frame runs one tick, since the frames are one tick apart on the game's own clock
async function runBlock({ ticks, stepsOnly }) {
  const [{ ecosystem }, { perfProbe }, { NPC_TICK_S }] = await Promise.all(['7f-sim', '2-core', '1-config'].map(name => import(`/src/${name}.js`)));
  window.gameNow ??= 1000;
  // Ground pictures finishing between blocks draw random numbers too, so each block goes on from its last one's end
  window.reseed(window.blockEndState);
  perfProbe.setOn(true);
  perfProbe.rows.length = 0;
  const t0 = performance.now();
  for (let t = 0; t < ticks; t++) {
    if (stepsOnly) { ecosystem.step(NPC_TICK_S); ecosystem.endTick(); perfProbe.frameEnd(); }
    else window.runFrame(window.gameNow += NPC_TICK_S * 1000);
  }
  const sums = { wall: (performance.now() - t0) / ticks };
  for (const row of perfProbe.rows) for (const name in row) sums[name] = (sums[name] || 0) + row[name] / ticks;
  window.blockEndState = window.randomState();
  let positions = 0, health = 0;
  for (const a of ecosystem.animals) { positions += a.position.x * 3 + a.position.z; health += a.health; }
  return { sums, state: [ecosystem.ticks, window.blockEndState, ecosystem.animals.length, ecosystem.plants.length, positions, health].join() };
}

// A busy moment on the machine lands on one block and not its partner, so medians ignore it
const median = list => { const sorted = [...list].sort((a, b) => a - b), mid = sorted.length >> 1; return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2; };
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const spread = list => 2 * Math.sqrt(list.reduce((sum, v) => sum + (v - mean(list)) ** 2, 0) / (list.length - 1) / list.length);   // 2 standard errors
const shares = {};
for (let load = 1; load <= loads; load++) {
  // Which one goes first alternates, so drift in the machine's speed favours neither
  const games = [];
  for (const rootDir of [oldRoot, newRoot]) games.push(await openGame({ rootDir, threeDir, mode, city, size: 'medium', fixedRun: true }));
  const runs = [[], []];
  for (let block = -WARM_BLOCKS; block < blocks; block++) {
    const states = [];
    for (const which of block % 2 === 0 ? [0, 1] : [1, 0]) {
      const { sums, state } = await games[which].page.evaluate(runBlock, { ticks: BLOCK_TICKS, stepsOnly });
      states.push(state);
      if (block >= 0) runs[which].push(sums);
    }
    if (states[0] !== states[1]) throw new Error('The two versions did different work, so their times cannot be compared');
  }
  for (const game of games) { for (const e of game.errors) console.log('  ' + e); await game.close(); }
  const line = [];
  for (const name of ['wall', 'step', 'animals', 'collisions', 'drawEcosystem', 'render', 'frame']) {
    if (!(name in runs[0][0])) continue;
    const [before, after] = runs.map(run => median(run.map(block => block[name])));
    const change = runs[0].map((block, i) => runs[1][i][name] / block[name] - 1);
    (shares[name] ??= []).push(median(change));
    line.push(`${name} ${before.toFixed(2)} > ${after.toFixed(2)} (${(100 * median(change)).toFixed(1)}%)`);
  }
  console.log(`load ${load}: ${line.join(', ')}`);
}
console.log(`ms per tick, mean of ${loads} loads' median change, +- 2 standard errors: ` + Object.entries(shares).map(([name, list]) =>
  `${name} ${(100 * mean(list)).toFixed(1)}%${list.length > 1 ? ` +-${(100 * spread(list)).toFixed(1)}` : ''}`).join(', '));
