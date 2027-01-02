import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CAR_SCALE, LAYER_BIAS, roadWidth, CURB_PIECE, CURB_KINDS, MARK_KINDS, MARK_MAJOR, MARK_MIN_WIDTH, MARK_W, MARK_DASH,
  MARK_GAP, MARK_Y, MARK_JUNCTION_CLEAR, MARK_WHITE, MARK_YELLOW, LANE_W, PARKING_KINDS, PARK_MIN_HALF, PARK_GAP,
  PARK_CURB_GAP, PARK_P, PARK_TRUCK_SHARE, PARK_CLEAR, PARKED_COLORS, LAMP_SPACING, LAMP_H, LAMP_ARM, LAMP_CURB_IN,
  LAMP_NEAR, LAMP_DOOR_CLEAR, LAMP_POLE_R, LAMP_ROAD_REACH
} from './1-config.js';
import {
  bounds, cellKey, invalidate
} from './2-core.js';
import {
  radialAlphaCanvas, scene, rgb, newBuf, pushQuad, bufGeom, UP, box, cyl, castStaticShadow
} from './3-gfx.js';
import {
  paintedMaterial
} from './3b-painted-parts.js';
import {
  CAR_DETAIL, carBodyGeometry, carWheelGeometry, SEDAN_SHAPE, TRUCK_SHAPE
} from './3c-car-model.js';
import {
  collision, addSolids, cover, shellAt
} from './5-collision.js';
import {
  elevation, drape
} from './6a-heights.js';
import {
  layers, addLayer, litMaterial
} from './6b-layers.js';
import {
  indoorClip, cityWater, paving, LAMP_COLOR, lampLight
} from './6c-ground-maps.js';
import {
  groundLook
} from './6d-ground-look.js';
import {
  poleSolid
} from './6g-wild-plants.js';
import {
  vehicleRoadIndex, roadGapAt, roadGap
} from './6h-roads.js';
import {
  smallBuildings
} from './6j-building-shells.js';

function haloTexture() {
  return new THREE.CanvasTexture(radialAlphaCanvas(64, [[0, 1], [0.25, 0.55], [1, 0]]));
}

// The body is white so the instance colour paints it
const parkedGeoms = new Map();
function parkedGeometry(shape) {
  if (parkedGeoms.has(shape)) return parkedGeoms.get(shape);
  const wheel = carWheelGeometry(shape, CAR_DETAIL.light);
  const wheels = [-1, 1].flatMap(side => shape.axles.map(z => wheel.clone().translate(side * shape.track / 2, shape.wheelR, z)));
  const parts = [carBodyGeometry(shape, 0xffffff, CAR_DETAIL.light), ...wheels];
  const geom = mergeGeometries(parts, false).scale(CAR_SCALE, CAR_SCALE, CAR_SCALE);
  for (const g of [wheel, ...parts]) g.dispose();
  parkedGeoms.set(shape, geom);
  return geom;
}

export const streets = {
  half: 0, headMat: null, halo: null,

  reset() { this.clear(); },
  clear() {
    this.half = 0;
    this.headMat = null; this.halo = null;
  },

  // elevation.at clamps to the edge, so ways running out of the city would carry street objects into the air
  inSquare(x, z, margin) {
    const m = this.half - margin;
    return Math.abs(x) <= m && Math.abs(z) <= m;
  },

  setGlow(g) {
    lampLight.uniforms.uLampGlow.value = g;
    if (this.headMat) this.headMat.emissive.copy(LAMP_COLOR).multiplyScalar(1.4 * g);
    if (this.halo) {
      this.halo.material.opacity = 0.85 * g;
      this.halo.visible = g > 0.02;
    }
  },

  // Runs after cityWater and the shells exist
  build(features, h, props) {
    const roads = features.roads;
    this.half = h;
    const vidx = vehicleRoadIndex(roads);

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

    // Mapped lamps go first, so generated ones keep LAMP_NEAR from them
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

    const parked = [];   // { x, z, yaw, shape }

    for (let id = 0; id < roads.length; id++) {
      const r = roads[id];
      if (!CURB_KINDS.has(r.kind)) continue;
      const half = roadWidth(r) / 2;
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
            if (parks && runStart >= 0) this.parkRun(parked, vidx, id, r, s, x0, z0, ux, uz, nx, nz, half,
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
    const parkedSolids = this.buildParked(parked);
    const lampSolids = this.buildLamps(lamps, h);
    const solids = parkedSolids.concat(lampSolids);
    addSolids(solids);
    cover.add(solids);
    return { parked: parked.length, lamps: lamps.length };
  },

  parkRun(parked, vidx, id, r, s, x0, z0, ux, uz, nx, nz, half, tA, tB) {
    const L = SEDAN_SHAPE.len * CAR_SCALE + PARK_GAP;
    const slots = Math.floor((tB - tA) / L);
    if (slots < 1) return;
    const pad = ((tB - tA) - slots * L) / 2;
    // Right-side vehicles face the way the road runs, left-side ones back unless it is one-way
    const fx = s > 0 || r.oneway ? ux : -ux, fz = s > 0 || r.oneway ? uz : -uz;
    const yaw = Math.atan2(-fx, -fz);
    for (let j = 0; j < slots; j++) {
      if (Math.random() >= PARK_P) continue;
      const shape = Math.random() < PARK_TRUCK_SHARE ? TRUCK_SHAPE : SEDAN_SHAPE;
      const off = half - shape.wid * CAR_SCALE / 2 - PARK_CURB_GAP;
      const t = tA + pad + (j + 0.5) * L;
      const x = x0 + ux * t + nx * off, z = z0 + uz * t + nz * off;
      if (!this.inSquare(x, z, shape.len * CAR_SCALE) || cityWater.wetAt(x, z) || shellAt(x, z) >= 0 || smallBuildings.covers(x, z)) continue;
      if (roadGap(vidx, x, z, PARK_CLEAR, id) < PARK_CLEAR) continue;
      parked.push({ x, z, yaw, shape });
    }
  },

  buildParked(parked) {
    const material = paintedMaterial();
    return [SEDAN_SHAPE, TRUCK_SHAPE].flatMap(shape => this.buildParkedShape(shape, parked.filter(v => v.shape === shape), material));
  },

  buildParkedShape(shape, spots, material) {
    const solids = [];
    if (!spots.length) return solids;
    const mesh = new THREE.InstancedMesh(parkedGeometry(shape), material, spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
    const p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
    const len = shape.len * CAR_SCALE, hl = len / 2, hw = shape.wid * CAR_SCALE / 2, roof = shape.roof * CAR_SCALE;
    for (let i = 0; i < spots.length; i++) {
      const c = spots[i];
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
      const hf = paving.topAt(c.x + fx * hl, c.z + fz * hl), hr = paving.topAt(c.x - fx * hl, c.z - fz * hl);
      const y = (hf + hr) / 2;
      e.set(Math.atan2(hf - hr, len), c.yaw, 0);
      q.setFromEuler(e);
      mesh.setMatrixAt(i, m.compose(p.set(c.x, y, c.z), q, one));
      mesh.setColorAt(i, col.setHex(PARKED_COLORS[Math.floor(Math.random() * PARKED_COLORS.length)]));
      const pts = [
        [c.x + fx * hl + rx * hw, c.z + fz * hl + rz * hw], [c.x + fx * hl - rx * hw, c.z + fz * hl - rz * hw],
        [c.x - fx * hl - rx * hw, c.z - fz * hl - rz * hw], [c.x - fx * hl + rx * hw, c.z - fz * hl + rz * hw]
      ];
      solids.push({ pts, ...bounds(pts), base: Math.min(hf, hr) - 0.05, top: Math.max(hf, hr) + roof, tags: null });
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

  // Separate meshes, since only the heads and halos follow the night
  buildLamps(lamps, h) {
    const solids = [];
    if (!lamps.length) { lampLight.build([], h); return solids; }
    const post = rgb(0x50545c), headC = rgb(0xf5ead0);
    const poleGeoms = [], headGeoms = [], heads = [], halo = [];
    for (const l of lamps) {
      const base = paving.topAt(l.x, l.z);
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
      const width = roadWidth(r);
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
    const geoms = elevation.active ? [drape(mg, paving.rise)].filter(Boolean) : [mg];
    const mesh = addLayer(geoms, indoorClip.apply(lampLight.apply(groundLook.apply(litMaterial(LAYER_BIAS.mark), groundLook.LAYER))));
    if (mesh) mesh.receiveShadow = true;
  }
};
