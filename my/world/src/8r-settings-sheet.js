// The settings sheet, whose changes wait as drafts until it closes
import {
  wake
} from './2-core.js';
import {
  renderer
} from './3-gfx.js';
import {
  audio
} from './8k-audio.js';

export const gearEl = document.getElementById('gear');
const settingsEl = document.getElementById('settings');

// Applied when the sheet closes, so passing through Ultra on the way to Low costs nothing
const drafts = new Set();   // in the order they were last changed
export function draftSetting(live, show, apply) {
  let drafted;
  const setting = {
    get value() { return drafts.has(setting) ? drafted : live(); },
    choose(value) {
      show(value);
      if (!settingsOpen()) { apply(value); return; }
      drafted = value;
      drafts.delete(setting);   // re-added at the end, to keep that order
      drafts.add(setting);
    },
    commit() { apply(drafted); }
  };
  return setting;
}
function applyDrafts() {
  const changed = [...drafts];
  drafts.clear();
  for (const setting of changed) setting.commit();
}
export const nextIn = (list, current) => list[(list.indexOf(current) + 1) % list.length];
export function showPressed(el, on) {
  el.classList.toggle('sel', on);
  el.setAttribute('aria-pressed', String(on));
}
export function bindChip(el, setting, next) {
  el.addEventListener('click', () => { setting.choose(next()); el.blur(); });
}
export const bindToggle = (el, setting) => bindChip(el, setting, () => !setting.value);
export const settingsOpen = () => settingsEl.classList.contains('on');
export function setSettingsOpen(open) {
  const wasOpen = settingsOpen();
  settingsEl.classList.toggle('on', open);
  gearEl.classList.toggle('open', open);
  gearEl.setAttribute('aria-label', open ? 'Close settings' : 'Settings');
  if (wasOpen && !open) { applyDrafts(); wake(); }
  syncAudioPause();
}

// The audio stops whenever the world does
export function syncAudioPause() {
  audio.setPaused(document.hidden || (!renderer.xr.isPresenting && settingsOpen()));
}
