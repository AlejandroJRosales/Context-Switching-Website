// 8h-survivor-hud.js: SURVIVOR HUD, the needs panel, inventory slots and menu, injuries and run summary. Fills gamePorts.hud.
// May import 1-config.js to 8g-buttons.js.
import {
  ICON_STYLE, SURVIVOR_CONFIG, CAR_MAX_HEALTH
} from './1-config.js';
import {
  personInfoFields, personBodyFields
} from './7b-sim.js';
import {
  player, physique, play
} from './8b-player-state.js';
import {
  car
} from './8c-car.js';
import {
  game, SURVIVOR_ACTIONS, gamePorts
} from './8e-survivor.js';
import {
  showIcon, updateCarButton
} from './8g-buttons.js';

const needsEl = document.getElementById('needs');
const needHealthEl = document.getElementById('needHealth');
const needCarRowEl = document.getElementById('needCarRow');   // the car's health row, shown while driving
const needCarEl = document.getElementById('needCar');
const needFoodEl = document.getElementById('needFood');
const needWaterEl = document.getElementById('needWater');
const needDayEl = document.getElementById('needDay');
const needInfoEl = document.getElementById('needInfo');
const needBodyEl = document.getElementById('needBody');
// INVENTORY SLOTS: one button per key, then the craft slot.
const slotKeyLabel = code => code.replace(/^(Digit|Numpad|Key)/, '');
function slotButton(key, craft) {
  const b = document.createElement('button');
  b.disabled = true;
  b.style.color = ICON_STYLE.slotColor;   // the icons' currentColor
  if (craft) b.className = 'craft';
  b.setAttribute('aria-label', craft ? 'Nothing to craft' : 'Empty slot');
  const kbd = document.createElement('kbd');
  kbd.textContent = slotKeyLabel(key);
  const rounds = document.createElement('small');   // a gun's rounds, magazine plus reserve (game.draw); empty otherwise
  rounds.className = 'rounds';
  b.append(document.createElement('span'), kbd, rounds);
  return b;
}
const slotEls = SURVIVOR_CONFIG.inventory.keys.map(key => slotButton(key, false));
const craftEl = slotButton(SURVIVOR_CONFIG.craft.key, true);
document.getElementById('slots').prepend(...slotEls, craftEl);   // before the injuries badge
// SLOT MENU: an open slot's choices, use (the item's verb), drop and close, each with its menu key (game.draw fills it)
function menuButton(key) {
  const b = document.createElement('button'), kbd = document.createElement('kbd');
  kbd.textContent = slotKeyLabel(key);
  b.append(kbd, document.createElement('span'));
  return b;
}
const slotMenuEl = document.getElementById('slotMenu');
const MENU_KEYS = SURVIVOR_CONFIG.inventory.menuKeys;
const menuUseEl = menuButton(MENU_KEYS.use), menuDropEl = menuButton(MENU_KEYS.drop), menuCloseEl = menuButton(MENU_KEYS.close);
menuDropEl.className = 'drop';
menuDropEl.querySelector('span').textContent = 'Drop';
menuCloseEl.querySelector('span').textContent = 'Close';
slotMenuEl.append(menuUseEl, menuDropEl, menuCloseEl);
// A round count as a slot shows it: the infinity sign for an endless reserve (Observer's gun, the Gun cheat's)
const roundsText = n => isFinite(n) ? String(n) : '∞';
const injuriesEl = document.getElementById('injuries');
const hurtFlashEl = document.getElementById('hurtflash');
const runOverEl = document.getElementById('runover');
const runCauseEl = document.getElementById('runCause');
const runStatsEl = document.getElementById('runStats');

// SURVIVOR HUD: the needs panel, inventory slots, slot menu, injuries and run summary, drawn from `game`; each part is
// written only when what it shows changes.
export const survivorHud = {
  _shown: -1, _shownCar: -2, _shownDay: -1, _shownSlots: '', _shownInjuries: '', _shownInfo: -1, _shownLook: null, _shownMenu: '',

  draw() {
    const h = Math.round(game.health);
    const f = Math.round(100 - game.foodNeed), w = Math.round(100 - game.waterNeed);
    const key = h * 1000000 + f * 1000 + w;
    if (key !== this._shown) {
      this._shown = key;
      needHealthEl.style.width = h + '%';
      needFoodEl.style.width = f + '%';
      needWaterEl.style.width = w + '%';
    }
    // CAR HEALTH: its row shows while the player drives
    const carShown = player.inCar ? Math.round(100 * car.health / CAR_MAX_HEALTH) : -1;   // bar percent, -1 = row hidden
    if (carShown !== this._shownCar) {
      this._shownCar = carShown;
      needCarRowEl.hidden = carShown < 0;
      if (carShown >= 0) needCarEl.style.width = carShown + '%';
    }
    const day = game.run ? Math.floor(game.run.hours / 24) + 1 : 1;
    if (day !== this._shownDay) { this._shownDay = day; needDayEl.textContent = `Day ${day}`; }
    // the player's readout rows; the look is checked too
    const info = physique.infoKey();
    if (info >= 0 && (info !== this._shownInfo || physique.look !== this._shownLook)) {
      this._shownInfo = info; this._shownLook = physique.look;
      // one span per field
      const spans = fields => fields.map(f => {
        const s = document.createElement('span');
        s.textContent = f;
        return s;
      });
      needInfoEl.replaceChildren(...spans(personInfoFields(info, physique.sex)));
      needBodyEl.replaceChildren(...spans(personBodyFields(info, physique.sex, physique.look)));
    }
    // a gun's total rounds (magazine plus reserve), or '' for anything else
    const roundsOf = it => it && SURVIVOR_CONFIG.inventory.items[it.kind].weapon ? roundsText(it.mag + it.reserve) : '';
    // what the slots show: each kind and its rounds, and the equipped slot
    const slots = game.inventory.map(it => it ? it.kind + roundsOf(it) : '').join(',') + '|' + game.inventory.indexOf(game.weapon);
    if (slots !== this._shownSlots) {
      this._shownSlots = slots;
      game.inventory.forEach((it, i) => {
        const el = slotEls[i], item = it && SURVIVOR_CONFIG.inventory.items[it.kind];
        showIcon(el.querySelector('span'), item ? item.icon : '', ICON_STYLE.slotPx);
        el.querySelector('.rounds').textContent = roundsOf(it);
        el.disabled = !item;
        el.setAttribute('aria-label', item ? `${game.verbOf(it)} ${item.label.toLowerCase()}` : 'Empty slot');
      });
      // inventory changes can free or fill a needed slot
      updateCarButton();
      // the craft slot shows what the items make
      const c = game.craftable(), made = c && SURVIVOR_CONFIG.inventory.items[c.recipe.makes];
      showIcon(craftEl.querySelector('span'), made ? made.icon : '', ICON_STYLE.slotPx);
      craftEl.disabled = !made;
      craftEl.setAttribute('aria-label', made ? `Craft ${made.label.toLowerCase()}` : 'Nothing to craft');
    }
    if (game.menuSlot >= 0 && !game.inventory[game.menuSlot]) game.menuSlot = -1;   // its item is gone: the menu closes
    const menu = game.menuSlot < 0 ? '' : `${game.menuSlot}|${slots}`;
    if (menu !== this._shownMenu) {
      this._shownMenu = menu;
      slotMenuEl.hidden = game.menuSlot < 0;
      slotEls.forEach((el, i) => el.classList.toggle('open', i === game.menuSlot));
      if (game.menuSlot >= 0) menuUseEl.querySelector('span').textContent = game.verbOf(game.inventory[game.menuSlot]);
    }
    const hurt = [...game.injuries].join(',');
    if (hurt !== this._shownInjuries) {
      this._shownInjuries = hurt;
      const defs = [...game.injuries].map(id => SURVIVOR_CONFIG.injuries[id]);
      injuriesEl.textContent = defs.map(d => d.icon).join('');
      injuriesEl.setAttribute('aria-label', defs.map(d => d.label).join(', '));
      injuriesEl.classList.toggle('on', defs.length > 0);
    }
  },

  // needs panel and run summary show in Survivor play; Observer shows the panel's item slots alone while it has a gun
  showPanel(inPlay = play.active) {
    const itemsOnly = !game.on && game.carriedGun() !== null;   // true in Observer with a gun, else false
    needsEl.classList.toggle('on', inPlay && (game.on || itemsOnly));
    needsEl.classList.toggle('items-only', itemsOnly);
    runOverEl.classList.toggle('on', inPlay && game.on && game.dead);
  },

  // A red edge that follows the hit, fading.
  flash(amount) {
    const F = SURVIVOR_CONFIG.flash;
    if (amount < F.minDamage) return;
    const s = hurtFlashEl.style;
    s.transition = 'none';
    s.opacity = String(F.maxOpacity * Math.min(1, amount / F.fullAtDamage + 0.25));
    void hurtFlashEl.offsetWidth;
    s.transition = `opacity ${F.fadeS}s ease-out`;
    s.opacity = '0';
  },

  // The run's summary once the player is dead.
  showRunOver(cause) {
    const r = game.run, eaten = Object.entries(r.eaten);
    runCauseEl.textContent = SURVIVOR_CONFIG.causes[cause] ?? 'Died';
    runStatsEl.textContent = '';
    const row = (k, v) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; runStatsEl.append(dt, dd); };
    row('Days survived', (r.hours / 24).toFixed(1));
    for (const [kind, n] of eaten) {
      const def = SURVIVOR_CONFIG.inventory.items[kind];   // none for kills
      row(`${def ? SURVIVOR_ACTIONS[def.action].past : 'Ate'} (${def?.label.toLowerCase() ?? kind})`, n);
    }
    if (!eaten.length) row('Ate', 'nothing');
    this.showPanel();
    if (play.locked) document.exitPointerLock();
  }
};
gamePorts.hud = survivorHud;

// BIND INVENTORY: slot keys and taps, the craft slot.
export function bindInventory() {
  // a slot's key or tap opens its menu; with a menu open, the menu keys choose; the craft slot crafts
  // the menu choice a key picks while a menu is open, or undefined
  const menuChoiceOf = code => Object.keys(MENU_KEYS).find(choice => MENU_KEYS[choice] === code);
  addEventListener('keydown', e => {
    if (e.repeat || !play.active) return;
    const choice = game.menuSlot >= 0 ? menuChoiceOf(e.code) : undefined;
    if (choice) { game.chooseMenu(choice); return; }
    const i = SURVIVOR_CONFIG.inventory.keys.indexOf(e.code);
    if (i >= 0) game.openMenu(i);
    else if (e.code === SURVIVOR_CONFIG.craft.key) game.craft();
  });
  slotEls.forEach((el, i) => el.addEventListener('click', () => { game.openMenu(i); el.blur(); }));
  menuUseEl.addEventListener('click', () => { game.chooseMenu('use'); menuUseEl.blur(); });
  menuDropEl.addEventListener('click', () => { game.chooseMenu('drop'); menuDropEl.blur(); });
  menuCloseEl.addEventListener('click', () => { game.chooseMenu('close'); menuCloseEl.blur(); });
  craftEl.addEventListener('click', () => { game.craft(); craftEl.blur(); });
}
