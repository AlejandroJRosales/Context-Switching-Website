import * as THREE from 'three';
import {
  GRID_CELL, LAYER_BIAS, LAYER_Y, CROSSING_Y, CURB_FOOT_M, CURB_TOLERANCE_M, WATER_AREA_KINDS, PATH_KINDS, ROAD_COLOR, PATH_COLOR, AREA_COLOR,
  MIX_GREEN_KINDS, TREE_MODELS, ELEV_STEP, BARRIER, ROAD_NEAR, ROAD_FAR,
  TERRAIN_CELL_M
} from './1-config.js';
import {
  gridOf, invalidate, bounds
} from './2-core.js';
import {
  newBuf, bufGeom, rgb, pushQuad, ribbon, areaGeom, cellCull, groundDetail, SURFACE, scene, tint, nonIndexed,
  box, cyl, ground
} from './3-gfx.js';
import {
  parseLength
} from './3e-map-data.js';
import {
  collision, buildGrid, cover, buildShellRaster
} from './5-collision.js';
import {
  elevation, drape, terrainGrid
} from './6a-heights.js';
import {
  clearLayers, addLayer, litMaterial, layers
} from './6b-layers.js';
import {
  indoorClip, waterClip, cityWater, paving, lampLight
} from './6c-ground-maps.js';
import {
  matchWildGround, groundLook
} from './6d-ground-look.js';
import {
  wildWater
} from './6e-wild-water.js';
import {
  poleSolid, trees
} from './6g-wild-plants.js';
import {
  roadIndex, pointIndex, nearestRoad
} from './6h-roads.js';
import {
  buildSigns
} from './6i-signs.js';
import {
  smallBuildings, FacadeChunks, collectShells, placeSigns, placeDoors, buildShell
} from './6j-building-shells.js';

// The flat plane is the grass wherever no measured ground is built
paving.clip(ground.material, paving.SHOWS.grass);

// `half` is how far from the centre anyone can stand on its roads
export function buildCity(features, half) {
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

  // Water first, since a road over it stays up as a deck
  cityWater.build(features, -half, -half, half, half);
  waterClip.set(cityWater);
  paving.build(half, features.roads);
  buildGround(features);
  const trunkSolids = buildTrees(features.trees);
  const barrierBoxes = buildBarriers(features.barriers);
  const smallSolids = smallBuildings.build(roads);
  buildGrid(solids.concat(barrierBoxes, trunkSolids, smallSolids));
  // Barriers and small buildings block NPC sight only when config marks them blocksSight
  cover.add(solids.concat(barrierBoxes.concat(smallSolids).filter(b => b.blocksSight), trunkSolids));
  buildSigns(signs);
  return { count: list.length + smallBuildings.list.length, skipped };
}

function buildGround(features) {
  const areaGeoms = [], greenGeoms = [], waterGeoms = [];
  const waterBuf = newBuf();

  for (const a of features.areas) {
    const hex = AREA_COLOR[a.kind];
    const wet = WATER_AREA_KINDS.has(a.kind);
    const g = areaGeom(a.pts, wet ? LAYER_Y.water : LAYER_Y.area, rgb(hex));
    if (g) (wet ? waterGeoms : MIX_GREEN_KINDS.has(a.kind) ? greenGeoms : areaGeoms).push(g);
  }

  const waterC = rgb(AREA_COLOR.water);
  for (const w of features.waterways) ribbon(waterBuf, w.pts, w.width, LAYER_Y.water, waterC);
  const wg = bufGeom(waterBuf);
  if (wg) waterGeoms.push(wg);

  const lay = gs => elevation.active ? gs.map(g => drape(g)).filter(Boolean) : gs;
  const areas = lay(areaGeoms), greens = lay(greenGeoms);
  for (const g of areas) matchWildGround(g, false);
  for (const g of greens) matchWildGround(g, true);
  // Last, over the clips and lamp light
  const areaMesh = addLayer(areas.concat(greens),
    paving.clip(groundDetail(indoorClip.apply(lampLight.apply(waterClip.apply(groundLook.apply(litMaterial(LAYER_BIAS.area), groundLook.AREA)))), SURFACE.natural), paving.SHOWS.grass));
  // The wild ground takes shadows, so land cover without them reads lighter than the grass around it
  if (areaMesh) cellCull(areaMesh, true).receiveShadow = true;
  // In metres for the normal maps
  wildWater.cityMaps = null;
  const waterMesh = addLayer(lay(waterGeoms), paving.clip(wildWater.cityMaterial(LAYER_BIAS.water), paving.SHOWS.grass));
  if (waterMesh) {
    const p = waterMesh.geometry.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i); uv[i * 2 + 1] = -p.getZ(i); }
    waterMesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    waterMesh.renderOrder = 1;
  }

  const pathC = rgb(PATH_COLOR), { SHOWS } = paving;
  addPaved(paving.sheet(SHOWS.road, LAYER_Y.road, rgb(ROAD_COLOR), true), SURFACE.road, SHOWS.road);
  addPaved(paving.sheet(SHOWS.sidewalk, LAYER_Y.path, pathC, false), SURFACE.path, SHOWS.sidewalk);
  addPaved(paving.sheet(SHOWS.crossing, CROSSING_Y, pathC, true), SURFACE.path, SHOWS.crossing, LAYER_BIAS.crossing);
  addPaved(curbGeometry(pathC), SURFACE.path);
}

// `shows` cuts the mesh to the paving map's outline, and a mesh already cut to shape has none
function addPaved(geometry, surface, shows = null, bias = 0) {
  if (!geometry) return;
  const material = groundDetail(indoorClip.apply(lampLight.apply(groundLook.apply(litMaterial(bias), groundLook.LAYER))), surface);
  cellCull(addLayer([geometry], shows ? paving.clip(material, shows) : material)).receiveShadow = true;
}

// The upright faces between the street, the grass and the sidewalk
function curbGeometry(color) {
  const buf = newBuf();
  const wall = (from, to, [nx, nz], bottom, top, rises) => {
    // Moved out by the edge's tolerance so no grass shows through the face, and longer so corners stay shut
    const out = CURB_TOLERANCE_M, facing = [nx, 0, nz];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]), ax = (to[0] - from[0]) / length * out, az = (to[1] - from[1]) / length * out;
    const x0 = from[0] + nx * out - ax, z0 = from[1] + nz * out - az, x1 = to[0] + nx * out + ax, z1 = to[1] + nz * out + az;
    const g0 = elevation.at(x0, z0), g1 = elevation.at(x1, z1);
    const b0 = bottom + (rises ? paving.riseAt(x0, z0) : 0), b1 = bottom + (rises ? paving.riseAt(x1, z1) : 0);
    if (b0 >= top && b1 >= top) return;   // a deck sits over the water beside it
    pushQuad(buf, [x0, g0 + Math.min(b0, top), z0], [x1, g1 + Math.min(b1, top), z1], [x1, g1 + top, z1], [x0, g0 + top, z0], color, facing);
  };
  for (const { from, to, inward: [nx, nz], besideOther } of paving.edges(paving.ROAD, paving.PATH)) {
    wall(from, to, [nx, nz], LAYER_Y.road - CURB_FOOT_M, besideOther ? LAYER_Y.path : LAYER_Y.area, true);
  }
  for (const { from, to, inward: [nx, nz], besideOther } of paving.edges(paving.PATH, paving.ROAD)) {
    if (!besideOther) wall(from, to, [-nx, -nz], -CURB_FOOT_M, LAYER_Y.path, false);
  }
  return bufGeom(buf);
}

// The caller files the returned trunk solids with collision and cover
function buildTrees(list) {
  const solids = [];
  if (!list.length) return solids;
  const placed = list.map(({ x, z, tags }) => {
    const h = Math.min(Math.max(parseLength(tags && tags.height) ?? (4.5 + Math.random() * 4), 2), 30);
    const radius = Math.min(Math.max((parseLength(tags && tags.diameter_crown) ?? h * 0.55) / 2, 0.6), h * 0.45);
    const trunkH = Math.max(h - radius * 1.5, 0.5), height = trunkH + radius * 1.7, y = paving.topAt(x, z);
    solids.push(poleSolid(x, z, TREE_MODELS.broadleaf.trunkR * radius, y, y + height));
    return { x, y, z, radius, height, turn: Math.random() * Math.PI * 2, tint: Math.random() };
  });
  for (const mesh of trees.build('broadleaf', 'leaves', placed)) {
    scene.add(mesh);
    layers.push(mesh);
  }
  invalidate();
  return solids;
}

function buildBarriers(list) {
  const geoms = [], boxes = [];

  for (const b of list) {
    const spec = BARRIER[b.kind];
    if (!spec.built) continue;
    const h = Math.min(Math.max(b.height ?? spec.h, 0.4), 12);
    const c = rgb(spec.color);

    for (let i = 0; i < b.pts.length - 1; i++) {
      const [ax, az] = b.pts[i], [bx, bz] = b.pts[i + 1];
      // Long runs step down the slope in pieces
      const run = Math.hypot(bx - ax, bz - az);
      const parts = elevation.active ? Math.max(1, Math.ceil(run / (ELEV_STEP * 2))) : 1;
      for (let k = 0; k < parts; k++) {
        const x0 = ax + (bx - ax) * k / parts, z0 = az + (bz - az) * k / parts;
        const x1 = ax + (bx - ax) * (k + 1) / parts, z1 = az + (bz - az) * (k + 1) / parts;
        const dx = x1 - x0, dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        if (len < 0.2) continue;

        const g0 = elevation.at(x0, z0), g1 = elevation.at(x1, z1);
        const base = Math.min(g0, g1) + LAYER_Y.road, top = (g0 + g1) / 2 + h;   // reaches the street where it meets one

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

// The near search comes first since it is far cheaper
function facingWalkway(walkways, x, z) {
  const walk = nearestRoad(walkways, x, z, ROAD_NEAR) ?? nearestRoad(walkways, x, z, ROAD_FAR);
  return walk ? Math.atan2(walk.x - x, walk.z - z) : Math.random() * Math.PI * 2;
}

export function buildProps(list, roads) {
  const geoms = [];
  // Zero width measures to each path's middle, so a bench standing on one still has a direction to face
  const walkways = roadIndex(roads.filter(r => PATH_KINDS.has(r.kind)).map(r => ({ ...r, width: 0 })));

  const wood = rgb(0x9b7648), iron = rgb(0x4d5157), hydrant = rgb(0xc0392b);

  for (const p of list) {
    const gy = paving.topAt(p.x, p.z);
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

// `paint(geometry)` forces the base even when the ground is flat
export function buildTerrainBase(radius, paint = null) {
  ground.position.y = elevation.active ? elevation.min - 0.3 : 0;
  if (!elevation.active && !paint) return;
  const h = elevation.halfFor(radius);
  const g = terrainGrid(-h, h, -h, h, -0.02);
  const mat = paving.clip(groundDetail(lampLight.apply(waterClip.apply(paint ? paint(g) : new THREE.MeshLambertMaterial({ color: 0x5c5f57 }))), SURFACE.natural), paving.SHOWS.grass);
  const mesh = cellCull(new THREE.Mesh(g, mat), false, TERRAIN_CELL_M);
  mesh.receiveShadow = true;
  scene.add(mesh);
  layers.push(mesh);
  invalidate();
}