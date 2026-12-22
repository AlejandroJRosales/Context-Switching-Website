// Every tunable and derived constant, except the brain tunables in 7a-ml.js

// `scale` sets wilderness extent and populations
export const MAP_SIZE_SCALES = Array.from({ length: 10 }, (_, i) => 20 + 10 * i);
export const WORLD_SIZES = {
  small: { mapSize: 4, people: 500 },
  medium: { mapSize: 5, people: 1000 },
  large: { mapSize: 6, people: 2000 }
};
export const CITY_LADDER = [500, 350, 200];
export const DEFAULT_LEVELS = 3;
export const METERS_PER_LVL = 3.2;
export const SMALL_BUILDING_M2 = 40;   // footprints under this are small buildings, and may match SMALL_BUILDINGS
export const SMALL_BUILDING_LEVELS = 1;   // floors of a small building whose height is not mapped
export const HEAD_CLEAR = 0.15;
export const PLAYER_HEIGHT = 1.753;   // metres (5'9"), feet to crown
export const EYE_HEIGHT = PLAYER_HEIGHT - HEAD_CLEAR;
export const PLAYER_RADIUS = 0.35;
export const WALK_SPEED = 10.0;
export const RUN_SPEED = 15.0;
export const JUMP_SPEED = 7.0;
export const CROUCH_SPEED = 4.0;
export const FOOT_TURN_RATE = 10;    // rad/s body turn toward the move
export const LOOK_PITCH_MAX = Math.PI / 2 - 0.01;
export const FLY_SPEED = 2 * WALK_SPEED;
export const CROUCH_RATE = 3.0;     // m/s the eye moves into or out of a crouch
export const DOWN_VIEW = { eyeM: 0.3, rate: 3.0 };   // metres above the feet, and m/s the eye moves
export const GRAVITY = 22.0;
export const GRID_CELL = 24;
export const NEAR_WALL_CELL = 2;   // metres, for the lists of walls near a creature
export const LAND_EPS = 0.01;
export const SUBSTEP = 0.25;

export const WALL_T = 0.3;
export const WALL_T_MIN = 0.06;
export const MITER_MAX = 4;
export const DOOR_W = 1.2;
export const DOOR_MIN_W = 0.9;
export const DOOR_H = 2.2;
export const PIER = 0.35;
export const PIER_MIN = 0.12;
export const FRAME_W = 0.09;
export const FACADE_FLOOR_JITTER_M = 0.6;
export const FACADE_SILL_M = 0.6;
const FACADE_WIN_HEADROOM_M = 0.45;
export const FACADE_WIN_H_M = PLAYER_HEIGHT + FACADE_WIN_HEADROOM_M;
export const FACADE_CURTAIN_SILL_M = 0.15;
export const FACADE_CURTAIN_TOP_GAP_M = 0.2;
export const FACADE_TALL_M = [30, 60];
export const FACADE_LIGHTS_DEG = [8, -16];
export const FLOOR_Y = 0.055;
export const CEIL_GAP = 0.02;
export const ENTRANCE_REACH = 1.2;
export const ROAD_NEAR = 35;
export const ROAD_FAR = 300;
export const ROAD_CELL = 32;
export const FEATURES_VERSION = 5;     // bump when featuresFrom changes shape; drops stale caches
export const OVERPASS_TIMEOUT_MS = 50000;
export const OVERPASS_QUERY_TIMEOUT = 45;
export const OVERPASS_HEDGE_MS = 15000;     // a mirror this slow gets the next mirror asked too
export const OVERPASS_MAX_PARALLEL = 2;
export const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

export const TERRAIN_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
export const TERRAIN_MAX_Z = 15;
export const TERRAIN_MIN_Z = 12;
export const TERRAIN_TILE_PX = 256;
export const TERRAIN_MAX_TILES = 16;
export const TERRAIN_TIMEOUT_MS = 10000;
export const ELEV_STEP = 5;       // metres between height samples and mesh vertices
export const ELEV_FLAT_M = 0.02;    // most a ground square may bend and still count as flat; layers sink at most half of this
export const ELEV_MARGIN = 100;
// Ground that stands above both of its sides more steeply than SPIKE_SLOPE is taken as an error in the height tiles
export const SPIKE_SLOPE = 0.67;       // rise over run, about 34 degrees, near the steepest that loose soil holds
export const SPIKE_HALF_WIDTH_M = 30;  // wider features are kept whatever their slope, since they can be real hills
export const SPIKE_FILL_M = 0.002;     // the fill under a removed spike has settled once no node moves more than this
export const SPIKE_FILL_SWEEPS = 1000; // limit on the fill's passes
export const STEP_UP = 0.45;    // highest ledge walked onto without a jump
export const GROUND_SNAP = 0.5;

export const LAYER_BIAS = { area: 2, water: 3, road: 4, mark: 4.5, path: 5 };

export const LAYER_Y = { area: 0.010, water: 0.018, road: 0.032, path: 0.048 };

export const ROAD_WIDTH = {
  motorway: 14, trunk: 13, primary: 12, secondary: 10, tertiary: 9,
  motorway_link: 7, trunk_link: 7, primary_link: 6.5, secondary_link: 6, tertiary_link: 6,
  residential: 7, unclassified: 6.5, living_street: 6, service: 4.5, road: 6.5,
  pedestrian: 6, track: 3.5, footway: 2, path: 1.8, cycleway: 2.2, steps: 1.6, bridleway: 2
};
export const BEND_STEP = Math.PI / 12;   // roundness of road and path bends, one straight edge per this much turn
export const PATH_KINDS = new Set(['pedestrian', 'track', 'footway', 'path', 'cycleway', 'steps', 'bridleway']);
export const ROAD_COLOR = 0x3f4247;
export const PATH_COLOR = 0x8c8578;

export const AREA_COLOR = {
  water: 0x3d6b85, wetland: 0x4f6b58, basin: 0x3d6b85, reservoir: 0x3d6b85,
  park: 0x53753f, garden: 0x5c8046, grass: 0x5c8046, village_green: 0x5c8046,
  recreation_ground: 0x578040, pitch: 0x4f7f45, playground: 0x8a7a55, golf_course: 0x578040,
  forest: 0x3c5a33, wood: 0x3c5a33, meadow: 0x6d8a4c, farmland: 0x8f8a5e,
  cemetery: 0x5d6a54, allotments: 0x6a7847, scrub: 0x5b6b45, sand: 0xc4b48c,
  orchard: 0x5f7f45, greenfield: 0x6d8a4c
};

export const MIX_GREEN_PULL = 0.8;
export const MIX_EDGE_FADE = 0.25;
export const MIX_GREEN_KINDS = new Set([
  'park', 'garden', 'grass', 'village_green', 'recreation_ground', 'pitch', 'golf_course',
  'forest', 'wood', 'meadow', 'scrub', 'orchard', 'greenfield', 'cemetery', 'allotments', 'wetland'
]);

export const WATERWAY_WIDTH = { river: 14, canal: 9, stream: 3, ditch: 1.6, drain: 1.6 };

export const BARRIER = {
  wall: { h: 2.0, t: 0.36, color: 0xb5ad9f, blocksSight: true },
  city_wall: { h: 4.0, t: 0.80, color: 0xb5ad9f, blocksSight: true },
  retaining_wall: { h: 1.4, t: 0.50, color: 0xb5ad9f, blocksSight: true },
  fence: { h: 1.7, t: 0.10, color: 0x8a8272, blocksSight: false },
  hedge: { h: 1.6, t: 0.80, color: 0x44653a, blocksSight: false }
};

export const WALL_MATERIAL_COLOR = {
  brick: 0xd9a58a, red_brick: 0xd39177, brick_block: 0xd9a58a,
  concrete: 0xdedcd6, cement_block: 0xd8d4cb, stone: 0xd8d1c2, sandstone: 0xe3c9a3,
  limestone: 0xe6e0cd, marble: 0xf0ece6, granite: 0xc8c5c2,
  glass: 0xbcd6e6, mirror: 0xc8dce8, metal: 0xcfd4d9, steel: 0xc7ccd2,
  wood: 0xd0a878, timber_framing: 0xdcc39c, plaster: 0xeae4d8, stucco: 0xe6dccb,
  plastic: 0xdedad0, tiles: 0xd9c3ae, vinyl_siding: 0xe4e0d5, asbestos: 0xdad7cf
};
export const ROOF_MATERIAL_COLOR = {
  roof_tiles: 0xb0654a, tiles: 0xb0654a, clay: 0xb96b4e, terracotta: 0xb96b4e,
  slate: 0x7b828d, shingle: 0x8a7f70, asphalt: 0x6a6a6c, tar_paper: 0x5f5f63,
  bitumen: 0x5f5f63, gravel: 0xa39d8c, concrete: 0xc0bcb3, metal: 0xafb5bb,
  copper: 0x7fb3a0, zinc: 0xa8afb5, eternit: 0xb2afa8, thatch: 0xc0a56d,
  glass: 0xb6d0dc, wood: 0xbb9268
};

export const ROOF_SHAPE = {
  gabled: 'gabled', gable: 'gabled', gambrel: 'gabled', round: 'gabled',
  hipped: 'hipped', 'half-hipped': 'hipped', mansard: 'hipped',
  pyramidal: 'pyramidal', dome: 'pyramidal', onion: 'pyramidal',
  skillion: 'skillion', 'lean_to': 'skillion', monopitch: 'skillion'
};

// A building uses the first type whose `match` fits by OSM key and value, and each part is x along, y up, z to the front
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

export const SMALL_BUILDINGS = {
  newsstand: {
    match: { shop: ['newsagent', 'kiosk'], building: ['kiosk'] },
    // height in metres when the map gives none, pitch the gabled roof's share of it in metres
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

export const TREE_ROW_SPACING = 9;
export const SIGN_COLS = 8;
export const SIGN_CELL_W = 256;
export const SIGN_CELL_H = 48;
export const SIGN_MAX = 192;

export const LANDUSE_RE = 'grass|forest|meadow|farmland|cemetery|allotments|orchard|greenfield'
  + '|village_green|recreation_ground|basin|reservoir';
export const LEISURE_RE = 'park|garden|pitch|playground|golf_course|recreation_ground';
export const BARRIER_RE = Object.keys(BARRIER).join('|');

export const PLACE_KINDS = {
  grocery: {
    shop: ['supermarket', 'convenience', 'grocery', 'greengrocer', 'general',
      'butcher', 'bakery', 'deli', 'health_food', 'farm']
  },
  food: { amenity: ['restaurant', 'fast_food', 'cafe', 'food_court', 'pub', 'bar'] },
  drinking_water: { amenity: ['drinking_water', 'water_point'] },
  hospital: { amenity: ['hospital'], healthcare: ['hospital'] },
  clinic: { amenity: ['clinic', 'doctors', 'dentist'], healthcare: ['clinic', 'doctor', 'dentist'] },
  pharmacy: { amenity: ['pharmacy'], healthcare: ['pharmacy'], shop: ['chemist'] },
  school: { amenity: ['school', 'college', 'university', 'kindergarten'] },
  police: { amenity: ['police'] },
  fire_station: { amenity: ['fire_station'] }
};
export const AREA_KEYS = ['leisure', 'landuse', 'natural', 'amenity'];   // the tags that colour a ground area, first match wins
export const PLACE_KEYS = ['healthcare', 'amenity', 'shop'];
export const PLACE_OF = {};
export const PLACE_RE = { healthcare: [], amenity: [], shop: [] };
for (const [kind, byKey] of Object.entries(PLACE_KINDS)) {
  for (const [key, vals] of Object.entries(byKey)) {
    for (const v of vals) { PLACE_OF[`${key}=${v}`] = kind; PLACE_RE[key].push(v); }
  }
}
for (const key of PLACE_KEYS) PLACE_RE[key] = PLACE_RE[key].join('|');
export const CITY_STEPS = [
  ['address', 'Finding the address', 'Turning the address into coordinates (OpenStreetMap Nominatim).'],
  ['map', 'Downloading map data', 'Buildings, streets, water, trees and places around the point (OpenStreetMap, Overpass API).'],
  ['terrain', 'Fetching elevation', 'Height tiles for the rise and fall of the ground (AWS Terrain Tiles).'],
  ['sort', 'Sorting map features', 'Splitting the download into buildings, roads, land cover, trees and places.'],
  ['build', 'Building the city', 'Walls, doors, roofs, signs, ground layers and collision.'],
  ['wilderness', 'Growing the wilderness', 'A seeded island around the city, blended into the measured ground; the sea, cabins, pine forests, pebbles.'],
  ['people', 'Populating', 'Spawning people, deer and plants and wiring the brains.'],
  ['scene', 'Preparing the scene', 'Compiling shaders and uploading textures so the first frame does not stall.']
];
export const WILDERNESS_STEPS = [
  ['terrain', 'Shaping the island', 'A seeded island: a warped coastline, a ridged mountain range and droplet erosion.'],
  ['water', 'Filling the sea', 'The sea around the island and the shore points animals drink at.'],
  ['cabins', 'Building cabins and forests', 'Log cabins on dry ground, pine forests, pebbles scattered.'],
  ['people', 'Populating', 'Spawning people, coyotes, deer and plants and wiring the brains.'],
  ['scene', 'Preparing the scene', 'Compiling shaders and uploading textures so the first frame does not stall.']
];
export const LOAD_STEPS_SHOWN = 3;   // rows the loading card shows at once, round the step under way

export const LOW_PIXEL_RATIO = 1.5;
// The context is made once before the start card, so 'low-power' would stay in force after a later High pick
export const POWER_PREFERENCE = 'default';
export const LOW_RENDER_FPS = 60;
// The ramp to full fog ends at the far plane so nothing pops there
export const FOG_DENSITY = 0.00035;
// Shares of the far plane
export const FOG_EDGE = [0.75, 1.0];
export const HIGH_CAMERA_FAR = 2000, LOW_CAMERA_FAR = 600;
// The near plane sits inside PLAYER_RADIUS, and 0.1 would starve depth precision for the ground layers
export const CAMERA_FOV = 72, CAMERA_NEAR = 0.25;
export const LOW_NPC_LOD_DIST = 70;
export const LOW_FAR_STAT_DIST = 120;
export const HIGH_LABEL_TICKS = 2, LOW_LABEL_TICKS = 4;
export const HIGH_MORE_INFO_TICKS = 60, LOW_MORE_INFO_TICKS = 120;
export const LOW_WATER_FPS = 15;
export const MSAA_SAMPLES_WANTED = 4;
// RGBA8 takes half the bytes per sample, and with no tone mapping both clip at 1, so the image matches
export const MSAA_HALF_FLOAT = false;
export const GRAPHICS_KEY = 'graphics';
export const GRAPHICS_LEVELS = ['low', 'high', 'ultra'];
export const PERF_PROBE_PARAM = 'perf';
export const PERF_PROBE_WINDOW = 300;
export const DEBUG_COPY_FEEDBACK_MS = 1500;

// Display values as Tinyworld writes them, turned into three's linear units by lightUnits
export const TINYWORLD_LIGHT = {
  sun: [1.25, 1.15, 0.98], sunDir: [0.55, 0.42, 0.3], ambient: [0.35, 0.42, 0.55], horizon: [0.72, 0.80, 0.88]
};
export const HEMI_NIGHT = { sky: 0xbdd3e6, ground: 0x4a4640, intensity: 0.8 };
export const MOON_MAX = 0.9;
export const SHADOW_BOX_HALF = 120;   // ~190 m ahead, ~6 cm per texel at 4096
export const SHADOW_AHEAD = 70;
export const SHADOW_EDGE_FADE = 0.15;
export const SHADOW_MAP_MAX = 4096;
export const SHADOW_DEPTH = 800;             // metres the box reaches along the light
export const SHADOW_BIAS_M = 0.25;           // depth bias, metres
export const BUILDING_CHUNK_M = 150;
export const GROUND_CELL_M = 150;
export const TERRAIN_CELL_M = 300;
export const SHADOW_SOFTNESS = 2.5;   // filter radius in texels, smooths shadow edges
export const MOON_BLEND_DEG = 5;

export const CITY_FILE_DIR = 'maps/';
export const CITY_FILE_RADIUS = 500;
// Written by tools/pack-maps.mjs
export const CITY_FILES = {
  'New York, NY': {
    file: 'new-york.json.gz', lat: 40.7127281, lon: -74.0060152,
    label: 'New York, United States'
  },
  'Union Square, San Francisco, CA': {
    file: 'san-francisco.json.gz', lat: 37.7879363, lon: -122.4075174,
    label: 'Union Square, Tenderloin, San Francisco, California, United States'
  },
  'Millennium Park, Chicago, IL': {
    file: 'chicago.json.gz', lat: 41.8825754, lon: -87.6225361,
    aliases: ['The Loop, Chicago, IL', 'The Loop, IL', 'The Loop'],
    label: 'Millennium Park, 201, Loop, Chicago, South Chicago Township, Cook County, Illinois, 60601, United States'
  },
  '1 Park Place, Athens, OH': {
    file: 'athens.json.gz', lat: 39.325158, lon: -82.101506,
    label: '1, Park Place, Athens, Athens Township, Athens County, Ohio, 45701, United States'
  }
};

export const TREE_TRUNK_TOP_R = 0.14;
export const TREE_TRUNK_BASE_R = 0.2;
export const TREE_TRUNK_SOLID_R = TREE_TRUNK_BASE_R * 0.9;
export const SIGN_FONT = '"Iowan Old Style", Palatino, Georgia, serif';

export const SHELL_CELL = 0.5;    // metres; finer cells shrink the AMBIG band
export const SHELL_MAX_CELLS = 4_000_000;
export const SHELL_OUT = -1;
export const SHELL_AMBIG = -2;
export const SHELL_EPS = 1e-4;

export const NPC_TICK_S = 0.016;
export const DAY_S = 1200;
export const NPC_CITY_PEOPLE_WEIGHT = 3000;
export const NPC_WILD_PEOPLE_WEIGHT = 900;
export const NPC_DEER_POPULATION = 125;
export const NPC_PLANT_POPULATION = NPC_DEER_POPULATION * 10;
export const DIET_WATER_SHARE = 0.3;
export const PLANT_REGROW_P = 0.03;
export const PLANT_SPOT_TRIES = 30;
export const PLANT_SIGHT_CELL = 15;
export const NPC_CONTACT_CELL = 1.5;
export const DEER_CRUISE = 0.3;
export const DEER_THINK_TICKS = 20;
// The flee can start up to DEER_THINK_TICKS later, since rule AI acts on its next think
export const NPC_REACT_S = 0.5;
export const DEER_SPRINT_DIST = 10;
export const DEER_SPRINT_OVER = 1;
export const DEER_SPRINT_ENERGY = 2;
export const NPC_SUBSTEP = 0.1;
export const GAIT_MAX_HZ = 4;
export const GAIT_GALLOP_SWING = 0.9;
export const GAIT_CADENCE_SCALE = 0.6;
export const DEER_EXPLORE_P = 0.0001;
export const NPC_ATTACK_COOLDOWN_S = 0.5;
export const NPC_ATTACK_DAMAGE_PER_S = 0.2;
export const NPC_BITE_COOLDOWN_S = 0.5;
export const NPC_HIT_NO_EAT_S = 2;
export const PLANT_MAX_HEALTH = 10;           // a plant's bites when whole
export const PLANT_BITE_NUTRITION = 5;        // a bite's nutrition per point of the plant's max health
export const NPC_FIGHT_DAMAGE_PER_S = 24;
// A push past the hold knocks the body down, both being fighting mass x acceleration x condition
export const NPC_HIT_ACCEL_MS2 = 10;
export const NPC_HOLD_ACCEL_MS2 = 15;
export const NPC_DOWN_MIN_S = 1;
export const NPC_DOWN_S_PER_EXCESS = 1;
export const NPC_DOWN_MAX_S = 6;
export const NPC_NEED_FULL = 100;
// Health refills only while food and water are both at least REGEN_MIN_SHARE full, and costs both bars
export const REGEN_MIN_SHARE = 0.75;
export const REGEN_COST_SHARE = 0.5;
export const NPC_BUMP_CONTACT_S = 0.25;
// Only a contact's first touching tick is an impact, and both bodies get the same impulse by Newton's third law
export const BUMP_RESTITUTION = 0;
export const BUMP_SAFE_J = 400;
export const BUMP_HEALTH_PER_J = 0.02;
export const CORPSE_S = 60;
export const CORPSE_MAX = 256;
export const NPC_FALL_S = 0.35;
export const NPC_GETUP_S = 0.6;
// Key t is a share of moveS, and anchor is the leg joint a box rig tips about
export const NPC_FIGHT_HOLD_PAD_S = 0.1;
export const NPC_FIGHT_MOVES = {
  human: { moveS: 0.4, peak: 0.35, guardEaseS: 0.12, guardShoulder: -0.4, guardElbow: -2.35, punchShoulder: -1.55, punchElbow: -0.05, punchLean: 0.18 },
  coyote: {
    moveS: 0.8, anchor: null, keys: [
      { t: 0, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 },
      { t: 0.22, rise: -0.8, lunge: -1, pitch: 0, head: 0.25, front: 0.25, back: -0.35 },
      { t: 0.45, rise: 4.5, lunge: 7, pitch: -0.2, head: -0.15, front: -1.0, back: 0.9 },
      { t: 0.62, rise: 0.3, lunge: 5, pitch: 0.18, head: 0.5, front: -0.25, back: 0.35 },
      { t: 1, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 }
    ]
  },
  deer: {
    moveS: 0.55, flees: true, fleeS: 3, anchor: 'legFL', keys: [
      { t: 0, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 },
      { t: 0.18, rise: 0, lunge: 0, pitch: 0.12, head: 0.3, front: 0, back: -0.2 },
      { t: 0.45, rise: 0, lunge: 0, pitch: 0.4, head: 0.5, front: 0, back: 1.3 },
      { t: 0.72, rise: 0, lunge: 0, pitch: 0.1, head: 0.2, front: 0, back: 0.3 },
      { t: 1, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 }
    ]
  }
};

export const NIGHT_SUN_ALT_DEG = -6;
export const PREY_SIZE_STEP_KG = 1;
const COYOTE_LEAP_AT = 0.25;
export const NPC_POUNCES = {
  coyote: {
    moveS: 0.5, leapAt: COYOTE_LEAP_AT, leapOver: 1.6, cooldownS: 1.2, anchor: null, keys: [
      { t: 0, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 },
      { t: COYOTE_LEAP_AT, rise: -1.2, lunge: -0.5, pitch: 0.12, head: 0.3, front: 0.35, back: -0.45 },
      { t: 0.6, rise: 9, lunge: 0, pitch: -0.25, head: -0.2, front: -1.1, back: 1.0 },
      { t: 0.85, rise: 1, lunge: 0, pitch: 0.2, head: 0.45, front: -0.3, back: 0.4 },
      { t: 1, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 }
    ]
  }
};
export const POUNCE_LAND_SHORT = 0.5;

export const FIGHT_KEY_FIELDS = ['rise', 'lunge', 'pitch', 'head', 'front', 'back'];
export const NPC_AGE_DEPLETION_RATE = 0;
export const DEER_REPRO_SHARE = 0.4;
const WILDLIFE_GRACE = 3;   // how many times longer than people deer and coyotes wait between young (SPECIES grace)
export const MATE_TIME_MULT = 4;
export const REPRO_NEED_MAX = 100;
const NPC_DAY_TICKS = Math.round(DAY_S / NPC_TICK_S);
const NPC_MATURITY_S = 120;
export const NPC_MATURITY_TICKS = Math.round(NPC_MATURITY_S / NPC_TICK_S);
export const GROWTH_MIN_SCALE = 0.25;
export const NPC_ADULT_AGE = 18;
export const NPC_TICKS_PER_YEAR = 365 * NPC_DAY_TICKS;
export const NPC_START_AGE = [18, 40];
export const HUMAN_TURN_RATE = 3;
export const TURN_RATES = { human: HUMAN_TURN_RATE };
export const DEER_GREEN_SHARE = 0.8;
export const DEER_AREAS = new Set([
  'park', 'garden', 'grass', 'village_green', 'recreation_ground', 'golf_course',
  'forest', 'wood', 'meadow', 'farmland', 'cemetery', 'scrub', 'orchard', 'greenfield', 'wetland'
]);
export const NPC_RIG_TOP = { human: 38.55, deer: 34.5, coyote: 23 };

export const NPC_UNIT = 0.045;    // metres per Arena unit
export const NPC_RADIUS = 0.3;      // under PLAYER_RADIUS so every doorway fits
export const NPC_BUMP_DIST = 2 * NPC_RADIUS;
export const NPC_COLLIDE_H = 1.35;     // column height; under the lowest lintel
export const NPC_SPAWN_GAP = 8;
export const PLAYER_HS = PLAYER_HEIGHT / (NPC_RIG_TOP.human * NPC_UNIT);
export const NPC_SIZE = {
  human: { rig: NPC_RIG_TOP.human, male: [1.753, 0.0762], female: [1.613, 0.0711] },
  deer: { rig: 20, male: [0.97, 0.05], female: [0.86, 0.045] },
  coyote: { rig: 15, male: [0.61, 0.03], female: [0.58, 0.03] }
};
export const NPC_SIZE_Z_MAX = 4;
export const NPC_SIZE_HERITABILITY = 0.8;
export const NPC_REF_BMI = { male: 24, female: 22 };

// Heath-Carter ratings set lean mass per height squared, fitted to US adults (CDC NHANES 2021 to 2023)
export const NPC_SOMATOTYPES = [
  { name: 'ectomorph', weight: 0.13, ratings: { endo: 2.0, meso: 2.5, ecto: 5.5 }, bodyFat: { male: [0.14, 0.030], female: [0.24, 0.035] } },
  { name: 'balanced', weight: 0.29, ratings: { endo: 3.5, meso: 3.5, ecto: 3.5 }, bodyFat: { male: [0.236, 0.040], female: [0.35, 0.040] } },
  { name: 'mesomorph', weight: 0.13, ratings: { endo: 2.5, meso: 5.5, ecto: 2.0 }, bodyFat: { male: [0.184, 0.035], female: [0.274, 0.035] } },
  { name: 'endomorph', weight: 0.25, ratings: { endo: 5.5, meso: 4.5, ecto: 1.5 }, bodyFat: { male: [0.34, 0.045], female: [0.454, 0.045] } },
  { name: 'extreme endomorph', weight: 0.20, ratings: { endo: 7.0, meso: 5.0, ecto: 1.0 }, bodyFat: { male: [0.45, 0.050], female: [0.56, 0.050] } }
];
export const NPC_RATING_SPREAD = 0.5;
export const NPC_RATING_LIMITS = [1, 7];
export const NPC_BODY_FAT_LIMITS = [0.04, 0.6];
export const NPC_LEAN_INDEX_BASE = { male: 19.5, female: 16.5 };
export const NPC_LEAN_REF_RATING = 3.5;
export const NPC_LEAN_PER_MESO = 0.55;
export const NPC_LEAN_PER_ECTO = -0.35;
export const NPC_BODY_TYPE_HERITABILITY = 0.6;
export const NPC_BODY_HERITABILITY = { endo: 0.6, meso: 0.6, ecto: 0.6, bodyFat: 0.5 };
export const NPC_BODY_TRAITS = Object.keys(NPC_BODY_HERITABILITY);
export const NPC_BODY_POP = (() => {
  const total = NPC_SOMATOTYPES.reduce((s, t) => s + t.weight, 0);
  const mix = pick => {
    let mean = 0, second = 0;
    for (const t of NPC_SOMATOTYPES) { const [m, sd] = pick(t), w = t.weight / total; mean += w * m; second += w * (sd * sd + m * m); }
    return { mean, sd: Math.sqrt(second - mean * mean) };
  };
  const pop = {};
  for (const k of ['endo', 'meso', 'ecto']) pop[k] = mix(t => [t.ratings[k], NPC_RATING_SPREAD]);
  pop.bodyFat = { male: mix(t => t.bodyFat.male), female: mix(t => t.bodyFat.female) };
  return pop;
})();
export const PLAYER_CUSTOM = {
  age: [NPC_ADULT_AGE, 80, 25],
  bodyFat: [NPC_BODY_FAT_LIMITS[0] * 100, NPC_BODY_FAT_LIMITS[1] * 100, 24],
  heightIn: [54, 84, 69],
  weightLb: [80, 400, 170]
};
export const LB_PER_KG = 2.20462;
export const M_PER_IN = 0.0254;
export const NPC_TORSO_REGIONS = ['shoulder', 'chest', 'waist', 'hip'];
export const NPC_BUILD_BASE = {
  male: { shoulder: 1, chest: 1, waist: 1, hip: 1, limb: 1 },
  female: { shoulder: 0.88, chest: 0.92, waist: 0.89, hip: 1.03, limb: 0.92 }
};
export const NPC_BUILD_BASE_MEAN = Object.fromEntries(Object.entries(NPC_BUILD_BASE).map(([sex, w]) =>
  [sex, NPC_TORSO_REGIONS.reduce((s, k) => s + w[k], 0) / NPC_TORSO_REGIONS.length]));
export const NPC_WIDTH_LIMITS = [0.7, 1.8];
export const NPC_GIRTH_STEPS = 200;
export const NPC_BODY_SHAPE = {
  shoulder: { meso: 0.05, ecto: -0.01, bodyFat: 0.01 },
  chest: { meso: 0.04, ecto: -0.015, bodyFat: 0.03 },
  waist: { meso: -0.01, ecto: -0.015, bodyFat: 0.07 },
  hip: { meso: 0, ecto: -0.01, bodyFat: 0.05 },
  limb: { meso: 0.035, ecto: -0.015, bodyFat: 0.03 }
};
export const NPC_REF_MASS_KG = {
  deer: { male: 70, female: 50 },
  coyote: { male: 15, female: 13 }
};

// Arena units per second
const HUMAN_SPEED = 17.5;
const DEER_SPEED_PER_HUMAN = 2;
// Arena units, and relation fields such as hunts and carrion name kinds
export const SPECIES = {
  human: { brain: true, hunts: { deer: true, coyote: true }, carrion: { deer: true, coyote: true }, shootsOnSight: { zombie: true }, armedStands: { zombie: true, coyote: true }, food: null, grazes: true, crates: true, speed: HUMAN_SPEED, health: 120, fovH: [0.90, 1.30], fovV: [0.25, 0.45], eye: 12, lift: 21.25, grace: 1, childDrop: 20 },
  coyote: { brain: false, hunts: { deer: true, human: true }, carrion: { deer: true, human: true }, nightPrey: { human: true }, pack: true, food: 'deer', grazes: false, speed: 25, health: 100, fovH: [2.10, 2.80], fovV: [0.20, 0.40], eye: 6.5, lift: 11.5, grace: WILDLIFE_GRACE, childDrop: 10 },
  deer: { brain: false, hunts: {}, food: 'plant', grazes: true, speed: HUMAN_SPEED * DEER_SPEED_PER_HUMAN, health: 100, fovH: [2.10, 2.80], fovV: [0.20, 0.40], eye: 10, lift: 15, grace: WILDLIFE_GRACE, childDrop: 10 }
};
export const NPC_TYPES = Object.keys(SPECIES);
// A zombie is a flag on a person, not a species, and relates to others as kind `zombie`
export const ZOMBIES = {
  peopleCountScale: 5,
  nearestPrey: true,
  infectChance: 0.25,                    // per zombie contact hit on a living person or the Survivor player
  turnS: 10,                             // sim seconds from infection to turning; the infected act and look normal till then
  hunts: { human: true },
  carrion: { human: true, zombie: true },
  food: 'human',
  grazes: false, crates: false,
  skin: { rgb: 0x7fa05a, share: 0.6 }    // render only, a zombie's skin blends this share of the way to rgb (sRGB)
};
// Species kinds keep their type ids, so kind id equals type id for non-zombies
export const NPC_KIND_SPECS = { ...SPECIES, zombie: ZOMBIES };
export const NPC_KINDS = Object.keys(NPC_KIND_SPECS);
export const NPC_GENE_START = { strength: 1, toughness: 1 };
export const NPC_FOOD_PER_HEALTH_TICK = 0.000003;
export const BROKEN_BONE = { sureDamageShare: 0.5, chanceBelowSure: 0.05 };
// Brainless people run the deer and coyote rules, and one roll per person splits zombies, armed brainless and the rest
export const RULE_PEOPLE = {
  armedShare: 0.05,
  zombieShare: 0.50,
  food: 'deer',
  weapon: 'glock19',
  rangeM: 40,           // a target in sight within this is shot at
  pairShare: 0.4,
  pairGapS: [0.12, 0.6],
  restS: [0.6, 1.4],
  aimHoldS: 1.5,
  huntHungerShare: 0.5,
  // Minutes of angle from a hunter's to an average shooter's (about 60 MOA with a pistol at 10 m), both approximations
  groupMOA: [6, 60],
  fireConeRad: 0.15,
  foeS: 30,             // seconds an attacker or an aiming player stays its target or threat
  looterShare: 0.5,
  lootStandM: 0.8,
  lootS: 1,             // seconds to search a body, as long as the player's squat
  lootRounds: { max: 30, nextShare: 0.95 }
};
// Armed people shoot the people they see and loot them. Zombies mode's living people and guns, with the zombies left out
export const APOCALYPSE = {
  peopleCountScale: ZOMBIES.peopleCountScale * (1 - RULE_PEOPLE.zombieShare),
  armedShare: RULE_PEOPLE.armedShare / (1 - RULE_PEOPLE.zombieShare)
};

export const NPC_REF_BODY_FAT = Object.fromEntries(Object.keys(NPC_REF_BMI).map(sex =>
  [sex, 1 - NPC_LEAN_INDEX_BASE[sex] / NPC_REF_BMI[sex]]));
const NPC_FAT_STRENGTH_SHARE = 0.25;
export const fightMassShare = f => 1 - f + NPC_FAT_STRENGTH_SHARE * f;
export const NPC_ANIMAL_FIGHT_SHARE = fightMassShare(NPC_REF_BODY_FAT.male);
export const NPC_FIGHT_REF_STRENGTH = (() => {
  const h = NPC_SIZE.human.male[0];
  return NPC_REF_BMI.male * h * h * NPC_ANIMAL_FIGHT_SHARE * SPECIES.human.health;
})();
export const NPC_PACE_LEAN_EXP = 1;
export const NPC_PACE_LIMITS = [0.5, 1.2];
const NPC_JUMP_PACE_EXP = 1;
export const bodyJumpSpeed = (baseSpeed, pace) => baseSpeed * Math.sqrt(pace ** NPC_JUMP_PACE_EXP);
export const NPC_TYPE_IDS = {};
NPC_TYPES.forEach((t, i) => { NPC_TYPE_IDS[t] = i; });
export const NPC_TYPE_COUNT = NPC_TYPES.length;
export const HUMAN_TYPE_ID = NPC_TYPE_IDS.human;
export const NPC_KIND_IDS = Object.fromEntries(NPC_KINDS.map((k, i) => [k, i]));
export const NPC_KIND_COUNT = NPC_KINDS.length;
export const HUMAN_KIND_ID = NPC_KIND_IDS.human;
export const ZOMBIE_KIND_ID = NPC_KIND_IDS.zombie;
const kindMask = field => NPC_KINDS.map(h => NPC_KINDS.reduce((m, t, i) => NPC_KIND_SPECS[h][field]?.[t] === true ? m | (1 << i) : m, 0));
export const HUNTS_MASK = kindMask('hunts');
export const HUNTED_BY_MASK = NPC_KINDS.map(t => NPC_KINDS.reduce((m, h, i) => NPC_KIND_SPECS[h].hunts[t] === true ? m | (1 << i) : m, 0));
export const CARRION_MASK = kindMask('carrion');
export const NIGHT_PREY_MASK = kindMask('nightPrey');
export const SHOOTS_ON_SIGHT_MASK = kindMask('shootsOnSight');
export const ARMED_STANDS_MASK = kindMask('armedStands');
export const HUNTS_LIST = NPC_KINDS.map(h => Object.keys(NPC_KIND_SPECS[h].hunts).filter(t => t in NPC_KIND_IDS).map(t => NPC_KIND_IDS[t]));
export const WATER_SIGHT_CELL = 20;
export const HIGH_NPC_LOD_DIST = 120;      // metres to billboard on high (perf.npcLodDist)
export const HIGH_FAR_STAT_DIST = 240;
export const NPC_BODY_R = 1.2;     // metres round a body's centre
export const NPC_STATS_R = 0.7;
export const NPC_STATS_UP = 0.55;
export const WATER_CELL = 1;
export const PAVING_CELL = 0.5;   // metres, so a narrow path still has a full height middle
export const OCC_CELL = 0.25;
export const OCC_INV = 1 / OCC_CELL;
export const OCC_CARVE_KEEP = 0.2;

export const HUMAN_ATLAS = 512;
export const HUMAN_FACE_TILE = [128, 64];
export const HUMAN_BODY_TILE = [256, 128];
export const HUMAN_FACE_VARIANTS = 4;
export const HUMAN_OUTFITS = 6;
export const HUMAN_OUTFIT_TILES = [[256, 0], [256, 128], [0, 256], [256, 256], [0, 384], [256, 384]];
export const HUMAN_STRIDE_BASE = 0.95;
export const HUMAN_STRIDE_PER_V = 0.48;
export const HUMAN_STRIDE_MAX = 4.6;
export const HUMAN_CADENCE_MAX = 2.6;
export const HUMAN_RUN_FROM = 2.6;   // leg lengths per second at which the run pose starts; it is full at twice this
export const HUMAN_SWING_MAX = 0.62;
export const HUMAN_IDLE_SPEED = 0.45;
export const HUMAN_GAIT_EASE = 0.15;
export const HUMAN_GAIT_JUMP = 1;
export const HUMAN_RIG = (() => {
  const foot = -SPECIES.human.lift, at = f => foot + f * NPC_RIG_TOP.human;
  return {
    at, foot, crown: at(1), hip: at(0.53), knee: at(0.285), ankle: at(0.045), shoulder: at(0.795), elbow: at(0.625), shoulderX: 4.25,
    legX: 1.85, legSplay: 0.02,
    widthAt: { shoulder: at(0.814), chest: at(0.725), waist: at(0.6), hip: at(0.545) }
  };
})();
export const HUMAN_JOINT_BLEND = 0.5;
export const HUMAN_LEG = HUMAN_RIG.hip - HUMAN_RIG.foot;
export const HUMAN_CROUCH = { hip: -1.0, knee: 1.9, lean: 0.35, arm: -0.4, elbow: -0.5, swingKept: 0.6 };
export const HUMAN_LEAN = { swing: 0.12, run: 0.16 };
export const HUMAN_BOB = 0.85;
export const HUMAN_FIGHT = NPC_FIGHT_MOVES.human;
export const HUMAN_CROUCH_DROP = (HUMAN_RIG.hip - HUMAN_RIG.knee) * (1 - Math.cos(HUMAN_CROUCH.hip)) +
  (HUMAN_RIG.knee - HUMAN_RIG.foot) * (1 - Math.cos(HUMAN_CROUCH.knee + HUMAN_CROUCH.hip));
export const CROUCH_DROP = HUMAN_CROUCH_DROP * NPC_UNIT * PLAYER_HS;
export const HUMAN_ARM_FLARE = 0.06;
export const HUMAN_PET = {
  arm: -1, bend: [0.3, 0.9], elbow: -0.3, handAt: 0.4, reachS: 0.35, strokes: 3, strokeS: 0.7, sweepM: 0.07,
  shoulder: [-1.6, 0.4], turnMax: 1.2, stayM: 0.05
};
export const PET_BEND_LEVELS = 4;

export const HUMAN_SKIN = [0xf2d0b8, 0xe0b391, 0xc89068, 0xa56f48, 0x7a4e32, 0x4e3222];
export const HUMAN_SHIRTS = [0xd8d6cf, 0x8e9093, 0x2a2b2e, 0x2d3f66, 0x9c2f2a, 0x5b2430, 0x3f6a3c, 0x6d6b3a,
  0xc59a37, 0x6c98c8, 0x6a4a33, 0xc8b48c, 0xc98299, 0x5e4a86, 0xc86f2e, 0x2f7576];
export const HUMAN_PANTS = [0x3a5378, 0x24324d, 0x232325, 0x67686b, 0xa8956c, 0x5a4330, 0x4f5235, 0x283150, 0x6a86a8];
export const HUMAN_SUITS = [0x26272a, 0x2b3346, 0x3e3f43, 0x4b3e31];
export const HUMAN_HAIR = [[0x17120f, 0x2e1d12, 0x5c3b21, 0x9c7b48], [0x1b1411, 0x4b2c17, 0x86522b, 0xc4a062]];

export const BB_CELL = 40;
export const BB_DIRS = 8;
export const BB_BAKED_DIRS = BB_DIRS / 2 + 1;
export const BB_PHASES = 8;
export const BB_POSES = BB_PHASES + 1;
export const BB_BLOCK = BB_BAKED_DIRS * BB_POSES;
export const BB_FRAME = { human: [40, -22], deer: [40, -15.75], coyote: [40, -12.25] };
export const BB_FACE_VARIANT = 3;
export const BB_HUMAN_SWING = Math.min(HUMAN_SWING_MAX, Math.asin(Math.min(1, (HUMAN_STRIDE_BASE + HUMAN_STRIDE_PER_V * SPECIES.human.speed / HUMAN_LEG) / 4)));
export const BB_STAND_SWING = BB_HUMAN_SWING / 2;
export const BB_PHASE_K = BB_PHASES / (2 * Math.PI);
export const BB_MIP_BIAS = -1.5;

// Deer and coyote bodies, in rig units. A spine ring is [y, z, tilt in degrees, half width, back, belly, side widths], where
// the optional side widths are shares of the half width at the upper, middle and lower points of an eight-sided ring. A limb point
// is [x, y, z, half width, half depth], where the first and last points are only the tips. `cup` scales a limb's front, so a negative one makes it hollow, and `facing`
// is where that front points. A `mirrored` spine is painted with its inner side toward the body on both the left and right legs.
// The first `skullRings` rings of a head are the skull for headshots, and the rest are neck. `drawn` lists the rings that are
// drawn, while hits and paint use all of them, and `open` leaves off an end cap that sits inside the body.
// `girth` is the ring whose outline spaces the paint around a spine, or the middle drawn one when left out, and `flatEnd` closes the
// end with no centre point. `joints` holds the head's joint and the right legs' hips from the body's centre. Sexes that share a part share its mesh
export const QUADRUPED_BODY_HALF = { deer: [4.3, 5.2, 10.5], coyote: [3.5, 3.5, 9] };   // the ragdoll's half width, height and length
export const QUADRUPED_FOOT_R = { deer: 0.75, coyote: 0.9 };   // also the ragdoll's foot radius
export const QUADRUPED_TILE = [256, 256];
export const QUADRUPED_RECTS = {
  // The deer's face gets more texels, for the eye's outline
  deer: { body: [0, 0, 128, 96], head: [0, 96, 160, 160], tail: [128, 0, 32, 96], leg: [160, 0, 96, 96], ear: [160, 96, 96, 96], antler: [160, 192, 96, 64] },
  coyote: { body: [0, 0, 128, 128], head: [128, 0, 128, 128], tail: [0, 128, 64, 128], leg: [64, 128, 64, 128], ear: [128, 128, 128, 128] }
};
const DEER_TAIL = { paint: 'tail', sides: 4, open: 'start', start: [3, -9.4], end: [-3.4, -11.6], rings: [
  [2.6, -10, 60, 0.8, 0.5, 0.6], [0.6, -11.1, 74, 1.1, 0.55, 0.6], [-1.8, -11.6, 82, 0.85, 0.4, 0.45]] };
// Barrel to rump, the same on both sexes
const DEER_REAR_RINGS = [
  [0.33, -2.6, 4.6, 4.3, 4.94, 4.94, [0.7, 1, 0.8]],
  [1.17, -6.22, 5.1, 4.1, 4.25, 4.79, [0.7, 1, 0.86]],
  [1.43, -8.95, 0.8, 3.1, 3.17, 3.73],
  [1.44, -10.2, 0, 1.7, 1.67, 2.04]
];
const deerBody = (start, frontRings) => ({
  spines: [{ paint: 'body', sides: 8, girth: 4, open: 'start', start, end: [1.1, -10.7], rings: [...frontRings, ...DEER_REAR_RINGS] }, DEER_TAIL]
});
// The front leg's top ring is hidden in the shoulder, so it is only for hits and a point closes the leg
const DEER_LEGS = {
  legF: {
    spines: [{ paint: 'leg', sides: 5, girth: 3, drawn: [1, 2, 3, 4, 5], mirrored: true, flatEnd: true, start: [11, 0], end: [-6.5, 0.2], rings: [
      [10, -0.2, 90, 0.9, 1.6, 1.4], [6.6, -0.1, 90, 1.4, 1.9, 1.7], [3, -0.1, 90, 1.15, 1.35, 1.2], [-0.4, 0.1, 90, 0.72, 0.75, 0.75],
      [-4.6, 0, 90, 0.5, 0.55, 0.5], [-6.5, 0.2, 90, QUADRUPED_FOOT_R.deer, 0.75, 0.95]] }]
  },
  legB: {
    spines: [{ paint: 'leg', sides: 5, girth: 3, open: 'start', mirrored: true, flatEnd: true, start: [11.6, 0.4], end: [-6.5, -0.7], rings: [
      [10.6, 0.3, 90, 0.9, 2, 2.2], [7, 0.2, 90, 1.5, 2.9, 2.9], [3, 0, 90, 1.25, 1.75, 1.8], [-0.6, -1.7, 90, 0.65, 0.85, 0.8],
      [-4.6, -1, 90, 0.5, 0.55, 0.5], [-6.5, -0.7, 90, QUADRUPED_FOOT_R.deer, 0.75, 0.95]] }]
  }
};
// A tine's only ring sits on a beam point, so it always touches the beam
const DEER_BEAM = [[0.7, 4, 3.2], [0.85, 4.7, 3.1, 0.68, 0.7], [2, 7.5, 1.7, 0.57, 0.59], [3.4, 9.7, 0.3, 0.55, 0.57], [4.1, 10.9, 1.6, 0.5, 0.52],
  [4.3, 11.5, 3.6, 0.4, 0.4], [3.7, 12.1, 6.3]];
const deerTine = (beamPoint, tip, r) => {
  const [x, y, z] = DEER_BEAM[beamPoint];
  return { paint: 'antler', sides: 3, open: 'start', path: [[x, y - 0.5, z], [x, y, z, r, r], tip] };
};
// Rings 1 and 3 barely bend the muzzle, so they only place its paint and hits. Ring 7 shortens the neck's first hit capsule, so
// its round end stays off the face
const DEER_HEAD_DRAWN = [0, 2, 4, 5, 6, 8, 9];
const DEER_EAR = { paint: 'ear', sides: 4, open: 'end', cup: -0.45, facing: [0.55, 0, 0.83] };
const COYOTE = {
  joints: { head: [0, 2, 8.5], legF: [2.2, -1.5, 6.5], legB: [2.2, -1.5, -6.5] },
  body: {
    spines: [
      { paint: 'body', sides: 6, open: 'start', drawn: [0, 3, 6, 8], start: [4.4, 8], end: [0.8, -9.6], rings: [
        [4.1, 7.6, 42, 2.1, 1.85, 2.4], [3.6, 7.2, 40, 2.5, 2.2, 2.9], [2.3, 5.8, 32, 3, 2.7, 4], [0.9, 3.9, 16, 3.4, 3.1, 4.3], [0, 0.5, 0, 3.5, 3.2, 3.6],
        [0.2, -3.5, 0, 3.1, 2.9, 2.5], [0.2, -6.4, 0, 3.1, 3, 2.5], [0.4, -8.4, 0, 2.3, 2.5, 2.4], [0.7, -9.3, 0, 1.2, 1.4, 1.4]] },
      { paint: 'tail', sides: 4, open: 'start', drawn: [0, 2], start: [2, -8], end: [-6.4, -15], rings: [
        [1.5, -9, 40, 0.85, 0.8, 0.8], [0.2, -10.6, 50, 1.3, 1.2, 1.2], [-2.2, -12.6, 52, 1.65, 1.5, 1.5], [-4.8, -14.2, 60, 1.15, 1, 1.05]] }]
  },
  head: {
    spines: [{ paint: 'head', sides: 6, open: 'end', drawn: [0, 3, 4, 6, 8], skullRings: 6, start: [3.4, 9], end: [-0.6, -3.6], rings: [
      [3.5, 8.7, 4, 0.65, 0.6, 0.65], [3.6, 7.8, 5, 0.95, 0.85, 0.95], [3.8, 6.4, 8, 1.2, 1.05, 1.2], [4.4, 5, 14, 1.85, 1.45, 1.55],
      [4.6, 3.6, 14, 2.15, 1.75, 1.8], [4.1, 1.8, 30, 2.3, 1.75, 2.2], [2.9, 0, 40, 2.4, 2, 2.65], [1.8, -1.1, 42, 2.4, 2.1, 2.75],
      [0.2, -2.6, 36, 2.5, 2.2, 2.9]] }],
    limbs: [{ paint: 'ear', sides: 3, open: 'end', path: [[2.1, 9.3, 2.9], [1.65, 7, 3.1, 0.95, 0.42], [1.35, 5.8, 3.2, 1.05, 0.6], [1.2, 5, 3.2]] }]
  },
  legF: {
    spines: [{ paint: 'leg', sides: 4, drawn: [1, 5, 7], start: [7, 0], end: [-5, 0.3], rings: [
      [6.4, 0, 90, 0.8, 1.2, 1.2], [4.4, 0, 90, 1.15, 1.7, 1.7], [2.2, 0, 90, 1, 1.2, 1.2], [0.2, 0, 90, 0.75, 0.85, 0.85],
      [-1.6, 0, 90, 0.62, 0.7, 0.7], [-3.6, 0, 90, 0.55, 0.62, 0.62], [-4.3, 0.3, 90, 0.8, 0.8, 1.2], [-5, 0.3, 90, QUADRUPED_FOOT_R.coyote, 0.9, 1.5]] }]
  },
  legB: {
    spines: [{ paint: 'leg', sides: 4, drawn: [1, 4, 7], start: [7.4, 0], end: [-5, 0.3], rings: [
      [6.8, 0, 90, 0.8, 1.6, 1.6], [4.6, 0.1, 90, 1.3, 2.2, 2.2], [2.4, 0.4, 90, 1.1, 1.6, 1.7], [0.6, -0.4, 90, 0.75, 0.95, 1],
      [-0.9, -1.2, 90, 0.6, 0.75, 0.7], [-3.4, -0.3, 90, 0.55, 0.62, 0.62], [-4.3, 0.2, 90, 0.8, 0.8, 1.2],
      [-5, 0.3, 90, QUADRUPED_FOOT_R.coyote, 0.9, 1.5]] }]
  }
};
export const QUADRUPED_SHAPE = {
  // The head carries the upper neck and the body the lower. They share one ring at the seam, and each runs on just inside the other
  deer: {
    male: {
      ...DEER_LEGS,
      joints: { head: [0, 4.5, 10.4], legF: [2.5, -2, 6], legB: [2.6, -2, -7] },
      body: deerBody([8.5, 11.6], [
        [5.43, 11.07, 22.9, 2.3, 2.74, 2.53],
        [4.38, 10.46, 27.3, 2.75, 3.4, 3.13],
        [1.71, 8.63, 29.8, 3.35, 4.89, 4.16, [0.64, 1, 0.74]],
        [0.23, 6.4, 26.4, 4.1, 5.6, 5.17, [0.66, 1, 0.82]],
        [-0.05, 2.8, 16.9, 4.35, 5.49, 5.49, [0.7, 1, 0.84]]
      ]),
      head: {
        spines: [{ paint: 'head', sides: 8, girth: 4, open: 'end', drawn: DEER_HEAD_DRAWN, skullRings: 7, start: [1.65, 7.7], end: [-2.5, -1.8], rings: [
          [1.61, 7.6, -26, 0.62, 0.57, 0.78],
          [1.91, 6.86, -26, 0.85, 0.76, 0.93, [0.62, 1, 0.7]],
          [2.29, 5.95, -26, 1, 0.92, 1.13, [0.6, 1, 0.74]],
          [2.58, 5.08, -26, 1.32, 1.35, 1.65, [0.66, 1, 0.8]],
          [3.34, 4.19, -26, 1.85, 1.4, 2.6, [0.86, 0.97, 0.82]],
          [3.42, 2.67, -3.7, 1.95, 1.94, 2.67, [0.8, 1, 0.74]],
          [2.35, 1.6, 19.2, 2.1, 2.44, 2.44],
          [1.53, 1.05, 22.6, 2.3, 2.73, 2.73],
          [-0.12, 0.06, 27.3, 2.75, 3.4, 3.13],
          [-1.49, -0.91, 26.2, 2.85, 3.94, 3.64]
        ] }],
        limbs: [{ ...DEER_EAR, path: [[4.6, 7.4, 0.2], [3.7, 6.7, 0.35, 0.8, 0.5], [2.5, 5.7, 0.8, 1.15, 0.6], [0.8, 3.7, 1.3, 0.8, 0.6], [0.5, 3.3, 1.3]] }]
      },
      antlers: {
        limbs: [
          { paint: 'antler', sides: 3, open: 'start', path: DEER_BEAM },
          deerTine(2, [1.7, 9.6, 3.1], 0.36), deerTine(3, [3.7, 13.9, -1], 0.42), deerTine(4, [4.2, 15, 1.7], 0.42), deerTine(5, [4.4, 14.5, 4.4], 0.36)]
      }
    },
    female: {
      ...DEER_LEGS,
      joints: { head: [0, 6, 8.9], legF: [2.35, -2, 6], legB: [2.6, -2, -7] },
      body: deerBody([10, 9.7], [
        [7.23, 9.4, 33.7, 1.45, 1.89, 1.89],
        [6, 8.85, 35.4, 1.75, 2.33, 2.33],
        [3.01, 7.58, 35.3, 2.4, 3.6, 3.32, [0.64, 1, 0.74]],
        [1.15, 6, 29.6, 3.65, 4.66, 4.66, [0.64, 1, 0.82]],
        [0.25, 2.7, 17, 4.2, 5.12, 5.12, [0.7, 1, 0.84]]
      ]),
      head: {
        spines: [{ paint: 'head', sides: 8, girth: 4, open: 'end', drawn: DEER_HEAD_DRAWN, skullRings: 7, start: [2.35, 8.1], end: [-2, -1.5], rings: [
          [2.39, 8.04, -25, 0.55, 0.55, 0.75],
          [2.66, 7.34, -25, 0.74, 0.78, 0.95, [0.62, 1, 0.7]],
          [3.21, 6.08, -25, 0.92, 1.08, 1.32, [0.6, 1, 0.74]],
          [3.71, 4.88, -25, 1.22, 1.49, 1.82, [0.66, 1, 0.8]],
          [4.45, 3.8, -25, 1.58, 1.42, 2.43, [0.86, 0.97, 0.8]],
          [4.41, 2.59, -6.9, 1.6, 1.76, 2.42, [0.8, 1, 0.74]],
          [3.15, 1.53, 29.3, 1.45, 1.89, 1.89],
          [2.03, 0.97, 31.9, 1.55, 2.03, 2.03],
          [0, -0.05, 35.4, 1.75, 2.33, 2.33],
          [-1.25, -0.63, 35.6, 1.85, 2.71, 2.71]
        ] }],
        limbs: [{ ...DEER_EAR, path: [[3.9, 8.6, 0.8], [3.1, 7.8, 0.9, 0.85, 0.5], [2, 6.7, 1.2, 1.2, 0.6], [0.6, 4.6, 1.6, 0.8, 0.55], [0.4, 4.2, 1.6]] }]
      }
    }
  },
  coyote: { male: COYOTE, female: COYOTE }
};
// Paint over the coat, which takes each animal's own colour. `saddle` is how dark the back gets, `legPale`, `innerLegPale`, `rumpPale`
// and `tailPale` are shares of `pale`, and `tailTip` and `hoof` are [darkness, v where it starts]. `shadeAt`, `saddleAt` and `bellyAt`
// are body rings, `eye` is [head ring, u, half size in u, half size in v], and a null iris leaves a coyote's eye all dark. In `face`,
// `greyTo`, `band` and `throat` are the head rings each one fades between, and `pad` and `chinTo` are the rings the nose and chin reach
const DEER_LOOK = {
  pale: 0xe9dfcd, saddle: 0.22, bellyTo: 0.2, rumpPale: 0.9, legPale: 0, innerLegPale: 0.75, tailPale: 0.95, tailTip: [0, 1],
  shadeAt: [3.6, 6.6], saddleAt: [1.5, 4], bellyAt: [3.4, 4.2],
  face: { grey: 0x6a5c4d, greyShare: 0.8, jawPale: 0.35, eyePale: 0.3, greyTo: [2.5, 6], pad: 0.5, band: [0.75, 1.3], chinTo: 2.4, throat: [5.3, 7.3] },
  hoof: [0.8, 0.94], earInner: 0xd9c4ae, antler: 0xb99a70
};
const COYOTE_LOOK = {
  pale: 0xdccfb8, saddle: 0.45, bellyTo: 0.5, rumpPale: 0, legPale: 0.35, innerLegPale: 0, tailPale: 0.4, tailTip: [0.75, 0.7],
  shadeAt: [3.7, 6.4], saddleAt: [1.5, 4], bellyAt: [3, 4],
  muzzle: { paleRing: 2.4, paleTo: 0.6, noseRing: 0.3 }, eye: [3.45, 0.19, 0.036, 0.02], iris: 0x8a6420,
  hoof: [0.6, 0.97], earInner: 0xcdb596
};
export const QUADRUPED_LOOK = {
  deer: { male: { ...DEER_LOOK, eye: [4, 0.2, 0.022, 0.042] }, female: { ...DEER_LOOK, eye: [4, 0.2, 0.024, 0.044], face: { ...DEER_LOOK.face, grey: 0x7c6957, greyShare: 0.7, greyTo: [1.6, 4.6] } } },
  coyote: { male: COYOTE_LOOK, female: COYOTE_LOOK }
};

export const PLANT_GRID = 3;
// Arena units, with colours from Tinyverse's shader values read as sRGB
export const PLANT_LOOK = {
  halfWidth: 4, height: 11,
  base: [0.18, 0.32, 0.10], top: [0.40, 0.65, 0.22],
  sway: 1.6, swayRate: 1.5,
  scale: 0.5                    // size against Tinyverse's
};

export const FOOD_BOX_KINDS = { food: true, grocery: true };
export const FOOD_BOX_SIZE = 0.35;
export const FOOD_BOX_REACH = 1.1;
export const FOOD_BOX_HEIGHT = 2.5;
export const FOOD_BOX_SLOTS = 4;
export const FOOD_BOX_OUTDOOR_CHANCE = 0.25;

export const INDOOR_CELL = 0.25;

export const CURB_PIECE = 2;
export const CURB_KINDS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'road',
  'primary_link', 'secondary_link', 'tertiary_link']);

export const MARK_KINDS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified',
  'road', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
export const MARK_MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link',
  'primary_link', 'secondary_link']);
export const MARK_MIN_WIDTH = 5.5;
export const MARK_W = 0.12;
export const MARK_DASH = 3, MARK_GAP = 6;
export const MARK_Y = LAYER_Y.road + 0.004;
export const MARK_JUNCTION_CLEAR = 0.3;
export const MARK_WHITE = 0xe6e4dc, MARK_YELLOW = 0xd6ac34;
export const LANE_W = 3.4;

export const PARKING_KINDS = new Set(['secondary', 'tertiary', 'residential', 'unclassified', 'road']);
export const PARK_MIN_HALF = 3.4;
export const PARK_GAP = 1.6;
export const PARK_CURB_GAP = 0.2;
export const PARK_P = 0.1375;             // chance that a parking space is taken
export const PARK_TRUCK_SHARE = 0.2;      // share of the parked vehicles that are 2-door trucks
export const PARK_CLEAR = 8;
export const PARKED_COLORS = [0x1c1f24, 0xe4e4e2, 0x9ea3a8, 0x5a5f66, 0x7a1f1f, 0x1f3a6b, 0x2f4a3a, 0xb8a98a, 0x3a3f46, 0xc9c9c4];

export const LAMP_SPACING = 30;
export const LAMP_H = 5.4;
export const LAMP_ARM = 1.3;
export const LAMP_CURB_IN = 0.45;
export const LAMP_NEAR = 12;
export const LAMP_DOOR_CLEAR = 2.5;
export const LAMP_POLE_R = 0.15;
export const LAMP_ROAD_REACH = 12;
export const LAMP_REACH = 10;
export const LAMP_MAP_CELL = 1;
export const LAMP_GAIN = 2.2;

export const COVER_CELL = 8;

export const OCC_TILE_BITS = 7;
export const OCC_TILE_MASK = (1 << OCC_TILE_BITS) - 1;
export const OCC_TILE_WORDS = (1 << (2 * OCC_TILE_BITS)) >>> 5;

export const SPAWN_CLEAR = 1.5;

export const STREET_STEP = 2;

const YELLOWSTONE_COYOTES = 275;
const YELLOWSTONE_DEER = 1875;

class WorldConfig {
  constructor(scale = 20) {
    this.BASE = {
      worldWidth: 850,
      worldHeight: 600,
    };
    this.initialDeer = 400;
    this.initialCoyotes = Math.round(this.initialDeer * YELLOWSTONE_COYOTES / YELLOWSTONE_DEER);
    this.initialPlants = 9000;
    this.probSpawnPlant = 0.03;
    this.groundY = 5;
    this.applySize(scale, 3000);
  }

  applySize(scale, people) {
    const B = this.BASE;
    this.scale = scale;
    this.people = people;
    this.worldWidth = Math.trunc(B.worldWidth * scale);
    this.worldHeight = Math.trunc(B.worldHeight * scale);
  }
}

export const CONFIG = new WorldConfig();
export const DEFAULT_SEED = '03132024';
export const WILD_FLOAT_DEPTH = 5 * NPC_UNIT;

export const COAST_SEA = 30;
export const COAST_LAND = 70;
export const COAST_WOBBLE = 20;
export const OCEAN_REACH = 2000;

export const CABIN_SCALE = 1.75;
export const CABIN_M = NPC_UNIT * PLAYER_HS;

export const CAT_HEAD_TOP = 0.3;
export const CAT_SCALE = CAT_HEAD_TOP / 12.5;
export const CAT_SEAT = { x: 0.3, y: 0.45, z: 0 };
export const CAT_DOOR = 1;
export const CAT_RUN_FROM = 25;
export const CAT_WALK_WITHIN = 4;
export const CAT_RUN_SPEED = 11;
export const CAT_BOARD_SPEED = 2.2;
export const CAT_JUMP_TIME = 0.55;
export const CAT_BOARD_TIMEOUT = 8;
export const CAT_HEAD_FWD = 9 * CAT_SCALE;
export const CAT_PET_STEP_SPEED = 0.6;
export const CAT_PET_SETTLED = 0.01;
export const CAT_PET_TURN_RATE = 8;
export const CAT_RADIUS = 0.15;
export const CAT_BODY_H = 0.35;

export const TPP_BACK = 70 * NPC_UNIT * PLAYER_HS;
export const TPP_UP = 18 * NPC_UNIT * PLAYER_HS;

// Angles in radians and distances as shares of the world's half diagonal
export const GLOBAL_VIEW = {
  // Near is far enough out for depth precision across the whole world
  fov: 40, near: 2, yaw: 0.6, elev: 0.55, minElev: 0.05, maxElev: 1.5,
  distShare: 1.9, minShare: 0.005, maxShare: 5,
  // Radians per pointer pixel, and the wheel's exponent per deltaY pixel
  drag: 0.005, zoom: 0.001
};

export const PLAYER_JOG_ANIM = 0.5;

// The static casters have their own map so moving animals do not force a redraw of the whole city
export const STATIC_SHADOW_LAYER = 6;
export const SHADOW_FOLLOW_STEP = 20;
const SHADOW_SUN_STEP_DEG = 0.5;
const SHADOW_ANIMAL_HZ = 15;
const SHADOW_ANIMAL_DIST = 60;
export const SUN_DIST = 300;                // movers' map, box centre to light, inside SHADOW_DEPTH
export const SHADOWS_ENABLED = true;

export const WILD_LOOK = {
  grid: 512,
  peakPerHalf: 520 / 1277.5,    // Tinyworld's 520 m peak over a 1277.5 m half width
  oceanFloor: -0.25,
  erosion: { dropsPerCell: 0.8, radius: 2, inertia: 0.05, capacity: 4, minCapacity: 0.01,
             erode: 0.3, deposit: 0.3, evaporate: 0.01, gravity: 4, lifetime: 30 },
  shadowSoftness: 8,
  // More directions give truer low-sun shadows but a slower bake and n x n more half floats each
  horizon: { directions: 64, near: 2, bias: 1, openSky: -10, sunPath: { stepDays: 5, stepMinutes: 10, lowSunDeg: 2 } },
  ao: { radius: 6, strength: 0.012, min: 0.45 },
  biome: { treeline: 0.42, snowline: 0.55, beach: 4 },
  trees: { max: 30000, candidatesPerCell: 1.2, minSize: 9, maxSize: 18, scattered: 0.01 },
  // The least and the spread of the mottling, and the sky light left at a tree's foot
  treeShade: { mottle: [0.75, 0.5], foot: 0.45 },
  sunMatchDeg: [10, 8],         // a directional light this close to the sun (fade from the first to the second) gets the hill shadow
  colors: {
    grass: [0.36, 0.50, 0.20], dry: [0.56, 0.55, 0.31], forest: [0.15, 0.28, 0.11], sand: [0.78, 0.71, 0.52],
    seabed: [0.45, 0.42, 0.32], rock: [0.42, 0.39, 0.36], snow: [0.95, 0.96, 1.0],
    trunk: [0.25, 0.17, 0.10], needlesDark: [0.09, 0.20, 0.08], needlesLight: [0.19, 0.31, 0.11]
  },
  water: {
    shallow: [0.22, 0.72, 0.70], deep: [0.03, 0.17, 0.34], foam: [0.92, 0.92, 0.92],
    tintPerMetre: 0.05,
    alpha: [0.35, 0.94], alphaPerMetre: 0.15,
    foamDepth: 1.2,
    waves: [[0.8, 0.6, 0.12, 1.1, 0.5], [-0.5, 0.85, 0.21, 1.5, 0.35], [0.3, -0.95, 0.43, 2.1, 0.2], [-0.9, -0.4, 0.9, 2.8, 0.1]],
    waveSlope: 0.25,
    waveAlias: [0.6, 1.2],
    minFacing: 0.1,
    skyReflect: 0.8,
    roughness: 0.06, clearcoatRoughness: 0.04
  }
};

// Map sizes are texels a side and shrink to the GPU's limit, where 8192 costs about 512 MB and 4096 about 128 MB
const SHADOW_STATIC_HEIGHT_M = 600;   // metres above and below a static map's centre its casters may sit
export const SHADOW_BY_LEVEL = {
  low: { maps: false, hillSoftness: WILD_LOOK.shadowSoftness },
  high: {
    maps: true, hillSoftness: WILD_LOOK.shadowSoftness, boxHalf: SHADOW_BOX_HALF, nearMapMax: SHADOW_MAP_MAX,
    moverMapMax: SHADOW_MAP_MAX, worldMapMax: 0, staticHeightM: SHADOW_STATIC_HEIGHT_M, softness: SHADOW_SOFTNESS,
    // Caps on redraws, by sun turn and by animals nearer than moverDist
    sunStepDeg: SHADOW_SUN_STEP_DEG, moverHz: SHADOW_ANIMAL_HZ, moverDist: SHADOW_ANIMAL_DIST
  },
  ultra: {
    maps: true, hillSoftness: 2 * WILD_LOOK.shadowSoftness, boxHalf: SHADOW_BOX_HALF, nearMapMax: SHADOW_MAP_MAX,
    moverMapMax: SHADOW_MAP_MAX, worldMapMax: 8192, staticHeightM: SHADOW_STATIC_HEIGHT_M, softness: 1,
    sunStepDeg: SHADOW_SUN_STEP_DEG, moverHz: SHADOW_ANIMAL_HZ, moverDist: SHADOW_ANIMAL_DIST
  }
};

// A null far reaches the loaded world's far corners plus farMargin
export const VIEW_BY_LEVEL = {
  low: { far: LOW_CAMERA_FAR, haze: true },
  high: { far: HIGH_CAMERA_FAR, haze: true },
  ultra: { far: null, farMargin: 200, haze: false }
};

export const MIX_BLEND = 250;
export const MIX_RING_MIN = 300;
export const MIX_RING_MAX = 1500;
export const MIX_PARK_SHARE = 0.25;
export const MIX_HABITAT = { forest: 2, wood: 2, scrub: 1.5, wetland: 1.5, meadow: 1.25 };
export const MIX_SINK = 0.6;

export const BLOB_DIST = 40;
export const BLOB_MAX = 2048;
export const BLOB_OPACITY = 0.42;
export const BLOB_FULL_SUN = 0.84;
export const BLOB_LIFT = 0.04;
export const BLOB_SPREAD = 1.25;

// Lengths in metres
export const DETAIL = {
  on: { ultra: true, high: true, low: true },
  prelit: {
    base: 0.62, baseH: 2.2,
    eaves: 0.86, eavesH: 0.7,
    corner: 0.6, cornerW: 1.1
  },
  facade: {
    frameW: 0.1, frame: 0.6,
    sillH: 0.12, sillOut: 0.06, sill: 1.22,
    ledgeH: 0.18, ledge: 0.84,
    grimeH: 5, grime: 0.82,
    streak: 0.14, streakL: 0.9
  },
  ground: {
    texels: 256,
    tile: [4, 23],
    fade: [35, 110],
    natural: 0.55, road: 0.4, path: 0.35,
    greenK: 6
  },
  blobFloor: 0.55,
  people: { rings: 1, atlas: 2 }
};

// currentColor lets a lit button invert its icon, and an item icon may also be plain emoji text
export const ICON_STYLE = {
  buttonPx: 24,
  firePx: 26,
  slotPx: 18,
  slotColor: 'rgba(232, 228, 220, 0.85)'
};
const iconSvg = body => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + body + '</svg>';
const ICON_GUN = '<rect x="2" y="7.2" width="20" height="4.6" rx="0.9"/>' +
  '<rect x="2.7" y="6.1" width="1.5" height="1.3"/><rect x="19.6" y="6.1" width="1.4" height="1.3"/>' +
  '<path opacity="0.75" d="M4.8 11.8 H16.4 L15.8 13.4 H12.6 Q12.6 16.4 10.2 16.4 L10.9 15.1 Q11.4 14.9 11.4 13.4 H9.3 L8.0 20.2 Q7.8 21.3 6.9 21.3 H4.1 Q3.2 21.3 3.4 20.2 L4.6 13.4 Z"/>';
const ICON_ARROW = (x, down) => down
  ? `<path d="M${x} 3 V12 M${x - 2.2} 9.8 L${x} 12 L${x + 2.2} 9.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  : `<path d="M${x} 12 V3 M${x - 2.2} 5.2 L${x} 3 L${x + 2.2} 5.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
const ICON_GUN_DOWN = top => `<g opacity="0.6" transform="translate(21 ${top}) rotate(90) scale(0.82)">${ICON_GUN}</g>`;
const ICON_POUCH = y => `<rect x="9" y="${y - 2.2}" width="9.6" height="2" rx="0.7"/>` +
  `<path d="M9.6 ${y} H17.8 L16.7 21 Q16.4 22.6 14.9 22.6 H12.5 Q11 22.6 10.7 21 Z"/>`;
export const ICONS = {
  aim: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
    '<circle cx="12" cy="12" r="7"/><path d="M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6"/>' +
    '<circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/></svg>',
  holster: iconSvg(ICON_GUN_DOWN(1.2) + ICON_POUCH(13.5) + ICON_ARROW(20.8, true)),
  draw: iconSvg(ICON_GUN_DOWN(-1.6) + ICON_POUCH(16.2) + ICON_ARROW(20.8, false)),
  door: iconSvg('<path fill-rule="evenodd" d="M3.5 21.5 V11.2 L9.2 3.5 H19.3 Q20.5 3.5 20.5 4.7 V21.5 Z M6.4 11 L10.3 5.9 H18.1 V11 Z M14 13.4 H18 V15 H14 Z"/>'),
  fire: iconSvg('<path opacity="0.55" d="M12 1 L13.9 7.4 L19.8 4.2 L16.6 10.1 L23 12 L16.6 13.9 L19.8 19.8 L13.9 16.6 L12 23 L10.1 16.6 L4.2 19.8 L7.4 13.9 L1 12 L7.4 10.1 L4.2 4.2 L10.1 7.4 Z"/>' +
    '<path d="M12 5.5 L13.3 9.6 L17 7.6 L15 11 L18.5 12 L15 13 L17 16.4 L13.3 14.4 L12 18.5 L10.7 14.4 L7 16.4 L9 13 L5.5 12 L9 11 L7 7.6 L10.7 9.6 Z"/>'),
  gun: iconSvg(ICON_GUN),
  plant: iconSvg('<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M12 22 V9"/>' +
    '<path opacity="0.8" d="M12 14 Q5 15 3.5 8.5 Q10.5 7.8 12 14 Z"/><path opacity="0.8" d="M12 11.5 Q19 12.5 20.5 6 Q13.5 5.3 12 11.5 Z"/>' +
    '<path d="M12 9.5 Q9 5 12 1.5 Q15 5 12 9.5 Z"/>'),
  water: iconSvg('<rect x="9.6" y="1.5" width="4.8" height="2.4" rx="0.6"/>' +
    '<path opacity="0.4" d="M10.2 4.4 H13.8 V6 Q17 7.4 17 10.6 V11 H7 V10.6 Q7 7.4 10.2 6 Z"/>' +
    '<path d="M7 14.6 H17 V20.6 Q17 22.5 15.1 22.5 H8.9 Q7 22.5 7 20.6 Z"/><rect x="7" y="11.4" width="10" height="2.8" opacity="0.6"/>'),
  box: iconSvg('<path opacity="0.55" d="M2.5 7.5 L12 3 L21.5 7.5 L12 12 Z"/><path opacity="0.85" d="M2.5 7.5 L12 12 V22 L2.5 17.5 Z"/>' +
    '<path opacity="0.4" d="M21.5 7.5 L12 12 V22 L21.5 17.5 Z"/><path d="M6.6 5.55 L16.1 10.05 L17.6 9.35 L8.1 4.85 Z M16.1 10.05 V15.8 L17.6 15.1 V9.35 Z"/>'),
  meat: iconSvg('<path opacity="0.55" d="M14.8 15.4 L19.2 19.8 A2 2 0 1 1 21.4 22.4 A2 2 0 1 1 18.4 20.6 L14 16.2 Z"/>' +
    '<path d="M15.8 13.4 C17.5 9.5 15.6 3.2 9.8 2.6 C4.6 2.1 1.6 6.8 2.8 11.2 C4 15.6 10 17.6 15.8 13.4 Z"/>'),
  bandage: iconSvg('<g transform="rotate(-45 12 12)"><rect opacity="0.5" x="1" y="7.5" width="22" height="9" rx="4.5"/>' +
    '<path fill-rule="evenodd" d="M8 7.5 H16 V16.5 H8 Z M9.3 10 a0.7 0.7 0 1 0 1.4 0 a0.7 0.7 0 1 0 -1.4 0 M13.3 10 a0.7 0.7 0 1 0 1.4 0 a0.7 0.7 0 1 0 -1.4 0 M11.3 12 a0.7 0.7 0 1 0 1.4 0 a0.7 0.7 0 1 0 -1.4 0 M9.3 14 a0.7 0.7 0 1 0 1.4 0 a0.7 0.7 0 1 0 -1.4 0 M13.3 14 a0.7 0.7 0 1 0 1.4 0 a0.7 0.7 0 1 0 -1.4 0"/></g>'),
  harvest: iconSvg('<rect opacity="0.55" x="8.6" y="0.6" width="6.8" height="2.6" rx="0.8"/>' +
    '<path d="M7.4 4.2 Q7.4 2.9 8.7 2.9 H15.3 Q16.6 2.9 16.6 4.2 V10.6 Q16.6 12 15.2 12 H8.8 Q7.4 12 7.4 10.6 Z"/>' +
    '<g fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M8.6 10.8 L6.4 18.6"/>' +
    '<path d="M11.1 11.2 L10.5 21"/><path d="M13.6 11.2 L14.4 20.6"/><path d="M15.9 10.6 L18.2 17.4"/><path d="M7.9 6.4 L3.4 11.6"/></g>')
};

// In the car jump is the handbrake, and in flight jump climbs and run descends
export const KEY_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  run: ['ShiftLeft', 'ShiftRight'],
  view: ['KeyV']
};

export const SURVIVOR_CONFIG = {
  maxHealth: 100,
  needs: {
    foodPerS: 100 / (20 * 60),    // fed to starving in 20 min
    waterPerS: 100 / (10 * 60),   // watered to parched in 10 min
    drinkPerS: 10,
    sprintCost: 2,
    starvingPerS: 0.5,
    parchedPerS: 1
  },
  reach: { radius: PLAYER_RADIUS + 0.45, height: 1.5 },   // contact with animals, plants and crates, metres
  squatS: 1,
  punch: { reachM: 1.1, coneCos: 0.5 },   // reach in metres, and the cosine of the cone's half angle
  fall: { safeM: 3, damagePerM: 10 },                    // harmless to safeM, then damagePerM, so about 13 m is lethal
  plantShare: 0.01,
  meatDeerShare: 0.1,
  flash: { minDamage: 0.5, maxOpacity: 0.3, fullAtDamage: 20, fadeS: 0.9 },
  bodyEmptyShare: 0.3,
  // A full magazine plus spareMags in reserve
  startGun: { item: 'glock', spareMags: 2 },
  // `ground` items stay where they were dropped for pickup, and others are gone
  inventory: {
    keys: ['Digit1', 'Digit2', 'Digit3'],
    menuKeys: { use: 'Digit1', drop: 'Digit2', close: 'Digit3' },
    items: {
      crate: { icon: ICONS.box, label: 'Box', action: 'open' },
      water: { icon: ICONS.water, label: 'Bottled water', action: 'drink', water: 25, loot: 45, ground: true },
      plant: { icon: ICONS.plant, label: 'Plant', action: 'eat', loot: 45, get food() { return playerPlantFood(PLANT_MAX_HEALTH); } },
      meat: { icon: ICONS.meat, label: 'Meat', action: 'eat', loot: 10, get food() { return SPECIES.deer.health * SURVIVOR_CONFIG.meatDeerShare; } },
      bandage: { icon: ICONS.bandage, label: 'Bandage', action: 'treat', cures: ['brokenBone'], loot: 10 },
      glock: { icon: ICONS.gun, label: 'Glock 19', action: 'equip', weapon: 'glock19', loot: 2, ground: true }
    }
  },
  // A hit of at least sureDamageShare of maxHealth always injures, and a smaller one by chanceBelowSure
  injuries: {
    brokenBone: { icon: '\u{1F9B4}', label: 'Broken bone', ...BROKEN_BONE, noRun: true }
  },
  craft: {
    key: 'Digit4',
    recipes: [
      { uses: ['plant', 'plant'], makes: 'bandage' }
    ]
  },
  causes: {
    fall: 'Fell to your death',
    coyote: 'Killed by a coyote',
    starving: 'Starved',
    parched: 'Died of thirst',
    human: 'Shot by a person',  // armed people without brains (RULE_PEOPLE) are the only living people who hurt the player
    zombie: 'Killed by a zombie',
    turned: 'Turned into a zombie'
  }
};

export function playerPlantFood(bites) { return bites * PLANT_MAX_HEALTH * PLANT_BITE_NUTRITION * SURVIVOR_CONFIG.plantShare; }

export const BAR_STEPS = 40;
export const BAR_RELEASE_TICKS = 180;
export const ARROW_STEPS = 32;
export const BAR_ABOVE = 0.18;
export const BAR_COLORS = ['#e74c3c', '#e67e22', '#3498db', '#9b59b6'];
export const BAR_ICONS = ['\u2764\uFE0F', '\uD83C\uDF7D\uFE0F', '\uD83D\uDCA7', '\uD83D\uDC9E'];
export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export const FAR_STAT_MAX = 12000;
export const FAR_PANEL_SCALE = 0.25;
export const FAR_PAGE_PX = 512;
export const FAR_CELL_GUTTER = 2;
export const BAR_TEXT_WIDTHS_MAX = 4096;
export const FAR_REDRAW_MAX = 48;
export const BAR_PX = 0.8 / 192;
export const BAR_CANVAS_W = 272, BAR_CANVAS_H = 96;
export const BAR_ROW_H = 20;
export const BAR_TEXT_FONT = 15;
export const BAR_ROW_GAP = 8;
export const BAR_SPRITE_CANVAS_H = BAR_CANVAS_H + BAR_ROW_H;
export const BAR_W_M = BAR_CANVAS_W * BAR_PX;
export const BAR_H_M = BAR_SPRITE_CANVAS_H * BAR_PX;
export const LOBE_RADIUS = 0.35;   // far view's lobe balls, in brain units
export const LOBE_COLS = [0x00e5ff, 0xaaff00];

// Lengths are brain units of BRAIN_SCALE metres
export const BRAIN_SCALE = 0.165;
export const BRAIN_HALF_H = 1.45;
export const BRAIN_ABOVE = 0.06;
export const BRAIN_DIM = 0.3;   // a still far lobe ball's brightness
export const BRAIN_IN_GROUPS = [4, 4, 4, 4, 3];

// The start cards' photos, taken on the intro's near sidewalk. Lengths in metres, angles in radians
export const MODE_PORTRAIT = {
  x: 0, z: -5.6,
  fov: 30,              // degrees, narrow so the face is not stretched
  brainFacing: 0.9,     // turned so both lobes and the stem show
  decisions: 2,         // made just before the photo, so enough neurons are lit to see at card size
  spikeAgeS: 0.12,      // how long ago the last one was
  // `viewM` is the height the photo spans, and `aboveHeadM` the room over the head inside it
  shots: {
    observer: { viewM: 1.35, aboveHeadM: 0.57, facing: 0.35 },
    apocalypse: { viewM: 1.4, aboveHeadM: 0.16, facing: 0.4 },
    zombies: { viewM: 1.4, aboveHeadM: 0.16, facing: 0 }
  }
};

// The player cards' figures, on a plain backdrop. One fixed frame for every body, so a taller person looks taller
export const PLAYER_FIGURE = { viewM: 2.4, underFeetM: 0.1, facing: 0.35, backdrop: 0x6f7f88 };

// Comp is the body composition row
export const VITALS_MODES = {
  off: { on: false, panel: false, comp: false },
  neural: { on: true, panel: false, comp: false },
  stats: { on: true, panel: true, comp: false },
  comp: { on: true, panel: true, comp: true }
};
// Nobody has a brain in Zombies or Apocalypse, which play as Survivor, so its labels leave Neural out
export const VITALS_CYCLES = {
  observer: { start: 'neural', labels: { off: 'Off', neural: 'Neural', stats: 'Neural+Stats', comp: 'Neural+Stats+Comp' } },
  survivor: { start: 'off', labels: { off: 'Off', stats: 'Stats', comp: 'Stats+Comp' } }
};
export const BRAIN_GROUP_COLS = [0xe67e22, 0x3498db, 0xe74c3c, 0x9b59b6, 0x2ecc71];
export const BRAIN_OUT_COL = 0x00ff88;
export const BRAIN_AXON_COLS = { excites: 0x50a0ff, inhibits: 0xff5050 };   // by the sign of the synapse's weight
// Points are shares of the half sizes, x right, y up, z forward. A drawing choice only, the network has no such regions
export const BRAIN_LAYOUT = {
  halfWidth: 1.20, dome: 1.25, base: 0.75, halfLength: 1.60,   // brain units
  frontTaper: 0.10,                  // share the front end narrows by, and the back end widens by
  centerY: -0.10,                    // the middle height of cerebrum and stem, which stands over the head
  inputs: { anchor: [0, 0.02, -0.92], spread: 0.55 },   // occipital
  lobes: [                                              // cortex regions of lobes A and B, in that order
    { anchor: [0, 0.30, 0.85], spread: 0.65 },          // prefrontal
    { anchor: [0, 0.85, -0.25], spread: 0.55 }          // parietal
  ],
  cortex: [0.85, 1], fissure: 0.12,
  stem: { top: [0, -1.25, -0.18], bottom: [0, -1.90, -0.30], ring: 0.17, levels: 2 },   // outputs, in rings down the brainstem
  tries: 12                          // spots tried per neuron, the roomiest kept
};
// MAT's cell bodies and fibers are about 4 times thicker here, since a whole brain is under a metre long
export const BRAIN_CELL = { radius: [0.07, 0.10], stretch: [0.1, 0.55], detail: 1 };   // detail 0 is 20 triangles, 1 is 80, 2 is 180
export const BRAIN_DENDRITE = { inputsPerTrunk: 3, trunk: 0.20, twig: 0.16, trunkRadius: 0.032, twigRadius: 0.018, spread: 0.3 };
// Lifting an axon's middle by `wrap` toward `depth` (1 is the surface) arches it along the brain's outline
export const BRAIN_AXON = { pieces: 7, bend: 0.16, wrap: 0.85, depth: [0.55, 1], startRadius: 0.022, endRadius: 0.009 };
// A person decides about once a second, so one decision's wave ends before the next
export const BRAIN_SPIKE = { speed: 5, tail: 0.3, cellFadeS: 0.3, layerDelayS: [0, 0.3, 0.45, 0.75] };
// rimAlpha keeps resting glass visible against a bright sky, and backFade thins it at the brain's far side
export const BRAIN_LIGHT = { restAlpha: 0.2, rimAlpha: 0.6, backFade: 0.8, whiten: 0.75, minCoverage: 0.35, edgeStart: 0.55 };
export const BRAIN_BUILDS_PER_TICK = 1;   // new brains built per sim tick, so meeting a crowd does not stall a frame

export const STICK_RADIUS = 55;
export const FLICK_RADIUS = 10;
export const TAP_GAP_MS = 300;

// A tap during another touch sends no click, so buttons act on their own pointerup
export const TAP_SLOP = 12;
export const TAP_SWALLOW_MS = 600;
export const TAP_BUTTONS = '#fly, #car, #gear, #settings button';
export const HOLD_SAFE = '#fly, #car, #use, .pedal, #aim, #draw, #climb button, #gear';

export const CAR_SCALE = 0.75;
// The player's vehicle, a 2-door truck. TRUCK_SHAPE draws it, and the parked trucks, from these sizes
export const CAR_LEN = 5 * CAR_SCALE;
export const CAR_WID = 1.92 * CAR_SCALE;
export const CAR_TOP = 1.76 * CAR_SCALE;
export const CAR_WHEELBASE = 3.05 * CAR_SCALE;
export const CAR_TRACK = 1.62 * CAR_SCALE;
export const CAR_WHEEL_R = 0.37 * CAR_SCALE;
export const CAR_R = CAR_WID / 2;
export const CAR_CIRCLES = [-1, -1 / 3, 1 / 3, 1].map(k => k * (CAR_LEN / 2 - CAR_R));   // evenly spaced from bumper to bumper
export const CAR_STEP_UP = 0.25;
export const CAR_SUBSTEP = 0.25;    // under CAR_R, so a fast car cannot skip a fence
export const CAR_ACCEL_MAX = 4.5;
export const CAR_POWER = 60;      // W/kg, a = P / v
export const CAR_BRAKE = 9.0;
export const CAR_HANDBRAKE = 6.0;
export const CAR_REV_MAX = 6.0;
export const CAR_REV_ACCEL = 3.0;
export const CAR_ROLL = 0.15;
export const CAR_ENGINE_BRK = 0.35;
// About a 700 kg kei car plus the driver
export const CAR_MASS_KG = 700;      // curb kg (Suzuki Kei 710, Cappuccino 700 to 725)
export const CAR_MAX_HEALTH = 100;
export const CAR_HEALTH_PER_J = 0.0015;   // placeholder, not measured
const AIR_DENSITY = 1.225;
const CAR_CD = 0.35;
const CAR_FRONTAL_FILL = 0.83;
const CAR_CDA = CAR_CD * CAR_FRONTAL_FILL * CAR_WID * CAR_TOP;
export const carDragPerM = massKg => 0.5 * AIR_DENSITY * CAR_CDA / massKg;
export const CAR_GRIP = 8.8;
// The body may turn faster than the tyres bend its path, and past maxSlideDeg the slide scrubs off so it cannot spin out
export const CAR_DRIFT = { yawGrip: 14, grip: 3.2, handbrakeGrip: 1.4, maxSlideDeg: 40 };
export const CAR_STEER_MAX = 0.6;
export const CAR_STEER_FALL = 12;
export const CAR_STEER_RATE = 2.5;
export const CAR_G = 9.81;
// Every fall is simulated at any distance, but only this many people are drawn from their body at once
export const HUMAN_RAG_DRAWN = 16;
export const HUMAN_RAG_ROWS = HUMAN_RAG_DRAWN + 1;
export const RAGDOLL_G = CAR_G;
export const RAGDOLL_DAMP = 0.98;
export const RAGDOLL_ITERS = 4;
export const RAGDOLL_FRICTION = 0.4;
export const RAGDOLL_STATIC_MS = 0.1;
export const PLAYER_RAGDOLL_ANCHOR_PER_S = 1.5;   // share per second of drift taken back, for the player's ragdoll only
export const RAGDOLL_MAX_DV = 4;             // m/s
export const RAGDOLL_TOP_SHARE = 1;
export const RAGDOLL_BASE_SHARE = 0.3;
export const RAGDOLL_SOFT_DEG = 25;
export const RAGDOLL_NEUTRAL_K = 6;
export const RAGDOLL_NEUTRAL_DAMPING = 0.8;
export const RAGDOLL_ARM_SWING = 0.6;
export const RAGDOLL_LEG_SWING = 0.3;
export const RAGDOLL_SWING_SPREAD = 0.4;
// A bullet gives all its momentum to the particle it hits. People after de Leva's segment masses, box rigs are estimates
export const RAGDOLL_MASS_SHARES = {
  human: [0.15, 0.2, 0.069, 0.0385, 0.0385, 0.0215, 0.0215, 0.014, 0.014, 0.0885, 0.0885, 0.0925, 0.0925, 0.0355, 0.0355],
  box: [0.25, 0.3, 0.15, 0.04, 0.04, 0.04, 0.04, 0.035, 0.035, 0.035, 0.035]
};
export const FALL_SETTLE_MS = 0.05;
export const FALL_SETTLE_S = 0.5;
export const CAR_GLANCE = 0.7;
export const CAR_ALIGN = 0.3;
export const CAR_REACH = 3.55 * CAR_SCALE;
export const CAM_DIST = 7.2 * CAR_SCALE;
export const CAM_PIVOT = 1.7 * CAR_SCALE;
export const CAM_PITCH = -0.2;   // radians, where the view settles in the car and on foot
export const CAM_FOLLOW = 5;
export const CAM_LOOK_HOLD = 1500;   // ms after the last look before the view turns by itself, in the car and on foot
export const CAM_SETTLE_RATE = 2;   // share of the way back per second, easing out
export const FOOT_CAM_TURN_RATE = 1.2;   // rad/s the 3rd person view turns while moving straight sideways

// [right, ahead] of the middle, in full-size metres. The two doors, then past the front and back
export const CAR_DOOR_SPOTS = [[-1.66, 0.34], [1.66, 0.34], [0, 3.25], [0, -3.25]];
export const CAR_TRANSIT = { walkMaxS: 1.5, slideS: 0.5, seat: [-0.3, 0.05], headroomM: 0.1 };
export const CABIN_CAR_GAP = 1.5;
export const CABIN_CAR_WALKWAY = 1.2;

export const WEAPONS = {
  glock19: {
    magazine: 15,
    reserve: 30,
    shotS: 0.1,
    reloadS: 1.5,
    bulletKg: 0.00804,    // 124 gr 9x19 mm
    diameterM: 0.00901,
    muzzleMS: 350,        // about 1150 ft/s from a 4 in barrel
    cd: 0.3,              // placeholder for a subsonic round nose
    flightS: 3
  }
};
export const BULLET_G = CAR_G;
// 1/m, 0.5 x air density x Cd x area / mass
export const bulletDragPerM = w => 0.5 * AIR_DENSITY * w.cd * Math.PI * (w.diameterM / 2) ** 2 / w.bulletKg;
export const BULLET_MAX = 64;               // the oldest is dropped past this
export const BULLET_GROUND_STEP_M = 0.5;
export const BULLET_DOWN_HIT_M = 0.35;
// Share of full health
export const HIT_DAMAGE = { head: 1, body: 1 / 3, limb: 1 / 5 };
// Shares of body height and rig units, and a shot at head height past the head misses
// Animals are hit on their drawn shape, and only the leg below limbBelow is a limb
export const HIT_ZONES = {
  human: { limbBelow: 0.53, headAbove: 0.864, headR: 1.8, torsoR: 3.75 },
  deer: { limbBelow: 0.5 },
  coyote: { limbBelow: 0.45 }
};
export const BULLET_AIM_M = 300;
export const TRACER_M = 1.5;
export const TRACER_COLOR = 0xffe9a0;
export const OBSERVER_WEAPON = { item: 'glock', reserve: Infinity };
export const CHEAT_GUN = { item: 'glock', reserve: Infinity };
export const HIT_POSE_ROOM = 12;           // rig units a leap or kick can carry a part past its standing reach
// Radians, and gripAt is the grip's height up the rig
export const GUN_POSE = {
  arm: -1, holdShoulder: -0.4, holdElbow: -0.9, gripAt: 0.44, gripInward: 0.15,
  aimS: 0.2,      // seconds to raise or lower the gun fully
  zoom: 1.6,
  twoHand: { gun: 0.3, support: 0.6 }
};
export const GUN_WAIST = { side: 0.3, up: 0.5, back: 2.35 };
// Solved so the hand meets the grip behind the back and the arm never passes through the torso
export const GUN_DRAW = { drawS: 0.7, grabAt: 0.45, reach: { shoulder: -0.5, elbow: 1.8, abduct: 0.35, turn: -1.65 } };
// Keys are solved so the hand meets the belt, then the magazine well. The shader draws the same keys (gunReloadPose)
export const GUN_RELOAD = {
  gun: [
    [0, GUN_POSE.holdShoulder, GUN_POSE.holdElbow, 0],
    [0.15, -0.175, -1.8, 0.48],
    [0.85, -0.175, -1.8, 0.48],
    [1, GUN_POSE.holdShoulder, GUN_POSE.holdElbow, 0]
  ],
  support: [
    [0, 0.5, -1.6, 0.75, 0],
    [0.25, 0.5, -1.6, 0.75, 1],
    [0.35, 0.5, -1.6, 0.75, 1],
    [0.55, -0.3, -1.2, 0.75, 1],
    [0.7, -0.3, -1.5, 0.75, 1],
    [0.8, -0.3, -1.5, 0.75, 1],
    [1, -0.3, -1.5, 0.75, 0]
  ],
  magAt: [0.35, 0.7],
  view: [
    [0, 0, 0, 0, 0, 0],
    [0.15, -0.07, 0.05, 0.05, 0.45, 0.55],
    [0.85, -0.07, 0.05, 0.05, 0.45, 0.55],
    [1, 0, 0, 0, 0, 0]
  ],
  viewMagFromM: 0.3
};
// Metres in camera space with -z ahead, aimed so the sights sit on the crosshair
export const GUN_VIEW = { hold: [0.17, -0.17, -0.38], aim: [0, -0.084, -0.32], holdPitch: -0.12, drawFrom: [0.25, -0.5, -0.3] };
export const GUN_RECOIL = { kick: 0.06, recoverS: 0.12, backM: 0.03 };
// Metres, with the origin at the grip's centre, the barrel along +z and the right side at -x
export const GUN_MODEL = {
  slideColor: 0x2e3136, frameColor: 0x1c1d1f, panelColor: 0x26282b, steelColor: 0x6f7276, darkColor: 0x0b0b0c, dotColor: 0xe8e4dc,
  // [w, h, d, x, y, z, rake], and the magazine seats in the grip
  grip: [0.028, 0.095, 0.045, 0, 0, 0, 0.35],
  slide: [0.026, 0.032, 0.187, 0, 0.062, 0.053, 0],
  frame: [0.024, 0.018, 0.165, 0, 0.037, 0.0475, 0],
  // The sights line up with GUN_VIEW.aim
  frontSight: [0.0035, 0.006, 0.004, 0, 0.081, 0.138, 0],
  rearSights: [[0.005, 0.006, 0.005, 0.0042, 0.081, -0.032, 0], [0.005, 0.006, 0.005, -0.0042, 0.081, -0.032, 0]],
  guard: [[0.03, 0.084], [0.007, 0.08], [0.0005, 0.066], [0.0005, 0.02]],   // [y, z] down the front and back to the grip
  trigger: [[0.031, 0.046], [0.018, 0.045], [0.008, 0.052]]
};
export const GUN_MAG = { size: [0.022, 0.1, 0.03], base: [0.026, 0.009, 0.049] };
export const AIM_BUTTON_GAP_PX = 12;
export const GUN_BUTTON_FACE = {
  ringPx: 32, ringStrokePx: 2.5, ringColor: '#e8e4dc',
  ringSteps: 60,
  loadingAlpha: 0.3,
  ammoFontPx: 9, ammoTopPx: 1
};

// 'Game' leaves the clock or weather as it is
export const TIMES = ['Game', 'Dawn', 'Morning', 'Noon', 'Afternoon', 'Sunset', 'Night'];
export const FALLBACK_HOURS = {
  Dawn: 6, Morning: 9, Noon: 12, Afternoon: 15, Sunset: 18.5, Night: 0
};
// The Morning chip's hour
export const GAME_START_HOUR = FALLBACK_HOURS.Morning;
export const GAME_START_SKY = 'Clear';

export const SKIES = {
  Game: null,
  Clear: { label: 'Clear', kind: 'clear', cloud: 0 },
  Cloudy: { label: 'Partly cloudy', kind: 'cloudy', cloud: 45 },
  Overcast: { label: 'Overcast', kind: 'cloudy', cloud: 100 },
  Fog: { label: 'Fog', kind: 'fog', cloud: 100 },
  Rain: { label: 'Rain', kind: 'rain', cloud: 90 },
  Snow: { label: 'Snow', kind: 'snow', cloud: 85 },
  Storm: { label: 'Thunderstorm', kind: 'storm', cloud: 100 }
};
export const DEBUG_PROBE_LAYER = 7;
export const DEBUG_PROBE_PX = 64;

export const SWIM_DEPTH = EYE_HEIGHT + 0.2;
export const SWIM_FLOAT = 0.22;
export const SWIM_SPEED = 0.45;
export const SWIM_JUMP = 0.5;
export const SWIM_DRAG = 4;

export const NPC_DRINK_SECONDS = 10;
export const NPC_TICK_SLACK = 0.004;

// Null colours are Tinyworld's, so the day matches it and the dusk is the game's own
export const SKY = [
  [-12, 0x05070f, 0x2a3a5c, 0.00],
  [-6, 0x101a2e, 0x46587c, 0.00],
  [-2, 0x34405e, 0xc27a52, 0.04],
  [0, 0x6e6b74, 0xff8c46, 0.22],
  [4, 0x98979f, 0xffb271, 0.53],
  [12, null, null, 0.84],
  [30, null, null, 1.00]
];

export const SKY_DIST = 1500;
export const SKY_FAR_FRACTION = 0.9;
export const SKY_BODY_DEG = 1.6;
export const SKY_TEX = 128;

export const SKY_FADE_S = 5;
export const RAIN_SPAN = 44;
export const RAIN_HEIGHT = 26;
export const RAIN_FPS_IDLE = 30;
export const RAIN_FADE_S = 5;
export const RAIN_TIME_WRAP = 600;     // keeps shader float time small
export const ROOF_MAP_N = 128;
export const ROOF_MAP_SIZE = 56;
export const ROOF_MAP_SNAP = 4;

export const RAIN_BY_CODE = {
  51: 0.25, 53: 0.4, 55: 0.55, 56: 0.3, 57: 0.5,
  61: 0.4, 63: 0.65, 65: 1, 66: 0.45, 67: 0.8,
  80: 0.45, 81: 0.7, 82: 1, 95: 0.85, 96: 0.9, 99: 1
};

export const PICKS = [
  ['New York', 'New York, NY'],
  ['Union Square', 'Union Square, San Francisco, CA'],
  ['The Loop', 'Millennium Park, Chicago, IL'],
  ['Ohio University', '1 Park Place, Athens, OH']
];
// The Custom city page's Random map button picks its address from these
export const RANDOM_CITIES = [
  'New York, NY', 'Los Angeles, CA', 'Chicago, IL', 'Houston, TX', 'Phoenix, AZ',
  'Philadelphia, PA', 'San Antonio, TX', 'San Diego, CA', 'Dallas, TX', 'Austin, TX',
  'San Jose, CA', 'Fort Worth, TX', 'Jacksonville, FL', 'Columbus, OH', 'Charlotte, NC',
  'Indianapolis, IN', 'San Francisco, CA', 'Seattle, WA', 'Denver, CO', 'Washington, DC',
  'Boston, MA', 'Nashville, TN', 'Detroit, MI', 'Oklahoma City, OK', 'Portland, OR',
  'Las Vegas, NV', 'Memphis, TN', 'Louisville, KY', 'Baltimore, MD', 'Milwaukee, WI',
  'Albuquerque, NM', 'Tucson, AZ', 'Fresno, CA', 'Sacramento, CA', 'Kansas City, MO',
  'Atlanta, GA', 'Omaha, NE', 'Colorado Springs, CO', 'Raleigh, NC', 'Miami, FL',
  'Minneapolis, MN', 'Tampa, FL', 'New Orleans, LA', 'Cleveland, OH', 'Pittsburgh, PA',
  'Cincinnati, OH', 'St. Louis, MO', 'Orlando, FL', 'Salt Lake City, UT', 'Honolulu, HI'
];

// Playback only, so nothing here may change what a creature does, its update rate or its precision
export const SOUND = {
  onAtLoad: false,
  volume: 0.8,
  compressor: { thresholdDb: -12, kneeDb: 6, ratio: 4, attackS: 0.003, releaseS: 0.25 },
  noiseS: 2,
  curveMinStepMs: 1,
  // Takes of each sound rendered at load and played in turn, so repeats still vary
  readyVersions: { footstepWalk: 12, gunshot: 12, carStart: 2, carShutdown: 2 },
  voices: { high: 16, low: 8 },    // past this the quietest is stolen
  panning: { high: 'HRTF', low: 'equalpower' },
  distance: { model: 'inverse', refM: 1, rolloff: 1, maxM: 1000 },
  cullGain: 0.03,
  stealFadeS: 0.01,
  randomSeed: 1,                   // audio has its own generator so it never draws from the sim's Math.random
  footstep: { model: 'footstepWalk', massRangeKg: [10, 150], gainAtMinMass: 0.5, gainAtMaxMass: 1.0, outputGain: 1.0125, releaseS: 0.03 },
  // A larger refM than SOUND.distance.refM carries gunshots to about 330 m, against 33 m for other sounds
  gun: { model: 'gunshot', outputGain: 1.0, releaseS: 0.05, refM: 10 },
  car: {
    startModel: 'carStart', idleModel: 'carIdle', shutdownModel: 'carShutdown',
    outputGain: 0.4,
    drivingGain: 1 / 6,
    gasRiseS: 3,
    gasFallS: 1.5,
    gasSmoothS: 0.2,
    startToIdleFadeS: 0.3,
    idleToShutdownFadeS: 0.12,
    lateIdleFadeS: 0.3,
    releaseS: 0.05,
    lostAfterS: 0.5
  }
};