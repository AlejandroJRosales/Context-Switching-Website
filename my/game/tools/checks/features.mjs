// FEATURES: world switches, armed people, aiming at people, gun loot, the slot menu, zombie skin; usage in tools/README.md.
import { openGame, WAIT_LIMIT_MS } from './lib/game-page.mjs';

const args = process.argv.slice(2);
const rootDir = args[0];
const threeDir = args.includes('--three') ? args[args.indexOf('--three') + 1] : null;
const LOOT_DRAWS = 4000;   // gun loots drawn for the rounds check

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ': ' + detail : ''}`);
}
// One test: a wait past WAIT_LIMIT_MS (or another error) is reported for it, and the next test runs.
async function section(name, fn) {
  console.log(`-- ${name}`);
  try { await fn(); } catch (e) {
    const timedOut = /Timeout/i.test(e.message);
    check(`${name}: ${timedOut ? `timed out after ${WAIT_LIMIT_MS / 60000} min, not finished` : 'stopped by an error'}`, false, timedOut ? '' : e.message.split('\n')[0]);
  }
}

// Zombies: the outbreak, every person brainless, the player plays Survivor.
const g = await openGame({ rootDir, threeDir, mode: 'zombies' });
await g.page.evaluate(async () => {
  const sim = await import('/src/7b-sim.js'), cfg = await import('/src/1-config.js'), col = await import('/src/5-collision.js');
  const pg = { ...await import('/src/8b-player-state.js'), ...await import('/src/8e-survivor.js'), ...await import('/src/8h-survivor-hud.js') };
  const E = sim.ecosystem, shots = [];
  const strike = E.projectiles.strike.bind(E.projectiles);
  E.projectiles.strike = (b, body, zone) => { shots.push({ shooter: b.shooter, body }); strike(b, body, zone); };
  const open = (x, z) => x > E.minX && x < E.maxX && z > E.minZ && z < E.maxZ && col.isOpen(x, z) && !col.occ.blockedAt(x, z);
  // Moves a to (x, z), keeping the contact search's drift small (_fx, _fz).
  const place = (a, x, z) => { a.position.x = x; a.position.z = z; a.freeX = x; a.freeZ = z; a._fx = x; a._fz = z; };
  // Puts t at distance d from p at an open spot p's eye sees; false if none found.
  const inView = (t, p, d) => {
    for (let k = 0; k < 64; k++) {
      const ang = Math.random() * Math.PI * 2, x = p.position.x + Math.sin(ang) * d, z = p.position.z + Math.cos(ang) * d;
      if (open(x, z) && p.inSight(x, t.position.y, z)) { place(t, x, z); return true; }
    }
    return false;
  };
  window.F = { sim, cfg, pg, E, shots, inView, cur: {} };
});

await section('Zombies: the outbreak', async () => {
  const line = /(\d[\d,]*) zombies/.exec(g.loadText);
  const n = await g.page.evaluate(() => F.E.animals.filter(a => a.zombie).length);
  check('Zombies mode starts with zombies', n > 0 && line !== null && line[1] !== '0', `${n} zombies alive; loading line "${line ? line[0] : 'none'}"`);
});
// The gun, aiming and loot tests below need a world without zombies: every zombie's health is dropped to 0, so the sim's
// own death path (Animal.DEATH_HEALTH, Ecosystem.step) removes them, and nobody is infected or turning.
await section('clearing the outbreak', async () => {
  await g.page.evaluate(() => { for (const a of F.E.animals) if (a.zombie && a.alive) a.health = 0; });
  const left = await g.until(() => F.E.animals.filter(a => a.alive && (a.zombie || a.turnAt !== Infinity)).length === 0);
  check('every zombie gone and nobody turning before the gun tests', left === true, String(left));
});

await section('rule people', async () => {
  const r = await g.page.evaluate(() => {
    const people = F.E.animals.filter(a => a.type === 'human');
    return { people: people.length, brained: people.filter(a => a.brain !== null).length, armed: people.filter(a => a.gun !== null).length };
  });
  const share = F.cfg.RULE_PEOPLE.armedShare, sd = Math.sqrt(r.people * share * (1 - share));
  check('in Zombies, no person has a brain', r.people > 0 && r.brained === 0, `${r.brained} brained of ${r.people}`);
  check('in Zombies, about RULE_PEOPLE.armedShare of people are armed', Math.abs(r.armed - share * r.people) < 4 * sd, `${r.armed} of ${r.people} (4 sd = ${(4 * sd).toFixed(0)})`);
});

await section('armed people and coyotes', async () => {
  const r = await g.page.evaluate(() => {
    const c = F.cfg, h = c.HUMAN_KIND_ID, coyote = 1 << c.NPC_KIND_IDS.coyote, zombie = 1 << c.ZOMBIE_KIND_ID;
    const s = F.E.animals.find(a => a.alive && a.gun !== null && a.foe === null), k = F.E.animals.find(a => a.alive && a.type === 'coyote');
    s.answerHit(k);   // the retaliation a coyote's bite triggers
    return { zombieOnSight: (c.SHOOTS_ON_SIGHT_MASK[h] & zombie) !== 0, coyoteOnSight: (c.SHOOTS_ON_SIGHT_MASK[h] & coyote) !== 0,
      standsCoyote: (c.ARMED_STANDS_MASK[h] & coyote) !== 0, foe: s.foe === k };
  });
  check('armed people shoot zombies on sight, coyotes only once attacked, and stand against both', r.zombieOnSight && !r.coyoteOnSight && r.standsCoyote && r.foe, JSON.stringify(r));
});

await section('gun loot', async () => {
  const r = await g.page.evaluate(n => {
    const game = F.pg.game, ground = F.pg.groundItems, gun = F.cfg.WEAPONS[F.cfg.RULE_PEOPLE.weapon], counts = new Array(32).fill(0);
    const wasOn = game.on;
    game.on = true;   // guns drop only in Survivor
    let bad = 0, kinds = new Set();
    for (let k = 0; k < n; k++) {
      game.inventory.fill(null);
      ground.clear();
      F.E.onCorpse({ gun, position: { x: 0, y: 0, z: 0 } });   // a dead armed person: the gun drops
      if (ground.list.length === 1) game.pickUp(ground.list[0]);
      const it = game.inventory[0];
      if (!it) { bad++; continue; }
      kinds.add(it.kind);
      if (it.mag > gun.magazine || it.mag < 1 || (it.reserve > 0 && it.mag < gun.magazine)) bad++;
      counts[Math.min(31, it.mag + it.reserve)]++;
    }
    game.inventory.fill(null);
    ground.clear();
    game.on = wasOn;
    const { max, nextShare } = F.cfg.RULE_PEOPLE.lootRounds;
    let w = 0, m = 0, m2 = 0;
    for (let x = 1; x <= max; x++) { const p = nextShare ** (x - 1); w += p; m += x * p; m2 += x * x * p; }
    const mean = m / w, sd = Math.sqrt(m2 / w - mean * mean);
    let sum = 0, total = 0; counts.forEach((c, x) => { sum += c * x; total += c; });
    return { bad, kinds: [...kinds], outside: counts[0] + counts[31], mean: sum / total, want: mean, se: sd / Math.sqrt(total), total };
  }, LOOT_DRAWS);
  check('a dead armed person always drops the gun, picked up with the magazine filled first', r.bad === 0 && r.kinds.length === 1 && r.kinds[0] === 'glock', `kinds ${r.kinds.join(',')}, ${r.bad} bad`);
  check('rounds are 1 to 30, each count 5% less likely than the one below', r.outside === 0 && Math.abs(r.mean - r.want) < 4 * r.se,
    `mean ${r.mean.toFixed(2)} vs ${r.want.toFixed(2)} expected (4 se = ${(4 * r.se).toFixed(2)}), ${r.total} dropped and picked up`);
});

await section('slot menu', async () => {
  const key = code => g.page.keyboard.press(code);
  await g.page.evaluate(() => { const game = F.pg.game; game.inventory.fill(null); game.inventory[0] = game.makeItem('water'); game.inventory[1] = game.makeItem('glock'); F.pg.survivorHud.draw(); });
  await key('Digit1');
  const opened = await g.page.evaluate(() => ({ slot: F.pg.game.menuSlot, shown: !document.getElementById('slotMenu').hidden, use: document.querySelector('#slotMenu button span').textContent }));
  check('a slot key opens its menu with the item\'s verb', opened.slot === 0 && opened.shown && opened.use === 'Drink', JSON.stringify(opened));
  await key('Digit2');
  const dropped = await g.page.evaluate(() => ({ slot: F.pg.game.inventory[0], open: F.pg.game.menuSlot, shown: !document.getElementById('slotMenu').hidden }));
  check('key 2 drops the item and closes the menu', dropped.slot === null && dropped.open === -1 && !dropped.shown, JSON.stringify(dropped));
  // the gun: equipped through the menu (key 1), then dropped by tapping the slot and the Drop button
  await key('Digit2'); await key('Digit1');
  await g.page.waitForTimeout(500);
  const equipped = await g.page.evaluate(() => F.pg.game.weapon === F.pg.game.inventory[1]);
  await g.page.evaluate(() => document.querySelectorAll('#slots button')[1].click());
  const holster = await g.page.evaluate(() => document.querySelector('#slotMenu button span').textContent);
  await g.page.evaluate(() => document.querySelectorAll('#slotMenu button')[1].click());
  const gone = await g.page.evaluate(() => ({ slot: F.pg.game.inventory[1], weapon: F.pg.game.weapon }));
  check('key 1 uses (equips the gun); tapping the slot and Drop removes it from hand and inventory',
    equipped && holster === 'Holster' && gone.slot === null && gone.weapon === null, `equipped ${equipped}, menu verb "${holster}", after drop ${JSON.stringify(gone)}`);
  await g.page.evaluate(() => { const game = F.pg.game; game.inventory[0] = game.makeItem('water'); F.pg.survivorHud.draw(); });
  await key('Digit1'); await key('Digit3');
  const closed = await g.page.evaluate(() => ({ open: F.pg.game.menuSlot, kept: F.pg.game.inventory[0] !== null, shown: !document.getElementById('slotMenu').hidden }));
  check('key 3 closes the menu and keeps the item', closed.open === -1 && closed.kept && !closed.shown, JSON.stringify(closed));
});

await section('gun rounds merge', async () => {
  const r = await g.page.evaluate(() => {
    const game = F.pg.game, ground = F.pg.groundItems, gun = F.cfg.WEAPONS[F.cfg.RULE_PEOPLE.weapon];
    const wasOn = game.on;
    game.on = true;   // guns drop only in Survivor
    game.inventory.fill(null);
    ground.clear();
    const carried = game.inventory[0] = game.makeItem('glock', { mag: 5, reserve: 7 });
    game.inventory[1] = game.makeItem('water'); game.inventory[2] = game.makeItem('water');   // no free slot
    const before = carried.mag + carried.reserve;
    F.E.onCorpse({ gun, position: { x: 0, y: 0, z: 0 } });
    game.pickUp(ground.list[0]);
    const after = carried.mag + carried.reserve, guns = game.inventory.filter(it => it && it.kind === 'glock').length;
    game.inventory.fill(null);
    ground.clear();
    game.on = wasOn;
    return { before, after, guns, mag: carried.mag };
  });
  check('a picked-up gun\'s rounds join the carried gun\'s reserve, even with no free slot', r.after > r.before && r.guns === 1 && r.mag === 5,
    `rounds ${r.before} to ${r.after}, ${r.guns} gun in the inventory, magazine still ${r.mag}`);
});

await section('zombie skin', async () => {
  await g.page.evaluate(async () => {
    F.r = await import('/src/8a-render.js');
    const av = F.E.avatar, z = F.E.animals.find(a => a.alive && a.type === 'human' && !a.zombie && a.gun === null);
    z.turn(); z.foodNeed = 0;   // test setup: a person turned directly
    F.cur = { z };
  });
  // polled from here every 2 s until WAIT_LIMIT_MS: the zombie is held 3 m from the player until it is drawn up close
  let r = false;
  for (const end = Date.now() + WAIT_LIMIT_MS; !r && Date.now() < end; await g.page.waitForTimeout(2000)) {
    r = await g.page.evaluate(() => {
      const { z } = F.cur, H = F.r.animalRenderer.human, av = F.E.avatar;
      if (!z.alive) return { died: true };
      const k = H.lookOwner.indexOf(z);
      if (k >= 0) return { drawn: H.look.array[k * 4], want: F.r.zombieSkinRGB(z.look), own: z.look.skinRGB };
      const x = av.position.x + 3, w = av.position.z;
      z.position.x = x; z.position.z = w; z.freeX = x; z.freeZ = w; z._fx = x; z._fz = w;
      return false;
    });
  }
  if (!r) throw new Error('Timeout');
  check('a zombie is drawn with the green-blended skin', !r.died && r.drawn === r.want && r.want !== r.own,
    r.died ? 'it died first' : `drawn ${r.drawn.toString(16)}, own ${r.own.toString(16)}`);
});

await section('aiming at people (Zombies)', async () => {
  // the player may start in a cabin, whose walls hide it from everyone: moved to open, dry ground until unsheltered
  await g.page.evaluate(async () => { F.prov = await import('/src/4-provider.js'); F.col = await import('/src/5-collision.js'); });
  await g.until(() => {
    if (!F.pg.game.sheltered) return true;
    const E = F.E, x = E.minX + Math.random() * (E.maxX - E.minX), z = E.minZ + Math.random() * (E.maxZ - E.minZ);
    if (F.col.isOpen(x, z) && !F.col.occ.blockedAt(x, z) && !F.prov.isWaterAt(x, z)) {
      F.pg.player.pos.set(x, F.prov.surfaceY(x, z) + F.cfg.EYE_HEIGHT, z); F.pg.player.vel.set(0, 0, 0);
    }
    return false;
  });
  // a rule person of each kind put on the crosshair's ray 15 m out, then the game's own aim check run once
  const setup = await g.page.evaluate(() => {
    const av = F.E.avatar, now = F.E.time;
    const rule = F.E.animals.filter(a => a.alive && a.type === 'human' && a.brain === null && !a.zombie && a.gun !== null && a.foe === null);
    const out = {};
    for (const armed of [true, false]) {
      const p = rule[armed ? 0 : 1];
      if (!armed) p.gun = null;   // every rule person is armed now, so the unarmed case is set up by taking one gun away
      const yaw = Math.random() * Math.PI * 2, x = av.position.x + Math.sin(yaw) * 15, z = av.position.z + Math.cos(yaw) * 15;
      p.position.x = x; p.position.z = z; p.freeX = x; p.freeZ = z; p._fx = x; p._fz = z;
      p.aimedAtBy(av, now);   // what aimAtPeople calls when the ray finds p
      out[armed ? 'armed' : 'unarmed'] = { foe: p.foe === av, avoid: p.avoidPlayerUntil > now };
      F.cur[armed ? 'armed' : 'unarmed'] = p;
    }
    F.cur.n0 = F.shots.length;
    return out;
  });
  check('aimed at, an armed rule person makes the player its foe; an unarmed one a threat', setup.armed?.foe && setup.unarmed?.avoid, JSON.stringify(setup));
  const r = await g.until(() => {
    const u = F.cur.unarmed, s = F.cur.armed, av = F.E.avatar;
    if (u.priority === 'predator' && Math.hypot(u.targets.predator.x - av.position.x, u.targets.predator.z - av.position.z) < 2) F.cur.fled = true;
    if (F.shots.slice(F.cur.n0).some(h => h.shooter === s && h.body === av)) F.cur.shot = true;
    return F.cur.fled && (F.cur.shot || s.lastShotAt > 0) ? { fled: true, shotHit: !!F.cur.shot, fired: s.lastShotAt > 0 } : false;
  });
  check('the unarmed one flees the player, the armed one fires at the player', r.fled && r.fired, JSON.stringify(r));
});

await section('outbreak share', async () => {
  const r = await g.page.evaluate(() => {
    const count = () => F.E.animals.filter(a => a.type === 'human' && a.zombie).length, before = count();
    const want = F.E.animals.filter(a => a.seedZombie && !a.zombie).length;   // the zombie slice (none rolled with Zombies off)
    F.E.startOutbreak();   // Zombies mode's start, run directly on this world
    return { z: count() - before, want };
  });
  check('the zombie slice turns at the start', r.z === r.want, `${r.z} zombies, ${r.want} expected`);
});

await section('death fall', async () => {
  // the Collision mode at load is Ragdoll: the body goes down for good at death
  const r = await g.page.evaluate(() => {
    const game = F.pg.game, av = F.E.avatar;
    game.die('fall');
    return { deathFall: game.deathFall, ragdolls: F.E.ragdolls, down: av.isDown(F.E.time), forever: av.downUntil === Infinity };
  });
  check('the player goes down for good at death (Ragdoll mode)', r.deathFall && r.ragdolls && r.down && r.forever, JSON.stringify(r));
});

check('no script errors', g.errors.length === 0, g.errors.join(' | ') || 'none');
await g.close();

// a second load: Observer, every person brained, none armed, no zombies
const g2 = await openGame({ rootDir, threeDir });
await section('Observer defaults', async () => {
  const r = await g2.page.evaluate(async () => {
    const E = (await import('/src/7b-sim.js')).ecosystem, people = E.animals.filter(a => a.type === 'human');
    return { people: people.length, brainless: people.filter(a => a.brain === null).length, armed: people.filter(a => a.gun !== null).length };
  });
  check('Observer starts with every person brained, none armed', r.people > 0 && r.brainless === 0 && r.armed === 0, `${r.brainless} brainless, ${r.armed} armed of ${r.people}`);
});
check('no script errors (second load)', g2.errors.length === 0, g2.errors.join(' | ') || 'none');
await g2.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n# ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
