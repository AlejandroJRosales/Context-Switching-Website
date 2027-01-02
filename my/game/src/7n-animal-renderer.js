import * as THREE from 'three';
import {
  NPC_TICK_S, GAIT_MAX_HZ, GAIT_CADENCE_SCALE, NPC_FIGHT_MOVES, NPC_TYPES, NPC_TYPE_IDS, NPC_TYPE_COUNT, HUMAN_TYPE_ID,
  NPC_BODY_R, HUMAN_OUTFITS, HUMAN_GAIT_EASE, HUMAN_LEG, HUMAN_HAIR, BB_CELL, BB_DIRS, BB_BAKED_DIRS, BB_PHASES,
  BB_POSES, BB_BLOCK, BB_FRAME, BB_FACE_VARIANT, BB_HUMAN_SWING, BB_STAND_SWING, BB_PHASE_K, DETAIL, SPECIES,
  NPC_FALL_S, NPC_GETUP_S, HUMAN_RAG_DRAWN, PLAYER_RAGDOLL_ANCHOR_PER_S, HUMAN_RAG_ROWS, RULE_PEOPLE,
  QUADRUPED_BODY_HALF, QUADRUPED_FOOT_R, QUADRUPED_RECTS, HIT_ZONES, HIT_POSE_ROOM, NPC_SIZE, ALIEN_BODY, NPC_UNIT,
  BRAIN_IN_HEAD
} from './1-config.js';
import {
  QUADRUPED_SHAPE
} from './1d-animal-shapes.js';
import {
  sound, footfallBetween
} from './2-core.js';
import {
  renderer, scene, viewPos, perf
} from './3-gfx.js';
import {
  buildGunMesh
} from './3d-gun-model.js';
import {
  HumanFall, registerRigs
} from './7b-ragdoll.js';
import {
  downShare, boxRigPose, legSwingOf
} from './7c-body-poses.js';
import {
  averageHumanLook
} from './7d-human-body.js';
import {
  ecosystem
} from './7f-sim.js';
import {
  brainShown
} from './7g-brain-view.js';
import {
  npcFrustum, updateNpcFrustum, geometryView
} from './7h-view-frustum.js';
import {
  humanGunPack, humanGaitTerms, humanGunHand, humanHeadPose, stepGait,
  writeFistFight
} from './7i-human-pose.js';
import {
  buildHumanGeometry, buildQuadrupedPart
} from './7j-figure-geometry.js';
import {
  paintHumanAtlas, paintQuadrupedAtlas
} from './7k-skin-painters.js';
import {
  HUMAN_INSTANCE_ATTRS, writeHumanDown, writeHumanLook, humanCardWidth, coatMaterial, HUMAN_RAG_TEXELS, HUMAN_RAG_HEAD,
  HUMAN_VERTEX_PARS, HUMAN_VERTEX_MAIN, humanMaterials, BB_BAKE_OUT, billboardMaterials
} from './7l-figure-materials.js';
import {
  ragdollRise, humanRagdollStand, BoxRagdollPose, HumanRagdollPose
} from './7m-ragdoll-poses.js';

class AnimalRenderer {
  constructor() {
    this.MAX_INSTANCES = 12000;

    this.BOX_RIG_TYPES = ['deer', 'coyote'];   // people have their own mesh, and aliens their own renderer
    this.PART_NAMES = ['body', 'head', 'legFL', 'legFR', 'legBL', 'legBR'];
    this.LIMB_NAMES = ['legFL', 'legFR', 'legBL', 'legBR'];
    this.LIMB_SIGNS = [1, -1, -1, 1];

    this.TORSO_NAMES = ['body', 'head'];
    this.LIMB_HALF = { deer: 6.5, coyote: 5 };
    // Rig units from the body's centre, with the head at +z. Sexes with one shape share every entry
    this.GEOMETRIES = {};
    this.MATERIALS = {};
    this.PART_OFFSETS = {};
    this.PIVOT_OFFSETS = {};
    this.REST_BOUNDS = {};
    for (const type of this.BOX_RIG_TYPES) this.buildSexes(type);
    const alienBounds = new THREE.Box3().setFromPoints(ALIEN_BODY.shadow.map(([x, z]) => new THREE.Vector3(x / NPC_UNIT, 0, z / NPC_UNIT)));
    this.REST_BOUNDS.alien = { male: alienBounds, female: alienBounds };   // for its blob shadow

    this.SEX_COLORS = {
      deer: { male: new THREE.Color(0x8a6b51), female: new THREE.Color(0x9a6744) },
      coyote: { male: new THREE.Color(0x8a7658), female: new THREE.Color(0xa38e6c) }
    };

    this.WALK = { deer: 0.45, coyote: 0.55 };   // radians
    this.LEG_LEN = { deer: 13, coyote: 10 };

    this.meshes = {};

    this._mat4 = new THREE.Matrix4();
    this._local = new THREE.Vector3();
    this._world = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._yAxis = new THREE.Vector3(0, 1, 0);
    this._scale = new THREE.Vector3(1, 1, 1);
    this._quatLeg = new THREE.Quaternion();
    this._quatFinal = new THREE.Quaternion();
    this._xAxis = new THREE.Vector3(1, 0, 0);
    this._pivot = new THREE.Vector3();
    this._root = new THREE.Vector3();
    this._quatBody = new THREE.Quaternion();
    this._quatTip = new THREE.Quaternion();
    this._quatHead = new THREE.Quaternion();
    this._zAxis = new THREE.Vector3(0, 0, 1);
    this._quatRoll = new THREE.Quaternion();
    this._rigPose = { keys: {} };
    this.LIMB_FRONT = this.LIMB_NAMES.map(n => n[3] === 'F');
    // A row stays with its person until a pass no longer draws them
    this._boxPose = new BoxRagdollPose();
    this._humanPose = new HumanRagdollPose();
    this._rowOf = new Map();       // person to { row, pass }
    this._ragdollRows = Array.from({ length: HUMAN_RAG_DRAWN }, (_, i) => i);   // free rows
    this._bodyFall = new HumanFall();   // stepped here, not in the sim
    this._bodyTicks = 0;
    this._pass = 0;
    this._lists = [null, null];
    this._draw = {
      deltaTime: 0, now: 0, inVr: false,
      planes: new Float64Array(24),   // x, y, z and constant for each of six planes
      people: 0, guns: 0, cards: 0,
      looksFrom: 0, cardsFrom: 0,     // the first slot whose looks or card colours changed
      ragdollBones: false,
      fistFights: false
    };

    this.passById = NPC_TYPES.map(type => ({
      type, offsets: this.PART_OFFSETS[type], pivots: this.PIVOT_OFFSETS[type], colors: this.SEX_COLORS[type],   // offsets and pivots by sex
      legLen: this.LEG_LEN[type], limbHalf: this.LIMB_HALF[type],
      cardFrame: BB_FRAME[type], cardLooks: null, cardTints: null,
      // The sim also uses these for falls and bullet hits. People lie down in their own shader
      rigs: this.BOX_RIG_TYPES.includes(type) ? registerRigs(type, this.bySex(type, sex => this.simRig(type, sex))) : null,
      im: null, legs: null, torsos: null,
      billboarded: 0, full: false
    }));

    const ragdoll = new THREE.DataTexture(new Float32Array(HUMAN_RAG_TEXELS * HUMAN_RAG_ROWS * 4), HUMAN_RAG_TEXELS, HUMAN_RAG_ROWS,
      THREE.RGBAFormat, THREE.FloatType);
    ragdoll.minFilter = ragdoll.magFilter = THREE.NearestFilter;
    ragdoll.generateMipmaps = false;
    ragdoll.needsUpdate = true;
    const rest = buildHumanGeometry(), atlas = paintHumanAtlas();
    // humanDetail swaps the lit material's atlas, while the billboard bake keeps scale 1's
    const paintU = { value: atlas.paint }, maskU = { value: atlas.mask };
    const mats = humanMaterials(paintU, maskU, ragdoll);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(rest.index);
    for (const k in rest.attributes) geometry.setAttribute(k, rest.attributes[k]);
    const perInstance = (name, size = 4) => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(this.MAX_INSTANCES * size), size);
      attr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attr);
      return attr;
    };
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, mats.lit);
    mesh.customDepthMaterial = mats.depth;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.human = {
      rest, geometry, mesh,
      // Built on first use
      detail: { on: false, plain: { rest, paint: atlas.paint, mask: atlas.mask }, detailed: null, paintU, maskU, bodies: [geometry] },
      pose: perInstance('iPose'),   // rig origin and facing
      gait: perInstance('iGait'),   // kp, phase, swing, run share
      look: perInstance('iLook'),
      act: perInstance('iAct'),
      shape: perInstance('iShape'), // girth is in iLook
      down: perInstance('iDown'),   // knockdown pose, or ragdoll row and rise
      headStep: perInstance('iHeadStep'),
      fight: perInstance('iFight'), // a fist fight's body, then each arm, read only while iAct.x is over 0
      armL: perInstance('iArmL'),
      armR: perInstance('iArmR'),
      ragdoll,
      // So a lying body rests on the ground
      lieHalf: (() => {
        if (!rest.boundingBox) rest.computeBoundingBox();
        const b = rest.boundingBox;
        return { depth: Math.max(b.max.z, -b.min.z), width: Math.max(b.max.x, -b.min.x) };
      })(),
      lookOwner: new Array(this.MAX_INSTANCES).fill(null)
    };

    const POSE_PARTS = ['gait', 'act', 'down', 'headStep', 'fight', 'armL', 'armR'];
    this._bodyPose = Object.fromEntries(POSE_PARTS.map(k => [k, this.human[k].array]));
    this._head = {
      pose: Object.fromEntries(POSE_PARTS.map(k => [k, new Float32Array(4)])),
      facing: new THREE.Quaternion(),
      out: { position: new THREE.Vector3(), turn: new THREE.Quaternion(), rigScale: 1 }
    };

    const gun = buildGunMesh(false);
    this.npcGuns = new THREE.InstancedMesh(gun.geometry, gun.material, this.MAX_INSTANCES);
    this.npcGuns.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.npcGuns.castShadow = true;
    this.npcGuns.frustumCulled = false;
    this.npcGuns.count = 0;
    this._gun = {
      gait: new Float32Array(4), act: new Float32Array(4), fight: new Float32Array(4), terms: {}, hand: {},
      m: new THREE.Matrix4(), q: new THREE.Quaternion(), barrel: new THREE.Quaternion(),
      p: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1)
    };

    // In atlas order, people by outfit and sex, then each box rig
    const looks = [];
    for (let outfit = 0; outfit < HUMAN_OUTFITS; outfit++) for (let female = 0; female < 2; female++) looks.push({ type: 'human', outfit, female: female === 1 });
    for (const type of this.BOX_RIG_TYPES) {
      const p = this.passById[NPC_TYPE_IDS[type]], c = this.SEX_COLORS[type];
      p.cardLooks = this.bySex(type, sex => looks.push({ type, sex }) - 1);
      p.cardTints = { female: c.female.getHex(), male: c.male.getHex() };
    }
    const grid = new THREE.Vector2(Math.floor(2048 / BB_CELL), 0);
    grid.y = Math.ceil(looks.length * BB_BLOCK / grid.x);
    const atlases = this.bakeBillboards(looks, grid, rest, atlas.paint, atlas.mask);
    // A restored WebGL context has empty targets
    renderer.domElement.addEventListener('webglcontextrestored', () => this.bakeBillboards(looks, grid, rest, atlas.paint, atlas.mask, atlases));
    const cardMats = billboardMaterials(atlases.map(t => t.texture), grid);
    const cards = new THREE.InstancedBufferGeometry();
    cards.setIndex([0, 1, 2, 0, 2, 3]);
    cards.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    const cardMax = this.MAX_INSTANCES * NPC_TYPE_COUNT;
    const perCard = (name, size = 4) => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(cardMax * size), size);
      attr.setUsage(THREE.DynamicDrawUsage);
      cards.setAttribute(name, attr);
      return attr;
    };
    cards.instanceCount = 0;
    const cardMesh = new THREE.Mesh(cards, cardMats.lit);
    cardMesh.customDepthMaterial = cardMats.depth;
    cardMesh.castShadow = cardMesh.receiveShadow = true;
    cardMesh.frustumCulled = false;
    cardMesh.visible = false;
    this.billboards = {
      geometry: cards, mesh: cardMesh, max: cardMax,
      pose: perCard('bPose'),
      frame: perCard('bFrame'),
      tint: perCard('bTint'),
      width: perCard('bWidth', 1),
      cardOwner: new Array(cardMax).fill(null)
    };
  }

  bakeBillboards(looks, grid, rest, paint, mask, atlases = null) {
    const W = grid.x * BB_CELL, H = grid.y * BB_CELL;
    const bakeScene = new THREE.Scene(), cam = new THREE.OrthographicCamera(0, grid.x, grid.y, 0, -10, 10);
    const mode = { value: 0 }, trash = [];
    const place = (cell, type) => {
      const [side, bottom] = BB_FRAME[type];
      return [cell % grid.x + 0.5, Math.floor(cell / grid.x) - bottom / side, 1 / side];
    };
    const phase = q => (q - 1) * 2 * Math.PI / BB_PHASES;
    const turn = d => -d * 2 * Math.PI / BB_DIRS;

    const people = looks.flatMap((l, i) => l.type === 'human' ? [i] : []);
    const hg = new THREE.InstancedBufferGeometry().copy(rest);
    const n = people.length * BB_BLOCK;
    const inst = Object.fromEntries(HUMAN_INSTANCE_ATTRS.map(name => [name, new Float32Array(n * 4)]));
    const { iPose, iGait, iLook, iShape } = inst;
    let j = 0;
    for (const li of people) {
      const L = averageHumanLook(looks[li].female, looks[li].outfit, BB_FACE_VARIANT);
      // The mean body, so cards widen from the base build
      for (let d = 0; d < BB_BAKED_DIRS; d++) for (let q = 0; q < BB_POSES; q++, j += 4) {
        const [x, y, k] = place(li * BB_BLOCK + d * BB_POSES + q, 'human');
        iPose.set([x, y, 0, turn(d)], j);
        iGait.set([k, q ? phase(q) : 0, q ? BB_HUMAN_SWING : 0, 0], j);
        writeHumanLook(L, iLook, iShape, j);
        iLook[j] = HUMAN_HAIR[+L.female][BB_FACE_VARIANT];   // hair colour rides in the skin slot
      }
    }
    for (const name of HUMAN_INSTANCE_ATTRS) hg.setAttribute(name, new THREE.InstancedBufferAttribute(inst[name], 4));
    hg.instanceCount = n;
    const humanBake = new THREE.ShaderMaterial({
      uniforms: { humanPaint: { value: paint }, humanMask: { value: mask }, bakeMode: mode },
      vertexShader: HUMAN_VERTEX_PARS + `
            varying vec3 vBakeNormal;
            void main() {
              ${HUMAN_VERTEX_MAIN}
              vBakeNormal = objectNormal;
              gl_Position = projectionMatrix * viewMatrix * vec4(humanPos, 1.0);
            }`,
      fragmentShader: `uniform sampler2D humanPaint, humanMask;
            varying vec2 vHumanUv;
            varying vec3 vHumanSkin, vBakeNormal;
            ${BB_BAKE_OUT}
            void main() {
              vec3 paint = texture2D(humanPaint, vHumanUv).rgb;
              vec4 mask = texture2D(humanMask, vHumanUv);
              float grey = dot(paint, vec3(0.2126, 0.7152, 0.0722));
              float hairWeight = mask.a * grey / max(dot(vHumanSkin, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
              gl_FragColor = bakeOut(grey * mask.rgb, paint * max(0.0, 1.0 - mask.r - mask.g - mask.b - mask.a), hairWeight, vBakeNormal);
            }`
    });
    const hm = new THREE.Mesh(hg, humanBake);
    hm.frustumCulled = false;
    bakeScene.add(hm);
    trash.push(hg, humanBake);

    const boxBake = coatMap => {
      const m = new THREE.ShaderMaterial({
        uniforms: { bakeMode: mode, bakeCoat: { value: coatMap } },
        vertexShader: `varying vec3 vBakeNormal;
              varying vec2 vBakeUv;
              void main() {
                vBakeUv = uv;
                vBakeNormal = (instanceMatrix * vec4(normal, 0.0)).xyz;
                gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
              }`,
        fragmentShader: `uniform sampler2D bakeCoat;
              varying vec3 vBakeNormal;
              varying vec2 vBakeUv;
              ${BB_BAKE_OUT}
              void main() {
                vec4 paint = texture2D(bakeCoat, vBakeUv);
                gl_FragColor = bakeOut(vec3(dot(paint.rgb, vec3(0.2126, 0.7152, 0.0722)) * paint.a, 0.0, 0.0), paint.rgb * (1.0 - paint.a), 0.0, vBakeNormal);
              }`
      });
      trash.push(m);
      return m;
    };
    for (const type of this.BOX_RIG_TYPES) {
      const p = this.passById[NPC_TYPE_IDS[type]];
      for (const [li, look] of looks.entries()) if (look.type === type) {
        const { sex } = look, coat = boxBake(this.MATERIALS[type][sex].map);
        const parts = Object.fromEntries(this.PART_NAMES.map(name => [name, new THREE.InstancedMesh(this.GEOMETRIES[type][sex][name], coat, BB_BLOCK)]));
        let i = 0;
        for (let d = 0; d < BB_BAKED_DIRS; d++) for (let q = 0; q < BB_POSES; q++, i++) {
          const [x, y, k] = place(li * BB_BLOCK + d * BB_POSES + q, type);
          this._world.set(x, y, 0);
          this._quat.setFromAxisAngle(this._yAxis, turn(d));
          this.poseBoxRig(p, sex, parts, i, i, k, q ? Math.sin(phase(q)) * p.rigs[sex].walkSwing : 0);
        }
        for (const m of Object.values(parts)) {
          m.frustumCulled = false;
          bakeScene.add(m);
          trash.push(m);
        }
      }
    }

    // Drawn multisampled, then copied into the atlas, which builds mips
    const target = new THREE.WebGLRenderTarget(W, H, { samples: Math.min(4, renderer.capabilities.maxSamples || 0) });
    if (!atlases) atlases = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(W, H, {
      depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter
    }));
    const copy = new THREE.ShaderMaterial({
      uniforms: { src: { value: target.texture } },
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D src;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = texture2D(src, vUv); }',
      depthTest: false, depthWrite: false
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copy), copyScene = new THREE.Scene();
    quad.frustumCulled = false;
    copyScene.add(quad);
    trash.push(target, copy, quad.geometry);
    const prevTarget = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha(), prevAuto = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);
    for (let m = 0; m < atlases.length; m++) {
      mode.value = m;
      renderer.setRenderTarget(target);
      renderer.render(bakeScene, cam);
      renderer.setRenderTarget(atlases[m]);
      renderer.render(copyScene, cam);
    }
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    renderer.autoClear = prevAuto;
    for (const t of trash) t.dispose();
    return atlases;
  }

  // `legSwing` is in radians
  poseBoxRig(p, sex, im, torsoSlot, legSlot, kp, legSwing, move = null) {
    const offsets = p.offsets[sex], pivots = p.pivots[sex];
    this._scale.set(kp, kp, kp);
    let bodyQ = this._quat, root = this._world, headQ = this._quat;
    if (move) {
      bodyQ = this._quatBody.multiplyQuaternions(this._quat, this._quatTip.setFromAxisAngle(this._xAxis, move.pitch));
      headQ = this._quatHead.multiplyQuaternions(bodyQ, this._quatTip.setFromAxisAngle(this._xAxis, move.head));
      root = this._root.set(0, move.up * kp, move.forward * kp).applyQuaternion(this._quat).add(this._world);
    }
    this._mat4.compose(root, bodyQ, this._scale);
    im.body.setMatrixAt(torsoSlot, this._mat4);

    this._local.copy(offsets.head);
    this._local.multiplyScalar(kp).applyQuaternion(bodyQ).add(root);
    this._mat4.compose(this._local, headQ, this._scale);
    im.head.setMatrixAt(torsoSlot, this._mat4);

    // Diagonal legs swing opposite, so one sin/cos pair serves the body
    const legS = Math.sin(legSwing / 2), legC = Math.cos(legSwing / 2);
    const legSign = this.LIMB_SIGNS;
    for (let pi = 0; pi < this.LIMB_NAMES.length; pi++) {
      const part = this.LIMB_NAMES[pi];
      if (move) {
        // Key angles are from world down, so the body's tip comes off
        const half = ((this.LIMB_FRONT[pi] ? move.front : move.back) - move.pitch) / 2;
        this._quatLeg.set(Math.sin(half), 0, 0, Math.cos(half));
      } else this._quatLeg.set(legSign[pi] * legS, 0, 0, legC);
      this._quatFinal.multiplyQuaternions(bodyQ, this._quatLeg);

      this._pivot.copy(pivots[part]);
      this._pivot.multiplyScalar(kp).applyQuaternion(bodyQ).add(root);

      this._local.set(0, -p.limbHalf * kp, 0).applyQuaternion(this._quatFinal);
      this._local.add(this._pivot);

      this._mat4.compose(this._local, this._quatFinal, this._scale);
      im[part].setMatrixAt(legSlot, this._mat4);
    }
  }

  humanDetail(on) {
    const D = this.human.detail;
    if (on === D.on) return;
    D.on = on;
    if (on && !D.detailed) {
      const a = paintHumanAtlas(DETAIL.people.atlas);
      D.detailed = { rest: buildHumanGeometry(DETAIL.people.rings), paint: a.paint, mask: a.mask };
    }
    const use = on ? D.detailed : D.plain;
    D.paintU.value = use.paint;
    D.maskU.value = use.mask;
    for (const g of D.bodies) this.setHumanRest(g, use.rest);
  }

  setHumanRest(g, rest) {
    g.setIndex(rest.index);
    for (const k in rest.attributes) g.setAttribute(k, rest.attributes[k]);
  }

  // The player's body is a separate mesh, so it registers to follow humanDetail
  addHumanBody(g) {
    const D = this.human.detail;
    this.setHumanRest(g, (D.on ? D.detailed : D.plain).rest);
    D.bodies.push(g);
  }

  bySex(type, make) {
    const { male, female } = QUADRUPED_SHAPE[type], made = make('male');
    return { male: made, female: male === female ? made : make('female') };
  }

  buildSexes(type) {
    const rects = QUADRUPED_RECTS[type], built = new Map(), half = this.LIMB_HALF[type];
    const geometryOf = (part, left) => {
      const key = left && part.spines?.some(s => s.mirrored) ? 'left' : 'right';
      const sides = built.get(part) ?? built.set(part, {}).get(part);
      return sides[key] ??= buildQuadrupedPart(part, rects, key === 'left');
    };
    this.MATERIALS[type] = this.bySex(type, sex => coatMaterial(paintQuadrupedAtlas(type, sex)));
    this.GEOMETRIES[type] = this.bySex(type, sex => {
      const shape = QUADRUPED_SHAPE[type][sex], { head, antlers } = shape;
      // Antlers are part of the head, so they add no draw call
      const crowned = antlers ? { spines: head.spines, limbs: [...head.limbs, ...antlers.limbs] } : head;
      return {
        body: geometryOf(shape.body), head: geometryOf(crowned),
        ...Object.fromEntries(this.LIMB_NAMES.map(n => [n, geometryOf(shape[n.slice(0, 4)], n.endsWith('L'))]))
      };
    });
    this.PIVOT_OFFSETS[type] = this.bySex(type, sex => Object.fromEntries(this.LIMB_NAMES.map(n => {
      const [x, y, z] = QUADRUPED_SHAPE[type][sex].joints[n.slice(0, 4)];
      return [n, new THREE.Vector3(n.endsWith('L') ? -x : x, y, z)];
    })));
    this.PART_OFFSETS[type] = this.bySex(type, sex => ({
      head: new THREE.Vector3(...QUADRUPED_SHAPE[type][sex].joints.head),
      ...Object.fromEntries(Object.entries(this.PIVOT_OFFSETS[type][sex]).map(([n, hip]) => [n, new THREE.Vector3(hip.x, hip.y - half, hip.z)]))
    }));
    // Without antlers, so they don't widen the shadow or how high a lying body rests
    this.REST_BOUNDS[type] = this.bySex(type, sex => {
      const box = new THREE.Box3(), part = new THREE.Box3(), at = this.PART_OFFSETS[type][sex];
      for (const [name, geo] of Object.entries({ ...this.GEOMETRIES[type][sex], head: geometryOf(QUADRUPED_SHAPE[type][sex].head) })) {
        geo.computeBoundingBox();
        box.union(part.copy(geo.boundingBox).translate(at[name] ?? new THREE.Vector3()));
      }
      return box;
    });
  }

  restBox(type, sex) {
    if (type !== 'human') return this.REST_BOUNDS[type][sex];
    const g = this.human.rest;
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox;
  }

  static queueUpload(attr, lo, n) {
    const per = attr.itemSize, pending = attr.updateRanges;
    let a = lo * per, b = n * per;
    for (let i = 0; i < pending.length; i++) {
      const r = pending[i];
      if (r.start < a) a = r.start;
      if (r.start + r.count > b) b = r.start + r.count;
    }
    attr.clearUpdateRanges();
    attr.addUpdateRange(a, b - a);
    attr.needsUpdate = true;
  }

  // Must place the gun as the shader places the rig
  placeNpcGun(a, n, aim, kp, originY, { gait, act, fight, headStep }, o) {
    const S = this._gun;
    for (let i = 0; i < 4; i++) { S.gait[i] = gait[o + i]; S.act[i] = act[o + i]; S.fight[i] = fight[o + i]; }
    const h = humanGunHand(aim, 0, 0, -1, humanGaitTerms(S.gait, S.act, S.fight, headStep[o + 1], S.terms), a.look.shape.shoulder, S.hand);
    S.barrel.setFromAxisAngle(this._xAxis, Math.atan2(Math.cos(h.angle), -Math.sin(h.angle)));
    S.q.setFromAxisAngle(this._yAxis, a.facingAngle).multiply(S.barrel);
    S.p.set(h.x * kp, h.y * kp, h.z * kp).applyAxisAngle(this._yAxis, a.facingAngle);
    S.p.x += a.position.x; S.p.y += originY; S.p.z += a.position.z;
    S.m.compose(S.p, S.q, S.one);
    this.npcGuns.setMatrixAt(n, S.m);
    return n + 1;
  }

  init() {
    const H = this.human;
    if (!H.mesh.parent) scene.add(H.mesh);
    if (!this.npcGuns.parent) scene.add(this.npcGuns);
    this.npcGuns.count = 0;
    H.lookOwner.fill(null);
    H.geometry.instanceCount = 0;
    H.mesh.visible = false;
    const B = this.billboards;
    if (!B.mesh.parent) scene.add(B.mesh);
    B.cardOwner.fill(null);
    B.geometry.instanceCount = 0;
    B.mesh.visible = false;
    for (const type of this.BOX_RIG_TYPES) {
      if (this.meshes[type]) for (const mesh of this.meshesOf(type)) { scene.remove(mesh); mesh.dispose(); }
      const partMesh = (sex, name) => {
        const geom = this.GEOMETRIES[type][sex][name];
        return new THREE.InstancedMesh(name.endsWith('R') ? geometryView(geom, 1) : geom, this.MATERIALS[type][sex], this.MAX_INSTANCES);
      };
      const group = named => ({ meshes: Object.fromEntries(named), used: 0, colKeys: [], colorsDirty: false });
      const p = this.passById[NPC_TYPE_IDS[type]];
      // Both sexes share the leg meshes, so only the torso and head cost a draw call per sex
      p.legs = group(this.LIMB_NAMES.map(name => [name, partMesh('male', name)]));
      p.torsos = this.bySex(type, sex => group(this.TORSO_NAMES.map(name => [name, partMesh(sex, name)])));
      this.meshes[type] = this.bySex(type, sex => ({ ...p.torsos[sex].meshes, ...p.legs.meshes }));
      for (const mesh of this.meshesOf(type)) {
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
    }
  }

  meshesOf(type) { return new Set(Object.values(this.meshes[type]).flatMap(im => Object.values(im))); }

  // Rig units
  simRig(type, sex) {
    const [halfX, halfY, halfZ] = QUADRUPED_BODY_HALF[type], limbHalf = this.LIMB_HALF[type], pivots = this.PIVOT_OFFSETS[type][sex];
    const anchor = NPC_FIGHT_MOVES[type].anchor, box = this.REST_BOUNDS[type][sex], hits = this.hitCapsules(type, sex);
    const hips = this.LIMB_NAMES.map(n => pivots[n]);
    const feet = hips.map(h => new THREE.Vector3(h.x, h.y - 2 * limbHalf, h.z));
    const neck = this.PART_OFFSETS[type][sex].head, headSpine = QUADRUPED_SHAPE[type][sex].head.spines[0];
    const skullRings = headSpine.rings.slice(0, headSpine.skullRings), mean = k => skullRings.reduce((sum, ring) => sum + ring[k], 0) / skullRings.length;
    const skull = new THREE.Vector3(neck.x, neck.y + mean(0), neck.z + mean(1));
    return {
      // Must match BoxFall's order, rear, front, top, hips, feet, neck, skull
      points: [new THREE.Vector3(0, 0, -halfZ), new THREE.Vector3(0, 0, halfZ), new THREE.Vector3(0, halfY, 0), ...hips, ...feet, neck, skull],
      limbHalf, skullR: Math.max(...skullRings.map(ring => ring[3])),
      bodyR: Math.min(halfX, halfY), footR: QUADRUPED_FOOT_R[type],
      walkSwing: this.WALK[type], fightAnchor: anchor ? pivots[anchor] : null,
      lieDrop: SPECIES[type].lift - Math.max(box.max.x, -box.min.x),
      hits, hitR: HIT_POSE_ROOM + Math.max(...hits.flatMap(h => [h.from, h.to].map(p => Math.hypot(...p) + h.r)))
    };
  }

  // Ears, antlers and tails can't be hit
  hitCapsules(type, sex) {
    const shape = QUADRUPED_SHAPE[type][sex], limbTop = HIT_ZONES[type].limbBelow * NPC_SIZE[type].rig - SPECIES[type].lift;
    const chain = (spine, at, joint, zoneOf) => {
      const beads = spine.rings.map(([y, z, tiltDeg, rx, back, belly]) => {
        // Its back and belly reach differ
        const tilt = tiltDeg * Math.PI / 180, mid = (belly - back) / 2;
        return { p: [at.x, at.y + y - mid * Math.cos(tilt), at.z + z + mid * Math.sin(tilt)], r: (rx + (back + belly) / 2) / 2 };
      });
      return beads.slice(1).map((b, i) => ({ from: beads[i].p, to: b.p, r: (beads[i].r + b.r) / 2, joint, zone: zoneOf(i + 1, (beads[i].p[1] + b.p[1]) / 2) }));
    };
    const offsets = this.PART_OFFSETS[type][sex], { head } = offsets, skull = shape.head.spines[0].skullRings;
    return [
      ...chain(shape.body.spines[0], new THREE.Vector3(), null, () => 'body'),
      // A sign of 0 marks the head, which nods instead of swinging
      ...chain(shape.head.spines[0], head, { y: head.y, z: head.z, sign: 0, front: false }, ring => ring < skull ? 'head' : 'body'),
      ...this.LIMB_NAMES.flatMap((name, l) => {
        const hip = this.PIVOT_OFFSETS[type][sex][name], joint = { y: hip.y, z: hip.z, sign: this.LIMB_SIGNS[l], front: this.LIMB_FRONT[l] };
        return chain(shape[name.slice(0, 4)].spines[0], offsets[name], joint, (ring, y) => y < limbTop ? 'limb' : 'body');
      })
    ];
  }

  // -1 when every row is taken
  rowFor(a) {
    let e = this._rowOf.get(a);
    if (!e) {
      if (this._ragdollRows.length === 0) return -1;
      e = { row: this._ragdollRows.pop(), pass: 0 };
      this._rowOf.set(a, e);
    }
    e.pass = this._pass;
    return e.row;
  }

  // The player places this body, not the reverse, so it is stepped here and pulled toward the lying pose
  bodyDown(a, now, kp, x, y, z, facing, ground, out) {
    const f = this._bodyFall, allowed = ecosystem.ragdolls, row = HUMAN_RAG_ROWS - 1;
    if (f.owner && (now >= a.downUntil || !allowed)) f.owner = null;
    if (!f.owner && allowed && a.isDown(now) && now - a.downAt <= NPC_FALL_S) {
      this._world.set(x, y, z);
      this._quat.setFromAxisAngle(this._yAxis, facing);
      f.start(a, this._world, this._quat, kp, ground);
      f.owner = a;
      this._bodyTicks = ecosystem.ticks;
    }
    if (!f.owner) { writeHumanDown(a, now, this.human.lieHalf, out, 0); return; }
    const box = ecosystem.fallBox();
    for (; this._bodyTicks < ecosystem.ticks; this._bodyTicks++) if (now < a.downUntil - NPC_GETUP_S) {
      f.body.step(box);
      const reach = f.lieReach * Math.sin(downShare(a, now) * Math.PI / 2);
      f.body.pullToward(a.position.x + Math.sin(a.downYaw) * reach, a.position.z + Math.cos(a.downYaw) * reach, PLAYER_RAGDOLL_ANCHOR_PER_S);
    }
    out[0] = 0; out[1] = 0; out[2] = humanRagdollStand(a, now); out[3] = row + 1;
    this._humanPose.pose(f, row, this.human.ragdoll.image.data, x, y, z, facing);
    this.human.ragdoll.needsUpdate = true;
  }

  // Corpses are drawn near only, since billboards have no lying frame
  update(animals, deltaTime, corpses = ecosystem.corpses) {
    updateNpcFrustum();
    this.beginPass(deltaTime);
    const d = this._draw, lod2 = perf.npcLodDist * perf.npcLodDist;
    const lists = this._lists;
    lists[0] = animals; lists[1] = corpses;
    for (let li = 0; li < lists.length; li++) for (const a of lists[li]) {
      const corpse = li === 1;   // true means a dead body from ecosystem.corpses, false a live animal
      if (!corpse && !a.alive) continue;
      const human = a.typeId === HUMAN_TYPE_ID, p = this.passById[a.typeId];
      if (!this.hasRoom(p, human)) continue;

      const kp = a.rigScale();
      this.advanceGait(a, p, human, corpse, kp);   // before the cull, so off-screen bodies walk and are heard too
      if (this.isCulled(a)) continue;

      const originY = a.originY();
      const ex = a.position.x - viewPos.x, ey = a.position.y - viewPos.y, ez = a.position.z - viewPos.z;
      const far = ex * ex + ey * ey + ez * ez > lod2;
      if (!far) {
        if (human) this.writePerson(a, corpse, kp, originY);
        else this.writeBoxRig(a, p, kp, originY);
      } else if (!corpse) this.writeBillboard(a, p, human, kp, originY);
    }
    this.finishPeople();
    this.finishBillboards();
    this.freeRagdollRows();
    this.finishBoxRigs();
  }

  beginPass(deltaTime) {
    this._pass++;
    const d = this._draw, planes = npcFrustum.planes;
    d.deltaTime = deltaTime;
    d.now = ecosystem.time;
    d.inVr = renderer.xr.isPresenting;   // true means every body counts as on screen
    d.people = d.guns = d.cards = 0;
    d.looksFrom = this.MAX_INSTANCES;
    d.cardsFrom = this.billboards.max;
    d.ragdollBones = d.fistFights = false;
    for (let i = 0; i < 6; i++) {
      const plane = planes[i], o = i * 4;
      d.planes[o] = plane.normal.x; d.planes[o + 1] = plane.normal.y; d.planes[o + 2] = plane.normal.z; d.planes[o + 3] = plane.constant;
    }
    for (const p of this.passById) {
      const im = this.meshes[p.type];
      p.im = im || null;
      p.billboarded = 0; p.full = false;
      if (im) for (const g of this.groupsOf(p)) { g.used = 0; g.colorsDirty = false; }
    }
  }

  hasRoom(p, human) {
    if (human) return this._draw.people + p.billboarded < this.MAX_INSTANCES;
    if (p.im === null || p.full) return false;
    p.full = p.legs.used + p.billboarded >= this.MAX_INSTANCES;
    return !p.full;
  }

  advanceGait(a, p, human, corpse, kp) {
    const { deltaTime, now } = this._draw;
    const phaseBefore = human ? a.gait.phase : a.animTime;
    if (human) stepGait(a.gait, a.position.x, a.position.z, deltaTime ? NPC_TICK_S : 0, HUMAN_LEG * kp, HUMAN_GAIT_EASE);
    else if (deltaTime && a.moving) {
      const v = a.stepLength() / NPC_TICK_S;
      const perCycle = 4 * p.legLen * kp * Math.sin(legSwingOf(a, p.rigs[a.sex]));
      const hz = Math.min(GAIT_MAX_HZ, v / perCycle) * GAIT_CADENCE_SCALE;
      a.animTime += deltaTime * hz * 2 * Math.PI;
    }
    const phase = human ? a.gait.phase : a.animTime;
    if (!corpse && footfallBetween(phaseBefore, phase) && !a.isDown(now)) {
      sound.emit('footstep', a.position.x, a.position.y, a.position.z, a);
    }
  }

  isCulled(a) {
    if (this._draw.inVr) return false;
    const planes = this._draw.planes, body = a.fall ? a.fall.body : null;
    const x = body ? body.boundX : a.position.x, y = body ? body.boundY : a.position.y, z = body ? body.boundZ : a.position.z;
    const outside = -(body ? body.boundR : NPC_BODY_R * a.heightScale);
    for (let o = 0; o < 24; o += 4) if (planes[o] * x + planes[o + 1] * y + planes[o + 2] * z + planes[o + 3] < outside) return true;
    return false;
  }

  // The frame is picked here and in the shader
  writeBillboard(a, p, human, kp, originY) {
    const B = this.billboards, d = this._draw, n = d.cards++, o = n * 4;
    const pose = B.pose.array, frame = B.frame.array, tint = B.tint.array, width = B.width.array;
    pose[o] = a.position.x; pose[o + 1] = originY; pose[o + 2] = a.position.z; pose[o + 3] = a.facingAngle;
    frame[o] = p.cardFrame[0] * kp; frame[o + 1] = p.cardFrame[1] * kp;
    const L = a.look;   // null for species without looks
    if (human) {
      frame[o + 2] = L.outfit * 2 + (L.female ? 1 : 0);
      frame[o + 3] = a.gait.swing < BB_STAND_SWING ? 0 : 1 + Math.round(a.gait.phase * BB_PHASE_K) % BB_PHASES;
    } else {
      frame[o + 2] = p.cardLooks[a.sex];
      frame[o + 3] = a.moving ? 1 + ((Math.round(a.animTime * BB_PHASE_K) % BB_PHASES) + BB_PHASES) % BB_PHASES : 0;
    }
    p.billboarded++;
    if (B.cardOwner[n] === a) return;
    B.cardOwner[n] = a;
    if (human) {
      tint[o] = L.skinRGB; tint[o + 1] = L.shirt; tint[o + 2] = L.pants; tint[o + 3] = HUMAN_HAIR[+L.female][L.variant];
      width[n] = humanCardWidth(L);
    } else {
      tint[o] = p.cardTints[a.sex]; tint[o + 1] = tint[o + 2] = tint[o + 3] = 0;
      width[n] = 1;
    }
    d.cardsFrom = Math.min(d.cardsFrom, n);
  }

  // A `row` of -1 means no fall, or every ragdoll row taken
  // Returns whether it drew a fist fight
  writeBodyPose(a, kp, row, pose, o) {
    const now = ecosystem.time, { gait, act, down } = pose;
    gait[o] = kp; gait[o + 1] = a.gait.phase; gait[o + 2] = a.gait.swing; gait[o + 3] = a.gait.run;
    if (row >= 0) { down[o] = 0; down[o + 1] = 0; down[o + 2] = humanRagdollStand(a, now); down[o + 3] = row + 1; }
    else writeHumanDown(a, now, this.human.lieHalf, down, o);
    act[o + 3] = 0;
    return writeFistFight(a, now, a.gun !== null, pose, o);
  }

  // Where the brain goes in a person drawn this pass, in world space. The result is reused by the next call
  headPose(a) {
    const { pose, facing, out } = this._head, row = a.fall ? this._rowOf.get(a)?.row ?? -1 : -1;
    out.rigScale = a.rigScale();
    this.writeBodyPose(a, out.rigScale, row, pose, 0);
    const bone = (row * HUMAN_RAG_TEXELS + HUMAN_RAG_HEAD * 2) * 4;   // two texels a bone, four numbers a texel
    out.position.fromArray(BRAIN_IN_HEAD.at);
    humanHeadPose(pose.gait, pose.act, pose.fight, pose.headStep[1], pose.down, this.human.ragdoll.image.data, bone, out.position, out.turn);
    facing.setFromAxisAngle(this._yAxis, a.facingAngle);
    out.position.multiplyScalar(out.rigScale).applyQuaternion(facing);
    out.position.x += a.position.x; out.position.y += a.originY(); out.position.z += a.position.z;
    out.turn.premultiply(facing);
    return out;
  }

  writePerson(a, corpse, kp, originY) {
    const H = this.human, d = this._draw, now = d.now, n = d.people++, o = n * 4;
    const pose = H.pose.array, act = H.act.array;
    const row = a.fall ? this.rowFor(a) : -1;
    pose[o] = a.position.x; pose[o + 1] = originY; pose[o + 2] = a.position.z; pose[o + 3] = a.facingAngle;
    if (this.writeBodyPose(a, kp, row, this._bodyPose, o)) d.fistFights = true;
    H.headStep.array[o] = brainShown(a.brain) ? 1 : 0;
    // A knocked-down body's arms leave the gun pose, so its gun is not drawn
    if (a.gun !== null && !corpse) {
      const aim = now - a.lastShotAt < RULE_PEOPLE.aimHoldS ? 1 : 0;
      act[o + 3] = humanGunPack(aim, 0, 0, 1, -1);
      if (a.fall === null && downShare(a, now) === 0) d.guns = this.placeNpcGun(a, d.guns, aim, kp, originY, this._bodyPose, o);
    }
    if (row >= 0) {
      this._humanPose.pose(a.fall, row, H.ragdoll.image.data, a.position.x, originY, a.position.z, a.facingAngle);
      d.ragdollBones = true;
    }
    if (H.lookOwner[n] === a) return;
    H.lookOwner[n] = a;
    writeHumanLook(a.look, H.look.array, H.shape.array, o);
    d.looksFrom = Math.min(d.looksFrom, n);
  }

  // Every near animal takes one leg slot, and one torso slot from its shape's group
  groupsOf(p) { return new Set([p.legs, p.torsos.male, p.torsos.female]); }

  takeSlot(group, color) {
    const slot = group.used++;
    if (group.colKeys[slot] !== color) {
      group.colKeys[slot] = color;
      for (const name in group.meshes) group.meshes[name].setColorAt(slot, color);
      group.colorsDirty = true;
    }
    return slot;
  }

  writeBoxRig(a, p, kp, originY) {
    const now = this._draw.now, { sex } = a, im = p.im[sex], rig = p.rigs[sex], color = p.colors[sex];
    const legSlot = this.takeSlot(p.legs, color), torsoSlot = this.takeSlot(p.torsos[sex], color);
    this._quat.setFromAxisAngle(this._yAxis, a.facingAngle);
    this._world.set(a.position.x, originY, a.position.z);
    const pose = boxRigPose(a, now, rig, this._rigPose);
    if (pose.roll !== 0) {
      this._quat.multiply(this._quatRoll.setFromAxisAngle(this._zAxis, pose.roll));
      this._world.y -= pose.sink * kp;
    }
    this.poseBoxRig(p, sex, im, torsoSlot, legSlot, kp, pose.legSwing, pose.move);
    // Overwrites the standing pose, blending back over the rise
    if (a.fall) this._boxPose.pose(a.fall, rig, im, torsoSlot, legSlot, this.LIMB_NAMES, ragdollRise(a, now));
  }

  finishPeople() {
    const H = this.human, d = this._draw, n = d.people;
    H.geometry.instanceCount = n;
    H.mesh.visible = n > 0;
    this.npcGuns.count = d.guns;
    if (d.guns > 0) AnimalRenderer.queueUpload(this.npcGuns.instanceMatrix, 0, d.guns);
    if (n === 0) return;
    for (const attribute of [H.pose, H.gait, H.act, H.down, H.headStep]) AnimalRenderer.queueUpload(attribute, 0, n);
    if (d.fistFights) for (const attribute of [H.fight, H.armL, H.armR]) AnimalRenderer.queueUpload(attribute, 0, n);
    if (d.ragdollBones) H.ragdoll.needsUpdate = true;
    if (d.looksFrom < n) for (const attribute of [H.look, H.shape]) AnimalRenderer.queueUpload(attribute, d.looksFrom, n);
  }

  finishBillboards() {
    const B = this.billboards, d = this._draw, n = d.cards;
    B.geometry.instanceCount = n;
    B.mesh.visible = n > 0;
    if (n === 0) return;
    for (const attribute of [B.pose, B.frame]) AnimalRenderer.queueUpload(attribute, 0, n);
    if (d.cardsFrom < n) for (const attribute of [B.tint, B.width]) AnimalRenderer.queueUpload(attribute, d.cardsFrom, n);
  }

  freeRagdollRows() {
    for (const [a, e] of this._rowOf) if (e.pass !== this._pass || !a.fall) { this._rowOf.delete(a); this._ragdollRows.push(e.row); }
  }

  finishBoxRigs() {
    for (const type of this.BOX_RIG_TYPES) {
      const p = this.passById[NPC_TYPE_IDS[type]];
      if (p.im === null) continue;
      for (const g of this.groupsOf(p)) for (const name in g.meshes) {
        perf.instances(g.meshes[name], g.used);
        if (g.colorsDirty) perf.instanceColors(g.meshes[name], g.used);
      }
    }
  }
}
export const animalRenderer = new AnimalRenderer();
