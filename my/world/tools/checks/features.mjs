// Usage is in tools/README.md
import { openGame, WAIT_LIMIT_MS } from './lib/game-page.mjs';

const args = process.argv.slice(2);
const rootDir = args[0];
const threeDir = args.includes('--three') ? args[args.indexOf('--three') + 1] : null;

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ': ' + detail : ''}`);
}
// The next test still runs after a timed-out or failed one
async function section(name, fn) {
  console.log(`-- ${name}`);
  try { await fn(); } catch (e) {
    const timedOut = /Timeout/i.test(e.message);
    check(`${name}: ${timedOut ? `timed out after ${WAIT_LIMIT_MS / 60000} min, not finished` : 'stopped by an error'}`, false, timedOut ? '' : e.message.split('\n')[0]);
  }
}

const g = await openGame({ rootDir, threeDir });
await g.page.evaluate(async () => {
  const [{ ecosystem }, cfg, { player }, { playerContact }, { cat, petting }] =
    await Promise.all(['7f-sim', '1-config', '8b-player-state', '8e-player-contact', '8d-cat'].map(name => import(`/src/${name}.js`)));
  window.F = { ecosystem, cfg, player, playerContact, cat, petting };
});

await section('people', async () => {
  const r = await g.page.evaluate(() => {
    const people = F.ecosystem.animals.filter(a => a.type === 'human');
    return { people: people.length, brained: people.filter(a => a.brain !== null).length };
  });
  check('every person has a brain', r.people > 0 && r.brained === r.people, `${r.brained} brained of ${r.people}`);
});

await section('punch', async () => {
  const r = await g.page.evaluate(() => {
    const { ecosystem, player, playerContact } = F, deer = ecosystem.animals.find(a => a.alive && a.type === 'deer');
    const query = ecosystem.animalGrid.queryInto;
    // The deer is put in front of the fists, and the search is answered with it alone
    ecosystem.animalGrid.queryInto = (out) => { out[0] = deer; return 1; };
    playerContact.placeAvatar();
    playerContact.sheltered = false;
    deer.position.set(player.pos.x - Math.sin(player.heading) * 0.8, playerContact.avatar.position.y, player.pos.z - Math.cos(player.heading) * 0.8);
    const punchWith = on => {
      playerContact.animalDamage = on;
      playerContact.avatar.nextAttackAt = 0;
      const before = deer.health;
      playerContact.punch();
      return before - deer.health;
    };
    const off = punchWith(false), on = punchWith(true);
    playerContact.animalDamage = false;
    ecosystem.animalGrid.queryInto = query;
    return { off, on };
  });
  check('a punch hurts only with Animal damage on', r.off === 0 && r.on > 0, JSON.stringify(r));
});

await section('petting', async () => {
  const r = await g.page.evaluate(() => {
    const { player, playerContact, cat, petting, cfg } = F;
    const feet = player.pos.y - cfg.EYE_HEIGHT;
    cat.position.set(player.pos.x + 50, feet, player.pos.z);
    const far = playerContact.canPet();
    cat.position.set(player.pos.x + 0.5, feet, player.pos.z);
    const near = playerContact.canPet();
    playerContact.pet();
    return { far, near, petting: petting.on };
  });
  check('the cat can be petted only in reach', !r.far && r.near && r.petting, JSON.stringify(r));
});

check('no script errors', g.errors.length === 0, g.errors.join(' | ') || 'none');
await g.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n# ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
