// 3-gfx-io.js: GFX and IO, two halves that do not import each other.
// GFX half owns: the saved Graphics choice, renderer, scene, camera, rig, view pose, lights (hemi, sun, moon) and the
// shadow setup with three's shadow-chunk edge fade, the sun shade (hill, static and dynamic shadows combined by min in
// three's lights chunk; both patched before any material compiles), the flat ground plane, the
// high-graphics MSAA pass, the colour and buffer helpers (rgb, cssColor, pushTri, pushQuad, bufGeom, tint, ribbon,
// areaGeom, box, cyl), the ground-cell splitters and cellCull, and perf (Graphics-low flag, LOD distances, instance
// uploads, setText).
// IO half owns: Nominatim geocoding, hedged Overpass requests, the hosted city files, Terrarium elevation tiles, and
// the OSM parsers (featuresFrom and its helpers).
// May import: 1-config.js, 2-core.js, three. Config blocks it reads: graphics, shadows, network, terrain, layers,
// places, city files, detail.
import * as THREE from 'three';
import {
  DEFAULT_LEVELS, SMALL_BUILDING_M2, SMALL_BUILDING_LEVELS, METERS_PER_LVL, OVERPASS_TIMEOUT_MS, OVERPASS_QUERY_TIMEOUT, OVERPASS_HEDGE_MS,
  OVERPASS_MAX_PARALLEL, OVERPASS_MIRRORS, NOMINATIM_URL, TERRAIN_URL, TERRAIN_MAX_Z, TERRAIN_MIN_Z, TERRAIN_TILE_PX,
  TERRAIN_MAX_TILES, TERRAIN_TIMEOUT_MS, ELEV_STEP, ELEV_MARGIN, BEND_STEP, SPIKE_SLOPE, SPIKE_HALF_WIDTH_M, SPIKE_FILL_M, SPIKE_FILL_SWEEPS, ROAD_WIDTH,
  AREA_COLOR, WATERWAY_WIDTH, BARRIER, TREE_ROW_SPACING, LANDUSE_RE, LEISURE_RE, BARRIER_RE, PLACE_KEYS, PLACE_OF,
  PLACE_RE, LOW_PIXEL_RATIO, POWER_PREFERENCE, FOG_DENSITY, FOG_EDGE, HIGH_CAMERA_FAR, LOW_CAMERA_FAR, CAMERA_FOV, CAMERA_NEAR, LOW_NPC_LOD_DIST,
  LOW_FAR_STAT_DIST, MSAA_SAMPLES_WANTED, MSAA_HALF_FLOAT, GRAPHICS_KEY, TINYWORLD_LIGHT, SHADOW_EDGE_FADE,
  SHADOW_DEPTH, SHADOW_BIAS_M, GROUND_CELL_M, CITY_FILE_DIR, CITY_FILES, AREA_KEYS, HIGH_NPC_LOD_DIST,
  HIGH_FAR_STAT_DIST, DETAIL, WILD_LOOK, STATIC_SHADOW_LAYER, GRAPHICS_LEVELS
} from './1-config.js';
import {
  ringArea, pointInRing, wrapAngle
} from './2-core.js';

// GFX HALF
// The saved Graphics level (one of GRAPHICS_LEVELS), or null when none is saved.
export function savedGraphics() {
  try { const v = localStorage.getItem(GRAPHICS_KEY); return GRAPHICS_LEVELS.includes(v) ? v : null; }
  catch (e) { return null; }
}
const startGraphics = savedGraphics();
// high graphics unless the player last chose low
export const startLowPower = startGraphics === 'low';
export const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: POWER_PREFERENCE });
renderer.setPixelRatio(Math.min(devicePixelRatio, startLowPower ? LOW_PIXEL_RATIO : 2));
renderer.setSize(innerWidth, innerHeight);
// Skip three's shader log checks (~0.5 s of load); a shader that fails to compile no longer logs why.
renderer.debug.checkShaderErrors = false;
renderer.xr.enabled = true;
renderer.shadowMap.enabled = false;          // Graphics: high turns sun shadows on over wild terrain
// PCF (not PCF soft): three's soft variant ignores shadow.radius; this one widens its taps by it (SHADOW_BY_LEVEL softness)
renderer.shadowMap.type = THREE.PCFShadowMap;
export const MSAA_SAMPLES = Math.min(MSAA_SAMPLES_WANTED, renderer.capabilities.maxSamples || 4);

// LIGHT UNITS: Tinyworld lights in display values (colour times light, shown as is); three lights in linear values and
// divides diffuse light by pi. Its ambient converts directly; its sun is fitted so flat ground under Tinyworld's sun,
// lit and in shadow, shows the brightness Tinyworld shows.
export const lightUnits = (() => {
  const T = TINYWORLD_LIGHT, toLinear = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  const up = T.sunDir[1] / Math.hypot(...T.sunDir);
  const sun = T.sun.map((c, i) => (toLinear(c * up + T.ambient[i]) - toLinear(T.ambient[i])) / up);
  const peak = Math.max(...sun);
  return {
    sunColor: new THREE.Color(sun[0] / peak, sun[1] / peak, sun[2] / peak), sunPower: peak * Math.PI,
    ambientColor: new THREE.Color().setRGB(...T.ambient, THREE.SRGBColorSpace), ambientPower: Math.PI,
    horizon: new THREE.Color().setRGB(...T.horizon, THREE.SRGBColorSpace)
  };
})();

// FOG: Tinyworld's exponential haze; fog.near to fog.far is the ramp to full fog at the camera's far plane
// hazeOff.value 1 turns the haze and ramp off (VIEW_BY_LEVEL); every fogged material gets it as it builds (onBuild
// below). Off is 1 rather than on is 1, so a material that somehow missed the uniform keeps the haze.
export const hazeOff = { value: 0 };
{
  const chunk = THREE.ShaderChunk.fog_fragment, at = 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );';
  const pars = THREE.ShaderChunk.fog_pars_fragment, atPars = 'uniform vec3 fogColor;';
  if (chunk.split(at).length === 2 && pars.split(atPars).length === 2) {
    THREE.ShaderChunk.fog_pars_fragment = pars.replace(atPars, `${atPars}\n\tuniform float uHazeOff;`);
    THREE.ShaderChunk.fog_fragment = chunk.replace(at,
      `float fogFactor = ( 1.0 - uHazeOff ) * max( 1.0 - exp( - ${FOG_DENSITY.toFixed(6)} * vFogDepth ), smoothstep( fogNear, fogFar, vFogDepth ) );`);
  } else console.warn('Tinyworld fog not applied: three\'s fog chunk changed');
}

export const scene = new THREE.Scene();
scene.background = lightUnits.horizon.clone();
const startFar = startLowPower ? LOW_CAMERA_FAR : HIGH_CAMERA_FAR;
scene.fog = new THREE.Fog(lightUnits.horizon.clone(), startFar * FOG_EDGE[0], startFar * FOG_EDGE[1]);

export const camera = new THREE.PerspectiveCamera(CAMERA_FOV, innerWidth / innerHeight, CAMERA_NEAR, startFar);
// VR moves this rig; out of VR it stays at the origin, so camera.position is the world position.
export const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);
// Where the eye is in the world this frame (the headset's pose inside the rig while in VR).
export const viewPos = new THREE.Vector3();
export const viewQuat = new THREE.Quaternion();
// Tinyworld's ambient: sky light from above, none from below (updateSky eases it to the night ambient)
export const hemi = new THREE.HemisphereLight(lightUnits.ambientColor, 0x000000, lightUnits.ambientPower);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(lightUnits.sunColor, lightUnits.sunPower);
sun.position.set(-0.5, 1, 0.4).multiplyScalar(100);
scene.add(sun);
scene.add(sun.target);
// the movers' box, size, bias and softness are set per Graphics level (sunShade.setMoverMap)
sun.shadow.camera.near = 1;
sun.shadow.camera.far = SHADOW_DEPTH;
sun.shadow.autoUpdate = false;
// A map's depth bias, SHADOW_BIAS_M in its depth units (`depthM` metres from near to far). It stays in metres whatever
// the texel size: the maps draw closed casters' back faces, so their lit faces never test against themselves, and a
// bias grown with coarse texels lifted shadows off their casters (on Ultra's whole-world map it reached about 2 m).
function shadowBias(depthM) {
  return -SHADOW_BIAS_M / depthM;
}
// the edge fade, in three's shared shadow lookup (patched before any material compiles)
{
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const at = 'return shadow;';
  if (chunk.split(at).length === 2) {
    THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(at,
      `vec2 shadowEdge = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
          shadow = mix( 1.0, shadow, smoothstep( 0.0, ${SHADOW_EDGE_FADE.toFixed(4)}, min( shadowEdge.x, shadowEdge.y ) ) );
          ${at}`);
  } else console.warn('Shadow edge fade not applied: three\'s shadow chunk changed');
}
// SUN SHADE: the sun's shadow in three layers, combined by min, so where they overlap it is never darker than the
// darkest one (mixed lighting, like Unity's Shadowmask):
//   hills    Tinyworld's baked horizon slopes (groundBake fills them in), at any sun direction and on every quality
//   static   cached maps of the static casters (castStaticShadow), drawn again only when the sun turns, their box
//            moves or the world changes (graphics.update decides): `near` round the player on High and Ultra, and on
//            Ultra also `world` over the whole loaded world, which shades only past the near map's box
//   dynamic  three's own sun.shadow map, which now holds only the movers (people, animals, plants, the player, the cat)
// Each map has its own camera, box, size, bias and softness, per Graphics level (SHADOW_BY_LEVEL). Every lit material
// reads the layers in three's lights chunk, patched below; a material that never got the uniforms reads every layer as
// lit.
// A static map: its render target (made on its first draw, freed while off), its camera (seeing only the static
// layer), and the uniforms its lookup reads.
function staticMap() {
  return {
    target: null, camera: null,
    on: { value: 0 },                          // 1 once drawn
    map: { value: null },
    matrix: { value: new THREE.Matrix4() },    // world to the map, from the camera it was drawn with
    params: { value: new THREE.Vector4() }     // x texels a side, y depth bias, z softness in texels
  };
}
const staticNear = staticMap(), staticWorld = staticMap();

export const sunShade = {
  uniforms: {
    uSunShadeSun: { value: new THREE.Vector3(0, 1, 0) },   // the sun's world direction; picks which light is the sun
    uHorizonOn: { value: 0 },                              // 1 once this world's horizons are baked
    uHorizonMap: { value: null },                          // the horizon atlas (R16F slopes, one tile per direction)
    uHorizonGrid: { value: new THREE.Vector4() },          // xy the grid's first vertex, z 1 / its step, w its last index
    uHorizonTiles: { value: new THREE.Vector4() },         // texel corners of the two direction tiles the sun sits between
    uHorizonSun: { value: new THREE.Vector4() },           // x blend toward the second tile, y the sun's slope, zw 1 / atlas size
    uHorizonSoft: { value: WILD_LOOK.shadowSoftness },     // the hills' edge sharpness (SHADOW_BY_LEVEL hillSoftness)
    uStaticNearOn: staticNear.on, uStaticNearMap: staticNear.map,
    uStaticNearMatrix: staticNear.matrix, uStaticNearParams: staticNear.params,
    uStaticWorldOn: staticWorld.on, uStaticWorldMap: staticWorld.map,
    uStaticWorldMatrix: staticWorld.matrix, uStaticWorldParams: staticWorld.params
  },
  statics: { near: staticNear, world: staticWorld },   // the static maps by name
  depthBySide: null, // depth materials for the static passes, by the side three's shadow pass would draw

  // The movers' map (three's sun.shadow) for a SHADOW_BY_LEVEL entry: its box, size, bias and softness.
  setMoverMap(S) {
    const size = Math.min(S.moverMapMax, renderer.capabilities.maxTextureSize), cam = sun.shadow.camera;
    // three makes the map once, at its first draw, so a new size needs the old map gone
    if (sun.shadow.mapSize.x !== size && sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    sun.shadow.mapSize.set(size, size);
    cam.left = cam.bottom = -S.boxHalf;
    cam.right = cam.top = S.boxHalf;
    cam.updateProjectionMatrix();
    sun.shadow.bias = shadowBias(cam.far - cam.near);
    sun.shadow.radius = S.softness;
  },

  // Draw the static casters into the static map `name` (near or world): `box` is { sunDir, target, half, distance,
  // near, far, size, softness }, an orthographic view `half` metres each way round `target` (snapped to whole texels),
  // from `distance` toward the sun, `size` texels a side.
  drawStatic(name, box) {
    const s = this.statics[name];
    if (s.target && s.target.width !== box.size) { s.target.dispose(); s.target = null; }
    if (!s.target) {
      s.target = new THREE.WebGLRenderTarget(box.size, box.size,
        { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      s.map.value = s.target.texture;
    }
    if (!this.depthBySide) {
      const depth = side => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side });
      this.depthBySide = { [THREE.FrontSide]: depth(THREE.FrontSide), [THREE.BackSide]: depth(THREE.BackSide),
        [THREE.DoubleSide]: depth(THREE.DoubleSide) };
    }
    if (!s.camera) {
      s.camera = new THREE.OrthographicCamera();
      s.camera.layers.set(STATIC_SHADOW_LAYER);
    }
    const cam = s.camera;
    cam.left = cam.bottom = -box.half;
    cam.right = cam.top = box.half;
    cam.near = box.near;
    cam.far = box.far;
    cam.updateProjectionMatrix();
    snapToTexels(box.target, box.sunDir, 2 * box.half / box.size);
    cam.position.copy(box.target).addScaledVector(box.sunDir, box.distance);
    cam.lookAt(box.target);
    cam.updateMatrixWorld();
    // three's shadow-pass side rule: a material's shadowSide, else front faces draw their backs and back faces their fronts
    const flip = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
    const depthFor = m => this.depthBySide[m.shadowSide ?? flip[m.side]];
    const swapped = [];
    scene.traverse(o => {
      if (!o.isMesh || !o.layers.isEnabled(STATIC_SHADOW_LAYER)) return;
      swapped.push(o, o.material);
      o.material = Array.isArray(o.material) ? o.material.map(depthFor) : depthFor(o.material);
    });
    const bg = scene.background, xr = renderer.xr.enabled;
    const prevTarget = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha(), prevAuto = renderer.autoClear;
    scene.background = null;
    renderer.xr.enabled = false;   // while presenting, render() would swap in the headset camera
    renderer.autoClear = true;
    renderer.setClearColor(0xffffff, 1);   // as three clears its shadow maps: depth 1, nothing in the way
    renderer.setRenderTarget(s.target);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    renderer.autoClear = prevAuto;
    renderer.xr.enabled = xr;
    scene.background = bg;
    for (let i = 0; i < swapped.length; i += 2) swapped[i].material = swapped[i + 1];
    // as three's shadow matrix: clip space to 0..1, times the camera's projection and view
    s.matrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    s.params.value.set(box.size, shadowBias(box.far - box.near), box.softness, 0);
    s.on.value = 1;
  },

  // A static map off (`name`, or both): its layer reads lit and its GPU memory is freed. For Low, worlds without
  // shadows, and the world map below Ultra.
  staticOff(name) {
    for (const s of name ? [this.statics[name]] : Object.values(this.statics)) {
      s.on.value = 0;
      s.map.value = null;
      if (s.target) { s.target.dispose(); s.target = null; }
    }
  }
};

// Moves `point` (a shadow camera's target) to the nearest whole texel across the sun's view, in the same axes a camera
// looking along -sunDir with world up builds (Object3D.lookAt). Every texel edge then sits on a lattice fixed in the
// world, so when a map's camera moves, static edges keep their texels instead of hopping between them each redraw.
const _snapX = new THREE.Vector3(), _snapY = new THREE.Vector3(), _worldUp = new THREE.Vector3(0, 1, 0);
export function snapToTexels(point, sunDir, texelM) {
  _snapX.crossVectors(_worldUp, sunDir);
  if (_snapX.lengthSq() < 1e-12) return point;   // sun straight overhead: lookAt picks other axes, leave it be
  _snapX.normalize();
  _snapY.crossVectors(sunDir, _snapX);
  const u = point.dot(_snapX), v = point.dot(_snapY);
  return point.addScaledVector(_snapX, Math.round(u / texelM) * texelM - u)
    .addScaledVector(_snapY, Math.round(v / texelM) * texelM - v);
}

// A static mesh casts into the static map instead of three's: off three's shadow pass, on the static layer.
export function castStaticShadow(obj) {
  obj.castShadow = false;
  obj.layers.enable(STATIC_SHADOW_LAYER);
  return obj;
}

// Every lit material gets the sun shade uniforms, and every fogged one the haze switch, as it builds. onBuild runs just
// before onBeforeCompile, so the game's own shader patches see them too; Material's onBuild does nothing and no
// material here sets one.
THREE.Material.prototype.onBuild = function (object, sh) {
  if (sh.fragmentShader.includes('#include <lights_fragment_begin>')) Object.assign(sh.uniforms, sunShade.uniforms);
  if (sh.fragmentShader.includes('#include <fog_fragment>')) sh.uniforms.uHazeOff = hazeOff;
};

// The lookups, in three's lights chunk (patched before any material compiles). The hills apply to the light that is the
// sun, fading in over WILD_LOOK.sunMatchDeg; the maps apply to the shadow-casting light, which is the sun.
{
  const [m0, m1] = WILD_LOOK.sunMatchDeg.map(d => Math.cos(d * Math.PI / 180).toFixed(5));
  const pars = THREE.ShaderChunk.lights_pars_begin;
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const atStart = 'vec3 geometryPosition = - vViewPosition;';
  const atShadow = `directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif`;
  if (chunk.split(atStart).length === 2 && chunk.split(atShadow).length === 2) {
    THREE.ShaderChunk.lights_pars_begin = pars + `
uniform vec3 uSunShadeSun;
uniform float uHorizonOn, uHorizonSoft, uStaticNearOn, uStaticWorldOn;
uniform sampler2D uHorizonMap, uStaticNearMap, uStaticWorldMap;
uniform vec4 uHorizonGrid, uHorizonTiles, uHorizonSun, uStaticNearParams, uStaticWorldParams;
uniform mat4 uStaticNearMatrix, uStaticWorldMatrix;
// Tinyworld's soft hill shadow at world point w: 0 shadowed, 1 lit (lit outside the baked grid or before the bake)
float sunShadeHills( vec3 w ) {
	if ( uHorizonOn < 0.5 ) return 1.0;
	vec2 g = ( w.xz - uHorizonGrid.xy ) * uHorizonGrid.z;   // in grid vertices
	if ( g.x < 0.0 || g.y < 0.0 || g.x > uHorizonGrid.w || g.y > uHorizonGrid.w ) return 1.0;
	float a = texture2D( uHorizonMap, ( uHorizonTiles.xy + g + 0.5 ) * uHorizonSun.zw ).r;
	float b = texture2D( uHorizonMap, ( uHorizonTiles.zw + g + 0.5 ) * uHorizonSun.zw ).r;
	float r = clamp( uHorizonSoft * ( uHorizonSun.y - mix( a, b, uHorizonSun.x ) ), 0.0, 1.0 );
	return r * r * ( 3.0 - 2.0 * r );
}
`;
    THREE.ShaderChunk.lights_fragment_begin = chunk.replace(atStart, `${atStart}
vec3 sunShadeW = ( geometryPosition - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix );   // world position (the view is rigid)
vec3 sunShadeView = normalize( ( viewMatrix * vec4( uSunShadeSun, 0.0 ) ).xyz );
float sunShadeTerrain = receiveShadow ? sunShadeHills( sunShadeW ) : 1.0;
float sunShade;   // per light; declared out here since three unrolls the loop without a scope per light`).replace(atShadow, `#endif
		sunShade = mix( 1.0, sunShadeTerrain, smoothstep( ${m0}, ${m1}, dot( directLight.direction, sunShadeView ) ) );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		if ( directLight.visible && receiveShadow ) {
			sunShade = min( sunShade, getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) );
			if ( uStaticNearOn > 0.5 || uStaticWorldOn > 0.5 ) {
				vec4 nearCoord = uStaticNearMatrix * vec4( sunShadeW, 1.0 );
				float nearShade = uStaticNearOn > 0.5 ? getShadow( uStaticNearMap, uStaticNearParams.xx, uStaticNearParams.y, uStaticNearParams.z, nearCoord ) : 1.0;
				// the world map shades only past the near map, handing over across the near map's fading edge
				vec2 nearEdge = min( nearCoord.xy, 1.0 - nearCoord.xy );
				float nearCover = uStaticNearOn * smoothstep( 0.0, ${SHADOW_EDGE_FADE.toFixed(4)}, min( nearEdge.x, nearEdge.y ) );
				float worldShade = uStaticWorldOn > 0.5 ? getShadow( uStaticWorldMap, uStaticWorldParams.xx, uStaticWorldParams.y, uStaticWorldParams.z, uStaticWorldMatrix * vec4( sunShadeW, 1.0 ) ) : 1.0;
				sunShade = min( sunShade, min( nearShade, mix( worldShade, 1.0, nearCover ) ) );
			}
		}
		#endif
		directLight.color *= sunShade;`);
  } else console.warn('Sun shade not applied: three\'s lights chunk changed');
}
// Night key light: fixed low direction after sunset; always present (0 by day) so shaders never recompile; follows the moon.
export const MOON_FALLBACK = new THREE.Vector3(Math.sin(0.35), Math.tan(35 * Math.PI / 180), -Math.cos(0.35)).normalize();
export const moon = new THREE.DirectionalLight(0xaebfe0, 0);
moon.position.copy(MOON_FALLBACK).multiplyScalar(100);
scene.add(moon);

export const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(4000, 4000),
  new THREE.MeshLambertMaterial({ color: 0x5c5f57 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;   // the flat city's ground when there is no terrain
scene.add(ground);
// teardownWorld's entry: the flat ground plane back as it starts (a city load hides it or drops it under water)
export function resetGroundPlane() { ground.visible = true; ground.position.y = 0; }

// HIGH-GRAPHICS MSAA: draw into a multisampled target, then a tone-mapping full-screen pass; low and VR draw directly.
export const msaa = {
  target: null, qScene: null, qCam: null, quad: null, _size: new THREE.Vector2(),

  ensure() {
    renderer.getDrawingBufferSize(this._size);
    const w = Math.max(1, this._size.x), h = Math.max(1, this._size.y);
    if (this.target === null) {
      const ext = renderer.extensions;
      // true: a half-float target (wanted and renderable); false: RGBA8 holding sRGB
      const half = MSAA_HALF_FLOAT && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
      this.target = new THREE.WebGLRenderTarget(w, h, {
        samples: MSAA_SAMPLES, type: half ? THREE.HalfFloatType : THREE.UnsignedByteType
      });
      if (!half) this.target.texture.colorSpace = THREE.SRGBColorSpace;
      if (this.quad === null) {
        const mat = new THREE.ShaderMaterial({
          uniforms: { tDiffuse: { value: null } },
          vertexShader: `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
          fragmentShader: `uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(tDiffuse, vUv);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
          depthTest: false, depthWrite: false
        });
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
        this.quad.frustumCulled = false;
        this.qScene = new THREE.Scene();
        this.qScene.add(this.quad);
        this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      }
      this.quad.material.uniforms.tDiffuse.value = this.target.texture;
    } else if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    return this.target;
  },

  render() {
    renderer.setRenderTarget(this.ensure());
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.qScene, this.qCam);
  },

  // free the GPU memory while Graphics is low
  dispose() {
    if (this.target === null) return;
    this.target.dispose();
    this.target = null;
  }
};

const _col = new THREE.Color();

// OSM colours are free text: accept hex and CSS names only, so Color.setStyle never warns.
export function cssColor(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase().replace(/\s+/g, '');
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(s)) return _col.setStyle(s).getHex();
  if (THREE.Color.NAMES[s] !== undefined) return THREE.Color.NAMES[s];
  return null;
}

// BUILD

// A size x size canvas of white fading out from the centre; stops are [offset 0..1, alpha] pairs (halos, blobs, sun).
export function radialAlphaCanvas(size, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [at, alpha] of stops) grad.addColorStop(at, `rgba(255,255,255,${alpha})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

// DETAIL: one switch every detail shader reads, so a Graphics change needs no recompile. graphics.apply (8a-render.js)
// sets it from DETAIL.on for the Graphics quality: 1 draws the detail, 0 doesn't.
export const detailOn = { value: 0 };

// Ground detail maps, one per channel, tiling: r grass, g asphalt, b concrete and bare ground. 0.5 leaves the colour.
function groundDetailMap() {
  const S = DETAIL.ground.texels, data = new Uint8Array(S * S * 4);
  const hash = (x, y, k) => {
    let h = Math.imul(((x % S) + S) % S, 374761393) + Math.imul(((y % S) + S) % S, 668265263) + Math.imul(k, 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  // value noise with period S, cells `c` texels wide (c divides S, so it tiles)
  const noise = (x, y, c, k) => {
    const fx = x / c, fy = y / c, ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const w = S / c, h = (i, j) => hash(((i % w) + w) % w, ((j % w) + w) % w, k);
    const a = h(ix, iy), b = h(ix + 1, iy), d = h(ix, iy + 1), e = h(ix + 1, iy + 1);
    return a + (b - a) * tx + (d - a) * ty + (a - b - d + e) * tx * ty;
  };
  const fbm = (x, y, c0, k) => {
    let v = 0, amp = 0.5, c = c0;
    for (let o = 0; o < 4 && c >= 2; o++, c /= 2, amp *= 0.5) v += amp * (noise(x, y, c, k + o) - 0.5);
    return v;
  };
  // cracks: random walks drawn into the asphalt
  const crack = new Float32Array(S * S);
  for (let n = 0; n < 7; n++) {
    let x = hash(n, 1, 7) * S, y = hash(n, 2, 7) * S, a = hash(n, 3, 7) * Math.PI * 2;
    for (let step = 0; step < 90; step++) {
      a += (hash(n, step, 8) - 0.5) * 0.9;
      x += Math.cos(a); y += Math.sin(a);
      const i = ((Math.round(y) % S + S) % S) * S + ((Math.round(x) % S + S) % S);
      crack[i] = 1;
    }
  }
  const to8 = v => Math.max(0, Math.min(255, Math.round((0.5 + v) * 255)));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, grain = hash(x, y, 1) - 0.5;
    // grass: blades as fine speckle, clumps and worn patches
    const grass = 0.55 * grain + 0.5 * fbm(x, y, 32, 10) + 0.3 * (noise(x, y, 4, 20) - 0.5);
    // asphalt: aggregate speckle, the odd light stone, tar patches, cracks
    const stone = hash(x, y, 2) > 0.985 ? 0.35 : 0;
    const asphalt = 0.35 * grain + stone + 0.35 * fbm(x, y, 64, 30) - 0.45 * crack[y * S + x];
    // concrete and bare ground: fine grain and blotchy stains
    const concrete = 0.22 * grain + 0.45 * fbm(x, y, 64, 40) + 0.15 * (noise(x, y, 8, 50) - 0.5);
    data[i] = to8(grass); data[i + 1] = to8(asphalt); data[i + 2] = to8(concrete); data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// The ground surfaces groundDetail knows, as the shader's uSurface.
export const SURFACE = { natural: 0, road: 1, path: 2 };
const SURFACE_STRENGTH = [DETAIL.ground.natural, DETAIL.ground.road, DETAIL.ground.path];
let detailMap = null;

// Adds the detail maps to a built-in lit material, keeping any onBeforeCompile it already has. Apply it last (outermost),
// so its cache key wraps the others'. It works just before alphamap_fragment, after every patch that sets the colour at
// color_fragment. `surface` is a SURFACE value; natural picks grass or bare ground by greenness.
export function groundDetail(mat, surface) {
  if (!detailMap) detailMap = groundDetailMap();
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  const G = DETAIL.ground, f = n => n.toFixed(3);
  const uniforms = { uDetailOn: detailOn, uDetailMap: { value: detailMap }, uSurface: { value: surface },
    uSurfaceStrength: { value: SURFACE_STRENGTH[surface] } };
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'varying vec3 vDetailPos;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  vDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uDetailOn, uSurface, uSurfaceStrength;\nuniform sampler2D uDetailMap;\nvarying vec3 vDetailPos;\n' +
      sh.fragmentShader.replace('#include <alphamap_fragment>', `
  if (uDetailOn > 0.5) {
    float dFade = 1.0 - smoothstep(${f(G.fade[0])}, ${f(G.fade[1])}, distance(vDetailPos, cameraPosition));
    if (dFade > 0.0) {
      vec3 dNear = texture2D(uDetailMap, vDetailPos.xz * ${f(1 / G.tile[0])}).rgb - 0.5;
      vec3 dFar = texture2D(uDetailMap, vDetailPos.xz * ${f(1 / G.tile[1])} + 0.37).rgb - 0.5;
      float dn, df;
      if (uSurface < 0.5) {
        float green = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * ${f(G.greenK)}, 0.0, 1.0);
        dn = mix(dNear.b, dNear.r, green); df = mix(dFar.b, dFar.r, green);
      } else if (uSurface < 1.5) { dn = dNear.g; df = dFar.g; }
      else { dn = dNear.b; df = dFar.b; }
      diffuseColor.rgb *= max(0.0, 1.0 + 2.0 * uSurfaceStrength * dFade * (dn + 0.6 * df));
    }
  }
#include <alphamap_fragment>`);
  };
  mat.customProgramCacheKey = () => prevKey.call(mat) + '|grounddetail';
  return mat;
}
// the flat ground plane (a city with no terrain) takes the bare-ground detail
groundDetail(ground.material, SURFACE.natural);

// GEOMETRY HELPERS

// Table hexes are authored as displayed, so convert from sRGB like material colours.
export function rgb(hex) {
  _col.setHex(hex);
  return [_col.r, _col.g, _col.b];
}

export function newBuf() { return { pos: [], col: [] }; }
const NO_WIN = [0, 0, 0];
// DETAIL prelit corners: metres to an inside corner (start of the wall, end of it); this far means none.
export const NO_CORNER = 1e4;
// A window wall's distances to inside corners: from b.edge (origin, direction, length, which ends are inside corners).
function cornerOf(b, p, out, o) {
  const e = b.edge;
  if (!e) { out[o] = out[o + 1] = NO_CORNER; return; }
  const s = (p[0] - e.ox) * e.ux + (p[2] - e.oz) * e.uz;
  out[o] = e.c0 ? s : NO_CORNER;
  out[o + 1] = e.c1 ? e.L - s : NO_CORNER;
}
const _corner = new Float64Array(6);

// `ref` is the direction the face should point; winding is fixed to match.
export function pushTri(b, p0, p1, p2, c, ref) {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const flip = (nx * ref[0] + ny * ref[1] + nz * ref[2]) < 0;
  const q1 = flip ? p2 : p1, q2 = flip ? p1 : p2;
  b.pos.push(p0[0], p0[1], p0[2], q1[0], q1[1], q1[2], q2[0], q2[1], q2[2]);
  b.col.push(c[0], c[1], c[2], c[0], c[1], c[2], c[0], c[1], c[2]);
  // FACADE: outer walls carry [baseY, topY, seed] and, with b.corner, metres to inside corners; every other face zeros.
  if (b.win) {
    const wall = c === b.winCol && ref[1] === 0, w = wall ? b.winData : NO_WIN;
    b.win.push(w[0], w[1], w[2], w[0], w[1], w[2], w[0], w[1], w[2]);
    if (b.corner) {
      if (wall) { cornerOf(b, p0, _corner, 0); cornerOf(b, q1, _corner, 2); cornerOf(b, q2, _corner, 4); }
      else _corner.fill(NO_CORNER);
      for (let k = 0; k < 6; k++) b.corner.push(_corner[k]);
    }
  }
}

export function pushQuad(b, p0, p1, p2, p3, c, ref) {
  pushTri(b, p0, p1, p2, c, ref);
  pushTri(b, p0, p2, p3, c, ref);
}

export function bufGeom(b) {
  if (!b.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  if (b.win) g.setAttribute('win', new THREE.Float32BufferAttribute(b.win, 3));
  if (b.corner) g.setAttribute('corner', new THREE.Float32BufferAttribute(b.corner, 2));
  g.computeVertexNormals();
  return g;
}

export function tint(g, c) {
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c[0]; arr[i * 3 + 1] = c[1]; arr[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// mergeGeometries rejects mixed indexed/non-indexed input, so flatten all.
export function nonIndexed(g) {
  if (!g.index) return g;
  const flat = g.toNonIndexed();
  g.dispose();
  return flat;
}

export const UP = [0, 1, 0];

// Rounds the outer side of a bend, from the end of one stretch of ribbon to the start of the next. `from` and `to` are
// the directions of the two stretches in radians, and `h` is half the ribbon's width.
function pushBend(b, x, y, z, from, to, h, c) {
  // wrapAngle gives 0 to a full turn, so the half turn shift makes it -PI to PI, the short way round
  const turn = wrapAngle(to - from + Math.PI) - Math.PI;
  const steps = Math.ceil(Math.abs(turn) / BEND_STEP);
  // turning one way opens the gap on the other side
  const outer = from - Math.sign(turn) * Math.PI / 2;
  const rim = k => { const a = outer + turn * k / steps; return [x + Math.cos(a) * h, y, z + Math.sin(a) * h]; };
  for (let k = 0; k < steps; k++) pushTri(b, [x, y, z], rim(k), rim(k + 1), c, UP);
}

// A strip `width` wide along `pts`, with its bends filled in. A loop is joined where it closes too.
export function ribbon(b, pts, width, y, c) {
  const h = Math.max(width, 0.6) / 2;
  const [first, last] = [pts[0], pts[pts.length - 1]];
  const isLoop = pts.length > 2 && Math.hypot(last[0] - first[0], last[1] - first[1]) < 0.05;
  let firstHeading = null, heading = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = -dz / len * h, nz = dx / len * h;
    pushQuad(b,
      [x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz],
      [x1 - nx, y, z1 - nz], [x0 - nx, y, z0 - nz], c, UP);
    const next = Math.atan2(dz, dx);
    if (heading === null) firstHeading = next;
    else pushBend(b, x0, y, z0, heading, next, h, c);
    heading = next;
  }
  if (isLoop && heading !== null) pushBend(b, first[0], y, first[1], heading, firstHeading, h, c);
}

export function areaGeom(pts, y, c) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
  shape.closePath();
  let g;
  try { g = new THREE.ShapeGeometry(shape, 1); } catch (e) { return null; }
  if (!g.attributes.position || g.attributes.position.count < 3) { g.dispose(); return null; }
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  g.deleteAttribute('uv');
  return tint(nonIndexed(g), c);
}

// GROUND CELLS: a static mesh regrouped into square cells of `size` metres; each frame draws only the runs of cells in view.

// Non-indexed triangles by cell, kept in order inside each cell; `clip` cuts them at the cell lines, else each goes by its centre.
function cellSplitFlat(g, clip, S) {
  const names = Object.keys(g.attributes);
  if (names.some(n => !(g.attributes[n].array instanceof Float32Array) || g.attributes[n].normalized)) return null;
  const src = names.map(n => g.attributes[n].array), size = names.map(n => g.attributes[n].itemSize);
  let K = 0, po = 0;
  names.forEach((n, a) => { if (n === 'position') po = K; K += size[a]; });
  const P = g.attributes.position.array, nTri = g.attributes.position.count / 3;
  // cells live on a dense grid over the mesh's extent; `cellOf` maps a grid square to its cell, made on first use
  let gx0 = Infinity, gz0 = Infinity, gx1 = -Infinity, gz1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    if (P[i] < gx0) gx0 = P[i]; if (P[i] > gx1) gx1 = P[i];
    if (P[i + 2] < gz0) gz0 = P[i + 2]; if (P[i + 2] > gz1) gz1 = P[i + 2];
  }
  const cx0g = Math.floor(gx0 / S), cz0g = Math.floor(gz0 / S), gw = Math.floor(gx1 / S) - cx0g + 1;
  const cellOf = new Int32Array(gw * (Math.floor(gz1 / S) - cz0g + 1)).fill(-1), cellX = [], cellZ = [], cellN = [];
  const cellAt = (cx, cz) => {
    const k = (cz - cz0g) * gw + cx - cx0g;
    if (cellOf[k] < 0) { cellOf[k] = cellN.length; cellX.push(cx); cellZ.push(cz); cellN.push(0); }
    return cellOf[k];
  };
  const rec = v => {
    const r = new Float64Array(K);
    for (let a = 0, o = 0; a < src.length; a++) for (let c = 0; c < size[a]; c++) r[o++] = src[a][v * size[a] + c];
    return r;
  };
  // the point where edge p-q crosses axis value c, always taken from its lower end so both cells get the same point
  const cut = (p, q, ax, c) => {
    if (p[po + ax] > q[po + ax]) { const t = p; p = q; q = t; }
    const t = (c - p[po + ax]) / (q[po + ax] - p[po + ax]), r = new Float64Array(K);
    for (let k = 0; k < K; k++) r[k] = p[k] + t * (q[k] - p[k]);
    r[po + ax] = c;
    return r;
  };
  // the part of a convex polygon on one side of the line where axis ax equals c (Sutherland-Hodgman)
  const keepSide = (poly, ax, c, above) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ina = above ? a[po + ax] >= c : a[po + ax] <= c, inb = above ? b[po + ax] >= c : b[po + ax] <= c;
      if (ina) out.push(a);
      if (ina !== inb) out.push(cut(a, b, ax, c));
    }
    return out;
  };
  const triCell = new Int32Array(nTri), pieces = [];
  for (let t = 0; t < nTri; t++) {
    const o = t * 9;
    if (!clip) {
      const ci = cellAt(Math.floor((P[o] + P[o + 3] + P[o + 6]) / 3 / S), Math.floor((P[o + 2] + P[o + 5] + P[o + 8]) / 3 / S));
      triCell[t] = ci; cellN[ci] += 3; continue;
    }
    const minX = Math.min(P[o], P[o + 3], P[o + 6]), maxX = Math.max(P[o], P[o + 3], P[o + 6]);
    const minZ = Math.min(P[o + 2], P[o + 5], P[o + 8]), maxZ = Math.max(P[o + 2], P[o + 5], P[o + 8]);
    const cx0 = Math.floor(minX / S), cx1 = Math.max(cx0, Math.ceil(maxX / S) - 1);
    const cz0 = Math.floor(minZ / S), cz1 = Math.max(cz0, Math.ceil(maxZ / S) - 1);
    if (cx0 === cx1 && cz0 === cz1) { const ci = cellAt(cx0, cz0); triCell[t] = ci; cellN[ci] += 3; continue; }
    triCell[t] = -1;
    const tri = [rec(t * 3), rec(t * 3 + 1), rec(t * 3 + 2)], list = [];
    for (let cx = cx0; cx <= cx1; cx++) {
      let col = cx > cx0 ? keepSide(tri, 0, cx * S, true) : tri;
      if (cx < cx1) col = keepSide(col, 0, (cx + 1) * S, false);
      if (col.length < 3) continue;
      for (let cz = cz0; cz <= cz1; cz++) {
        let pc = cz > cz0 ? keepSide(col, 2, cz * S, true) : col;
        if (cz < cz1) pc = keepSide(pc, 2, (cz + 1) * S, false);
        if (pc.length < 3) continue;
        const ci = cellAt(cx, cz), fan = [];
        for (let i = 1; i < pc.length - 1; i++) fan.push(pc[0], pc[i], pc[i + 1]);
        cellN[ci] += fan.length;
        list.push(ci, fan);
      }
    }
    pieces.push(list);
  }
  // cells in row order: each one's first vertex, then where every whole triangle and every cut piece lands
  const n = cellN.length, order = cellN.map((_, i) => i).sort((a, b) => cellZ[a] - cellZ[b] || cellX[a] - cellX[b]);
  const cur = new Int32Array(n), cells = new Float64Array(n * 8);
  let total = 0;
  order.forEach((ci, k) => { cur[ci] = total; cells[k * 8] = total; cells[k * 8 + 1] = cellN[ci]; total += cellN[ci]; });
  const at = new Int32Array(nTri), cutAt = [];
  for (let t = 0, pk = 0; t < nTri; t++) {
    const ci = triCell[t];
    if (ci >= 0) { at[t] = cur[ci]; cur[ci] += 3; continue; }
    at[t] = -1;
    const list = pieces[pk++];
    for (let i = 0; i < list.length; i += 2) for (const r of list[i + 1]) cutAt.push(cur[list[i]]++, r);
  }
  const out = size.map(sz => new Float32Array(total * sz));
  for (let a = 0, ro = 0; a < src.length; ro += size[a], a++) {
    const from = src[a], to = out[a], sz = size[a], span = 3 * sz;
    for (let t = 0; t < nTri; t++) {
      if (at[t] < 0) continue;
      const f = t * span, d = at[t] * sz;
      for (let k = 0; k < span; k++) to[d + k] = from[f + k];
    }
    for (let i = 0; i < cutAt.length; i += 2) {
      const d = cutAt[i] * sz, r = cutAt[i + 1];
      for (let k = 0; k < sz; k++) to[d + k] = r[ro + k];
    }
  }
  // each cell's box from the positions it ended up with
  const pos = out[names.indexOf('position')];
  for (let k = 0; k < n; k++) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let v = cells[k * 8] * 3, e = v + cells[k * 8 + 1] * 3; v < e; v += 3) {
      const x = pos[v], y = pos[v + 1], z = pos[v + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    cells[k * 8 + 2] = x0; cells[k * 8 + 3] = y0; cells[k * 8 + 4] = z0;
    cells[k * 8 + 5] = x1; cells[k * 8 + 6] = y1; cells[k * 8 + 7] = z1;
  }
  const geometry = new THREE.BufferGeometry();
  names.forEach((nm, a) => geometry.setAttribute(nm, new THREE.BufferAttribute(out[a], size[a])));
  return { geometry, cells };
}

// Indexed triangles regrouped by the cell of their centre, kept in their order inside each cell (for height meshes).
function cellSplitIndexed(g, S) {
  const P = g.attributes.position.array, I = g.index.array, nTri = I.length / 3;
  const keyIdx = new Map(), cellX = [], cellZ = [], cellN = [], triCell = new Int32Array(nTri);
  for (let t = 0; t < nTri; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const cx = Math.floor((P[a] + P[b] + P[c]) / 3 / S), cz = Math.floor((P[a + 2] + P[b + 2] + P[c + 2]) / 3 / S);
    const key = (cx + 32768) * 65536 + cz + 32768;
    let i = keyIdx.get(key);
    if (i === undefined) { i = cellN.length; keyIdx.set(key, i); cellX.push(cx); cellZ.push(cz); cellN.push(0); }
    triCell[t] = i;
    cellN[i] += 3;
  }
  const n = cellN.length, order = cellN.map((_, i) => i).sort((a, b) => cellZ[a] - cellZ[b] || cellX[a] - cellX[b]);
  const cur = new Int32Array(n), slot = new Int32Array(n), cells = new Float64Array(n * 8);
  let total = 0;
  order.forEach((ci, k) => {
    cur[ci] = total; slot[ci] = k * 8;
    cells.set([total, cellN[ci], Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], k * 8);
    total += cellN[ci];
  });
  const J = new I.constructor(I.length);
  for (let t = 0; t < nTri; t++) {
    const ci = triCell[t], o = slot[ci];
    for (let k = 0; k < 3; k++) {
      const v = I[t * 3 + k], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      J[cur[ci]++] = v;
      if (x < cells[o + 2]) cells[o + 2] = x; if (y < cells[o + 3]) cells[o + 3] = y; if (z < cells[o + 4]) cells[o + 4] = z;
      if (x > cells[o + 5]) cells[o + 5] = x; if (y > cells[o + 6]) cells[o + 6] = y; if (z > cells[o + 7]) cells[o + 7] = z;
    }
  }
  g.setIndex(new THREE.BufferAttribute(J, 1));
  return cells;
}

const _cellFrustum = new THREE.Frustum(), _cellView = new THREE.Matrix4(), _cellBox = new THREE.Box3();

// Regroups the mesh by cell and hooks its draw: the first run of cells in view through three, the rest as plain GL draws.
// `clip` is for flat layers whose overlaps differ in colour, where the draw order must hold across cell lines too.
export function cellCull(mesh, clip = false, size = GROUND_CELL_M) {
  let g = mesh.geometry, cells;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (g.index) cells = cellSplitIndexed(g, size);
  else {
    const split = cellSplitFlat(g, clip, size);
    if (!split) return mesh;
    split.geometry.boundingSphere = g.boundingSphere.clone();
    g.dispose();
    mesh.geometry = g = split.geometry;
    cells = split.cells;
  }
  const n = cells.length / 8;
  if (n < 2) return mesh;
  const runs = [], idx = g.index;
  mesh.onBeforeRender = (renderer, scene, camera, geometry) => {
    _cellFrustum.setFromProjectionMatrix(_cellView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    runs.length = 0;
    for (let o = 0; o < cells.length; o += 8) {
      _cellBox.min.set(cells[o + 2], cells[o + 3], cells[o + 4]);
      _cellBox.max.set(cells[o + 5], cells[o + 6], cells[o + 7]);
      if (!_cellFrustum.intersectsBox(_cellBox)) continue;
      const s = cells[o], e = s + cells[o + 1];
      if (runs.length && runs[runs.length - 1] === s) runs[runs.length - 1] = e;
      else runs.push(s, e);
    }
    geometry.drawRange.start = runs.length ? runs[0] : 0;
    geometry.drawRange.count = runs.length ? runs[1] - runs[0] : 0;
  };
  mesh.onAfterRender = (renderer, scene, camera, geometry) => {
    if (runs.length > 2) {
      const gl = renderer.getContext();
      const type = idx ? (idx.array instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT) : 0;
      for (let r = 2; r < runs.length; r += 2) {
        const count = runs[r + 1] - runs[r];
        if (idx) gl.drawElements(gl.TRIANGLES, count, type, runs[r] * idx.array.BYTES_PER_ELEMENT);
        else gl.drawArrays(gl.TRIANGLES, runs[r], count);
        renderer.info.update(count, gl.TRIANGLES, 1);
      }
    }
    geometry.drawRange.start = 0;
    geometry.drawRange.count = Infinity;
  };
  return mesh;
}

export function box(w, h, d, x, y, z, yaw, c) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.deleteAttribute('uv');
  if (yaw) g.rotateY(yaw);
  g.translate(x, y, z);
  return tint(nonIndexed(g), c);
}

export function cyl(rt, rb, h, x, y, z, c) {
  const g = new THREE.CylinderGeometry(rt, rb, h, 6);
  g.deleteAttribute('uv');
  g.translate(x, y + h / 2, z);
  return tint(nonIndexed(g), c);
}

// SHARED ADAPTERS: the Arena's perf helper; below it, City-only data (places, painted water) its provider reads.

export const perf = {
  // set by graphics.apply: Graphics low, and the LOD distances that go with the setting
  lowPower: startLowPower,
  npcLodDist: startLowPower ? LOW_NPC_LOD_DIST : HIGH_NPC_LOD_DIST,
  farStatDist: startLowPower ? LOW_FAR_STAT_DIST : HIGH_FAR_STAT_DIST,
  // Upload the first n instances; on low only the changed span, merged with ranges still waiting for a draw.
  instances(mesh, n) {
    mesh.count = n;
    mesh.visible = n > 0;
    if (n === 0) return;
    const attr = mesh.instanceMatrix;
    if (!this.lowPower) {
      attr._sent = null;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * 16);
      attr.needsUpdate = true;
      return;
    }
    const a = attr.array, len = n * 16;
    let sent = attr._sent;
    if (!sent || sent.length !== a.length) sent = attr._sent = new Float32Array(a.length).fill(NaN);
    let lo = 0;
    while (lo < len && a[lo] === sent[lo]) lo++;
    if (lo === len) return;
    let hi = len - 1;
    while (hi > lo && a[hi] === sent[hi]) hi--;
    lo -= lo % 16;
    hi += 16 - (hi % 16);   // exclusive end, whole matrices
    sent.set(a.subarray(lo, hi), lo);
    const pending = attr.updateRanges;
    for (let i = 0; i < pending.length; i++) {
      const r = pending[i];
      if (r.start < lo) lo = r.start;
      if (r.start + r.count > hi) hi = r.start + r.count;
    }
    attr.clearUpdateRanges();
    attr.addUpdateRange(lo, hi - lo);
    attr.needsUpdate = true;
  },
  instanceColors(mesh, n) {
    const attr = mesh.instanceColor;
    if (!attr || n === 0) return;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * 3);
    attr.needsUpdate = true;
  },
  setText(el, str) {
    if (!el || el._lastTxt === str) return;
    el._lastTxt = str;
    el.textContent = str;
  }
};

// IO HALF (no gfx references)

function placeKindOf(tags) {
  for (const key of PLACE_KEYS) {
    const kind = tags[key] && PLACE_OF[`${key}=${tags[key]}`];
    if (kind) return kind;
  }
  return null;
}


export async function geocode(query) {
  const url = `${NOMINATIM_URL}?q=${encodeURIComponent(query)}&format=json&limit=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocoder returned ${res.status}.`);
  const hits = await res.json();
  if (!hits.length) throw new Error('No match for that address.');
  return {
    lat: parseFloat(hits[0].lat),
    lon: parseFloat(hits[0].lon),
    label: hits[0].display_name
  };
}

// One attempt on one mirror; a `fatal` error (bad query) ends the search, `cancel` aborts it when another mirror won.
async function overpassTry(url, query, cancel) {
  const host = new URL(url).hostname;
  const ctrl = new AbortController();
  if (cancel) cancel.addEventListener('abort', () => ctrl.abort(), { once: true });
  const timer = setTimeout(() => ctrl.abort(), OVERPASS_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      signal: ctrl.signal
    });
    if (res.status === 400) {
      throw Object.assign(new Error('Overpass rejected the query.'), { fatal: true });
    }
    if (!res.ok) throw new Error(`${host} returned ${res.status}`);
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError') {
      if (cancel && cancel.aborted) throw Object.assign(new Error(`${host} cancelled`), { cancelled: true });
      throw new Error(`${host} timed out`);
    }
    if (err instanceof TypeError) throw new Error(`${host} unreachable`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Each mirror once, in order; a slow one gets the next asked alongside it; first answer wins; rejects if all fail.
function overpassHedged(q, radius, onNote, prevErr) {
  return new Promise((resolve, reject) => {
    const cancel = new AbortController();
    const hosts = OVERPASS_MIRRORS.map(u => new URL(u).hostname);
    let next = 0, running = 0, settled = false, lastErr = prevErr, hedge = 0;
    const slow = [];
    const end = () => { settled = true; clearTimeout(hedge); cancel.abort(); };

    const launch = why => {
      if (settled || next >= OVERPASS_MIRRORS.length) return;
      const k = next++;
      const host = hosts[k];
      if (why === 'hedge') onNote(`${slow.join(' and ')} has not answered in ${OVERPASS_HEDGE_MS / 1000} s. ` +
        `Also asking ${host} within ${radius} m…`, false);
      else onNote(lastErr
        ? `${lastErr.message}. Trying ${host} within ${radius} m…`
        : `Asking ${host} for everything within ${radius} m…`, !!lastErr);
      running++;
      slow.push(host);
      armHedge();
      overpassTry(OVERPASS_MIRRORS[k], q, cancel.signal).then(json => {
        if (settled) return;
        end();
        resolve(json);
      }, err => {
        running--;
        slow.splice(slow.indexOf(host), 1);
        if (settled) return;
        if (err.fatal) { end(); reject(err); return; }
        lastErr = err;
        if (next < OVERPASS_MIRRORS.length && running < OVERPASS_MAX_PARALLEL) launch('failed');
        else if (running === 0) { end(); reject(lastErr); }
      });
    };

    // the hedge clock restarts with every launch
    const armHedge = () => {
      clearTimeout(hedge);
      if (next >= OVERPASS_MIRRORS.length) return;
      hedge = setTimeout(() => {
        if (running < OVERPASS_MAX_PARALLEL) launch('hedge');
      }, OVERPASS_HEDGE_MS);
    };

    launch('first');
  });
}

// Every mirror at the widest radius, then shrink and repeat (covers 429 and 504).
export async function fetchBuildings(lat, lon, ladder, onNote) {
  let lastErr = null;

  for (const radius of ladder) {
    const dLat = radius / 110540;
    const dLon = radius / (111320 * Math.cos(lat * Math.PI / 180));
    const bbox = [lat - dLat, lon - dLon, lat + dLat, lon + dLon]
      .map(v => v.toFixed(6)).join(',');

    // One trip for every layer. `out geom` inlines way/member coordinates.
    const q = `[out:json][timeout:${OVERPASS_QUERY_TIMEOUT}];(` +
      `way["building"](${bbox});relation["building"](${bbox});` +
      `way["highway"](${bbox});` +
      `way["natural"="water"](${bbox});relation["natural"="water"](${bbox});` +
      `way["waterway"](${bbox});` +
      `way["landuse"~"^(${LANDUSE_RE})$"](${bbox});relation["landuse"~"^(${LANDUSE_RE})$"](${bbox});` +
      `way["leisure"~"^(${LEISURE_RE})$"](${bbox});relation["leisure"~"^(${LEISURE_RE})$"](${bbox});` +
      `way["natural"="wetland"](${bbox});way["natural"="scrub"](${bbox});way["natural"="sand"](${bbox});` +
      `way["natural"="tree_row"](${bbox});` +
      `way["barrier"~"^(${BARRIER_RE})$"](${bbox});` +
      `node["natural"="tree"](${bbox});` +
      `node["amenity"](${bbox});node["shop"](${bbox});node["healthcare"](${bbox});` +
      PLACE_KEYS.map(k => `way["${k}"~"^(${PLACE_RE[k]})$"](${bbox});` +
        `relation["${k}"~"^(${PLACE_RE[k]})$"](${bbox});`).join('') +
      `node["highway"="street_lamp"](${bbox});` +
      `node["emergency"="fire_hydrant"](${bbox});` +
      `node["entrance"](${bbox});` +
      `);out geom;`;

    try {
      // not kept: a dense response runs to hundreds of MB; load() keeps only the features
      const json = await overpassHedged(q, radius, onNote, lastErr);
      return { json, radius };
    } catch (err) {
      if (err.fatal) throw err;
      lastErr = err;
    }
  }

  const min = ladder[ladder.length - 1];
  throw new Error(
    `Every mirror failed, down to a ${min} m radius. Last: ${lastErr.message}.`
  );
}

// The suggested place a query names, by its query or by its label (what the address box shows after a load), or null.
export function cityFileFor(query) {
  const q = query.trim().toLowerCase();
  for (const [pick, entry] of Object.entries(CITY_FILES)) {
    if (pick.toLowerCase() === q || entry.label.toLowerCase() === q) return entry;
    if (entry.aliases && entry.aliases.some(a => a.toLowerCase() === q)) return entry;
  }
  return null;
}

// A gzipped file's contents as a Response. A host that labels .gz files `Content-Encoding: gzip` has the browser unzip
// them already, so the bytes decide (gzip starts 1f 8b), not the file name.
function gunzipped(buffer) {
  const [first, second] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  const isGzip = first === 0x1f && second === 0x8b;   // true: still zipped, false: already unzipped by the browser
  return new Response(isGzip ? new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip')) : buffer);
}

// The file's Overpass JSON, or null when it is missing, unreachable or not map data (a host's "not found" page).
export async function fetchCityFile(file) {
  try {
    const res = await fetch(CITY_FILE_DIR + file);
    if (!res.ok) return null;
    const json = await gunzipped(await res.arrayBuffer()).json();
    return json && Array.isArray(json.elements) ? json : null;
  } catch (err) {
    return null;
  }
}

// PARSING

// "24", "24 m", "78'", "7'4\"", "23.5 metres" -> meters, or null
export function parseLength(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  // feet, with an optional inches part: 78', 7'4", 7 ft 4 in
  const imp = s.match(/^([\d.]+)\s*(?:'|ft|feet)\s*(?:([\d.]+)\s*(?:"|''|in|inch(?:es)?)\s*)?$/i);
  if (imp) {
    const v = parseFloat(imp[1]) * 0.3048 + (imp[2] ? parseFloat(imp[2]) * 0.0254 : 0);
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  const m = s.match(/^([\d.]+)/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

// Ground to top in metres as mapped, or null when the map gives neither a height nor a floor count.
export function mappedHeightOf(tags) {
  // these are ground-to-top already, so they win; est_height ranks above a levels guess
  const direct = parseLength(tags.height)
    ?? parseLength(tags['building:height'])
    ?? parseLength(tags.est_height);
  if (direct) return direct;
  const lv = parseLength(tags['building:levels']);
  if (lv) {
    // roof:height/roof:levels describe the roof alone, stacked on the walls
    const roof = parseLength(tags['roof:height'])
      ?? (parseLength(tags['roof:levels']) ?? 0) * METERS_PER_LVL;
    return lv * METERS_PER_LVL + roof;
  }
  return null;
}

// The mapped height, else a guess from the footprint's area in square metres.
export function heightOf(tags, area) {
  const guessedLevels = area < SMALL_BUILDING_M2 ? SMALL_BUILDING_LEVELS : DEFAULT_LEVELS;
  return mappedHeightOf(tags) ?? guessedLevels * METERS_PER_LVL;
}

export function minHeightOf(tags) {
  return parseLength(tags.min_height) ?? (parseLength(tags['building:min_level']) ?? 0) * METERS_PER_LVL;
}

// Local equirectangular projection about (lat0, lon0). Meters, y-up, -z north.
export function makeProjector(lat0, lon0) {
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180);
  const kz = 110540;
  return (lat, lon) => [(lon - lon0) * kx, -(lat - lat0) * kz];
}

function geometriesOf(el) {
  if (el.type === 'way' && el.geometry) return [el.geometry];
  if (el.type === 'relation' && el.members) {
    return el.members.filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry);
  }
  return [];
}

function closedGeom(g) {
  if (!g || g.length < 4) return false;
  const a = g[0], b = g[g.length - 1];
  return Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lon - b.lon) < 1e-9;
}

// Building polygons as { pts, holes? }; closed inner ways become courtyards, split ones are skipped.
function buildingPolysOf(el, project) {
  const polys = geometriesOf(el)
    .map(g => ({ pts: cleanPts(g, project, true), holes: [] }))
    .filter(p => p.pts.length >= 3);
  if (el.type === 'relation' && el.members) {
    for (const m of el.members) {
      if (m.role !== 'inner' || !closedGeom(m.geometry)) continue;
      const h = cleanPts(m.geometry, project, true);
      if (h.length < 3) continue;
      const host = polys.find(p => pointInRing(p.pts, h[0][0], h[0][1]));
      if (host) host.holes.push(h);
    }
  }
  for (const p of polys) if (!p.holes.length) delete p.holes;
  return polys;
}

function cleanPts(geom, project, closed) {
  const p = [];
  for (const n of geom) {
    const q = project(n.lat, n.lon);
    const last = p[p.length - 1];
    if (!last || Math.abs(last[0] - q[0]) > 1e-4 || Math.abs(last[1] - q[1]) > 1e-4) p.push(q);
  }
  if (closed && p.length > 2) {
    const a = p[0], b = p[p.length - 1];
    if (Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4) p.pop();
  }
  return p;
}

function areaKindOf(tags) {
  for (const key of AREA_KEYS) {
    const v = tags[key];
    if (v && AREA_COLOR[v] != null) return v;
  }
  return null;
}

export function featuresFrom(json, project) {
  const f = {
    buildings: [], roads: [], areas: [], waterways: [],
    trees: [], barriers: [], pois: [], props: [], entrances: [], places: []
  };

  for (const el of json.elements || []) {
    const tags = el.tags || {};

    if (el.type === 'node') {
      const [x, z] = project(el.lat, el.lon);
      if (tags.entrance) f.entrances.push({ x, z, main: tags.entrance === 'main' });
      if (tags.natural === 'tree') { f.trees.push({ x, z, tags }); continue; }
      if (tags.highway === 'street_lamp') { f.props.push({ x, z, kind: 'lamp' }); continue; }
      if (tags.emergency === 'fire_hydrant') { f.props.push({ x, z, kind: 'hydrant' }); continue; }
      if (tags.amenity === 'bench') { f.props.push({ x, z, kind: 'bench' }); continue; }
      if (tags.amenity || tags.shop || tags.healthcare) {
        const label = signLabel(tags);
        if (label) f.pois.push({ x, z, label });
        const kind = placeKindOf(tags);
        if (kind) f.places.push({ x, z, kind, name: label });
      }
      continue;
    }

    // An outlined place sits at its bounds centre; a bare campus (no building) gets a POI sign.
    const pkind = placeKindOf(tags);
    if (pkind) {
      const c = centreOf(el, project);
      if (c) {
        const label = signLabel(tags);
        f.places.push({ x: c[0], z: c[1], kind: pkind, name: label });
        if (!tags.building && label) f.pois.push({ x: c[0], z: c[1], label });
      }
    }

    if (tags.building) {
      for (const p of buildingPolysOf(el, project)) {
        f.buildings.push(p.holes ? { pts: p.pts, holes: p.holes, tags } : { pts: p.pts, tags });
      }
      continue;
    }

    if (tags.highway && ROAD_WIDTH[tags.highway]) {
      const pts = cleanPts(el.geometry || [], project, false);
      if (pts.length >= 2) {
        f.roads.push({
          pts, kind: tags.highway, width: parseLength(tags.width),
          oneway: tags.oneway === 'yes' || tags.oneway === '1' || tags.oneway === '-1' || tags.oneway === 'true' ||
            tags.junction === 'roundabout',
          lanes: parseInt(tags.lanes, 10) || null
        });
      }
      continue;
    }

    if (tags.barrier && BARRIER[tags.barrier]) {
      const pts = cleanPts(el.geometry || [], project, false);
      if (pts.length >= 2) f.barriers.push({ pts, kind: tags.barrier, height: parseLength(tags.height) });
      continue;
    }

    if (tags.natural === 'tree_row') {
      const pts = cleanPts(el.geometry || [], project, false);
      if (pts.length >= 2) {
        let carry = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
          const seg = Math.hypot(x1 - x0, z1 - z0);
          if (seg < 1e-3) continue;
          for (let d = TREE_ROW_SPACING - carry; d < seg; d += TREE_ROW_SPACING) {
            const t = d / seg;
            f.trees.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, tags });
          }
          carry = (carry + seg) % TREE_ROW_SPACING;
        }
      }
      continue;
    }

    if (tags.waterway && WATERWAY_WIDTH[tags.waterway]) {
      const pts = cleanPts(el.geometry || [], project, false);
      if (pts.length >= 2) {
        f.waterways.push({ pts, width: parseLength(tags.width) ?? WATERWAY_WIDTH[tags.waterway] });
      }
      continue;
    }

    const kind = areaKindOf(tags);
    if (kind) {
      for (const g of geometriesOf(el)) {
        const pts = cleanPts(g, project, true);
        if (pts.length >= 3) f.areas.push({ pts, kind });
      }
    }
  }

  // big areas first so a pitch inside a park still reads on top of it
  f.areas.sort((a, b) => Math.abs(ringArea(b.pts)) - Math.abs(ringArea(a.pts)));
  return f;
}

function centreOf(el, project) {
  const b = el.bounds;
  if (b) return project((b.minlat + b.maxlat) / 2, (b.minlon + b.maxlon) / 2);
  const g = el.geometry;
  if (g && g.length) {
    let lat = 0, lon = 0;
    for (const p of g) { lat += p.lat; lon += p.lon; }
    return project(lat / g.length, lon / g.length);
  }
  return null;
}

function prettify(v) {
  return String(v).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
}

export function signLabel(tags) {
  if (tags.name) return tags.name;
  if (tags.brand) return tags.brand;
  if (tags.operator) return tags.operator;
  if (tags.shop && tags.shop !== 'yes') return prettify(tags.shop);
  if (tags.amenity && tags.amenity !== 'yes') return prettify(tags.amenity);
  return null;
}

// Tiles resampled into the grid; null if any is missing. Tile bytes are decoded directly (decodePng), never through a
// canvas, so browser fingerprinting protection (Brave's farbling) cannot noise the heights.
export async function fetchTerrain(lat, lon, radius, onNote = () => { }) {
  const half = radius + ELEV_MARGIN;
  const kx = 111320 * Math.cos(lat * Math.PI / 180), kz = 110540;
  const dLat = half / kz, dLon = half / kx;

  let z = TERRAIN_MAX_Z, x0, x1, y0, y1;
  for (; ;) {
    const nw = tileOf(lat + dLat, lon - dLon, z);
    const se = tileOf(lat - dLat, lon + dLon, z);
    x0 = Math.floor(nw.x); x1 = Math.floor(se.x);
    y0 = Math.floor(nw.y); y1 = Math.floor(se.y);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= TERRAIN_MAX_TILES) break;
    if (z <= TERRAIN_MIN_Z) { onNote('The area needs too many tiles.'); return null; }
    z--;
  }

  // Heights in metres for the whole tile block, row-major, W x H pixels.
  const cols = x1 - x0 + 1, rows = y1 - y0 + 1, P = TERRAIN_TILE_PX;
  const W = cols * P, H = rows * P;
  const raw = new Float32Array(W * H);

  let got = 0;
  const total = cols * rows;
  onNote(`Downloading ${total} height tiles at zoom ${z}…`);
  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), TERRAIN_TIMEOUT_MS);
  const jobs = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      jobs.push(fetchTile(`${TERRAIN_URL}/${z}/${tx}/${ty}.png`, cancel.signal).then(img => {
        if (!img) return;
        if (img.width !== P || img.height !== P) {
          console.warn(`Height tile ${z}/${tx}/${ty} is ${img.width}x${img.height}, expected ${P}x${P}.`);
          return;
        }
        // Terrarium: metres = R * 256 + G + B / 256 - 32768
        const px = img.data, left = (tx - x0) * P, top = (ty - y0) * P;
        for (let y = 0; y < P; y++) {
          for (let x = 0, k = y * P * 4, i = (top + y) * W + left; x < P; x++, k += 4, i++) {
            raw[i] = px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
          }
        }
        got++;
        onNote(`Downloaded ${got} of ${total} height tiles at zoom ${z}…`);
      }));
    }
  }
  await Promise.all(jobs);
  clearTimeout(timer);
  if (got < total) { onNote(`Only ${got} of ${total} height tiles arrived.`); return null; }

  // Resample through the inverse of makeProjector; sea level is the floor, so harbours stay at the waterline.
  const sample = (fx, fy) => {
    fx = Math.min(Math.max(fx, 0), W - 1.001);
    fy = Math.min(Math.max(fy, 0), H - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * W + i;
    const a = raw[k] + (raw[k + 1] - raw[k]) * tx;
    const b = raw[k + W] + (raw[k + W + 1] - raw[k + W]) * tx;
    return Math.max(0, a + (b - a) * ty);
  };
  const step = ELEV_STEP;
  const n = Math.ceil(2 * half / step) + 1;
  const data = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const la = lat - (-half + j * step) / kz;
    for (let i = 0; i < n; i++) {
      const t = tileOf(la, lon + (-half + i * step) / kx, z);
      data[j * n + i] = sample((t.x - x0) * P - 0.5, (t.y - y0) * P - 0.5);
    }
  }
  removeSpikes(data, n, step);

  // The zero height is read after the cleanup, so a spike at the start point cannot sink the whole city
  const middle = (n - 1) >> 1;
  const origin = data[middle * n + middle];
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const h = data[i] - origin;
    data[i] = h;
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { half: (n - 1) * step / 2, step, n, data, min, max, z, tiles: total };
}

// SPIKE REMOVAL

// Each node's pick (Math.min or Math.max) over the square of nodes within `reach` of it, clipped at the grid edge.
function squareFilter(src, n, reach, pick) {
  const alongRows = new Float32Array(src.length), out = new Float32Array(src.length);
  const pass = (from, to, stride, lineStride) => {
    for (let line = 0; line < n; line++) {
      for (let i = 0; i < n; i++) {
        const first = Math.max(0, i - reach), last = Math.min(n - 1, i + reach);
        let best = from[line * lineStride + first * stride];
        for (let q = first + 1; q <= last; q++) best = pick(best, from[line * lineStride + q * stride]);
        to[line * lineStride + i * stride] = best;
      }
    }
  };
  pass(src, alongRows, 1, n);
  pass(alongRows, out, n, 1);
  return out;
}

// Replaces false towers and walls in the height tiles with ground filled in from around them, in place.
function removeSpikes(data, n, step) {
  // The lowest-then-highest filter gives the ground without anything narrower than its window, and leaves slopes and
  // one-sided cliffs where they are. The height allowed for a real feature grows with its width, so each width is
  // judged on its own, always against the untouched heights.
  const isSpike = new Uint8Array(data.length);
  for (let reach = 1; reach * step <= SPIKE_HALF_WIDTH_M; reach++) {
    const ground = squareFilter(squareFilter(data, n, reach, Math.min), n, reach, Math.max);
    const tooHigh = SPIKE_SLOPE * reach * step;
    for (let k = 0; k < data.length; k++) if (data[k] - ground[k] > tooHigh) isSpike[k] = 1;
  }
  if (!isSpike.includes(1)) return;

  // One node of skirt goes too, since resampling leaves a part-height ring around each spike
  const bad = [];
  squareFilter(isSpike, n, 1, Math.max).forEach((marked, k) => { if (marked) bad.push(k); });

  // Settle each bad node to the mean of its neighbours until nothing moves, so the fill follows the slope around it.
  // The low filter's height is the start, already close to the ground.
  const low = squareFilter(data, n, Math.floor(SPIKE_HALF_WIDTH_M / step), Math.min);
  for (const k of bad) data[k] = low[k];
  for (let sweep = 0, moved = Infinity; moved > SPIKE_FILL_M && sweep < SPIKE_FILL_SWEEPS; sweep++) {
    moved = 0;
    for (const k of bad) {
      const i = k % n, j = (k - i) / n;
      let sum = 0, count = 0;
      if (i > 0) { sum += data[k - 1]; count++; }
      if (i < n - 1) { sum += data[k + 1]; count++; }
      if (j > 0) { sum += data[k - n]; count++; }
      if (j < n - 1) { sum += data[k + n]; count++; }
      const mean = sum / count;
      moved = Math.max(moved, Math.abs(mean - data[k]));
      data[k] = mean;
    }
  }
}

// TILE HELPERS

// Slippy-tile maths, used by the elevation tiles.
function tileOf(lat, lon, z) {
  const n = 2 ** z;
  const rad = lat * Math.PI / 180;
  return {
    x: (lon + 180) / 360 * n,
    y: (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n
  };
}

// One height tile decoded, or null (HTTP error, timeout through `signal`, or a PNG decodePng cannot read); never rejects.
async function fetchTile(url, signal) {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    return await decodePng(await res.arrayBuffer());
  } catch (err) {
    if (err.name !== 'AbortError') console.warn(`Height tile ${url}: ${err.message}`);
    return null;
  }
}

// PNG DECODE: tile bytes to pixels with no canvas, so browser readback noise (Brave's anti-fingerprinting) never touches
// the heights. Returns { width, height, data } shaped like ImageData (RGBA, 4 bytes per pixel), so code that read
// getImageData() reads this unchanged. Handles 8-bit RGB and RGBA, non-interlaced: what Terrarium tiles are.
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_BYTES_PER_PIXEL = { 2: 3, 6: 4 };   // PNG colour type -> bytes per pixel at bit depth 8 (2 = RGB, 6 = RGBA)

async function decodePng(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('decodePng: not a PNG');
  }

  // Chunks: IHDR gives the size and format, IDAT pieces join into one zlib stream, IEND ends it.
  let width = 0, height = 0, bpp = 0;
  const idat = [];
  for (let p = PNG_SIGNATURE.length; p + 8 <= bytes.length;) {
    const len = view.getUint32(p), body = p + 8;
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    if (type === 'IHDR') {
      width = view.getUint32(body);
      height = view.getUint32(body + 4);
      const depth = bytes[body + 8], colour = bytes[body + 9], interlace = bytes[body + 12];
      bpp = PNG_BYTES_PER_PIXEL[colour];
      if (depth !== 8 || !bpp || interlace) {
        throw new Error(`decodePng: unsupported PNG (bit depth ${depth}, colour type ${colour}, interlace ${interlace})`);
      }
    } else if (type === 'IDAT') {
      idat.push(bytes.subarray(body, body + len));
    } else if (type === 'IEND') {
      break;
    }
    p = body + len + 4;   // past the body and its CRC
  }

  // Inflate: 'deflate' in DecompressionStream is the zlib format PNG uses.
  const stream = new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());

  // Unfilter: each row is one filter byte, then the row's bytes as differences from its left (a), up (b), up-left (c).
  const stride = width * bpp;
  const data = new Uint8ClampedArray(width * height * 4);
  let prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0, r = 0; y < height; y++, r += stride + 1) {
    const filter = raw[r];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let predict;
      switch (filter) {
        case 0: predict = 0; break;                     // None
        case 1: predict = a; break;                     // Sub
        case 2: predict = b; break;                     // Up
        case 3: predict = (a + b) >> 1; break;          // Average
        case 4: {                                       // Paeth: whichever of a, b, c is closest to a + b - c
          const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
          predict = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default: throw new Error(`decodePng: bad filter ${filter} on row ${y}`);
      }
      cur[x] = (raw[r + 1 + x] + predict) & 255;
    }
    for (let x = 0, s = 0, o = y * width * 4; x < width; x++, s += bpp, o += 4) {
      data[o] = cur[s]; data[o + 1] = cur[s + 1]; data[o + 2] = cur[s + 2];
      data[o + 3] = bpp === 4 ? cur[s + 3] : 255;
    }
    const t = prev; prev = cur; cur = t;
  }
  return { width, height, data };
}
