// Finds where streets meet each other and where paths cross them, and shapes the ground there
import {
  ROAD_WIDTH, PATH_KINDS, DRIVEWAY_KINDS, MARK_KINDS, ROAD_CELL, BEND_STEP, JUNCTION, CROSSWALK
} from './1-config.js';
import {
  gridOf, cellKey, wrapAngle
} from './2-core.js';
import {
  pushTri, pushQuad, ribbon, UP
} from './3-gfx-io.js';

export const widthOf = road => road.width ?? ROAD_WIDTH[road.kind];
// Sidewalks carry on over a driveway but stop at a street
const isStreet = road => !PATH_KINDS.has(road.kind) && !DRIVEWAY_KINDS.has(road.kind);
const nodeKey = ([x, z]) => `${x.toFixed(2)},${z.toFixed(2)}`;

// Map nodes by key, each with the ways leaving it as { road, ux, uz, len, half }
function nodesOf(roads) {
  const nodes = new Map();
  const addArm = (from, to, road) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (len < 0.05) return;
    const key = nodeKey(from);
    if (!nodes.has(key)) nodes.set(key, { x: from[0], z: from[1], arms: [] });
    nodes.get(key).arms.push({ road, ux: (to[0] - from[0]) / len, uz: (to[1] - from[1]) / len, len, half: widthOf(road) / 2 });
  };
  for (const road of roads) {
    for (let i = 0; i < road.pts.length - 1; i++) {
      addArm(road.pts[i], road.pts[i + 1], road);
      addArm(road.pts[i + 1], road.pts[i], road);
    }
  }
  return nodes;
}

export class StreetIndex {
  constructor(roads) {
    this.segments = [];
    const nodes = nodesOf(roads.filter(isStreet));
    const isJoined = point => nodes.get(nodeKey(point))?.arms.length > 1;
    for (const road of roads.filter(isStreet)) {
      const half = widthOf(road) / 2;
      for (let i = 0; i < road.pts.length - 1; i++) {
        const [x0, z0] = road.pts[i], [x1, z1] = road.pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.05) continue;
        this.segments.push({
          x0, z0, ux: (x1 - x0) / len, uz: (z1 - z0) / len, len, half,
          roundStart: isJoined(road.pts[i]), roundEnd: isJoined(road.pts[i + 1]),   // a dead end stays square
          minX: Math.min(x0, x1) - half, maxX: Math.max(x0, x1) + half, minZ: Math.min(z0, z1) - half, maxZ: Math.max(z0, z1) + half
        });
      }
    }
    this.grid = gridOf(this.segments, ROAD_CELL);
  }

  // The street under a point that the heading (ux, uz) goes across, or null
  crossedAt(x, z, ux, uz) {
    for (const k of this.grid.get(cellKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL))) ?? []) {
      const s = this.segments[k];
      if (Math.abs(ux * s.ux + uz * s.uz) > CROSSWALK.maxAlong) continue;
      const along = (x - s.x0) * s.ux + (z - s.z0) * s.uz, aside = (z - s.z0) * s.ux - (x - s.x0) * s.uz;
      const past = along < 0 ? -along : Math.max(0, along - s.len);
      if (past > 0 && !(along < 0 ? s.roundStart : s.roundEnd)) continue;
      if (Math.hypot(past, aside) < s.half) return s;
    }
    return null;
  }
}

// Covers the notch on the outer side, where two square road ends meet at an angle
function fillOuterSide(buf, node, from, to, startAngle, turn, y, color) {
  const steps = Math.ceil(turn / BEND_STEP);
  const rim = k => {
    const angle = startAngle + turn * k / steps, reach = from.half + (to.half - from.half) * k / steps;
    return [node.x + Math.cos(angle) * reach, y, node.z + Math.sin(angle) * reach];
  };
  for (let k = 0; k < steps; k++) pushTri(buf, [node.x, y, node.z], rim(k), rim(k + 1), color, UP);
}

// Rounds the corner between two roads as a curb would
function roundCorner(buf, node, from, to, angle, y, color) {
  const sin = Math.sin(angle), cos = Math.cos(angle);
  // Metres from the node to the corner, along each road
  const fromAt = (to.half + from.half * cos) / sin, toAt = (from.half + to.half * cos) / sin;
  const tangent = Math.min(JUNCTION.cornerRadius / Math.tan(angle / 2), JUNCTION.maxTangent, from.len - fromAt, to.len - toAt);
  if (tangent < JUNCTION.minTangent) return;
  const radius = tangent * Math.tan(angle / 2);
  const corner = [node.x + from.ux * fromAt - from.uz * from.half, node.z + from.uz * fromAt + from.ux * from.half];
  const start = [corner[0] + from.ux * tangent, corner[1] + from.uz * tangent];
  const centre = [start[0] - from.uz * radius, start[1] + from.ux * radius];
  const startAngle = Math.atan2(-from.ux, from.uz), sweep = angle - Math.PI, steps = Math.ceil(-sweep / BEND_STEP);
  const rim = k => [centre[0] + Math.cos(startAngle + sweep * k / steps) * radius, y, centre[1] + Math.sin(startAngle + sweep * k / steps) * radius];
  for (let k = 0; k < steps; k++) pushTri(buf, [corner[0], y, corner[1]], rim(k), rim(k + 1), color, UP);
}

// Streets and driveways are joined apart, so a driveway does not flare over the sidewalk
export function fillJunctions(buf, roads, y, color) {
  for (const group of [roads.filter(isStreet), roads.filter(r => DRIVEWAY_KINDS.has(r.kind))]) {
    for (const node of nodesOf(group).values()) {
      const { arms } = node;
      const isPlainBend = arms.length === 2 && arms[0].road === arms[1].road;   // ribbon() already rounds these
      if (arms.length < 2 || isPlainBend) continue;
      const heading = arm => Math.atan2(arm.uz, arm.ux);
      arms.sort((a, b) => heading(a) - heading(b));
      arms.forEach((from, i) => {
        const to = arms[(i + 1) % arms.length];
        const angle = wrapAngle(heading(to) - heading(from));
        if (angle > Math.PI) fillOuterSide(buf, node, from, to, heading(from) + Math.PI / 2, angle - Math.PI, y, color);
        else if (arms.length > 2 && angle > JUNCTION.minAngle && angle < JUNCTION.maxAngle) roundCorner(buf, node, from, to, angle, y, color);
      });
    }
  }
}

// Draws a path, leaving out the stretches that go across a street
export function ribbonOffStreets(buf, path, width, y, color, streets) {
  const half = width / 2;
  let piece = [];
  const endPiece = () => {
    if (piece.length > 1) ribbon(buf, piece, width, y, color);
    piece = [];
  };
  for (let i = 0; i < path.pts.length - 1; i++) {
    const [x0, z0] = path.pts[i], [x1, z1] = path.pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) continue;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    const at = t => [x0 + ux * t, z0 + uz * t], crossed = t => streets.crossedAt(...at(t), ux, uz);
    // The square end stops short and a triangle reaches the slanted street edge
    const slant = (t, street, outward) => {
      const across = uz * street.ux - ux * street.uz;
      const lean = half * (ux * street.ux + uz * street.uz) / across;   // metres each side's end moves along the path
      const back = t - outward * Math.abs(lean);
      const side = Math.sign(lean) * outward * half;
      const corner = (along, off) => [x0 + ux * along - uz * off, y, z0 + uz * along + ux * off];
      const fits = back > 0 && back < len;
      if (fits) pushTri(buf, corner(back, side), corner(back, -side), corner(t + outward * Math.abs(lean), -side), color, UP);
      return fits ? back : t;
    };
    const steps = Math.ceil(len / CROSSWALK.step);
    let before = crossed(0);
    if (!before && !piece.length) piece.push(at(0));
    else if (before) endPiece();
    for (let k = 1; k <= steps; k++) {
      const now = crossed(len * k / steps);
      if (!now !== !before) {
        let low = len * (k - 1) / steps, high = len * k / steps;
        while (high - low > 0.01) {
          const middle = (low + high) / 2;
          if (!crossed(middle) === !before) low = middle; else high = middle;
        }
        if (now) { piece.push(at(slant(low, now, 1))); endPiece(); }
        else piece.push(at(slant(high, before, -1)));
      }
      before = now;
    }
    if (!before) piece.push([x1, z1]);
  }
  endPiece();
}

// A path that shares a map node with a street and leaves it on both sides, as { x, z, ux, uz, half, depth, sides }
export function findCrosswalks(roads) {
  const streetNodes = nodesOf(roads.filter(isStreet)), found = [];
  for (const [key, { x, z, arms: walks }] of nodesOf(roads.filter(r => CROSSWALK.kinds.has(r.kind)))) {
    const arms = streetNodes.get(key)?.arms;
    if (arms?.length !== 2 || !arms.every(arm => MARK_KINDS.has(arm.road.kind))) continue;
    const alongX = arms[0].ux - arms[1].ux, alongZ = arms[0].uz - arms[1].uz, len = Math.hypot(alongX, alongZ);
    if (len < 1) continue;   // the street doubles back here
    const ux = alongX / len, uz = alongZ / len;
    // Metres moved along the street per metre moved across it, for the straightest path on each side
    const sides = [1, -1].map(side => {
      const across = walk => (walk.uz * ux - walk.ux * uz) * side;
      const best = walks.reduce((a, b) => across(b) > across(a) ? b : a);
      const isAcross = across(best) > 0 && Math.abs(best.ux * ux + best.uz * uz) <= CROSSWALK.maxAlong;
      return isAcross ? (best.ux * ux + best.uz * uz) / across(best) : null;
    });
    if (sides.includes(null)) continue;
    const depth = Math.max(CROSSWALK.depth, ...walks.map(walk => walk.half * 2));
    found.push({ x, z, ux, uz, half: Math.min(arms[0].half, arms[1].half), depth, sides });
  }
  return found;
}

export function paintCrosswalks(buf, crosswalks, streets, y, color) {
  const { bar, gap, curbGap } = CROSSWALK;
  for (const { x, z, ux, uz, half, depth, sides } of crosswalks) {
    sides.forEach((lean, i) => {
      const side = i === 0 ? 1 : -1;
      for (let off = (bar + gap) / 2; off + bar / 2 <= half - curbGap; off += bar + gap) {
        const point = (along, aside) => [x + ux * (along + lean * off) - uz * aside * side, y, z + uz * (along + lean * off) + ux * aside * side];
        const [barX, , barZ] = point(0, off);
        if (streets.crossedAt(barX, barZ, ux, uz)) continue;
        pushQuad(buf, point(-depth / 2, off - bar / 2), point(depth / 2, off - bar / 2),
          point(depth / 2, off + bar / 2), point(-depth / 2, off + bar / 2), color, UP);
      }
    });
  }
}

// True within `clear` metres of a crosswalk's paint
export function crosswalkFinder(crosswalks) {
  const boxes = crosswalks.map(c => {
    const reach = Math.hypot(c.half, c.depth) + CROSSWALK.maxClear;
    return { minX: c.x - reach, maxX: c.x + reach, minZ: c.z - reach, maxZ: c.z + reach };
  });
  const grid = gridOf(boxes, ROAD_CELL);
  return (x, z, clear) => (grid.get(cellKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL))) ?? []).some(k => {
    const c = crosswalks[k], dx = x - c.x, dz = z - c.z;
    const aside = dz * c.ux - dx * c.uz, along = dx * c.ux + dz * c.uz - c.sides[aside > 0 ? 0 : 1] * Math.abs(aside);
    return Math.abs(aside) <= c.half && Math.abs(along) <= c.depth / 2 + clear;
  });
}