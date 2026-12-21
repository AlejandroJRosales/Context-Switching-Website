// 8l-saved-choices.js: SAVED CHOICES. Settings kept in localStorage, and the rows of radio buttons they are picked in.
// Imports nothing.
// SAVED CHOICES: start-card settings as JSON in localStorage; a blocked or unreadable store leaves the page defaults.
export function loadChoice(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
}
export function saveChoice(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked: the choice lasts this visit */ }
}
// Puts back saved radio picks ([field, value] pairs, clicked as the player would) and slider values (clamped to their
// range, readouts updated by their input event); missing or unknown values are skipped.
export function restoreChoice(picks, sliders, saved) {
  for (const [field, value] of picks) document.querySelector(`.sizebtn[data-${field}="${value}"]`)?.click();
  for (const k in sliders) {
    if (!Number.isFinite(saved[k])) continue;
    sliders[k].value = saved[k];
    sliders[k].dispatchEvent(new Event('input', { bubbles: true }));
  }
}

// A row of radio buttons (.sizebtn): a click marks that one on and passes its data-<field> value to pick.
export function radioRow(field, pick) {
  const btns = [...document.querySelectorAll(`.sizebtn[data-${field}]`)];
  for (const b of btns) {
    b.addEventListener('click', () => {
      for (const o of btns) {
        o.classList.toggle('on', o === b);
        o.setAttribute('aria-checked', o === b ? 'true' : 'false');
      }
      pick(b.dataset[field]);
    });
  }
}
