import * as THREE from 'three';
import {
  EMOJI_FONT, BAR_TEXT_WIDTHS_MAX, NPC_RIG_TOP, NPC_UNIT, NPC_STATS_R, NPC_STATS_UP, BAR_STEPS, BAR_RELEASE_TICKS,
  ARROW_STEPS, BAR_W_M, BAR_ABOVE, BAR_COLORS, BAR_ICONS, FAR_STAT_MAX, FAR_PANEL_SCALE, FAR_PAGE_PX, FAR_CELL_GUTTER,
  FAR_REDRAW_MAX, BAR_CANVAS_W, BAR_CANVAS_H, BAR_ROW_H, BAR_TEXT_FONT, BAR_ROW_GAP, BAR_SPRITE_CANVAS_H, BAR_H_M,
  LOBE_RADIUS, LOBE_COLS, BRAIN_SCALE, BRAIN_HALF_H, BRAIN_ABOVE, VITALS_MODES, VITALS_CYCLES, BRAIN_DIM,
  BRAIN_BUILDS_PER_TICK, NEED_FULL
} from './1-config.js';
import {
  fmt
} from './2-core.js';
import {
  scene, viewPos, viewQuat, perf
} from './3-gfx.js';
import {
  providers
} from './4-provider.js';
import {
  SpikingNetwork
} from './7a-ml.js';
import {
  personInfoKey, personInfoFields, personBodyFields
} from './7d-human-body.js';
import {
  simSky
} from './7e-sky-clock.js';
import {
  ecosystem, Animal
} from './7f-sim.js';
import {
  BrainView, LOBE_CENTERS
} from './7g-brain-view.js';
import {
  updateNpcFrustum, npcOnScreen
} from './7h-view-frustum.js';

const STAT_LABEL_MAX = 100;
const BAR_PAD = 4;            // px
const PERSON_ROWS = 3;        // one fewer without the composition row
const STAT_PART_GAP = 0.15;   // share of font px
const STAT_ARROWED = [false, true, true, true];   // health has no memory arrow
const FIELD_FONT = px => `${px}px sans-serif`;
const STAT_FONT = px => `bold ${px}px sans-serif`;
const ICON_FONT = px => `${px}px ${EMOJI_FONT}`;

class HealthBars {
  constructor() {
    this.bars = new Map();
    this.spare = [];
    this.seen = new Set();

    // Far panels share the near canvas's layout, drawn small
    this.cellW = Math.ceil(BAR_CANVAS_W * FAR_PANEL_SCALE);
    this.cellH = Math.ceil(BAR_SPRITE_CANVAS_H * FAR_PANEL_SCALE);
    this.pageCols = Math.floor(FAR_PAGE_PX / (this.cellW + 2 * FAR_CELL_GUTTER));
    this.pageCells = this.pageCols * Math.floor(FAR_PAGE_PX / (this.cellH + 2 * FAR_CELL_GUTTER));
    this.farPanelGeo = new THREE.PlaneGeometry(BAR_W_M, BAR_H_M);
    this.farPanelGeo.translate(0, BAR_H_M / 2, 0);
    this.pages = [];
    this.farCells = new Map();   // far person to atlas cell
    this.freeCells = [];
    this.addPage();              // made at load so compileAsync builds its shader

    const c = new THREE.Color();

    const lobeGeo = new THREE.IcosahedronGeometry(LOBE_RADIUS * BRAIN_SCALE, 0);
    this.farLobes = new THREE.InstancedMesh(lobeGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), FAR_STAT_MAX * 2);
    this.farLobes.setColorAt(0, c.set(0));
    this.farLobes.frustumCulled = false;
    this.farLobes.count = 0;
    this.farLobes.visible = false;
    scene.add(this.farLobes);
    this.lobeBase = LOBE_COLS.map(h => new THREE.Color(h));

    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._c = new THREE.Color();
    this._lists = [null, null];
    this.tick = 0;
    this.mode = VITALS_CYCLES.observer.start;   // a VITALS_MODES key
    this.view = VITALS_MODES[this.mode];
    this.enabled = this.view.on;
    this.textWidths = new Map();   // font + '\n' + text to px

    // Hidden stand-ins so compileAsync builds the sprite and brain shaders
    this.warmBar = this.makeBar();
    this.warmBrain = new BrainView(new SpikingNetwork(Animal.INPUT_DIMS));
  }

  // Its rows differ, so every panel repaints
  setMode(m) {
    this.mode = m;
    this.view = VITALS_MODES[m];
    for (const bar of this.bars.values()) bar.key = -1;
    for (const cell of this.farCells.values()) cell.key = -1;
    this.applyShown();
  }

  applyShown() {
    this.enabled = this.view.on;
    if (this.enabled) return;
    for (const bar of this.bars.values()) {
      bar.sprite.visible = false;
      if (bar.brain) bar.brain.hide();
    }
    for (const page of this.pages) perf.instances(page.mesh, 0);
    perf.instances(this.farLobes, 0);
  }

  firing(act) {
    let n = 0;
    for (let i = 0; i < act.length; i++) if (act[i] >= 1.0) n++;
    return n / act.length;
  }

  addPage() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = FAR_PAGE_PX;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = this.farPanelGeo.clone();
    const cellUv = new THREE.InstancedBufferAttribute(new Float32Array(this.pageCells * 2), 2);
    cellUv.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('cellUv', cellUv);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: tex },
        cellSize: { value: new THREE.Vector2(this.cellW / FAR_PAGE_PX, this.cellH / FAR_PAGE_PX) }
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec2 cellUv;
        uniform vec2 cellSize;
        varying vec2 vUv;
        void main() {
          vUv = cellUv + uv * cellSize;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(map, vUv);
          #include <colorspace_fragment>
        }`
    });
    const mesh = new THREE.InstancedMesh(geo, mat, this.pageCells);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;   // same as the near sprites
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    const page = { canvas, ctx: canvas.getContext('2d'), tex, mesh, cellUv, used: 0, n: 0 };   // used is cells handed out, n the instances this frame
    this.pages.push(page);
    return page;
  }

  takeCell() {
    if (this.freeCells.length) return this.freeCells.pop();
    let page = this.pages[this.pages.length - 1];
    if (page.used === this.pageCells) page = this.addPage();
    const i = page.used++;
    const x = (i % this.pageCols) * (this.cellW + 2 * FAR_CELL_GUTTER) + FAR_CELL_GUTTER;
    const y = Math.floor(i / this.pageCols) * (this.cellH + 2 * FAR_CELL_GUTTER) + FAR_CELL_GUTTER;
    return {
      page, ctx: page.ctx, tex: page.tex, scale: FAR_PANEL_SCALE, x, y,
      u: x / FAR_PAGE_PX, v: 1 - (y + this.cellH) / FAR_PAGE_PX,   // canvas textures flip, so v counts up
      key: -1, infoKey: -1, tick: 0
    };
  }

  makeBar() {
    const canvas = document.createElement('canvas');
    canvas.width = BAR_CANVAS_W; canvas.height = BAR_SPRITE_CANVAS_H;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false, toneMapped: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(BAR_W_M, BAR_H_M, 1);
    sprite.center.set(0.5, 0);
    sprite.renderOrder = 2;
    sprite.visible = false;
    scene.add(sprite);
    return {
      sprite, canvas, ctx: canvas.getContext('2d'), tex, scale: 1, x: 0, y: 0, key: -1, infoKey: -1,
      brain: null, nearTick: 0
    };
  }

  headTop(a) {
    const hs = a.heightScale;
    return a.position.y + (NPC_RIG_TOP[a.type] * hs - a.footLift()) * NPC_UNIT;
  }

  // Snapped, and -1 for none
  heading(a, target) {
    if (!target.known) return -1;
    const rel = Math.atan2(target.sin, target.cos) - a.facingAngle;
    const k = Math.round(-rel / (2 * Math.PI) * ARROW_STEPS);
    return ((k % ARROW_STEPS) + ARROW_STEPS) % ARROW_STEPS;
  }

  arrow(ctx, x, y, size, step, color) {
    const u = size / 12;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(step / ARROW_STEPS * 2 * Math.PI);
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineWidth = 1.5 * u; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 4 * u); ctx.lineTo(0, -4 * u); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -6 * u); ctx.lineTo(-2.5 * u, -2 * u); ctx.lineTo(2.5 * u, -2 * u);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // An animal with no brain has its panel where the brain would be
  brainY(barY) {
    return barY + BRAIN_ABOVE + BRAIN_HALF_H * BRAIN_SCALE;
  }

  panelY(barY, hasBrain) {
    return hasBrain ? barY + 2 * BRAIN_ABOVE + 2 * BRAIN_HALF_H * BRAIN_SCALE : barY;
  }

  // A corpse has no headings, since it senses nothing
  readStats(a, now, vals, arrows) {
    const q = v => Math.floor(Math.max(0, Math.min(1, v)) * BAR_STEPS);
    const alive = a.alive;
    vals[0] = alive ? q(a.health / a.maxHealth) : 0;
    vals[1] = q(1 - Math.min(a.foodNeed, NEED_FULL) / NEED_FULL);
    vals[2] = q(1 - Math.min(a.waterNeed, NEED_FULL) / NEED_FULL);
    vals[3] = q(a.mateFill(alive ? now : a.diedAt));
    arrows[1] = alive ? this.heading(a, a.targets.food) : -1;
    arrows[2] = alive ? this.heading(a, a.targets.water) : -1;
    arrows[3] = alive ? this.heading(a, a.targets.mate) : -1;
  }

  infoKey(a) {
    if (a.type !== 'human') return 0;
    const metres = a.heightScale * NPC_RIG_TOP.human * NPC_UNIT * a.growthScale();   // crown height as drawn
    const age = a.isAdult ? Math.floor(a.ageYears()) : -1;
    return personInfoKey(age, a.sex, a.look, metres);
  }

  infoFields(a, key) {
    return [`Gen ${a.generation}`, ...personInfoFields(key, a.sex)];
  }

  bodyFields(a, key) {
    return personBodyFields(key, a.sex, a.look);
  }

  // Canvas px
  panelBottom(info) {
    return info ? BAR_SPRITE_CANVAS_H : BAR_CANVAS_H;
  }

  panelRows(info) {
    return info ? PERSON_ROWS - (this.view.comp ? 0 : 1) : 1;
  }

  panelTop(info) {
    return this.panelBottom(info) - this.panelRows(info) * BAR_ROW_H - 2 * BAR_PAD;
  }

  // A width depends only on font and text, and the cache starts over when full
  textWidth(ctx, font, text) {
    const key = font + '\n' + text, cache = this.textWidths;
    let w = cache.get(key);
    if (w === undefined) {
      if (cache.size >= BAR_TEXT_WIDTHS_MAX) cache.clear();
      w = ctx.measureText(text).width;
      cache.set(key, w);
    }
    return w;
  }

  fieldWidths(ctx, fields, px) {
    const font = ctx.font = FIELD_FONT(px);
    return fields.map(f => this.textWidth(ctx, font, f));
  }

  statWidths(ctx, px) {
    const statFont = ctx.font = STAT_FONT(px);
    const numberW = this.textWidth(ctx, statFont, String(STAT_LABEL_MAX)), gap = px * STAT_PART_GAP;
    const iconFont = ctx.font = ICON_FONT(px);
    return BAR_ICONS.map((icon, i) => this.textWidth(ctx, iconFont, icon) + gap + numberW + (STAT_ARROWED[i] ? gap + px : 0));
  }

  fitPx(widths) {
    let sum = 0;
    for (const w of widths) sum += w;
    const room = BAR_CANVAS_W - 2 * BAR_PAD - BAR_ROW_GAP * (widths.length - 1);
    return Math.min(BAR_TEXT_FONT, Math.floor(BAR_TEXT_FONT * room / sum));
  }

  spreadX(widths) {
    let sum = 0;
    for (const w of widths) sum += w;
    const gap = (BAR_CANVAS_W - 2 * BAR_PAD - sum) / (widths.length - 1);
    const xs = [];
    let x = BAR_PAD;
    for (const w of widths) { xs.push(x); x += w + gap; }
    return xs;
  }

  fieldRow(ctx, fields, rowCy, px) {
    const xs = this.spreadX(this.fieldWidths(ctx, fields, px));
    ctx.fillStyle = 'rgba(232, 228, 220, 0.95)';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let i = 0; i < fields.length; i++) ctx.fillText(fields[i], xs[i], rowCy);
  }

  statRow(ctx, vals, arrows, rowCy, px) {
    const xs = this.spreadX(this.statWidths(ctx, px)), gap = px * STAT_PART_GAP;
    const statFont = STAT_FONT(px), iconFont = ICON_FONT(px);
    ctx.font = statFont;
    const numberW = this.textWidth(ctx, statFont, String(STAT_LABEL_MAX));
    ctx.textBaseline = 'middle';
    for (let i = 0; i < BAR_ICONS.length; i++) {
      ctx.font = iconFont;
      ctx.textAlign = 'left';
      ctx.fillText(BAR_ICONS[i], xs[i], rowCy);
      const numberX = xs[i] + this.textWidth(ctx, iconFont, BAR_ICONS[i]) + gap;
      ctx.font = statFont;
      ctx.textAlign = 'center';
      ctx.fillStyle = BAR_COLORS[i];
      ctx.fillText(String(Math.round(vals[i] / BAR_STEPS * STAT_LABEL_MAX)), numberX + numberW / 2, rowCy);
      if (arrows[i] >= 0) this.arrow(ctx, numberX + numberW + gap + px / 2, rowCy, px, arrows[i], BAR_COLORS[i]);
    }
  }

  draw(slot, vals, arrows, a) {
    // A packed number needs no allocation
    const V = BAR_STEPS + 1, A = ARROW_STEPS + 1;
    const key = ((((((vals[0] * V + vals[1]) * V + vals[2]) * V + vals[3])
      * A + arrows[1] + 1) * A + arrows[2] + 1) * A + arrows[3] + 1);
    const info = this.infoKey(a);
    if (slot.key === key && slot.infoKey === info) return false;
    slot.key = key;
    slot.infoKey = info;
    const { ctx } = slot;
    ctx.setTransform(slot.scale, 0, 0, slot.scale, slot.x, slot.y);
    const body = info && this.view.comp ? this.bodyFields(a, info) : null;
    const details = info ? this.infoFields(a, info) : null;
    let px = this.fitPx(this.statWidths(ctx, BAR_TEXT_FONT));
    if (body) px = Math.min(px, this.fitPx(this.fieldWidths(ctx, body, BAR_TEXT_FONT)));
    if (details) px = Math.min(px, this.fitPx(this.fieldWidths(ctx, details, BAR_TEXT_FONT)));
    const panelTop = this.panelTop(info);
    const rowCy = r => panelTop + BAR_PAD + (r + 0.5) * BAR_ROW_H;
    ctx.clearRect(0, 0, BAR_CANVAS_W, BAR_SPRITE_CANVAS_H);
    ctx.fillStyle = 'rgba(12, 15, 21, 0.7)';
    ctx.fillRect(0, panelTop, BAR_CANVAS_W, this.panelBottom(info) - panelTop);
    let r = 0;
    if (body) this.fieldRow(ctx, body, rowCy(r++), px);
    if (details) this.fieldRow(ctx, details, rowCy(r++), px);
    this.statRow(ctx, vals, arrows, rowCy(r), px);
    slot.tex.needsUpdate = true;
    return true;
  }

  // Near slots follow the close crowd and free after BAR_RELEASE_TICKS
  update(animals, corpses = ecosystem.corpses) {
    if (!this.enabled) return;
    const tick = ++this.tick;
    const now = ecosystem.time;
    const vals = [0, 0, 0, 0], arrows = [-1, -1, -1, -1];
    const showPanel = this.view.panel;   // true means stats panels draw over the brains
    const seen = this.seen;
    seen.clear();

    updateNpcFrustum();
    const cam = viewPos, cq = viewQuat;
    this._right.set(1, 0, 0).applyQuaternion(cq);
    this._up.set(0, 1, 0).applyQuaternion(cq);
    const lod2 = perf.npcLodDist * perf.npcLodDist, farMax2 = perf.farStatDist * perf.farStatDist;
    BrainView.syncViewport();
    let builds = 0;
    let nf = 0;
    let nl = 0;
    let redraws = 0;
    for (const page of this.pages) page.n = 0;

    const qx = cq.x, qy = cq.y, qz = cq.z, qw = cq.w;
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2;
    const wx = qw * x2, wy = qw * y2, wz = qw * z2;
    const r0 = 1 - (yy + zz), r1 = xy + wz, r2 = xz - wy;
    const r4 = xy - wz, r5 = 1 - (xx + zz), r6 = yz + wx;
    const r8 = xz + wy, r9 = yz - wx, r10 = 1 - (xx + yy);
    const lobeArr = this.farLobes.instanceMatrix.array;

    const lists = this._lists;
    lists[0] = animals; lists[1] = corpses;
    for (let li = 0; li < lists.length; li++) for (const a of lists[li]) {
      if (li === 0 && !a.alive) continue;   // the dead show from the corpse list only
      let bar = this.bars.get(a);
      if (bar) seen.add(a);

      // The panel stands where the body is, which a falling body moves
      const px = a.position.x, pz = a.position.z;
      const ex = px - cam.x, ey = a.position.y - cam.y, ez = pz - cam.z;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > farMax2) continue;
      const barY = this.headTop(a) + BAR_ABOVE;
      if (!npcOnScreen(px, barY + NPC_STATS_UP, pz, NPC_STATS_R)) continue;
      const nn = a.brain;
      const statY = this.panelY(barY, nn !== null);
      if (d2 > lod2) {
        if (nf >= FAR_STAT_MAX) continue;

        if (showPanel) {
          let cell = this.farCells.get(a);
          if (!cell) { cell = this.takeCell(); this.farCells.set(a, cell); }
          cell.tick = tick;
          this.readStats(a, now, vals, arrows);
          if (redraws < FAR_REDRAW_MAX && this.draw(cell, vals, arrows, a)) redraws++;
          if (cell.key !== -1) {   // an unpainted cell waits for spare redraws
            const page = cell.page, k = page.n++, o = k * 16, arr = page.mesh.instanceMatrix.array;
            // Faces the viewer like the near sprite
            arr[o] = r0; arr[o + 1] = r1; arr[o + 2] = r2; arr[o + 3] = 0;
            arr[o + 4] = r4; arr[o + 5] = r5; arr[o + 6] = r6; arr[o + 7] = 0;
            arr[o + 8] = r8; arr[o + 9] = r9; arr[o + 10] = r10; arr[o + 11] = 0;
            arr[o + 12] = px; arr[o + 13] = statY; arr[o + 14] = pz; arr[o + 15] = 1;
            page.cellUv.array[k * 2] = cell.u;
            page.cellUv.array[k * 2 + 1] = cell.v;
          }
        }

        if (nn) {
          const by = this.brainY(barY);
          const fireA = a.alive ? this.firing(nn.actA) : 0, fireB = a.alive ? this.firing(nn.actB) : 0;   // a corpse's brain is still
          const sin = Math.sin(a.facingAngle), cos = Math.cos(a.facingAngle);
          for (let l = 0; l < 2; l++) {
            const o = (nl * 2 + l) * 16, ahead = LOBE_CENTERS[l].z * BRAIN_SCALE;   // where the near brain has this lobe
            lobeArr[o + 12] = px + sin * ahead;
            lobeArr[o + 13] = by + LOBE_CENTERS[l].y * BRAIN_SCALE;
            lobeArr[o + 14] = pz + cos * ahead;
            const k = BRAIN_DIM + (1 - BRAIN_DIM) * (l === 0 ? fireA : fireB);
            this.farLobes.setColorAt(nl * 2 + l, this._c.copy(this.lobeBase[l]).multiplyScalar(k));
          }
          nl++;
        }
        nf++;
        continue;
      }

      if (!bar) {
        bar = this.spare.pop() || this.makeBar();
        bar.key = -1;
        bar.infoKey = -1;
        this.bars.set(a, bar);
        seen.add(a);
      }
      bar.nearTick = tick;

      if (showPanel) {
        this.readStats(a, now, vals, arrows);
        this.draw(bar, vals, arrows, a);
        bar.sprite.position.set(px, statY, pz);
      }
      bar.sprite.visible = showPanel;

      // A reused slot may still hold its last person's brain
      if (bar.brain && bar.brain.nn !== nn) { bar.brain.dispose(); bar.brain = null; }
      if (!nn) continue;
      if (!bar.brain) {
        if (builds >= BRAIN_BUILDS_PER_TICK) continue;   // built on a later tick
        bar.brain = new BrainView(nn);
        builds++;
      }
      bar.brain.update(a.alive, now);
      bar.brain.place(px, this.brainY(barY), pz, a.facingAngle);
    }
    for (const [a, bar] of this.bars) {
      const listed = seen.has(a);
      if (listed && bar.nearTick === tick) continue;
      bar.sprite.visible = false;
      if (bar.brain) bar.brain.hide();
      if (listed && tick - bar.nearTick <= BAR_RELEASE_TICKS) continue;
      this.bars.delete(a);
      this.spare.push(bar);
    }

    for (const [a, cell] of this.farCells) {
      if (cell.tick === tick) continue;
      this.farCells.delete(a);
      cell.key = -1;
      this.freeCells.push(cell);
    }
    for (const page of this.pages) {
      perf.instances(page.mesh, page.n);
      if (page.n) page.cellUv.needsUpdate = true;
    }
    perf.instances(this.farLobes, nl * 2);
    perf.instanceColors(this.farLobes, nl * 2);
  }
}

export const healthBars = new HealthBars();
export function populationText() {
  let people = 0, coyotes = 0, deer = 0, aliens = 0;
  for (const a of ecosystem.animals) {
    if (!a.alive) continue;
    if (a.type === 'human') people++; else if (a.type === 'coyote') coyotes++; else if (a.type === 'deer') deer++; else aliens++;
  }
  const parts = [`${fmt(people)} people`];
  if (coyotes || providers.active) parts.push(`${fmt(coyotes)} coyotes`);
  if (deer) parts.push(`${fmt(deer)} deer`);
  if (aliens) parts.push(`${fmt(aliens)} ${aliens === 1 ? 'alien' : 'aliens'}`);
  parts.push(`${fmt(ecosystem.plants.length)} plants`, `day ${simSky.day}`);
  return parts.join(', ');
}
