// 6-worlds.js: WORLDS. What the providers build and the providers themselves.
// Owns: city construction (elevation and terrain draping, buildings with shells, doors, roofs and the facade material,
// ground layers, trees, barriers, props, signs, streets with curbs, markings, parking and lamps, cityWater, waterClip,
// indoorClip, lampLight, places, the food boxes' placing and mesh), the wilderness in Tinyworld's look (WildTerrain,
// HeightGrid, groundBake, groundLook, WildWater, cabins and shelters, pebbles, pines), groundMatch, and the providers CityWorld, WildernessWorld, IntroWorld with
// INTRO_SCENE.
// May import: 1-config.js to 5-collision.js and three. No sim, render or main: what it once called upward (isOpen,
// the food-box cull, the intro's renderers, the sky clock) now lives below it or is handed in.
// Config blocks it reads: buildings, layers, roads, signs, trees, food boxes, streets and lamps, coast, cabins, mix,
// wild look, wild floating depth.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  METERS_PER_LVL, SMALL_BUILDING_M2, SMALL_BUILDINGS,
  FACADE_FLOOR_JITTER_M, FACADE_SILL_M, FACADE_WIN_H_M, FACADE_CURTAIN_SILL_M, FACADE_CURTAIN_TOP_GAP_M,
  FACADE_TALL_M, DETAIL, HEAD_CLEAR, EYE_HEIGHT, GRID_CELL, WALL_T, WALL_T_MIN, DOOR_W, DOOR_MIN_W, DOOR_H, PIER, PIER_MIN,
  FRAME_W, FLOOR_Y, CEIL_GAP, ENTRANCE_REACH, ROAD_NEAR, ROAD_FAR, ROAD_CELL, ELEV_STEP, ELEV_FLAT_M, ELEV_MARGIN, LAYER_BIAS,
  LAYER_Y, ROAD_WIDTH, PATH_KINDS, ROAD_COLOR, PATH_COLOR, AREA_COLOR, MIX_GREEN_PULL, MIX_EDGE_FADE, MIX_GREEN_KINDS,
  BARRIER, WALL_MATERIAL_COLOR, ROOF_MATERIAL_COLOR, ROOF_SHAPE, SIGN_COLS, SIGN_CELL_W, SIGN_CELL_H, SIGN_MAX,
  PLACE_KINDS, BUILDING_CHUNK_M, TERRAIN_CELL_M, TREE_TRUNK_TOP_R, TREE_TRUNK_BASE_R, TREE_TRUNK_SOLID_R, SIGN_FONT,
  NPC_CITY_PEOPLE_WEIGHT, NPC_WILD_PEOPLE_WEIGHT, NPC_DEER_POPULATION, NPC_PLANT_POPULATION, PLANT_REGROW_P,
  PLANT_SPOT_TRIES, DEER_GREEN_SHARE, DEER_AREAS, NPC_UNIT, WATER_CELL, FOOD_BOX_KINDS,
  FOOD_BOX_SIZE, FOOD_BOX_SLOTS, INDOOR_CELL, CURB_PIECE,
  CURB_KINDS, MARK_KINDS, MARK_MAJOR, MARK_MIN_WIDTH, MARK_W, MARK_DASH, MARK_GAP, MARK_Y, MARK_JUNCTION_CLEAR,
  MARK_WHITE, MARK_YELLOW, LANE_W, PARKING_KINDS, PARK_MIN_HALF, PARK_GAP, PARK_CURB_GAP, PARK_P, PARK_CLEAR,
  PARKED_COLORS, LAMP_SPACING, LAMP_H, LAMP_ARM, LAMP_CURB_IN, LAMP_NEAR, LAMP_DOOR_CLEAR, LAMP_POLE_R,
  LAMP_ROAD_REACH, LAMP_REACH, LAMP_MAP_CELL, LAMP_GAIN, CONFIG, DEFAULT_SEED, WILD_FLOAT_DEPTH, COAST_SEA, COAST_LAND,
  COAST_WOBBLE, OCEAN_REACH, CABIN_SCALE, CABIN_M, WILD_LOOK, MIX_BLEND, MIX_RING_MIN, MIX_RING_MAX,
  MIX_PARK_SHARE, MIX_SINK, CAR_SCALE, CAR_LEN, CAR_WID, CAR_TOP, CAR_WHEELBASE, CAR_TRACK, CAR_WHEEL_R, ZOMBIES
} from './1-config.js';
import {
  ringArea, bounds, dedupeRing, orientRing, offsetRing, gridOf, hash01, seededRandom, cellKey, pointInRing,
  closestOnRing, rowCrossings, wrapAngle, invalidate, solarVector
} from './2-core.js';
import {
  renderer, scene, camera, ground, cssColor, rgb, newBuf, pushTri, pushQuad, bufGeom, tint, nonIndexed, UP, ribbon,
  areaGeom, cellCull, box, cyl, perf, parseLength, heightOf, mappedHeightOf, minHeightOf,
  signLabel, radialAlphaCanvas, detailOn,
  groundDetail, SURFACE, sunShade, castStaticShadow
} from './3-gfx-io.js';
import {
  providers
} from './4-provider.js';
import {
  pointInShell, collision, buildGrid, resetObstacles, addSolids, cover, shellAt, buildShellRaster, isOpen
} from './5-collision.js';
import {
  foodBoxes
} from './5b-food-boxes.js';

// The measured square's half size, which the green land cover's own tint fades out toward (loadPlace sets it).
export const groundMatch = {
  half: 0
};

// Per vertex after draping: Tinyworld's rock on slopes, and aWild, how far the shader (groundLook.AREA) takes the tag's
// colour to the wild ground's. Green goes most of the way, all of it at the edge; other land cover keeps its own colour.
// Mixing per pixel lets the dry grass patches run on under a park's outline, which one colour per vertex could not.
function matchWildGround(g, green) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, c = g.attributes.color.array;
  const r = groundLook.color(WILD_LOOK.colors.rock), half = groundMatch.half || 1;
  const wild = new Float32Array(n.length / 3);
  for (let i = 0; i < n.length; i += 3) {
    if (green) {
      const d = Math.min(1, Math.max(Math.abs(p[i]), Math.abs(p[i + 2])) / half);
      let e = Math.max(0, Math.min(1, (d - (1 - MIX_EDGE_FADE)) / MIX_EDGE_FADE));
      e = e * e * (3 - 2 * e);
      wild[i / 3] = MIX_GREEN_PULL + (1 - MIX_GREEN_PULL) * e;
    }
    const t = wildTerrain.smoothstep(0.28, 0.45, 1 - n[i + 1]);   // Tinyworld's slope rock, without its noise
    c[i] += (r.r - c[i]) * t;
    c[i + 1] += (r.g - c[i + 1]) * t;
    c[i + 2] += (r.b - c[i + 2]) * t;
  }
  g.attributes.color.needsUpdate = true;
  g.setAttribute('aWild', new THREE.BufferAttribute(wild, 1));
}

export const layers = [];

function wallColorOf(tags) {
  return cssColor(tags['building:colour'])
    ?? cssColor(tags.colour)
    ?? WALL_MATERIAL_COLOR[tags['building:material']]
    ?? WALL_MATERIAL_COLOR[tags['building:facade:material']]
    ?? null;
}

function roofColorOf(tags) {
  return cssColor(tags['roof:colour'])
    ?? ROOF_MATERIAL_COLOR[tags['roof:material']]
    ?? null;
}

// A pole's solid (lamp posts, tree trunks): a square of half side r around (x, z), from just under base up to top.
function poleSolid(x, z, r, base, top) {
  const pts = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
  return { pts, ...bounds(pts), base: base - 0.05, top, tags: null };
}

// ROOFS

// The first point's index of a ring's longest edge, or -1 when every edge has no length.
function longestEdgeIndex(pts) {
  let longest = -1, longestM = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    const lengthM = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
    if (lengthM > longestM) { longestM = lengthM; longest = i; }
  }
  return longest;
}

// Oriented box around a footprint, long axis on the longest edge.
function obbOf(pts) {
  const bi = longestEdgeIndex(pts);
  if (bi < 0) return null;
  const j = (bi + 1) % pts.length;
  const bl = Math.hypot(pts[j][0] - pts[bi][0], pts[j][1] - pts[bi][1]);
  let ux = (pts[j][0] - pts[bi][0]) / bl, uz = (pts[j][1] - pts[bi][1]) / bl;
  let vx = -uz, vz = ux;

  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, z] of pts) {
    const a = x * ux + z * uz, b = x * vx + z * vz;
    if (a < minU) minU = a; if (a > maxU) maxU = a;
    if (b < minV) minV = b; if (b > maxV) maxV = b;
  }
  let hu = (maxU - minU) / 2, hv = (maxV - minV) / 2;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const cx = cu * ux + cv * vx, cz = cu * uz + cv * vz;

  if (hv > hu) {
    const tx = ux, tz = uz;
    ux = vx; uz = vz; vx = -tx; vz = -tz;
    const t = hu; hu = hv; hv = t;
  }
  if (hu < 0.5 || hv < 0.5) return null;
  return { cx, cz, ux, uz, vx, vz, hu, hv, area: 4 * hu * hv };
}

function roofOf(b, o, wallTop, top, shape, c) {
  const p = (du, dv, y) => [o.cx + o.ux * du + o.vx * dv, y, o.cz + o.uz * du + o.vz * dv];

  const A = p(-o.hu, -o.hv, wallTop);
  const B = p(o.hu, -o.hv, wallTop);
  const C = p(o.hu, o.hv, wallTop);
  const D = p(-o.hu, o.hv, wallTop);

  if (shape === 'pyramidal') {
    const apex = p(0, 0, top);
    pushTri(b, A, B, apex, c, [0, 1, 0]);
    pushTri(b, B, C, apex, c, [0, 1, 0]);
    pushTri(b, C, D, apex, c, [0, 1, 0]);
    pushTri(b, D, A, apex, c, [0, 1, 0]);
    return;
  }

  if (shape === 'skillion') {
    const Chi = p(o.hu, o.hv, top), Dhi = p(-o.hu, o.hv, top);
    pushQuad(b, A, B, Chi, Dhi, c, [0, 1, 0]);
    pushTri(b, B, C, Chi, c, [o.ux, 0, o.uz]);
    pushTri(b, A, Dhi, D, c, [-o.ux, 0, -o.uz]);
    pushQuad(b, C, D, Dhi, Chi, c, [o.vx, 0, o.vz]);
    return;
  }

  const inset = shape === 'hipped' ? Math.min(o.hv, o.hu * 0.9) : 0;
  const R0 = p(-o.hu + inset, 0, top);
  const R1 = p(o.hu - inset, 0, top);

  pushQuad(b, A, B, R1, R0, c, [0, 1, 0]);
  pushQuad(b, C, D, R0, R1, c, [0, 1, 0]);
  pushTri(b, B, C, R1, c, [o.ux, 0, o.uz]);
  pushTri(b, D, A, R0, c, [-o.ux, 0, -o.uz]);
}

// BUILD

export function clearLayers() {
  invalidate();
  for (const m of layers) {
    scene.remove(m);
    // instance buffers live on the mesh; three frees them only on mesh dispose
    if (m.isInstancedMesh) m.dispose();
    if (m.geometry) m.geometry.dispose();
    if (m.material) {
      if (m.material.map) m.material.map.dispose();
      if (m.material.normalMap) m.material.normalMap.dispose();
      if (m.material.clearcoatNormalMap) m.material.clearcoatNormalMap.dispose();
      m.material.dispose();   // building chunks share one material: disposing it again is a no-op
    }
  }
  layers.length = 0;
}

function addLayer(geoms, material) {
  if (!geoms.length) return null;
  let merged;
  try {
    merged = mergeGeometries(geoms, false);
  } catch (e) {
    merged = null;
  }
  for (const g of geoms) g.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, material);
  scene.add(mesh);
  layers.push(mesh);
  invalidate();
  return mesh;
}

function litMaterial(bias) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (bias) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -bias;
    m.polygonOffsetUnits = -bias;
  }
  return m;
}

function wallRing(pts) {
  let R = offsetRing(pts, WALL_T);
  while (!R.ok && R.t * 0.5 >= WALL_T_MIN) R = offsetRing(pts, R.t * 0.5);
  return R;
}

function alongEdge(R, i, d) {
  const e = R.E[i], p = R.pts[i];
  return [p[0] + e.ux * d, p[1] + e.uz * d];
}

function innerAt(R, i, d) {
  const e = R.E[i], qi = R.inner[i], qj = R.inner[(i + 1) % R.pts.length];
  const s = (d - e.a0) / (e.L + e.a1 - e.a0);
  return [qi[0] + (qj[0] - qi[0]) * s, qi[1] + (qj[1] - qi[1]) * s];
}

function capOf(outer, holes) {
  const v2 = r => r.map(p => new THREE.Vector2(p[0], p[1]));
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(v2(outer), holes.map(v2)); } catch (e) { return null; }
  if (!tris || !tris.length) return null;
  return { verts: outer.concat(...holes), tris };
}

function pushCap(b, cap, y, c, ref) {
  const v = cap.verts;
  for (const [i, j, k] of cap.tris) {
    pushTri(b, [v[i][0], y, v[i][1]], [v[j][0], y, v[j][1]], [v[k][0], y, v[k][1]], c, ref);
  }
}

function vquad(b, a, c, y0, y1, col, ref) {
  if (y1 - y0 < 1e-3 || Math.hypot(c[0] - a[0], c[1] - a[1]) < 1e-3) return;
  pushQuad(b, [a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], y1, c[1]], [a[0], y1, a[1]], col, ref);
}

function pushSolid(solids, pts, base, top) {
  solids.push({ pts, ...bounds(pts), base, top, tags: null });
}

// Road and path segments, bucketed once per city. Paths weigh less, so a door prefers a front footway.
function roadIndex(roads) {
  const segs = [];
  for (const r of roads || []) {
    const half = (r.width ?? ROAD_WIDTH[r.kind]) / 2;
    const wgt = PATH_KINDS.has(r.kind) ? 0.75 : 1;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
      segs.push({
        x0, z0, x1, z1, half, wgt,
        minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1)
      });
    }
  }
  return { segs, grid: gridOf(segs, ROAD_CELL) };
}

// Weighted distance to the nearest road edge within maxR, and the point measured to; null if none.
function nearestRoad(idx, x, z, maxR) {
  let best = Infinity, bx = 0, bz = 0;
  const cx0 = Math.floor((x - maxR) / ROAD_CELL), cx1 = Math.floor((x + maxR) / ROAD_CELL);
  const cz0 = Math.floor((z - maxR) / ROAD_CELL), cz1 = Math.floor((z + maxR) / ROAD_CELL);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const bucket = idx.grid.get(cellKey(cx, cz));
      if (!bucket) continue;
      for (const k of bucket) {
        const s = idx.segs[k];
        const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
        const l2 = dx * dx + dz * dz;
        let t = l2 > 0 ? ((x - s.x0) * dx + (z - s.z0) * dz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = s.x0 + dx * t, pz = s.z0 + dz * t;
        const raw = Math.hypot(x - px, z - pz);
        if (raw > maxR + s.half) continue;
        const d = Math.max(0, raw - s.half) * s.wgt;
        if (d < best) { best = d; bx = px; bz = pz; }
      }
    }
  }
  return best < Infinity ? { d: best, x: bx, z: bz } : null;
}

function pointIndex(list) {
  const items = list.map(p => ({ ...p, minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }));
  return { items, grid: gridOf(items, ROAD_CELL) };
}

function blockedAt(self, x, z) {
  const bucket = collision.shellGrid.get(cellKey(Math.floor(x / GRID_CELL), Math.floor(z / GRID_CELL)));
  if (!bucket) return false;
  for (const idx of bucket) {
    if (idx === self.index) continue;
    const s = collision.shells[idx];
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    if (pointInShell(s, x, z)) return true;
  }
  return false;
}

// Where on edge i a doorway can be centred, and its width, clear of the mitred corners.
function doorSpan(R, i) {
  const e = R.E[i];
  const lo0 = Math.max(e.a0, 0), hi0 = e.L + Math.min(e.a1, 0);
  const span = hi0 - lo0;
  if (span < DOOR_MIN_W) return null;
  let w = Math.min(DOOR_W, span - 2 * PIER_MIN);
  if (w < DOOR_MIN_W) w = Math.min(DOOR_W, span);
  const pier = Math.min(PIER, (span - w) / 2);
  return { lo: lo0 + pier + w / 2, hi: hi0 - pier - w / 2, w };
}

function probeOut(R, i, d, off) {
  const e = R.E[i], p = alongEdge(R, i, d);
  return [p[0] - e.nx * off, p[1] - e.nz * off];
}

// Door stages 2-4: nearest close road, else facing the nearest road, else the longest wall.
function pickByRoads(cands, s, roads) {
  let best = null, bestD = Infinity;
  for (const k of cands) {
    const r = nearestRoad(roads, k.probe[0], k.probe[1], ROAD_NEAR);
    if (r && r.d < bestD) { bestD = r.d; best = k; }
  }
  if (best) return best;

  const far = nearestRoad(roads, (s.minX + s.maxX) / 2, (s.minZ + s.maxZ) / 2, ROAD_FAR);
  if (far) {
    for (const k of cands) {
      const d = Math.hypot(k.probe[0] - far.x, k.probe[1] - far.z);
      if (d < bestD) { bestD = d; best = k; }
    }
    return best;
  }

  for (const k of cands) if (k.len > -bestD) { bestD = -k.len; best = k; }
  return best;
}

// A door is { edge, d0, d1 } on one edge, or a run of whole edges { run, first, last } when all are too short.
function chooseDoor(s, R, roads, ents) {
  const cands = [];
  for (let i = 0; i < R.pts.length; i++) {
    const sp = doorSpan(R, i);
    if (!sp) continue;
    const c = (sp.lo + sp.hi) / 2;
    cands.push({ i, lo: sp.lo, hi: sp.hi, w: sp.w, c, len: R.E[i].L, probe: probeOut(R, i, c, 1.0) });
  }
  const open = cands.filter(k => { const p = probeOut(R, k.i, k.c, 0.5); return !blockedAt(s, p[0], p[1]); });
  const pool = open.length ? open : cands;
  const make = (k, c) => {
    c = Math.min(Math.max(c, k.lo), k.hi);
    return { edge: k.i, d0: c - k.w / 2, d1: c + k.w / 2 };
  };

  if (pool.length) {
    // 1. a mapped entrance on (or right against) one of the usable walls
    let best = null, bestS = Infinity, bestC = 0;
    const cx0 = Math.floor((s.minX - ENTRANCE_REACH) / ROAD_CELL), cx1 = Math.floor((s.maxX + ENTRANCE_REACH) / ROAD_CELL);
    const cz0 = Math.floor((s.minZ - ENTRANCE_REACH) / ROAD_CELL), cz1 = Math.floor((s.maxZ + ENTRANCE_REACH) / ROAD_CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const bucket = ents.grid.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (const idx of bucket) {
          const en = ents.items[idx];
          for (const k of pool) {
            const e = R.E[k.i], p = R.pts[k.i];
            let t = (en.x - p[0]) * e.ux + (en.z - p[1]) * e.uz;
            t = t < 0 ? 0 : t > e.L ? e.L : t;
            const d = Math.hypot(en.x - (p[0] + e.ux * t), en.z - (p[1] + e.uz * t));
            if (d > ENTRANCE_REACH) continue;
            const score = d - (en.main ? 10 : 0);
            if (score < bestS) { bestS = score; best = k; bestC = t; }
          }
        }
      }
    }
    if (best) return make(best, bestC);

    // 2-4. roads, then geometry
    const k = pickByRoads(pool, s, roads);
    return make(k, k.c);
  }

  // No wall fits a door: open a run of edges from the road-preferred one.
  const n = R.pts.length;
  const all = [];
  for (let i = 0; i < n; i++) all.push({ i, len: R.E[i].L, probe: probeOut(R, i, R.E[i].L / 2, 1.0) });
  const start = pickByRoads(all, s, roads).i;
  const run = new Set([start]);
  let len = R.E[start].L, last = start;
  while (len < DOOR_W && run.size < n - 2) {
    last = (last + 1) % n;
    run.add(last);
    len += R.E[last].L;
  }
  return { run, first: start, last };
}

// Doorway centred under a sign on edge i; null if the wall is too short or it would open into a neighbour.
function signDoor(s, i) {
  const R = s.R, sp = doorSpan(R, i);
  if (!sp) return null;
  const c = Math.min(Math.max(R.E[i].L / 2, sp.lo), sp.hi);
  const p = probeOut(R, i, c, 0.5);
  if (blockedAt(s, p[0], p[1])) return null;
  return { edge: i, d0: c - sp.w / 2, d1: c + sp.w / 2 };
}

// WALL PIECES

// DETAIL prelit corners: per edge, true where it starts in an inside corner (the wall before it turns toward its face).
function insideCorners(R) {
  const n = R.E.length;
  return R.E.map((e, i) => { const p = R.E[(i - 1 + n) % n]; return e.nx * p.ux + e.nz * p.uz > 0.1; });
}
// Points buf's window walls at edge i (pushTri measures each vertex along it); null once the ring is done.
function edgeFor(buf, R, i, inside) {
  const e = R.E[i], p = R.pts[i], E = buf.edge || (buf.edge = {});
  E.ox = p[0]; E.oz = p[1]; E.ux = e.ux; E.uz = e.uz; E.L = e.L;
  E.c0 = inside[i]; E.c1 = inside[(i + 1) % R.E.length];
}

function wallPiece(ctx, o0, o1, i0, i1, y0, y1, out, inn) {
  vquad(ctx.buf, o0, o1, y0, y1, ctx.wc, out);
  vquad(ctx.buf, i0, i1, y0, y1, ctx.iw, inn);
  pushSolid(ctx.solids, [o0, o1, i1, i0], y0, y1);
}

// Wall over an opening, door head to eaves; its bottom FRAME_W is the frame head.
function lintelPiece(ctx, o0, o1, i0, i1, doorTop, wallTop, out, inn) {
  if (wallTop - doorTop < 1e-3) return;
  const frameTop = Math.min(doorTop + FRAME_W, wallTop);
  vquad(ctx.buf, o0, o1, doorTop, frameTop, ctx.trim, out);
  vquad(ctx.buf, o0, o1, frameTop, wallTop, ctx.wc, out);
  vquad(ctx.buf, i0, i1, doorTop, wallTop, ctx.iw, inn);
  pushQuad(ctx.buf, [o0[0], doorTop, o0[1]], [o1[0], doorTop, o1[1]],
    [i1[0], doorTop, i1[1]], [i0[0], doorTop, i0[1]], ctx.trim, [0, -1, 0]);
  pushSolid(ctx.solids, [o0, o1, i1, i0], doorTop, wallTop);
}

// Foundation on sloping ground, lowest ground up to the floor (outer face and collider only).
function ringPlinth(ctx, R, foot, floor) {
  const n = R.pts.length, inside = insideCorners(R);
  for (let i = 0; i < n; i++) {
    const e = R.E[i], j = (i + 1) % n;
    edgeFor(ctx.buf, R, i, inside);
    const p0 = R.pts[i], p1 = R.pts[j], q0 = R.inner[i], q1 = R.inner[j];
    vquad(ctx.buf, p0, p1, foot, floor, ctx.wc, [-e.nx, 0, -e.nz]);
    pushSolid(ctx.solids, [p0, p1, q1, q0], foot, floor);
  }
  ctx.buf.edge = null;
}

// Walls for one ring; `doors` is at most one door per edge or a single run, null for courtyards.
function ringWalls(ctx, R, doors, base, wallTop, doorTop) {
  const n = R.pts.length, inside = insideCorners(R);
  const frameTop = Math.min(doorTop + FRAME_W, wallTop);
  const run = doors && doors.length && doors[0].run ? doors[0] : null;
  const byEdge = new Map();
  if (doors && !run) for (const d of doors) byEdge.set(d.edge, d);

  for (let i = 0; i < n; i++) {
    const e = R.E[i], j = (i + 1) % n;
    edgeFor(ctx.buf, R, i, inside);
    const p0 = R.pts[i], p1 = R.pts[j], q0 = R.inner[i], q1 = R.inner[j];
    const out = [-e.nx, 0, -e.nz], inn = [e.nx, 0, e.nz];

    if (run && run.run.has(i)) {
      lintelPiece(ctx, p0, p1, q0, q1, doorTop, wallTop, out, inn);
      continue;
    }
    const door = byEdge.get(i);
    if (!door) {
      wallPiece(ctx, p0, p1, q0, q1, base, wallTop, out, inn);
      continue;
    }

    // door edge: pier | opening | pier, lintel above
    const { d0, d1 } = door;
    const D0 = alongEdge(R, i, d0), D1 = alongEdge(R, i, d1);
    const X0 = innerAt(R, i, d0), X1 = innerAt(R, i, d1);
    const fl = Math.min(FRAME_W, d0), fr = Math.min(FRAME_W, e.L - d1);

    if (d0 > 1e-3) {
      const P = alongEdge(R, i, d0 - fl);
      vquad(ctx.buf, p0, P, base, wallTop, ctx.wc, out);
      vquad(ctx.buf, P, D0, base, frameTop, ctx.trim, out);
      vquad(ctx.buf, P, D0, frameTop, wallTop, ctx.wc, out);
      vquad(ctx.buf, q0, X0, base, wallTop, ctx.iw, inn);
      pushSolid(ctx.solids, [p0, D0, X0, q0], base, wallTop);
    }
    if (e.L - d1 > 1e-3) {
      const P = alongEdge(R, i, d1 + fr);
      vquad(ctx.buf, D1, P, base, frameTop, ctx.trim, out);
      vquad(ctx.buf, D1, P, frameTop, wallTop, ctx.wc, out);
      vquad(ctx.buf, P, p1, base, wallTop, ctx.wc, out);
      vquad(ctx.buf, X1, q1, base, wallTop, ctx.iw, inn);
      pushSolid(ctx.solids, [D1, p1, q1, X1], base, wallTop);
    }
    // jambs: the wall's cut faces, also closing a neighbour at a corner
    vquad(ctx.buf, D0, X0, base, doorTop, ctx.trim, [e.ux, 0, e.uz]);
    vquad(ctx.buf, D1, X1, base, doorTop, ctx.trim, [-e.ux, 0, -e.uz]);
    lintelPiece(ctx, D0, D1, X0, X1, doorTop, wallTop, out, inn);
  }
  ctx.buf.edge = null;

  if (run) {
    const ef = R.E[run.first], el = R.E[run.last];
    const s = run.first, t = (run.last + 1) % n;
    vquad(ctx.buf, R.pts[s], R.inner[s], base, doorTop, ctx.trim, [ef.ux, 0, ef.uz]);
    vquad(ctx.buf, R.pts[t], R.inner[t], base, doorTop, ctx.trim, [-el.ux, 0, -el.uz]);
  }
}

// BUILD

// FACADE: procedural windows, lit windows, ground-floor band, rooftop clutter.

// x = fraction of upper windows lit, y = fraction of shopfront bays lit.
export const facadeLit = { value: new THREE.Vector2(0, 0) };

// Lambert material with the window pattern patched into its shader. DETAIL (detailOn): prelit walls
// (darker at the ground, under the eaves and into inside corners), window frames, sills, floor ledges, grime and streaks.
function facadeMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.extensions = { derivatives: true };
  const P = DETAIL.prelit, F = DETAIL.facade, f = n => n.toFixed(3);
  m.onBeforeCompile = sh => {
    sh.uniforms.uFacadeLit = facadeLit;
    sh.uniforms.uDetailOn = detailOn;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
            attribute vec3 win;
            attribute vec2 corner;
            varying vec3 vWin;
            varying vec2 vCorner;
            varying vec3 vFacadePos;
            varying vec3 vFacadeNrm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
            vWin = win;
            vCorner = corner;
            vFacadePos = (modelMatrix * vec4(transformed, 1.0)).xyz;
            vFacadeNrm = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
            uniform vec2 uFacadeLit;
            uniform float uDetailOn;
            varying vec3 vWin;
            varying vec2 vCorner;
            varying vec3 vFacadePos;
            varying vec3 vFacadeNrm;
            float facadeHash(vec3 p) {
              p = fract(p * vec3(0.1031, 0.1030, 0.0973));
              p += dot(p, p.yzx + 33.33);
              return fract((p.x + p.y) * p.z);
            }
            // 1 inside [lo, hi], with edges softened by the pixel footprint e
            float facadeBox(float x, float lo, float hi, float e) {
              return smoothstep(lo - e, lo + e, x) * (1.0 - smoothstep(hi - e, hi + e, x));
            }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 facadeGlow = vec3(0.0);
            {
              // snapped: interpolation noise on the seed made borderline windows speckle
              float seed = floor(vWin.z * 1024.0 + 0.5) / 1024.0;
              float h = vFacadePos.y - vWin.x;
              float wallH = vWin.y - vWin.x;
              if (seed > 0.0 && h > 0.0 && h < wallH) {
                float r1 = fract(seed * 7.13), r2 = fract(seed * 13.7), r3 = fract(seed * 29.3);
                vec2 along = normalize(vec2(-vFacadeNrm.z, vFacadeNrm.x));
                float u = dot(vFacadePos.xz, along) + seed * 37.0;
                float tall = smoothstep(${FACADE_TALL_M[0].toFixed(1)}, ${FACADE_TALL_M[1].toFixed(1)}, wallH);
                // ground-floor band only on buildings tall enough to have one
                float gf = wallH > 7.0 ? 4.2 + r1 * 0.8 : 0.0;
                vec3 glassCol = mix(vec3(0.030, 0.040, 0.055), vec3(0.060, 0.095, 0.130), r3);
                float glass = 0.0, lit = 0.0, cover = 0.0, litAvg = 0.0, cell = 0.0, fw = 0.0;
                // DETAIL: the wall's brightness outside the glass (frames, sills, ledges, streaks); stays 1 with detail off
                float wallK = 1.0;

                if (h < gf) {
                  // shopfront: wide glazing between piers, kick plate below, fascia above
                  float bayW = 3.0 + r2 * 1.5;
                  float fx = u / bayW;
                  float ex = fwidth(fx);
                  fw = ex;
                  cell = floor(fx);
                  glass = facadeBox(fract(fx), 0.06, 0.94, ex) * facadeBox(h, 0.45, gf - 0.75, fwidth(h));
                  cover = 0.88 * (gf - 1.2) / gf;
                  float fascia = smoothstep(gf - 0.75, gf - 0.70, h);
                  diffuseColor.rgb *= mix(0.72, 0.50, fascia);
                  lit = step(facadeHash(vec3(cell, 91.0, seed * 51.0)) + 0.0001, uFacadeLit.y);
                  litAvg = uFacadeLit.y;
                  if (uDetailOn > 0.5) {
                    // a frame round the shop glazing
                    float fwx = ${f(F.frameW)} / bayW;
                    float framed = facadeBox(fract(fx), 0.06 - fwx, 0.94 + fwx, ex)
                      * facadeBox(h, 0.45 - ${f(F.frameW)}, gf - 0.75 + ${f(F.frameW)}, fwidth(h));
                    wallK = mix(1.0, ${f(F.frame)}, max(0.0, framed - glass));
                  }
                } else {
                  // a storey per level (METERS_PER_LVL), plus this building's share of the jitter
                  float floorH = ${METERS_PER_LVL.toFixed(3)} + r2 * ${FACADE_FLOOR_JITTER_M.toFixed(3)};
                  float bayW = mix(2.2 + r1 * 1.6, 1.5 + r3 * 0.9, tall);
                  float fx = u / bayW, fy = (h - gf) / floorH;
                  float ex = fwidth(fx), ey = fwidth(fy);
                  fw = max(ex, ey);
                  float col = floor(fx), row = floor(fy);
                  // tall towers read as curtain wall, low buildings as punched windows taller than the player;
                  // sill and head in metres above the storey's floor (FACADE WINDOWS), y0 and y1 as shares of the storey
                  float sill = mix(${FACADE_SILL_M.toFixed(3)}, ${FACADE_CURTAIN_SILL_M.toFixed(3)}, tall);
                  float head = mix(${(FACADE_SILL_M + FACADE_WIN_H_M).toFixed(3)}, floorH - ${FACADE_CURTAIN_TOP_GAP_M.toFixed(3)}, tall);
                  float x0 = mix(0.22, 0.05, tall), y0 = sill / floorH, y1 = head / floorH;
                  // no window on a partial top storey
                  float whole = step(floorH * 0.85, wallH - gf - row * floorH);
                  glass = facadeBox(fract(fx), x0, 1.0 - x0, ex) * facadeBox(fract(fy), y0, y1, ey) * whole;
                  cover = (1.0 - 2.0 * x0) * (y1 - y0);
                  cell = col + row * 57.0;
                  lit = step(facadeHash(vec3(col, row, seed * 51.0)) + 0.0001, uFacadeLit.x);
                  litAvg = uFacadeLit.x;
                  if (uDetailOn > 0.5) {
                    // metres to cell shares: across the bay (x) and up the storey (y)
                    float cx = fract(fx), cy = fract(fy), mx = 1.0 / bayW, my = 1.0 / floorH;
                    float fwx = ${f(F.frameW)} * mx, fwy = ${f(F.frameW)} * my;
                    float framed = facadeBox(cx, x0 - fwx, 1.0 - x0 + fwx, ex) * facadeBox(cy, y0 - fwy, y1 + fwy, ey) * whole;
                    float frame = max(0.0, framed - glass);
                    // punched windows only (not curtain wall): a sill under the frame, a streak under the sill
                    float punched = (1.0 - tall) * whole;
                    float sillTop = y0 - fwy, sillLo = sillTop - ${f(F.sillH)} * my, sx = ${f(F.sillOut)} * mx;
                    float sill = facadeBox(cx, x0 - fwx - sx, 1.0 - x0 + fwx + sx, ex) * facadeBox(cy, sillLo, sillTop, ey) * punched;
                    float below = sillLo - cy;
                    float streakL = ${f(F.streakL)} * my * (0.35 + 0.65 * facadeHash(vec3(col, row, seed * 7.0)));
                    float streak = facadeBox(cx, x0 + fwx, 1.0 - x0 - fwx, ex) * step(0.0, below)
                      * (1.0 - smoothstep(0.0, streakL, below)) * punched;
                    // a ledge along each floor line
                    float ledge = facadeBox(cy, 0.0, ${f(F.ledgeH)} * my, ey) * (1.0 - tall);
                    wallK = mix(1.0, ${f(F.frame)}, frame) * mix(1.0, ${f(F.sill)}, sill) * (1.0 - ${f(F.streak)} * streak)
                      * mix(1.0, ${f(F.ledge)}, ledge);
                  }
                }

                // far away the grid is finer than a pixel: fade to its average to stop shimmer
                float detail = 1.0 - smoothstep(0.35, 0.9, fw);
                float g = mix(cover, glass, detail);
                float l = mix(cover * litAvg, glass * lit, detail);
                diffuseColor.rgb *= mix(1.0, wallK, detail);
                diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, g);
                float tone = facadeHash(vec3(cell, seed * 17.0, 3.0));
                vec3 lamp = mix(vec3(1.0, 0.74, 0.42), vec3(0.78, 0.88, 1.0), step(0.86, tone));
                facadeGlow = lamp * l * (0.45 + 0.55 * fract(tone * 9.7));
              }
              // DETAIL prelit: every outer wall face (plinths too), glass included, lit windows' glow not
              if (uDetailOn > 0.5 && seed > 0.0) {
                float base = mix(${f(P.base)}, 1.0, smoothstep(0.0, ${f(P.baseH)}, h))
                  * mix(${f(F.grime)}, 1.0, smoothstep(0.0, ${f(F.grimeH)}, h));
                float eaves = mix(${f(P.eaves)}, 1.0, smoothstep(0.0, ${f(P.eavesH)}, wallH - h));
                float nook = mix(${f(P.corner)}, 1.0, smoothstep(0.0, ${f(P.cornerW)}, min(vCorner.x, vCorner.y)));
                diffuseColor.rgb *= base * eaves * nook;
              }
            }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += facadeGlow;`);
  };
  return m;
}

// Box on a roof, turned to the axis (ux, uz); four sides and a top.
function pushBox(b, cx, cz, ux, uz, hw, hd, y0, y1, c) {
  const vx = -uz, vz = ux;
  const k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) =>
    [cx + ux * hw * a + vx * hd * d, cz + uz * hw * a + vz * hd * d]);
  for (let i = 0; i < 4; i++) {
    const p = k[i], q = k[(i + 1) % 4];
    const mx = (p[0] + q[0]) / 2 - cx, mz = (p[1] + q[1]) / 2 - cz;
    pushQuad(b, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], c, [mx, 0, mz]);
  }
  pushQuad(b, [k[0][0], y1, k[0][1]], [k[1][0], y1, k[1][1]], [k[2][0], y1, k[2][1]], [k[3][0], y1, k[3][1]], c, [0, 1, 0]);
}

// Upright prism with `sides` faces, used for water tanks.
function pushPrism(b, cx, cz, r, y0, y1, sides, c) {
  for (let i = 0; i < sides; i++) {
    const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
    const p = [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r], q = [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r];
    pushQuad(b, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], c,
      [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)]);
    pushTri(b, [cx, y1, cz], [p[0], y1, p[1]], [q[0], y1, q[1]], c, [0, 1, 0]);
  }
}

// Parapet and rooftop plant for a flat-roofed shell. Visual only: no colliders.
function roofDetail(b, s, R, wc) {
  const wallH = s.top - s.base;
  if (wallH < 6) return;
  const y = s.top, n = R.pts.length;

  // parapet: outer face continues the wall, inner face and coping are darker
  const ph = wallH > 30 ? 0.9 : 0.5;
  const pc = [wc[0] * 0.8, wc[1] * 0.8, wc[2] * 0.8];
  for (let i = 0; i < n; i++) {
    const e = R.E[i], j = (i + 1) % n;
    const p0 = R.pts[i], p1 = R.pts[j], q0 = R.inner[i], q1 = R.inner[j];
    vquad(b, p0, p1, y, y + ph, wc, [-e.nx, 0, -e.nz]);
    vquad(b, q0, q1, y, y + ph, pc, [e.nx, 0, e.nz]);
    pushQuad(b, [p0[0], y + ph, p0[1]], [p1[0], y + ph, p1[1]], [q1[0], y + ph, q1[1]], [q0[0], y + ph, q0[1]], pc, [0, 1, 0]);
  }

  const area = Math.abs(ringArea(s.pts));
  if (area < 80) return;
  const rnd = seededRandom(s.index + 1);
  // align everything to the longest wall
  let long = R.E[0];
  for (const e of R.E) if (e.L > long.L) long = e;
  const ux = long.ux, uz = long.uz, vx = -uz, vz = ux;
  const placed = [];

  // Random spot whose padded footprint is on the roof and clear of earlier pieces.
  const place = (hw, hd) => {
    const pw = hw + 0.9, pd = hd + 0.9, r = Math.hypot(hw, hd);
    for (let t = 0; t < 14; t++) {
      const x = s.minX + rnd() * (s.maxX - s.minX), z = s.minZ + rnd() * (s.maxZ - s.minZ);
      let ok = pointInShell(s, x, z);
      for (let a = -1; a <= 1 && ok; a += 2) for (let d = -1; d <= 1 && ok; d += 2) {
        ok = pointInShell(s, x + ux * pw * a + vx * pd * d, z + uz * pw * a + vz * pd * d);
      }
      for (const q of placed) if (ok && Math.hypot(x - q[0], z - q[1]) < r + q[2] + 0.4) ok = false;
      if (ok) { placed.push([x, z, r]); return [x, z]; }
    }
    return null;
  };
  const box = (hw, hd, h, c) => {
    const p = place(hw, hd);
    if (p) pushBox(b, p[0], p[1], ux, uz, hw, hd, y, y + h, c);
  };
  const shade = k => [wc[0] * k, wc[1] * k, wc[2] * k];
  // each piece survives one time in four: 75 percent less clutter
  const keep = () => rnd() < 0.25;

  if (wallH > 45 && keep()) {
    // mechanical penthouse and a mast on towers
    box(3 + rnd() * 3, 2.5 + rnd() * 2, 3.5 + rnd() * 2, shade(0.7));
    const p = place(0.5, 0.5);
    if (p) pushBox(b, p[0], p[1], ux, uz, 0.12, 0.12, y, y + 8 + rnd() * 12, [0.03, 0.03, 0.035]);
  }
  // stair bulkhead
  if (wallH > 12 && area > 150 && keep()) box(1.6, 2.3, 2.8, shade(0.75));
  // water tank on some mid-rise roofs
  if (wallH > 14 && wallH <= 45 && rnd() < 0.3 && keep()) {
    const p = place(1.5, 1.5);
    if (p) {
      pushBox(b, p[0], p[1], ux, uz, 1.0, 1.0, y, y + 1.3, [0.04, 0.04, 0.045]);
      pushPrism(b, p[0], p[1], 1.4, y + 1.3, y + 4.0, 8, [0.13, 0.075, 0.04]);
    }
  }
  // air handlers, more on bigger roofs
  const units = Math.min(7, 1 + Math.floor(area / 300));
  for (let i = 0; i < units; i++) {
    if (!keep()) continue;
    const k = 0.12 + rnd() * 0.16;
    box(0.7 + rnd() * 1.3, 0.6 + rnd() * 0.9, 0.8 + rnd() * 1.3, [k, k, k * 1.04]);
  }
}

// SMALL BUILDINGS (config SMALL_BUILDINGS). They stay out of collision.shells, since an open shelter is not indoors.
const smallBuildings = {
  list: [],   // { spec, box, height, groundLow, groundHigh } for the current city

  // The record for a footprint one of the types fits, or null when it should be an ordinary building.
  recordFor(outer, area, tags, hasHoles) {
    if (area >= SMALL_BUILDING_M2 || hasHoles || minHeightOf(tags) > 0) return null;
    const spec = Object.values(SMALL_BUILDINGS).find(s =>
      Object.entries(s.match).some(([key, values]) => values.includes(tags[key])));
    const box = spec && obbOf(outer);
    if (!box) return null;
    const [groundLow, groundHigh] = elevation.span(outer);
    return { spec, box, height: mappedHeightOf(tags) ?? spec.height, groundLow, groundHigh };
  },

  // Is (x, z) inside one? Street lamps and parked cars keep off them.
  covers(x, z) {
    return this.list.some(({ box }) => {
      const dx = x - box.cx, dz = z - box.cz;
      return Math.abs(dx * box.ux + dz * box.uz) < box.hu && Math.abs(dx * box.vx + dz * box.vz) < box.hv;
    });
  },

  // One merged mesh for all of them. Returns their colliders, and files their rain roofs and doorway lanes.
  build(roads) {
    const buf = newBuf(), solids = [];
    for (const { spec, box, height, groundLow, groundHigh } of this.list) {
      const { cx, cz, ux, uz, vx, vz, hu, hv } = box;
      const road = nearestRoad(roads, cx, cz, ROAD_FAR);
      const front = road && (road.x - cx) * vx + (road.z - cz) * vz < 0 ? -1 : 1;
      const at = (x, z) => [cx + ux * x + vx * z * front, cz + uz * x + vz * z * front];
      const wallTop = height - spec.pitch;

      for (const { x: [x0, x1], z: [z0, z1], y: [y0, y1], color, solid, blocksSight, underside } of spec.parts(hu, hv, wallTop)) {
        // parts that stand on the ground reach its lowest point, so none floats on a slope
        const base = y0 === 0 ? groundLow : groundHigh + y0, top = groundHigh + y1;
        const corners = [at(x0, z0), at(x1, z0), at(x1, z1), at(x0, z1)];
        if (color !== undefined) {
          const c = rgb(color), [mx, mz] = at((x0 + x1) / 2, (z0 + z1) / 2);
          pushBox(buf, mx, mz, ux, uz, (x1 - x0) / 2, (z1 - z0) / 2, base, top, c);
          if (underside) pushQuad(buf, ...corners.map(([x, z]) => [x, base, z]), c, [0, -1, 0]);
        }
        if (solid) solids.push({ pts: corners, ...bounds(corners), base, top, tags: null, blocksSight });
      }
      if (spec.pitch) roofOf(buf, box, groundHigh + wallTop, groundHigh + height, 'gabled', rgb(spec.roofColor));
      if (spec.doorway) collision.obstacleThroats.push([...at(0, hv), ...at(0, hv - WALL_T)]);

      // rain stops at the roof; zero room size, since only cabins protect the player from harm
      shelters.list.push({
        cx, cz, cosR: ux, sinR: -uz, minX: -hu, maxX: hu, minZ: -hv, maxZ: hv, topY: groundHigh + height,
        reach: Math.hypot(hu, hv), inHalfX: 0, inHalfZ: 0, floorY: groundHigh, ceilY: groundHigh + wallTop
      });
    }
    const geometry = bufGeom(buf);
    if (geometry) castStaticShadow(addLayer([geometry], litMaterial())).receiveShadow = true;
    return solids;
  }
};

// BUILDING CHUNKS: one facade mesh per BUILDING_CHUNK_M cell, so view and shadow culling skip whole cells. chunkOf gives a
// building's two buffers, walls and roofs.
class FacadeChunks {
  constructor() { this.byCell = new Map(); }

  chunkOf(shell) {
    const key = Math.floor((shell.minX + shell.maxX) / 2 / BUILDING_CHUNK_M) + ',' +
      Math.floor((shell.minZ + shell.maxZ) / 2 / BUILDING_CHUNK_M);
    let chunk = this.byCell.get(key);
    if (!chunk) {
      chunk = { buf: newBuf(), roofBuf: newBuf() };
      chunk.buf.win = []; chunk.roofBuf.win = [];
      // DETAIL prelit corners: both buffers carry the attribute, since a chunk merges them
      chunk.buf.corner = []; chunk.roofBuf.corner = [];
      this.byCell.set(key, chunk);
    }
    return chunk;
  }

  addMeshes() {
    // one facade material shared by every chunk (one program, one set of uniforms)
    const facade = facadeMaterial();
    for (const c of this.byCell.values()) {
      const mesh = addLayer([bufGeom(c.buf), bufGeom(c.roofBuf)].filter(Boolean), facade);
      if (mesh) castStaticShadow(mesh).receiveShadow = true;
    }
  }
}

// A pitched roof starts at the eaves; the walls stop there. roofShape is null for a flat roof.
function pitchedRoofOf(outer, foot, tags, base, top) {
  let roofShape = ROOF_SHAPE[tags['roof:shape']] || null;
  let obb = null, wallTop = top;
  if (roofShape) {
    obb = obbOf(outer);
    // use the oriented box only when its area is close to the footprint's
    if (!obb || foot / obb.area < 0.72) roofShape = null;
  }
  if (roofShape) {
    let rh = parseLength(tags['roof:height'])
      ?? (parseLength(tags['roof:levels']) ?? 0) * METERS_PER_LVL;
    if (!rh) rh = Math.min(Math.max(obb.hv * 0.55, 1.2), 7);
    rh = Math.min(rh, (top - base) - 1.0);
    if (rh >= 0.6) wallTop = top - rh; else roofShape = null;
  }
  return { roofShape, obb, wallTop };
}

// A mapped building as a shell record, its heights, roof and cap (doors and walls come later), or null if it has no usable
// outline or height.
function shellRecord(outer, foot, ring, tags, index) {
  const top = heightOf(tags, foot);
  const base = Math.min(minHeightOf(tags), top - 0.5);
  if (!(top - base > 0.5)) return null;

  const { roofShape, obb, wallTop } = pitchedRoofOf(outer, foot, tags, base, top);
  const holes = (ring.holes || [])
    .map(h => orientRing(dedupeRing(h), false))
    .filter(h => h.length >= 3 && Math.abs(ringArea(h)) >= 1);
  const cap = capOf(outer, holes);
  if (!cap) return null;   // self-intersecting ring; earcut gave up

  // Floor at the highest ground under the footprint so terrain never shows through; plinth down to the lowest.
  const [gLo, gHi] = elevation.span(outer);
  const raised = base > 0.05;
  const b0 = base + gHi;

  return {
    pts: outer, holes, ...bounds(outer), cap,
    base: b0, top: wallTop + gHi, ceil: wallTop + gHi - CEIL_GAP, floor: b0,
    ground: gHi, foot: raised ? b0 : gLo, raised,
    roofTop: top + gHi, roofShape, obb, tags, doors: [], doorTop: 0, throat: null, throats: [],
    R: null, signDoors: null, index
  };
}

// Pass 1: every shell record, so door placement can check neighbours. Small buildings go to smallBuildings instead.
function collectShells(buildings) {
  const list = [];
  smallBuildings.list = [];
  let skipped = 0;
  for (const ring of buildings) {
    const outer = orientRing(dedupeRing(ring.pts), true);
    const foot = outer.length < 3 ? 0 : Math.abs(ringArea(outer)), tags = ring.tags || {};
    if (foot < 4) { skipped++; continue; }
    const small = smallBuildings.recordFor(outer, foot, tags, !!ring.holes);
    if (small) { smallBuildings.list.push(small); continue; }
    const shell = shellRecord(outer, foot, ring, tags, list.length);
    if (shell) list.push(shell);
    else skipped++;
  }
  for (const s of list) {
    const wallH = s.top - s.base;
    let doorH = Math.min(DOOR_H, wallH - 0.3);
    if (doorH < EYE_HEIGHT + HEAD_CLEAR + 0.25) doorH = wallH;
    s.doorTop = s.base + doorH;
    s.R = wallRing(s.pts);
  }
  return { list, skipped };
}

// Signs first: each placed sign puts one doorway on the wall under it.
function placeSigns(list, pois) {
  const signs = [];
  for (const q of collectSigns(list, pois)) {
    if (signs.length >= SIGN_MAX) break;
    const w = q.w, door = signDoor(w, q.edge.i);
    const sg = placeSign(q.edge, q.text, q.kind, w.top, door ? w.doorTop + 0.12 : 0, w.ground);
    if (!sg || !fitSign(sg, signs, w.top)) continue;
    signs.push(sg);
    if (door) {
      if (!w.signDoors) w.signDoors = new Map();
      if (!w.signDoors.has(door.edge)) w.signDoors.set(door.edge, door);
    }
  }
  return signs;
}

// A building's wall colour, its tagged one or a random plain one, slightly varied.
function shellColor(tags) {
  const named = wallColorOf(tags);
  if (named != null) {
    const c = rgb(named), k = 0.9 + Math.random() * 0.12;
    return [c[0] * k, c[1] * k, c[2] * k];
  }
  const t = 0.72 + Math.random() * 0.24;
  return [0.80 * t, 0.78 * t, 0.74 * t];
}

// Every doorway of shell `s`, its signs' and its main one, with their axes for the NPC occupancy grid (s.throats).
function placeDoors(s, roads, entrances) {
  const R = s.R;
  const doors = s.signDoors ? [...s.signDoors.values()] : [];
  const main = chooseDoor(s, R, roads, entrances);
  // one door per wall: a sign's doorway already opens the main door's wall
  if (main.run || !doors.some(d => d.edge === main.edge)) doors.unshift(main);
  s.doors = doors;
  // doorway axes, outer face to inner face, for the NPC occupancy grid
  for (const d of doors) {
    if (d.run) continue;
    const m = (d.d0 + d.d1) / 2;
    const o = alongEdge(R, d.edge, m), q = innerAt(R, d.edge, m);
    s.throats.push([o[0], o[1], q[0], q[1]]);
  }
  s.throat = s.throats[0] || null;
}

const SHELL_COLORS = { innerWall: rgb(0xe4ded2), floor: rgb(0x8f7358), ceiling: rgb(0xf1eee8), trim: rgb(0x4e3d30) };

// Pass 2, one building: walls, caps and roof into its chunk's buffers, floor into floorBuf, colliders into solids.
function buildShell(s, { buf, roofBuf }, floorBuf, solids) {
  const R = s.R, tags = s.tags, wc = shellColor(tags);
  // FACADE: faces pushed with this exact colour array become window walls.
  buf.winCol = wc;
  buf.winData = [s.base, s.top, 0.05 + 0.95 * hash01(s.index)];

  const ctx = { buf, solids, wc, iw: SHELL_COLORS.innerWall, trim: SHELL_COLORS.trim };
  ringWalls(ctx, R, s.doors, s.base, s.top, s.doorTop);
  const HR = s.holes.map(wallRing);
  for (const h of HR) ringWalls(ctx, h, null, s.base, s.top, s.doorTop);
  if (s.base - s.foot > 0.01) {
    ringPlinth(ctx, R, s.foot, s.base);
    for (const h of HR) ringPlinth(ctx, h, s.foot, s.base);
  }
  s.R = null; s.signDoors = null;

  pushCap(buf, s.cap, s.top, wc, [0, 1, 0]);
  pushCap(buf, s.cap, s.ceil, SHELL_COLORS.ceiling, [0, -1, 0]);
  // floor inside the walls (inner outline), so its depth bias never reaches the outer face
  const floorCap = capOf(R.inner, HR.map(h => h.inner)) || s.cap;
  // ground layers are cut away inside the walls, so the floor needs no depth bias
  indoorClip.fill([R.inner, ...HR.map(h => h.inner)]);
  pushCap(floorBuf, floorCap, s.base + FLOOR_Y, SHELL_COLORS.floor, [0, 1, 0]);
  if (s.raised) pushCap(buf, s.cap, s.base, wc, [0, -1, 0]);
  // FACADE: parapet and rooftop plant on flat roofs only.
  if (!s.roofShape) roofDetail(buf, s, R, wc);

  if (s.roofShape) {
    const rcHex = roofColorOf(tags);
    const rc = rcHex != null ? rgb(rcHex) : [wc[0] * 0.72, wc[1] * 0.70, wc[2] * 0.68];
    roofOf(roofBuf, s.obb, s.top, s.roofTop, s.roofShape, rc);
  }
}

// Builds the city's drawn layers, colliders and sight cover from its map features; returns the building counts.
export function buildCity(features) {
  clearLayers();
  const { list, skipped } = collectShells(features.buildings);
  collision.shells = list;
  collision.shellGrid = gridOf(list, GRID_CELL);
  buildShellRaster(list);
  const signs = placeSigns(list, features.pois);

  const roads = roadIndex(features.roads), entrances = pointIndex(features.entrances);
  const chunks = new FacadeChunks(), floorBuf = newBuf(), solids = [];
  indoorClip.begin(list);
  for (const s of list) {
    placeDoors(s, roads, entrances);
    buildShell(s, chunks.chunkOf(s), floorBuf, solids);
  }
  indoorClip.finish();
  chunks.addMeshes();
  const fg = bufGeom(floorBuf);
  const floorMesh = fg ? addLayer([fg], litMaterial()) : null;
  if (floorMesh) floorMesh.receiveShadow = true;

  buildGround(features);
  const trunkSolids = buildTrees(features.trees);
  const barrierBoxes = buildBarriers(features.barriers);
  const smallSolids = smallBuildings.build(roads);
  buildGrid(solids.concat(barrierBoxes, trunkSolids, smallSolids));
  // building walls, tree trunks and the barriers and small buildings marked blocksSight (config) block NPC sight
  cover.add(solids.concat(barrierBoxes.concat(smallSolids).filter(b => b.blocksSight), trunkSolids));
  buildSigns(signs);
  return { count: list.length + smallBuildings.list.length, skipped };
}

// Roads, paths, water and land cover, one mesh per layer for its own depth bias.
function buildGround(features) {
  const areaGeoms = [], greenGeoms = [], waterGeoms = [];
  const roadBuf = newBuf(), pathBuf = newBuf(), waterBuf = newBuf();

  for (const a of features.areas) {
    const hex = AREA_COLOR[a.kind];
    const wet = a.kind === 'water' || a.kind === 'basin' || a.kind === 'reservoir';
    const g = areaGeom(a.pts, wet ? LAYER_Y.water : LAYER_Y.area, rgb(hex));
    if (g) (wet ? waterGeoms : MIX_GREEN_KINDS.has(a.kind) ? greenGeoms : areaGeoms).push(g);
  }

  const waterC = rgb(AREA_COLOR.water);
  for (const w of features.waterways) ribbon(waterBuf, w.pts, w.width, LAYER_Y.water, waterC);
  const wg = bufGeom(waterBuf);
  if (wg) waterGeoms.push(wg);

  const roadC = rgb(ROAD_COLOR), pathC = rgb(PATH_COLOR);
  for (const r of features.roads) {
    const isPath = PATH_KINDS.has(r.kind);
    const width = r.width ?? ROAD_WIDTH[r.kind];
    if (isPath) ribbon(pathBuf, r.pts, width, LAYER_Y.path, pathC);
    else ribbon(roadBuf, r.pts, width, LAYER_Y.road, roadC);
  }
  let rg = bufGeom(roadBuf), pg = bufGeom(pathBuf);

  // flat layers follow the ground; with no terrain they stay as built
  const lay = gs => elevation.active ? gs.map(drape).filter(Boolean) : gs;
  const areas = lay(areaGeoms), greens = lay(greenGeoms);
  for (const g of areas) matchWildGround(g, false);
  for (const g of greens) matchWildGround(g, true);
  // DETAIL ground maps go on last (outermost), over the clips and lamp light
  const areaMesh = addLayer(areas.concat(greens),
    groundDetail(indoorClip.apply(lampLight.apply(waterClip.apply(groundLook.apply(litMaterial(LAYER_BIAS.area), groundLook.AREA)))), SURFACE.natural));
  // the wild ground takes shadows, so land cover must too or it reads lighter than the grass around it
  if (areaMesh) cellCull(areaMesh, true).receiveShadow = true;
  // the wild water's surface (reflective, moving, see-through, both faces), UVs in metres for its normal maps
  wildWater.cityMaps = null;
  const waterMesh = addLayer(lay(waterGeoms), wildWater.cityMaterial(LAYER_BIAS.water));
  if (waterMesh) {
    const p = waterMesh.geometry.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i); uv[i * 2 + 1] = -p.getZ(i); }
    waterMesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    waterMesh.renderOrder = 1;
  }
  // roads and paths take the buildings' and animals' shadows like the ground under them
  const roadMesh = rg ? addLayer(lay([rg]), groundDetail(indoorClip.apply(lampLight.apply(groundLook.apply(litMaterial(LAYER_BIAS.road), groundLook.LAYER))), SURFACE.road)) : null;
  if (roadMesh) cellCull(roadMesh).receiveShadow = true;
  const pathMesh = pg ? addLayer(lay([pg]), groundDetail(indoorClip.apply(lampLight.apply(groundLook.apply(litMaterial(LAYER_BIAS.path), groundLook.LAYER))), SURFACE.path)) : null;
  if (pathMesh) cellCull(pathMesh).receiveShadow = true;
}

// `at` gives the ground height and `add` takes each mesh; the defaults are the city's (its ground, its layers).
// Returns the trunk solids; the caller files them with the obstacle index and cover.
function buildTrees(trees, at = (x, z) => elevation.at(x, z), add = obj => { scene.add(obj); layers.push(obj); }) {
  const solids = [];
  if (!trees.length) return solids;

  const trunkG = new THREE.CylinderGeometry(TREE_TRUNK_TOP_R, TREE_TRUNK_BASE_R, 1, 6);
  trunkG.translate(0, 0.5, 0);
  const crownG = new THREE.IcosahedronGeometry(1, 0);
  // rounded normals (on a unit ball they are the positions), since Tinyworld's needles are shaded smooth
  crownG.setAttribute('normal', crownG.attributes.position.clone());
  const trunkRise = new Float32Array(trees.length * 2), crownRise = new Float32Array(trees.length * 2);
  const tints = new THREE.InstancedBufferAttribute(new Float32Array(trees.length), 1);
  treeLook.setAttributes(trunkG, 0, tints, trunkRise);
  treeLook.setAttributes(crownG, 1, tints, crownRise);
  const material = treeLook.material();
  const trunk = new THREE.InstancedMesh(trunkG, material, trees.length);
  const crown = new THREE.InstancedMesh(crownG, material, trees.length);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  for (let i = 0; i < trees.length; i++) {
    const t = trees[i];
    const tags = t.tags || null;
    const h = Math.min(Math.max(parseLength(tags && tags.height) ?? (4.5 + Math.random() * 4), 2), 30);
    const crownR = Math.min(Math.max((parseLength(tags && tags.diameter_crown) ?? h * 0.55) / 2, 0.6), h * 0.45);
    const trunkH = Math.max(h - crownR * 1.5, 0.5);
    const crownY = trunkH + crownR * 0.55, crownHalfH = crownR * 1.15, treeTop = crownY + crownHalfH;

    e.set(0, Math.random() * Math.PI * 2, 0);
    q.setFromEuler(e);

    const gy = at(t.x, t.z);
    pos.set(t.x, gy, t.z);
    scl.set(1, trunkH, 1);
    trunk.setMatrixAt(i, m.compose(pos, q, scl));

    pos.set(t.x, gy + crownY, t.z);
    scl.set(crownR, crownHalfH, crownR);
    crown.setMatrixAt(i, m.compose(pos, q, scl));
    // where each piece sits within the whole tree, 0 at the foot to 1 at the top
    trunkRise.set([0, trunkH / treeTop], i * 2);
    crownRise.set([crownY / treeTop, crownHalfH / treeTop], i * 2);
    tints.array[i] = Math.random();
    solids.push(poleSolid(t.x, t.z, TREE_TRUNK_SOLID_R, gy, gy + treeTop));
  }

  trunk.instanceMatrix.needsUpdate = true;
  crown.instanceMatrix.needsUpdate = true;
  trunk.frustumCulled = false;
  crown.frustumCulled = false;
  castStaticShadow(trunk).receiveShadow = true;
  castStaticShadow(crown).receiveShadow = true;
  add(trunk);
  add(crown);
  invalidate();
  return solids;
}

// Walls, fences and hedges; each segment is also a thin collision footprint.
function buildBarriers(list) {
  const geoms = [], boxes = [];

  for (const b of list) {
    const spec = BARRIER[b.kind];
    const h = Math.min(Math.max(b.height ?? spec.h, 0.4), 12);
    const c = rgb(spec.color);

    for (let i = 0; i < b.pts.length - 1; i++) {
      const [ax, az] = b.pts[i], [bx, bz] = b.pts[i + 1];
      // on terrain, long runs step down the slope in ELEV_STEP * 2 pieces
      const run = Math.hypot(bx - ax, bz - az);
      const parts = elevation.active ? Math.max(1, Math.ceil(run / (ELEV_STEP * 2))) : 1;
      for (let k = 0; k < parts; k++) {
        const x0 = ax + (bx - ax) * k / parts, z0 = az + (bz - az) * k / parts;
        const x1 = ax + (bx - ax) * (k + 1) / parts, z1 = az + (bz - az) * (k + 1) / parts;
        const dx = x1 - x0, dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        if (len < 0.2) continue;

        const g0 = elevation.at(x0, z0), g1 = elevation.at(x1, z1);
        const base = Math.min(g0, g1), top = (g0 + g1) / 2 + h;

        const g = new THREE.BoxGeometry(len, top - base, spec.t);
        g.deleteAttribute('uv');
        g.rotateY(Math.atan2(-dz, dx));
        g.translate((x0 + x1) / 2, (base + top) / 2, (z0 + z1) / 2);
        geoms.push(tint(nonIndexed(g), c));

        const t = Math.max(spec.t, 0.25) / 2;
        const nx = -dz / len * t, nz = dx / len * t;
        const pts = [[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]];
        boxes.push({ pts, ...bounds(pts), base, top, tags: null, blocksSight: spec.blocksSight });
      }
    }
  }

  const barriers = addLayer(geoms, litMaterial());
  if (barriers) barriers.receiveShadow = true;
  return boxes;
}

// Turn, in radians, that faces something at (x, z) toward the nearest sidewalk or path, or a random turn when none is
// within ROAD_FAR. `walkways` comes from roadIndex. The near search comes first since it is far cheaper.
function facingWalkway(walkways, x, z) {
  const walk = nearestRoad(walkways, x, z, ROAD_NEAR) ?? nearestRoad(walkways, x, z, ROAD_FAR);
  return walk ? Math.atan2(walk.x - x, walk.z - z) : Math.random() * Math.PI * 2;
}

function buildProps(list, roads) {
  const geoms = [];
  // Zero width measures to the middle of each path, so a bench standing on one still has a direction to face
  const walkways = roadIndex(roads.filter(r => PATH_KINDS.has(r.kind)).map(r => ({ ...r, width: 0 })));

  const wood = rgb(0x9b7648), iron = rgb(0x4d5157), hydrant = rgb(0xc0392b);

  // street lamps are built by streets.build
  for (const p of list) {
    const gy = elevation.at(p.x, p.z);
    if (p.kind === 'bench') {
      const yaw = facingWalkway(walkways, p.x, p.z);
      const s = Math.sin(yaw), co = Math.cos(yaw);
      geoms.push(box(1.7, 0.09, 0.5, p.x, gy + 0.46, p.z, yaw, wood));
      geoms.push(box(1.7, 0.38, 0.07, p.x - s * 0.21, gy + 0.68, p.z - co * 0.21, yaw, wood));
      geoms.push(box(0.07, 0.44, 0.44, p.x + co * 0.72, gy + 0.22, p.z - s * 0.72, yaw, iron));
      geoms.push(box(0.07, 0.44, 0.44, p.x - co * 0.72, gy + 0.22, p.z + s * 0.72, yaw, iron));
    } else if (p.kind === 'hydrant') {
      geoms.push(cyl(0.13, 0.16, 0.62, p.x, gy, p.z, hydrant));
      geoms.push(cyl(0.09, 0.13, 0.12, p.x, gy + 0.62, p.z, hydrant));
    }
  }

  const props = addLayer(geoms, litMaterial());
  if (props) props.receiveShadow = true;
}

// ELEVATION: one height grid per city every ELEV_STEP m; elevation.at(x, z) is 0 without terrain.
export const elevation = {
  active: false, half: 0, step: ELEV_STEP, n: 0, data: null, min: 0, max: 0,

  set(g) {
    if (!g) { this.clear(); return; }
    Object.assign(this, g);
    this.active = true;
  },
  reset() { this.clear(); },   // teardownWorld's entry
  clear() {
    this.active = false; this.data = null; this.n = 0; this.min = 0; this.max = 0;
  },

  at(x, z) {
    if (!this.active) return 0;
    const n = this.n, last = n - 1;
    let fx = (x + this.half) / this.step, fz = (z + this.half) / this.step;
    fx = fx < 0 ? 0 : fx > last ? last : fx;
    fz = fz < 0 ? 0 : fz > last ? last : fz;
    const i = Math.min(Math.floor(fx), last - 1), j = Math.min(Math.floor(fz), last - 1);
    const tx = fx - i, tz = fz - j, d = this.data, k = j * n + i;
    // Each grid square is two flat triangles, split where tx + tz = 1, exactly as terrainGrid's mesh draws it. Feet,
    // roads and buildings all read this, so they meet the ground that is seen.
    if (tx + tz <= 1) return d[k] + (d[k + 1] - d[k]) * tx + (d[k + n] - d[k]) * tz;
    const far = d[k + n + 1];
    return far + (d[k + n] - far) * (1 - tx) + (d[k + 1] - far) * (1 - tz);
  },

  // Writes the ground's upward direction at (x, z) to out[o..o + 2]. Taken across a whole step on each side, so shading
  // flows over the triangles instead of showing each one.
  normalAt(x, z, out, o) {
    const st = this.step;
    const nx = this.at(x - st, z) - this.at(x + st, z), nz = this.at(x, z - st) - this.at(x, z + st), ny = 2 * st;
    const len = Math.hypot(nx, ny, nz);
    out[o] = nx / len; out[o + 1] = ny / len; out[o + 2] = nz / len;
  },

  // Lowest and highest ground under a footprint, from corners plus interior samples.
  span(pts) {
    if (!this.active) return [0, 0];
    let lo = Infinity, hi = -Infinity;
    const take = h => { if (h < lo) lo = h; if (h > hi) hi = h; };
    for (const [x, z] of pts) take(this.at(x, z));
    const b = bounds(pts), st = this.step;
    for (let z = b.minZ + st / 2; z < b.maxZ; z += st) {
      for (let x = b.minX + st / 2; x < b.maxX; x += st) {
        if (pointInRing(pts, x, z)) take(this.at(x, z));
      }
    }
    return [lo, hi];
  }
};

// The part of a convex polygon of [u, v] points where a * u + b * v >= c.
function clipPolygon(polygon, a, b, c) {
  const kept = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    const dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp >= 0) kept.push(p);
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
      const t = dp / (dp - dq);
      kept.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return kept;
}

// Lays a flat layer (one height and colour per triangle) on the ground. Every triangle is cut along the ground mesh's
// own triangles, so each piece lies flat on the one under it and the ground cannot show through on a slope.
function drape(g) {
  const P = g.attributes.position.array, C = g.attributes.color.array;
  const { half, step } = elevation, last = elevation.n - 1;
  let pos = new Float32Array(Math.max(1024, P.length * 2)), col = new Float32Array(pos.length), nor = new Float32Array(pos.length);
  let n = 0;
  const grown = array => { const bigger = new Float32Array(array.length * 2); bigger.set(array); return bigger; };

  const emit = (polygon, t) => {
    for (let k = 1; k < polygon.length - 1; k++) {
      const [a, b, c] = [polygon[0], polygon[k], polygon[k + 1]];
      if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) < 1e-9) continue;   // no area
      if (n + 9 > pos.length) { pos = grown(pos); col = grown(col); nor = grown(nor); }
      for (const [u, v] of [a, b, c]) {
        const x = u * step - half, z = v * step - half;
        pos[n] = x; pos[n + 1] = P[t + 1] + elevation.at(x, z); pos[n + 2] = z;
        col[n] = C[t]; col[n + 1] = C[t + 1]; col[n + 2] = C[t + 2];
        elevation.normalAt(x, z, nor, n);
        n += 3;
      }
    }
  };

  for (let t = 0; t < P.length; t += 9) {
    // in grid squares, where the ground's triangle edges are whole u, whole v and whole u + v
    const triangle = [0, 3, 6].map(k => [(P[t + k] + half) / step, (P[t + k + 2] + half) / step]);
    const us = triangle.map(p => p[0]), vs = triangle.map(p => p[1]);
    const i0 = Math.max(0, Math.floor(Math.min(...us))), i1 = Math.min(last - 1, Math.floor(Math.max(...us)));
    for (let i = i0; i <= i1; i++) {
      const column = clipPolygon(clipPolygon(triangle, 1, 0, i), -1, 0, -i - 1);
      if (column.length < 3) continue;
      const cv = column.map(p => p[1]);
      const j0 = Math.max(0, Math.floor(Math.min(...cv))), j1 = Math.min(last - 1, Math.floor(Math.max(...cv)));
      for (let j = j0; j <= j1; j++) {
        const square = clipPolygon(clipPolygon(column, 0, 1, j), 0, -1, -j - 1);
        // a square this close to flat needs no diagonal cut, which saves triangles on level streets
        const k = j * (last + 1) + i, D = elevation.data;
        if (Math.abs(D[k] + D[k + last + 2] - D[k + 1] - D[k + last + 1]) < ELEV_FLAT_M) { emit(square, t); continue; }
        emit(clipPolygon(square, -1, -1, -i - j - 1), t);
        emit(clipPolygon(square, 1, 1, i + j + 1), t);
      }
    }
  }
  g.dispose();
  if (!n) return null;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos.slice(0, n), 3));
  out.setAttribute('color', new THREE.BufferAttribute(col.slice(0, n), 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor.slice(0, n), 3));
  return out;
}

// Grid mesh over [-half, half] at ELEV_STEP, lifted onto the terrain; flat terrain gives one quad.
function terrainGrid(westX, eastX, northZ, southZ, y) {
  const segX = elevation.active ? Math.max(1, Math.round((eastX - westX) / ELEV_STEP)) : 1;
  const segZ = elevation.active ? Math.max(1, Math.round((southZ - northZ) / ELEV_STEP)) : 1;
  const g = new THREE.PlaneGeometry(eastX - westX, southZ - northZ, segX, segZ);
  g.rotateX(-Math.PI / 2);
  g.translate((westX + eastX) / 2, y, (northZ + southZ) / 2);
  if (elevation.active) {
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) a.setY(i, y + elevation.at(a.getX(i), a.getZ(i)));
    g.computeVertexNormals();
  }
  return g;
}

// Plain ground over the area plus margin, drawn by ground cell; `paint(geometry)` gives the slope-painted material and forces the base when flat.
export function buildTerrainBase(radius, paint = null) {
  ground.position.y = elevation.active ? elevation.min - 0.3 : 0;
  if (!elevation.active && !paint) return;
  const h = elevation.active ? Math.min(radius + ELEV_MARGIN, elevation.half) : radius;
  const g = terrainGrid(-h, h, -h, h, -0.02);
  const mat = groundDetail(lampLight.apply(waterClip.apply(paint ? paint(g) : new THREE.MeshLambertMaterial({ color: 0x5c5f57 }))), SURFACE.natural);
  const mesh = cellCull(new THREE.Mesh(g, mat), false, TERRAIN_CELL_M);
  mesh.receiveShadow = true;
  scene.add(mesh);
  layers.push(mesh);
  invalidate();
}

// SIGNAGE

// Outward normal and midpoint of a footprint edge (winding checked against the ring).
function edgeOutward(pts, i) {
  const j = (i + 1) % pts.length;
  const [x0, z0] = pts[i], [x1, z1] = pts[j];
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 1e-4) return null;
  let nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  if (pointInRing(pts, mx + nx * 0.2, mz + nz * 0.2)) { nx = -nx; nz = -nz; }
  return { i, mx, mz, nx, nz, len };
}

function longestEdge(pts) {
  const i = longestEdgeIndex(pts);
  return i < 0 ? null : edgeOutward(pts, i);
}

function edgeNearest(pts, x, z) {
  let bi = -1, best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    const dx = xj - xi, dz = zj - zi;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((x - xi) * dx + (z - zi) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = xi + dx * t, pz = zi + dz * t;
    const d = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d < best) { best = d; bi = i; }
  }
  return bi < 0 ? null : edgeOutward(pts, bi);
}

// `lift`: lowest the sign may hang (above a doorway); `ground`: level heights are measured from.
function placeSign(edge, text, kind, eaves, lift, ground = 0) {
  if (!edge || !text) return null;
  const h = kind === 'number' ? 0.3 : 0.55;
  let y = ground + (kind === 'number'
    ? Math.min(2.1, eaves - ground - 0.25)
    : Math.min(3.1, eaves - ground - 0.45));
  if (lift && y - h / 2 < lift) {
    y = lift + h / 2;
    if (y + h / 2 > eaves - 0.05) return null;
  }
  if (y - h / 2 < ground + 0.3) return null;
  if (edge.len < (kind === 'number' ? 0.8 : 1.6)) return null;
  return {
    x: edge.mx + edge.nx * 0.07, y, z: edge.mz + edge.nz * 0.07,
    nx: edge.nx, nz: edge.nz, h, text: String(text), kind
  };
}

// Sign requests { w, edge, text, kind }: names on the longest wall, POIs on their building's wall.
function collectSigns(walls, pois) {
  const names = [], numbers = [];

  for (const w of walls) {
    const tags = w.tags;
    const label = signLabel(tags);
    const edge = longestEdge(w.pts);
    if (!edge) continue;
    if (label) names.push({ w, edge, text: label, kind: 'name' });
    if (tags['addr:housenumber']) numbers.push({ w, edge, text: tags['addr:housenumber'], kind: 'number' });
  }

  // Candidates from the shell grid; sorting keeps ties and the early break identical to a full scan.
  const REACH = 15;
  const cand = [];
  const mark = new Uint32Array(walls.length);
  let stamp = 0;
  for (const p of pois || []) {
    let hit = null, best = Infinity;
    stamp++;
    cand.length = 0;
    const cx0 = Math.floor((p.x - REACH) / GRID_CELL), cx1 = Math.floor((p.x + REACH) / GRID_CELL);
    const cz0 = Math.floor((p.z - REACH) / GRID_CELL), cz1 = Math.floor((p.z + REACH) / GRID_CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const bucket = collision.shellGrid.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (const idx of bucket) {
          if (mark[idx] === stamp) continue;
          mark[idx] = stamp;
          cand.push(idx);
        }
      }
    }
    cand.sort((a, b) => a - b);
    for (const idx of cand) {
      const w = walls[idx];
      if (p.x < w.minX - REACH || p.x > w.maxX + REACH ||
        p.z < w.minZ - REACH || p.z > w.maxZ + REACH) continue;
      const inside = pointInShell(w, p.x, p.z);
      const c = closestOnRing(w.pts, p.x, p.z);
      const d = inside ? 0 : c.d;
      if (d < best) { best = d; hit = w; }
      if (inside) break;
    }
    if (!hit) continue;
    const edge = edgeNearest(hit.pts, p.x, p.z);
    if (edge) names.push({ w: hit, edge, text: p.label, kind: 'name' });
  }

  return names.concat(numbers);
}

// Text as drawn in its atlas cell (font size, clipped text, width), measured once at placement.
const signMeasure = document.createElement('canvas').getContext('2d');
function signMetrics(text, kind) {
  const PAD = 10, maxW = SIGN_CELL_W - PAD * 2;
  let size = kind === 'number' ? 30 : 26;
  signMeasure.font = `${size}px ${SIGN_FONT}`;
  let w = signMeasure.measureText(text).width;
  if (w > maxW) {
    size = Math.max(13, Math.floor(size * maxW / w));
    signMeasure.font = `${size}px ${SIGN_FONT}`;
    w = signMeasure.measureText(text).width;
    while (w > maxW && text.length > 2) {
      text = text.slice(0, -2) + '\u2026';
      w = signMeasure.measureText(text).width;
    }
  }
  return { text, size, used: Math.min(SIGN_CELL_W, Math.ceil(w + PAD * 2)) };
}

function signsOverlap(a, b) {
  if (a.nx * b.nx + a.nz * b.nz < 0.9) return false;
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(dx * a.nx + dz * a.nz) > 0.3) return false;
  const along = Math.abs(dx * a.nz - dz * a.nx);
  if (along >= a.hw + b.hw + 0.05) return false;
  return Math.abs(b.y - a.y) < (a.h + b.h) / 2 + 0.04;
}

// Place a sign above any already on the wall; false if it runs out of wall or the label is already there.
function fitSign(sg, placed, eaves) {
  sg.m = signMetrics(sg.text, sg.kind);
  sg.hw = sg.h * (sg.m.used / SIGN_CELL_H) / 2;
  for (let guard = 0; guard < 16; guard++) {
    const hit = placed.find(o => signsOverlap(o, sg));
    if (!hit) return true;
    if (hit.text === sg.text) return false;
    sg.y = hit.y + (hit.h + sg.h) / 2 + 0.08;
    if (sg.y + sg.h / 2 > eaves - 0.05) return false;
  }
  return false;
}

// All labels share one atlas canvas, so a city's signs are one mesh.
function buildSigns(signs) {
  if (!signs.length) return;

  const rows = Math.ceil(signs.length / SIGN_COLS);
  const cv = document.createElement('canvas');
  cv.width = SIGN_COLS * SIGN_CELL_W;
  cv.height = rows * SIGN_CELL_H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const buf = { pos: [], uv: [] };
  const PAD = 10;

  for (let i = 0; i < signs.length; i++) {
    const s = signs[i];
    const ox = (i % SIGN_COLS) * SIGN_CELL_W;
    const oy = ((i / SIGN_COLS) | 0) * SIGN_CELL_H;

    const { text, size, used } = s.m;
    ctx.font = `${size}px ${SIGN_FONT}`;
    ctx.fillStyle = s.kind === 'number' ? '#e8e4dc' : '#1b1f27';
    ctx.fillRect(ox, oy, used, SIGN_CELL_H);
    ctx.fillStyle = s.kind === 'number' ? '#20242c' : '#e8e4dc';
    ctx.fillText(text, ox + PAD, oy + SIGN_CELL_H / 2);

    const u0 = ox / cv.width, u1 = (ox + used) / cv.width;
    const v1 = 1 - oy / cv.height, v0 = 1 - (oy + SIGN_CELL_H) / cv.height;

    const rx = s.nz, rz = -s.nx;
    const hw = s.hw, hh = s.h / 2;
    const bl = [s.x - rx * hw, s.y - hh, s.z - rz * hw];
    const br = [s.x + rx * hw, s.y - hh, s.z + rz * hw];
    const tr = [s.x + rx * hw, s.y + hh, s.z + rz * hw];
    const tl = [s.x - rx * hw, s.y + hh, s.z - rz * hw];

    buf.pos.push(...bl, ...br, ...tr, ...bl, ...tr, ...tl);
    buf.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex }));
  scene.add(mesh);
  layers.push(mesh);
  invalidate();
}

// Grocery stores, hospitals and the rest; `entry` is the building's doorway, a reachable point.
const places = {
  list: [],                      // { x, z, kind, name, building, entry }
  byKind: {},

  build(features) {
    this.list.length = 0;
    this.byKind = {};
    for (const kind of Object.keys(PLACE_KINDS)) this.byKind[kind] = [];
    const seen = new Set();
    for (const p of features.places) {
      const building = shellAt(p.x, p.z);
      // one entry per kind per building: a node and its outline often both map it
      if (building >= 0) {
        const key = `${p.kind}:${building}`;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      const t = building >= 0 ? collision.shells[building].throat : null;
      const entry = t ? [t[0], t[1]] : null;
      this.list.push({ x: p.x, z: p.z, kind: p.kind, name: p.name || null, building, entry });
      this.byKind[p.kind].push(entry || [p.x, p.z]);
    }
  }
};

// FOOD BOX PLACING: a crate for each place that stocks food, by its doorway, at its mapped point, or outdoors by chance.
// After places.build and buildSidewalks: needs the shells, floors and sidewalks.
function placeFoodBoxes(city) {
  foodBoxes.clear();
  foodBoxes.outdoorGround = () => {
    const at = outdoorPoint(city);
    return at && [at[0], elevation.at(at[0], at[1]), at[1]];
  };
  const perShell = new Map();
  for (const p of places.list) {
    if (!FOOD_BOX_KINDS[p.kind]) continue;
    const slots = [];
    const add = (x, z) => {
      const i = shellAt(x, z);
      const floor = i >= 0 && !collision.shells[i].raised ? collision.shells[i].floor + FLOOR_Y : elevation.at(x, z);
      slots.push([x, floor + FOOD_BOX_SIZE / 2, z]);
    };
    const s = p.building >= 0 ? collision.shells[p.building] : null;
    const t = s ? s.throat : null;
    if (t) {
      // just inside the door, alternating sides, so the doorway stays clear
      const n0 = perShell.get(p.building) || 0;
      perShell.set(p.building, n0 + FOOD_BOX_SLOTS);
      const dx = t[2] - t[0], dz = t[3] - t[1], L = Math.hypot(dx, dz) || 1;
      const ux = dx / L, uz = dz / L;
      for (let k = 0; k < FOOD_BOX_SLOTS; k++) {
        const n = n0 + k;
        const side = (n % 2 ? -1 : 1) * (1.2 + Math.floor(n / 2) * 0.9);
        const bx = t[2] + ux * 1.4 - uz * side, bz = t[3] + uz * 1.4 + ux * side;
        if (pointInShell(s, bx, bz)) add(bx, bz);
      }
      if (!slots.length && pointInShell(s, t[2] + ux * 0.9, t[3] + uz * 0.9)) add(t[2] + ux * 0.9, t[3] + uz * 0.9);
    }
    // no usable doorway: a short row at the mapped point
    if (!slots.length) {
      for (let k = 0; k < FOOD_BOX_SLOTS; k++) add(p.x + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 0.9, p.z);
    }
    foodBoxes.addPlace(p.kind, slots);
  }
  addFoodBoxMesh();
}

// A dry point in the city that is not inside a building, mostly along sidewalks; null if none turns up.
function outdoorPoint(city) {
  const b = city.bounds;
  for (let k = 0; k < 20; k++) {
    const q = city.segs.length && Math.random() < 0.8 ? city.sidewalkPoint() : city.anyPoint();
    if (q[0] < b.minX || q[0] > b.maxX || q[1] < b.minZ || q[1] > b.maxZ) continue;
    if (shellAt(q[0], q[1]) >= 0 || city.isWater(q[0], q[1])) continue;
    return q;
  }
  return null;
}

// The crates' instanced mesh (null without crates) and the crate indexes last written to it (foodBoxView).
export const foodBoxMesh = { mesh: null, shown: [] };

// One instanced mesh, kept in `layers` so clearLayers frees it with the city.
function addFoodBoxMesh() {
  if (!foodBoxes.list.length) return;
  const g = new THREE.BoxGeometry(FOOD_BOX_SIZE, FOOD_BOX_SIZE, FOOD_BOX_SIZE);
  const m = new THREE.MeshLambertMaterial({ color: 0x7a5230 });
  const mesh = new THREE.InstancedMesh(g, m, foodBoxes.list.length);
  // culled per crate by foodBoxView, like the animals, so three's whole-mesh test is off
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  layers.push(mesh);
  foodBoxMesh.mesh = mesh;
  foodBoxMesh.shown.length = 0;
  foodBoxes.dirty = true;
}

function clearFoodBoxes() {
  foodBoxes.clear();
  foodBoxMesh.mesh = null;
}

// WATER CLIP: ground fragments over painted water are discarded (shore cells kept), so ground never pokes through it.
export const waterClip = {
  WET_MIN: 2,                    // shore distance (half cells) above which the ground is cut away
  dry: null, tex: null,
  uniforms: { uWetMap: { value: null }, uWetRect: { value: new THREE.Vector4(0, 0, 0, 0) } },

  reset() {
    if (this.tex) { this.tex.dispose(); this.tex = null; }
    if (!this.dry) {
      this.dry = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat);
      this.dry.needsUpdate = true;
    }
    this.uniforms.uWetMap.value = this.dry;
    this.uniforms.uWetRect.value.set(0, 0, 0, 0);
  },

  // from cityWater once its shore distances are built
  set(w) {
    this.reset();
    if (!w.cols || !w.rows) return;
    const data = new Uint8Array(w.cols * w.rows);
    let any = false;
    for (let i = 0; i < data.length; i++) if (w.dist[i] > this.WET_MIN) { data[i] = 255; any = true; }
    if (!any) return;
    const tex = new THREE.DataTexture(data, w.cols, w.rows, THREE.RedFormat);
    tex.unpackAlignment = 1;
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    this.tex = tex;
    this.uniforms.uWetMap.value = tex;
    this.uniforms.uWetRect.value.set(w.x0, w.z0, 1 / (w.cols * WATER_CELL), 1 / (w.rows * WATER_CELL));
  },

  // Adds the discard to a built-in material, keeping any onBeforeCompile it already has.
  apply(mat) {
    if (!this.uniforms.uWetMap.value) this.reset();
    const prev = mat.onBeforeCompile;
    const u = this.uniforms;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      sh.uniforms.uWetMap = u.uWetMap;
      sh.uniforms.uWetRect = u.uWetRect;
      sh.vertexShader = 'varying vec2 vWetXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vWetXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = 'uniform sampler2D uWetMap;\nuniform vec4 uWetRect;\nvarying vec2 vWetXZ;\n' +
        sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec2 wuv = (vWetXZ - uWetRect.xy) * uWetRect.zw;
    if (wuv.x > 0.0 && wuv.y > 0.0 && wuv.x < 1.0 && wuv.y < 1.0 && texture2D(uWetMap, wuv).r > 0.5) discard;
  }`);
    };
    mat.customProgramCacheKey = () => 'wetclip|' + prev.toString();
    return mat;
  }
};
export const indoorClip = {
  empty: null, tex: null, data: null, x0: 0, z0: 0, cols: 0, rows: 0, cell: INDOOR_CELL,
  uniforms: { uIndoorMap: { value: null }, uIndoorRect: { value: new THREE.Vector4(0, 0, 0, 0) } },

  reset() {
    if (this.tex) { this.tex.dispose(); this.tex = null; }
    if (!this.empty) {
      this.empty = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat);
      this.empty.needsUpdate = true;
    }
    this.data = null; this.cols = this.rows = 0;
    this.uniforms.uIndoorMap.value = this.empty;
    this.uniforms.uIndoorRect.value.set(0, 0, 0, 0);
  },

  // a mask over every building's bounds, coarsened if needed to fit the GPU's texture limit
  begin(list) {
    this.reset();
    if (!list.length) return;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const s of list) {
      if (s.minX < minX) minX = s.minX; if (s.maxX > maxX) maxX = s.maxX;
      if (s.minZ < minZ) minZ = s.minZ; if (s.maxZ > maxZ) maxZ = s.maxZ;
    }
    const lim = renderer.capabilities.maxTextureSize;
    const cell = Math.max(INDOOR_CELL, (maxX - minX + 2) / lim, (maxZ - minZ + 2) / lim);
    this.cell = cell;
    this.x0 = minX - 1; this.z0 = minZ - 1;
    this.cols = Math.min(lim, Math.ceil((maxX - minX + 2) / cell));
    this.rows = Math.min(lim, Math.ceil((maxZ - minZ + 2) / cell));
    this.data = new Uint8Array(this.cols * this.rows);
  },

  // even-odd scanline fill of one building's inner outline and its courtyard outlines
  fill(rings) {
    if (!this.data) return;
    let zMin = Infinity, zMax = -Infinity;
    for (const p of rings[0]) { if (p[1] < zMin) zMin = p[1]; if (p[1] > zMax) zMax = p[1]; }
    const cell = this.cell, cols = this.cols;
    const r0 = Math.max(0, Math.floor((zMin - this.z0) / cell));
    const r1 = Math.min(this.rows - 1, Math.floor((zMax - this.z0) / cell));
    const xs = [];
    for (let r = r0; r <= r1; r++) {
      const zc = this.z0 + (r + 0.5) * cell;
      xs.length = 0;
      for (const pts of rings) {
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
          if ((zi > zc) !== (zj > zc)) xs.push(xi + (zc - zi) * (xj - xi) / (zj - zi));
        }
      }
      xs.sort((a, b) => a - b);
      const row = r * cols;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - this.x0) / cell - 0.5));
        const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - this.x0) / cell - 0.5));
        for (let c = c0; c <= c1; c++) this.data[row + c] = 255;
      }
    }
  },

  finish() {
    if (!this.data) return;
    const tex = new THREE.DataTexture(this.data, this.cols, this.rows, THREE.RedFormat);
    tex.unpackAlignment = 1;
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    this.tex = tex;
    this.uniforms.uIndoorMap.value = tex;
    this.uniforms.uIndoorRect.value.set(this.x0, this.z0, 1 / (this.cols * this.cell), 1 / (this.rows * this.cell));
    this.data = null;
  },

  // Adds the discard to a built-in material, keeping any onBeforeCompile it already has.
  apply(mat) {
    if (!this.uniforms.uIndoorMap.value) this.reset();
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    const u = this.uniforms;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      sh.uniforms.uIndoorMap = u.uIndoorMap;
      sh.uniforms.uIndoorRect = u.uIndoorRect;
      sh.vertexShader = 'varying vec2 vIndoorXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vIndoorXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = 'uniform sampler2D uIndoorMap;\nuniform vec4 uIndoorRect;\nvarying vec2 vIndoorXZ;\n' +
        sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec2 iuv = (vIndoorXZ - uIndoorRect.xy) * uIndoorRect.zw;
    if (iuv.x > 0.0 && iuv.y > 0.0 && iuv.x < 1.0 && iuv.y < 1.0 && texture2D(uIndoorMap, iuv).r > 0.5) discard;
  }`);
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + '|indoor';
    return mat;
  }
};

// Painted water in a 1 m mask with roads stamped dry (bridges); its bed deepens from the shore up to MAX_DEPTH.
export const cityWater = {
  MAX_DEPTH: 4,                  // metres of water at the deepest
  SHORE_SLOPE: 0.35,
  BED_SINK: 0.05,
  BED_STEP: 2,                   // metres between bed mesh vertices
  BED_MAX_TRIS: 300000,
  BED_COLOR: 0x4b5a48,
  locations: [],
  mask: new Uint8Array(0), x0: 0, z0: 0, cols: 0, rows: 0,
  // Chamfer distance to shore in half cells (0 = dry), from water before roads were stamped, so beds run under bridges.
  dist: new Uint8Array(0),

  reset() { this.clear(); },   // teardownWorld's entry
  clear() {
    this.mask = new Uint8Array(0); this.dist = new Uint8Array(0); this.cols = this.rows = 0; this.locations = [];
  },

  wetAt(x, z) {
    const c = Math.floor((x - this.x0) / WATER_CELL);
    const r = Math.floor((z - this.z0) / WATER_CELL);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return false;
    return this.mask[r * this.cols + c] === 1;
  },

  // depth of one cell centre; dry cells and cells off the grid are 0
  cellDepth(c, r) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 0;
    const v = this.dist[r * this.cols + c];
    return v ? Math.min(this.MAX_DEPTH, (v * 0.5 - 0.5) * this.SHORE_SLOPE) : 0;
  },

  // depth of the bed under the surface, bilinear between cell centres (ignores bridges)
  bedDepthAt(x, z) {
    if (!this.dist.length) return 0;
    const fx = (x - this.x0) / WATER_CELL - 0.5, fz = (z - this.z0) / WATER_CELL - 0.5;
    const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r;
    const a = this.cellDepth(c, r), b = this.cellDepth(c + 1, r);
    const d = this.cellDepth(c, r + 1), e = this.cellDepth(c + 1, r + 1);
    const top = a + (b - a) * tx, bot = d + (e - d) * tx;
    return top + (bot - top) * tz;
  },

  // water depth at a point: 0 on land and on bridges
  depthAt(x, z) { return this.wetAt(x, z) ? this.bedDepthAt(x, z) : 0; },

  build(features, minX, minZ, maxX, maxZ) {
    this.x0 = minX; this.z0 = minZ;
    this.cols = Math.ceil((maxX - minX) / WATER_CELL);
    this.rows = Math.ceil((maxZ - minZ) / WATER_CELL);
    this.mask = new Uint8Array(this.cols * this.rows);

    for (const a of features.areas) {
      if (a.kind === 'water' || a.kind === 'basin' || a.kind === 'reservoir') this.fillRing(a.pts);
    }
    for (const w of features.waterways) this.stampLine(w.pts, w.width / 2, 1);
    this.buildDist();
    for (const r of features.roads) this.stampLine(r.pts, (r.width ?? ROAD_WIDTH[r.kind]) / 2, 0);

    // perception targets: coarse, capped sample of wet cells
    const pts = [];
    const every = 10;
    for (let r = every >> 1; r < this.rows; r += every) {
      for (let c = every >> 1; c < this.cols; c += every) {
        if (this.mask[r * this.cols + c]) {
          const x = this.x0 + (c + 0.5) * WATER_CELL, z = this.z0 + (r + 0.5) * WATER_CELL;
          pts.push([x, z, elevation.at(x, z)]);
        }
      }
    }
    const cap = 400;
    const stride = Math.max(1, Math.ceil(pts.length / cap));
    this.locations = stride === 1 ? pts : pts.filter((_, i) => i % stride === 0);
  },

  // Two-pass chamfer distance (2 straight, 3 diagonal) to the nearest dry cell; off-grid is dry, so water shoals at edges.
  buildDist() {
    const cols = this.cols, rows = this.rows, m = this.mask;
    const d = this.dist = new Uint8Array(cols * rows);
    for (let i = 0; i < d.length; i++) d[i] = m[i] ? 255 : 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (!d[i]) continue;
        const up = r > 0, lf = c > 0, rt = c < cols - 1;
        let v = d[i];
        v = Math.min(v, (lf ? d[i - 1] : 0) + 2, (up ? d[i - cols] : 0) + 2,
          (up && lf ? d[i - cols - 1] : 0) + 3, (up && rt ? d[i - cols + 1] : 0) + 3);
        d[i] = v;
      }
    }
    for (let r = rows - 1; r >= 0; r--) {
      for (let c = cols - 1; c >= 0; c--) {
        const i = r * cols + c;
        if (!d[i]) continue;
        const dn = r < rows - 1, lf = c > 0, rt = c < cols - 1;
        let v = d[i];
        v = Math.min(v, (rt ? d[i + 1] : 0) + 2, (dn ? d[i + cols] : 0) + 2,
          (dn && rt ? d[i + cols + 1] : 0) + 3, (dn && lf ? d[i + cols - 1] : 0) + 3);
        d[i] = v;
      }
    }
  },

  // LEVEL WATER: each mapped water body and the ground under it go to mid height, banks eased to BANK_SLOPE; on a copy.
  BANK_SLOPE: 0.5,
  LEVEL_MARGIN: 1.5,             // metres past a wet cell's centre that must also be level (cell size, outline)
  levelGround(features, h) {
    if (!elevation.active || !elevation.data) return 0;
    const wm = Object.create(this);
    wm.x0 = -h; wm.z0 = -h;
    wm.cols = wm.rows = Math.ceil(2 * h / WATER_CELL);
    wm.mask = new Uint8Array(wm.cols * wm.rows);
    for (const a of features.areas) {
      if (a.kind === 'water' || a.kind === 'basin' || a.kind === 'reservoir') wm.fillRing(a.pts);
    }

    // height nodes whose grid squares the water (plus margin) touches
    const n = elevation.n, st = elevation.step, half = elevation.half, last = n - 1, M = this.LEVEL_MARGIN;
    const flat = new Uint8Array(n * n);
    const node = v => { const i = Math.floor((v + half) / st); return i < 0 ? 0 : i > last ? last : i; };
    let any = false;
    for (let r = 0; r < wm.rows; r++) {
      const row = r * wm.cols, z = wm.z0 + (r + 0.5) * WATER_CELL;
      const j0 = node(z - M), j1 = Math.min(last, node(z + M) + 1);
      for (let c = 0; c < wm.cols; c++) {
        if (!wm.mask[row + c]) continue;
        const x = wm.x0 + (c + 0.5) * WATER_CELL;
        const i0 = node(x - M), i1 = Math.min(last, node(x + M) + 1);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) flat[j * n + i] = 1;
        any = true;
      }
    }
    if (!any) return 0;

    const data = elevation.data = elevation.data.slice();
    const NX = [-1, 1, 0, 0, -1, 1, -1, 1], NZ = [0, 0, -1, 1, -1, -1, 1, 1];
    // one level per connected body: midway between its lowest and highest node
    const queue = [];
    let bodies = 0;
    for (let k0 = 0; k0 < flat.length; k0++) {
      if (flat[k0] !== 1) continue;
      const members = [k0];
      flat[k0] = 2;
      let low = data[k0], high = data[k0];
      for (let q = 0; q < members.length; q++) {
        const k = members[q], i = k % n, j = (k - i) / n;
        if (data[k] < low) low = data[k];
        if (data[k] > high) high = data[k];
        for (let d = 0; d < 8; d++) {
          const a = i + NX[d], b = j + NZ[d];
          if (a < 0 || b < 0 || a > last || b > last) continue;
          const m = b * n + a;
          if (flat[m] === 1) { flat[m] = 2; members.push(m); }
        }
      }
      const level = (low + high) / 2;
      for (const k of members) { data[k] = level; queue.push(k); }
      bodies++;
    }

    // Banks: one pass down and one up, moving any node steeper than BANK_SLOPE above (then below) a moved neighbour.
    for (const sign of [1, -1]) {
      const work = queue.slice();
      for (let q = 0; q < work.length; q++) {
        const k = work[q], i = k % n, j = (k - i) / n;
        for (let d = 0; d < 8; d++) {
          const a = i + NX[d], b = j + NZ[d];
          if (a < 0 || b < 0 || a > last || b > last) continue;
          const m = b * n + a;
          if (flat[m]) continue;
          const lim = data[k] + sign * st * (d < 4 ? 1 : Math.SQRT2) * this.BANK_SLOPE;
          if ((data[m] - lim) * sign > 1e-4) { data[m] = lim; work.push(m); }
        }
      }
    }

    let min = Infinity, max = -Infinity;
    for (let k = 0; k < data.length; k++) { if (data[k] < min) min = data[k]; if (data[k] > max) max = data[k]; }
    elevation.min = min; elevation.max = max;
    return bodies;
  },

  // The bed under painted water: one mesh over every wet BED_STEP cell, shore at ground; returns { geometry, minY } or null.
  bedGeometry() {
    const d = this.dist, cols = this.cols, rows = this.rows;
    if (!d.length) return null;
    let c0 = Infinity, c1 = -1, r0 = Infinity, r1 = -1, wetCells = 0;
    for (let r = 0; r < rows; r++) {
      const row = r * cols;
      for (let c = 0; c < cols; c++) {
        if (!d[row + c]) continue;
        wetCells++;
        if (c < c0) c0 = c; if (c > c1) c1 = c;
        if (r < r0) r0 = r; if (r > r1) r1 = r;
      }
    }
    if (c1 < 0) return null;

    // coarser over very large water, so the bed stays near BED_MAX_TRIS triangles
    const s = Math.max(this.BED_STEP, Math.sqrt(2 * wetCells * WATER_CELL * WATER_CELL / this.BED_MAX_TRIS));
    const xa = this.x0 + c0 * WATER_CELL - s, za = this.z0 + r0 * WATER_CELL - s;
    const nx = Math.ceil((this.x0 + (c1 + 1) * WATER_CELL + s - xa) / s);
    const nz = Math.ceil((this.z0 + (r1 + 1) * WATER_CELL + s - za) / s);
    const wet = (x, z) => {
      const c = Math.floor((x - this.x0) / WATER_CELL), r = Math.floor((z - this.z0) / WATER_CELL);
      return c >= 0 && r >= 0 && c < cols && r < rows && d[r * cols + c] > 0;
    };

    const vid = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
    const pos = [], idx = [];
    let minY = Infinity;
    const vert = (i, j) => {
      const k = j * (nx + 1) + i;
      if (vid[k] < 0) {
        const x = xa + i * s, z = za + j * s;
        const y = elevation.at(x, z) - this.BED_SINK - this.bedDepthAt(x, z);
        if (y < minY) minY = y;
        vid[k] = pos.length / 3;
        pos.push(x, y, z);
      }
      return vid[k];
    };
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = xa + i * s, z = za + j * s, h = s / 2;
        if (!(wet(x + h, z + h) || wet(x + 0.25, z + 0.25) || wet(x + s - 0.25, z + 0.25) ||
          wet(x + 0.25, z + s - 0.25) || wet(x + s - 0.25, z + s - 0.25))) continue;
        const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), e = vert(i, j + 1);
        idx.push(a, e, c, a, c, b);
      }
    }
    if (!idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return { geometry: g, minY };
  },

  fillRing(pts) {
    const { minZ, maxZ } = bounds(pts);
    const r0 = Math.max(0, Math.floor((minZ - this.z0) / WATER_CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((maxZ - this.z0) / WATER_CELL));
    const xs = [];
    for (let r = r0; r <= r1; r++) {
      rowCrossings(pts, this.z0 + (r + 0.5) * WATER_CELL, xs);
      const row = r * this.cols;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - this.x0) / WATER_CELL - 0.5));
        const c1 = Math.min(this.cols - 1, Math.floor((xs[k + 1] - this.x0) / WATER_CELL - 0.5));
        for (let c = c0; c <= c1; c++) this.mask[row + c] = 1;
      }
    }
  },

  stampLine(pts, half, v) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz;
      const c0 = Math.max(0, Math.floor((Math.min(x0, x1) - half - this.x0) / WATER_CELL));
      const c1 = Math.min(this.cols - 1, Math.floor((Math.max(x0, x1) + half - this.x0) / WATER_CELL));
      const r0 = Math.max(0, Math.floor((Math.min(z0, z1) - half - this.z0) / WATER_CELL));
      const r1 = Math.min(this.rows - 1, Math.floor((Math.max(z0, z1) + half - this.z0) / WATER_CELL));
      for (let r = r0; r <= r1; r++) {
        const zc = this.z0 + (r + 0.5) * WATER_CELL;
        for (let c = c0; c <= c1; c++) {
          const xc = this.x0 + (c + 0.5) * WATER_CELL;
          let t = l2 > 0 ? ((xc - x0) * dx + (zc - z0) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = xc - (x0 + dx * t), ez = zc - (z0 + dz * t);
          if (ex * ex + ez * ez <= half * half) this.mask[r * this.cols + c] = v;
        }
      }
    }
  }
};
const LAMP_COLOR = new THREE.Color(0xffc98a);

// Vehicle-road segments with their road's id, for "is this point on another road" questions.
function vehicleRoadIndex(roads) {
  const segs = [];
  let reach = 0;
  for (let id = 0; id < roads.length; id++) {
    const r = roads[id];
    if (PATH_KINDS.has(r.kind)) continue;
    const half = (r.width ?? ROAD_WIDTH[r.kind]) / 2;
    if (half > reach) reach = half;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
      segs.push({
        x0, z0, x1, z1, half, id,
        minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1)
      });
    }
  }
  return { segs, grid: gridOf(segs, ROAD_CELL), reach };
}

// Signed distance from (x, z) to the nearest carriageway edge of a road other than `skip` (negative inside),
// looking within maxR of an edge; Infinity if none. The centreline point measured to is left in roadGapAt.
const roadGapAt = { x: 0, z: 0 };
function roadGap(idx, x, z, maxR, skip = -1) {
  let best = Infinity;
  const r = maxR + idx.reach;
  const cx0 = Math.floor((x - r) / ROAD_CELL), cx1 = Math.floor((x + r) / ROAD_CELL);
  const cz0 = Math.floor((z - r) / ROAD_CELL), cz1 = Math.floor((z + r) / ROAD_CELL);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const bucket = idx.grid.get(cellKey(cx, cz));
      if (!bucket) continue;
      for (const k of bucket) {
        const s = idx.segs[k];
        if (s.id === skip) continue;
        const dx = s.x1 - s.x0, dz = s.z1 - s.z0, l2 = dx * dx + dz * dz;
        let t = l2 > 0 ? ((x - s.x0) * dx + (z - s.z0) * dz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = s.x0 + dx * t, pz = s.z0 + dz * t;
        const g = Math.hypot(x - px, z - pz) - s.half;
        if (g <= maxR && g < best) { best = g; roadGapAt.x = px; roadGapAt.z = pz; }
      }
    }
  }
  return best;
}

// LAMP LIGHT: a ground light map (sum of every lamp's falloff) that lit ground materials add, scaled by night.
export const lampLight = {
  dark: null, tex: null,
  uniforms: {
    uLampMap: { value: null }, uLampRect: { value: new THREE.Vector4(0, 0, 0, 0) },
    uLampGlow: { value: 0 }, uLampColor: { value: LAMP_COLOR.clone().multiplyScalar(LAMP_GAIN) }
  },

  reset() {
    if (this.tex) { this.tex.dispose(); this.tex = null; }
    if (!this.dark) {
      this.dark = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat);
      this.dark.needsUpdate = true;
    }
    this.uniforms.uLampMap.value = this.dark;
    this.uniforms.uLampRect.value.set(0, 0, 0, 0);
  },

  // heads: [[x, z], ...]; the map covers [-h, h] square
  build(heads, h) {
    this.reset();
    if (!heads.length) return;
    const cell = LAMP_MAP_CELL, n = Math.ceil(2 * h / cell), x0 = -h, z0 = -h;
    const acc = new Float32Array(n * n), R = LAMP_REACH;
    for (const [hx, hz] of heads) {
      const c0 = Math.max(0, Math.floor((hx - R - x0) / cell)), c1 = Math.min(n - 1, Math.floor((hx + R - x0) / cell));
      const r0 = Math.max(0, Math.floor((hz - R - z0) / cell)), r1 = Math.min(n - 1, Math.floor((hz + R - z0) / cell));
      for (let r = r0; r <= r1; r++) {
        const z = z0 + (r + 0.5) * cell;
        for (let c = c0; c <= c1; c++) {
          const x = x0 + (c + 0.5) * cell;
          const q = 1 - ((x - hx) ** 2 + (z - hz) ** 2) / (R * R);
          if (q > 0) acc[r * n + c] += q * q;
        }
      }
    }
    const data = new Uint8Array(n * n);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.min(1, acc[i]) * 255);
    const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat);
    tex.unpackAlignment = 1;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.tex = tex;
    this.uniforms.uLampMap.value = tex;
    this.uniforms.uLampRect.value.set(x0, z0, 1 / (n * cell), 1 / (n * cell));
  },

  // Adds lamp light to a built-in lit material, keeping any onBeforeCompile it already has (waterClip's).
  apply(mat) {
    if (!this.uniforms.uLampMap.value) this.reset();
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    const u = this.uniforms;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      sh.uniforms.uLampMap = u.uLampMap;
      sh.uniforms.uLampRect = u.uLampRect;
      sh.uniforms.uLampGlow = u.uLampGlow;
      sh.uniforms.uLampColor = u.uLampColor;
      sh.vertexShader = 'varying vec2 vLampXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vLampXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = 'uniform sampler2D uLampMap;\nuniform vec4 uLampRect;\nuniform float uLampGlow;\n' +
        'uniform vec3 uLampColor;\nvarying vec2 vLampXZ;\n' +
        sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (uLampGlow > 0.0) {
    vec2 luv = (vLampXZ - uLampRect.xy) * uLampRect.zw;
    if (luv.x > 0.0 && luv.y > 0.0 && luv.x < 1.0 && luv.y < 1.0)
      totalEmissiveRadiance += diffuseColor.rgb * uLampColor * (uLampGlow * texture2D(uLampMap, luv).r);
  }`);
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + '|lamplit';
    return mat;
  }
};

// Halo sprite texture for lamp heads at night.
function haloTexture() {
  return new THREE.CanvasTexture(radialAlphaCanvas(64, [[0, 1], [0.25, 0.55], [1, 0]]));
}

// One parked-car body, sized like the player's car; paint parts are white so the instance colour paints them.
let parkedCarGeom = null;
function parkedCarGeometry() {
  if (parkedCarGeom) return parkedCarGeom;
  const S = CAR_SCALE, LEN = CAR_LEN / S, WID = CAR_WID / S, WB = CAR_WHEELBASE / S;
  const TRACK = CAR_TRACK / S, WR = CAR_WHEEL_R / S;
  const paint = [1, 1, 1], glass = [0.05, 0.06, 0.07], trim = [0.08, 0.08, 0.09], tyre = [0.03, 0.03, 0.03];
  const parts = [
    box(WID, 0.62, LEN, 0, 0.62, 0, 0, paint),
    box(WID - 0.2, 0.5, 2.2, 0, 1.18, 0.25, 0, glass),
    box(WID - 0.24, 0.05, 2.0, 0, 1.44, 0.25, 0, paint),
    box(WID + 0.02, 0.18, 0.12, 0, 0.42, -LEN / 2, 0, trim),
    box(WID + 0.02, 0.18, 0.12, 0, 0.42, LEN / 2, 0, trim)
  ];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const w = new THREE.CylinderGeometry(WR, WR, 0.24, 10);
    w.deleteAttribute('uv');
    w.rotateZ(Math.PI / 2);
    w.translate(sx * TRACK / 2, WR, sz * WB / 2);
    parts.push(tint(nonIndexed(w), tyre));
  }
  parkedCarGeom = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  parkedCarGeom.scale(S, S, S);
  return parkedCarGeom;
}

export const streets = {
  half: 0, headMat: null, halo: null,

  reset() { this.clear(); },   // teardownWorld's entry
  clear() {
    this.half = 0;
    this.headMat = null; this.halo = null;
  },

  // Inside the measured square by at least `margin`; past it the ground is the wilderness, not elevation.at
  // (which clamps to the edge), so OSM ways running out of the city would carry street objects into the air.
  inSquare(x, z, margin) {
    const m = this.half - margin;
    return Math.abs(x) <= m && Math.abs(z) <= m;
  },

  // Night factor 0..1 from the sky: ground light, head glow and halos.
  setGlow(g) {
    lampLight.uniforms.uLampGlow.value = g;
    if (this.headMat) this.headMat.emissive.copy(LAMP_COLOR).multiplyScalar(1.4 * g);
    if (this.halo) {
      this.halo.material.opacity = 0.85 * g;
      this.halo.visible = g > 0.02;
    }
  },

  // After cityWater and the shells exist; `h` is the measured square's half-size. Adds solids, layers and cover.
  build(features, h, props) {
    const roads = features.roads;
    this.half = h;
    const vidx = vehicleRoadIndex(roads);

    // doorways, so lamps keep clear of them
    const doors = new Map();
    const doorKey = (x, z) => cellKey(Math.floor(x / LAMP_DOOR_CLEAR), Math.floor(z / LAMP_DOOR_CLEAR));
    for (const s of collision.shells) for (const t of s.throats) {
      const k = doorKey(t[0], t[1]);
      let b = doors.get(k);
      if (!b) doors.set(k, b = []);
      b.push(t[0], t[1]);
    }
    const nearDoor = (x, z) => {
      const cx = Math.floor(x / LAMP_DOOR_CLEAR), cz = Math.floor(z / LAMP_DOOR_CLEAR);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const b = doors.get(cellKey(cx + i, cz + j));
        if (b) for (let k = 0; k < b.length; k += 2) if (Math.hypot(b[k] - x, b[k + 1] - z) < LAMP_DOOR_CLEAR) return true;
      }
      return false;
    };

    // lamps: mapped ones first, then generated ones that keep LAMP_NEAR from every lamp
    const lamps = [];   // { x, z, ax, az, arm }
    const lampCells = new Map();
    const lampKey = (x, z) => cellKey(Math.floor(x / LAMP_NEAR), Math.floor(z / LAMP_NEAR));
    const nearLamp = (x, z) => {
      const cx = Math.floor(x / LAMP_NEAR), cz = Math.floor(z / LAMP_NEAR);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const b = lampCells.get(cellKey(cx + i, cz + j));
        if (b) for (const l of b) if (Math.hypot(l.x - x, l.z - z) < LAMP_NEAR) return true;
      }
      return false;
    };
    const addLamp = l => {
      lamps.push(l);
      const k = lampKey(l.x, l.z);
      let b = lampCells.get(k);
      if (!b) lampCells.set(k, b = []);
      b.push(l);
    };
    for (const p of props) {
      if (p.kind !== 'lamp' || !this.inSquare(p.x, p.z, 1)) continue;
      const gap = roadGap(vidx, p.x, p.z, LAMP_ROAD_REACH);
      let ax = 0, az = 0, arm = 0;
      if (gap < Infinity && gap > 0.3) {
        const dx = roadGapAt.x - p.x, dz = roadGapAt.z - p.z, d = Math.hypot(dx, dz);
        if (d > 1e-6) { ax = dx / d; az = dz / d; arm = LAMP_ARM; }
      }
      addLamp({ x: p.x, z: p.z, ax, az, arm });
    }

    const open = (x, z) => this.inSquare(x, z, 1) && roadGap(vidx, x, z, 0) >= 0 && shellAt(x, z) < 0 && !smallBuildings.covers(x, z) &&
      !cityWater.wetAt(x, z);

    const cars = [];   // { x, z, yaw }

    // each edge of a curb road, in CURB_PIECE pieces: a piece is clear when its edge points are off other roads,
    // buildings and water; runs of clear pieces take parked cars, and a lamp stands every LAMP_SPACING on one
    for (let id = 0; id < roads.length; id++) {
      const r = roads[id];
      if (!CURB_KINDS.has(r.kind)) continue;
      const half = (r.width ?? ROAD_WIDTH[r.kind]) / 2;
      const parks = PARKING_KINDS.has(r.kind) && half >= PARK_MIN_HALF;

      for (const s of [1, -1]) {
        let dist = 0, lampNext = s > 0 ? LAMP_SPACING / 2 : LAMP_SPACING;

        for (let i = 0; i < r.pts.length - 1; i++) {
          const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 0.05) continue;
          const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
          const nx = -uz * s, nz = ux * s;
          const n = Math.ceil(len / CURB_PIECE), step = len / n;
          const edge = half + 0.03;
          let runStart = -1;
          const endRun = k => {
            if (parks && runStart >= 0) this.parkRun(cars, vidx, id, r, s, x0, z0, ux, uz, nx, nz, half,
              runStart * step, k * step);
            runStart = -1;
          };

          for (let k = 0; k < n; k++) {
            const ta = k * step, tb = ta + step;
            const clear = open(x0 + ux * ta + nx * edge, z0 + uz * ta + nz * edge) &&
              open(x0 + ux * tb + nx * edge, z0 + uz * tb + nz * edge);
            if (!clear) {
              endRun(k);
              dist += step;
              continue;
            }
            if (runStart < 0) runStart = k;

            // a lamp every LAMP_SPACING just off the road edge, its arm over the road
            if (dist + step / 2 >= lampNext) {
              const t = ta + step / 2, off = half + LAMP_CURB_IN;
              const px = x0 + ux * t + nx * off, pz = z0 + uz * t + nz * off;
              const room = open(px, pz) && open(px + nx * LAMP_CURB_IN, pz + nz * LAMP_CURB_IN);
              if (room && !nearLamp(px, pz) && !nearDoor(px, pz)) addLamp({ x: px, z: pz, ax: -nx, az: -nz, arm: LAMP_ARM });
              while (lampNext <= dist + step) lampNext += LAMP_SPACING;
            }
            dist += step;
          }
          endRun(n);
        }
      }
    }

    this.buildMarkings(roads, vidx);
    const carSolids = this.buildCars(cars);
    const lampSolids = this.buildLamps(lamps, h);
    const solids = carSolids.concat(lampSolids);
    addSolids(solids);
    cover.add(solids);
    return { cars: cars.length, lamps: lamps.length };
  },

  // Parked cars along one curb run [tA, tB] of a segment, evenly spaced slots, each taken with chance PARK_P.
  parkRun(cars, vidx, id, r, s, x0, z0, ux, uz, nx, nz, half, tA, tB) {
    const L = CAR_LEN + PARK_GAP;
    const slots = Math.floor((tB - tA) / L);
    if (slots < 1) return;
    const pad = ((tB - tA) - slots * L) / 2;
    const off = half - CAR_WID / 2 - PARK_CURB_GAP;
    // right-side cars face the way the road runs; left-side cars face back unless the road is one-way
    const fx = s > 0 || r.oneway ? ux : -ux, fz = s > 0 || r.oneway ? uz : -uz;
    const yaw = Math.atan2(-fx, -fz);
    for (let j = 0; j < slots; j++) {
      if (Math.random() >= PARK_P) continue;
      const t = tA + pad + (j + 0.5) * L;
      const x = x0 + ux * t + nx * off, z = z0 + uz * t + nz * off;
      if (!this.inSquare(x, z, CAR_LEN) || cityWater.wetAt(x, z) || shellAt(x, z) >= 0 || smallBuildings.covers(x, z)) continue;
      if (roadGap(vidx, x, z, PARK_CLEAR, id) < PARK_CLEAR) continue;
      cars.push({ x, z, yaw });
    }
  },

  // One instanced mesh of parked cars settled on the road; returns their solids.
  buildCars(cars) {
    const solids = [];
    if (!cars.length) return solids;
    const mesh = new THREE.InstancedMesh(parkedCarGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), cars.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
    const p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
    const hl = CAR_LEN / 2, hw = CAR_WID / 2;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
      const hf = elevation.at(c.x + fx * hl, c.z + fz * hl), hr = elevation.at(c.x - fx * hl, c.z - fz * hl);
      const y = (hf + hr) / 2;
      e.set(Math.atan2(hf - hr, CAR_LEN), c.yaw, 0);
      q.setFromEuler(e);
      mesh.setMatrixAt(i, m.compose(p.set(c.x, y, c.z), q, one));
      mesh.setColorAt(i, col.setHex(PARKED_COLORS[Math.floor(Math.random() * PARKED_COLORS.length)]));
      const pts = [
        [c.x + fx * hl + rx * hw, c.z + fz * hl + rz * hw], [c.x + fx * hl - rx * hw, c.z + fz * hl - rz * hw],
        [c.x - fx * hl - rx * hw, c.z - fz * hl - rz * hw], [c.x - fx * hl + rx * hw, c.z - fz * hl + rz * hw]
      ];
      solids.push({ pts, ...bounds(pts), base: Math.min(hf, hr) - 0.05, top: Math.max(hf, hr) + CAR_TOP, tags: null });
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    castStaticShadow(mesh).receiveShadow = true;
    scene.add(mesh);
    layers.push(mesh);
    invalidate();
    return solids;
  },

  // Poles and arms in one lit mesh, heads in one mesh whose glow follows the night, halos as points;
  // the ground light map from the head positions. Returns the pole solids.
  buildLamps(lamps, h) {
    const solids = [];
    if (!lamps.length) { lampLight.build([], h); return solids; }
    const post = rgb(0x50545c), headC = rgb(0xf5ead0);
    const poleGeoms = [], headGeoms = [], heads = [], halo = [];
    for (const l of lamps) {
      const base = elevation.at(l.x, l.z);
      const topY = base + LAMP_H;
      poleGeoms.push(cyl(0.07, 0.11, LAMP_H, l.x, base, l.z, post));
      const hx = l.x + l.ax * l.arm, hz = l.z + l.az * l.arm;
      const yaw = Math.atan2(-l.az, l.ax);
      if (l.arm > 0) {
        poleGeoms.push(box(l.arm, 0.08, 0.08, (l.x + hx) / 2, topY - 0.05, (l.z + hz) / 2, yaw, post));
      }
      headGeoms.push(box(0.7, 0.14, 0.32, hx, topY - 0.14, hz, yaw, headC));
      heads.push([hx, hz]);
      halo.push(hx, topY - 0.28, hz);
      solids.push(poleSolid(l.x, l.z, LAMP_POLE_R, base, topY));
    }
    const poles = addLayer(poleGeoms, litMaterial());
    if (poles) castStaticShadow(poles).receiveShadow = true;
    this.headMat = new THREE.MeshLambertMaterial({ color: 0xf5ead0, emissive: 0x000000 });
    addLayer(headGeoms, this.headMat);

    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(halo, 3));
    hg.computeBoundingSphere();
    const pm = new THREE.PointsMaterial({
      size: 1.6, map: haloTexture(), color: LAMP_COLOR, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
    });
    this.halo = new THREE.Points(hg, pm);
    this.halo.visible = false;
    scene.add(this.halo);
    layers.push(this.halo);

    lampLight.build(heads, h);
    this.setGlow(lampLight.uniforms.uLampGlow.value);
    return solids;
  },

  // Centre lines, lane lines and edge lines, stopped where another road crosses; draped like the road.
  buildMarkings(roads, vidx) {
    const buf = newBuf();
    const white = rgb(MARK_WHITE), yellow = rgb(MARK_YELLOW);
    const line = (r, id, off, c, dashed) => {
      const hw = MARK_W / 2;
      let D0 = 0;
      const P = MARK_DASH + MARK_GAP;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.05) continue;
        const ux = (x1 - x0) / len, uz = (z1 - z0) / len, nx = -uz, nz = ux;
        const emit = (t0, t1) => {
          if (t1 - t0 < 0.2) return;
          const tm = (t0 + t1) / 2;
          const mx = x0 + ux * tm + nx * off, mz = z0 + uz * tm + nz * off;
          if (!this.inSquare(mx, mz, MARK_DASH) || roadGap(vidx, mx, mz, MARK_JUNCTION_CLEAR, id) < MARK_JUNCTION_CLEAR) return;
          const p = (t, o) => [x0 + ux * t + nx * o, MARK_Y, z0 + uz * t + nz * o];
          pushQuad(buf, p(t0, off - hw), p(t1, off - hw), p(t1, off + hw), p(t0, off + hw), c, UP);
        };
        if (dashed) {
          for (let k = Math.floor(D0 / P); k * P < D0 + len; k++) {
            const a = Math.max(k * P, D0), b = Math.min(k * P + MARK_DASH, D0 + len);
            if (b > a) emit(a - D0, b - D0);
          }
        } else {
          const n = Math.max(1, Math.ceil(len / MARK_DASH));
          for (let k = 0; k < n; k++) emit(k * len / n, (k + 1) * len / n);
        }
        D0 += len;
      }
    };

    for (let id = 0; id < roads.length; id++) {
      const r = roads[id];
      if (!MARK_KINDS.has(r.kind)) continue;
      const width = r.width ?? ROAD_WIDTH[r.kind];
      if (width < MARK_MIN_WIDTH) continue;
      const half = width / 2;
      if (r.oneway) {
        const lanes = Math.max(1, r.lanes || Math.round(width / LANE_W));
        for (let k = 1; k < lanes; k++) line(r, id, -half + k * width / lanes, white, true);
      } else {
        const lanes = Math.max(2, r.lanes || 2 * Math.max(1, Math.round(half / LANE_W)));
        if (MARK_MAJOR.has(r.kind)) { line(r, id, -0.1, yellow, false); line(r, id, 0.1, yellow, false); }
        else line(r, id, 0, yellow, true);
        const per = Math.floor(lanes / 2);
        for (let k = 1; k < per; k++) {
          line(r, id, k * half / per, white, true);
          line(r, id, -k * half / per, white, true);
        }
      }
      if (!PARKING_KINDS.has(r.kind) && width >= 9) {
        line(r, id, half - 0.3, white, false);
        line(r, id, -(half - 0.3), white, false);
      }
    }

    const mg = bufGeom(buf);
    if (!mg) return;
    const geoms = elevation.active ? [drape(mg)].filter(Boolean) : [mg];
    const mesh = addLayer(geoms, indoorClip.apply(lampLight.apply(groundLook.apply(litMaterial(LAYER_BIAS.mark), groundLook.LAYER))));
    if (mesh) mesh.receiveShadow = true;
  }
};

// WILD TERRAIN: Tinyworld's island generator (its numbers are WILD_LOOK). The heights live in a grid, not a formula:
// erosion works on the grid, so the grid is the one source of truth for the wild ground's shape.
class WildTerrain {
  constructor() {
    this.hashSeed = 1337;   // value noise for the coast wobble and the city blend
    this.rnd = Math.random; // the seed's random sequence: noise tables, erosion drops, pine candidates
    this.noise = null;      // Tinyworld's four Perlin tables: warp, coast, range, forest
  }

  // FNV-1a: turns the seed text into a 32-bit integer, so leading zeros and arbitrary length both survive.
  seedToInt(str) {
    let h = 2166136261 >>> 0;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  // mulberry32
  makeRNG(seedInt) {
    let a = seedInt >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  initSeed(seedText) {
    const rnd = this.makeRNG(this.seedToInt(seedText || DEFAULT_SEED));
    this.hashSeed = (rnd() * 0x7fffffff) | 0;
    this.rnd = rnd;
    this.noise = { warp: this.perlin(rnd), coast: this.perlin(rnd), range: this.perlin(rnd), forest: this.perlin(rnd) };
  }

  hash2(ix, iz) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)
      + Math.imul(this.hashSeed, 1274126177)) | 0;
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177) | 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967295;
  }

  valueNoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const n00 = this.hash2(ix, iz);
    const n10 = this.hash2(ix + 1, iz);
    const n01 = this.hash2(ix, iz + 1);
    const n11 = this.hash2(ix + 1, iz + 1);
    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return nx0 + (nx1 - nx0) * uz;
  }

  smoothstep(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  // 2D Perlin gradient noise from a shuffled table, roughly in [-1, 1]
  perlin(rnd) {
    const perm = [...Array(256).keys()];
    for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    const GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];
    const grad = (h, x, y) => GX[h & 7] * x + GY[h & 7] * y;
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    return (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
      const a = grad(p[p[X] + Y], xf, yf), b = grad(p[p[X + 1] + Y], xf - 1, yf);
      const c = grad(p[p[X] + Y + 1], xf, yf - 1), d = grad(p[p[X + 1] + Y + 1], xf - 1, yf - 1);
      const u = fade(xf), v = fade(yf), top = a + u * (b - a);
      return top + v * (c + u * (d - c) - top);
    };
  }

  fbm(n, x, y, oct) {
    let s = 0, amp = 1, f = 1, total = 0;
    for (let o = 0; o < oct; o++) { s += amp * n(x * f, y * f); total += amp; f *= 2; amp *= 0.5; }
    return s / total;
  }

  // sharp ridges where noise crosses zero; each octave is weighted by the previous, so peaks get detail and valleys stay smooth
  ridged(n, x, y, oct) {
    let s = 0, amp = 0.5, f = 1, w = 1;
    for (let o = 0; o < oct; o++) {
      let r = 1 - Math.abs(n(x * f, y * f));
      r *= r * w;
      w = Math.max(0, Math.min(1, r * 2));
      s += r * amp; f *= 2; amp *= 0.5;
    }
    return s;
  }

  // Normalized height at u, v in [-1, 1] (the map's half width): an island with one dominant mountain range, faded out
  // inside `clear` (u, v square half sizes [none, full]: a city's square and its blend, so the city meets low ground;
  // null: no fade).
  // The shaping constants are Tinyworld's shape(), kept inline as it keeps them.
  shape(u, v, clear) {
    const nz = this.noise, sm = this.smoothstep;
    const x = u + 0.45 * this.fbm(nz.warp, u * 1.2 + 3.1, v * 1.2 - 1.7, 4);
    const y = v + 0.45 * this.fbm(nz.warp, u * 1.2 - 5.3, v * 1.2 + 2.9, 4);
    const r = Math.hypot(x, y * 1.1) + 0.35 * this.fbm(nz.coast, u * 2.5, v * 2.5, 5);
    const land = 1 - sm(0.7, 1.05, r);
    const hills = this.fbm(nz.coast, x * 4, y * 4, 6) + 0.5;
    const fade = clear ? sm(clear[0], clear[1], Math.max(Math.abs(u), Math.abs(v))) : 1;
    const range = sm(0.0, 0.35, this.fbm(nz.range, x * 1.3 + 7, y * 1.3 - 3, 3)) * fade;
    const h = 0.02 + 0.12 * hills * hills + 0.9 * range * this.ridged(nz.range, x * 2.2, y * 2.2, 7);
    return land * h + (1 - land) * WILD_LOOK.oceanFloor;
  }

  // Highest peak in metres for a map `half` metres wide each way.
  peak(half) { return WILD_LOOK.peakPerHalf * half; }

  // The island into `grid` (square, centred), in metres with sea level at 0: shape, peak to 1, erode, peak to 1, scale.
  // `clear` (metres, or null for none): the square half size the range stays out of and how far past it it fades in.
  island(grid, half, clear = null) {
    const { nx, x0, z0, step, data } = grid, c = clear && [clear[0] / half, (clear[0] + clear[1]) / half];
    for (let j = 0; j < nx; j++) {
      for (let i = 0; i < nx; i++) data[j * nx + i] = this.shape((x0 + i * step) / half, (z0 + j * step) / half, c);
    }
    const normalizePeak = () => {
      let max = 0;
      for (const h of data) if (h > max) max = h;
      for (let k = 0; k < data.length; k++) if (data[k] > 0) data[k] /= max;
    };
    normalizePeak();
    this.erode(data, nx);
    normalizePeak();
    const H = this.peak(half);
    for (let k = 0; k < data.length; k++) data[k] *= H;
  }

  // Droplet hydraulic erosion (after Sebastian Lague / Hans Beyer) on an n x n normalized heightmap.
  erode(map, n) {
    const E = WILD_LOOK.erosion, R = E.radius, brush = [];
    let wsum = 0;
    for (let oy = -R; oy <= R; oy++) {
      for (let ox = -R; ox <= R; ox++) {
        const w = R - Math.hypot(ox, oy);
        if (w > 0) { brush.push([ox, oy, w]); wsum += w; }
      }
    }
    for (const b of brush) b[2] /= wsum;

    const heightGrad = (x, y) => {
      const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * n + i;
      const a = map[k], b = map[k + 1], c = map[k + n], d = map[k + n + 1];
      return { h: a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy,
               gx: (b - a) * (1 - fy) + (d - c) * fy, gy: (c - a) * (1 - fx) + (d - b) * fx };
    };

    const rnd = this.rnd, drops = Math.floor(n * n * E.dropsPerCell);
    for (let d = 0; d < drops; d++) {
      let x = rnd() * (n - 1), y = rnd() * (n - 1), dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
      for (let life = 0; life < E.lifetime; life++) {
        const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * n + i;
        const g = heightGrad(x, y);
        dx = dx * E.inertia - g.gx * (1 - E.inertia);
        dy = dy * E.inertia - g.gy * (1 - E.inertia);
        const len = Math.hypot(dx, dy);
        if (len === 0) break;
        dx /= len; dy /= len; x += dx; y += dy;
        if (x < 0 || y < 0 || x >= n - 1 || y >= n - 1) break;
        const dh = heightGrad(x, y).h - g.h;
        const cap = Math.max(-dh * speed * water * E.capacity, E.minCapacity);
        if (sed > cap || dh > 0) {
          const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * E.deposit;
          sed -= amt;
          map[k] += amt * (1 - fx) * (1 - fy); map[k + 1] += amt * fx * (1 - fy);
          map[k + n] += amt * (1 - fx) * fy; map[k + n + 1] += amt * fx * fy;
        } else {
          const amt = Math.min((cap - sed) * E.erode, -dh);
          for (const [ox, oy, w] of brush) {
            const bi = i + ox, bj = j + oy;
            if (bi < 0 || bj < 0 || bi >= n || bj >= n) continue;
            const take = amt * w;   // no clamp to the cell's height: sea floor heights are negative
            map[bj * n + bi] -= take; sed += take;
          }
        }
        speed = Math.sqrt(Math.max(0, speed * speed - dh * E.gravity));
        water *= 1 - E.evaporate;
      }
    }
  }

  // Forest density at u, v in [-1, 1] before the height, slope and city masks (Tinyworld's forest noise).
  forestNoise(u, v) {
    return this.smoothstep(0.02, 0.2, this.fbm(this.noise.forest, (u + 1) * 6, (v + 1) * 6, 4));
  }
}

// HEIGHT GRID: heights at every mesh vertex; `at` is bilinear, so footing matches the drawn ground closely.
class HeightGrid {
  constructor(x0, z0, step, nx, nz) {
    this.x0 = x0; this.z0 = z0; this.step = step; this.nx = nx; this.nz = nz;
    this.data = new Float32Array(nx * nz);
  }

  fill(fn) {
    const { x0, z0, step, nx, nz, data } = this;
    for (let j = 0; j < nz; j++) {
      const z = z0 + j * step;
      for (let i = 0; i < nx; i++) data[j * nx + i] = fn(x0 + i * step, z);
    }
  }

  at(x, z) {
    const lx = this.nx - 1, lz = this.nz - 1;
    let fx = (x - this.x0) / this.step, fz = (z - this.z0) / this.step;
    fx = fx < 0 ? 0 : fx > lx ? lx : fx;
    fz = fz < 0 ? 0 : fz > lz ? lz : fz;
    const i = Math.min(Math.floor(fx), lx - 1), j = Math.min(Math.floor(fz), lz - 1);
    const tx = fx - i, tz = fz - j, d = this.data, k = j * this.nx + i;
    const a = d[k] + (d[k + 1] - d[k]) * tx;
    const b = d[k + this.nx] + (d[k + this.nx + 1] - d[k + this.nx]) * tx;
    return a + (b - a) * tz;
  }
}

// Box blur of an n x n grid, radius r cells (Tinyworld's, for the cavity occlusion).
function boxBlur(src, n, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const pass = (a, b, step, stride) => {
    for (let line = 0; line < n; line++) {
      for (let p = 0; p < n; p++) {
        let s = 0, c = 0;
        for (let o = -r; o <= r; o++) { const q = p + o; if (q >= 0 && q < n) { s += a[line * stride + q * step]; c++; } }
        b[line * stride + p * step] = s / c;
      }
    }
  };
  pass(src, tmp, 1, n); pass(tmp, out, n, 1);
  return out;
}

// HORIZON BAKE: Tinyworld's horizon slopes over the wild grid. For each compass direction in `angles` (radians in the xz
// plane, as atan(z, x); see sunBins for how they are spread) and each vertex, the slope (rise over distance) from `bias` metres above
// the vertex to the highest terrain ahead, or `none` for open sky. The sun is lit at a vertex when its own slope
// (height over horizontal length) is above it, so the sun can move anywhere without a rebake.
// Far field: parallel lines sweep the grid, far end first, keeping the upper convex hull of the terrain already passed;
// a point's horizon is its tangent to that hull. The first `near` cells are marched exactly from the vertex itself,
// since nearby terrain is sensitive to the half-cell offset of the nearest line.
// Writes half floats (R16F bits) into `out` as an atlas `cols` tiles wide: angles[d] is the n x n tile at column
// d % cols, row floor(d / cols). It also runs inside the bake worker from its own source text, so it must stay
// self-contained: no outer names and no string literals.
function bakeHorizons(H, n, cell, angles, cols, near, bias, none, out) {
  const mid = (n - 1) / 2, R = mid * Math.SQRT2, M = Math.ceil(2 * R) + 2;   // M x M line grid covers the grid at any rotation
  const last = n - 1.001, width = cols * n;
  const at = (x, z) => {
    x = x < 0 ? 0 : x > last ? last : x; z = z < 0 ? 0 : z > last ? last : z;
    const i = x | 0, j = z | 0, fx = x - i, fz = z - j, k = j * n + i;
    return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fz) + (H[k + n] * (1 - fx) + H[k + n + 1] * fx) * fz;
  };
  // float to half float bits, rounded to nearest; below half's normal range reads as 0, above it as its largest value
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const toHalf = v => {
    f32[0] = v;
    const x = u32[0], sign = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112;
    if (e <= 0) return sign;
    const bits = (e << 10) + (((x & 0x7fffff) + 0x1000) >> 13);   // a mantissa carry moves into the exponent
    return sign | (bits >= 0x7c00 ? 0x7bff : bits);
  };
  const lineH = new Float32Array(M * M), tanU = new Float32Array(M * M), tanH = new Float32Array(M * M);
  const hullU = new Float32Array(M), hullH = new Float32Array(M);
  for (let d = 0; d < angles.length; d++) {
    const dx = Math.cos(angles[d]), dz = Math.sin(angles[d]);
    // line l runs along the direction, m counts cells along it; each sample records its height and hull tangent point
    for (let l = 0; l < M; l++) {
      let top = -1;
      for (let m = M - 1; m >= 0; m--) {
        const x = mid + dx * (m - R) - dz * (l - R), z = mid + dz * (m - R) + dx * (l - R), q = l * M + m;
        if (x < 0 || z < 0 || x > n - 1 || z > n - 1) { lineH[q] = NaN; continue; }
        const h = at(x, z);
        lineH[q] = h;
        // drop hull points that sit below the line from here to the point after them
        while (top >= 1 && (hullH[top] - h) / (hullU[top] - m) <= (hullH[top - 1] - h) / (hullU[top - 1] - m)) top--;
        tanU[q] = top >= 0 ? hullU[top] : NaN;
        tanH[q] = top >= 0 ? hullH[top] : 0;
        hullU[++top] = m; hullH[top] = h;
      }
    }
    const base = Math.floor(d / cols) * n * width + (d % cols) * n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const h0 = H[j * n + i] + bias;
        let s = none;
        for (let t = 1; t <= near; t++) {
          const x = i + dx * t, z = j + dz * t;
          if (x < 0 || z < 0 || x > n - 1 || z > n - 1) break;
          s = Math.max(s, (at(x, z) - h0) / (t * cell));
        }
        // the far field from the first line sample beyond the near cells
        const ci = i - mid, cj = j - mid, u = ci * dx + cj * dz + R;
        const m = Math.floor(u + near) + 1, q = Math.round(cj * dx - ci * dz + R) * M + m;
        if (m < M && !Number.isNaN(lineH[q])) {
          s = Math.max(s, (lineH[q] - h0) / ((m - u) * cell));
          if (!Number.isNaN(tanU[q])) s = Math.max(s, (tanH[q] - h0) / ((tanU[q] - u) * cell));
        }
        out[base + j * width + i] = toHalf(s);
      }
    }
  }
}

// SUN BINS: where the horizon bake's `count` compass directions go for a site at latitude `lat`. A horizon error between
// two bins moves a shadow edge further the lower the sun (by about the ridge distance x error / tan(elevation)), so the
// bins follow a year of sun positions, each daytime sample weighted 1 / tan(elevation) (elevation held at least
// lowSunDeg): they crowd the sunrise and sunset arcs, thin out where the sun is high, and skip directions it never
// reaches. Sampling evenly in time also counts the slow sweep near sunrise. The longitude only shifts the hour, so a
// whole year of days covers it. Returns { start, offsets, wraps }: the arc's start angle (atan(z, x) convention),
// each bin's angle past it in increasing order, and whether the arc is the whole circle (the last bin then blends on
// into the first; otherwise the first and last bins sit on the arc's ends).
function sunBins(lat, count) {
  const P = WILD_LOOK.horizon.sunPath, BUCKETS = 1440, weight = new Float64Array(BUCKETS);
  const minTan = Math.tan(P.lowSunDeg * Math.PI / 180), stepMs = P.stepMinutes * 60000, yearStart = Date.UTC(2026, 0, 1);
  for (let day = 0; day < 365; day += P.stepDays) {
    for (let t = 0; t < 86400000; t += stepMs) {
      const s = solarVector(lat, 0, new Date(yearStart + day * 86400000 + t));
      const across = Math.hypot(s.east, s.north);
      if (s.up <= 0 || across < 1e-9) continue;
      // world x is east and z is south (sunDir is (east, up, -north))
      const b = Math.floor(wrapAngle(Math.atan2(-s.north, s.east)) / (2 * Math.PI) * BUCKETS) % BUCKETS;
      weight[b] += 1 / Math.max(s.up / across, minTan);
    }
  }
  // the arc starts right after the longest run of empty buckets, scanning twice around to catch a run that wraps
  let gap = 0, gapEnd = -1, run = 0;
  for (let i = 0; i < 2 * BUCKETS; i++) {
    if (weight[i % BUCKETS] > 0) run = 0;
    else if (++run > gap) { gap = Math.min(run, BUCKETS); gapEnd = i; }
  }
  const wraps = gap === 0, first = wraps ? 0 : (gapEnd + 1) % BUCKETS, span = BUCKETS - gap;
  let total = 0;
  for (let i = 0; i < span; i++) total += weight[(first + i) % BUCKETS];
  // bin k sits where the running weight reaches its share, interpolated within the bucket that crosses it
  const offsets = new Float64Array(count), share = wraps ? 1 / count : 1 / (count - 1);
  let k = 0, below = 0;
  for (let i = 0; i < span && k < count; i++) {
    const w = weight[(first + i) % BUCKETS];
    while (k < count && (below + w >= k * share * total || i === span - 1)) {
      const frac = w > 0 ? Math.min(1, Math.max(0, (k * share * total - below) / w)) : 1;
      offsets[k++] = (i + frac) / BUCKETS * 2 * Math.PI;
    }
    below += w;
  }
  return { start: first / BUCKETS * 2 * Math.PI, offsets, wraps };
}

// GROUND BAKE: Tinyworld's baked light over the wild grid. One RGBA8 texture that ground materials sample by world xz:
// g cavity occlusion, b forest density, a shore (1 where the beach and seabed colours apply, 0 in the city, which sits
// just above the sea); r is unused (255). Outside it everything reads open, bare and wild. The hills' sun shadow is the
// horizon atlas (bakeHorizons), baked once per world in a worker and handed to sunShade; the sun then moves over it
// with no rebake, and aim() only picks the two direction tiles the sun sits between. The bake waits for the first
// aim() that brings the site's latitude (the sky's site is set after the world is built), since sunBins needs it.
export const groundBake = {
  uniforms: {
    uBakeMap: { value: null },
    uBakeBox: { value: new THREE.Vector4(0, 0, 0, 0) }    // xy: the map's corner, zw: 1 / its size (world xz to uv)
  },
  neutral: null,     // 1 x 1: open, bare
  tex: null,
  horizon: null,     // the horizon atlas texture once baked
  n: 0, dirs: 0, cols: 0, rows: 0,   // grid vertices a side; directions baked; atlas tiles across and down
  job: null,         // the bake's inputs while it waits for the site's latitude
  bins: null,        // sunBins' { start, offsets, wraps } for the baked directions
  world: 0,          // counts builds, so a bake that finishes after its world is gone is dropped
  sunDir: new THREE.Vector3(0, 1, 0),   // the last sun aimed, for a bake that lands later
  worker: undefined, // undefined: not made yet; null: workers unavailable, bake on the main thread

  reset() {
    this.world++;
    this.job = null;
    this.bins = null;
    if (this.tex) { this.tex.dispose(); this.tex = null; }
    if (this.horizon) { this.horizon.dispose(); this.horizon = null; }
    if (!this.neutral) {
      this.neutral = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1, THREE.RGBAFormat);
      this.neutral.needsUpdate = true;
    }
    const u = this.uniforms, s = sunShade.uniforms;
    u.uBakeMap.value = this.neutral;
    u.uBakeBox.value.set(0, 0, 0, 0);
    s.uHorizonOn.value = 0;
    s.uHorizonMap.value = null;
  },

  // The grid's static channels (`ao`, `forest`, `shore`: 0..1 per vertex), and the horizon bake's inputs; the hills
  // read lit until the bake lands.
  build(grid, ao, forest, shore) {
    this.reset();
    const n = grid.nx, data = new Uint8Array(n * n * 4);
    for (let k = 0; k < n * n; k++) {
      data[k * 4] = 255;
      data[k * 4 + 1] = Math.round(ao[k] * 255);
      data[k * 4 + 2] = Math.round(forest[k] * 255);
      data[k * 4 + 3] = Math.round(shore[k] * 255);
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.tex = tex;
    // texel centres sit on the grid's vertices
    const size = n * grid.step;
    this.uniforms.uBakeMap.value = tex;
    this.uniforms.uBakeBox.value.set(grid.x0 - grid.step / 2, grid.z0 - grid.step / 2, 1 / size, 1 / size);

    // the atlas: as many directions as asked that fit the GPU's largest texture, in rows of `cols` tiles
    const Hz = WILD_LOOK.horizon, perSide = Math.floor(renderer.capabilities.maxTextureSize / n);
    this.n = n;
    this.dirs = Math.min(Hz.directions, perSide * perSide);
    this.cols = Math.min(this.dirs, perSide);
    this.rows = Math.ceil(this.dirs / this.cols);
    if (this.dirs < Hz.directions) console.warn(`Hill shadows baked for ${this.dirs} directions: the GPU's textures are too small for more`);
    sunShade.uniforms.uHorizonGrid.value.set(grid.x0, grid.z0, 1 / grid.step, n - 1);
    this.job = { world: this.world, heights: grid.data, n, cell: grid.step, angles: null, cols: this.cols,
      near: Hz.near, bias: Hz.bias, none: Hz.openSky, size: this.cols * n * this.rows * n };
  },

  // Spread the directions for latitude `lat` (sunBins) and bake, in the worker when there is one.
  bake(lat) {
    const job = this.job;
    this.job = null;
    this.bins = sunBins(lat, this.dirs);
    job.angles = Float32Array.from(this.bins.offsets, o => this.bins.start + o);
    const w = this.ensureWorker();
    if (w) { w.postMessage(job); return; }
    const out = new Uint16Array(job.size);
    bakeHorizons(job.heights, job.n, job.cell, job.angles, job.cols, job.near, job.bias, job.none, out);
    this.receive(job.world, out);
  },

  ensureWorker() {
    if (this.worker !== undefined) return this.worker;
    try {
      const src = `const bake = ${bakeHorizons.toString()};
onmessage = e => {
  const m = e.data, out = new Uint16Array(m.size);
  bake(m.heights, m.n, m.cell, m.angles, m.cols, m.near, m.bias, m.none, out);
  postMessage({ world: m.world, horizon: out }, [out.buffer]);
};`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      URL.revokeObjectURL(url);
      this.worker.onmessage = e => this.receive(e.data.world, e.data.horizon);
    } catch (e) {
      console.warn('Hill shadows bake on the main thread: no worker', e);
      this.worker = null;
    }
    return this.worker;
  },

  receive(world, horizon) {
    if (world !== this.world || !this.tex) return;
    const tex = new THREE.DataTexture(horizon, this.cols * this.n, this.rows * this.n, THREE.RedFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.unpackAlignment = 2;   // rows of half floats
    // the atlas is uploaded once and never changes, so its CPU copy (as large as the GPU one) is dropped after upload
    tex.onUpdate = () => { tex.image.data = null; };
    tex.needsUpdate = true;
    this.horizon = tex;
    const s = sunShade.uniforms;
    s.uHorizonMap.value = tex;
    s.uHorizonOn.value = 1;
    this.aim(this.sunDir);
    invalidate();
  },

  // Called with the sun's world direction and the site's latitude whenever the sky moves: starts a waiting bake, then
  // picks the two direction tiles the sun sits between, the blend between them, and its slope.
  aim(sunDir, lat) {
    this.sunDir.copy(sunDir);
    const s = sunShade.uniforms;
    s.uSunShadeSun.value.copy(sunDir);
    if (this.job && Number.isFinite(lat)) this.bake(lat);
    if (!this.horizon) return;
    const { start, offsets, wraps } = this.bins, last = offsets.length - 1, n = this.n;
    const past = wrapAngle(Math.atan2(sunDir.z, sunDir.x) - start);   // the sun's angle past the arc's start
    let d0, d1, blend;
    if (past >= offsets[last] && wraps) {
      // past the last bin round the whole circle: on into the first
      d0 = last; d1 = 0;
      blend = (past - offsets[last]) / (2 * Math.PI - offsets[last] + offsets[0]);
    } else if (past >= offsets[last]) {
      // in the gap the sun never crosses by day: held at the nearer end of the arc
      d0 = d1 = past - offsets[last] < 2 * Math.PI - past ? last : 0;
      blend = 0;
    } else {
      let lo = 0, hi = last;   // binary search for offsets[lo] <= past < offsets[lo + 1]
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (offsets[mid] <= past) lo = mid; else hi = mid; }
      const width = offsets[lo + 1] - offsets[lo];
      d0 = lo; d1 = lo + 1;
      blend = width > 0 ? Math.max(0, (past - offsets[lo]) / width) : 0;
    }
    const across = Math.hypot(sunDir.x, sunDir.z);
    s.uHorizonTiles.value.set((d0 % this.cols) * n, Math.floor(d0 / this.cols) * n, (d1 % this.cols) * n, Math.floor(d1 / this.cols) * n);
    // overhead the slope is as steep as the half floats hold, so every vertex is lit
    s.uHorizonSun.value.set(blend, across > 1e-6 ? sunDir.y / across : 65504, 1 / (this.cols * n), 1 / (this.rows * n));
  }
};

// GROUND LOOK: Tinyworld's ground on built-in lit materials (the hills' sun shadow is sunShade's, on every lit material);
// `ao` adds the cavity occlusion to the ambient light; `palette` paints Tinyworld's ground colours by height over the sea, slope and forest.
// Apply it first (innermost): later patches (waterClip, lampLight, groundDetail) build on its colour.
export const groundLook = {
  uniforms: { uLookSea: { value: 0 }, uLookPeak: { value: 1 } },   // sea level and highest peak, metres (WildernessWorld)
  TERRAIN: { palette: true, ao: true },
  LAYER: { palette: false, ao: true },   // city ground layers draped on the terrain
  AREA: { palette: false, blend: true, ao: true },   // land cover, its colour mixed toward the palette by aWild (matchWildGround)
  TREE: { palette: false, ao: false },

  // A Tinyworld colour (sRGB) as linear: a THREE.Color, or GLSL text.
  color(rgb) { return new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace); },
  glsl(rgb) { const c = this.color(rgb); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; },

  fragmentHeader() {
    const C = WILD_LOOK.colors, B = WILD_LOOK.biome, g = c => this.glsl(c), f = x => x.toFixed(5);
    return `uniform sampler2D uBakeMap;
uniform vec4 uBakeBox;
uniform float uLookSea, uLookPeak;
varying vec3 vLookW, vLookN;
vec4 lookBakeAt(vec2 xz) {
  vec2 uv = (xz - uBakeBox.xy) * uBakeBox.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(1.0, 1.0, 0.0, 1.0);
  return texture2D(uBakeMap, uv);
}
float lookHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float lookNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lookHash(i), lookHash(i + vec2(1, 0)), f.x), mix(lookHash(i + vec2(0, 1)), lookHash(i + 1.0), f.x), f.y);
}
// Tinyworld's ground colour: grass and dry grass, forest, beach sand and seabed (where shore), rock on slopes and
// above the treeline, snow
vec3 lookGround(vec3 w, vec3 n, float forest, float shore) {
  float y = w.y - uLookSea, slope = 1.0 - n.y;
  float d = lookNoise(w.xz * 2.0) * 0.15 + lookNoise(w.xz * 0.35) * 0.35 + lookNoise(w.xz * 0.06) * 0.3 + lookNoise(w.xz * 0.012) * 0.2;
  vec3 c = mix(${g(C.grass)}, ${g(C.dry)}, smoothstep(0.45, 0.8, d) * 0.8);
  c = mix(c, ${g(C.forest)}, forest);
  c = mix(c, ${g(C.sand)}, (1.0 - smoothstep(${f(B.beach * 0.5)}, ${f(B.beach)} + d * 3.0, y)) * shore);
  c = mix(c, ${g(C.seabed)}, (1.0 - smoothstep(-4.0, 0.0, y)) * shore);
  float alpine = smoothstep(uLookPeak * ${f(B.treeline * 0.85)}, uLookPeak * ${f(B.treeline * 1.2)}, y + d * 40.0);
  c = mix(c, ${g(C.rock)} * (0.75 + 0.5 * d), max(smoothstep(0.28, 0.45, slope + d * 0.1), alpine * 0.7));
  return mix(c, ${g(C.snow)}, smoothstep(uLookPeak * ${f(B.snowline)}, uLookPeak * ${f(B.snowline * 1.12)}, y + d * 60.0)
    * (1.0 - smoothstep(0.45, 0.65, slope)));
}
`;
  },

  apply(mat, opts) {
    if (!groundBake.uniforms.uBakeMap.value) groundBake.reset();
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    const u = { ...groundBake.uniforms, ...this.uniforms }, header = this.fragmentHeader();
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      Object.assign(sh.uniforms, u);
      const wildVarying = opts.blend ? 'varying float vWild;\n' : '';
      sh.vertexShader = (opts.blend ? 'attribute float aWild;\n' : '') + wildVarying + 'varying vec3 vLookW, vLookN;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  vLookN = mat3(modelMatrix) * objectNormal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec4 lookW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  lookW = instanceMatrix * lookW;
  #endif
  vLookW = (modelMatrix * lookW).xyz;${opts.blend ? '\n  vWild = aWild;' : ''}`);
      let fs = wildVarying + header + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  vec4 lookBake = lookBakeAt(vLookW.xz);` + (opts.palette ? `
  diffuseColor.rgb = lookGround(vLookW, normalize(vLookN), lookBake.b, lookBake.a);` : ''));
      if (opts.blend) fs = fs.replace('#include <color_fragment>', `#include <color_fragment>
  if (vWild > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, lookGround(vLookW, normalize(vLookN), lookBake.b, lookBake.a), vWild);`);
      if (opts.ao) fs = fs.replace('#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= lookBake.g;`);
      sh.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + `|groundlook${opts.palette ? 'p' : ''}${opts.blend ? 'b' : ''}${opts.ao ? 'a' : ''}`;
    return mat;
  }
};

// Terrain mesh straight from a HeightGrid, drawn by ground cell in Tinyworld's ground look. `skip(i, j)` drops a quad (inside the city); `sink(x, z)` lowers a vertex.
function heightMesh(grid, skip = null, sink = null) {
  const { nx, nz, x0, z0, step, data } = grid;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0, k = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++, k++) {
      const x = x0 + i * step, z = z0 + j * step;
      pos[k * 3] = x; pos[k * 3 + 1] = data[k] - (sink ? sink(x, z) : 0); pos[k * 3 + 2] = z;
    }
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      if (skip && skip(i, j)) continue;
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(nx * nz > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mat = groundDetail(groundLook.apply(new THREE.MeshLambertMaterial(), groundLook.TERRAIN), SURFACE.natural);
  const mesh = cellCull(new THREE.Mesh(g, mat), false, TERRAIN_CELL_M);
  mesh.receiveShadow = true;
  return mesh;
}

// Shoreline points an animal can see water at (the Arena's water.deriveLocations), from a HeightGrid.
function shoreline(grid, level, skip = null) {
  const out = [];
  const N = 128;
  const b = { minX: grid.x0, minZ: grid.z0, maxX: grid.x0 + (grid.nx - 1) * grid.step, maxZ: grid.z0 + (grid.nz - 1) * grid.step };
  const dx = (b.maxX - b.minX) / (N - 1), dz = (b.maxZ - b.minZ) / (N - 1);
  const h = new Float64Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) h[iz * N + ix] = grid.at(b.minX + ix * dx, b.minZ + iz * dz);
  }
  const cand = [];
  for (let iz = 1; iz < N - 1; iz++) {
    for (let ix = 1; ix < N - 1; ix++) {
      if (h[iz * N + ix] >= level) continue;
      if (h[iz * N + ix - 1] < level && h[iz * N + ix + 1] < level &&
        h[(iz - 1) * N + ix] < level && h[(iz + 1) * N + ix] < level) continue;
      const x = b.minX + ix * dx, z = b.minZ + iz * dz;
      if (skip && skip(x, z)) continue;
      cand.push(x, z);
    }
  }
  const order = new Uint32Array(cand.length / 2);
  for (let i = 0; i < order.length; i++) order[i] = i;
  for (let i = order.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  const minSep = Math.max(18 * NPC_UNIT, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * 0.035);
  const minSepSq = minSep * minSep;
  const MAX_POINTS = 160;
  for (let o = 0; o < order.length && out.length < MAX_POINTS; o++) {
    const wx = cand[order[o] * 2], wz = cand[order[o] * 2 + 1];
    let ok = true;
    for (let k = 0; k < out.length; k++) {
      const ddx = wx - out[k][0], ddz = wz - out[k][1];
      if (ddx * ddx + ddz * ddz < minSepSq) { ok = false; break; }
    }
    if (ok) out.push([wx, wz, level]);
  }
  return out;
}

// Everything the wild part of a world adds to the scene, disposed as one.
const wildLayers = [];

function addWildLayer(obj) {
  scene.add(obj);
  wildLayers.push(obj);
  invalidate();
  return obj;
}

export function clearWildLayers() {
  const mats = new Set();
  for (const o of wildLayers) {
    scene.remove(o);
    o.traverse(n => {
      if (n.isInstancedMesh) n.dispose();
      if (n.geometry) n.geometry.dispose();
      if (n.material) mats.add(n.material);
    });
  }
  for (const m of mats) m.dispose();
  wildLayers.length = 0;
  invalidate();
}

// Height `h` at (x, z) inside bounds `b`, lowered toward the sea floor (`floor`) near the edge; small worlds get a narrower coast.
function coastHeight(x, z, h, b, floor) {
  const k = Math.min(1, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) / 500);
  const d = Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
  const w = (wildTerrain.valueNoise(x / 90 + 3.7, z / 90 - 5.2) * 2 - 1) * COAST_WOBBLE * k;
  const t = wildTerrain.smoothstep(COAST_SEA * k, (COAST_SEA + COAST_LAND) * k, d + w);
  return floor + (h - floor) * t;
}

class WildWater {
  constructor() {
    this.COLOR = 0x276376;
    this.ENV_INTENSITY = 2.0;
    this.TILE_A = 26 * NPC_UNIT;
    this.TILE_B = 11 * NPC_UNIT;
    this.FLOW_A = { x: 0.460, y: 0.270 };
    this.FLOW_B = { x: -0.280, y: -0.350 };
    this.NORMAL_SIZE = 256;
    this.NORMAL_CELLS = 8;
    this.NORMAL_STRENGTH = 6.0;
    this.DEPTH_OFFSET_FACTOR = 1.0;
    this.DEPTH_OFFSET_UNITS = 1.0;
    this.SEGMENTS = 64;
    this.plane = null;
    this.seabed = null;
    this.depthTex = null;           // the wild sea's depth under the surface (createPlane)
    this.time = { value: 0 };       // seconds, the wild sea's wave clock (update)
    this.cityMaps = null;
    this.normalA = null;
    this.normalB = null;
    this.envMap = null;
  }

  buildNormalTexture(size, cells, strength) {
    const hash2 = (x, y) => {
      const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };
    const wrap = v => ((v % cells) + cells) % cells;
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = fx - ix, ty = fy - iy;
        const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty);
        const x0 = wrap(ix), x1 = wrap(ix + 1), y0 = wrap(iy), y1 = wrap(iy + 1);
        const a = hash2(x0, y0), b = hash2(x1, y0), c = hash2(x0, y1), d = hash2(x1, y1);
        const top = a + (b - a) * ux, bot = c + (d - c) * ux;
        h[y * size + x] = top + (bot - top) * uy;
      }
    }
    const at = (x, y) => h[((y % size) + size) % size * size + (((x % size) + size) % size)];
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5 * strength;
        const dy = (at(x, y + 1) - at(x, y - 1)) * 0.5 * strength;
        const len = Math.hypot(dx, dy, 1);
        const o = (y * size + x) * 4;
        data[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
        data[o + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
        data[o + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    return tex;
  }

  getEnvMap() {
    if (this.envMap) return this.envMap;
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const ctx = c.getContext('2d');
    const sky = new THREE.Color(0x87CEEB);
    const grad = ctx.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0, '#' + sky.clone().offsetHSL(0, 0, 0.10).getHexString());
    grad.addColorStop(0.55, '#' + sky.getHexString());
    grad.addColorStop(1, '#' + scene.fog.color.getHexString());
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);
    const equirect = new THREE.CanvasTexture(c);
    equirect.mapping = THREE.EquirectangularReflectionMapping;
    equirect.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envMap = pmrem.fromEquirectangular(equirect).texture;
    pmrem.dispose();
    equirect.dispose();
    return this.envMap;
  }

  ensureNormals() {
    if (this.normalA) return;
    this.normalA = this.buildNormalTexture(this.NORMAL_SIZE, this.NORMAL_CELLS, this.NORMAL_STRENGTH);
    this.normalB = this.normalA.clone();
    this.normalB.needsUpdate = true;
  }

  // The water look: physical surface, two scrolling normal maps, sky reflection, translucent, seen from both sides.
  surfaceMaterial(normalA, normalB, offsetFactor, offsetUnits) {
    return new THREE.MeshPhysicalMaterial({
      color: this.COLOR,
      roughness: 0.18,
      metalness: 0.0,
      normalMap: normalA,
      normalScale: new THREE.Vector2(0.50, 0.50),
      clearcoat: 1.0,
      clearcoatRoughness: 0.14,
      clearcoatNormalMap: normalB,
      clearcoatNormalScale: new THREE.Vector2(0.35, 0.35),
      envMap: this.getEnvMap(),
      envMapIntensity: this.ENV_INTENSITY,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: offsetFactor,
      polygonOffsetUnits: offsetUnits,
    });
  }

  // The wild sea in Tinyworld's look: colour and opacity by depth (`depthTex` over `box`, `deep` metres past it), shore
  // foam, its four summed waves as the surface normal and its Fresnel sky. The physical surface adds the sun glint.
  wildMaterial(depthTex, box, deep) {
    const W = WILD_LOOK.water, g = c => groundLook.glsl(c), f = x => x.toFixed(5);
    const m = new THREE.MeshPhysicalMaterial({
      roughness: W.roughness,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: W.clearcoatRoughness,
      envMap: this.getEnvMap(),
      envMapIntensity: this.ENV_INTENSITY,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: this.DEPTH_OFFSET_FACTOR,
      polygonOffsetUnits: this.DEPTH_OFFSET_UNITS,
    });
    const uniforms = { uDepthMap: { value: depthTex }, uDepthBox: { value: box }, uDeepDepth: { value: deep },
      uWaterTime: this.time };
    const waves = W.waves.map(([dx, dz, freq, speed, amp]) => {
      const l = Math.hypot(dx, dz), d = `vec2(${f(dx / l)}, ${f(dz / l)})`;
      return `${d} * cos(dot(p, ${d}) * ${f(freq)} + uWaterTime * ${f(speed)}) * ${f(amp)}`
        + ` * (1.0 - smoothstep(${f(W.waveAlias[0])}, ${f(W.waveAlias[1])}, ${f(freq)} * px))`;
    }).join('\n    + ');
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = 'varying vec3 vWaterW;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vWaterW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = `uniform sampler2D uDepthMap;
uniform vec4 uDepthBox;
uniform float uDeepDepth, uWaterTime;
varying vec3 vWaterW;
float waterDepthAt(vec2 xz) {
  vec2 uv = (xz - uDepthBox.xy) * uDepthBox.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return uDeepDepth;
  return texture2D(uDepthMap, uv).r;
}
// px: metres per pixel here; a wave whose radians per pixel pass waveAlias fades out instead of aliasing far off
vec2 waterSlope(vec2 p) {
  float px = length(fwidth(p));
  return ${waves};
}
` + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  float wDepth = waterDepthAt(vWaterW.xz);
  float wFoam = (1.0 - smoothstep(0.0, ${f(W.foamDepth)}, wDepth)) * (0.55 + 0.45 * sin(wDepth * 8.0 - uWaterTime * 2.0)) * 0.5;
  diffuseColor.rgb = mix(mix(${g(W.shallow)}, ${g(W.deep)}, 1.0 - exp(-wDepth * ${f(W.tintPerMetre)})), ${g(W.foam)}, wFoam);
  diffuseColor.a = mix(${f(W.alpha[0])}, ${f(W.alpha[1])}, 1.0 - exp(-wDepth * ${f(W.alphaPerMetre)}));`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  vec2 wSlope = waterSlope(vWaterW.xz);
  normal = normalize((viewMatrix * vec4(-wSlope.x * ${f(W.waveSlope)}, 1.0, -wSlope.y * ${f(W.waveSlope)}, 0.0)).xyz) * faceDirection;
  // a wave never faces away from the eye (Tinyworld clamps dot(n, v) at 0); at grazing angles it would shade dark
  vec3 wView = normalize(vViewPosition);
  normal = normalize(normal + wView * max(0.0, ${f(W.minFacing)} - dot(normal, wView)));`)
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
  #ifdef USE_CLEARCOAT
  clearcoatNormal = normal;
  #endif`)
        // Tinyworld's Fresnel sky: toward the sky colour (the game's fog colour, which follows the hour) at grazing angles
        .replace('#include <opaque_fragment>', `#ifdef USE_FOG
  float wFres = 0.02 + 0.98 * pow(1.0 - max(dot(normal, wView), 0.0), 5.0);
  outgoingLight = mix(outgoingLight, fogColor, wFres * ${f(W.skyReflect)});
  #endif
  #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'wildwater';
    return m;
  }

  // The same surface for city water: draped mesh, world-metre UVs, own normal maps, pulled toward the camera over the ground.
  cityMaterial(bias) {
    this.ensureNormals();
    const a = this.normalA.clone(), b = this.normalA.clone();
    a.needsUpdate = b.needsUpdate = true;
    a.repeat.set(1 / this.TILE_A, 1 / this.TILE_A);
    b.repeat.set(1 / this.TILE_B, 1 / this.TILE_B);
    this.cityMaps = [a, b];
    return this.surfaceMaterial(a, b, -bias, -bias);
  }

  // Surface over bounds `b` at `level`, minus the `hole` square (city water); sea runs OCEAN_REACH past bounds, its floor
  // `floorDepth` below the surface. `grid` gives the depth under the surface inside the bounds.
  createPlane(b, level, hole, grid, floorDepth) {
    this.dispose();
    const piece = (x0, x1, z0, z1, seg) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, seg, seg);
      g.rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      return g;
    };
    let geometry;
    if (hole > 0) {
      geometry = mergeGeometries([
        piece(b.minX, b.maxX, b.minZ, -hole, 24), piece(b.minX, b.maxX, hole, b.maxZ, 24),
        piece(b.minX, -hole, -hole, hole, 16), piece(hole, b.maxX, -hole, hole, 16)
      ], false);
    } else {
      geometry = piece(b.minX, b.maxX, b.minZ, b.maxZ, this.SEGMENTS);
    }
    const R = OCEAN_REACH;
    const sea = () => [
      piece(b.minX - R, b.maxX + R, b.minZ - R, b.minZ, 8), piece(b.minX - R, b.maxX + R, b.maxZ, b.maxZ + R, 8),
      piece(b.minX - R, b.minX, b.minZ, b.maxZ, 8), piece(b.maxX, b.maxX + R, b.minZ, b.maxZ, 8)
    ];
    geometry = mergeGeometries([geometry, ...sea()], false);

    // depth under the surface at each grid vertex (half float, so the shore foam bands stay smooth)
    const n = grid.nx, depth = new Uint16Array(n * grid.nz);
    for (let k = 0; k < depth.length; k++) depth[k] = THREE.DataUtils.toHalfFloat(Math.max(0, level - grid.data[k]));
    const tex = new THREE.DataTexture(depth, n, grid.nz, THREE.RedFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.depthTex = tex;
    const box = new THREE.Vector4(grid.x0 - grid.step / 2, grid.z0 - grid.step / 2, 1 / (n * grid.step), 1 / (grid.nz * grid.step));

    const mesh = new THREE.Mesh(geometry, this.wildMaterial(tex, box, floorDepth));
    mesh.position.y = level;
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.plane = mesh;

    // the sea floor past the edge, meeting the terrain's own floor at the bounds
    const bed = new THREE.Mesh(mergeGeometries(sea(), false),
      new THREE.MeshLambertMaterial({ color: groundLook.color(WILD_LOOK.colors.seabed) }));
    bed.position.y = level - floorDepth;
    bed.frustumCulled = false;
    scene.add(bed);
    this.seabed = bed;
    invalidate();
    return mesh;
  }

  reset() { this.dispose(); }   // teardownWorld's entry
  dispose() {
    if (this.seabed) {
      scene.remove(this.seabed);
      this.seabed.geometry.dispose();
      this.seabed.material.dispose();
      this.seabed = null;
    }
    if (this.depthTex) { this.depthTex.dispose(); this.depthTex = null; }
    if (!this.plane) return;
    scene.remove(this.plane);
    this.plane.geometry.dispose();
    this.plane.material.dispose();
    this.plane = null;
  }

  update(timeSeconds) {
    if (this.cityMaps) {
      this.cityMaps[0].offset.set((this.FLOW_A.x * timeSeconds) % 1, (this.FLOW_A.y * timeSeconds) % 1);
      this.cityMaps[1].offset.set((this.FLOW_B.x * timeSeconds) % 1, (this.FLOW_B.y * timeSeconds) % 1);
    }
    this.time.value = timeSeconds;   // the wild sea's waves and foam
  }
}

class Cabin extends THREE.Group {
  constructor({
    scale = 1,
    position = new THREE.Vector3(0, 0, 0),
    rotationY = 0
  } = {}) {
    super();
    this.position.copy(position);
    this._build();
    this.scale.set(scale, scale, scale);
    this.rotation.y = rotationY;
  }

  _build() {
    const M = {
      log: new THREE.MeshStandardMaterial({ color: 0xA0693A, roughness: 0.9 }),
      logDark: new THREE.MeshStandardMaterial({ color: 0x6B4226, roughness: 0.95 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x3a2b1b, roughness: 0.92 }),
      stone: new THREE.MeshStandardMaterial({ color: 0x9a9080, roughness: 1 }),
    };

    const CW = 80;
    const CD = 60;
    const LR = 2.5;
    const LD = LR * 2;
    const WALL_H = 44;
    const FLOOR_Y = 2;
    const ROWS = Math.floor(WALL_H / LD);
    const DOOR_WIDTH = 18;
    const DOOR_HEIGHT = 42;

    const parts = new Map();
    const place = new THREE.Object3D();
    const put = (geo, mat, x, y, z, rx = 0, rz = 0) => {
      place.position.set(x, y, z);
      place.rotation.set(rx, 0, rz);
      place.updateMatrix();
      geo.applyMatrix4(place.matrix);
      if (!parts.has(mat)) parts.set(mat, []);
      parts.get(mat).push(geo);
    };

    const box = (w, h, d, mat, x = 0, y = 0, z = 0) => put(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

    const hlog = (len, mat, x, y, z, axis) => put(new THREE.CylinderGeometry(LR, LR, len, 10), mat, x, y, z,
      axis === 'x' ? Math.PI / 2 : 0, axis === 'z' ? Math.PI / 2 : 0);

    box(CW + 8, FLOOR_Y, CD + 8, M.logDark, 0, FLOOR_Y / 2, 0);

    for (let i = 0; i < ROWS; i++) {
      const y = FLOOR_Y + i * LD + LR;
      const bottomOfLog = y - LR;

      if (bottomOfLog < FLOOR_Y + DOOR_HEIGHT) {
        const sideLength = (CW / 2 + LD) - DOOR_WIDTH / 2;
        hlog(sideLength, M.log, -(DOOR_WIDTH / 2) - sideLength / 2, y, CD / 2, 'z');
        hlog(sideLength, M.log, (DOOR_WIDTH / 2) + sideLength / 2, y, CD / 2, 'z');
      } else {
        hlog(CW + LD * 2, M.log, 0, y, CD / 2, 'z');
      }

      hlog(CW + LD * 2, M.log, 0, y, -CD / 2, 'z');
      hlog(CD, M.log, -CW / 2, y, 0, 'x');
      hlog(CD, M.log, CW / 2, y, 0, 'x');
    }

    const ROOF_BASE = FLOOR_Y + WALL_H - 4;
    const RIDGE_H = 34;
    const OVH = 8;

    [[-1], [1]].forEach(([sx]) => {
      const run = CW / 2 + OVH;
      const rise = RIDGE_H;
      const panelLen = Math.sqrt(run * run + rise * rise);
      const angle = Math.atan2(rise, run) * sx * -1;
      put(new THREE.BoxGeometry(panelLen, 3, CD + OVH * 2 + 4), M.roof, sx * run / 2, ROOF_BASE + rise / 2, 0, 0, angle);
    });

    const gableMat = new THREE.MeshStandardMaterial({ color: 0x3a2b1b, roughness: 0.92, side: THREE.DoubleSide });
    [-1, 1].forEach(sz => {
      const shape = new THREE.Shape();
      shape.moveTo(-(CW / 2 + OVH), 0);
      shape.lineTo((CW / 2 + OVH), 0);
      shape.lineTo(0, RIDGE_H);
      shape.lineTo(-(CW / 2 + OVH), 0);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: LD * 2, bevelEnabled: false });
      put(geo, gableMat, 0, ROOF_BASE, sz * (CD / 2 + OVH + 2) - (sz * LD * 2));
    });

    const CHX = -18;
    const CHZ = -12;
    const CHW = 11;
    const CHD = 11;
    const topOfChimney = ROOF_BASE + RIDGE_H + 20;

    box(CHW, topOfChimney, CHD, M.stone, CHX, topOfChimney / 2, CHZ);
    box(CHW + 4, 2.5, CHD + 4, M.logDark, CHX, topOfChimney + 1.25, CHZ);

    for (const [mat, geos] of parts) {
      const mesh = castStaticShadow(new THREE.Mesh(mergeGeometries(geos, false), mat));
      mesh.receiveShadow = true;
      this.add(mesh);
      for (const g of geos) g.dispose();
    }
  }
}

// Rain shelter rectangles (cabin roofs), rasterised into the rain's roof map beside the city's shells.
// Cabin shelter rectangles (interiors), for rain roofs and cabinAt; reset assigns a new list (rain compares identity).
export const shelters = {
  list: [],
  reset() { this.list = []; }
};

// The Arena's CabinSystem.buildColliders boxes, as obstacle-index solids plus the door lane and rain shelter.
function cabinObstacles(cx, cz, s, rotationY, baseY) {
  const CW = 80 * s, CD = 60 * s;
  const LR = 2.5 * s;
  const WALL_H = 44 * s;
  const FLOOR_Y = 2 * s;
  const WALL_THICK = LR * 2;
  const DOOR_WIDTH = 18 * s;
  const DOOR_HEIGHT = 42 * s;

  const ROOF_BASE = FLOOR_Y + WALL_H - 4 * s;
  const RIDGE_H = 34 * s;
  const OVH = 8 * s;
  const roofTop = ROOF_BASE + RIDGE_H;

  const CHW = 11 * s, CHD = 11 * s;
  const CHX_local = -18 * s, CHZ_local = -12 * s;
  const chimneyTop = ROOF_BASE + RIDGE_H + 20 * s;

  const halfDoor = DOOR_WIDTH / 2;
  const frontLZ = CD / 2;
  const backLZ = -CD / 2;

  const by = baseY;
  const localBoxes = [
    { minX: -(CW / 2 + 4 * s), maxX: CW / 2 + 4 * s, minY: by, maxY: by + FLOOR_Y, minZ: -(CD / 2 + 4 * s), maxZ: CD / 2 + 4 * s, walkable: true },
    { minX: -CW / 2 - WALL_THICK, maxX: -halfDoor, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: frontLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: halfDoor, maxX: CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: frontLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: -halfDoor, maxX: halfDoor, minY: by + FLOOR_Y + DOOR_HEIGHT, maxY: by + FLOOR_Y + WALL_H, minZ: frontLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: -CW / 2 - WALL_THICK, maxX: CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: backLZ - WALL_THICK, maxZ: backLZ + WALL_THICK },
    { minX: -CW / 2 - WALL_THICK, maxX: -CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: backLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: CW / 2 - WALL_THICK, maxX: CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: backLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: -(CW / 2 + OVH) - WALL_THICK, maxX: 0, minY: by + ROOF_BASE, maxY: by + roofTop + 5 * s, minZ: -(CD / 2 + OVH), maxZ: CD / 2 + OVH },
    { minX: 0, maxX: (CW / 2 + OVH) + WALL_THICK, minY: by + ROOF_BASE, maxY: by + roofTop + 5 * s, minZ: -(CD / 2 + OVH), maxZ: CD / 2 + OVH },
    { minX: CHX_local - CHW / 2, maxX: CHX_local + CHW / 2, minY: by + FLOOR_Y, maxY: by + chimneyTop + 5 * s, minZ: CHZ_local - CHD / 2, maxZ: CHZ_local + CHD / 2 },
  ];

  const cosR = Math.cos(rotationY), sinR = Math.sin(rotationY);
  const toWorld = (lx, lz) => [cx + lx * cosR + lz * sinR, cz - lx * sinR + lz * cosR];
  const solids = localBoxes.map(b => {
    const pts = [toWorld(b.minX, b.minZ), toWorld(b.maxX, b.minZ), toWorld(b.maxX, b.maxZ), toWorld(b.minX, b.maxZ)];
    return { pts, ...bounds(pts), base: b.minY, top: b.maxY, tags: null, walkable: !!b.walkable };
  });

  const shMaxX = (CW / 2 + OVH) + WALL_THICK;
  const shMaxZ = CD / 2 + OVH;
  const shelter = {
    cx, cz, cosR, sinR,
    minX: -shMaxX, maxX: shMaxX, minZ: -shMaxZ, maxZ: shMaxZ,
    topY: by + roofTop + 5 * s,
    reach: Math.hypot(shMaxX, shMaxZ),
    // the room inside the walls (cabinAt)
    inHalfX: CW / 2 - WALL_THICK, inHalfZ: CD / 2 - WALL_THICK,
    floorY: by + FLOOR_Y, ceilY: by + FLOOR_Y + WALL_H
  };
  const o = toWorld(0, frontLZ + WALL_THICK), q = toWorld(0, frontLZ - WALL_THICK);
  return { solids, shelter, throat: [o[0], o[1], q[0], q[1]] };
}

// The Arena's placement: `count` cabins on dry ground, the first at `first`; `pick()` draws a candidate [x, z].
function placeCabins(count, first, firstYaw, pick, heightAt, level) {
  const scale = CABIN_SCALE * CABIN_M;
  const minSep = 300 * NPC_UNIT;
  const placed = [];
  for (let i = 0; i < count; i++) {
    let cx, cz, tries = 0;
    if (i === 0 && first) {
      [cx, cz] = first;
    } else {
      do {
        [cx, cz] = pick();
        tries++;
      } while (tries < 50 && (heightAt(cx, cz) < level + 4 * NPC_UNIT ||
        placed.some(c => Math.hypot(cx - c.x, cz - c.z) < minSep)));
    }
    const rotY = i === 0 ? firstYaw : (Math.floor(Math.random() * 4)) * (Math.PI / 2);
    const gy = heightAt(cx, cz);
    const c = new Cabin({ scale, position: new THREE.Vector3(cx, gy, cz), rotationY: rotY });
    addWildLayer(c);
    const ob = cabinObstacles(cx, cz, scale, rotY, gy);
    addSolids(ob.solids);
    cover.add(ob.solids.filter(w => !w.walkable));
    collision.obstacleThroats.push(ob.throat);
    shelters.list.push(ob.shelter);
    placed.push({ x: cx, z: cz, y: gy, yaw: rotY, floor: gy + 2 * scale });
  }
  return placed;
}

// PEBBLES: the Arena's scattered rocks, sizes in metres.
class PebbleRenderer {
  constructor() {
    this.MAX_INSTANCES = 4000;
    this.GEOMETRIES = [
      new THREE.SphereGeometry(1, 6, 4),
      new THREE.SphereGeometry(1, 8, 5),
      new THREE.SphereGeometry(1, 10, 6),
    ];
    this.MATERIALS = [
      new THREE.MeshStandardMaterial({ color: 0x888070, roughness: 0.95, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x706858, roughness: 0.92, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x5a5248, roughness: 0.90, metalness: 0.05 }),
    ];
    this.data = [];
    this.meshes = null;

    this._pos = new THREE.Vector3();
    this._pquat = new THREE.Quaternion();
    this._pscale = new THREE.Vector3();
    this._pmat4 = new THREE.Matrix4();
    this._paxis = new THREE.Vector3(0, 1, 0);
  }

  init() {
    this.dispose();
    this.meshes = this.GEOMETRIES.map((geo, i) => {
      const mesh = new THREE.InstancedMesh(geo, this.MATERIALS[i], this.MAX_INSTANCES);
      castStaticShadow(mesh).receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
  }

  reset() { this.dispose(); }   // teardownWorld's entry
  dispose() {
    if (!this.meshes) return;
    for (const mesh of this.meshes) { scene.remove(mesh); mesh.dispose(); }
    this.meshes = null;
    this.data = [];
  }

  // `pick()` draws a cluster centre [x, z] (or null); `heightAt` is the provider's ground.
  place(pick, heightAt) {
    this.data = [];
    const count = Math.floor(60 * Math.log1p(CONFIG.scale));
    for (let i = 0; i < count && this.data.length < this.MAX_INSTANCES; i++) {
      const c = pick();
      if (!c) continue;
      const [cx, cz] = c;
      const clusterSize = Math.random() < 0.6 ? Math.floor(Math.random() * 4) + 2 : 1;
      for (let j = 0; j < clusterSize && this.data.length < this.MAX_INSTANCES; j++) {
        const spread = clusterSize > 1 ? 30 * NPC_UNIT : 0;
        const px = cx + (Math.random() - 0.5) * spread;
        const pz = cz + (Math.random() - 0.5) * spread;
        const radius = (2 + Math.random() * 10) * NPC_UNIT;
        const squashY = 0.5 + Math.random() * 0.5;
        const rotY = Math.random() * Math.PI * 2;
        this.data.push({ x: px, z: pz, radius, squashY, rotY });
      }
    }
    this.update(heightAt);
  }

  update(heightAt) {
    if (!this.meshes) return;
    const counts = [0, 0, 0];
    for (const p of this.data) {
      const tier = p.radius < 5 * NPC_UNIT ? 0 : p.radius < 9 * NPC_UNIT ? 1 : 2;
      const idx = counts[tier];
      const groundY = heightAt(p.x, p.z);
      this._pos.set(p.x, groundY + p.radius * p.squashY * 0.5, p.z);
      this._pquat.setFromAxisAngle(this._paxis, p.rotY);
      this._pscale.set(p.radius, p.radius * p.squashY, p.radius);
      this._pmat4.compose(this._pos, this._pquat, this._pscale);
      this.meshes[tier].setMatrixAt(idx, this._pmat4);
      counts[tier]++;
    }
    for (let i = 0; i < 3; i++) perf.instances(this.meshes[i], counts[i]);
    invalidate();
  }
}

const wildTerrain = new WildTerrain();
export const wildWater = new WildWater();
export const pebbles = new PebbleRenderer();
// WORLD PROVIDERS: bounds, wraps, heightAt, isWater, surface, waterSources, population, regrow; flags shadows/companion/rays.

// CITY: the OpenStreetMap / Terrarium city; buildCity makes the geometry, this adds NPC data and answers queries.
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
  }

  build() {
    const f = this.features;
    // water over the whole measured square (the terrain base, which the wilderness world walks on past the radius); off it counts as dry
    const h = elevation.active ? Math.min(this.radius + ELEV_MARGIN, elevation.half) : this.radius;
    cityWater.build(f, -h, -h, h, h);
    waterClip.set(cityWater);
    this.buildWaterBed();
    places.build(f);
    this.buildGreens(f.areas);
    this.roadIdx = roadIndex(f.roads);
    this.buildSidewalks(f.roads);
    // markings, parked cars and lamps, then the benches and hydrants
    streets.build(f, h, f.props);
    buildProps(f.props, f.roads);
    placeFoodBoxes(this);
  }

  teardown() {
    streets.clear();
    cover.clear();
    cityWater.clear();
    places.list.length = 0;
    places.byKind = {};
    clearFoodBoxes();
  }

  // The drawn bed under the painted water (a layer, so clearLayers frees it); the far ground plane drops under it.
  buildWaterBed() {
    const bed = cityWater.bedGeometry();
    if (!bed) return;
    const mesh = new THREE.Mesh(bed.geometry, new THREE.MeshLambertMaterial({ color: cityWater.BED_COLOR }));
    scene.add(mesh);
    layers.push(mesh);
    if (elevation.active) ground.position.y = Math.min(ground.position.y, bed.minY - 0.3);
    invalidate();
  }

  // the bed under water, as the wild lakes; bridges (roads stamped dry) stay at the surface
  heightAt(x, z) { return elevation.at(x, z) - cityWater.depthAt(x, z); }
  isWater(x, z) { return cityWater.wetAt(x, z); }

  // Floor indoors, else ground; over water the surface with bed `dip` and float depth, so everyone swims alike.
  surface(x, z, out) {
    const i = shellAt(x, z);
    out.base = i >= 0 && !collision.shells[i].raised ? collision.shells[i].floor : elevation.at(x, z);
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

  // Spawn candidates (engine checks isOpen, spacing): people on sidewalks and open ground, deer on green areas, see plantSpot.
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
      const half = (r.width ?? ROAD_WIDTH[r.kind]) / 2;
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

  // A sidewalk beside a street, or anywhere across a path.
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

  // Green land cover with bounds and cumulative (habitat-weighted) area, for picks weighted by size.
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

  // Random point in a green area picked by area; null if it lands outside the ring.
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

  // City: where a plant can grow: green areas if any, else open ground; never road, indoors or water.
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
// WILD PINES: Tinyworld's unit-height pine, [radius, base, top, part] per cone: a trunk (part 0) and two needle cones.
const PINE_CONES = [[0.07, 0.0, 0.3, 0], [0.36, 0.15, 0.72, 1], [0.25, 0.45, 1.0, 1]];

function pineGeometry(seg = 7) {
  const pos = [], nrm = [], part = [];
  for (const [r, y0, y1, p] of PINE_CONES) {
    const h = y1 - y0, side = a => { const v = new THREE.Vector3(Math.cos(a) * h, r, Math.sin(a) * h).normalize(); return [v.x, v.y, v.z]; };
    for (let s = 0; s < seg; s++) {
      const a0 = s / seg * Math.PI * 2, a1 = (s + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
      pos.push(Math.cos(a1) * r, y0, Math.sin(a1) * r, Math.cos(a0) * r, y0, Math.sin(a0) * r, 0, y1, 0);
      nrm.push(...side(a1), ...side(a0), ...side(am));
      part.push(p, p, p);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

// TREE LOOK. Tinyworld's tree shading, shared by the wild pines and the city's trees. A brown trunk, leaves between its
// dark and light green by each tree's tint, both mottled, with the sky's light fading toward the foot of the tree.
const treeLook = {
  // What the shader reads. `part` is 0 for bark and 1 for leaves (one number, or one per vertex), `tints` is one number
  // per tree, and `rise` is a start and a span per tree, which place this piece's local y within the whole tree.
  setAttributes(geometry, part, tints, rise) {
    const parts = typeof part === 'number' ? new Float32Array(geometry.attributes.position.count).fill(part) : part;
    geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
    geometry.setAttribute('aTint', tints);
    geometry.setAttribute('aRise', new THREE.InstancedBufferAttribute(rise, 2));
  },

  material() {
    const C = WILD_LOOK.colors, S = WILD_LOOK.treeShade, color = c => groundLook.glsl(c), num = x => x.toFixed(3);
    const mat = groundLook.apply(new THREE.MeshLambertMaterial(), groundLook.TREE);
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      const varyings = 'varying float vTreePart, vTreeTint, vTreeRise;\n';
      sh.vertexShader = 'attribute float aPart, aTint;\nattribute vec2 aRise;\n' + varyings + sh.vertexShader.replace(
        '#include <begin_vertex>', `#include <begin_vertex>
  vTreePart = aPart; vTreeTint = aTint; vTreeRise = aRise.x + aRise.y * position.y;`);
      sh.fragmentShader = varyings + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = mix(${color(C.trunk)}, mix(${color(C.needlesDark)}, ${color(C.needlesLight)}, vTreeTint), vTreePart)
    * (${num(S.mottle[0])} + ${num(S.mottle[1])} * lookNoise(vLookW.xz * 2.0 + vLookW.y));`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= mix(${num(S.foot)}, 1.0, vTreeRise);`);
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + '|tree';
    return mat;
  }
};

// One instanced draw of `list` ({ x, y, z, size, tint }).
function buildPines(list) {
  const g = pineGeometry();
  // a pine is one piece as tall as its local y, so its rise is the whole of 0 to 1
  treeLook.setAttributes(g, g.attributes.aPart.array, new THREE.InstancedBufferAttribute(new Float32Array(list.map(t => t.tint)), 1),
    new Float32Array(list.flatMap(() => [0, 1])));
  const mesh = new THREE.InstancedMesh(g, treeLook.material(), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  // the tint doubles as the turn, so the pines' flat sides never line up
  list.forEach((t, i) => mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.tint * 2 * Math.PI),
    sc.setScalar(t.size))));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  castStaticShadow(mesh).receiveShadow = true;
  return mesh;
}

export class WildernessWorld {
  constructor(city, seed, opts = city ? city.opts : null) {
    this.kind = 'wilderness';
    this.city = city;
    this.opts = opts;
    this.seed = seed;
    this.R = city ? city.radius : 0;
    this.h = !city ? 0 : elevation.active ? Math.min(this.R + ELEV_MARGIN, elevation.half) : this.R;
    const ring = Math.min(MIX_RING_MAX, Math.max(MIX_RING_MIN,
      0.6 * Math.max(CONFIG.worldWidth, CONFIG.worldHeight) * NPC_UNIT));
    // Tinyworld's grid (WILD_LOOK.grid a side) over the whole map; its step divides the measured square's half, so the
    // wild mesh meets the city's on a grid line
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
    this.peak = 0;           // highest island peak, metres over its sea level
    this.floorDepth = 0;     // open sea floor below the water level, metres
    this.island = null;      // the eroded island, sea level 0 (HeightGrid)
    this.grid = null;        // the ground: the island lifted by offset, the measured ground inside and blended past it
    this.ny = null;          // per grid vertex: the normal's y (slope) and forest density (bakeGround)
    this.forest = null;
    this.locations = [];
    this.cabins = [];
    // the wilderness as a spawn source of its own (the city spawns its own people, deer and plants)
    this.wild = {
      spawnPoint: t => this.wildPoint(t)
    };
  }

  inside(x, z) { return this.city !== null && Math.abs(x) <= this.h && Math.abs(z) <= this.h; }
  inCity(x, z) { return this.city !== null && Math.abs(x) <= this.R && Math.abs(z) <= this.R; }

  // Height outside the measured square: the edge's height fades to its mean, then into the offset procedural ground.
  blend(x, z) {
    if (!this.city) return this.island.at(x, z) + this.offset;
    const h = this.h;
    const ex = Math.max(Math.abs(x) - h, 0), ez = Math.max(Math.abs(z) - h, 0);
    const d = Math.hypot(ex, ez);
    const cx = Math.max(-h, Math.min(h, x)), cz = Math.max(-h, Math.min(h, z));
    const edge = elevation.active ? elevation.at(cx, cz) : 0;
    if (d <= 0) return edge;
    const real = edge + (this.edgeMean - edge) * wildTerrain.smoothstep(0, MIX_BLEND * 0.6, d);
    const n = wildTerrain.valueNoise(x / 170 + 11.3, z / 170 - 7.1);
    const t = wildTerrain.smoothstep(0, MIX_BLEND, d * (0.6 + 0.8 * n));
    const proc = this.island.at(x, z) + this.offset;
    return real + (proc - real) * t;
  }

  // The island at a sea level just under the city's lowest edge point (so the city's own water meets the sea), its range
  // kept out of the measured square and the blend around it; the blended heights, the mesh and the baked light.
  terrainStep() {
    const b = this.bounds, h = this.h, step = this.step, half = b.maxX;
    wildTerrain.initSeed(this.seed);
    const nx = Math.round((b.maxX - b.minX) / step) + 1;
    this.island = new HeightGrid(b.minX, b.minZ, step, nx, nx);
    wildTerrain.island(this.island, half, this.city ? [h, MIX_BLEND] : null);
    this.peak = wildTerrain.peak(half);
    this.floorDepth = -WILD_LOOK.oceanFloor * this.peak;

    if (!this.city) {
      // no city to meet: the island as generated, at its own sea level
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
      this.offset = this.level;   // the island's sea level (its 0) on the water level
    }

    this.grid = new HeightGrid(b.minX, b.minZ, step, nx, nx);
    this.grid.fill((x, z) => coastHeight(x, z, this.blend(x, z), b, this.level - this.floorDepth));

    // The wild mesh drops quads inside the city's terrain mesh and tucks a one-quad ring under it, so no crack opens.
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

  // Tinyworld's static light over the grid: slope, cavity occlusion, forest density and shore, into groundBake; the sun
  // shadow is baked there as the sky moves. Forest and shore fade in past the measured square over MIX_BLEND.
  bakeGround() {
    const g = this.grid, n = g.nx, Y = g.data, c2 = 2 * g.step, A = WILD_LOOK.ao, B = WILD_LOOK.biome, sm = wildTerrain.smoothstep;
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
        // 0 in the measured square, 1 past its blend: forest and the beach and seabed colours keep out of the city
        const wild = this.city ? sm(0, MIX_BLEND, Math.max(Math.abs(x), Math.abs(z)) - this.h) : 1;
        shore[k] = wild;
        forest[k] = wildTerrain.forestNoise(x / half, z / half) * sm(B.beach, B.beach * 2, y) * (1 - sm(tl * 0.8, tl, y))
          * sm(0.8, 0.9, ny[k]) * wild;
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
    // the first cabin: the player's, just past the measured square, its door toward the city's centre
    const first = this.cabinSite();
    const firstYaw = first ? Math.atan2(-first[0], -first[1]) : 0;
    this.cabins = placeCabins(count, first, firstYaw, pick, (x, z) => this.heightAt(x, z), this.level);
    pebbles.init();
    pebbles.place(() => this.wildAnyPoint(), (x, z) => this.heightAt(x, z));
  }

  // WILD PINES: Tinyworld's placement. Random grid points on open ground (above the beach, under the treeline, gentle
  // slope) keep a tree as often as the forest density says, plus a few scattered ones; none in the city or by a cabin.
  treeStep() {
    const T = WILD_LOOK.trees, g = this.grid, n = g.nx, rnd = wildTerrain.rnd;
    const beach = WILD_LOOK.biome.beach * 2, tl = WILD_LOOK.biome.treeline * this.peak, clear = 44 * CABIN_SCALE * CABIN_M;
    const list = [], solids = [], candidates = n * n * T.candidatesPerCell;
    for (let c = 0; c < candidates && list.length < T.max; c++) {
      const gx = rnd() * (n - 1), gz = rnd() * (n - 1), k = Math.round(gz) * n + Math.round(gx);
      const x = g.x0 + gx * g.step, z = g.z0 + gz * g.step, y = g.data[k] - this.level;
      const open = y > beach && y < tl && this.ny[k] > 0.85 && !this.inside(x, z) &&
        !this.cabins.some(cb => Math.hypot(cb.x - x, cb.z - z) < clear);
      if (!open || rnd() > this.forest[k] * 0.9 + T.scattered) continue;
      const size = T.minSize + rnd() * (T.maxSize - T.minSize), base = g.at(x, z);
      list.push({ x, y: base - size * 0.03, z, size, tint: rnd() });
      solids.push(poleSolid(x, z, PINE_CONES[0][0] * size, base, base + size));
    }
    if (list.length) addWildLayer(buildPines(list));
    addSolids(solids);
    cover.add(solids);
    return list.length;
  }

  // Nearest dry, level spot outside the measured square: rings outward, flattest spot on the first ring with one.
  cabinSite() {
    const b = this.bounds, dry = this.level + 4 * NPC_UNIT;
    const reach = 44 * CABIN_SCALE * CABIN_M + CAR_WID + 4.5;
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

  // The player starts in the first cabin, facing out its door toward the city.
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

  // Both ecosystems from their own spawn rules (city: people, deer, plants; wilderness: people, coyotes, deer, plants).
  population() {
    const o = this.opts, P = CONFIG.people;
    const peopleScale = o.zombies ? ZOMBIES.peopleCountScale : 1;   // Zombies mode scales the people; animals and plants keep their count
    const wildHumans = this.city
      ? Math.round(P * NPC_WILD_PEOPLE_WEIGHT / (NPC_WILD_PEOPLE_WEIGHT + NPC_CITY_PEOPLE_WEIGHT)) : P;
    return (this.city ? this.city.population(P - wildHumans) : []).concat([
      { type: 'plant', count: o.plants ? CONFIG.initialPlants : 0, src: this.wild },
      { type: 'coyote', count: CONFIG.initialCoyotes, src: this.wild },
      { type: 'deer', count: CONFIG.initialDeer, src: this.wild },
      { type: 'human', count: o.people ? wildHumans : 0, src: this.wild }
    ]).map(g => g.type === 'human' ? { ...g, count: g.count * peopleScale } : g);
  }

  regrow(w) {
    if (this.city) this.city.regrow(w);
    if (this.opts.plants && Math.random() < CONFIG.probSpawnPlant) w.spawnPlant(this.wild);
  }

  // anywhere outside the city's mapped streets (the measured ring past it counts as wild)
  wildAnyPoint() {
    const b = this.bounds;
    for (let k = 0; k < 20; k++) {
      const x = b.minX + Math.random() * (b.maxX - b.minX), z = b.minZ + Math.random() * (b.maxZ - b.minZ);
      if (!this.inCity(x, z)) return [x, z];
    }
    return null;
  }

  // Wilderness spawns; some coyotes and deer start in the city's parks and woods (habitat inside the city).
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
// INTRO SCENE: the intro screen's backdrop before any world loads: a preset street front (built by buildCity) and a
// few people and animals walking lanes across the view. Metres; the camera stands at the origin looking down -z.
// Each lane: depth range (z), walkers per species, and speed shares (of the species' Arena speed). A walker past
// the view's edge at its depth by offscreenM comes back in at the other edge.
export const INTRO_SCENE = {
  hour: 20,                     // the sky's hour: dusk, lit windows
  eye: { pitch: 0.12 },         // radians, looking slightly up at the facades
  offscreenM: 3,
  walkers: {
    human: { count: 6, z: [[-6.2, -5.0], [-17.2, -16.0]], speed: [0.8, 1.1] },   // the two sidewalks
    deer: { count: 2, z: [[-13.5, -8.5]], speed: [1.6, 2.0] },                  // across the road
    coyote: { count: 2, z: [[-13.5, -8.5]], speed: [1.8, 2.4] }
  },
  // footprints [x0, z0, x1, z1] with their floors; the row stands behind the far sidewalk
  buildings: [
    [-58, -19, -35, -44, 11], [-34, -19, -15, -40, 15], [-14, -20, 5, -42, 24],
    [6, -19, 22, -36, 9], [23, -19, 44, -45, 17], [45, -19, 66, -40, 12]
  ],
  road: { z: -11, kind: 'secondary', width: 9 },
  sidewalks: [{ z: -5.6, width: 2.4 }, { z: -16.6, width: 2.4 }],
  spanM: 80                     // half length of the road and sidewalks
};

// INTRO WORLD: the provider for the intro scene. It drives its walkers itself (drive, called from Ecosystem.step),
// so no brain, hunt or need runs; no details under More (details: false).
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
    this.lanes = new Map();   // walker -> { z, dir, speedScale }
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
    buildCity(features);
  }

  // the sky hour the scene borrowed goes back (loadIntroScene sets INTRO_SCENE.hour)
  teardown() { if (this.prevHour !== undefined) this.clock.hour = this.prevHour; }

  heightAt() { return 0; }
  isWater() { return false; }
  surface(x, z, out) { out.base = 0; out.dip = 0; out.float = WILD_FLOAT_DEPTH; }
  waterSources() { return []; }
  regrow() { }

  population() {
    return Object.entries(INTRO_SCENE.walkers).map(([type, w]) => ({ type, count: w.count, src: this }));
  }

  // A start on one of the species' lanes, somewhere across the view.
  spawnPoint(type) {
    const w = INTRO_SCENE.walkers[type];
    if (!w) return null;
    const [za, zb] = w.z[Math.floor(Math.random() * w.z.length)];
    const z = za + Math.random() * (zb - za);
    const half = this.viewHalfWidth(-z);
    return [(Math.random() * 2 - 1) * half, z];
  }

  // Half the view's width at `depth` metres ahead of the camera.
  viewHalfWidth(depth) {
    return depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect;
  }

  // One tick of the walkers: each keeps its lane and direction at its own pace, and comes back at the far edge
  // once offscreenM past the near one.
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