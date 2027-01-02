// Downloads and reads what a real place is built from, its OpenStreetMap data and its measured heights
import {
  PLACE_KEYS, PLACE_OF, NOMINATIM_URL, OVERPASS_TIMEOUT_MS, OVERPASS_MIRRORS, OVERPASS_HEDGE_MS, OVERPASS_MAX_PARALLEL,
  OVERPASS_QUERY_TIMEOUT, LANDUSE_RE, LEISURE_RE, BARRIER_RE, PLACE_RE, CITY_FILES, CITY_FILE_DIR, METERS_PER_LVL,
  SMALL_BUILDING_M2, SMALL_BUILDING_LEVELS, DEFAULT_LEVELS, AREA_KEYS, AREA_COLOR, TREE_ROW_SPACING, ROAD_WIDTH,
  BARRIER, WATERWAY_WIDTH, TERRAIN_MAX_Z, TERRAIN_MIN_Z, TERRAIN_MAX_TILES, TERRAIN_TILE_PX, TERRAIN_TIMEOUT_MS,
  TERRAIN_URL, ELEV_MARGIN, ELEV_STEP, SPIKE_HALF_WIDTH_M, SPIKE_SLOPE, SPIKE_FILL_M, SPIKE_FILL_SWEEPS
} from './1-config.js';
import {
  ringArea, pointInRing, tools
} from './2-core.js';

const M_PER_DEG_LAT = 110540;
function metersPerDegLon(lat) { return 111320 * Math.cos(lat * Math.PI / 180); }

function placeKindOf(tags) {
  for (const key of PLACE_KEYS) {
    const kind = tags[key] && PLACE_OF[`${key}=${tags[key]}`];
    if (kind) return kind;
  }
  return null;
}

export async function geocode(query) {
  const url = `${NOMINATIM_URL}?q=${encodeURIComponent(query)}&format=json&limit=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocoder returned ${res.status}.`);
  const hits = await res.json();
  if (!hits.length) throw new Error('No match for that address.');
  return {
    lat: parseFloat(hits[0].lat),
    lon: parseFloat(hits[0].lon),
    label: hits[0].display_name
  };
}

// `fatal` ends the search, and `cancel` aborts it when another mirror won
async function overpassTry(url, query, cancel) {
  const host = new URL(url).hostname;
  const ctrl = new AbortController();
  if (cancel) cancel.addEventListener('abort', () => ctrl.abort(), { once: true });
  const timer = setTimeout(() => ctrl.abort(), OVERPASS_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      signal: ctrl.signal
    });
    if (res.status === 400) {
      throw Object.assign(new Error('Overpass rejected the query.'), { fatal: true });
    }
    if (!res.ok) throw new Error(`${host} returned ${res.status}`);
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError') {
      if (cancel && cancel.aborted) throw new Error(`${host} cancelled`);
      throw new Error(`${host} timed out`);
    }
    if (err instanceof TypeError) throw new Error(`${host} unreachable`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// A slow mirror gets the next one asked alongside it, and the first answer wins
function overpassHedged(q, radius, onNote, prevErr) {
  return new Promise((resolve, reject) => {
    const cancel = new AbortController();
    const hosts = OVERPASS_MIRRORS.map(u => new URL(u).hostname);
    let next = 0, running = 0, settled = false, lastErr = prevErr, hedge = 0;
    const slow = [];
    const end = () => { settled = true; clearTimeout(hedge); cancel.abort(); };

    const launch = why => {
      if (settled || next >= OVERPASS_MIRRORS.length) return;
      const k = next++;
      const host = hosts[k];
      if (why === 'hedge') onNote(`${slow.join(' and ')} has not answered in ${OVERPASS_HEDGE_MS / 1000} s. ` +
        `Also asking ${host} within ${radius} m\u2026`, false);
      else onNote(lastErr
        ? `${lastErr.message}. Trying ${host} within ${radius} m\u2026`
        : `Asking ${host} for everything within ${radius} m\u2026`, !!lastErr);
      running++;
      slow.push(host);
      armHedge();
      overpassTry(OVERPASS_MIRRORS[k], q, cancel.signal).then(json => {
        if (settled) return;
        end();
        resolve(json);
      }, err => {
        running--;
        slow.splice(slow.indexOf(host), 1);
        if (settled) return;
        if (err.fatal) { end(); reject(err); return; }
        lastErr = err;
        if (next < OVERPASS_MIRRORS.length && running < OVERPASS_MAX_PARALLEL) launch('failed');
        else if (running === 0) { end(); reject(lastErr); }
      });
    };

    const armHedge = () => {
      clearTimeout(hedge);
      if (next >= OVERPASS_MIRRORS.length) return;
      hedge = setTimeout(() => {
        if (running < OVERPASS_MAX_PARALLEL) launch('hedge');
      }, OVERPASS_HEDGE_MS);
    };

    launch('first');
  });
}

// Shrinking the radius covers 429 and 504 answers
export async function fetchBuildings(lat, lon, ladder, onNote) {
  let lastErr = null;

  for (const radius of ladder) {
    const dLat = radius / M_PER_DEG_LAT;
    const dLon = radius / metersPerDegLon(lat);
    const bbox = [lat - dLat, lon - dLon, lat + dLat, lon + dLon]
      .map(v => v.toFixed(6)).join(',');

    // `out geom` inlines coordinates, so one trip fetches every layer
    const q = `[out:json][timeout:${OVERPASS_QUERY_TIMEOUT}];(` +
      `way["building"](${bbox});relation["building"](${bbox});` +
      `way["highway"](${bbox});` +
      `way["natural"="water"](${bbox});relation["natural"="water"](${bbox});` +
      `way["waterway"](${bbox});` +
      `way["landuse"~"^(${LANDUSE_RE})$"](${bbox});relation["landuse"~"^(${LANDUSE_RE})$"](${bbox});` +
      `way["leisure"~"^(${LEISURE_RE})$"](${bbox});relation["leisure"~"^(${LEISURE_RE})$"](${bbox});` +
      `way["natural"="wetland"](${bbox});way["natural"="scrub"](${bbox});way["natural"="sand"](${bbox});` +
      `way["natural"="tree_row"](${bbox});` +
      `way["barrier"~"^(${BARRIER_RE})$"](${bbox});` +
      `node["natural"="tree"](${bbox});` +
      `node["amenity"](${bbox});node["shop"](${bbox});node["healthcare"](${bbox});` +
      PLACE_KEYS.map(k => `way["${k}"~"^(${PLACE_RE[k]})$"](${bbox});` +
        `relation["${k}"~"^(${PLACE_RE[k]})$"](${bbox});`).join('') +
      `node["highway"="street_lamp"](${bbox});` +
      `node["emergency"="fire_hydrant"](${bbox});` +
      `node["entrance"](${bbox});` +
      `);out geom;`;

    try {
      // Not kept, since a dense response runs to hundreds of MB
      const json = await overpassHedged(q, radius, onNote, lastErr);
      return { json, radius };
    } catch (err) {
      if (err.fatal) throw err;
      lastErr = err;
    }
  }

  const min = ladder[ladder.length - 1];
  throw new Error(
    `Every mirror failed, down to a ${min} m radius. Last: ${lastErr.message}.`
  );
}

// Matches the label too, because the address box shows it after a load
export function cityFileFor(query) {
  const q = query.trim().toLowerCase();
  for (const [pick, entry] of Object.entries(CITY_FILES)) {
    if (pick.toLowerCase() === q || entry.label.toLowerCase() === q) return entry;
    if (entry.aliases && entry.aliases.some(a => a.toLowerCase() === q)) return entry;
  }
  return null;
}

// Some hosts have the browser unzip .gz files, so the first bytes decide, not the file name
function gunzipped(buffer) {
  const [first, second] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  const isGzip = first === 0x1f && second === 0x8b;   // false when the browser already unzipped it
  return new Response(isGzip ? new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip')) : buffer);
}

// A host's "not found" page also counts as missing
export async function fetchCityFile(file) {
  try {
    const res = await fetch(CITY_FILE_DIR + file);
    if (!res.ok) return null;
    const json = await gunzipped(await res.arrayBuffer()).json();
    return json && Array.isArray(json.elements) ? json : null;
  } catch (err) {
    return null;
  }
}

// Accepts "24", "24 m", "78'", "7'4\"" and "23.5 metres"
export function parseLength(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  const imp = s.match(/^([\d.]+)\s*(?:'|ft|feet)\s*(?:([\d.]+)\s*(?:"|''|in|inch(?:es)?)\s*)?$/i);
  if (imp) {
    const v = parseFloat(imp[1]) * 0.3048 + (imp[2] ? parseFloat(imp[2]) * 0.0254 : 0);
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  const m = s.match(/^([\d.]+)/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

// The roof alone, or 0 where neither its height nor its levels are mapped
export function mappedRoofHeightOf(tags) {
  return parseLength(tags['roof:height']) ?? (parseLength(tags['roof:levels']) ?? 0) * METERS_PER_LVL;
}
export function mappedHeightOf(tags) {
  // Ground to top already, so they win, and est_height beats a levels guess
  const direct = parseLength(tags.height)
    ?? parseLength(tags['building:height'])
    ?? parseLength(tags.est_height);
  if (direct) return direct;
  const lv = parseLength(tags['building:levels']);
  if (lv) {
    // OSM roof height and levels cover the roof alone, so they stack on the walls
    return lv * METERS_PER_LVL + mappedRoofHeightOf(tags);
  }
  return null;
}

export function heightOf(tags, area) {
  const guessedLevels = area < SMALL_BUILDING_M2 ? SMALL_BUILDING_LEVELS : DEFAULT_LEVELS;
  return mappedHeightOf(tags) ?? guessedLevels * METERS_PER_LVL;
}

export function minHeightOf(tags) {
  return parseLength(tags.min_height) ?? (parseLength(tags['building:min_level']) ?? 0) * METERS_PER_LVL;
}

// Metres, with y up and -z north
export function makeProjector(lat0, lon0) {
  const metersPerLon = metersPerDegLon(lat0);
  return (lat, lon) => [(lon - lon0) * metersPerLon, -(lat - lat0) * M_PER_DEG_LAT];
}

function geometriesOf(el) {
  if (el.type === 'way' && el.geometry) return [el.geometry];
  if (el.type === 'relation' && el.members) {
    return el.members.filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry);
  }
  return [];
}

function closedGeom(g) {
  if (!g || g.length < 4) return false;
  const a = g[0], b = g[g.length - 1];
  return Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lon - b.lon) < 1e-9;
}

// Inner ways split over several members are skipped
function buildingPolysOf(el, project) {
  const polys = geometriesOf(el)
    .map(g => ({ pts: cleanPts(g, project, true), holes: [] }))
    .filter(p => p.pts.length >= 3);
  if (el.type === 'relation' && el.members) {
    for (const m of el.members) {
      if (m.role !== 'inner' || !closedGeom(m.geometry)) continue;
      const h = cleanPts(m.geometry, project, true);
      if (h.length < 3) continue;
      const host = polys.find(p => pointInRing(p.pts, h[0][0], h[0][1]));
      if (host) host.holes.push(h);
    }
  }
  for (const p of polys) if (!p.holes.length) delete p.holes;
  return polys;
}

function cleanPts(geom, project, closed) {
  const p = [];
  for (const n of geom) {
    const q = project(n.lat, n.lon);
    const last = p[p.length - 1];
    if (!last || Math.abs(last[0] - q[0]) > 1e-4 || Math.abs(last[1] - q[1]) > 1e-4) p.push(q);
  }
  if (closed && p.length > 2) {
    const a = p[0], b = p[p.length - 1];
    if (Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4) p.pop();
  }
  return p;
}

function areaKindOf(tags) {
  for (const key of AREA_KEYS) {
    const v = tags[key];
    if (v && AREA_COLOR[v] != null) return v;
  }
  return null;
}

function addNode(features, el, tags, project) {
  const [x, z] = project(el.lat, el.lon);
  if (tags.entrance) features.entrances.push({ x, z, main: tags.entrance === 'main' });
  if (tags.natural === 'tree') { features.trees.push({ x, z, tags }); return; }
  if (tags.highway === 'street_lamp') { features.props.push({ x, z, kind: 'lamp' }); return; }
  if (tags.emergency === 'fire_hydrant') { features.props.push({ x, z, kind: 'hydrant' }); return; }
  if (tags.amenity === 'bench') { features.props.push({ x, z, kind: 'bench' }); return; }
  if (!tags.amenity && !tags.shop && !tags.healthcare) return;
  const label = signLabel(tags);
  if (label) features.pois.push({ x, z, label });
  const kind = placeKindOf(tags);
  if (kind) features.places.push({ x, z, kind, name: label });
}

// A bare campus with no building gets a POI sign
function addOutlinedPlace(features, el, tags, project) {
  const kind = placeKindOf(tags);
  const center = kind && centreOf(el, project);
  if (!center) return;
  const [x, z] = center, label = signLabel(tags);
  features.places.push({ x, z, kind, name: label });
  if (!tags.building && label) features.pois.push({ x, z, label });
}

function roadFrom(pts, tags) {
  return {
    pts, kind: tags.highway, width: parseLength(tags.width),
    oneway: tags.oneway === 'yes' || tags.oneway === '1' || tags.oneway === '-1' || tags.oneway === 'true' ||
      tags.junction === 'roundabout',
    lanes: parseInt(tags.lanes, 10) || null
  };
}

function treesAlong(pts, tags) {
  const trees = [];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const segment = Math.hypot(x1 - x0, z1 - z0);
    if (segment < 1e-3) continue;
    for (let d = TREE_ROW_SPACING - carry; d < segment; d += TREE_ROW_SPACING) {
      const share = d / segment;
      trees.push({ x: x0 + (x1 - x0) * share, z: z0 + (z1 - z0) * share, tags });
    }
    carry = (carry + segment) % TREE_ROW_SPACING;
  }
  return trees;
}

// False for a way with no line tag that the game draws
function addLine(features, el, tags, project) {
  const isRoad = tags.highway && ROAD_WIDTH[tags.highway], isBarrier = tags.barrier && BARRIER[tags.barrier];
  const isTreeRow = tags.natural === 'tree_row', isWaterway = tags.waterway && WATERWAY_WIDTH[tags.waterway];
  if (!isRoad && !isBarrier && !isTreeRow && !isWaterway) return false;
  const pts = cleanPts(el.geometry || [], project, false);
  if (pts.length < 2) return true;
  // The first match wins, so a way tagged as two kinds is drawn once
  if (isRoad) features.roads.push(roadFrom(pts, tags));
  else if (isBarrier) features.barriers.push({ pts, kind: tags.barrier, height: parseLength(tags.height) });
  else if (isTreeRow) for (const tree of treesAlong(pts, tags)) features.trees.push(tree);
  else features.waterways.push({ pts, width: parseLength(tags.width) ?? WATERWAY_WIDTH[tags.waterway] });
  return true;
}

function addBuilding(features, el, tags, project) {
  for (const { pts, holes } of buildingPolysOf(el, project)) features.buildings.push(holes ? { pts, holes, tags } : { pts, tags });
}

function addAreas(features, el, tags, project) {
  const kind = areaKindOf(tags);
  if (!kind) return;
  for (const geometry of geometriesOf(el)) {
    const pts = cleanPts(geometry, project, true);
    if (pts.length >= 3) features.areas.push({ pts, kind });
  }
}

export function featuresFrom(json, project) {
  const features = {
    buildings: [], roads: [], areas: [], waterways: [],
    trees: [], barriers: [], pois: [], props: [], entrances: [], places: []
  };

  for (const el of json.elements || []) {
    const tags = el.tags || {};
    if (el.type === 'node') { addNode(features, el, tags, project); continue; }
    addOutlinedPlace(features, el, tags, project);
    if (tags.building) addBuilding(features, el, tags, project);
    else if (!addLine(features, el, tags, project)) addAreas(features, el, tags, project);
  }

  // Big areas first, so a pitch inside a park stays on top
  features.areas.sort((a, b) => Math.abs(ringArea(b.pts)) - Math.abs(ringArea(a.pts)));
  return features;
}

function centreOf(el, project) {
  const b = el.bounds;
  if (b) return project((b.minlat + b.maxlat) / 2, (b.minlon + b.maxlon) / 2);
  const g = el.geometry;
  if (g && g.length) {
    let lat = 0, lon = 0;
    for (const p of g) { lat += p.lat; lon += p.lon; }
    return project(lat / g.length, lon / g.length);
  }
  return null;
}

function prettify(v) {
  return String(v).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
}

export function signLabel(tags) {
  if (tags.name) return tags.name;
  if (tags.brand) return tags.brand;
  if (tags.operator) return tags.operator;
  if (tags.shop && tags.shop !== 'yes') return prettify(tags.shop);
  if (tags.amenity && tags.amenity !== 'yes') return prettify(tags.amenity);
  return null;
}

// Zooms out until the area fits in TERRAIN_MAX_TILES, or gives null
function tilesCovering(lat, lon, dLat, dLon) {
  for (let z = TERRAIN_MAX_Z; z >= TERRAIN_MIN_Z; z--) {
    const northWest = tileOf(lat + dLat, lon - dLon, z), southEast = tileOf(lat - dLat, lon + dLon, z);
    const x0 = Math.floor(northWest.x), y0 = Math.floor(northWest.y);
    const cols = Math.floor(southEast.x) - x0 + 1, rows = Math.floor(southEast.y) - y0 + 1;
    if (cols * rows <= TERRAIN_MAX_TILES) return { z, x0, y0, cols, rows };
  }
  return null;
}

// Terrarium encodes metres as R * 256 + G + B / 256 - 32768
function copyTileHeights(pixels, heights, left, top, width) {
  for (let y = 0; y < TERRAIN_TILE_PX; y++) {
    for (let x = 0, k = y * TERRAIN_TILE_PX * 4, i = (top + y) * width + left; x < TERRAIN_TILE_PX; x++, k += 4, i++) {
      heights[i] = pixels[k] * 256 + pixels[k + 1] + pixels[k + 2] / 256 - 32768;
    }
  }
}

// Null unless every tile arrives
async function downloadHeights({ z, x0, y0, cols, rows }, onNote) {
  const size = TERRAIN_TILE_PX, width = cols * size, total = cols * rows;
  const heights = new Float32Array(width * rows * size);
  let got = 0;
  onNote(`Downloading ${total} height tiles at zoom ${z}\u2026`);
  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), TERRAIN_TIMEOUT_MS);
  const jobs = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const name = `${z}/${x0 + col}/${y0 + row}`;
      jobs.push(fetchTile(`${TERRAIN_URL}/${name}.png`, cancel.signal).then(img => {
        if (!img) return;
        if (img.width !== size || img.height !== size) {
          console.warn(`Height tile ${name} is ${img.width}x${img.height}, expected ${size}x${size}.`);
          return;
        }
        copyTileHeights(img.data, heights, col * size, row * size, width);
        got++;
        onNote(`Downloaded ${got} of ${total} height tiles at zoom ${z}\u2026`);
      }));
    }
  }
  await Promise.all(jobs);
  clearTimeout(timer);
  if (got < total) { onNote(`Only ${got} of ${total} height tiles arrived.`); return null; }
  return heights;
}

// Sea level is the floor, so harbours stay at the waterline
function heightAtPixel(heights, width, height, fx, fy) {
  fx = tools.clamp(fx, 0, width - 1.001);
  fy = tools.clamp(fy, 0, height - 1.001);
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * width + i;
  const a = heights[k] + (heights[k + 1] - heights[k]) * tx;
  const b = heights[k + width] + (heights[k + width + 1] - heights[k + width]) * tx;
  return Math.max(0, a + (b - a) * ty);
}

function measureFromMiddle(data, n) {
  const middle = (n - 1) >> 1;
  const origin = data[middle * n + middle];
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const h = data[i] - origin;
    data[i] = h;
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { min, max };
}

// Decoded without a canvas, so fingerprinting protection (Brave) cannot add noise to the heights
export async function fetchTerrain(lat, lon, radius, onNote = () => { }) {
  const half = radius + ELEV_MARGIN, metersPerLon = metersPerDegLon(lat);
  const tiles = tilesCovering(lat, lon, half / M_PER_DEG_LAT, half / metersPerLon);
  if (!tiles) { onNote('The area needs too many tiles.'); return null; }
  const heights = await downloadHeights(tiles, onNote);
  if (!heights) return null;

  const { z, x0, y0, cols, rows } = tiles, width = cols * TERRAIN_TILE_PX, height = rows * TERRAIN_TILE_PX;
  const step = ELEV_STEP;
  const n = Math.ceil(2 * half / step) + 1;
  const data = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const rowLat = lat - (-half + j * step) / M_PER_DEG_LAT;
    for (let i = 0; i < n; i++) {
      const at = tileOf(rowLat, lon + (-half + i * step) / metersPerLon, z);
      data[j * n + i] = heightAtPixel(heights, width, height, (at.x - x0) * TERRAIN_TILE_PX - 0.5, (at.y - y0) * TERRAIN_TILE_PX - 0.5);
    }
  }
  removeSpikes(data, n, step);

  // Measured after the cleanup, so a spike at the start point cannot sink the whole city
  const { min, max } = measureFromMiddle(data, n);
  return { half: (n - 1) * step / 2, step, n, data, min, max, z, tiles: cols * rows };
}

function squareFilter(src, n, reach, pick) {
  const alongRows = new Float32Array(src.length), out = new Float32Array(src.length);
  const pass = (from, to, stride, lineStride) => {
    for (let line = 0; line < n; line++) {
      for (let i = 0; i < n; i++) {
        const first = Math.max(0, i - reach), last = Math.min(n - 1, i + reach);
        let best = from[line * lineStride + first * stride];
        for (let q = first + 1; q <= last; q++) best = pick(best, from[line * lineStride + q * stride]);
        to[line * lineStride + i * stride] = best;
      }
    }
  };
  pass(src, alongRows, 1, n);
  pass(alongRows, out, n, 1);
  return out;
}

// The height tiles hold false towers and walls
function removeSpikes(data, n, step) {
  // Each width is judged alone, since a wider real feature may stand higher
  const isSpike = new Uint8Array(data.length);
  for (let reach = 1; reach * step <= SPIKE_HALF_WIDTH_M; reach++) {
    const ground = squareFilter(squareFilter(data, n, reach, Math.min), n, reach, Math.max);
    const tooHigh = SPIKE_SLOPE * reach * step;
    for (let k = 0; k < data.length; k++) if (data[k] - ground[k] > tooHigh) isSpike[k] = 1;
  }
  if (!isSpike.includes(1)) return;

  // Resampling leaves a part-height ring around each spike
  const bad = [];
  squareFilter(isSpike, n, 1, Math.max).forEach((marked, k) => { if (marked) bad.push(k); });

  // Repeated averaging lets the fill follow the slope around it
  const low = squareFilter(data, n, Math.floor(SPIKE_HALF_WIDTH_M / step), Math.min);
  for (const k of bad) data[k] = low[k];
  for (let sweep = 0, moved = Infinity; moved > SPIKE_FILL_M && sweep < SPIKE_FILL_SWEEPS; sweep++) {
    moved = 0;
    for (const k of bad) {
      const i = k % n, j = (k - i) / n;
      let sum = 0, count = 0;
      if (i > 0) { sum += data[k - 1]; count++; }
      if (i < n - 1) { sum += data[k + 1]; count++; }
      if (j > 0) { sum += data[k - n]; count++; }
      if (j < n - 1) { sum += data[k + n]; count++; }
      const mean = sum / count;
      moved = Math.max(moved, Math.abs(mean - data[k]));
      data[k] = mean;
    }
  }
}

function tileOf(lat, lon, z) {
  const n = 2 ** z;
  const rad = lat * Math.PI / 180;
  return {
    x: (lon + 180) / 360 * n,
    y: (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n
  };
}

// Never rejects, with null for an HTTP error, a timeout or an unreadable PNG
async function fetchTile(url, signal) {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    return await decodePng(await res.arrayBuffer());
  } catch (err) {
    if (err.name !== 'AbortError') console.warn(`Height tile ${url}: ${err.message}`);
    return null;
  }
}

// Covers only what Terrarium tiles are, 8-bit RGB and RGBA without interlacing
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_BYTES_PER_PIXEL = { 2: 3, 6: 4 };   // by PNG colour type, where 2 is RGB and 6 is RGBA

async function decodePng(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('decodePng: not a PNG');
  }

  let width = 0, height = 0, bpp = 0;
  const idat = [];
  for (let p = PNG_SIGNATURE.length; p + 8 <= bytes.length;) {
    const len = view.getUint32(p), body = p + 8;
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    if (type === 'IHDR') {
      width = view.getUint32(body);
      height = view.getUint32(body + 4);
      const depth = bytes[body + 8], colour = bytes[body + 9], interlace = bytes[body + 12];
      bpp = PNG_BYTES_PER_PIXEL[colour];
      if (depth !== 8 || !bpp || interlace) {
        throw new Error(`decodePng: unsupported PNG (bit depth ${depth}, colour type ${colour}, interlace ${interlace})`);
      }
    } else if (type === 'IDAT') {
      idat.push(bytes.subarray(body, body + len));
    } else if (type === 'IEND') {
      break;
    }
    p = body + len + 4;   // past the body and its CRC
  }

  const stream = new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());

  // Each row is a filter byte, then differences from its left (a), up (b) and up-left (c)
  const stride = width * bpp;
  const data = new Uint8ClampedArray(width * height * 4);
  let prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0, r = 0; y < height; y++, r += stride + 1) {
    const filter = raw[r];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let predict;
      switch (filter) {
        case 0: predict = 0; break;
        case 1: predict = a; break;
        case 2: predict = b; break;
        case 3: predict = (a + b) >> 1; break;
        case 4: {                                       // Paeth takes whichever of a, b, c is closest to a + b - c
          const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
          predict = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default: throw new Error(`decodePng: bad filter ${filter} on row ${y}`);
      }
      cur[x] = (raw[r + 1 + x] + predict) & 255;
    }
    for (let x = 0, s = 0, o = y * width * 4; x < width; x++, s += bpp, o += 4) {
      data[o] = cur[s]; data[o + 1] = cur[s + 1]; data[o + 2] = cur[s + 2];
      data[o + 3] = bpp === 4 ? cur[s + 3] : 255;
    }
    const t = prev; prev = cur; cur = t;
  }
  return { width, height, data };
}
