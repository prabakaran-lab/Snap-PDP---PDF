import { $, $$, esc, icon, api, toast, parseLink, shortLink, siteIcon, readFile } from './util.js';
import { summary, jobOptions } from './options.js';
import { S, prefs, savePrefs, draft, saveDraft, resetDraft, latest, start, remove } from './state.js';
import { wakeCards } from './card.js';
import { chooseClient, moveTo, target, setTarget, filter, filterBar, wireFilter, filtering, clearFilter, shelf, openFolder, wireFolders } from './clients.js';
import { glide, gulp } from './motion.js';
import { mountSheet, sheetRequest, rowOf, productOptions } from './sheet.js';

const splitLinks = text => text.split(/[\s,]+/).filter(Boolean);

let preview = null; // the sharpened picture for the chosen level
let previewRun = 0;

export async function useImage(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast('Use a PNG, JPG or WEBP image.');
  if (file.size > 15 * 1048576) return toast('That image is too large. Use one under 15 MB.');
  try {
    const data = await readFile(file);
    const stamp = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const name = !file.name || /^image\.\w+$/.test(file.name) ? `Screenshot ${stamp}` : file.name.replace(/\.[^.]+$/, '');
    const probe = new Image();
    probe.src = data;
    await probe.decode();
    const { url } = await api('GET', `/api/page-of?name=${encodeURIComponent(file.name || '')}`).catch(() => ({}));
    // Product data that was already added goes into the layout of this picture.
    resetDraft({ sheet: draft.sheet, image: { data, name, w: probe.naturalWidth, h: probe.naturalHeight, page: url || '', live: Boolean(url) } });
    preview = null;
    return true;
  } catch (e) { toast("This image couldn't be read. Save it as PNG or JPG and try again."); }
}

export function viewNew(el, _, { rerender }) {
  const recent = !draft.sheet && !draft.image && latest().length + S.clients.length > 0; // the sheet needs the room
  const image = draft.image, first = !S.pdfs.length && !image && !draft.sheet;

  el.innerHTML = `
    ${first ? `<div class="hello"><h1 tabindex="-1">Send the product page, not a link to it</h1>
      <p>Paste a page link. You get one clean PDF with popups removed, hidden sections opened and every image checked.</p>${compareButton()}</div>`
    : `<div class="head"><h1 tabindex="-1">${image ? (draft.sheet ? 'Picture as the layout' : 'Image to PDF') : draft.compare ? 'Compare two pages' : 'New PDF'}</h1>${image ? '' : compareButton()}</div>`}
    ${draft.series ? `<div class="notice"><span>This will be a new version of <b>${esc(draft.seriesTitle)}</b>.</span><button class="btn quiet small" id="unlink">Start fresh instead</button></div>` : ''}
    <form id="maker" novalidate>
      ${image ? imagePanel(image) : linkBars()}
      <p class="error" id="err" role="alert" hidden></p>
      <ul class="links" id="links" hidden></ul>
      <div id="sheet"></div>
      ${summary(image)}
    </form>
    ${recent ? `<section class="recent"><div class="head"><h2>Recent</h2><div class="filters small" role="search">${filterBar()}</div><a class="btn quiet small" id="all" href="#/library">See all</a></div>
      <p class="sr" role="status" id="count"></p><div class="grid"></div></section>` : ''}`;

  const drawRecent = () => {
    const { html, list } = shelf({ most: 30, mixed: true, small: true }), inside = openFolder();
    $('.recent h2', el).innerHTML = inside ? `<button type="button" class="up" data-up>${icon('back')}Recent</button><span class="in" title="${esc(inside)}">${icon('folder')}<span>${esc(inside)}</span></span>` : 'Recent';
    $('.recent .grid', el).innerHTML = html;
    $('#all', el).textContent = filtering() && list.length > 30 ? `See all ${list.length}` : 'See all';
    $('#count', el).textContent = filtering() ? `${list.length} found` : '';
    wakeCards(el);
  };
  const glideRecent = () => glide($('.recent .grid', el), '.card', drawRecent);
  const enter = name => {
    const left = openFolder();
    filter.client = name;
    $('.recent .filters', el).innerHTML = filterBar();
    wireFilter($('.recent', el), glideRecent);
    drawRecent();
    const next = $(name ? '[data-up]' : '.recent .name', el);
    if (next) next.focus({ preventScroll: true });
    if (!name) gulp(left);
  };
  if (recent) { drawRecent(); wireFilter($('.recent', el), glideRecent); wireFolders($('.recent .grid', el), enter); }
  const form = $('#maker', el), inputs = $$('.bar textarea', el), err = $('#err', el);
  const fail = (msg, input) => { err.textContent = msg; err.hidden = false; if (input) { input.closest('.bar').classList.add('bad'); input.focus(); } };
  const clearError = () => { err.hidden = true; $$('.bar.bad', el).forEach(b => b.classList.remove('bad')); };

  // ── Links ──
  let sent = false; // the browser reports a last change when the field goes away, after the draft was cleared
  const showLinks = settled => {
    if (sent) return;
    if (!inputs.length) return;
    draft.links = inputs[0].value;
    if (inputs[1]) draft.second = inputs[1].value;
    saveDraft();
    inputs.forEach(input => {
      const value = input.value.trim(), u = /\s/.test(value) ? null : parseLink(value), slot = $('.slot', input.closest('.bar'));
      const key = u ? u.origin : '';
      // Ask the site for its icon only once the link is complete, not on every letter.
      if (slot.dataset.for !== key && (settled || !key)) { slot.dataset.for = key; slot.innerHTML = key ? siteIcon(u) : ''; }
    });
    if (draft.compare) return;
    const list = splitLinks(inputs[0].value), many = list.length > 1, box = $('#links', el);
    box.hidden = !many;
    if (many && settled) {
      box.innerHTML = list.map((l, i) => `<li style="animation-delay:${Math.min(i, 10) * 30}ms">${siteIcon(l)}<span class="u">${esc(shortLink(l))}</span>
        ${parseLink(l) ? '' : '<span class="warn">Not a page link</span>'}${draft.sheet ? `<select data-row="${esc(l)}" aria-label="Product for ${esc(shortLink(l))}">${productOptions(rowOf(l), `<option value="-1">Keep the page's own data</option>`)}</select>` : ''}<button type="button" class="icon-btn" data-drop="${i}" aria-label="Remove ${esc(shortLink(l))}">${icon('close')}</button></li>`).join('');
    }
    const all = !many && draft.sheet && draft.sheet.at === 'all' ? draft.sheet.products.length : 0;
    $('#go', el).textContent = many ? `Create ${list.length} PDFs` : all ? `Create ${all} PDFs` : 'Create PDF';
    if (settled && drawSheet) drawSheet();
  };
  let drawSheet = null;
  if (!draft.compare) {
    // Whole links only, so the card doesn't jump while someone types.
    drawSheet = mountSheet($('#sheet', el), () => (image ? ['picture'] : splitLinks(inputs[0].value).filter(parseLink)), () => { if (image) rerender(); else showLinks(false); });
    if (!image) $('#links', el).addEventListener('change', e => { if (e.target.dataset.row) { e.stopPropagation(); draft.sheet.rows[e.target.dataset.row] = +e.target.value; drawSheet(); } });
  }
  const redraw = () => { if (drawSheet) drawSheet(); };
  addEventListener('snap:sheet', redraw);
  inputs.forEach(input => {
    input.addEventListener('input', () => { clearError(); showLinks(false); });
    input.addEventListener('change', () => showLinks(true));
    input.addEventListener('paste', () => setTimeout(() => {
      input.value = splitLinks(input.value).join(' ');
      showLinks(true);
      const bar = input.closest('.bar');
      bar.classList.remove('got'); void bar.offsetWidth; bar.classList.add('got');
    }));
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  });
  showLinks(true);

  // ── Buttons ──
  el.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'saveto') {
      const name = await chooseClient('Save new PDFs to', target());
      if (name === undefined) return;
      const known = $('#client', el);
      setTarget(name);
      // Only this button changes, so nothing half typed is lost.
      b.classList.toggle('on', Boolean(name));
      b.setAttribute('aria-label', name ? `Saved for ${name}. Change the client` : 'Save to a client');
      $('span', b).textContent = name || 'Save to a client';
      const cover = $('[name=client]', el);
      if (cover) cover.value = prefs.client;
      if (recent && (!known || ![...known.options].some(x => x.value === name))) { $('.recent .filters', el).innerHTML = filterBar(); wireFilter($('.recent', el), glideRecent); drawRecent(); }
      b.focus();
      return;
    }
    if ('up' in b.dataset) enter('');
    if (b.id === 'clear') { clearFilter(); $('.recent .filters', el).innerHTML = filterBar(); wireFilter($('.recent', el), glideRecent); drawRecent(); $('#q', el).focus(); }
    if (b.dataset.do === 'move') moveTo([b.closest('.card').dataset.id]);
    if (b.dataset.drop) {
      inputs[0].value = splitLinks(inputs[0].value).filter((l, i) => i !== +b.dataset.drop).join(' ');
      clearError(); showLinks(true); inputs[0].focus();
    }
    if (b.id === 'pick' || b.id === 'other') $('#file').click();
    if (b.id === 'compare') {
      const list = splitLinks(draft.links);
      draft.compare = !draft.compare; draft.series = null; draft.hide = [];
      if (draft.compare && list.length === 2) [draft.links, draft.second] = list;
      saveDraft(); rerender(); $('.bar textarea').focus();
    }
    if (b.id === 'unlink') { draft.series = null; draft.hide = []; saveDraft(); rerender(); }
    if (b.id === 'noimage') { resetDraft({ sheet: draft.sheet }); rerender(); }
    if (b.dataset.do === 'delete') remove([b.closest('.card').dataset.id]);
  });

  // ── Choices of this one PDF ──
  form.addEventListener('change', e => {
    const f = e.target;
    if (!f.name) return;
    if (f.name === 'live') draft.image.live = f.checked;
    else if (f.name === 'title') draft.title = f.value;
    else if (f.name === 'client') prefs.client = f.value;
    savePrefs(); saveDraft();
  });
  if (image && prefs.level && !draft.sheet) sharpen(el);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearError();
    // Pressing Enter in a text field submits before the field reports its change.
    const client = $('[name=client]', el), title = $('[name=title]', el);
    if (client) { prefs.client = client.value; savePrefs(); }
    if (title) draft.title = title.value;
    const options = jobOptions(image && draft.sheet && image.page && image.live ? null : image), body = { options, series: draft.series };
    if (image && draft.sheet) {
      if (image.page && image.live) { body.urls = [image.page]; options.level = ''; } else Object.assign(body, { image: image.data, name: image.name });
      sheetRequest([image.page], body);
      if (body.contents && body.urls) body.urls = body.contents.map(() => image.page);
    } else if (image) Object.assign(body, { image: image.data, name: image.name });
    else {
      const list = draft.compare ? inputs.map(i => i.value.trim()) : splitLinks(inputs[0].value);
      if (!list.length || list.every(l => !l)) return fail('Paste a page link first.', inputs[0]);
      const wrong = list.findIndex(l => !parseLink(l));
      if (wrong >= 0) return fail(draft.compare && !list[wrong] ? `Add the ${wrong ? 'after' : 'before'} page link too.`
        : `"${list[wrong].slice(0, 60)}" isn't a page link. It should look like shop.com/product`, inputs[draft.compare ? wrong : 0]);
      if (list.length > 50) return fail('Use up to 50 links at a time.', inputs[0]);
      body.urls = list;
      body.compare = draft.compare;
      if (list.length > 1 && !draft.compare) { body.series = null; options.title = ''; }
      sheetRequest(list, body);
    }
    $('#go', el).disabled = true;
    try { await start(body); sent = true; resetDraft(); clearFilter(); preview = null; }
    catch (ex) { $('#go', el).disabled = false; fail(ex.message); }
  });
  return { leave: () => removeEventListener('snap:sheet', redraw), focus: () => { if (inputs.length && matchMedia('(hover: hover)').matches) { inputs[0].focus(); return true; } } };
}

function linkBars() {
  const bar = (id, label, value, tag, last) => `<div class="bar" ${id === 'a' ? 'style="view-transition-name:stage"' : ''}>
    ${tag ? `<span class="bar-tag" aria-hidden="true">${tag}</span>` : ''}<span class="slot"></span>
    <textarea rows="1" id="link-${id}" aria-label="${label}" placeholder="${tag ? `Paste the ${tag.toLowerCase()} page link` : 'Paste one or more page links'}" spellcheck="false" autocomplete="off" autocapitalize="off" inputmode="url">${esc(value)}</textarea>
    ${tag ? '' : `<button type="button" class="icon-btn" id="pick" aria-label="Use a picture instead of a link" title="Use a picture instead of a link">${icon('image')}</button>`}
    ${last ? '<button class="btn primary" id="go">Create PDF</button>' : ''}<i class="beam" aria-hidden="true"></i></div>`;
  return `<div class="bars">${draft.compare
    ? bar('a', 'Before page link', draft.links, 'Before') + bar('b', 'After page link', draft.second, 'After', true)
    : bar('a', 'Page link', draft.links, '', true)}</div>`;
}

function imagePanel(image) {
  if (draft.sheet) return `<div class="shot slim"><div class="ba"><div class="fit"><img src="${image.data}" alt="${esc(image.name)}"></div></div>
    <div class="shot-side"><div><div class="name">${esc(image.name)}</div><div class="small-text">Your product data goes into the layout of this picture</div></div>
      ${image.page ? `<label class="check"><input type="checkbox" name="live" ${image.live ? 'checked' : ''}><span>Open the real page for the sharpest result<small>${esc(shortLink(image.page))}</small></span></label>`
    : '<p class="small-text">The top and bottom stay as in the picture, and the product between them is made new. The link of the page gives a sharper result.</p>'}
      <div class="row"><button class="btn primary" id="go">Create PDF</button><button type="button" class="btn quiet small" id="other">Use another picture</button><button type="button" class="btn quiet small" id="noimage">Use a link instead</button></div></div></div>`;
  return `<div class="shot"><div class="ba"><div class="fit"><img src="${image.data}" alt="${esc(image.name)}"></div></div>
    <div class="shot-side"><div><div class="name">${esc(image.name)}</div><div class="small-text" id="dims">${image.w} × ${image.h}px</div></div>
      <button class="btn primary wide" id="go">Create PDF</button>
      <div class="row"><button type="button" class="btn quiet small" id="other">Use another image</button><button type="button" class="btn quiet small" id="noimage">Use a link instead</button></div>
    </div></div>`;
}

/** Shows the chosen level next to the original, with a slider between them. */
async function sharpen(el) {
  const { image } = draft, { level } = prefs, run = ++previewRun, box = $('.ba', el), dims = $('#dims', el);
  const plain = () => { box.innerHTML = `<div class="fit"><img src="${image.data}" alt="${esc(image.name)}"></div>`; dims.textContent = `${image.w} × ${image.h}px`; };
  if (!level) return plain();
  dims.textContent = 'Sharpening the preview…';
  try {
    if (!preview || preview.level !== level) {
      const made = { level, ...await api('POST', '/api/enhance', { image: image.data, level }) };
      if (run !== previewRun) return;
      preview = made;
    }
    if (!box.isConnected) return;
    box.innerHTML = `<div class="fit"><img src="${preview.image}" alt="Sharpened"><img class="old" src="${image.data}" alt="">
      <span class="cut"></span><span class="lab l">Original</span><span class="lab r">Sharpened</span>
      <input type="range" min="0" max="100" value="50" aria-label="Compare original and sharpened"></div>`;
    $('input', box).oninput = e => $('.fit', box).style.setProperty('--cut', `${e.target.value}%`);
    dims.textContent = `${preview.from.join(' × ')}px to ${preview.to.join(' × ')}px`;
  } catch (e) { if (run === previewRun && box.isConnected) { plain(); toast(e.message); } }
}

const compareButton = () => `<button type="button" class="btn quiet" id="compare">${draft.compare ? `${icon('close')}Back to one page` : `${icon('compare')}Compare two pages`}</button>`;

