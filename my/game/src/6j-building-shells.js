// Walkable building shells with their doors, roofs and facades
import * as THREE from 'three';
import {
  WALL_MATERIAL_COLOR, ROOF_MATERIAL_COLOR, WALL_T, WALL_T_MIN, GRID_CELL, DOOR_W, DOOR_MIN_W, PIER, PIER_MIN,
  CITY_WALL_COLORS, ROAD_NEAR, ROAD_FAR, ENTRANCE_REACH, ROAD_CELL, FRAME_W, METERS_PER_LVL, FACADE_FLOOR_JITTER_M, FACADE_SILL_M,
  FACADE_WIN_H_M, FACADE_CURTAIN_SILL_M, FACADE_CURTAIN_TOP_GAP_M, FACADE_TALL_M, DETAIL, SMALL_BUILDING_M2,
  BUILDING_CHUNK_M, ROOF_SHAPE, CEIL_GAP, HEAD_CLEAR, EYE_HEIGHT, DOOR_H, SIGN_MAX, FLOOR_Y, LAYER_Y
} from './1-config.js';
import {
  SMALL_BUILDINGS
} from './1c-small-buildings.js';
import {
  offsetRing, bounds, cellKey, ringArea, seededRandom, dedupeRing, orientRing, hash01, tools, glslNumberFormat
} from './2-core.js';
import {
  cssColor, pushTri, pushQuad, detailOn, surfaceNoise, rgb, newBuf, bufGeom, castStaticShadow
} from './3-gfx.js';
import {
  minHeightOf, mappedHeightOf, heightOf, mappedRoofHeightOf
} from './3e-map-data.js';
import {
  pointInShell, collision, outsideBounds
} from './5-collision.js';
import {
  elevation
} from './6a-heights.js';
import {
  addLayer, litMaterial
} from './6b-layers.js';
import {
  indoorClip
} from './6c-ground-maps.js';
import {
  shelters
} from './6f-cabins.js';
import {
  nearestRoad
} from './6h-roads.js';
import {
  longestEdgeIndex, placeSign, collectSigns, fitSign
} from './6i-signs.js';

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

function blockedAt(self, x, z) {
  const bucket = collision.shellGrid.get(cellKey(Math.floor(x / GRID_CELL), Math.floor(z / GRID_CELL)));
  if (!bucket) return false;
  for (const idx of bucket) {
    if (idx === self.index) continue;
    const s = collision.shells[idx];
    if (outsideBounds(s, x, z)) continue;
    if (pointInShell(s, x, z)) return true;
  }
  return false;
}

// Clear of the mitred corners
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

// { run, first, last } serves when every edge is too short for a door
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

    const k = pickByRoads(pool, s, roads);
    return make(k, k.c);
  }

  // No wall fits a door, so open a run of edges from the road-preferred one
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

// Null when the wall is too short or the door would open into a neighbour
function signDoor(s, i) {
  const R = s.R, sp = doorSpan(R, i);
  if (!sp) return null;
  const c = Math.min(Math.max(R.E[i].L / 2, sp.lo), sp.hi);
  const p = probeOut(R, i, c, 0.5);
  if (blockedAt(s, p[0], p[1])) return null;
  return { edge: i, d0: c - sp.w / 2, d1: c + sp.w / 2 };
}

function insideCorners(R) {
  const n = R.E.length;
  return R.E.map((e, i) => { const p = R.E[(i - 1 + n) % n]; return e.nx * p.ux + e.nz * p.uz > 0.1; });
}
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

// `doors` is null for courtyards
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
    // The jambs also close a neighbour's wall at a corner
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

// Shares of upper windows, then shopfront bays
export const facadeLit = { value: new THREE.Vector2(0, 0) };

// Procedural in the shader, so windows cost no geometry
function facadeMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.extensions = { derivatives: true };
  const P = DETAIL.prelit, F = DETAIL.facade, glslNumber = glslNumberFormat(3);
  m.onBeforeCompile = sh => {
    sh.uniforms.uFacadeLit = facadeLit;
    sh.uniforms.uDetailOn = detailOn;
    sh.uniforms.uSurfaceNoise = surfaceNoise;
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
            uniform sampler2D uSurfaceNoise;
            varying vec3 vWin;
            varying vec2 vCorner;
            varying vec3 vFacadePos;
            varying vec3 vFacadeNrm;
            float facadeHash(vec3 p) {
              p = fract(p * vec3(0.1031, 0.1030, 0.0973));
              p += dot(p, p.yzx + 33.33);
              return fract((p.x + p.y) * p.z);
            }
            // Edges are softened by the pixel footprint e
            float facadeBox(float x, float lo, float hi, float e) {
              return smoothstep(lo - e, lo + e, x) * (1.0 - smoothstep(hi - e, hi + e, x));
            }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 facadeGlow = vec3(0.0);
            {
              // Snapped, since interpolation noise on the seed made borderline windows speckle
              float seed = floor(vWin.z * 1024.0 + 0.5) / 1024.0;
              float h = vFacadePos.y - vWin.x;
              float wallH = vWin.y - vWin.x;
              // Only walls carry a seed, so the seed checks below keep u off flat faces
              vec2 along = normalize(vec2(-vFacadeNrm.z, vFacadeNrm.x));
              float u = dot(vFacadePos.xz, along) + seed * 37.0;
              // Before the glass, so windows stay clean
              if (uDetailOn > 0.5 && seed > 0.0) {
                vec2 wallM = vec2(u, vFacadePos.y);
                float grain = texture2D(uSurfaceNoise, wallM / ${glslNumber(F.grainM)}).b - 0.5;
                float stain = texture2D(uSurfaceNoise, wallM / ${glslNumber(F.stainM)}).a - 0.5;
                float runoff = texture2D(uSurfaceNoise, wallM / vec2(${glslNumber(F.runoffM[0])}, ${glslNumber(F.runoffM[1])}) + 0.37).a - 0.5;
                diffuseColor.rgb *= max(0.0, 1.0 + 2.0 * (${glslNumber(F.grain)} * grain + ${glslNumber(F.stain)} * stain + ${glslNumber(F.runoff)} * runoff));
              }
              if (seed > 0.0 && h > 0.0 && h < wallH) {
                float r1 = fract(seed * 7.13), r2 = fract(seed * 13.7), r3 = fract(seed * 29.3);
                float tall = smoothstep(${FACADE_TALL_M[0].toFixed(1)}, ${FACADE_TALL_M[1].toFixed(1)}, wallH);
                // Only buildings tall enough get a ground-floor band
                float gf = wallH > 7.0 ? 4.2 + r1 * 0.8 : 0.0;
                vec3 glassCol = mix(vec3(0.030, 0.040, 0.055), vec3(0.060, 0.095, 0.130), r3);
                float glass = 0.0, lit = 0.0, cover = 0.0, litAvg = 0.0, cell = 0.0, fw = 0.0;
                // Stays 1 with detail off
                float wallK = 1.0;

                if (h < gf) {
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
                    float fwx = ${glslNumber(F.frameW)} / bayW;
                    float framed = facadeBox(fract(fx), 0.06 - fwx, 0.94 + fwx, ex)
                      * facadeBox(h, 0.45 - ${glslNumber(F.frameW)}, gf - 0.75 + ${glslNumber(F.frameW)}, fwidth(h));
                    wallK = mix(1.0, ${glslNumber(F.frame)}, max(0.0, framed - glass));
                  }
                } else {
                  // The jitter varies each building's storey height
                  float floorH = ${METERS_PER_LVL.toFixed(3)} + r2 * ${FACADE_FLOOR_JITTER_M.toFixed(3)};
                  float bayW = mix(2.2 + r1 * 1.6, 1.5 + r3 * 0.9, tall);
                  float fx = u / bayW, fy = (h - gf) / floorH;
                  float ex = fwidth(fx), ey = fwidth(fy);
                  fw = max(ex, ey);
                  float col = floor(fx), row = floor(fy);
                  // Tall towers read as curtain wall, low buildings as punched windows taller than the player
                  float sill = mix(${FACADE_SILL_M.toFixed(3)}, ${FACADE_CURTAIN_SILL_M.toFixed(3)}, tall);
                  float head = mix(${(FACADE_SILL_M + FACADE_WIN_H_M).toFixed(3)}, floorH - ${FACADE_CURTAIN_TOP_GAP_M.toFixed(3)}, tall);
                  float x0 = mix(0.22, 0.05, tall), y0 = sill / floorH, y1 = head / floorH;
                  // No window on a partial top storey
                  float whole = step(floorH * 0.85, wallH - gf - row * floorH);
                  glass = facadeBox(fract(fx), x0, 1.0 - x0, ex) * facadeBox(fract(fy), y0, y1, ey) * whole;
                  cover = (1.0 - 2.0 * x0) * (y1 - y0);
                  cell = col + row * 57.0;
                  lit = step(facadeHash(vec3(col, row, seed * 51.0)) + 0.0001, uFacadeLit.x);
                  litAvg = uFacadeLit.x;
                  if (uDetailOn > 0.5) {
                    float cx = fract(fx), cy = fract(fy), mx = 1.0 / bayW, my = 1.0 / floorH;
                    float fwx = ${glslNumber(F.frameW)} * mx, fwy = ${glslNumber(F.frameW)} * my;
                    float framed = facadeBox(cx, x0 - fwx, 1.0 - x0 + fwx, ex) * facadeBox(cy, y0 - fwy, y1 + fwy, ey) * whole;
                    float frame = max(0.0, framed - glass);
                    float punched = (1.0 - tall) * whole;
                    float sillTop = y0 - fwy, sillLo = sillTop - ${glslNumber(F.sillH)} * my, sx = ${glslNumber(F.sillOut)} * mx;
                    float sill = facadeBox(cx, x0 - fwx - sx, 1.0 - x0 + fwx + sx, ex) * facadeBox(cy, sillLo, sillTop, ey) * punched;
                    float below = sillLo - cy;
                    float streakL = ${glslNumber(F.streakL)} * my * (0.35 + 0.65 * facadeHash(vec3(col, row, seed * 7.0)));
                    float streak = facadeBox(cx, x0 + fwx, 1.0 - x0 - fwx, ex) * step(0.0, below)
                      * (1.0 - smoothstep(0.0, streakL, below)) * punched;
                    float ledge = facadeBox(cy, 0.0, ${glslNumber(F.ledgeH)} * my, ey) * (1.0 - tall);
                    wallK = mix(1.0, ${glslNumber(F.frame)}, frame) * mix(1.0, ${glslNumber(F.sill)}, sill) * (1.0 - ${glslNumber(F.streak)} * streak)
                      * mix(1.0, ${glslNumber(F.ledge)}, ledge);
                  }
                }

                // Far away the grid is finer than a pixel, so fade to its average to stop shimmer
                float detail = 1.0 - smoothstep(0.35, 0.9, fw);
                float g = mix(cover, glass, detail);
                float l = mix(cover * litAvg, glass * lit, detail);
                diffuseColor.rgb *= mix(1.0, wallK, detail);
                diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, g);
                float tone = facadeHash(vec3(cell, seed * 17.0, 3.0));
                vec3 lamp = mix(vec3(1.0, 0.74, 0.42), vec3(0.78, 0.88, 1.0), step(0.86, tone));
                facadeGlow = lamp * l * (0.45 + 0.55 * fract(tone * 9.7));
              }
              // Lit windows glow, so they skip the prelit darkening
              if (uDetailOn > 0.5 && seed > 0.0) {
                float base = mix(${glslNumber(P.base)}, 1.0, smoothstep(0.0, ${glslNumber(P.baseH)}, h))
                  * mix(${glslNumber(F.grime)}, 1.0, smoothstep(0.0, ${glslNumber(F.grimeH)}, h));
                float eaves = mix(${glslNumber(P.eaves)}, 1.0, smoothstep(0.0, ${glslNumber(P.eavesH)}, wallH - h));
                float nook = mix(${glslNumber(P.corner)}, 1.0, smoothstep(0.0, ${glslNumber(P.cornerW)}, min(vCorner.x, vCorner.y)));
                diffuseColor.rgb *= base * eaves * nook;
              }
            }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += facadeGlow;`);
  };
  return m;
}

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

function pushPrism(b, cx, cz, r, y0, y1, sides, c) {
  for (let i = 0; i < sides; i++) {
    const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
    const p = [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r], q = [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r];
    pushQuad(b, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], c,
      [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)]);
    pushTri(b, [cx, y1, cz], [p[0], y1, p[1]], [q[0], y1, q[1]], c, [0, 1, 0]);
  }
}

// No colliders
function roofDetail(b, s, R, wc) {
  const wallH = s.top - s.base;
  if (wallH < 6) return;
  const y = s.top, n = R.pts.length;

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
  let long = R.E[0];
  for (const e of R.E) if (e.L > long.L) long = e;
  const ux = long.ux, uz = long.uz, vx = -uz, vz = ux;
  const placed = [];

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
  // One time in four keeps rooftops from looking cluttered
  const keep = () => rnd() < 0.25;

  if (wallH > 45 && keep()) {
    box(3 + rnd() * 3, 2.5 + rnd() * 2, 3.5 + rnd() * 2, shade(0.7));
    const p = place(0.5, 0.5);
    if (p) pushBox(b, p[0], p[1], ux, uz, 0.12, 0.12, y, y + 8 + rnd() * 12, [0.03, 0.03, 0.035]);
  }
  if (wallH > 12 && area > 150 && keep()) box(1.6, 2.3, 2.8, shade(0.75));
  if (wallH > 14 && wallH <= 45 && rnd() < 0.3 && keep()) {
    const p = place(1.5, 1.5);
    if (p) {
      pushBox(b, p[0], p[1], ux, uz, 1.0, 1.0, y, y + 1.3, [0.04, 0.04, 0.045]);
      pushPrism(b, p[0], p[1], 1.4, y + 1.3, y + 4.0, 8, [0.13, 0.075, 0.04]);
    }
  }
  const units = Math.min(7, 1 + Math.floor(area / 300));
  for (let i = 0; i < units; i++) {
    if (!keep()) continue;
    const k = 0.12 + rnd() * 0.16;
    box(0.7 + rnd() * 1.3, 0.6 + rnd() * 0.9, 0.8 + rnd() * 1.3, [k, k, k * 1.04]);
  }
}

// Kept out of collision.shells, since an open shelter is not indoors
export const smallBuildings = {
  list: [],

  recordFor(outer, area, tags, hasHoles) {
    if (area >= SMALL_BUILDING_M2 || hasHoles || minHeightOf(tags) > 0) return null;
    const spec = Object.values(SMALL_BUILDINGS).find(s =>
      Object.entries(s.match).some(([key, values]) => values.includes(tags[key])));
    const box = spec && obbOf(outer);
    if (!box) return null;
    const [groundLow, groundHigh] = elevation.span(outer);
    return { spec, box, height: mappedHeightOf(tags) ?? spec.height, groundLow, groundHigh };
  },

  covers(x, z) {
    return this.list.some(({ box }) => {
      const dx = x - box.cx, dz = z - box.cz;
      return Math.abs(dx * box.ux + dz * box.uz) < box.hu && Math.abs(dx * box.vx + dz * box.vz) < box.hv;
    });
  },

  build(roads) {
    const buf = newBuf(), solids = [];
    for (const { spec, box, height, groundLow, groundHigh } of this.list) {
      const { cx, cz, ux, uz, vx, vz, hu, hv } = box;
      const road = nearestRoad(roads, cx, cz, ROAD_FAR);
      const front = road && (road.x - cx) * vx + (road.z - cz) * vz < 0 ? -1 : 1;
      const at = (x, z) => [cx + ux * x + vx * z * front, cz + uz * x + vz * z * front];
      const wallTop = height - spec.pitch;

      for (const { x: [x0, x1], z: [z0, z1], y: [y0, y1], color, solid, blocksSight, underside } of spec.parts(hu, hv, wallTop)) {
        // Ground parts reach the lowest point and the street, so none floats
        const base = y0 === 0 ? groundLow + LAYER_Y.road : groundHigh + y0, top = groundHigh + y1;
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

      // Zero room size, since only cabins protect the player from harm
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

// One mesh per cell, so view and shadow culling skip whole cells
export class FacadeChunks {
  constructor() { this.byCell = new Map(); }

  chunkOf(shell) {
    const key = Math.floor((shell.minX + shell.maxX) / 2 / BUILDING_CHUNK_M) + ',' +
      Math.floor((shell.minZ + shell.maxZ) / 2 / BUILDING_CHUNK_M);
    let chunk = this.byCell.get(key);
    if (!chunk) {
      chunk = { buf: newBuf(), roofBuf: newBuf() };
      chunk.buf.win = []; chunk.roofBuf.win = [];
      // Both buffers carry the attribute, since a chunk merges them
      chunk.buf.corner = []; chunk.roofBuf.corner = [];
      this.byCell.set(key, chunk);
    }
    return chunk;
  }

  addMeshes() {
    // One material for every chunk means one program and one set of uniforms
    const facade = facadeMaterial();
    for (const c of this.byCell.values()) {
      const mesh = addLayer([bufGeom(c.buf), bufGeom(c.roofBuf)].filter(Boolean), facade);
      if (mesh) castStaticShadow(mesh).receiveShadow = true;
    }
  }
}

function pitchedRoofOf(outer, foot, tags, base, top) {
  let roofShape = ROOF_SHAPE[tags['roof:shape']] || null;
  let obb = null, wallTop = top;
  if (roofShape) {
    obb = obbOf(outer);
    // Only when the oriented box fits the footprint closely
    if (!obb || foot / obb.area < 0.72) roofShape = null;
  }
  if (roofShape) {
    let rh = mappedRoofHeightOf(tags);
    if (!rh) rh = tools.clamp(obb.hv * 0.55, 1.2, 7);
    rh = Math.min(rh, (top - base) - 1.0);
    if (rh >= 0.6) wallTop = top - rh; else roofShape = null;
  }
  return { roofShape, obb, wallTop };
}

// Null without a usable outline or height
function shellRecord(outer, foot, ring, tags, index) {
  const top = heightOf(tags, foot);
  const base = Math.min(minHeightOf(tags), top - 0.5);
  if (!(top - base > 0.5)) return null;

  const { roofShape, obb, wallTop } = pitchedRoofOf(outer, foot, tags, base, top);
  const holes = (ring.holes || [])
    .map(h => orientRing(dedupeRing(h), false))
    .filter(h => h.length >= 3 && Math.abs(ringArea(h)) >= 1);
  const cap = capOf(outer, holes);
  if (!cap) return null;   // self-intersecting ring that earcut gave up on

  // The highest ground under the footprint, so terrain never shows through the floor
  const [gLo, gHi] = elevation.span(outer);
  const raised = base > 0.05;
  const b0 = base + gHi;

  return {
    pts: outer, holes, ...bounds(outer), cap,
    base: b0, top: wallTop + gHi, ceil: wallTop + gHi - CEIL_GAP, floor: b0,
    ground: gHi, foot: raised ? b0 : gLo + LAYER_Y.road, raised,   // down to the street, which a footprint may overlap
    roofTop: top + gHi, roofShape, obb, tags, doors: [], doorTop: 0, throat: null, throats: [],
    R: null, signDoors: null, index
  };
}

// A pass of its own, so door placement can check neighbours
export function collectShells(buildings) {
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

// First, because each sign puts a doorway on the wall under it
export function placeSigns(list, pois) {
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

function shellColor(tags) {
  const named = wallColorOf(tags);
  if (named != null) {
    const c = rgb(named), k = 0.9 + Math.random() * 0.12;
    return [c[0] * k, c[1] * k, c[2] * k];
  }
  // One draw picks the colour and its shade, since another would shift every random choice after it
  const draw = Math.random() * CITY_WALL_COLORS.length, pick = Math.floor(draw), shade = 0.85 + 0.2 * (draw - pick);
  return rgb(CITY_WALL_COLORS[pick]).map(c => c * shade);
}

export function placeDoors(s, roads, entrances) {
  const R = s.R;
  const doors = s.signDoors ? [...s.signDoors.values()] : [];
  const main = chooseDoor(s, R, roads, entrances);
  // A sign's doorway already serves the main door's wall
  if (main.run || !doors.some(d => d.edge === main.edge)) doors.unshift(main);
  s.doors = doors;
  for (const d of doors) {
    if (d.run) continue;
    const m = (d.d0 + d.d1) / 2;
    const o = alongEdge(R, d.edge, m), q = innerAt(R, d.edge, m);
    s.throats.push([o[0], o[1], q[0], q[1]]);
  }
  s.throat = s.throats[0] || null;
}

const SHELL_COLORS = { innerWall: rgb(0xe4ded2), floor: rgb(0x8f7358), ceiling: rgb(0xf1eee8), trim: rgb(0x4e3d30) };

export function buildShell(s, { buf, roofBuf }, floorBuf, solids) {
  const R = s.R, tags = s.tags, wc = shellColor(tags);
  // pushTri recognises window walls by this exact array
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
  // Inside the inner outline, so its depth bias never reaches the outer face
  const floorCap = capOf(R.inner, HR.map(h => h.inner)) || s.cap;
  // Ground layers are cut away inside the walls, so the floor needs no depth bias
  indoorClip.fill([R.inner, ...HR.map(h => h.inner)]);
  pushCap(floorBuf, floorCap, s.base + FLOOR_Y, SHELL_COLORS.floor, [0, 1, 0]);
  if (s.raised) pushCap(buf, s.cap, s.base, wc, [0, -1, 0]);
  if (!s.roofShape) roofDetail(buf, s, R, wc);

  if (s.roofShape) {
    const rcHex = roofColorOf(tags);
    const rc = rcHex != null ? rgb(rcHex) : [wc[0] * 0.72, wc[1] * 0.70, wc[2] * 0.68];
    roofOf(roofBuf, s.obb, s.top, s.roofTop, s.roofShape, rc);
  }
}
