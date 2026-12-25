// The buildings drawn whole instead of as OpenStreetMap shells, each made of boxes in metres

const SMALL_WALL_T = 0.12;
const SMALL_DOOR = { halfWidth: 0.55, height: 2.2 };
const SMALL_ROOF_T = 0.12;

const smallRoom = (w, d, h, color) => {
  const t = SMALL_WALL_T, door = Math.min(SMALL_DOOR.halfWidth, w - 2 * t), doorTop = Math.min(SMALL_DOOR.height, h - 0.2);
  const wall = (x, z, y = [0, h]) => ({ x, z, y, color, solid: true, blocksSight: true });
  return [
    wall([-w, w], [-d, t - d]),
    wall([-w, t - w], [t - d, d - t]),
    wall([w - t, w], [t - d, d - t]),
    wall([-w, -door], [d - t, d]),
    wall([door, w], [d - t, d]),
    { ...wall([-door, door], [d - t, d], [doorTop, h]), underside: true }
  ];
};
const smallRoof = (w, d, h, color, over) => ({
  x: [-w - over, w + over], z: [-d - over, d + over], y: [h - SMALL_ROOF_T, h], color, solid: true, underside: true
});

// The first fitting `match` wins, and parts run x along, y up, z to the front
export const SMALL_BUILDINGS = {
  newsstand: {
    match: { shop: ['newsagent', 'kiosk'], building: ['kiosk'] },
    // `height` is for buildings the map gives none, and `pitch` is how much of it is gabled roof, in metres
    height: 2.8, pitch: 0, doorway: false,
    parts(w, d, h) {
      const green = 0x35564a, steel = 0xaeb4b8, dark = 0x23282b, under = h - SMALL_ROOF_T;
      const recess = Math.min(0.7, d * 0.6), back = d - recess;
      return [
        { x: [-w, w], z: [-d, d], y: [0, h], solid: true, blocksSight: true },
        { x: [-w, w], z: [-d, back], y: [0, under], color: green },
        { x: [0.1 - w, w - 0.1], z: [back, back + 0.02], y: [1, under], color: dark },
        { x: [-w, w], z: [back, d - 0.1], y: [0, 0.95], color: green },
        { x: [-w, w], z: [back, d], y: [0.95, 1], color: steel },
        { x: [-w, 0.1 - w], z: [back, d - 0.1], y: [1, under], color: green },
        { x: [w - 0.1, w], z: [back, d - 0.1], y: [1, under], color: green },
        { x: [0.2 - w, w - 0.2], z: [d - 0.1, d - 0.04], y: [0.3, 0.85], color: 0xb8864a },
        { x: [-w, w], z: [-d, d + 0.4], y: [under, h], color: steel, underside: true }
      ];
    }
  },
  shelter: {
    match: { amenity: ['shelter'] },
    height: 2.7, pitch: 0, doorway: false,
    parts(w, d, h) {
      const glass = 0xa9c4cf, steel = 0x596169, t = 0.08, under = h - SMALL_ROOF_T;
      const post = x => ({ x, z: [d - t, d], y: [0, under], color: steel });
      return [
        { x: [-w, w], z: [-d, t - d], y: [0, under], color: glass, solid: true },
        { x: [-w, t - w], z: [t - d, d * 0.4], y: [0, under], color: glass, solid: true },
        { x: [w - t, w], z: [t - d, d * 0.4], y: [0, under], color: glass, solid: true },
        post([-w, t - w]),
        post([w - t, w]),
        { x: [-w * 0.6, w * 0.6], z: [t - d, t - d + Math.min(0.4, d * 0.6)], y: [0.42, 0.48], color: 0x9b7648 },
        smallRoof(w, d, h, steel, 0.1)
      ];
    }
  },
  guardBooth: {
    match: { building: ['guardhouse'], office: ['security'] },
    height: 2.8, pitch: 0, doorway: true,
    parts(w, d, h) {
      const pane = x => ({ x, z: [-d * 0.6, d * 0.6], y: [1, 1.95], color: 0x2b3a44 });
      return [
        ...smallRoom(w, d, h - SMALL_ROOF_T, 0xc9ccc8),
        pane([-w - 0.01, -w]),
        pane([w, w + 0.01]),
        smallRoof(w, d, h, 0x4d5157, 0.15)
      ];
    }
  },
  shed: {
    match: { building: ['shed'] },
    height: 3.2, pitch: 0.7, roofColor: 0x5f5f63, doorway: true,
    parts(w, d, h) {
      return [...smallRoom(w, d, h - SMALL_ROOF_T, 0x8d7355), smallRoof(w, d, h, 0x6b563f, 0)];
    }
  }
};
