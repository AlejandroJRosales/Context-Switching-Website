// The OSM ODbL attribution always stays, as the map data's licence asks
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert';
import { AREA_KEYS, PLACE_KEYS, PLACE_OF } from '../src/1-config.js';
import { SMALL_BUILDINGS } from '../src/1c-small-buildings.js';

const [inDir, outDir] = process.argv.slice(2);
if (!inDir || !outDir) { console.error('usage: node tools/pack-maps.mjs <downloadedDir> <outDir>'); process.exit(2); }

// Names are found by scanning src, so a tag the code starts reading is picked up by the next pack
function readTags() {
  const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src');
  const code = fs.readdirSync(src).map(f => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
  const written = [...code.matchAll(/\btags(?:\.(\w+)|\['([^']+)'\])/g)].map(m => m[1] ?? m[2]);
  const matched = Object.values(SMALL_BUILDINGS).flatMap(s => Object.keys(s.match));
  return new Set([...written, ...matched, ...PLACE_KEYS, ...AREA_KEYS]);
}
const READ_TAGS = readTags();

// Null when none of its tags are read
function slimElement(el) {
  const tags = Object.fromEntries(Object.entries(el.tags ?? {}).filter(([k]) => READ_TAGS.has(k)));
  if (!Object.keys(tags).length) return null;
  const slim = { type: el.type, tags };
  if (el.type === 'node') return { ...slim, lat: el.lat, lon: el.lon };
  // Bounds place an outlined shop or clinic (centreOf), and nothing else reads them
  if (PLACE_KEYS.some(k => PLACE_OF[`${k}=${tags[k]}`])) slim.bounds = el.bounds;
  if (el.geometry) slim.geometry = el.geometry;
  if (el.members) {
    slim.members = el.members.filter(m => m.geometry && (m.role === 'outer' || m.role === 'inner'))
      .map(({ role, geometry }) => ({ role, geometry }));
  }
  return slim;
}

fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(inDir).filter(f => f.endsWith('.json'))) {
  const raw = fs.readFileSync(path.join(inDir, f));
  const json = JSON.parse(raw);
  assert(Array.isArray(json.elements), `${f}: not Overpass JSON (no elements array)`);
  const text = JSON.stringify({ osm3s: json.osm3s, elements: json.elements.map(slimElement).filter(Boolean) });
  const packed = zlib.gzipSync(text, { level: 9 });
  fs.writeFileSync(path.join(outDir, `${f}.gz`), packed);
  console.log(`${f}: ${raw.length} -> ${text.length} bytes of JSON, ${packed.length} gzipped ` +
    `(${(100 * (1 - packed.length / raw.length)).toFixed(1)}% smaller)`);
}
