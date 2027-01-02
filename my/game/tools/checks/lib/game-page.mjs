import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fixRandomAndClock, holdFrames, heightTile } from './fixed-run.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png' };
const THREE_URL = 'https://unpkg.com/three@0.160.0/';
const HEIGHT_TILE = /\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/;
const SETTLE_MS = 3000;   // as smoke.mjs's --fast waits
export const WAIT_LIMIT_MS = 180000;   // past it the test is reported as timed out
const POLL_MS = 500;

// `mode` is a card's data-play, `switches` the world switches by name, and `fixedRun` makes runs repeatable and offline
export async function openGame({ rootDir, pagePath = 'index.html', threeDir = null, low = true, mode = 'observer', switches = {}, size = 'small', city = false, fixedRun = false }) {
  const server = http.createServer((req, res) => {
    const file = path.join(path.resolve(rootDir), decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(path.resolve(rootDir)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 480, height: 300 } });
  if (low) await page.addInitScript(() => { try { localStorage.setItem('graphics', 'low'); } catch (e) { } });
  if (fixedRun) {
    await page.addInitScript(fixRandomAndClock);
    await page.addInitScript(holdFrames);
    await page.route(url => url.hostname !== '127.0.0.1', route => {
      const tile = new URL(route.request().url()).pathname.match(HEIGHT_TILE);
      if (!tile) return route.abort();
      route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: heightTile(...tile.slice(1).map(Number)) });
    });
  }
  const errors = [];
  let crashed = null;
  const crash = new Promise(r => { crashed = r; });
  page.on('crash', () => { errors.push('renderer process crashed'); crashed(); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (threeDir) await page.route(THREE_URL + '**', route => {
    const file = path.join(threeDir, route.request().url().slice(THREE_URL.length));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404 });
    route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(file) });
  });
  await page.goto(base + pagePath);
  if (!fixedRun) await page.waitForTimeout(SETTLE_MS);
  await page.evaluate(({ mode, switches, size, city }) => {
    window.reseed?.();
    // The mode card goes first, since it sets the people and armed share
    document.querySelector(`#modecards [data-play="${mode}"]`).click();
    for (const [opt, on] of Object.entries(switches)) {
      const el = document.querySelector(`#worldoptions .switch[data-opt="${opt}"]`);
      if (el.classList.contains('on') !== on) el.click();
    }
    document.querySelector(`.sizebtn[data-size="${size}"]`).click();
    const citySwitch = document.querySelector('#worldoptions .switch[data-opt="city"]');
    if (citySwitch.classList.contains('on') !== city) citySwitch.click();
    document.getElementById('go').click();
  }, { mode, switches, size, city });
  await page.waitForFunction(() => { const c = document.getElementById('choose'); return c && c.offsetParent !== null; }, null, { timeout: 0 });
  const loadText = await page.evaluate(() => document.getElementById('steps').textContent);
  await page.evaluate(() => document.getElementById('chooseGo').click());
  if (fixedRun) {
    // Go finishes over several tasks that draw random numbers on no fixed schedule, so the seed restarts after them
    await page.waitForFunction(() => document.getElementById('panel').classList.contains('hidden'));
    await page.evaluate(() => window.reseed());
  } else await page.waitForTimeout(SETTLE_MS);
  // Polled from here, since waitForFunction's own timeout missed on the slow page
  const until = async (fn, arg) => {
    const end = Date.now() + WAIT_LIMIT_MS;
    let crashed = false;
    crash.then(() => { crashed = true; });
    for (; ;) {
      if (crashed) throw new Error('renderer process crashed');
      const v = await page.evaluate(fn, arg);
      if (v) return v;
      if (Date.now() > end) throw new Error(`Timeout ${WAIT_LIMIT_MS} ms exceeded`);
      await page.waitForTimeout(POLL_MS);
    }
  };
  const close = async () => { await browser.close(); server.close(); };
  return { page, errors, loadText, until, close };
}
