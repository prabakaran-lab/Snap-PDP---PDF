import { $, esc, icon } from './util.js';
import { sizePicker, readSize, sizeName } from './size.js';
import { prefs, savePrefs, resetPrefs, draft } from './state.js';
import { target } from './clients.js';

const PRESETS = {
  client: { name: 'One page', text: 'One long page without breaks, best for sharing', draw: 'long', width: 1280 },
  print: { name: 'Print', text: 'Separate pages with margins', draw: 'pages', width: 1280 },
  phone: { name: 'Phone', text: 'As it looks on a phone', draw: 'phone', width: 390 }
};
const DESKTOP = [[1920, '1920px, extra wide'], [1440, '1440px, wide'], [1280, '1280px, standard'], [1024, '1024px, compact']];
const PHONE = [[390, '390px, phone'], [430, '430px, large phone'], [768, '768px, tablet']];

const LEVELS = [['strong', 'Strong, 3× larger (recommended)'], ['standard', 'Standard, 2× larger'], ['subtle', 'Subtle, 1.5× larger'], ['', 'Original, no changes']];

const select = (label, name, list, value) => `<label class="field"><span>${label}</span><select name="${name}">${list.map(([v, t]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
const toggle = (name, title, text) => `<label class="switch"><span>${title}<small>${text}</small></span><input type="checkbox" role="switch" name="${name}" ${prefs[name] ? 'checked' : ''}></label>`;

// ── Settings screen ──
function format() {
  const { preset } = prefs;
  return `<fieldset><legend class="opt-title">Format</legend><div class="tiles formats">${Object.entries(PRESETS).map(([k, p]) => `
      <label class="tile" title="${p.text}"><input type="radio" name="preset" value="${k}" ${preset === k ? 'checked' : ''}><span class="draw ${p.draw}" aria-hidden="true"><i></i><i></i><i></i></span><b>${p.name}</b></label>`).join('')}</div></fieldset>
    <div class="opt-pair">${preset === 'client' ? select('PDF size', 'a4', [[1, 'A4 width'], [0, 'Same as the web page']], prefs.a4 ? 1 : 0) : ''}
      ${preset === 'print' ? select('Paper', 'paper', [['A4', 'A4'], ['Letter', 'Letter'], ['A3', 'A3']], prefs.paper)
        + select('Orientation', 'landscape', [['0', 'Portrait'], ['1', 'Landscape']], prefs.landscape ? '1' : '0')
        + select('Margins', 'margins', [['normal', 'Normal'], ['compact', 'Narrow'], ['none', 'None']], prefs.margins)
        + select('Scale', 'scale', [[1, '100%'], [0.9, '90%, fits more'], [0.75, '75%, fits most'], [1.25, '125%, larger text']], prefs.scale) : ''}
      ${select('Web page width', 'width', preset === 'phone' ? PHONE : DESKTOP, prefs.width)}</div>`;
}
const include = () => `<fieldset><legend class="opt-title">Include</legend>
  ${toggle('openHidden', 'Hidden sections', 'Opens tabs, accordions and "Read more" text')}
  ${prefs.preset === 'phone' ? '' : toggle('phoneToo', 'Phone version', 'Adds how the page looks on a phone')}
  ${toggle('cover', 'Cover page', 'Your logo, the client name and the date')}
  ${toggle('aiPhotos', 'AI photos', 'Enlarges small photos. Fine print may be guessed')}</fieldset>`;

/** The choices that every new PDF uses. Each change is saved at once. */
export function mountOptions(box) {
  const draw = () => {
    box.innerHTML = `<div class="opts"><div class="opt-cols"><div class="opt" id="format">${format()}</div><div class="opt">${sizePicker(prefs)}<div class="opt-pair">${select('Sharpening of uploaded images', 'level', LEVELS, prefs.level)}</div></div><div class="opt" id="include">${include()}</div></div>
      <div class="opts-foot"><span class="small-text" role="status">${icon('check')}<span>Saved automatically. Every new PDF uses these.</span></span><button type="button" class="btn small" id="reset">Reset to A4, Ultra</button></div></div>`;
  };
  draw();
  box.onchange = e => {
    const f = e.target, { name, value } = f;
    if (name === 'preset') { prefs.preset = value; prefs.width = PRESETS[value].width; }
    else if (name === 'quality' || name === 'maxMB') Object.assign(prefs, readSize(box) || {});
    else if (name === 'landscape' || name === 'a4') prefs[name] = value === '1';
    else if (name === 'width' || name === 'scale') prefs[name] = +value;
    else prefs[name] = f.type === 'checkbox' ? f.checked : value;
    savePrefs();
    if (name === 'preset') {
      $('#format', box).innerHTML = format(); $('#include', box).innerHTML = include();
      $('[name=preset]:checked', box).focus();
    }
    const foot = $('.opts-foot .small-text', box);
    foot.classList.remove('saved'); void foot.offsetWidth; foot.classList.add('saved');
  };
  box.onclick = e => { if (e.target.closest('#reset')) { resetPrefs(); draw(); $('#reset', box).focus(); } };
}

// ── New PDF screen ──
const isPrint = () => prefs.preset === 'print' && !draft.compare;
const isPhone = image => prefs.preset === 'phone' && !draft.compare && !image;
const list = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || '';

/** One line that says what comes out, instead of every choice. */
export function summary(image) {
  const shape = isPrint() ? `${prefs.paper} pages` : isPhone(image) ? 'Phone size' : prefs.a4 ? 'A4 size' : draft.compare ? 'Side by side' : 'One long page';
  const parts = [image && !draft.sheet && prefs.level && `${prefs.level} sharpening`, !image && prefs.openHidden && 'hidden sections', !image && !draft.compare && !isPhone() && prefs.phoneToo && 'phone version', prefs.cover && 'cover page', !image && prefs.aiPhotos && 'AI photos'].filter(Boolean);
  return `<div class="brief"><span class="draw ${isPrint() ? 'pages' : isPhone(image) ? 'phone' : 'long'}" aria-hidden="true"><i></i><i></i><i></i></span>
      <div><b>${shape}, ${prefs.maxMB ? `under ${prefs.maxMB} MB` : `${sizeName(prefs.quality)} quality`}</b>${parts.length ? `<span class="small-text">With ${list(parts)}</span>` : ''}</div>
      ${draft.series ? '' : `<button type="button" class="btn saveto ${target() ? 'on' : ''}" id="saveto" aria-label="${target() ? `Saved for ${esc(target())}. Change the client` : 'Save to a client'}">${icon('folder')}<span>${target() ? esc(target()) : 'Save to a client'}</span></button>`}
      <a class="btn" href="#/settings" aria-label="Change the PDF settings">${icon('settings')}Change</a></div>
    ${prefs.cover ? `<div class="opts opt-row cover-row"><label class="field"><span>Client name on the cover</span><input type="text" name="client" value="${esc(prefs.client)}" maxlength="120"></label>
      <label class="field"><span>Title on the cover</span><input type="text" name="title" value="${esc(draft.title)}" maxlength="200" placeholder="Uses the page title"></label></div>` : ''}`;
}

/** What the server needs for a new PDF. */
export function jobOptions(image) {
  const print = isPrint(), phone = isPhone(image), width = prefs.width <= 768 && !phone ? 1280 : prefs.width;
  return {
    layout: print ? 'pages' : 'long', a4: !print && !phone && prefs.a4, width: print ? Math.round(width / prefs.scale) : width,
    paper: prefs.paper, landscape: prefs.landscape, margins: prefs.margins, quality: prefs.quality, maxMB: prefs.maxMB, openHidden: prefs.openHidden,
    phoneToo: prefs.phoneToo && !phone && !draft.compare && !image, aiPhotos: prefs.aiPhotos && !image,
    cover: prefs.cover, client: prefs.client, folder: target(), title: prefs.cover ? draft.title : '', level: image ? prefs.level : '', hide: draft.hide
  };
}
