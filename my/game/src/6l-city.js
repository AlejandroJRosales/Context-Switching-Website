import * as THREE from 'three';
import {
  GRID_CELL, LAYER_BIAS, LAYER_Y, WATER_AREA_KINDS, roadWidth, PATH_KINDS, ROAD_COLOR, PATH_COLOR, AREA_COLOR,
  MIX_GREEN_KINDS, TREE_TRUNK_TOP_R, TREE_TRUNK_BASE_R, TREE_TRUNK_SOLID_R, ELEV_STEP, BARRIER, ROAD_NEAR, ROAD_FAR,
  TERRAIN_CELL_M
} from './1-config.js';
import {
  gridOf, invalidate, bounds
} from './2-core.js';
import {
  newBuf, bufGeom, rgb, ribbon, areaGeom, cellCull, groundDetail, SURFACE, scene, castStaticShadow, tint, nonIndexed,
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
  indoorClip, waterClip, paving, lampLight
} from './6c-ground-maps.js';
import {
  matchWildGround, groundLook
} from './6d-ground-look.js';
import {
  wildWater
} from './6e-wild-water.js';
import {
  poleSolid, treeLook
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

  buildGround(features, half);
  const trunkSolids = buildTrees(features.trees);
  const barrierBoxes = buildBarriers(features.barriers);
  const smallSolids = smallBuildings.build(roads);
  buildGrid(solids.concat(barrierBoxes, trunkSolids, smallSolids));
  // Barriers and small buildings block NPC sight only when config marks them blocksSight
  cover.add(solids.concat(barrierBoxes.concat(smallSolids).filter(b => b.blocksSight), trunkSolids));
  buildSigns(signs);
  return { count: list.length + smallBuildings.list.length, skipped };
}

function buildGround(features, half) {
  const areaGeoms = [], greenGeoms = [], waterGeoms = [];
  const roadBuf = newBuf(), pathBuf = newBuf(), waterBuf = newBuf();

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

  const roadC = rgb(ROAD_COLOR), pathC = rgb(PATH_COLOR);
  for (const r of features.roads) {
    const isPath = PATH_KINDS.has(r.kind);
    const width = roadWidth(r);
    if (isPath) ribbon(pathBuf, r.pts, width, LAYER_Y.path, pathC);
    else ribbon(roadBuf, r.pts, width, LAYER_Y.road, roadC);
  }
  const rg = bufGeom(roadBuf), pg = bufGeom(pathBuf);
  paving.build(half, roadBuf.pos, pathBuf.pos);

  const lay = gs => elevation.active ? gs.map(drape).filter(Boolean) : gs;
  const areas = lay(areaGeoms), greens = lay(greenGeoms);
  for (const g of areas) matchWildGround(g, false);
  for (const g of greens) matchWildGround(g, true);
  // Last, over the clips and lamp light
  const areaMesh = addLayer(areas.concat(greens),
    groundDetail(indoorClip.apply(lampLight.apply(waterClip.apply(groundLook.apply(litMaterial(LAYER_BIAS.area), groundLook.AREA)))), SURFACE.natural));
  // The wild ground takes shadows, so land cover without them reads lighter than the grass around it
  if (areaMesh) cellCull(areaMesh, true).receiveShadow = true;
  // In metres for the normal maps
  wildWater.cityMaps = null;
  const waterMesh = addLayer(lay(waterGeoms), wildWater.cityMaterial(LAYER_BIAS.water));
  if (waterMesh) {
    const p = waterMesh.geometry.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i); uv[i * 2 + 1] = -p.getZ(i); }
    waterMesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    waterMesh.renderOrder = 1;
  }
  const roadMesh = rg ? addLayer(lay([rg]), groundDetail(indoorClip.apply(lampLight.apply(groundLook.apply(litMaterial(LAYER_BIAS.road), groundLook.LAYER))), SURFACE.road)) : null;
  if (roadMesh) cellCull(roadMesh).receiveShadow = true;
  const pathMesh = pg ? addLayer(lay([pg]), groundDetail(indoorClip.apply(lampLight.apply(groundLook.apply(litMaterial(LAYER_BIAS.path), groundLook.LAYER))), SURFACE.path)) : null;
  if (pathMesh) cellCull(pathMesh).receiveShadow = true;
}

// The caller files the returned trunk solids with collision and cover
function buildTrees(trees, at = (x, z) => elevation.at(x, z), add = obj => { scene.add(obj); layers.push(obj); }) {
  const solids = [];
  if (!trees.length) return solids;

  const trunkG = new THREE.CylinderGeometry(TREE_TRUNK_TOP_R, TREE_TRUNK_BASE_R, 1, 6);
  trunkG.translate(0, 0.5, 0);
  const crownG = new THREE.IcosahedronGeometry(1, 0);
  // Tinyworld's needles are shaded smooth, and on a unit ball the normals are the positions
  crownG.setAttribute('normal', crownG.attributes.position.clone());
  const trunkRise = new Float32Array(trees.length * 2), crownRise = new Float32Array(trees.length * 2);
  const tints = new THREE.InstancedBufferAttribute(new Float32Array(trees.length), 1);
  treeLook.setAttributes(trunkG, 0, tints, trunkRise);
  treeLook.setAttributes(crownG, 1, tints, crownRise);
  const material = treeLook.material('leaves');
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
    // 0 at the foot to 1 at the top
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

// `paint(geometry)` forces the base even when the ground is flat
export function buildTerrainBase(radius, paint = null) {
  ground.position.y = elevation.active ? elevation.min - 0.3 : 0;
  if (!elevation.active && !paint) return;
  const h = elevation.halfFor(radius);
  const g = terrainGrid(-h, h, -h, h, -0.02);
  const mat = groundDetail(lampLight.apply(waterClip.apply(paint ? paint(g) : new THREE.MeshLambertMaterial({ color: 0x5c5f57 }))), SURFACE.natural);
  const mesh = cellCull(new THREE.Mesh(g, mat), false, TERRAIN_CELL_M);
  mesh.receiveShadow = true;
  scene.add(mesh);
  layers.push(mesh);
  invalidate();
}