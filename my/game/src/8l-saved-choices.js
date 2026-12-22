// A blocked or unreadable store leaves the page defaults
export function loadChoice(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
}
export function saveChoice(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked, so the choice lasts this visit */ }
}
// Picks are clicked and sliders send input events, so the page's own handlers run. Unknown values are skipped
export function restoreChoice(picks, sliders, saved) {
  for (const [field, value] of picks) document.querySelector(`.sizebtn[data-${field}="${value}"]`)?.click();
  for (const k in sliders) {
    if (!Number.isFinite(saved[k])) continue;
    sliders[k].value = saved[k];
    sliders[k].dispatchEvent(new Event('input', { bubbles: true }));
  }
}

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
