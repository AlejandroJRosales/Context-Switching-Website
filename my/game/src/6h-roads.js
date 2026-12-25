// Finds the road nearest a point
import {
  ROAD_CELL, roadWidth, PATH_KINDS
} from './1-config.js';
import {
  gridOf, cellKey, shareAlongSegment
} from './2-core.js';

export function roadIndex(roads) {
  const segs = [];
  for (const r of roads || []) {
    const half = roadWidth(r) / 2;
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

export function nearestRoad(idx, x, z, maxR) {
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
        const t = shareAlongSegment((x - s.x0) * dx + (z - s.z0) * dz, l2);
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

export function pointIndex(list) {
  const items = list.map(p => ({ ...p, minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }));
  return { items, grid: gridOf(items, ROAD_CELL) };
}

export function vehicleRoadIndex(roads) {
  const segs = [];
  let reach = 0;
  for (let id = 0; id < roads.length; id++) {
    const r = roads[id];
    if (PATH_KINDS.has(r.kind)) continue;
    const half = roadWidth(r) / 2;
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

// Negative inside a carriageway
export const roadGapAt = { x: 0, z: 0 };
export function roadGap(idx, x, z, maxR, skip = -1) {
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
        const t = shareAlongSegment((x - s.x0) * dx + (z - s.z0) * dz, l2);
        const px = s.x0 + dx * t, pz = s.z0 + dz * t;
        const g = Math.hypot(x - px, z - pz) - s.half;
        if (g <= maxR && g < best) { best = g; roadGapAt.x = px; roadGapAt.z = pz; }
      }
    }
  }
  return best;
}
