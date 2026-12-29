// 澜笺 · 24 格墨线图标。实心收笔留给方向与选中态，空心轮廓承载主体。
const line = (d: string) => `<path d="${d}"/>`;
const ink = (d: string) => `<path d="${d}" fill="currentColor" stroke="none"/>`;
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const ring = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const turn = (shape: string, angle: number) => `<g transform="rotate(${angle} 12 12)">${shape}</g>`;
const face = (d: string) => `<path class="ink-face" d="${d}"/>`;
const inset = (shape: string) => `<g class="ink-inset">${shape}</g>`;

// 书写、阅读、设置采用相同的 19 格光学尺寸；选中后图地反转。
const nib = face('M4.2 19.8 7.1 9.1 15 6l3 3-3.1 7.9Z')
  + ink('M13.5 5.7 17 2.2Q18.3 1 19.7 2.4L21.6 4.3Q23 5.7 21.8 7L18.3 10.5Z')
  + inset(line('M4.1 19.9 10.4 13.6') + dot(11.3, 12.7, 1.6))
  + ink('M2 22Q4.8 19.1 5.1 17L6.8 18.8Q4.7 19.4 2 22Z');
const openPages = face('M12 6.2Q8.5 3 2.4 4.1V18.1Q8.2 17.2 12 20.4Q15.8 17.2 21.6 18.1V4.1Q15.5 3 12 6.2Z');
const spine = inset(line('M12 6.5V20'));
const book = openPages + spine + inset(ink('M16 4.3 18.7 4V10.2L17.4 9.1 16 10.5Z'));
const gear = face('M9.6 4.9 10.2 2.4H13.8L14.4 4.9Q15.7 5.3 16.8 6.3L19.3 5.6 21.1 8.7 19.2 10.5Q19.5 12 19.2 13.5L21.1 15.3 19.3 18.4 16.8 17.7Q15.7 18.7 14.4 19.1L13.8 21.6H10.2L9.6 19.1Q8.3 18.7 7.2 17.7L4.7 18.4 2.9 15.3 4.8 13.5Q4.5 12 4.8 10.5L2.9 8.7 4.7 5.6 7.2 6.3Q8.3 5.3 9.6 4.9Z')
  + inset(ring(12, 12, 3.4));

const right = line('M4 12H20M13.7 5.6 20.2 12 13.7 18.4');
const toLine = line('M12 2.8V16M6.6 11.1 12 16.5 17.4 11.1')
  + ink('M3 19.4Q12 19 21 19.8L20.3 21H4Z');
const turnBack = line('M9.3 4.3 3.4 10.1 9.3 15.9M3.8 10.1H14.2C22.1 10.1 23.7 19.6 16.2 20H12.3');
const next = ink('M8.4 3.7C10 4.6 15.3 9.4 17.4 12L9 20.2 7.6 18.9 14.7 12Q10.9 7.4 8.4 3.7Z');
const more = dot(4.5, 12, 1.63) + dot(12, 12, 1.63) + dot(19.5, 12, 1.63);
const square = line('M6 3.7H18Q20.3 3.7 20.3 6V18Q20.3 20.3 18 20.3H6Q3.7 20.3 3.7 18V6Q3.7 3.7 6 3.7Z');
const circle = ring(12, 12, 8.9);
const plus = line('M12 4.3V19.7M4.3 12H19.7');
const folder = line('M2.4 8V6Q2.4 4.1 4.2 4.1H9L11.9 7H19.8Q21.6 7 21.6 8.8V18Q21.6 20 19.6 20H4.4Q2.4 20 2.4 18Z');
const raisedPage = line('M6 9V4.6Q6 2.8 7.8 2.8H14.2L20 8.6V19.3Q20 21.2 18.1 21.2H6M14 3V8.8H19.7');
const pen = line('M3.3 20.7 4.3 15.8 16.7 3.4Q17.9 2.2 19.1 3.4L20.6 4.9Q21.8 6.1 20.6 7.3L8.2 19.7Z')
  + ink('M13.8 5.3 15 4.1 19.9 9 18.7 10.2ZM3.3 20.7 4.3 15.8 8.2 19.7Z');
const sliders = line('M3 7.2H7M12.3 7.2H21M3 16.8H11.7M17 16.8H21') + ring(9.6, 7.2, 2.6) + ring(14.4, 16.8, 2.6);
const tick = ink('M3 12.4 4.4 10.8 9.4 15.6Q14 10.7 21.9 4.6L9.4 18.6Z');

const ICONS = {
  feather: nib,
  'book-open': book,
  settings: gear,
  'book-open-text': openPages + spine + line('M5.3 8.3 8.8 8.9M5.3 12.1 8.8 12.7M15.2 8.9 18.7 8.3M15.2 12.7 18.7 12.1'),
  'book-plus': line('M20 9.5V3.1H6.7Q4 3.1 4 5.8V18.4Q4 20.9 6.7 20.9H20V18M4 18.3Q4 15.9 6.8 15.9H10.4M12.8 13.8H21.4M17.1 9.5V18'),
  'arrow-right': right,
  'arrow-up-to-line': turn(toLine, 180),
  'arrow-down-to-line': toLine,
  'arrow-left-to-line': turn(toLine, 90),
  'arrow-right-to-line': turn(toLine, -90),
  'arrow-up-down': line('M7 20V4M2.8 8.1 7 3.6 11.2 8.1M17 4V20M12.8 15.9 17 20.4 21.2 15.9'),
  'chevron-up': turn(next, -90),
  'chevron-down': turn(next, 90),
  'chevron-right': next,
  'chevron-left': turn(next, 180),
  'undo-2': turnBack,
  'redo-2': `<g transform="translate(24 0) scale(-1 1)">${turnBack}</g>`,
  ellipsis: more,
  'ellipsis-vertical': turn(more, 90),
  plus,
  x: turn(plus, 45),
  'circle-check': circle + line('M7.8 12 10.8 15 16.7 9'),
  'circle-plus': circle + line('M12 7.9V16.1M7.9 12H16.1'),
  'circle-minus': circle + line('M7.9 12H16.1'),
  square,
  'square-minus': square + line('M7.9 12H16.1'),
  'square-check': square + line('M7.6 12 10.6 15 16.4 9.2'),
  'square-check-big': line('M15.7 3.9H6Q3.8 3.9 3.8 6V18Q3.8 20.2 6 20.2H18Q20.2 20.2 20.2 18V11.4')
    + ink('M7 11.8 8.5 10.3 12 13.7Q16.7 8.6 22.3 4.4L12.1 16.6Z'),
  check: tick,
  info: circle + dot(12, 8, 1.1) + line('M10.7 11.4H12.2V16.4M10.4 16.4H14.1'),
  search: ring(10.2, 10.2, 7.05) + ink('M14.3 15.6Q16 14.4 16.1 14.1L21.5 20.3 20.3 21.5Z'),
  'file-input': raisedPage + line('M2.5 14H13.6M9.7 10.1 13.6 14 9.7 17.9'),
  'file-output': raisedPage + line('M13.6 14H2.5M6.4 10.1 2.5 14 6.4 17.9'),
  'file-plus-2': raisedPage + line('M2.4 14H10.8M6.6 9.8V18.2'),
  'folder-plus': folder + line('M12 10.2V16.8M8.7 13.5H15.3'),
  'folder-input': folder + line('M7.6 13.5H16.1M13 10.4 16.1 13.5 13 16.6'),
  folders: line('M5.3 15.4V5.6Q5.3 3.9 7.1 3.9H11.4L13.6 6.1H20Q21.7 6.1 21.7 7.8V15.4Q21.7 17.2 20 17.2H7.1Q5.3 17.2 5.3 15.4ZM2.3 8V18Q2.3 20.2 4.5 20.2H17'),
  'grip-vertical': [5, 12, 19].map(y => dot(8.5, y, 1.45) + dot(15.5, y, 1.45)).join(''),
  archive: line('M3 4H21V8H3ZM4.6 8V18.3Q4.6 20.3 6.7 20.3H17.3Q19.4 20.3 19.4 18.3V8')
    + ink('M8.7 11.7 15.3 11.4V13H8.7Z'),
  eraser: line('M8.3 20H20M8.3 20 3.3 15Q2.4 14 3.3 13L13.2 3.1Q14.3 2 15.4 3.1L21 8.7Q22.1 9.8 21 10.9L12 20Z')
    + ink('M6.4 8.9 8 7.7 16.6 16.8 15.3 17.8Z'),
  'trash-2': line('M3.2 6.3H20.8M9 6.1V3H15V6.1M5.2 6.4 6.2 19.3Q6.3 21 8.2 21H15.8Q17.7 21 17.8 19.3L18.8 6.4M9.5 10V17M14.5 10V17'),
  pencil: pen,
  'pencil-line': pen + ink('M10.6 20.7Q14.9 19 21.3 19V20.8Z'),
  copy: line('M8.2 10.1Q8.2 8.2 10.1 8.2H19Q20.9 8.2 20.9 10.1V19Q20.9 20.9 19 20.9H10.1Q8.2 20.9 8.2 19ZM3.1 15.6V5Q3.1 3.1 5 3.1H15.6'),
  keyboard: line('M2 7Q2 5.6 3.5 5.6H20.5Q22 5.6 22 7V17Q22 18.4 20.5 18.4H3.5Q2 18.4 2 17Z M8 15.2H16')
    + [5.5, 9.8, 14.2, 18.5].map(x => dot(x, 9, .95) + dot(x, 12, .95)).join(''),
  'layout-grid': line('M3.4 3.4H10V10H3.4ZM14 3.4H20.6V10H14ZM3.4 14H10V20.6H3.4ZM14 14H20.6V20.6H14Z'),
  list: line('M8 5.7H21M8 12H21M8 18.3H21') + [5.7, 12, 18.3].map(y => dot(3.7, y, 1.15)).join(''),
  'list-ordered': line('M9.3 5H21M9.3 12H21M9.3 19H21')
    + ink('M2.8 5.5 5.9 3.4V9.9H4.4V5.8L3.3 6.5ZM2.5 15.6C2.9 12.5 7.9 12.6 6.7 16.1Q6.3 17.1 4.5 18.7H7V20H2.4V18.9C7.4 14.7 4.5 13.4 3.8 15.9Z'),
  'rows-3': line('M3 4H21V20H3ZM3 9.3H21M3 14.7H21'),
  'sliders-horizontal': sliders,
  'settings-2': line('M3.2 7H12M17.6 7H20.8M3.2 17H6.4M12 17H20.8') + ring(14.8, 7, 2.8) + ring(9.2, 17, 2.8),
  'text-search': line('M3.3 4.7H20.7M3.3 11H9.5M3.3 17.3H8M18.8 17.8 21.5 20.5') + ring(15.8, 14.8, 4.2),
  'repeat-2': line('M3.2 11V8.5Q3.2 6.4 5.4 6.4H20.6L17.1 3M20.8 13V15.5Q20.8 17.6 18.6 17.6H3.4L6.9 21'),
  replace: line('M3.3 3.3H10V10H3.3ZM14 14H20.7V20.7H14ZM14.5 4.6H19.4V9.5M16.8 7.4 19.4 10 22 7.4M4.6 14.5V19.4H9.5'),
  'wand-sparkles': line('M3.1 6.2H11.3M3.1 12H14.8M3.1 17.8H20.9')
    + ink('M17.9 1.6Q18.3 5.8 22.6 6.4Q18.3 7 17.9 11.3Q17.3 7 13.1 6.4Q17.3 5.8 17.9 1.6Z'),
  waves: line('M3 16Q7.5 20.7 12 16T21 16M3 10Q7.5 14.7 12 10T21 10')
    + ink('M2.3 4.2Q6.6 6.8 11.6 4.2T21.2 5.8Q16.9 3.8 12.3 6.1T2.3 4.2Z'),
  layers: line('M2.5 7.5 12 3 21.5 7.5 12 12ZM2.5 12 12 16.5 21.5 12M2.5 16.5 12 21 21.5 16.5'),
  moon: line('M14 3A9 9 0 1 0 21 14C15 15.4 9.8 9 14 3Z')
    + ink('M18.7 2.7Q19 5.8 22 6.3Q19 6.6 18.7 9.7Q18.2 6.6 15.4 6.3Q18.2 5.8 18.7 2.7Z'),
  sun: ring(12, 12, 4.7) + line('M12 2V4M12 20V22M2 12H4M20 12H22M5 5 6.4 6.4M17.6 17.6 19 19M5 19 6.4 17.6M17.6 6.4 19 5'),
} as const;

export type IconName = keyof typeof ICONS;
const cache = new Map<IconName, string>();

export function icon(name: IconName): string {
  let svg = cache.get(name);
  if (!svg) {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" class="lucide lucide-${name}">${ICONS[name]}</svg>`;
    cache.set(name, svg);
  }
  return svg;
}
