import { $ } from './util.js';

const SIZES = [
  ['ultra', 'Ultra', 'Highest detail, large file, slower'],
  ['best', 'Best', 'Sharpest photos'],
  ['balanced', 'Balanced', 'Clear photos, light file'],
  ['small', 'Small', 'For email and WhatsApp'],
  ['limit', 'Set a limit', '']
];

export const sizeName = key => SIZES.find(s => s[0] === key)[1];

/** The file size choice, used for a new PDF and for changing one. The line below follows the choice in CSS. */
export function sizePicker({ quality, email, maxMB }) {
  const now = maxMB ? 'limit' : quality || (email ? 'small' : 'best');
  return `<fieldset class="sizes"><legend class="opt-title">File size</legend>
    <div class="tiles three">${SIZES.map(([v, name]) => `<label class="tile"><input type="radio" name="quality" value="${v}" ${v === now ? 'checked' : ''}><b>${name}</b></label>`).join('')}</div>
    <div class="size-note">${SIZES.slice(0, 4).map(([v, , text]) => `<span class="say ${v}">${text}</span>`).join('')}
      <span class="weight" aria-hidden="true"><i></i></span>
      <label class="limit">Keep it under <input type="number" name="maxMB" min="0.2" max="100" step="0.1" value="${maxMB || 5}"> MB</label></div></fieldset>`;
}

/** Reads the choice, or shows what is wrong and returns null. */
export function readSize(box) {
  const picked = $('[name=quality]:checked', box).value, input = $('[name=maxMB]', box);
  if (picked !== 'limit') return { quality: picked, maxMB: 0 };
  if (!input.value || !input.reportValidity()) { input.focus(); return null; }
  return { quality: 'best', maxMB: +input.value };
}
