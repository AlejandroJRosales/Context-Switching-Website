// Shared tunables and the constants derived from them. The brain's own are in 7a-ml.js

export const MAP_SIZE_SCALES = Array.from({ length: 10 }, (_, i) => 20 + 10 * i);
export const WORLD_SIZES = {
  small: { mapSize: 4, people: 500 },
  medium: { mapSize: 5, people: 1000 },
  large: { mapSize: 6, people: 2000 }
};
export const CITY_LADDER = [500, 350, 200];
export const DEFAULT_LEVELS = 3;
export const METERS_PER_LVL = 3.2;
export const SMALL_BUILDING_M2 = 40;   // footprints under this may match SMALL_BUILDINGS
export const SMALL_BUILDING_LEVELS = 1;   // floors when no height is mapped
export const HEAD_CLEAR = 0.15;
export const PLAYER_HEIGHT = 1.753;   // 5'9", feet to crown
export const EYE_HEIGHT = PLAYER_HEIGHT - HEAD_CLEAR;
export const PLAYER_RADIUS = 0.35;
// Real speeds in m/s, where a jog is also how an animal flees a threat that is not yet close
const REAL_GAIT_MS = {
  human: { walk: 1.4, jog: 3, run: 6.5 },
  deer: { walk: 1.3, jog: 4.5, run: 15.6 },
  coyote: { walk: 1.3, jog: 3.5, run: 17.9 },
  cat: { walk: 0.7, jog: 2.2, run: 13.4 },
  alien: { walk: 2, jog: 4.5, run: 9 }   // made up
};
// Tune speeds here, where 1 is the real speed. The human row moves the player too
const GAIT_SCALE = {
  human: { walk: 1, jog: 1, run: 1.5 },
  deer: { walk: 1, jog: 1, run: 1 },
  coyote: { walk: 1, jog: 1, run: 1 },
  cat: { walk: 1, jog: 1, run: 1 },
  alien: { walk: 2, jog: 2, run: 2 }
};
export const GAIT_MS = Object.fromEntries(Object.entries(REAL_GAIT_MS).map(([kind, real]) =>
  [kind, Object.fromEntries(Object.entries(real).map(([gait, ms]) => [gait, ms * GAIT_SCALE[kind][gait]]))]));
export const WALK_SPEED = GAIT_MS.human.walk;
export const JOG_SPEED = GAIT_MS.human.jog;   // at full stick, with less stick slowing smoothly down to nothing
export const RUN_SPEED = GAIT_MS.human.run;
export const JUMP_SPEED = 7.0;
export const CROUCH_SPEED = 0.7;
export const FOOT_TURN_RATE = 10;    // rad/s
export const LOOK_PITCH_MAX = Math.PI / 2 - 0.01;
export const MOUSE_LOOK_RATE = 0.0022, TOUCH_LOOK_RATE = 0.005;   // radians a pixel
export const FLY_SPEED = 20;
export const CROUCH_RATE = 3.0;     // m/s
export const DOWN_VIEW = { eyeM: 0.3, rate: 3.0 };   // metres above the feet, and m/s
export const GRAVITY = 22.0;
export const GRID_CELL = 24;
export const NEAR_WALL_CELL = 2;   // metres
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
export const FEATURES_VERSION = 5;     // bump when featuresFrom changes shape, to drop stale caches
export const OVERPASS_TIMEOUT_MS = 50000;
export const OVERPASS_QUERY_TIMEOUT = 45;
export const OVERPASS_HEDGE_MS = 15000;     // past this the next mirror is asked too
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
export const ELEV_STEP = 5;       // metres
export const ELEV_FLAT_M = 0.02;    // most a ground square may bend and still count as flat, and layers sink up to half of it
export const ELEV_MARGIN = 100;
// Ground this steep above both its sides is taken as an error in the height tiles
export const SPIKE_SLOPE = 0.67;       // about 34 degrees, near the steepest that loose soil holds
export const SPIKE_HALF_WIDTH_M = 30;  // wider features can be real hills, so they stay
export const SPIKE_FILL_M = 0.002;     // the fill has settled once no node moves more than this
export const SPIKE_FILL_SWEEPS = 1000;
export const STEP_UP = 0.45;    // metres, climbed without a jump
export const GROUND_SNAP = 0.5;

export const LAYER_BIAS = { area: 2, water: 3, mark: 1, crossing: 2 };

// Metres over the measured ground. Grass is at 0, so tune the street and the sidewalk against it.
// A deck is a road over water, and a crossing is a path over a road
export const LAYER_Y = { road: -0.12, area: 0.010, water: 0.018, deck: 0.032, path: 0.07 };
export const CROSSING_Y = LAYER_Y.road + 0.008;
export const LAYER_TUCK_M = 0.4;      // the lower layer runs on this far under the higher one, so a slanting view finds no gap
export const CURB_FOOT_M = 0.05;      // how far a curb goes below the layer it stands on
export const CURB_RAMP_M = 0.3;       // over which feet and wheels climb a curb, so the view does not jump
export const CURB_TOLERANCE_M = 0.02; // most a curb may cut a corner of the true edge

export const ROAD_WIDTH = {
  motorway: 14, trunk: 13, primary: 12, secondary: 10, tertiary: 9,
  motorway_link: 7, trunk_link: 7, primary_link: 6.5, secondary_link: 6, tertiary_link: 6,
  residential: 7, unclassified: 6.5, living_street: 6, service: 4.5, road: 6.5,
  pedestrian: 6, track: 3.5, footway: 2, path: 1.8, cycleway: 2.2, steps: 1.6, bridleway: 2
};
export function roadWidth(road) { return road.width ?? ROAD_WIDTH[road.kind]; }
export const BEND_STEP = Math.PI / 12;   // one straight edge per this much turn
export const PATH_KINDS = new Set(['pedestrian', 'track', 'footway', 'path', 'cycleway', 'steps', 'bridleway']);
export const ROAD_COLOR = 0x3f4247;
export const PATH_COLOR = 0x8c8578;

export const WATER_AREA_KINDS = new Set(['water', 'basin', 'reservoir']);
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

// Set `built` to true to bring a kind back, both drawn and solid
export const BARRIER = {
  wall: { h: 2.0, t: 0.36, color: 0xb5ad9f, blocksSight: true, built: false },
  city_wall: { h: 4.0, t: 0.80, color: 0xb5ad9f, blocksSight: true, built: false },
  retaining_wall: { h: 1.4, t: 0.50, color: 0xb5ad9f, blocksSight: true, built: false },
  fence: { h: 1.7, t: 0.10, color: 0x8a8272, blocksSight: false, built: false },
  hedge: { h: 1.6, t: 0.80, color: 0x44653a, blocksSight: false, built: false }
};

export const WALL_MATERIAL_COLOR = {
  brick: 0xd9a58a, red_brick: 0xd39177, brick_block: 0xd9a58a,
  concrete: 0xdedcd6, cement_block: 0xd8d4cb, stone: 0xd8d1c2, sandstone: 0xe3c9a3,
  limestone: 0xe6e0cd, marble: 0xf0ece6, granite: 0xc8c5c2,
  glass: 0xbcd6e6, mirror: 0xc8dce8, metal: 0xcfd4d9, steel: 0xc7ccd2,
  wood: 0xd0a878, timber_framing: 0xdcc39c, plaster: 0xeae4d8, stucco: 0xe6dccb,
  plastic: 0xdedad0, tiles: 0xd9c3ae, vinyl_siding: 0xe4e0d5, asbestos: 0xdad7cf
};
// For buildings the map gives no colour, repeated to weight the pick. Tans and stucco after GTA V's streets
export const CITY_WALL_COLORS = [
  0xc2ae88, 0xb8a98c, 0xb8a98c, 0xa9a49a, 0xa9a49a, 0xcac2b2, 0xcac2b2, 0xa5705a, 0x8a5a48
];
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
export const AREA_KEYS = ['leisure', 'landuse', 'natural', 'amenity'];   // first match wins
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
export const LOAD_STEPS_SHOWN = 3;

export const LOW_PIXEL_RATIO = 1.5;
// The context outlives a later High pick, so 'low-power' here would stay in force
export const POWER_PREFERENCE = 'default';
export const LOW_RENDER_FPS = 60;
export const FOG_DENSITY = 0.00035;
// Shares of the far plane, ending at it so nothing pops there
export const FOG_EDGE = [0.75, 1.0];
export const HIGH_CAMERA_FAR = 2000, LOW_CAMERA_FAR = 600;
// Near sits inside PLAYER_RADIUS, and 0.1 would starve the ground layers of depth precision
export const CAMERA_FOV = 72, CAMERA_NEAR = 0.25;
export const LOW_NPC_LOD_DIST = 70;
export const LOW_FAR_STAT_DIST = 120;
export const HIGH_RAY_TARGET_TICKS = 2, LOW_RAY_TARGET_TICKS = 4;
export const HIGH_MORE_INFO_TICKS = 60, LOW_MORE_INFO_TICKS = 120;
export const LOW_WATER_FPS = 15;
export const MSAA_SAMPLES_WANTED = 4;
// RGBA8 halves the bytes per sample, and without tone mapping the image is the same
export const MSAA_HALF_FLOAT = false;
export const GRAPHICS_KEY = 'graphics';
export const GRAPHICS_LEVELS = ['low', 'high', 'ultra'];
export const PERF_PROBE_PARAM = 'perf';
export const PERF_PROBE_WINDOW = 300;
export const DEBUG_COPY_FEEDBACK_MS = 1500;

// One row per sun altitude in degrees, blended between rows. Hexes are display colours and powers are linear,
// where a white wall square to a power of 1 shows white. Day is a clear summer sky, night follows GTA V, sunset follows Red Dead 2
// `high` is overhead, `haze` is the horizon and the fog, `glow` is the sky around the sun
// `fill` lights shade from above and `bounce` from below
export const SKY_SCHEMES = [
  { deg: -12, high: '#1f4a69', haze: '#38506a', glow: '#38506a', sun: '#2a3a5c', sunPower: 0,
    fill: '#a9c4ee', bounce: '#5a6070', fillPower: 0.25 },
  { deg: -5, high: '#4a6a94', haze: '#7a6178', glow: '#b26c5b', sun: '#c27a52', sunPower: 0,
    fill: '#b4acd0', bounce: '#7a6470', fillPower: 0.33 },
  { deg: 0, high: '#728eb6', haze: '#b98a78', glow: '#f0a868', sun: '#ff8c46', sunPower: 0.7,
    fill: '#d2aea4', bounce: '#94705c', fillPower: 0.45 },
  { deg: 3, high: '#a9b4bd', haze: '#d9b48a', glow: '#ffefcc', sun: '#ffac58', sunPower: 1.9,
    fill: '#d2b8a0', bounce: '#a8825c', fillPower: 0.5 },
  // Winter mornings sit near here, so the sunset has to be gone by now
  { deg: 8, high: '#6492c6', haze: '#ccd4de', glow: '#f3e8da', sun: '#fff0dc', sunPower: 1.8,
    fill: '#b8c6dc', bounce: '#918c84', fillPower: 0.42 },
  { deg: 32, high: '#4a80c2', haze: '#c6d4e4', glow: '#ebeae6', sun: '#fff8ee', sunPower: 1.6,
    fill: '#b8c8de', bounce: '#94908a', fillPower: 0.42 }
];
export const DAY_SCHEME = SKY_SCHEMES[SKY_SCHEMES.length - 1];
export const SUN_POWER_MAX = Math.max(...SKY_SCHEMES.map(s => s.sunPower));
// What the sky blends toward under full cloud or fog. Low sun fog is Red Dead 2's dusk
export const WEATHER_SCHEMES = {
  overcast: [{ deg: 0, high: '#4c5058', haze: '#6b6a6a' }, { deg: 12, high: '#8f979f', haze: '#b0b0ae' }],
  fog: [{ deg: 0, high: '#383632', haze: '#625c57' }, { deg: 12, high: '#989391', haze: '#a9a5a4' }]
};
export const WEATHER_BLEND = { overcast: 0.85, fog: 0.9 };
// `horizon` shapes the climb from haze to high, and `glow` is how tightly the glow hugs the sun
export const SKY_GRADIENT = { horizon: 0.55, glow: 14 };
// Lengths are in cloud heights, the distance from the ground straight up to the layer
export const CLOUDS = {
  tiles: [3.2, 1.3],      // one repeat of the noise map, for the cloud shapes and for their detail
  detail: 0.35,           // share of the shape taken from the detail
  drift: [0.011, 0.004],  // a second, east and south
  sparse: 0.72, full: 0.24,   // noise level where cloud begins, as the weather's cloud goes from 0 to 100
  edge: 0.13,             // how far past that level a cloud turns solid
  deep: 0.42,             // and where it is at its darkest
  sunlit: 0.6,            // how far lit cloud goes from the haze to the sun's colour
  shade: 0.78,            // brightness of the darkest cloud against the haze
  curve: 0.12,            // keeps clouds from shrinking to nothing at the horizon
  horizon: [0.02, 0.2]    // heights of view between which they fade in, above the haze
};
// The sun's disc is whiter than its light, or it shows as a dark orange dot against its own glow
export const SUN_DISC_WHITE = 0.75;
// Applied to every lit surface, in linear units. Light above `knee` rolls off toward white instead of clipping
export const COLOR_GRADE = { saturation: 0.88, knee: 0.45 };
export const MOON_DISC_COLOR = '#e6e9ee';
export const MOON_MAX = 0.9;
const SHADOW_BOX_HALF = 120;   // ~190 m ahead, ~6 cm per texel at 4096
export const SHADOW_AHEAD = 70;
// Metres from the box's centre. Trees past it cast no shadow, or pines on far ridges drop lone sharp shadows on flat ground
export const TREE_SHADOW_DIST = 2 * SHADOW_BOX_HALF;
export const SHADOW_EDGE_FADE = 0.15;
const SHADOW_MAP_MAX = 4096;
export const SHADOW_DEPTH = 800;             // metres along the light
export const SHADOW_BIAS_M = 0.25;           // metres
export const BUILDING_CHUNK_M = 150;
export const GROUND_CELL_M = 150;
export const TERRAIN_CELL_M = 300;
const SHADOW_SOFTNESS = 2.5;   // texels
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

// Broadleaf lengths are in crown radii, and pine lengths are shares of the tree's height
export const TREE_MODELS = {
  broadleaf: {
    seeds: [11, 29],                   // one model per seed
    height: 3.84, trunkR: 0.11, trunkTopR: 0.06, forkY: 1.75,
    crown: { y: 2.69, halfH: 1.15 },
    limbs: 7, twigsPerLimb: 3,
    lobes: 11, lobeR: 0.46,            // the crown is this many rounded clumps
    cardsPerLobe: 10, cardHalf: 0.33,
    shadowCards: 30, shadowCardHalf: 0.3
  },
  pine: {
    seeds: [7],
    trunkR: 0.02, radius: 0.31, firstY: 0.23,
    whorls: 13, boughs: [9, 5],        // rows of boughs, and how many in the lowest and highest row
    droop: [0.5, 0.1],                // slope down at the foot and at the top
    boughWidth: 0.45, fold: 0.85,      // shares of a bough's length, where fold is how far its sides hang
    core: 0.45                         // the dark middle, as a share of the radius
  }
};
export const TREE_TEXTURES = {
  leafTexels: 256, leafCut: 0.42,
  farTexels: 256, farCut: 0.4,
  farViews: 4                          // heights a far tree is pictured from, level to straight above
};
// Trees nearer than `dist` get branches and leaves, at most `max` of each kind, and the rest are flat pictures
export const TREES_BY_LEVEL = {
  low: { dist: 30, max: 40 },
  high: { dist: 60, max: 200 },
  ultra: { dist: 100, max: 500 }
};
export const TREE_NEAR_STEP = 3;       // metres walked before the near trees are picked again
export const SIGN_FONT = '"Iowan Old Style", Palatino, Georgia, serif';

export const SHELL_CELL = 0.5;    // metres, where finer cells shrink the AMBIG band
export const SHELL_MAX_CELLS = 4_000_000;
export const SHELL_OUT = -1;
export const SHELL_AMBIG = -2;
export const SHELL_EPS = 1e-4;

export const NPC_TICK_S = 0.016;
export const DAY_S = 1200;
export const NPC_CITY_PEOPLE_WEIGHT = 3000;
export const NPC_WILD_PEOPLE_WEIGHT = 900;
export const NPC_DEER_POPULATION = 250;
// Scales starting plants and regrowth together, so regrowth does not refill a thinned world
const PLANT_SCALE = 0.5;
export const NPC_PLANT_POPULATION = Math.round(NPC_DEER_POPULATION * 30 * PLANT_SCALE);
export const DIET_WATER_SHARE = 0.3;
export const PLANT_REGROW_P = 0.06 * PLANT_SCALE;
export const PLANT_DRAW_MAX = 90000;   // plants past it live but are not drawn, so keep it above every starting count
export const PLANT_SPOT_TRIES = 30;
export const PLANT_SIGHT_CELL = 15;
export const NPC_CONTACT_CELL = 1.5;
export const RULE_THINK_TICKS = 20;
export const SCAN_SLACK_M = 2;   // more than any shove, fall or car moves a body in one tick, past the drift already counted
// The flee can start up to RULE_THINK_TICKS later, on the next think
export const NPC_REACT_S = 0.5;
export const RULE_SPRINT_DIST = 10;
export const RULE_SPRINT_ENERGY = 2;
export const NPC_SUBSTEP = 0.1;
export const GAIT_MAX_HZ = 4;
export const GAIT_GALLOP_SWING = 0.9;
export const GAIT_CADENCE_SCALE = 0.6;
export const RULE_EXPLORE_P = 0.0001;
export const NPC_ATTACK_COOLDOWN_S = 0.5;
export const NPC_ATTACK_DAMAGE_PER_S = 0.2;
export const NPC_BITE_COOLDOWN_S = 0.5;
export const NPC_HIT_NO_EAT_S = 2;
export const PLANT_MAX_HEALTH = 10;           // bites
export const PLANT_BITE_NUTRITION = 5;        // per point of the plant's max health
export const NPC_FIGHT_DAMAGE_PER_S = 24;
// A push over the hold knocks a body down, both scaled by fighting mass and condition
export const NPC_HIT_ACCEL_MS2 = 10;
export const NPC_HOLD_ACCEL_MS2 = 15;
export const NPC_DOWN_MIN_S = 1;
export const NPC_DOWN_S_PER_EXCESS = 1;
export const NPC_DOWN_MAX_S = 6;
export const NEED_FULL = 100;
// Health refills only while food and water are both this full, and costs both
export const REGEN_MIN_SHARE = 0.75;
export const REGEN_COST_SHARE = 0.5;
export const NPC_BUMP_CONTACT_S = 0.25;
export const BUMP_RESTITUTION = 0;
export const BUMP_SAFE_J = 400;
export const BUMP_HEALTH_PER_J = 0.02;
export const CORPSE_S = 60;
export const CORPSE_MAX = 256;
export const NPC_FALL_S = 0.35;
export const NPC_GETUP_S = 0.6;
export const NPC_FIGHT_HOLD_PAD_S = 0.1;
// Key `t` is a share of moveS, and `anchor` is the leg joint a box rig tips about
export const NPC_FIGHT_MOVES = {
  human: { moveS: 0.49, guardEaseS: 0.14, fists: true },   // just under NPC_ATTACK_COOLDOWN_S, so each attack starts a new punch. Their poses are in 1h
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
  },
  // It draws its head up and back, then drives it down with the jaws wide
  alien: {
    moveS: 0.9, anchor: null, keys: [
      { t: 0, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 },
      { t: 0.22, rise: -2, lunge: -7, pitch: -0.1, head: -0.4, front: -0.15, back: -0.15 },
      { t: 0.42, rise: -3, lunge: 12, pitch: 0.14, head: 0.5, front: 0.25, back: 0.25 },
      { t: 0.6, rise: -2, lunge: 10, pitch: 0.1, head: 0.3, front: 0.2, back: 0.2 },
      { t: 1, rise: 0, lunge: 0, pitch: 0, head: 0, front: 0, back: 0 }
    ]
  }
};

export const NIGHT_SUN_ALT_DEG = -6;
export const PREY_SIZE_STEP_KG = 1;
const COYOTE_LEAP_AT = 0.25;
export const NPC_POUNCES = {
  coyote: {
    moveS: 0.5, leapAt: COYOTE_LEAP_AT, leapOver: 1, cooldownS: 1.2, anchor: null, keys: [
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
export const REPRO_NEED_SHARE = 0.4;
// Times the base wait between young
const PEOPLE_GRACE = 3;
const WILDLIFE_GRACE = 3;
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
export const TURN_RATES = { human: HUMAN_TURN_RATE, alien: 2.4 };   // rad/s, and a kind left out turns at once
export const DEER_GREEN_SHARE = 0.8;
export const DEER_AREAS = new Set([
  'park', 'garden', 'grass', 'village_green', 'recreation_ground', 'golf_course',
  'forest', 'wood', 'meadow', 'farmland', 'cemetery', 'scrub', 'orchard', 'greenfield', 'wetland'
]);
export const NPC_UNIT = 0.045;    // metres per Arena unit
// The alien as sculpted, in metres over its feet, where the crown is the top of the skull without the horns
// The trunk is drawn out by addM between these two places along it
export const ALIEN_TORSO = { fromZ: 0.05, toZ: -0.45, addM: 0.75 };
export const ALIEN_STAND = { crownM: 3.61, centreM: 2.2, centreZ: -ALIEN_TORSO.addM / 2 };
export const NPC_RIG_TOP = { human: 38.55, deer: 34.5, coyote: 23, alien: ALIEN_STAND.crownM / NPC_UNIT };

export const NPC_VISION_M = [22.5, 90].map(m => m * 1.5);   // how far a founder sees, drawn evenly from this range
export const NPC_RADIUS = 0.3;      // under PLAYER_RADIUS so every doorway fits
export const NPC_COLLIDE_H = 1.35;     // under the lowest lintel
export const NPC_SPAWN_GAP = 8;
export const PLAYER_HS = PLAYER_HEIGHT / (NPC_RIG_TOP.human * NPC_UNIT);
const ALIEN_PER_HUMAN = 1.5;   // times the 5'9" man's height, with the rest in proportion
const ALIEN_HEIGHT_M = ALIEN_PER_HUMAN * PLAYER_HEIGHT;
const ALIEN_SCALE = ALIEN_HEIGHT_M / ALIEN_STAND.crownM;   // from metres as sculpted to metres in the world
export const NPC_SIZE = {
  human: { rig: NPC_RIG_TOP.human, male: [1.753, 0.0762], female: [1.613, 0.0711] },
  deer: { rig: 20, male: [0.97, 0.05], female: [0.86, 0.045] },
  coyote: { rig: 15, male: [0.61, 0.03], female: [0.58, 0.03] },
  alien: { rig: NPC_RIG_TOP.alien, male: [ALIEN_HEIGHT_M, 0.05], female: [ALIEN_HEIGHT_M, 0.05] }
};
export const NPC_SIZE_Z_MAX = 4;
export const NPC_SIZE_HERITABILITY = 0.8;
export const NPC_REF_BMI = { male: 24, female: 22 };

// Lean mass per height squared by Heath-Carter rating, fitted to US adults (CDC NHANES 2021 to 2023)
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
const ALIEN_KG = 800;   // estimated from a picture of it beside a truck, and apart from ALIEN_PER_HUMAN
export const NPC_REF_MASS_KG = {
  deer: { male: 70, female: 50 },
  coyote: { male: 15, female: 13 },
  alien: { male: ALIEN_KG, female: ALIEN_KG }
};

const walkUnits = type => GAIT_MS[type].walk / NPC_UNIT;   // Arena units per second
// How a calm rule animal spends its time. Without a row it goes for any need at once, however small
const DEER_WANDER = {
  needFrom: 5, needUntil: 0.5,   // it goes to eat or drink at the first, and stops at the second, out of NEED_FULL
  calmS: 10,                     // keeps going this long after the threat is out of sight
  legM: [60, 200],               // length of one straight walk
  turnRad: 0.6,                  // most it turns between walks with nothing in the way
  clearM: 3,                     // open ground a new direction needs ahead
  fleeKeepRad: 1.75              // a fleeing one holds its heading until it is this far off straight away from the threat
};
// With nothing to chase, this share of its walks end this far from the player, and the rest anywhere on the map
const ALIEN_ROAM = { share: 0.8, ringM: [40, 120] };
// Times a founder's, where toughness 4 takes 12 body shots
const ALIEN_GENES = { strength: 2, toughness: 4, vision: 5 };
// How a body bigger than NPC_RADIUS fights and fits, in metres and seconds
const ALIEN_BULK = {
  bodyR: 0.72 * ALIEN_SCALE,
  clearH: 3.1 * ALIEN_SCALE,                               // headroom it needs
  strike: { aheadM: (1.75 + ALIEN_TORSO.addM / 2) * ALIEN_SCALE, radiusM: 1.13 * ALIEN_SCALE },   // where its jaws land and how far around that they reach
  attackS: 1,                              // between attacks
  mercyS: 1.5                              // the player's time to move after getting up, before the next attack
};
// Arena units, and relation fields such as `hunts` name species
export const SPECIES = {
  human: { brain: true, hunts: { deer: true, coyote: true }, carrion: { deer: true, coyote: true }, armedStands: { coyote: true, alien: true }, food: null, grazes: true, crates: true, speed: walkUnits('human'), health: 120, fovH: [0.90, 1.30], fovV: [0.25, 0.45], eye: 12, lift: 21.25, grace: PEOPLE_GRACE, childDrop: 20 },
  coyote: { brain: false, hunts: { deer: true, human: true }, carrion: { deer: true, human: true }, nightPrey: { human: true }, pack: true, food: 'deer', grazes: false, speed: walkUnits('coyote'), health: 100, fovH: [2.10, 2.80], fovV: [0.20, 0.40], eye: 6.5, lift: 11.5, grace: WILDLIFE_GRACE, childDrop: 10 },
  deer: { brain: false, hunts: {}, food: 'plant', grazes: true, wander: DEER_WANDER, speed: walkUnits('deer'), health: 100, fovH: [2.10, 2.80], fovV: [0.20, 0.40], eye: 10, lift: 15, grace: WILDLIFE_GRACE, childDrop: 10 },
  // Only in Apocalypse. An endless grace means it never mates, so there are never more than were placed
  alien: { brain: false, hunts: { human: true, deer: true, coyote: true }, carrion: { human: true, deer: true, coyote: true }, nightPrey: { human: true, deer: true, coyote: true }, huntsByDay: true, biggestPreyFirst: true, roamsByPlayer: ALIEN_ROAM, food: 'human', grazes: false, genes: ALIEN_GENES, bulk: ALIEN_BULK, speed: walkUnits('alien'), health: 100, fovH: [1.6, 2.2], fovV: [0.30, 0.50], eye: 14, lift: ALIEN_STAND.centreM / NPC_UNIT, grace: Infinity, childDrop: 0 }
};
export const NPC_TYPES = Object.keys(SPECIES);
const BULKS = Object.values(SPECIES).flatMap(spec => spec.bulk ? [spec.bulk] : []);
export const BODY_R_MAX = Math.max(NPC_RADIUS, ...BULKS.map(bulk => bulk.bodyR));
export const STRIKE_REACH_MAX_M = Math.max(0, ...BULKS.map(({ strike }) => strike.aheadM + strike.radiusM));
export const NPC_GENE_START = { strength: 1, toughness: 1, vision: 1 };
export const NPC_FOOD_PER_HEALTH_TICK = 0.000003;
export const BROKEN_BONE = { sureDamageShare: 0.5, chanceBelowSure: 0.05 };
// People on the rule AI, all of Apocalypse's
export const RULE_PEOPLE = {
  armedShare: 0.1,
  food: 'deer',
  weapon: 'glock19',
  rangeM: 40,
  pairShare: 0.4,
  pairGapS: [0.12, 0.6],
  restS: [0.6, 1.4],
  aimHoldS: 1.5,
  huntHungerShare: 0.5,
  // Estimated minutes of angle, from a hunter to an average shooter with a pistol at 10 m
  groupMOA: [6, 60],
  fireConeRad: 0.15,
  foeS: 30,             // seconds an attacker or aiming player stays its target or threat
  looterShare: 0.5,
  lootStandM: 0.8,
  lootS: 1,             // matches the player's squat
  lootRounds: { max: 30, nextShare: 0.95 }
};
// An unarmed person the player has punched. They close in, keep their hands up and swing, in either mode
export const BRAWL = {
  answerS: 0.35,         // before the first swing back
  pauseS: [0.3, 0.9],    // between swings, on top of the attack's own time
  reachM: 0.9,
  heightM: 1.5,          // the most one may stand over the other
  faceRad: 0.8,          // turned this close to the player before it swings
  runFromM: 4,           // it runs from farther than this, and jogs nearer
  giveUpM: 30,
  angerS: 30             // after the last blow it took, and the movement stick boxes with them as long
};
export const APOCALYPSE = {
  peopleCountScale: 1.25,   // times the world size's people
  aliens: { nearStart: 3, spread: 2 },   // by the player's start, and over the rest of the map
  alienNearStartM: [40, 90]             // from the player's start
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
const relationMask = field => NPC_TYPES.map(h => NPC_TYPES.reduce((m, t, i) => SPECIES[h][field]?.[t] === true ? m | (1 << i) : m, 0));
export const HUNTS_MASK = relationMask('hunts');
export const HUNTED_BY_MASK = NPC_TYPES.map(t => NPC_TYPES.reduce((m, h, i) => SPECIES[h].hunts[t] === true ? m | (1 << i) : m, 0));
export const CARRION_MASK = relationMask('carrion');
export const NIGHT_PREY_MASK = relationMask('nightPrey');
export const HUNTS_BY_DAY = NPC_TYPES.map(t => SPECIES[t].huntsByDay === true);   // false hunts night prey only at night
export const ARMED_STANDS_MASK = relationMask('armedStands');
export const HUNTS_LIST = NPC_TYPES.map(h => Object.keys(SPECIES[h].hunts).filter(t => t in NPC_TYPE_IDS).map(t => NPC_TYPE_IDS[t]));
export const WATER_SIGHT_CELL = 20;
export const HIGH_NPC_LOD_DIST = 120;      // metres
export const HIGH_FAR_STAT_DIST = 240;
export const NPC_BODY_R = 1.2;     // metres
export const NPC_STATS_R = 0.7;
export const NPC_STATS_UP = 0.55;
export const WATER_CELL = 1;
export const GROUND_PATCH = 4;   // metres
export const GROUND_PATCH_MARGIN = 0.01;   // so rounding at a patch's edge never reaches an unchecked cell
export const PAVING_CELL = 0.5;
export const PAVING_REACH_M = 1;   // farthest from an edge that the paving map measures
export const MIN_WAY_WIDTH = 0.6;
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
export const HUMAN_RUN_FROM = 2.6;   // leg lengths per second, with the full run pose at twice this
export const HUMAN_SWING_MAX = 0.62;
export const HUMAN_IDLE_SPEED = 0.45;
export const HUMAN_GAIT_EASE = 0.15;
export const HUMAN_GAIT_JUMP = 1;
export const HUMAN_RIG = (() => {
  const foot = -SPECIES.human.lift, at = f => foot + f * NPC_RIG_TOP.human;
  return {
    at, foot, crown: at(1), hip: at(0.53), knee: at(0.285), ankle: at(0.045), shoulder: at(0.795), elbow: at(0.625), shoulderX: 4.25,
    legX: 1.85, legSplay: 0.02,
    neck: { top: 0.885, pivot: 0.872, collar: 0.842, mid: 0.855, base: 0.825, z: -0.25 },   // shares of the height, and `z` in rig units
    widthAt: { shoulder: at(0.814), chest: at(0.725), waist: at(0.6), hip: at(0.545) },
    // How far out the middle of a resting arm or leg is at a height, before the person's own widths
    armXAt(y) { return this.shoulderX + (this.shoulder - y) * HUMAN_ARM_FLARE; },
    legXAt(y) { return this.legX - (this.hip - y) * this.legSplay; }
  };
})();
export const HUMAN_JOINT_BLEND = 0.5;
// The neck takes `share` of the shoulders' extra width. Its top stays inside the head, which never widens, and its base covers the shirt's collar
export const HUMAN_NECK = { share: 0.35, topMax: 1.05, baseFlare: 1.15 };
export const HUMAN_LEG = HUMAN_RIG.hip - HUMAN_RIG.foot;
export const HUMAN_CROUCH = { hip: -1.0, knee: 1.9, lean: 0.35, arm: -0.4, elbow: -0.5, swingKept: 0.6 };
export const HUMAN_LEAN = { swing: 0.12, run: 0.16 };
export const HUMAN_BOB = 0.85;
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

export const ALIEN_SKIN = {
  unitM: NPC_UNIT,
  // Metres a cell, as [from, to, cell], finer at the feet and the head. Smaller cells mean finer folds and a slower load
  cells: {
    x: [[0, 0.66, 0.0165], [0.66, 1, 0.024]],
    y: [[-0.03, 0.3, 0.0125], [0.3, 1.5, 0.021], [1.5, 2.3, 0.0175], [2.3, 3.75, 0.0145]],
    z: [[-2.82 - ALIEN_TORSO.addM, -1.45 - ALIEN_TORSO.addM, 0.03], [-1.45 - ALIEN_TORSO.addM, 0.75, 0.0185], [0.75, 2.5, 0.0135]]
  },
  // `cellScale` is times those cells, and the triangles that show least go until `maxTriangles` are left
  detailByLevel: {
    low: { cellScale: 1.6, maxTriangles: 100000 }, high: { cellScale: 1, maxTriangles: 100000 }, ultra: { cellScale: 1, maxTriangles: 100000 }
  },
  // What a change in looks costs the simplifier, as metres out of place for a change of 1
  looksWeight: { normal: 0.005, color: 0.012, gloss: 0.01 },
  slopeM: 0.005,                     // span the normals are read over
  reliefBandM: 0.045,
  lumpM: 0.003,                      // height of the skin's lumps
  creaseReach: [[0.03, 0.3], [0.09, 0.3], [0.22, 0.25]],   // [metres out, share of the dirt it adds]
  boneBlendM: 0.02, boneBlendShare: 0.35   // how far skin follows a neighbouring bone, and the part that grows with a piece's thickness
};

// The cracked surface drawn over the sculpted skin, with sizes and depths in rig units
export const ALIEN_HIDE = {
  texels: 512, plates: 22, grain: 64,     // across one tile
  tileUnits: 9, broadUnits: 47,
  plateDepth: 0.0042, grainDepth: 0.0018, broadDepth: 0.009,
  crackDark: 0.26, plateLight: 0.14,
  roughness: 0.62, wetRoughness: 0.12
};

// The alien's body for bullets and falls, in metres as sculpted. Limbs follow ALIEN_JOINTS
export const ALIEN_BODY = {
  half: [0.45, 0.5, 1 + ALIEN_TORSO.addM / 2],              // half width, height and length
  skullR: 0.28, footR: 0.13,
  walkSwing: 0.35, runSwing: 0.45,   // radians at the hip, for bullets, near what the drawn legs do
  shadow: [[-0.55, -1.3 - ALIEN_TORSO.addM / 2], [0.55, 1.5 + ALIEN_TORSO.addM / 2]]   // [x, z] corners of the blob on the ground
};
// How the alien moves, in metres, seconds and radians as sculpted
export const ALIEN_GAIT = {
  // Each foot's place in the cycle, as [walking, galloping]
  offsets: { frontL: [0.25, 0.5], frontR: [0.75, 0.6], hindL: [0, 0], hindR: [0.5, 0.1] },
  gallopFrom: 3.5, gallopAt: 6.5,    // m/s as sculpted
  duty: [0.64, 0.34],                // share of the cycle a foot is down, as [walking, galloping]
  strideBase: 1.5, stridePerV: 0.38, strideMax: 12,
  liftM: [0.2, 0.42], reachMaxM: 1.5,
  bobM: [0.025, 0.11], spineFlex: 0.17, sway: 0.05,
  easeS: 0.18,                       // how fast speed, slope and turning settle
  footDropM: 0.6,                    // most a foot reaches above or below the body's ground
  jawOpen: 0.5, jawIdle: 0.05, breathS: 3.4
};
export const QUADRUPED_BODY_HALF = { deer: [4.3, 5.2, 10.5], coyote: [3.5, 3.5, 9] };   // half width, height and length, for the ragdoll
export const QUADRUPED_FOOT_R = { deer: 0.75, coyote: 0.9 };   // shared with the ragdoll
export const QUADRUPED_TILE = [256, 256];
export const QUADRUPED_RECTS = {
  // The deer's face gets more texels, for the eye's outline
  deer: { body: [0, 0, 128, 96], head: [0, 96, 160, 160], tail: [128, 0, 32, 96], leg: [160, 0, 96, 96], ear: [160, 96, 96, 96], antler: [160, 192, 96, 64] },
  coyote: { body: [0, 0, 128, 128], head: [128, 0, 128, 128], tail: [0, 128, 64, 128], leg: [64, 128, 64, 128], ear: [128, 128, 128, 128] }
};

export const PLANT_GRID = 3;
// Arena units, with sRGB colours that match the summer lawn
export const PLANT_LOOK = {
  halfWidth: 4, height: 11,
  base: [0.17, 0.27, 0.10], top: [0.38, 0.50, 0.18],
  sway: 1.6, swayRate: 1.5,
  scale: 0.5                    // relative to Tinyverse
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
export const PARK_P = 0.1375;             // chance a parking space is taken
export const PARK_TRUCK_SHARE = 0.2;      // of parked vehicles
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
      worldHeight: 600
    };
    this.initialDeer = 800;
    this.initialCoyotes = Math.round(this.initialDeer * YELLOWSTONE_COYOTES / YELLOWSTONE_DEER);
    this.initialPlants = Math.round(54000 * PLANT_SCALE);
    this.probSpawnPlant = 0.06 * PLANT_SCALE;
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
export const OCEAN_REACH = 2000;   // sea past the world's bounds, hidden in the Global view
export const ISLAND_SHARE = 0.75;   // land's share of the bounds, which is all the sea the Global view shows

export const CABIN_SCALE = 1.75;
export const CABIN_M = NPC_UNIT * PLAYER_HS;
// In cabin units, shared by the drawn cabin, its collision boxes and the space kept around it
export const CABIN = {
  W: 80, D: 60, logR: 2.5, wallH: 44, floorY: 2, plinth: 4, doorW: 18, doorH: 42, roofBase: 42, ridgeH: 34, eave: 8,
  chimney: { x: -18, z: -12, size: 11, above: 20 }
};
export const CABIN_SIDE_REACH = CABIN.W / 2 + CABIN.plinth;
export const CABIN_FRONT_REACH = CABIN.D / 2 + CABIN.plinth;

export const CAT_HEAD_TOP = 0.3;
export const CAT_SCALE = CAT_HEAD_TOP / 12.5;
export const CAT_RUN_FROM = 25;
export const CAT_WALK_WITHIN = 4;
export const CAT_FOLLOW_M = { near: 2.25, far: 8 };   // he follows past near, speeding up smoothly to a full run at far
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
  // Far enough out for depth precision across the whole world
  fov: 40, near: 2, yaw: 0.6, elev: 0.55, minElev: 0.05, maxElev: 1.5,
  distShare: 1.9, minShare: 0.005, maxShare: 5,
  // Radians per pointer pixel, and the wheel's exponent per deltaY pixel
  drag: 0.005, zoom: 0.001
};

// Apart from the movers' map, so moving animals never redraw the whole city
export const STATIC_SHADOW_LAYER = 6;
export const SHADOW_FOLLOW_STEP = 20;
const SHADOW_SUN_STEP_DEG = 0.5;
const SHADOW_ANIMAL_HZ = 15;
const SHADOW_ANIMAL_DIST = 60;
export const SUN_DIST = 300;                // metres from the movers' box centre, inside SHADOW_DEPTH
export const SHADOWS_ENABLED = true;

export const WILD_LOOK = {
  grid: 512,
  peakPerHalf: 520 / 1277.5,    // Tinyworld's peak over its half width
  oceanFloor: -0.25,
  erosion: { dropsPerCell: 0.8, radius: 2, inertia: 0.05, capacity: 4, minCapacity: 0.01,
             erode: 0.3, deposit: 0.3, evaporate: 0.01, gravity: 4, lifetime: 30 },
  shadowSoftness: 8,
  // More directions make low-sun shadows truer but the bake slower and larger
  horizon: { directions: 64, near: 2, bias: 1, openSky: -10, sunPath: { stepDays: 5, stepMinutes: 10, lowSunDeg: 2 } },
  ao: { radius: 6, strength: 0.012, min: 0.45 },
  biome: { treeline: 0.42, snowline: 0.55, beach: 4 },
  trees: { max: 30000, candidatesPerCell: 1.2, minSize: 9, maxSize: 18, scattered: 0.01 },
  // Least and spread of the mottling, and the sky light left at a tree's foot. `gain` offsets how much the leaves shade each other
  treeShade: { mottle: [0.75, 0.5], foot: 0.45, gain: 1.3 },
  // Crags by lighting alone, so collisions still follow the smooth mesh
  rockRelief: {
    sizes: [40, 15, 5.5],       // metres, from crags to cracks
    shares: [0.42, 0.33, 0.25],
    strata: 2.2,                // how many times flatter than wide the layers are
    warp: 0.5,                  // how far each size is bent by the ones above it
    steepness: 0.7,             // how far the crags turn from the light
    crevice: 1.2,               // how much darker crevices are painted, which shows in shade too
    pixelFade: [0.15, 0.5]      // a size fades out as a pixel covers this much of it, or it would shimmer
  },
  sunMatchDeg: [10, 8],         // degrees from the sun over which a light's share of the hill shadow fades
  // Midsummer. City lawns are mostly `grass` too, by MIX_GREEN_PULL
  colors: {
    grass: [0.30, 0.42, 0.15], dry: [0.43, 0.46, 0.23], forest: [0.15, 0.23, 0.10], sand: [0.64, 0.54, 0.39],
    seabed: [0.34, 0.30, 0.23], rock: [0.38, 0.36, 0.34], snow: [0.86, 0.86, 0.87],
    trunk: [0.21, 0.15, 0.10], needlesDark: [0.09, 0.15, 0.08], needlesLight: [0.18, 0.24, 0.12],
    leavesDark: [0.14, 0.24, 0.07], leavesLight: [0.28, 0.40, 0.13]
  },
  water: {
    shallow: [0.24, 0.38, 0.35], deep: [0.05, 0.12, 0.16], foam: [0.78, 0.77, 0.73],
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

const SHADOW_STATIC_HEIGHT_M = 600;   // metres above and below the static map's centre
// Sizes are texels a side, capped by the GPU, where 4096 costs about 128 MB
export const SHADOW_BY_LEVEL = {
  low: { maps: false, hillSoftness: WILD_LOOK.shadowSoftness },
  high: {
    maps: true, hillSoftness: WILD_LOOK.shadowSoftness, boxHalf: SHADOW_BOX_HALF, nearMapMax: SHADOW_MAP_MAX,
    moverMapMax: SHADOW_MAP_MAX, staticHeightM: SHADOW_STATIC_HEIGHT_M, softness: SHADOW_SOFTNESS,
    // Caps on redraws, by sun turn and by animals nearer than moverDist
    sunStepDeg: SHADOW_SUN_STEP_DEG, moverHz: SHADOW_ANIMAL_HZ, moverDist: SHADOW_ANIMAL_DIST
  },
  ultra: {
    maps: true, hillSoftness: 2 * WILD_LOOK.shadowSoftness, boxHalf: SHADOW_BOX_HALF, nearMapMax: SHADOW_MAP_MAX,
    moverMapMax: SHADOW_MAP_MAX, staticHeightM: SHADOW_STATIC_HEIGHT_M, softness: 1,
    sunStepDeg: SHADOW_SUN_STEP_DEG, moverHz: SHADOW_ANIMAL_HZ, moverDist: SHADOW_ANIMAL_DIST
  }
};

// Screen space ambient occlusion on trees, which darkens the gaps between leaves
export const TREE_OCCLUSION = {
  radiusM: 1.2,
  strength: 1.5,
  least: 0.45,                     // light left in the deepest gap
  biasM: 0.03, biasPerM: 0.002,    // ignored height, growing with distance as depth loses precision
  maxScreen: 0.1,                  // cap on the radius, as a share of the screen's height
  turns: 3,                        // of the sample spiral
  fadeM: [60, 110],
  blurTexels: 4, blurSlope: 0.04,  // distance change a texel, as a share of distance, that still counts as one surface
  sunlit: [0.25, 0.7], sunlitKeep: 0.6   // brightness range over which sunlit leaves keep this share of their light
};
// Null is off, and `scale` is the pass's share of the frame's width and height
export const TREE_OCCLUSION_BY_LEVEL = {
  low: null,
  high: { samples: 8, scale: 0.5 },
  ultra: { samples: 16, scale: 0.5 }
};

// A null far reaches the loaded world's corners plus farMargin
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
export const BLOB_FULL_SUN = 0.64;
export const BLOB_LIFT = 0.04;
export const BLOB_SPREAD = 1.25;

// Metres
export const DETAIL = {
  on: { ultra: true, high: true, low: true },
  noiseTexels: 256,   // a side of the one noise map the ground and the walls share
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
    streak: 0.14, streakL: 0.9,
    // Metres per repeat of the noise map, each with its strength. Runoff is stretched tall, as rain marks a wall
    grainM: 3.7, grain: 0.35,
    stainM: 24, stain: 0.3,
    runoffM: [12, 90], runoff: 0.25
  },
  ground: {
    tile: [4, 23],
    fade: [35, 110],
    natural: 0.55, road: 0.4, path: 0.35,
    wearM: 97, wear: 0.35,   // wide patches on roads and paths, at any distance
    greenK: 20   // high enough that the muted grass still reads as grass
  },
  blobFloor: 0.55,
  people: { rings: 1, atlas: 2 }
};

// currentColor lets a lit button invert its icon
export const ICON_STYLE = {
  buttonPx: 24,
  firePx: 26,
  slotPx: 18,
  slotColor: 'rgba(232, 228, 220, 0.85)'
};

// In the car jump is the handbrake, and in flight jump climbs and run descends
export const KEY_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  run: ['ShiftLeft', 'ShiftRight'],
  crouch: ['ControlLeft', 'ControlRight'],
  view: ['KeyV']
};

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
const BAR_PX = 0.8 / 192;
export const BAR_CANVAS_W = 272, BAR_CANVAS_H = 96;
export const BAR_ROW_H = 20;
export const BAR_TEXT_FONT = 15;
export const BAR_ROW_GAP = 8;
export const BAR_SPRITE_CANVAS_H = BAR_CANVAS_H + BAR_ROW_H;
export const BAR_W_M = BAR_CANVAS_W * BAR_PX;
export const BAR_H_M = BAR_SPRITE_CANVAS_H * BAR_PX;
export const LOBE_COLS = [0x00e5ff, 0xaaff00];

// In rig units, so the brain grows with its head. `at` is its middle, and a head with its brain showing is open on
// both sides past `openFromX`, which leaves the eyes and brows on the strip between
export const BRAIN_IN_HEAD = { at: [0, HUMAN_RIG.crown - 2, -0.15], rigPerBrainUnit: 1.1, openFromX: 1.05 };
export const BRAIN_IN_GROUPS = [4, 4, 4, 4, 3];

// Taken on the intro's near sidewalk, in metres and radians
export const MODE_PORTRAIT = {
  x: 0, z: -5.6,
  fov: 30,              // degrees, narrow so the face is not stretched
  decisions: 2,         // just before the photo, so enough neurons are lit to see at card size
  spikeAgeS: 0.12,      // since the last decision
  // `viewM` is the height the photo spans, and `aboveHeadM` the room over the head inside it
  shots: {
    observer: { viewM: 0.7, aboveHeadM: 0.1, facing: 1.1 },   // close and turned, so the brain shows in the side of the head
    apocalypse: { viewM: 1.4, aboveHeadM: 0.16, facing: 0.4 }
  }
};

// One fixed frame for every body, so a taller person looks taller
export const PLAYER_FIGURE = { viewM: 2.4, underFeetM: 0.1, facing: 0.35, backdrop: 0x6f7f88 };

// `comp` is the body composition row
export const VITALS_MODES = {
  off: { on: false, panel: false, comp: false },
  neural: { on: true, panel: false, comp: false },
  stats: { on: true, panel: true, comp: false },
  comp: { on: true, panel: true, comp: true }
};
// Nobody has a brain in Apocalypse, so its labels leave Neural out
export const VITALS_CYCLES = {
  observer: { start: 'neural', labels: { off: 'Off', neural: 'Neural', stats: 'Neural+Stats', comp: 'Neural+Stats+Comp' } },
  survivor: { start: 'off', labels: { off: 'Off', stats: 'Stats', comp: 'Stats+Comp' } }
};
export const BRAIN_GROUP_COLS = [0xe67e22, 0x3498db, 0xe74c3c, 0x9b59b6, 0x2ecc71];
export const BRAIN_OUT_COL = 0x00ff88;
export const BRAIN_AXON_COLS = { excites: 0x50a0ff, inhibits: 0xff5050 };   // by the sign of the weight
// Shares of the half sizes, x right, y up, z forward. Chosen for looks, since the network has no such regions
export const BRAIN_LAYOUT = {
  halfWidth: 1.20, dome: 1.25, base: 0.75, halfLength: 1.60,   // brain units
  frontTaper: 0.10,                  // the front narrows and the back widens by this share
  centerY: -0.10,                    // middle height of cerebrum and stem
  inputs: { anchor: [0, 0.02, -0.92], spread: 0.55 },   // occipital
  lobes: [                                              // lobes A and B, in that order
    { anchor: [0, 0.30, 0.85], spread: 0.65 },          // prefrontal
    { anchor: [0, 0.85, -0.25], spread: 0.55 }          // parietal
  ],
  cortex: [0.85, 1], fissure: 0.12,
  stem: { top: [0, -1.25, -0.18], bottom: [0, -1.90, -0.30], ring: 0.17, levels: 2 },   // outputs, in rings
  tries: 12                          // spots per neuron, keeping the roomiest
};
// About 4 times MAT's thickness, since a whole brain fits in a head
export const BRAIN_CELL = { radius: [0.07, 0.10], stretch: [0.1, 0.55], detail: 1 };   // detail 1 is 80 triangles
export const BRAIN_DENDRITE = { inputsPerTrunk: 3, trunk: 0.20, twig: 0.16, trunkRadius: 0.032, twigRadius: 0.018, spread: 0.3 };
// `wrap` lifts an axon's middle toward `depth`, so it arches along the brain's outline
export const BRAIN_AXON = { pieces: 7, bend: 0.16, wrap: 0.85, depth: [0.55, 1], startRadius: 0.022, endRadius: 0.009 };
// A person decides about once a second, so one decision's wave ends before the next
export const BRAIN_SPIKE = { speed: 5, tail: 0.3, cellFadeS: 0.3, layerDelayS: [0, 0.3, 0.45, 0.75] };
// rimAlpha keeps resting glass visible against a bright sky, and backFade thins it at the brain's far side
export const BRAIN_LIGHT = { restAlpha: 0.2, rimAlpha: 0.6, backFade: 0.8, whiten: 0.75, minCoverage: 0.35, edgeStart: 0.55 };
export const BRAIN_BUILDS_PER_TICK = 1;   // so meeting a crowd does not stall a frame

export const STICK_RADIUS = 55;
export const FLICK_RADIUS = 10;
export const TAP_GAP_MS = 300;
// The movement stick picks which hand the attack button throws. In shares of its reach, a push past `pickAt` picks a side, which holds until it is
// back inside `centre`. `leaveM` is how far past the punch's reach a person the player is fighting gets before left and right walk again
export const FIST_STICK = { pickAt: 0.45, centre: 0.25, leaveM: 0.15 };

// A tap during another touch sends no click, so buttons act on their own pointerup
export const TAP_SLOP = 12;
export const TAP_SWALLOW_MS = 600;
export const TAP_BUTTONS = '#fly, #car, #gear, #settings button';
export const HOLD_SAFE = '#fly, #car, #use, .pedal, #aim, #draw, #climb button, #gear';

export const CAR_SCALE = 1;   // 1 is real size, and every vehicle size, seat and door spot follows it
// The player's truck, whose sizes TRUCK_SHAPE also draws for parked trucks
export const CAR_LEN = 5 * CAR_SCALE;
export const CAR_WID = 1.92 * CAR_SCALE;
export const CAR_TOP = 1.76 * CAR_SCALE;
export const CAR_WHEELBASE = 3.05 * CAR_SCALE;
export const CAR_TRACK = 1.62 * CAR_SCALE;
export const CAR_WHEEL_R = 0.37 * CAR_SCALE;
export const CAR_R = CAR_WID / 2;
export const CAT_SEAT = { x: 0.4 * CAR_SCALE, y: 0.6 * CAR_SCALE, z: 0 };
export const CAT_DOOR = CAR_WID / 2 + 0.28;   // metres right of the middle, just clear of the side
export const CAR_CIRCLES = [-1, -1 / 3, 1 / 3, 1].map(k => k * (CAR_LEN / 2 - CAR_R));   // evenly spaced
export const CAR_STEP_UP = 0.25;
export const CAR_SUBSTEP = 0.25;    // under CAR_R, so a fast car cannot skip a fence
export const CAR_ACCEL_MAX = 4.5;
export const CAR_POWER = 60;      // W/kg
export const CAR_BRAKE = 9.0;
export const CAR_HANDBRAKE = 6.0;
export const CAR_REV_MAX = 6.0;
export const CAR_REV_ACCEL = 3.0;
export const CAR_ROLL = 0.15;
export const CAR_ENGINE_BRK = 0.35;
export const CAR_MASS_KG = 700;      // about a kei car's curb weight
export const CAR_MAX_HEALTH = 100;
export const CAR_HEALTH_PER_J = 0.0015;   // not measured
const AIR_DENSITY = 1.225;
const CAR_CD = 0.35;
const CAR_FRONTAL_FILL = 0.83;
const CAR_CDA = CAR_CD * CAR_FRONTAL_FILL * CAR_WID * CAR_TOP;
export const carDragPerM = massKg => 0.5 * AIR_DENSITY * CAR_CDA / massKg;
export const CAR_GRIP = 8.8;
// The body may turn faster than its path bends, and maxSlideDeg keeps it from spinning out
export const CAR_DRIFT = { yawGrip: 14, grip: 3.2, handbrakeGrip: 1.4, maxSlideDeg: 40 };
export const CAR_STEER_MAX = 0.6;
export const CAR_STEER_FALL = 12;
export const CAR_STEER_RATE = 2.5;
export const CAR_G = 9.81;
// Drawing only, since every fall is simulated at any distance
export const HUMAN_RAG_DRAWN = 16;
export const HUMAN_RAG_ROWS = HUMAN_RAG_DRAWN + 1;
export const RAGDOLL_G = CAR_G;
export const RAGDOLL_DAMP = 0.98;
export const RAGDOLL_ITERS = 4;
export const RAGDOLL_FRICTION = 0.4;
export const RAGDOLL_STATIC_MS = 0.1;
export const PLAYER_RAGDOLL_ANCHOR_PER_S = 1.5;   // share of the drift taken back per second
export const RAGDOLL_MAX_DV = 4;             // m/s
export const RAGDOLL_TOP_SHARE = 1;
export const RAGDOLL_BASE_SHARE = 0.3;
export const RAGDOLL_SOFT_DEG = 25;
export const RAGDOLL_NEUTRAL_K = 6;
export const RAGDOLL_NEUTRAL_DAMPING = 0.8;
export const RAGDOLL_ARM_SWING = 0.6;
export const RAGDOLL_LEG_SWING = 0.3;
export const RAGDOLL_SWING_SPREAD = 0.4;
// People follow de Leva's segment masses, and box rigs are estimates
export const RAGDOLL_MASS_SHARES = {
  human: [0.15, 0.2, 0.069, 0.0385, 0.0385, 0.0215, 0.0215, 0.014, 0.014, 0.0885, 0.0885, 0.0925, 0.0925, 0.0355, 0.0355],
  box: [0.23, 0.26, 0.13, 0.04, 0.04, 0.04, 0.04, 0.035, 0.035, 0.035, 0.035, 0.04, 0.04]
};
// How far a deer's or coyote's hips and neck bend, and the sideways push that rolls it onto its side
export const BOX_RAGDOLL = { hipDeg: 45, neckDeg: 30, rollMS2: 8 };
export const FALL_SETTLE_MS = 0.05;
export const FALL_SETTLE_S = 0.5;
export const CAR_GLANCE = 0.7;
export const CAR_ALIGN = 0.3;
export const CAR_REACH = 3.55 * CAR_SCALE;
export const CAM_DIST = 7.2 * CAR_SCALE;
export const CAM_PIVOT = 1.7 * CAR_SCALE;
export const CAM_PITCH = -0.2;   // radians
export const CAM_FOLLOW = 5;
export const CAM_LOOK_HOLD = 1500;   // ms after the last look before the view turns by itself
export const CAM_SETTLE_RATE = 2;   // share of the way back per second
export const FOOT_CAM_TURN_RATE = 1.2;   // rad/s while moving straight sideways

// [right, ahead] of the middle, in metres before CAR_SCALE
export const CAR_DOOR_SPOTS = [[-1.66, 0.34], [1.66, 0.34], [0, 3.25], [0, -3.25]];
export const CAR_TRANSIT = { walkMaxS: 1.5, slideS: 0.5, seat: [-0.4 * CAR_SCALE, 0.067 * CAR_SCALE], headroomM: 0.1 };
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
// 1/m
export const bulletDragPerM = w => 0.5 * AIR_DENSITY * w.cd * Math.PI * (w.diameterM / 2) ** 2 / w.bulletKg;
// A real 9 mm moves a person about 0.04 m/s, too little to see, so NPCs take its momentum this many times over
export const BULLET_PUSH_SCALE = 50;
export const STAGGER_STOP_MS2 = 6;         // how fast the feet of someone still standing stop the slide
export const BULLET_MAX = 64;               // the oldest is dropped past this
export const BULLET_GROUND_STEP_M = 0.5;
export const BULLET_DOWN_HIT_M = 0.35;
// Shares of full health
export const HIT_DAMAGE = { head: 1, body: 1 / 3, limb: 1 / 5 };
// Shares of body height and rig units, where a shot at head height past the head misses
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
export const HIT_POSE_ROOM = 12;           // rig units a leap or kick adds to the standing reach
// Radians, and gripAt is the grip's height up the rig
export const GUN_POSE = {
  arm: -1, holdShoulder: -0.4, holdElbow: -0.9, gripAt: 0.44, gripInward: 0.15,
  aimS: 0.2,      // seconds
  zoom: 1.6,
  twoHand: { gun: 0.3, support: 0.6 }
};
export const GUN_WAIST = { side: 0.3, up: 0.5, back: 2.35 };
// Solved so the hand meets the grip behind the back without passing through the torso
export const GUN_DRAW = { drawS: 0.7, grabAt: 0.45, reach: { shoulder: -0.5, elbow: 1.8, abduct: 0.35, turn: -1.65 } };
// Solved so the hand meets the belt, then the magazine well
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
// Metres from the grip's centre, with the barrel along +z and the right side at -x
export const GUN_MODEL = {
  slideColor: 0x2e3136, frameColor: 0x1c1d1f, panelColor: 0x26282b, steelColor: 0x6f7276, darkColor: 0x0b0b0c, dotColor: 0xe8e4dc,
  // [w, h, d, x, y, z, rake]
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
export const GAME_START_HOUR = FALLBACK_HOURS.Morning;
export const GAME_START_SKY = 'Cloudy';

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
export const SWIM_SPEED = 0.65;
export const SWIM_JUMP = 0.5;
export const SWIM_DRAG = 4;

export const NPC_DRINK_SECONDS = 10;
export const NPC_TICK_SLACK = 0.004;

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

// Playback only, so nothing here may change what a creature does
export const SOUND = {
  onAtLoad: false,
  volume: 0.8,
  compressor: { thresholdDb: -12, kneeDb: 6, ratio: 4, attackS: 0.003, releaseS: 0.25 },
  noiseS: 2,
  curveMinStepMs: 1,
  // Rendered at load and played in turn, so repeats still vary
  readyVersions: { footstepWalk: 12, gunshot: 12, carStart: 2, carShutdown: 2 },
  voices: { high: 16, low: 8 },    // past this the quietest is stolen
  panning: { high: 'HRTF', low: 'equalpower' },
  distance: { model: 'inverse', refM: 1, rolloff: 1, maxM: 1000 },
  cullGain: 0.03,
  stealFadeS: 0.01,
  randomSeed: 1,                   // so audio never draws from the sim's Math.random
  footstep: { model: 'footstepWalk', massRangeKg: [10, 150], gainAtMinMass: 0.5, gainAtMaxMass: 1.0, outputGain: 1.0125, releaseS: 0.03 },
  // Carries about 330 m, against 33 m for other sounds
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