// SVG and emoji button faces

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
