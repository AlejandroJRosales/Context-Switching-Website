// PACK MAPS. Rewrites raw Overpass JSON city files (`out geom`) as the small gzipped files the game hosts.
//   node tools/pack-maps.mjs <downloadedDir> <outDir>
// Keeps only what the game reads. See slimElement for the fields and readTags for the tags.
// The osm3s ODbL attribution is always kept, as the map data's licence asks.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert';
import { AREA_KEYS, PLACE_KEYS, PLACE_OF, SMALL_BUILDINGS } from '../src/1-config.js';

const [inDir, outDir] = process.argv.slice(2);
if (!inDir || !outDir) { console.error('usage: node tools/pack-maps.mjs <downloadedDir> <outDir>'); process.exit(2); }

// Every tag name the game reads. Names written in the code (tags.name, tags['roof:shape']) are found by scanning src, so
// a new one is picked up by the next pack. Names looped over come from the config lists the game itself loops over.
function readTags() {
  const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src');
  const code = fs.readdirSync(src).map(f => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
  const written = [...code.matchAll(/\btags(?:\.(\w+)|\['([^']+)'\])/g)].map(m => m[1] ?? m[2]);
  const matched = Object.values(SMALL_BUILDINGS).flatMap(s => Object.keys(s.match));
  return new Set([...written, ...matched, ...PLACE_KEYS, ...AREA_KEYS]);
}
const READ_TAGS = readTags();

// One element with only what featuresFrom reads, or null when none of its tags are read.
function slimElement(el) {
  const tags = Object.fromEntries(Object.entries(el.tags ?? {}).filter(([k]) => READ_TAGS.has(k)));
  if (!Object.keys(tags).length) return null;
  const slim = { type: el.type, tags };
  if (el.type === 'node') return { ...slim, lat: el.lat, lon: el.lon };
  // bounds place an outlined shop, clinic and so on (centreOf); nothing else reads them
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
