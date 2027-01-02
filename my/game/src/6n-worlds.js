import * as THREE from 'three';
import {
  roadWidth, PATH_KINDS, NPC_DEER_POPULATION, NPC_PLANT_POPULATION, PLANT_REGROW_P, PLANT_SPOT_TRIES, DEER_GREEN_SHARE,
  DEER_AREAS, WILD_FLOAT_DEPTH, NPC_CITY_PEOPLE_WEIGHT, NPC_WILD_PEOPLE_WEIGHT, NPC_UNIT, CONFIG, CABIN_SIDE_REACH,
  CABIN_SCALE, CABIN_M, WILD_LOOK, MIX_BLEND, MIX_RING_MIN, MIX_RING_MAX, MIX_PARK_SHARE, MIX_SINK, CAR_WID,
  APOCALYPSE, TREE_MODELS, GROUND_PATCH, GROUND_PATCH_MARGIN
} from './1-config.js';
import {
  ringArea, bounds, pointInRing, invalidate, smoothstep, wrapAngle
} from './2-core.js';
import {
  scene, ground, camera
} from './3-gfx.js';
import {
  providers
} from './4-provider.js';
import {
  collision, cover, shellAt, shellFree, isOpen, addSolids, resetObstacles
} from './5-collision.js';
import {
  elevation
} from './6a-heights.js';
import {
  layers, addWildLayer, clearWildLayers
} from './6b-layers.js';
import {
  cityWater, paving
} from './6c-ground-maps.js';
import {
  HeightGrid, boxBlur, groundBake, groundLook, heightMesh, shoreline, coastHeight, wildTerrain
} from './6d-ground-look.js';
import {
  wildWater
} from './6e-wild-water.js';
import {
  shelters, placeCabins
} from './6f-cabins.js';
import {
  poleSolid, pebbles, trees
} from './6g-wild-plants.js';
import {
  roadIndex, nearestRoad
} from './6h-roads.js';
import {
  streets
} from './6k-streets.js';
import {
  buildProps, buildCity
} from './6l-city.js';
import {
  places, placeFoodBoxes, clearFoodBoxes
} from './6m-places.js';

const PATCH = { other: 0, bare: 1, paved: 2 };   // other has a building or water, so it needs the full test

export class CityWorld {
  constructor(features, radius, opts, habitat = null) {
    this.kind = 'city';
    this.features = features;
    this.radius = radius;
    this.opts = opts;
    this.habitat = habitat;
    this.bounds = { minX: -radius, maxX: radius, minZ: -radius, maxZ: radius };
    this.wraps = false;
    this.shadows = true;
    this.companion = false;
    this.rays = 'off';
    this.city = this;
    this.greens = [];
    this.greenTotal = 0;
    this.roadIdx = null;
    this.segs = [];
    this.segTotal = 0;
    this.patches = new Uint8Array(0); this.patchCols = 0; this.patchHalf = 0;
  }

  build() {
    const f = this.features;
    // The base reaches past the radius, where the wilderness world walks on
    const h = elevation.halfFor(this.radius);
    this.buildWaterBed();
    places.build(f);
    this.buildGreens(f.areas);
    this.roadIdx = roadIndex(f.roads);
    this.buildSidewalks(f.roads);
    streets.build(f, h, f.props);
    buildProps(f.props, f.roads);
    placeFoodBoxes(this);
    this.markPatches(h);
  }

  // One small map of what each patch of ground holds, so a step over open ground reads it instead of the building, water and paving maps
  markPatches(h) {
    const n = this.patchCols = Math.ceil(2 * h / GROUND_PATCH);
    this.patchHalf = h;
    this.patches = new Uint8Array(n * n);
    for (let row = 0, k = 0; row < n; row++) {
      for (let column = 0; column < n; column++, k++) {
        const x = column * GROUND_PATCH - h, z = row * GROUND_PATCH - h, e = GROUND_PATCH_MARGIN;
        const box = [x - e, z - e, x + GROUND_PATCH + e, z + GROUND_PATCH + e];
        this.patches[k] = !shellFree(...box) || !cityWater.dryOver(...box) ? PATCH.other : paving.bareOver(...box) ? PATCH.bare : PATCH.paved;
      }
    }
  }

  patchAt(x, z) {
    const column = Math.floor((x + this.patchHalf) / GROUND_PATCH), row = Math.floor((z + this.patchHalf) / GROUND_PATCH);
    return column >= 0 && row >= 0 && column < this.patchCols && row < this.patchCols ? this.patches[row * this.patchCols + column] : PATCH.other;
  }

  teardown() {
    streets.clear();
    cover.clear();
    cityWater.clear();
    places.list.length = 0;
    places.byKind = {};
    clearFoodBoxes();
  }

  // The far ground plane drops under it
  buildWaterBed() {
    const bed = cityWater.bedGeometry();
    if (!bed) return;
    const mesh = new THREE.Mesh(bed.geometry, new THREE.MeshLambertMaterial({ color: cityWater.BED_COLOR }));
    scene.add(mesh);
    layers.push(mesh);
    if (elevation.active) ground.position.y = Math.min(ground.position.y, bed.minY - 0.3);
    invalidate();
  }

  // Bridges are roads stamped dry, so they stay at the surface
  heightAt(x, z) { return this.surfaceAt(x, z) - cityWater.depthAt(x, z); }
  surfaceAt(x, z) { return cityWater.wetAt(x, z) ? elevation.at(x, z) : paving.topAt(x, z); }
  isWater(x, z) { return cityWater.wetAt(x, z); }

  // Water reports its surface with the bed as `dip`, so everyone swims alike
  surface(x, z, out) {
    const patch = this.patchAt(x, z);
    if (patch !== PATCH.other) {
      out.base = patch === PATCH.bare ? elevation.at(x, z) : paving.topAt(x, z);
      out.dip = 0;
      out.float = WILD_FLOAT_DEPTH;
      return;
    }
    const i = shellAt(x, z);
    out.base = i >= 0 && !collision.shells[i].raised ? collision.shells[i].floor : this.surfaceAt(x, z);
    out.dip = i >= 0 ? 0 : -cityWater.depthAt(x, z);
    out.float = WILD_FLOAT_DEPTH;
  }

  waterSources() { return cityWater.locations; }

  population(humans) {
    const o = this.opts;
    return [
      { type: 'plant', count: o.plants ? NPC_PLANT_POPULATION : 0, src: this },
      { type: 'human', count: o.people ? humans : 0, src: this },
      { type: 'deer', count: o.deer ? NPC_DEER_POPULATION : 0, src: this }
    ];
  }

  regrow(w) {
    if (this.opts.plants && Math.random() < PLANT_REGROW_P) w.spawnPlant(this);
  }

  // The engine checks isOpen and spacing, so these are only candidates
  spawnPoint(type) {
    if (type === 'plant') return this.plantSpot();
    if (type === 'human') {
      if (this.segs.length && Math.random() < 0.8) return this.sidewalkPoint();
      return this.anyPoint();
    }
    if (this.greens.length && Math.random() < DEER_GREEN_SHARE) return this.greenPoint();
    return this.anyPoint();
  }

  anyPoint() {
    const b = this.bounds;
    return [b.minX + Math.random() * (b.maxX - b.minX), b.minZ + Math.random() * (b.maxZ - b.minZ)];
  }

  buildSidewalks(roads) {
    const segs = [];
    let total = 0;
    for (const r of roads) {
      const half = roadWidth(r) / 2;
      const path = PATH_KINDS.has(r.kind);
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 1) continue;
        total += len;
        segs.push({ x0, z0, x1, z1, len, half, path, cum: total });
      }
    }
    this.segs = segs;
    this.segTotal = total;
  }

  sidewalkPoint() {
    const segs = this.segs;
    const target = Math.random() * this.segTotal;
    let lo = 0, hi = segs.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (segs[mid].cum < target) lo = mid + 1; else hi = mid; }
    const s = segs[lo];
    const t = Math.random();
    const nx = -(s.z1 - s.z0) / s.len, nz = (s.x1 - s.x0) / s.len;
    const off = s.path
      ? (Math.random() * 2 - 1) * s.half * 0.6
      : (Math.random() < 0.5 ? -1 : 1) * (s.half + 1 + Math.random() * 2);
    return [s.x0 + (s.x1 - s.x0) * t + nx * off, s.z0 + (s.z1 - s.z0) * t + nz * off];
  }

  // The cumulative area makes picks weighted by size
  buildGreens(areas) {
    this.greens = [];
    let total = 0;
    for (const ar of areas) {
      if (!DEER_AREAS.has(ar.kind)) continue;
      const size = Math.abs(ringArea(ar.pts));
      if (size < 25) continue;
      total += size * (this.habitat ? (this.habitat[ar.kind] ?? 1) : 1);
      this.greens.push({ pts: ar.pts, b: bounds(ar.pts), cum: total });
    }
    this.greenTotal = total;
  }

  greenPoint() {
    const greens = this.greens;
    const target = Math.random() * this.greenTotal;
    let lo = 0, hi = greens.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (greens[mid].cum < target) lo = mid + 1; else hi = mid; }
    const g = greens[lo], b = g.b;
    const x = b.minX + Math.random() * (b.maxX - b.minX);
    const z = b.minZ + Math.random() * (b.maxZ - b.minZ);
    return pointInRing(g.pts, x, z) ? [x, z] : null;
  }

  plantSpot() {
    for (let k = 0; k < PLANT_SPOT_TRIES; k++) {
      let x, z;
      if (this.greens.length) {
        const p = this.greenPoint();
        if (!p) continue;
        [x, z] = p;
      } else {
        [x, z] = this.anyPoint();
      }
      if (!isOpen(x, z)) continue;
      const r = nearestRoad(this.roadIdx, x, z, 0);
      if (r && r.d === 0) continue;
      return [x, z];
    }
    return null;
  }
}

export class WildernessWorld {
  constructor(city, seed, opts = city ? city.opts : null) {
    this.kind = 'wilderness';
    this.city = city;
    this.opts = opts;
    this.seed = seed;
    this.R = city ? city.radius : 0;
    this.h = city ? elevation.halfFor(this.R) : 0;
    const ring = Math.min(MIX_RING_MAX, Math.max(MIX_RING_MIN,
      0.6 * Math.max(CONFIG.worldWidth, CONFIG.worldHeight) * NPC_UNIT));
    // Divides the measured square's half, so the wild mesh meets the city's on a grid line
    const fine = (this.h + ring) / ((WILD_LOOK.grid - 1) / 2);
    this.step = this.h > 0 ? this.h / Math.max(1, Math.round(this.h / fine)) : fine;
    const M = this.h + Math.ceil(ring / this.step - 1e-9) * this.step;
    this.bounds = { minX: -M, maxX: M, minZ: -M, maxZ: M };
    this.wraps = false;
    this.shadows = true;
    this.companion = true;
    this.rays = 'off';
    this.level = 0;
    this.offset = 0;
    this.edgeMean = 0;
    this.peak = 0;           // metres over its sea level
    this.floorDepth = 0;     // metres below the water level
    this.island = null;      // eroded, with sea level at 0
    this.grid = null;        // lifted by offset and blended into the measured ground
    this.ny = null;          // slope and forest density per grid vertex
    this.forest = null;
    this.locations = [];
    this.cabins = [];
    this.wild = {
      spawnPoint: t => this.wildPoint(t)
    };
  }

  inside(x, z) { return this.city !== null && Math.abs(x) <= this.h && Math.abs(z) <= this.h; }
  inCity(x, z) { return this.city !== null && Math.abs(x) <= this.R && Math.abs(z) <= this.R; }

  // The edge's height fades to its mean, then into the offset procedural ground
  blend(x, z) {
    if (!this.city) return this.island.at(x, z) + this.offset;
    const h = this.h;
    const ex = Math.max(Math.abs(x) - h, 0), ez = Math.max(Math.abs(z) - h, 0);
    const d = Math.hypot(ex, ez);
    const cx = Math.max(-h, Math.min(h, x)), cz = Math.max(-h, Math.min(h, z));
    const edge = elevation.active ? elevation.at(cx, cz) : 0;
    if (d <= 0) return edge;
    const real = edge + (this.edgeMean - edge) * smoothstep(0, MIX_BLEND * 0.6, d);
    const n = wildTerrain.valueNoise(x / 170 + 11.3, z / 170 - 7.1);
    const t = smoothstep(0, MIX_BLEND, d * (0.6 + 0.8 * n));
    const proc = this.island.at(x, z) + this.offset;
    return real + (proc - real) * t;
  }

  // Just under the city's lowest edge point, so the city's own water meets the sea
  terrainStep() {
    const b = this.bounds, h = this.h, step = this.step, half = b.maxX;
    wildTerrain.initSeed(this.seed);
    const nx = Math.round((b.maxX - b.minX) / step) + 1;
    this.island = new HeightGrid(b.minX, b.minZ, step, nx, nx);
    wildTerrain.island(this.island, half, this.city ? [h, MIX_BLEND] : null);
    this.peak = wildTerrain.peak(half);
    this.floorDepth = -WILD_LOOK.oceanFloor * this.peak;

    if (!this.city) {
      // No city to meet, so the island keeps its own sea level
      this.offset = 0;
      this.edgeMean = 0;
      this.level = 0;
    } else {
      let sum = 0, n = 0, lo = Infinity;
      for (let s = -h; s <= h; s += 5) {
        for (const [x, z] of [[s, -h], [s, h], [-h, s], [h, s]]) {
          const e = elevation.active ? elevation.at(x, z) : 0;
          sum += e; n++;
          if (e < lo) lo = e;
        }
      }
      this.edgeMean = sum / n;
      this.level = lo - 0.5;
      this.offset = this.level;
    }

    this.grid = new HeightGrid(b.minX, b.minZ, step, nx, nx);
    this.grid.fill((x, z) => coastHeight(x, z, this.blend(x, z), b, this.level - this.floorDepth));

    // A one-quad ring tucked under the city's mesh keeps any crack from opening
    const inner = h - step + 1e-6;
    const skip = (i, j) => {
      const xa = b.minX + i * step, xb = xa + step, za = b.minZ + j * step, zb = za + step;
      return Math.max(Math.abs(xa), Math.abs(xb)) <= inner && Math.max(Math.abs(za), Math.abs(zb)) <= inner;
    };
    const sink = (x, z) => (Math.abs(x) < h - 1e-6 && Math.abs(z) < h - 1e-6) ? MIX_SINK : 0;
    addWildLayer(heightMesh(this.grid, skip, sink));
    this.bakeGround();
    ground.visible = false;
    providers.version++;
  }

  bakeGround() {
    const g = this.grid, n = g.nx, Y = g.data, c2 = 2 * g.step, A = WILD_LOOK.ao, B = WILD_LOOK.biome;
    const ny = new Float32Array(n * n), ao = new Float32Array(n * n), forest = new Float32Array(n * n);
    const shore = new Float32Array(n * n);
    const avg = boxBlur(Y, n, A.radius), tl = B.treeline * this.peak, half = this.bounds.maxX;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i, x = g.x0 + i * g.step, z = g.z0 + j * g.step, y = Y[k] - this.level;
        const dx = (Y[j * n + Math.min(i + 1, n - 1)] - Y[j * n + Math.max(i - 1, 0)]) / c2;
        const dz = (Y[Math.min(j + 1, n - 1) * n + i] - Y[Math.max(j - 1, 0) * n + i]) / c2;
        ny[k] = 1 / Math.hypot(dx, 1, dz);
        ao[k] = Math.max(A.min, Math.min(1, 1 - (avg[k] - Y[k]) * A.strength));
        // Forest, beach and seabed colours keep out of the city
        const wild = this.city ? smoothstep(0, MIX_BLEND, Math.max(Math.abs(x), Math.abs(z)) - this.h) : 1;
        shore[k] = wild;
        forest[k] = wildTerrain.forestNoise(x / half, z / half) * smoothstep(B.beach, B.beach * 2, y) * (1 - smoothstep(tl * 0.8, tl, y))
          * smoothstep(0.8, 0.9, ny[k]) * wild;
      }
    }
    this.ny = ny;
    this.forest = forest;
    groundBake.build(g, ao, forest, shore);
    groundLook.uniforms.uLookSea.value = this.level;
    groundLook.uniforms.uLookPeak.value = this.peak;
  }

  waterStep() {
    wildWater.createPlane(this.bounds, this.level, this.h, this.grid, this.floorDepth);
    this.locations = shoreline(this.grid, this.level, (x, z) => this.inside(x, z));
  }

  cabinStep() {
    const b = this.bounds, h = this.h + 20;
    const count = Math.floor(Math.log(CONFIG.scale)) * 2;
    const pick = () => {
      for (let k = 0; k < 40; k++) {
        const x = b.minX + 20 + Math.random() * (b.maxX - b.minX - 40);
        const z = b.minZ + 20 + Math.random() * (b.maxZ - b.minZ - 40);
        if (Math.abs(x) > h || Math.abs(z) > h) return [x, z];
      }
      return [b.maxX - 30, b.maxZ - 30];
    };
    // The player's, so its door faces the city's centre
    const first = this.cabinSite();
    const firstYaw = first ? Math.atan2(-first[0], -first[1]) : 0;
    this.cabins = placeCabins(count, first, firstYaw, pick, (x, z) => this.heightAt(x, z), this.level);
    pebbles.init();
    pebbles.place(() => this.wildAnyPoint(), (x, z) => this.heightAt(x, z));
  }

  treeStep() {
    const T = WILD_LOOK.trees, g = this.grid, n = g.nx, rnd = wildTerrain.rnd;
    const beach = WILD_LOOK.biome.beach * 2, tl = WILD_LOOK.biome.treeline * this.peak, clear = CABIN_SIDE_REACH * CABIN_SCALE * CABIN_M;
    const list = [], solids = [], candidates = n * n * T.candidatesPerCell;
    for (let c = 0; c < candidates && list.length < T.max; c++) {
      const gx = rnd() * (n - 1), gz = rnd() * (n - 1), k = Math.round(gz) * n + Math.round(gx);
      const x = g.x0 + gx * g.step, z = g.z0 + gz * g.step, y = g.data[k] - this.level;
      const open = y > beach && y < tl && this.ny[k] > 0.85 && !this.inside(x, z) &&
        !this.cabins.some(cb => Math.hypot(cb.x - x, cb.z - z) < clear);
      if (!open || rnd() > this.forest[k] * 0.9 + T.scattered) continue;
      const size = T.minSize + rnd() * (T.maxSize - T.minSize), base = g.at(x, z);
      const tint = rnd();
      // The tint doubles as the turn
      list.push({ x, y: base - size * 0.03, z, radius: TREE_MODELS.pine.radius * size, height: size, tint, turn: tint * 2 * Math.PI });
      solids.push(poleSolid(x, z, TREE_MODELS.pine.trunkR * size, base, base + size));
    }
    if (list.length) for (const mesh of trees.build('pine', 'needles', list)) addWildLayer(mesh);
    addSolids(solids);
    cover.add(solids);
    return list.length;
  }

  cabinSite() {
    const b = this.bounds, dry = this.level + 4 * NPC_UNIT;
    const reach = CABIN_SIDE_REACH * CABIN_SCALE * CABIN_M + CAR_WID + 4.5;
    const N = 72;
    for (let t = this.h + 25; t <= b.maxX - reach - 20; t += 10) {
      let best = null;
      for (let i = 0; i < N; i++) {
        const a = i / N * 2 * Math.PI;
        const dx = Math.sin(a), dz = Math.cos(a), k = t / Math.max(Math.abs(dx), Math.abs(dz));
        const x = dx * k, z = dz * k;
        let lo = Infinity, hi = -Infinity;
        for (let j = 0; j < 12; j++) {
          for (const r of [0, reach * 0.5, reach]) {
            const q = j / 12 * 2 * Math.PI, hh = this.heightAt(x + Math.cos(q) * r, z + Math.sin(q) * r);
            if (hh < lo) lo = hh;
            if (hh > hi) hi = hh;
          }
        }
        if (lo < dry) continue;
        const slope = hi - lo;
        if (slope < 0.8 && (!best || slope < best.slope)) best = { x, z, slope };
      }
      if (best) return [best.x, best.z];
    }
    return null;
  }

  playerStart() {
    const c = this.cabins[0];
    return { x: c.x, z: c.z, y: c.floor + 0.02, yaw: c.yaw + Math.PI };
  }

  teardown() {
    clearWildLayers();
    wildWater.dispose();
    groundBake.reset();
    pebbles.dispose();
    shelters.list = [];
    ground.visible = true;
    if (this.city) this.city.teardown();
  }

  heightAt(x, z) {
    return this.inside(x, z) ? this.city.heightAt(x, z) : this.grid.at(x, z);
  }

  isWater(x, z) {
    return this.inside(x, z) ? cityWater.wetAt(x, z) : this.grid.at(x, z) < this.level;
  }

  surface(x, z, out) {
    if (this.inside(x, z)) { this.city.surface(x, z, out); return; }
    const hh = this.grid.at(x, z);
    if (hh < this.level) { out.base = this.level; out.dip = hh - this.level; }
    else { out.base = hh; out.dip = 0; }
    out.float = WILD_FLOAT_DEPTH;
  }

  waterSources() { return this.city ? this.city.waterSources().concat(this.locations) : this.locations; }

  population() {
    const o = this.opts, P = CONFIG.people;
    const peopleScale = o.apocalypse ? APOCALYPSE.peopleCountScale : 1;   // the people only
    const wildHumans = this.city
      ? Math.round(P * NPC_WILD_PEOPLE_WEIGHT / (NPC_WILD_PEOPLE_WEIGHT + NPC_CITY_PEOPLE_WEIGHT)) : P;
    return (this.city ? this.city.population(P - wildHumans) : []).concat([
      { type: 'plant', count: o.plants ? CONFIG.initialPlants : 0, src: this.wild },
      { type: 'coyote', count: CONFIG.initialCoyotes, src: this.wild },
      { type: 'deer', count: CONFIG.initialDeer, src: this.wild },
      { type: 'human', count: o.people ? wildHumans : 0, src: this.wild },
      ...(o.apocalypse ? this.alienGroups() : [])
    ]).map(g => g.type === 'human' ? { ...g, count: Math.round(g.count * peopleScale) } : g);
  }

  regrow(w) {
    if (this.city) this.city.regrow(w);
    if (this.opts.plants && Math.random() < CONFIG.probSpawnPlant) w.spawnPlant(this.wild);
  }

  alienGroups() {
    const { nearStart, spread } = APOCALYPSE.aliens;
    const group = (count, spawnPoint) => ({ type: 'alien', count, src: { spawnPoint } });
    return [
      group(nearStart, () => this.pointNearStart(APOCALYPSE.alienNearStartM)),
      // A slice each, since plain random points can land close together
      ...Array.from({ length: spread }, (_, slice) => group(1, () => this.pointInSlice(slice, spread)))
    ];
  }

  // The map, city included, is cut into `slices` equal angles around its middle
  pointInSlice(slice, slices) {
    const b = this.bounds, halfX = (b.maxX - b.minX) / 2, halfZ = (b.maxZ - b.minZ) / 2;
    const angle = (slice + Math.random()) / slices * 2 * Math.PI, dx = Math.sin(angle), dz = Math.cos(angle);
    const edgeM = Math.min(halfX / Math.abs(dx), halfZ / Math.abs(dz));
    const far = edgeM * Math.sqrt(Math.random());   // the root keeps points from crowding the middle
    return [b.minX + halfX + dx * far, b.minZ + halfZ + dz * far];
  }

  // Close enough that the player meets it
  pointNearStart([nearest, farthest]) {
    const { x, z } = this.playerStart(), b = this.bounds, angle = Math.random() * 2 * Math.PI, far = nearest + Math.random() * (farthest - nearest);
    const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    return [clampTo(x + Math.sin(angle) * far, b.minX, b.maxX), clampTo(z + Math.cos(angle) * far, b.minZ, b.maxZ)];
  }

  // The measured ring past the mapped streets counts as wild
  wildAnyPoint() {
    const b = this.bounds;
    for (let k = 0; k < 20; k++) {
      const x = b.minX + Math.random() * (b.maxX - b.minX), z = b.minZ + Math.random() * (b.maxZ - b.minZ);
      if (!this.inCity(x, z)) return [x, z];
    }
    return null;
  }

  wildPoint(type) {
    if ((type === 'coyote' || type === 'deer') && this.city && this.city.greens.length && Math.random() < MIX_PARK_SHARE) return this.city.greenPoint();
    if (type !== 'plant') return this.wildAnyPoint();
    for (let k = 0; k < PLANT_SPOT_TRIES; k++) {
      const p = this.wildAnyPoint();
      if (p && isOpen(p[0], p[1])) return p;
    }
    return null;
  }
}
// Metres, with the camera at the origin looking down -z
export const INTRO_SCENE = {
  eye: { pitch: 0.12 },         // radians, slightly up at the facades
  offscreenM: 3,
  walkers: {
    human: { count: 6, z: [[-6.2, -5.0], [-17.2, -16.0]], speed: [0.8, 1.1] },   // the two sidewalks
    deer: { count: 2, z: [[-13.5, -8.5]], speed: [1.9, 2.4] },                  // across the road
    coyote: { count: 2, z: [[-13.5, -8.5]], speed: [1.6, 2.1] }
  },
  // [x0, z0, x1, z1, floors]
  buildings: [
    [-58, -19, -35, -44, 11], [-34, -19, -15, -40, 15], [-14, -20, 5, -42, 24],
    [6, -19, 22, -36, 9], [23, -19, 44, -45, 17], [45, -19, 66, -40, 12]
  ],
  road: { z: -11, kind: 'secondary', width: 9 },
  sidewalks: [{ z: -5.6, width: 2.4 }, { z: -16.6, width: 2.4 }],
  spanM: 80                     // metres each way
};

// It drives its own walkers, so no brain, hunt or need runs
export class IntroWorld {
  constructor() {
    this.kind = 'intro';
    this.bounds = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
    this.wraps = false;
    this.shadows = true;
    this.companion = false;
    this.rays = 'off';
    this.city = null;
    this.details = false;
    this.lanes = new Map();
  }

  build() {
    const S = INTRO_SCENE, span = S.spanM;
    const line = z => [[-span, z], [span, z]];
    const features = {
      buildings: S.buildings.map(([x0, z0, x1, z1, levels]) => ({
        pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], tags: { building: 'yes', 'building:levels': String(levels) }
      })),
      roads: [{ pts: line(S.road.z), kind: S.road.kind, width: S.road.width, oneway: false, lanes: null }]
        .concat(S.sidewalks.map(s => ({ pts: line(s.z), kind: 'footway', width: s.width, oneway: false, lanes: null }))),
      areas: [], waterways: [], trees: [], barriers: [], pois: [], props: [], entrances: [], places: []
    };
    resetObstacles();
    buildCity(features, span);
  }

  teardown() { if (this.prevHour !== undefined) this.clock.hour = this.prevHour; }

  heightAt(x, z) { return paving.liftAt(x, z); }
  isWater() { return false; }
  surface(x, z, out) { out.base = this.heightAt(x, z); out.dip = 0; out.float = WILD_FLOAT_DEPTH; }
  waterSources() { return []; }
  regrow() { }

  population() {
    return Object.entries(INTRO_SCENE.walkers).map(([type, w]) => ({ type, count: w.count, src: this }));
  }

  spawnPoint(type) {
    const w = INTRO_SCENE.walkers[type];
    if (!w) return null;
    const [za, zb] = w.z[Math.floor(Math.random() * w.z.length)];
    const z = za + Math.random() * (zb - za);
    const half = this.viewHalfWidth(-z);
    return [(Math.random() * 2 - 1) * half, z];
  }

  viewHalfWidth(depth) {
    return depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect;
  }

  drive(w, dt) {
    const S = INTRO_SCENE;
    for (const a of w.animals) {
      let lane = this.lanes.get(a);
      if (!lane) {
        const sp = S.walkers[a.type].speed;
        lane = { z: a.position.z, dir: Math.random() < 0.5 ? -1 : 1, speedScale: sp[0] + Math.random() * (sp[1] - sp[0]) };
        this.lanes.set(a, lane);
      }
      a.heading = a.targetHeading = a.facingAngle = wrapAngle(Math.atan2(lane.dir, 0));
      a.moving = true;
      a.sprinting = false;
      a.speedScale = lane.speedScale;
      a.bumpScale = 1;
      a.move();
      a.position.z = lane.z;
      const edge = this.viewHalfWidth(-lane.z) + S.offscreenM;
      if (a.position.x * lane.dir > edge) a.position.x = -lane.dir * edge;
    }
    w.ticks++;
    return true;
  }
}