// 7c-brain-view.js: BRAIN VIEW, one person's spiking network drawn in the MAT look (cell bodies, dendrites, axons).
// Owns: BrainView (one drawn brain) and LOBE_CENTERS (where the far view draws its two lobe balls).
// May import 1-config.js to 7b-sim.js and three. It only reads a SpikingNetwork, so nothing here changes how people think.
// Brain space is +z forward and +y up, in units that BRAIN_SCALE turns into metres.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BRAIN_SCALE, BRAIN_IN_GROUPS, BRAIN_GROUP_COLS, LOBE_COLS, BRAIN_OUT_COL, BRAIN_AXON_COLS, BRAIN_LAYOUT, BRAIN_CELL,
  BRAIN_DENDRITE, BRAIN_AXON, BRAIN_SPIKE, BRAIN_LIGHT
} from './1-config.js';
import { seededRandom, TWO_PI } from './2-core.js';
import { scene, renderer } from './3-gfx-io.js';
import { brains, SpikingNetwork } from './7a-ml.js';
import { Animal } from './7b-sim.js';

// The shaders' neuron array has one length for every brain, so all brains share one compiled program
const MAX_NEURONS = Animal.INPUT_DIMS + 2 * brains.LOBE_SIZE_MAX + SpikingNetwork.OUTPUT_DIMS;
const SPIKES_KEPT = 2;     // a spike can still be travelling when its neuron's next one starts
const LONG_AGO_S = 1000;   // age of a spike that never happened

// THE BRAIN'S SHAPE, the one place it is decided. Share space is a unit ball; toBrainSpace deforms it into the brain and
// toShares undoes that
const taperAt = shareZ => 1 - BRAIN_LAYOUT.frontTaper * shareZ;
const heightOf = y => y > 0 ? BRAIN_LAYOUT.dome : BRAIN_LAYOUT.base;
function toBrainSpace({ x, y, z }) {
  const taper = taperAt(z);
  return new THREE.Vector3(x * BRAIN_LAYOUT.halfWidth * taper, y * heightOf(y) * taper - BRAIN_LAYOUT.centerY, z * BRAIN_LAYOUT.halfLength);
}
function toShares(p) {
  const z = p.z / BRAIN_LAYOUT.halfLength, taper = taperAt(z), y = p.y + BRAIN_LAYOUT.centerY;
  return new THREE.Vector3(p.x / (BRAIN_LAYOUT.halfWidth * taper), y / (heightOf(y) * taper), z);
}
export const LOBE_CENTERS = BRAIN_LAYOUT.lobes.map(({ anchor }) => toBrainSpace(new THREE.Vector3(...anchor)));
const CORE = toBrainSpace(new THREE.Vector3()), STEM_TOP = toBrainSpace(new THREE.Vector3(...BRAIN_LAYOUT.stem.top));

// SHADERS

const f = n => n.toFixed(4);

const SPIKE_AGES_GLSL = `
  uniform vec2 uSpikeAges[${MAX_NEURONS}];   // seconds since each neuron's last two spikes
`;
// A resting point's share of its opacity, 1 at the brain's near side. The range is the shape's half depth along the view,
// so the whole fade shows from any angle
const DEPTH_FADE_GLSL = `
  float depthFade(float viewZ) {
    vec3 towardViewer = vec3(modelViewMatrix[0][2], modelViewMatrix[1][2], modelViewMatrix[2][2]);
    float halfDepth = length(towardViewer * vec3(${[BRAIN_LAYOUT.halfWidth, BRAIN_LAYOUT.dome, BRAIN_LAYOUT.halfLength].map(f).join(', ')}));
    float back = smoothstep(-halfDepth, halfDepth, modelViewMatrix[3].z - viewZ);
    return 1.0 - back * ${f(BRAIN_LIGHT.backFade)};
  }
`;
const SHADE_GLSL = `
  float rimOf(vec3 normal) { return pow(1.0 - clamp(normal.z, 0.0, 1.0), 3.0); }
  vec3 shadeNeuron(vec3 base, vec3 normal, float glow) {
    float key = max(dot(normal, normalize(vec3(0.35, 0.65, 0.7))), 0.0);
    vec3 lit  = base * (0.35 + 0.85 * key + 0.15 * rimOf(normal));
    return mix(lit, mix(base, vec3(1.0), ${f(BRAIN_LIGHT.whiten)}), glow);
  }
`;

// A fiber is a ribbon that always faces the camera, shaded as if round, with 2 vertices per point
const FIBER_VERTEX = `
  attribute vec3 tangentDir, fiberColor;
  attribute vec2 ribbon;   // side (-1 or 1), radius
  attribute vec2 origin;   // neuron index, distance along the fiber from its cell body
  uniform float uViewHeight;
  varying vec3 vColor, vSide, vFront;
  varying vec2 vSpikeAges;
  varying float vAcross, vDist, vCoverage, vFade;
  #include <fog_pars_vertex>
  ${SPIKE_AGES_GLSL}
  ${DEPTH_FADE_GLSL}
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 tangent = normalize(normalMatrix * tangentDir);
    vSide  = normalize(cross(tangent, normalize(-mvPosition.xyz)) + vec3(1e-5));
    vFront = cross(vSide, tangent);
    // A fiber thinner than a pixel is widened to one and faded instead, so it does not shimmer
    float radius    = ribbon.y * ${f(BRAIN_SCALE)};
    float minRadius = -mvPosition.z / (projectionMatrix[1][1] * uViewHeight);
    float drawn     = max(radius, minRadius);
    vCoverage = max(radius / drawn, ${f(BRAIN_LIGHT.minCoverage)});
    vFade   = depthFade(mvPosition.z);
    vColor  = fiberColor;
    vAcross = ribbon.x;
    vDist   = origin.y;
    vSpikeAges = uSpikeAges[int(origin.x + 0.5)];
    mvPosition.xyz += vSide * ribbon.x * drawn;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
// The glow is worked out per pixel, because axons have too few vertices for a pulse to show between them
const FIBER_FRAGMENT = `
  varying vec3 vColor, vSide, vFront;
  varying vec2 vSpikeAges;
  varying float vAcross, vDist, vCoverage, vFade;
  #include <common>
  #include <fog_pars_fragment>
  ${SHADE_GLSL}
  void main() {
    vec2 behind = vSpikeAges * ${f(BRAIN_SPIKE.speed)} - vDist;   // how far the pulse has passed this point
    vec2 pulses = step(0.0, behind) * exp(-max(behind, 0.0) / ${f(BRAIN_SPIKE.tail)});
    float glow  = max(pulses.x, pulses.y);
    vec3 normal = normalize(vSide * vAcross + vFront * sqrt(max(1.0 - vAcross * vAcross, 0.0)));
    float edge  = 1.0 - smoothstep(${f(BRAIN_LIGHT.edgeStart)}, 1.0, abs(vAcross));
    float alpha = mix(${f(BRAIN_LIGHT.restAlpha)} * vFade, 1.0, glow) * edge * vCoverage;
    gl_FragColor = vec4(shadeNeuron(vColor, normal, glow), alpha);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;
const CELL_VERTEX = `
  attribute vec3 cellCenter, cellStretch, cellColor;
  attribute vec2 cellShape;   // radius, neuron index
  varying vec3 vColor, vNormal;
  varying vec2 vSpikeAges;
  varying float vFade;
  #include <fog_pars_vertex>
  ${SPIKE_AGES_GLSL}
  ${DEPTH_FADE_GLSL}
  void main() {
    vec3 dir   = normalize(position);
    vec3 phase = dir * 3.0 + cellShape.y;
    float bump = 0.14 * (sin(phase.x) + sin(phase.y) + sin(phase.z));   // lumps differ per neuron
    vec3 local = dir * (1.0 + bump) + cellStretch * dot(dir, cellStretch);
    vec4 mvPosition = modelViewMatrix * vec4(cellCenter + local * cellShape.x, 1.0);
    vNormal = normalMatrix * normalize(dir - 0.42 * cos(phase) - 0.5 * cellStretch * dot(dir, cellStretch));
    vFade   = depthFade(mvPosition.z);
    vColor  = cellColor;
    vSpikeAges = uSpikeAges[int(cellShape.y + 0.5)];
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const CELL_FRAGMENT = `
  varying vec3 vColor, vNormal;
  varying vec2 vSpikeAges;
  varying float vFade;
  #include <common>
  #include <fog_pars_fragment>
  ${SHADE_GLSL}
  void main() {
    float glow = step(0.0, vSpikeAges.x) * exp(-max(vSpikeAges.x, 0.0) / ${f(BRAIN_SPIKE.cellFadeS)});
    vec3 normal = normalize(vNormal);
    float glass = mix(${f(BRAIN_LIGHT.restAlpha)}, ${f(BRAIN_LIGHT.rimAlpha)}, rimOf(normal));
    gl_FragColor = vec4(shadeNeuron(vColor, normal, glow), mix(glass * vFade, 1.0, glow));
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Uniforms every brain shares. Fog values are filled in by three, and the haze switch by the game's onBuild (3-gfx-io)
const sharedUniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uViewHeight: { value: 1 } };
const _viewSize = new THREE.Vector2();

// Nothing at rest writes depth, so a firing neuron shows through the glass ones in front of it
function brainMaterial(uSpikeAges, vertexShader, fragmentShader, side) {
  return new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, uSpikeAges }, vertexShader, fragmentShader, side,
    transparent: true, depthWrite: false, fog: true, toneMapped: false
  });
}

// SHAPE, drawn from a generator seeded per network, so a brain that is built again looks the same

const seeds = new WeakMap();   // network to its seed
let nextSeed = 1;
function seedOf(nn) {
  if (!seeds.has(nn)) seeds.set(nn, nextSeed++);
  return seeds.get(nn);
}

function randomInSphere(random, radius) {
  const r = radius * Math.cbrt(random()), y = 2 * random() - 1, a = random() * TWO_PI, flat = Math.sqrt(1 - y * y);
  return new THREE.Vector3(r * flat * Math.cos(a), r * y, r * flat * Math.sin(a));
}

// The candidate farthest from every placed neuron, so the enlarged cell bodies do not sink into each other
function roomiest(candidate, placed) {
  let best = null, bestGap = -1;
  for (let t = 0; t < BRAIN_LAYOUT.tries; t++) {
    const pos = candidate();
    const gap = placed.reduce((least, n) => Math.min(least, n.pos.distanceToSquared(pos)), Infinity);
    if (gap > bestGap) { bestGap = gap; best = pos; }
  }
  return best;
}

// A point near a region's anchor, pushed onto the cortex shell and off the fissure between the hemispheres
function pointInCortex(random, { anchor, spread }) {
  const { cortex: [inner, outer], fissure } = BRAIN_LAYOUT;
  const p = randomInSphere(random, spread).add(new THREE.Vector3(...anchor));
  p.setLength(Math.min(outer, Math.max(inner, p.length())));
  if (Math.abs(p.x) < fissure) p.x = p.x < 0 ? -fissure : fissure;
  return toBrainSpace(p);
}

// Neurons in network order. Inputs, lobe A, lobe B, outputs
function placeNeurons(nn, random) {
  const { inputs, lobes, stem } = BRAIN_LAYOUT;
  const neurons = [];
  const add = (pos, hex) => neurons.push({ pos, color: new THREE.Color(hex) });
  BRAIN_IN_GROUPS.forEach((count, group) => {
    for (let i = 0; i < count; i++) {
      add(roomiest(() => pointInCortex(random, inputs), neurons), BRAIN_GROUP_COLS[group]);
    }
  });
  [nn.lobeSizeA, nn.lobeSizeB].forEach((count, lobe) => {
    for (let i = 0; i < count; i++) add(roomiest(() => pointInCortex(random, lobes[lobe]), neurons), LOBE_COLS[lobe]);
  });
  // An output sits on the side of the brainstem it turns the person toward, straight ahead first. Neighbours take
  // different levels, so the rings read as a stem
  const top = new THREE.Vector3(...stem.top), bottom = new THREE.Vector3(...stem.bottom);
  for (let i = 0; i < nn.outputDims; i++) {
    const p = top.clone().lerp(bottom, (i % stem.levels) / (stem.levels - 1));
    p.x += nn.prefSin[i] * stem.ring;
    p.z += nn.prefCos[i] * stem.ring;
    add(toBrainSpace(p), BRAIN_OUT_COL);
  }
  return neurons;
}

// Every synapse of the network as { from, to, weight }, neurons numbered as placeNeurons orders them
function synapsesOf(nn) {
  const lobeA = nn.inputDims, lobeB = lobeA + nn.lobeSizeA, outputs = lobeB + nn.lobeSizeB;
  return [
    [nn.lIA, nn.wIA, 0, lobeA], [nn.lIB, nn.wIB, 0, lobeB],
    [nn.lAB, nn.wAB, lobeA, lobeB], [nn.lBA, nn.wBA, lobeB, lobeA],
    [nn.lAO, nn.wAO, lobeA, outputs], [nn.lBO, nn.wBO, lobeB, outputs]
  ].flatMap(([list, weights, fromStart, toStart]) => Array.from(list.idx, (k, m) =>
    ({ from: fromStart + list.pre[m], to: toStart + list.post[m], weight: weights[k] })));
}

// Collects fibers into the arrays of one ribbon mesh
class FiberMesh {
  constructor() {
    this.position = []; this.tangentDir = []; this.fiberColor = []; this.ribbon = []; this.origin = []; this.index = [];
  }

  // A fiber of neuron `neuron` through `points`, `startDist` from its cell body; returns the distance at its end
  add(points, neuron, color, startRadius, endRadius, startDist = 0) {
    const tangent = new THREE.Vector3(), last = points.length - 1;
    let dist = startDist;
    points.forEach((p, i) => {
      if (i > 0) dist += p.distanceTo(points[i - 1]);
      tangent.subVectors(points[Math.min(i + 1, last)], points[Math.max(i - 1, 0)]).normalize();
      const radius = THREE.MathUtils.lerp(startRadius, endRadius, i / last);
      const v = this.position.length / 3;
      for (const side of [-1, 1]) {
        this.position.push(p.x, p.y, p.z);
        this.tangentDir.push(tangent.x, tangent.y, tangent.z);
        this.fiberColor.push(color.r, color.g, color.b);
        this.ribbon.push(side, radius);
        this.origin.push(neuron, dist);
      }
      if (i > 0) this.index.push(v - 2, v - 1, v, v - 1, v + 1, v);
    });
    return dist;
  }

  geometry() {
    const geo = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['tangentDir', 3], ['fiberColor', 3], ['ribbon', 2], ['origin', 2]]) {
      geo.setAttribute(name, new THREE.Float32BufferAttribute(this[name], size));
    }
    geo.setIndex(this.index);
    return geo;
  }
}

const between = (random, [lo, hi]) => lo + random() * (hi - lo);
const directionTo = (from, to) => to.clone().sub(from).normalize();

// Grows a neuron's dendrites toward its inputs, one trunk per bundle of inputs that lie the same way and one twig per
// input. Returns [{ synapse, tip }], the twig end each input's axon must land on
function growDendrites(fibers, neurons, index, incoming, random) {
  const { inputsPerTrunk, trunk, twig, trunkRadius, twigRadius, spread } = BRAIN_DENDRITE;
  const { pos, color } = neurons[index];
  const aim = s => directionTo(pos, neurons[s.from].pos);
  const landings = [];
  let remaining = [...incoming];
  while (remaining.length) {
    const lead = aim(remaining[0]);
    remaining.sort((a, b) => lead.dot(aim(b)) - lead.dot(aim(a)));
    const bundle = remaining.slice(0, inputsPerTrunk);
    remaining = remaining.slice(inputsPerTrunk);
    const heading = bundle.reduce((sum, s) => sum.add(aim(s)), randomInSphere(random, spread)).normalize();
    const fork = pos.clone().addScaledVector(heading, trunk);
    const forkDist = fibers.add([pos, fork], index, color, trunkRadius, twigRadius);
    for (const synapse of bundle) {
      const way = directionTo(fork, neurons[synapse.from].pos).add(randomInSphere(random, spread)).normalize();
      const tip = fork.clone().addScaledVector(way, twig);
      fibers.add([fork, tip], index, color, twigRadius, BRAIN_AXON.endRadius, forkDist);
      landings.push({ synapse, tip });
    }
  }
  return landings;
}

// A bent axon from a cell body to a twig end. toStem true runs it through the core and down the brainstem, false arches it
// along the brain's outline at a depth of its own
function drawAxon(fibers, neurons, { from, weight }, tip, toStem, random) {
  const { pieces, bend, wrap, startRadius, endRadius } = BRAIN_AXON;
  const start = neurons[from].pos, length = start.distanceTo(tip);
  const jitter = () => randomInSphere(random, length * bend);
  const color = weight >= 0 ? AXON_COLOR.excites : AXON_COLOR.inhibits;
  if (toStem) {
    // the stem end wanders less, so the axons gather into it
    const curve = new THREE.CubicBezierCurve3(start, CORE.clone().add(jitter()), STEM_TOP.clone().addScaledVector(jitter(), 0.3), tip);
    fibers.add(curve.getPoints(pieces), from, color, startRadius, endRadius);
    return;
  }
  const control = t => start.clone().lerp(tip, t).add(jitter());
  const curve = new THREE.CubicBezierCurve3(start, control(1 / 3), control(2 / 3), tip);
  const depth = between(random, BRAIN_AXON.depth);
  // Every point leans to the side the axon's middle is on, or one passing the centre would jump across the brain
  const outward = toShares(curve.getPoint(0.5)).normalize();
  const points = curve.getPoints(pieces).map((p, i) => {
    const share = toShares(p), lift = wrap * Math.sin(Math.PI * i / pieces);   // 0 at both ends, so it still meets its neurons
    const length = THREE.MathUtils.lerp(share.length(), depth, lift);
    return toBrainSpace(share.addScaledVector(outward, lift).setLength(length));
  });
  fibers.add(points, from, color, startRadius, endRadius);
}
const AXON_COLOR = {
  excites: new THREE.Color(BRAIN_AXON_COLS.excites), inhibits: new THREE.Color(BRAIN_AXON_COLS.inhibits)
};

function fiberGeometry(nn, neurons, random) {
  const fibers = new FiberMesh(), incoming = neurons.map(() => []);
  for (const synapse of synapsesOf(nn)) incoming[synapse.to].push(synapse);
  const outputStart = neurons.length - nn.outputDims;
  incoming.forEach((list, index) => {
    for (const { synapse, tip } of growDendrites(fibers, neurons, index, list, random)) {
      drawAxon(fibers, neurons, synapse, tip, index >= outputStart, random);
    }
  });
  return fibers.geometry();
}

// The cell body every brain instances, its triangles sharing corners (three builds them unshared)
const CELL_SHAPE = (() => {
  const geo = new THREE.IcosahedronGeometry(1, BRAIN_CELL.detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  return mergeVertices(geo);
})();

// Each brain copies CELL_SHAPE, because disposing one brain frees every buffer its geometry holds
function cellGeometry(neurons, random) {
  const geo = new THREE.InstancedBufferGeometry().copy(CELL_SHAPE);
  const perCell = (size, valuesOf) => new THREE.InstancedBufferAttribute(new Float32Array(neurons.flatMap(valuesOf)), size);
  geo.setAttribute('cellCenter', perCell(3, n => n.pos.toArray()));
  geo.setAttribute('cellStretch', perCell(3, () =>
    randomInSphere(random, 1).setLength(Math.sqrt(between(random, BRAIN_CELL.stretch))).toArray()));
  geo.setAttribute('cellColor', perCell(3, n => n.color.toArray()));
  geo.setAttribute('cellShape', perCell(2, (n, i) => [between(random, BRAIN_CELL.radius), i]));
  geo.instanceCount = neurons.length;
  return geo;
}

// ONE DRAWN BRAIN

export class BrainView {
  constructor(nn) {
    this.nn = nn;
    const random = seededRandom(seedOf(nn)), neurons = placeNeurons(nn, random);
    this.lobeAStart = nn.inputDims;
    this.lobeBStart = this.lobeAStart + nn.lobeSizeA;
    this.outputStart = this.lobeBStart + nn.lobeSizeB;
    this.count = neurons.length;
    this.decisionsSeen = nn.decisions;   // so only decisions made while it is drawn send pulses
    this.spikeTimes = new Float64Array(this.count * SPIKES_KEPT).fill(-Infinity);   // sim seconds, newest first
    this.uSpikeAges = { value: new Float32Array(MAX_NEURONS * SPIKES_KEPT) };

    const fibers = new THREE.Mesh(fiberGeometry(nn, neurons, random),
      brainMaterial(this.uSpikeAges, FIBER_VERTEX, FIBER_FRAGMENT, THREE.DoubleSide));
    const cells = new THREE.Mesh(cellGeometry(neurons, random),
      brainMaterial(this.uSpikeAges, CELL_VERTEX, CELL_FRAGMENT, THREE.FrontSide));   // back faces would show through the glass
    fibers.renderOrder = cells.renderOrder = 2;   // with the stats panels, over water and glass
    fibers.frustumCulled = cells.frustumCulled = false;   // HealthBars culls the whole brain
    this.group = new THREE.Group();
    this.group.add(cells, fibers);
    this.group.scale.setScalar(BRAIN_SCALE);
    this.group.visible = false;
    scene.add(this.group);
  }

  static syncViewport() { sharedUniforms.uViewHeight.value = renderer.getDrawingBufferSize(_viewSize).y; }

  // Whether neuron i fired in the last decision. An input counts when it reads strongly, an output when it is the turn taken
  fired(i) {
    const { nn, lobeAStart, lobeBStart, outputStart } = this;
    if (i < lobeAStart) return Math.abs(nn.input[i]) > 0.5;
    if (i < lobeBStart) return nn.actA[i - lobeAStart] >= 1;
    if (i < outputStart) return nn.actB[i - lobeBStart] >= 1;
    return i - outputStart === nn.output;
  }

  // One decision is computed at once; the layers' pulses start in turn so the eye can follow the order
  recordSpikes(now) {
    const { lobeAStart, lobeBStart, outputStart, spikeTimes } = this;
    const [inputs, lobeA, lobeB, outputs] = BRAIN_SPIKE.layerDelayS;
    for (let i = 0; i < this.count; i++) {
      if (!this.fired(i)) continue;
      const delay = i < lobeAStart ? inputs : i < lobeBStart ? lobeA : i < outputStart ? lobeB : outputs;
      spikeTimes[i * SPIKES_KEPT + 1] = spikeTimes[i * SPIKES_KEPT];
      spikeTimes[i * SPIKES_KEPT] = now + delay;
    }
  }

  // Per sim tick while drawn. alive false is a corpse, whose brain is still. Ages go to the GPU instead of times, which
  // would lose precision as the sim clock grows
  update(alive, now) {
    if (this.decisionsSeen !== this.nn.decisions) {
      this.decisionsSeen = this.nn.decisions;
      this.recordSpikes(now);
    }
    const out = this.uSpikeAges.value;
    for (let k = 0; k < this.spikeTimes.length; k++) {
      out[k] = alive ? Math.min(LONG_AGO_S, now - this.spikeTimes[k]) : LONG_AGO_S;
    }
  }

  // Stands the brain at a point, its forehead the way the person faces
  place(x, y, z, facing) {
    this.group.position.set(x, y, z);
    this.group.rotation.y = facing;
    this.group.visible = true;
  }

  hide() { this.group.visible = false; }

  dispose() {
    scene.remove(this.group);
    for (const mesh of this.group.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }
}
