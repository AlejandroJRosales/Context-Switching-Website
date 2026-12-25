import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CABIN, NPC_UNIT, CABIN_SCALE, CABIN_M
} from './1-config.js';
import {
  seededRandom, bounds
} from './2-core.js';
import {
  castStaticShadow
} from './3-gfx.js';
import {
  PaintedParts, softBox, shingle, between, paintedMaterial
} from './3b-painted-parts.js';
import {
  collision, addSolids, cover
} from './5-collision.js';
import {
  addWildLayer
} from './6b-layers.js';

const CABIN_PAINT = {
  log: 0xa0693a, cut: 0xc79a66, chink: 0xb3a88f, trim: 0x6b4226, shingle: 0x4a3828, stone: 0x9a9080,
  indoor: 0.4,   // share of daylight on faces inside the room, since Low has no shadows to block the sun
  // brightness between neighbours
  vary: { log: 0.16, shingle: 0.24, stone: 0.22 }
};
const LOG_SIDES = 8;
let cabinGeom = null;   // every cabin shares it
function cabinGeometry() {
  if (cabinGeom) return cabinGeom;
  const C = CABIN, K = CABIN_PAINT, R = C.logR, course = 2 * R, halfW = C.W / 2, halfD = C.D / 2, halfDoor = C.doorW / 2;
  const parts = new PaintedParts(), rnd = seededRandom(11), vary = amount => 1 + (rnd() - 0.5) * 2 * amount;
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const block = (w, h, d, bevel, color, x, y, z, look = {}, hidden = null) => parts.add(softBox(w, h, d, bevel, hidden), color, { matrix: at(x, y, z), grain: [0.3, 0.3, 0.3], ...look });

  // Darkens the faces that point along `inward`, the direction from a wall into the room
  const roomShade = (inward, matrix = null) => {
    const dir = new THREE.Vector3(...inward);
    if (matrix) dir.transformDirection(matrix.clone().invert());
    return (_, n) => n.dot(dir) > 0.1 ? K.indoor : 1;
  };

  // `cuts` lists the ends in view, -1 for `from` and 1 for `to`
  const log = (from, to, { inward = null, radius = R, cuts = [-1, 1] } = {}) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]), tint = vary(K.vary.log), matrix = between(from, to);
    parts.add(new THREE.CylinderGeometry(radius * vary(0.05), radius * vary(0.05), len, LOG_SIDES, 1, true), K.log, { matrix, tint, grain: [0.55, 0.05, 0.55], mottle: 0.45, shade: inward && roomShade(inward, matrix) });
    for (const end of cuts) {
      const cut = new THREE.CircleGeometry(radius * 0.97, LOG_SIDES);
      cut.rotateX(-end * Math.PI / 2);
      cut.translate(0, end * len / 2, 0);
      parts.add(cut, K.cut, { matrix, tint, grain: [1.2, 1, 1.2], mottle: 0.25, shade: p => p.x * p.x + p.z * p.z < 0.1 ? 1 : 0.62 });
    }
  };

  block(C.W + 2 * C.plinth, C.floorY, C.D + 2 * C.plinth, 0.5, K.trim, 0, C.floorY / 2, 0, { grain: [0.05, 0.4, 0.4], mottle: 0.4 });

  // Less the room a log needs under the roof
  const roofHalfAt = y => (halfW + C.eave) * (1 - (y + 2 - C.roofBase) / C.ridgeH);
  const doorTop = C.floorY + C.doorH, wallTop = C.floorY + Math.floor(C.wallH / course) * course;
  const jamb = 2.5;   // wide enough to hide the cut logs
  for (let y = C.floorY + R; roofHalfAt(y + R) > 5; y += course) {
    const half = Math.min(halfW + course, roofHalfAt(y + R));
    log([-half, y, -halfD], [half, y, -halfD], { inward: [0, 0, 1] });
    if (y - R < doorTop) for (const s of [-1, 1]) log([s * (halfDoor + 1.2), y, halfD], [s * half, y, halfD], { inward: [0, 0, -1], cuts: [1] });   // the door posts cover the other end
    else log([-half, y, halfD], [half, y, halfD], { inward: [0, 0, -1] });
  }
  // Half a course lower, so the corners interlock
  for (let y = C.floorY; y <= wallTop; y += course) {
    const reach = halfD + (y > C.floorY ? course : C.plinth - 0.5);   // the lowest is half sunk, so it ends inside the plinth
    for (const s of [-1, 1]) log([s * halfW, y, -reach], [s * halfW, y, reach], { inward: [-s, 0, 0] });
  }

  const clay = (pts, depth, matrix, inward) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
    g.translate(0, 0, -depth / 2);
    parts.add(mergeVertices(g), K.chink, { matrix, grain: [0.4, 0.4, 0.4], mottle: 0.35, shade: roomShade(inward) });
  };
  const peak = [0, C.roofBase + C.ridgeH - 2], corner = [halfW, wallTop], thick = 1.6;
  clay([[-halfW, C.floorY], [halfW, C.floorY], corner, peak, [-halfW, wallTop]], thick, at(0, 0, -halfD), [0, 0, 1]);
  const gap = halfDoor + 1;   // behind the posts, clear of their inner faces
  clay([[gap, C.floorY], [halfW, C.floorY], corner, peak, [-halfW, wallTop], [-halfW, C.floorY], [-gap, C.floorY], [-gap, doorTop + 1], [gap, doorTop + 1]],
    thick, at(0, 0, halfD), [0, 0, -1]);
  for (const s of [-1, 1]) block(thick, wallTop - C.floorY, C.D, 0.1, K.chink, s * halfW, (wallTop + C.floorY) / 2, 0, { grain: [0.4, 0.4, 0.4], mottle: 0.35, shade: roomShade([-s, 0, 0]) });
  const floor = new THREE.PlaneGeometry(C.W, C.D).rotateX(-Math.PI / 2);
  parts.add(floor, K.trim, { matrix: at(0, C.floorY + 0.05, 0), grain: [0.05, 0.4, 0.4], mottle: 0.4, tint: K.indoor });

  const wood = { grain: [0.5, 0.06, 0.5], mottle: 0.4 };
  for (const s of [-1, 1]) block(jamb, C.doorH + 2, 2 * R + 2, 0.5, K.trim, s * (halfDoor + jamb / 2), C.floorY + C.doorH / 2 + 1, halfD, wood);
  block(C.doorW + 2 * jamb + 3, 3, 2 * R + 3, 0.6, K.trim, 0, doorTop + 1.5, halfD, { grain: [0.06, 0.5, 0.5], mottle: 0.4 });

  // x runs up the slope from the eave, y out of the roof and z along the eave
  const run = halfW + C.eave, slope = Math.hypot(run, C.ridgeH), roofLen = C.D + 2 * C.eave + 4;
  const rows = 6, across = 8, exposed = slope / rows, wide = roofLen / across;
  for (const s of [-1, 1]) {
    const up = new THREE.Vector3(-s * run, C.ridgeH, 0).divideScalar(slope), out = new THREE.Vector3(s * C.ridgeH, run, 0).divideScalar(slope);
    const frame = new THREE.Matrix4().makeBasis(up, out, up.clone().cross(out)).setPosition(s * run, C.roofBase, 0);
    const put = (g, color, x, y, z, tilt, look) => parts.add(g, color, { matrix: frame.clone().multiply(at(x, y, z)).multiply(new THREE.Matrix4().makeRotationZ(tilt)), ...look });
    put(new THREE.BoxGeometry(slope, 1, roofLen - 1), K.trim, slope / 2, -0.6, 0, 0, { grain: [0.05, 0.4, 0.3], mottle: 0.4 });
    for (let row = 0; row < rows; row++) {
      const shift = row % 2 ? 0.5 : 0;
      for (let k = 0; k < across + (shift ? 1 : 0); k++) {
        const z0 = Math.max(0, k - shift) * wide, z1 = Math.min(across, k + 1 - shift) * wide;
        put(shingle(exposed + 2.6, 1.3, z1 - z0 - 0.35, 0.45), K.shingle, (row + 0.5) * exposed + 0.4 - rnd() * 0.7, 0.95, (z0 + z1) / 2 - roofLen / 2, -0.06,
          { tint: vary(K.vary.shingle), grain: [0.08, 0.3, 0.7], mottle: 0.4, shade: p => p.x < 0 ? 0.88 : 1.08 });
      }
    }
    for (const end of [-1, 1]) put(softBox(slope + 1, 3.4, 1.6, 0.4), K.trim, slope / 2, -0.4, end * roofLen / 2, 0, { grain: [0.06, 0.5, 0.5], mottle: 0.4 });
  }
  log([0, C.roofBase + C.ridgeH + 1, -roofLen / 2 - 1], [0, C.roofBase + C.ridgeH + 1, roofLen / 2 + 1], { radius: 1.7 });

  // Turned a quarter each course, so no joint runs up the stack
  const H = C.chimney, top = C.roofBase + C.ridgeH + H.above, stoneH = 8, courses = Math.ceil((top - C.floorY) / stoneH), rise = (top - C.floorY) / courses;
  const roofAtChimney = C.roofBase + C.ridgeH * (1 - Math.abs(H.x) / run);
  block(H.size - 1.2, top - C.floorY, H.size - 1.2, 0.2, K.chink, H.x, (top + C.floorY) / 2, H.z, { tint: 0.75 });
  for (let i = 0; i < courses; i++) {
    const split = (rnd() - 0.5) * 3, y = C.floorY + (i + 0.5) * rise, light = y + rise / 2 < roofAtChimney ? K.indoor : 1;
    for (const face of [-1, 1]) for (const half of [-1, 1]) {
      const len = H.size / 2 - half * split - 0.35, along = half * (H.size - len) / 2, off = face * H.size / 4;
      const w = i % 2 ? len : H.size / 2 - 0.35, d = i % 2 ? H.size / 2 - 0.35 : len;
      block(w + 0.4 * rnd(), rise - 0.35, d + 0.4 * rnd(), 0.8, K.stone, H.x + (i % 2 ? along : off), y, H.z + (i % 2 ? off : along), { tint: light * vary(K.vary.stone), mottle: 0.35 }, [i % 2 ? 2 : 0, -face]);   // the side in the stack is hidden
    }
  }
  block(H.size + 4, 2.5, H.size + 4, 0.7, K.stone, H.x, top + 1.25, H.z, { tint: 0.72, mottle: 0.35 });
  return cabinGeom = parts.geometry();
}
let cabinMat = null;

class Cabin extends THREE.Mesh {
  constructor({ scale, position, rotationY }) {
    super(cabinGeometry(), cabinMat ??= paintedMaterial());
    castStaticShadow(this).receiveShadow = true;
    this.position.copy(position);
    this.scale.setScalar(scale);
    this.rotation.y = rotationY;
  }
}

// A new list each reset, because rain compares identity
export const shelters = {
  list: [],
  reset() { this.list = []; }
};

function cabinObstacles(cx, cz, s, rotationY, baseY) {
  const C = CABIN, H = C.chimney;
  const CW = C.W * s, CD = C.D * s;
  const WALL_H = C.wallH * s;
  const FLOOR_Y = C.floorY * s;
  const WALL_THICK = C.logR * 2 * s;
  const DOOR_WIDTH = C.doorW * s;
  const DOOR_HEIGHT = C.doorH * s;

  const ROOF_BASE = C.roofBase * s;
  const RIDGE_H = C.ridgeH * s;
  const OVH = C.eave * s;
  const roofTop = ROOF_BASE + RIDGE_H;

  const CHW = H.size * s, CHD = H.size * s;
  const CHX_local = H.x * s, CHZ_local = H.z * s;
  const chimneyTop = ROOF_BASE + RIDGE_H + H.above * s;

  const halfDoor = DOOR_WIDTH / 2;
  const frontLZ = CD / 2;
  const backLZ = -CD / 2;

  const by = baseY;
  const localBoxes = [
    { minX: -(CW / 2 + C.plinth * s), maxX: CW / 2 + C.plinth * s, minY: by, maxY: by + FLOOR_Y, minZ: -(CD / 2 + C.plinth * s), maxZ: CD / 2 + C.plinth * s, walkable: true },
    { minX: -CW / 2 - WALL_THICK, maxX: -halfDoor, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: frontLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: halfDoor, maxX: CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: frontLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: -halfDoor, maxX: halfDoor, minY: by + FLOOR_Y + DOOR_HEIGHT, maxY: by + FLOOR_Y + WALL_H, minZ: frontLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: -CW / 2 - WALL_THICK, maxX: CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: backLZ - WALL_THICK, maxZ: backLZ + WALL_THICK },
    { minX: -CW / 2 - WALL_THICK, maxX: -CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: backLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: CW / 2 - WALL_THICK, maxX: CW / 2 + WALL_THICK, minY: by + FLOOR_Y, maxY: by + FLOOR_Y + WALL_H, minZ: backLZ - WALL_THICK, maxZ: frontLZ + WALL_THICK },
    { minX: -(CW / 2 + OVH) - WALL_THICK, maxX: 0, minY: by + ROOF_BASE, maxY: by + roofTop + 5 * s, minZ: -(CD / 2 + OVH), maxZ: CD / 2 + OVH },
    { minX: 0, maxX: (CW / 2 + OVH) + WALL_THICK, minY: by + ROOF_BASE, maxY: by + roofTop + 5 * s, minZ: -(CD / 2 + OVH), maxZ: CD / 2 + OVH },
    { minX: CHX_local - CHW / 2, maxX: CHX_local + CHW / 2, minY: by + FLOOR_Y, maxY: by + chimneyTop + 5 * s, minZ: CHZ_local - CHD / 2, maxZ: CHZ_local + CHD / 2 }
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
    inHalfX: CW / 2 - WALL_THICK, inHalfZ: CD / 2 - WALL_THICK,
    floorY: by + FLOOR_Y, ceilY: by + FLOOR_Y + WALL_H
  };
  const o = toWorld(0, frontLZ + WALL_THICK), q = toWorld(0, frontLZ - WALL_THICK);
  return { solids, shelter, throat: [o[0], o[1], q[0], q[1]] };
}

export function placeCabins(count, first, firstYaw, pick, heightAt, level) {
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
    placed.push({ x: cx, z: cz, y: gy, yaw: rotY, floor: gy + CABIN.floorY * scale });
  }
  return placed;
}
