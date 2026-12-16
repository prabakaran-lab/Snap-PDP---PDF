import { $, $$, esc, icon, toast, plural, parseLink, shortLink } from './util.js';
import { draft } from './state.js';

// New product data from an Excel sheet, a picture, a PDF or another page: reading it, showing what was found, and choosing what goes into the page.

const isSheet = file => /\.(xlsx|xlsm|xls|csv|tsv)$/i.test(file.name || '');
export const isData = file => isSheet(file) || file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
export const isPhoto = file => /^image\//.test(file.type) || /\.(jpe?g|png|webp|gif|avif|tiff?)$/i.test(file.name || '');
const plain = s => String(s || '').toLowerCase().replace(/[^a-z\d]+/g, '');
const stem = s => plain(String(s || '').split(/[\\/]/).pop().replace(/\.\w+$/, ''));
const words = html => new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent.replace(/\s+/g, ' ').trim();

async function send(url, body, options = {}) {
  let res;
  const json = typeof body === 'object' && !(body instanceof Blob);
  try { res = await fetch(url, { method: 'POST', headers: { 'Content-Type': json ? 'application/json' : 'application/octet-stream' }, body: json ? JSON.stringify(body) : body, ...options }); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error("SnapPDF isn't running on this computer. Start it again, then retry."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "This file couldn't be read."), { code: data.code });
  return data;
}

// ── Where the data comes from: files or another page ──
let box = null; // the open data box: null, or { link, password, busy, error }
const busyText = file => (isSheet(file) ? 'Reading your sheet…' : isPhoto(file) ? 'Reading the words in your picture…' : 'Reading your PDF…');
const keep = (name, products, kind, read, origin = '') => {
  Object.assign(draft, { sheet: { name, products, kind, read, origin, at: 0, chosen: false, off: [], before: false, rows: {}, fresh: true }, compare: false });
  box = null;
  return true;
};
/** Reads sheets, PDFs and pictures, and keeps the products with the draft. Returns true when there is something to show. */
export async function useData(files) {
  if (box && box.busy) return false;
  const products = [], failed = [];
  let kind = '', read = false, plainOnly = 0, origin = '';
  for (const [i, file] of files.slice(0, 30).entries()) {
    box = { busy: (files.length > 1 ? `${i + 1} of ${files.length}: ` : '') + busyText(file) };
    dispatchEvent(new Event('snap:sheet'));
    try {
      const got = await send(`/api/sheet?name=${encodeURIComponent(file.name)}`, file);
      if (got.plain) { products.push({ ...EMPTY(), images: [{ name: file.name, url: '', ...await send('/api/sheet/image', file) }] }); plainOnly++; } else {
        const full = got.page && await fromItsPage(got.page, got.products[0]);
        products.push(...(full ? [full] : got.products));
        if (full) { kind = kind || 'image'; origin = shortLink(new URL(got.page).origin); continue; }
      }
      kind = got.kind; read = read || Boolean(got.read);
    } catch (e) { failed.push(files.length > 1 ? `${file.name}: ${e.message}` : e.message); }
  }
  box = null;
  if (failed.length) toast(failed[0], null, 9000);
  if (!products.length) { dispatchEvent(new Event('snap:sheet')); return false; }
  if (plainOnly) toast(plainOnly === products.length ? 'No product text was found in this picture, so only the photo is used.' : `${plural(plainOnly, 'picture')} had no product text. Only the photo is used.`, null, 8000);
  return keep(files.length > 1 ? plural(files.length, 'file') : files[0].name, products, kind, read, origin);
}
/**
 * A screenshot hides what is in closed sections and small print is easily misread. When the page it shows is known, the
 * product is read there. Null when that gives nothing better or the user stops it.
 */
async function fromItsPage(url, seen) {
  const stop = new AbortController(), mine = { link: url, busy: 'Getting the full details from the page in your picture…', stop };
  box = mine;
  dispatchEvent(new Event('snap:sheet'));
  try {
    const { products: [p] } = await send('/api/sheet/link', { url }, { signal: stop.signal });
    const bits = t => new Set(String(t).toLowerCase().split(/[^a-z\d]+/).filter(w => w.length > 1)), a = bits(seen.title), b = bits(p && p.title);
    if (!p || !a.size || [...a].filter(w => b.has(w)).length < Math.min(a.size, b.size) * 0.6) return null;
    for (const [k] of PARTS) if (!(Array.isArray(p[k]) ? p[k].length : p[k]) && seen[k]) p[k] = seen[k];
    return p;
  } catch (e) { return null; }
}
const EMPTY = () => ({ part: '', brand: '', price: '', title: '', url: '', lastCrumb: '', category: '', description: '', crumbs: [], features: [], applications: [], specs: [], docs: [], images: [] });
/** Reads the product of another page. */
async function useLink(link, password) {
  const stop = new AbortController(), mine = { link, busy: 'Opening the page and reading the product…', stop };
  box = mine;
  dispatchEvent(new Event('snap:sheet'));
  try {
    const got = await send('/api/sheet/link', { url: link, password }, { signal: stop.signal });
    if (box !== mine) return;
    if (!got.products.length) throw new Error('No product was found there. Use the link of one product.');
    keep(shortLink(link), got.products, got.kind, got.read);
    return dispatchEvent(new Event('snap:refresh'));
  } catch (e) {
    if (box !== mine) return;
    box = { link, error: e.message, password: e.code === 'PASSWORD' };
  }
  dispatchEvent(new Event('snap:sheet'));
}

/** Photo files for the sheet. Each finds its place by its file name; others are added to the product on screen. */
export async function addPhotos(files) {
  const { sheet } = draft;
  let placed = 0, added = 0, failed = 0;
  for (const file of files.filter(isPhoto).slice(0, 300)) {
    const name = stem(file.name), spots = sheet.products.flatMap(p => p.images.filter(i => stem(i.name) === name));
    const here = typeof sheet.at === 'number' && sheet.products[sheet.at];
    if (!spots.length && !here) continue;
    try {
      const got = await send('/api/sheet/image', file);
      if (spots.length) { spots.forEach(i => Object.assign(i, got, { bad: false })); placed++; } else { here.images.push({ name: file.name, url: '', ...got }); added++; }
    } catch (e) { failed++; }
  }
  if (draft.sheet !== sheet) return;
  toast(placed + added ? `${plural(placed + added, 'photo')} added${failed ? `, ${failed} couldn't be read` : ''}` : failed ? "These photos couldn't be read. Use JPG, PNG or WEBP." : 'No photo has the same name as in the sheet. Choose one product first, then add them.');
  dispatchEvent(new Event('snap:sheet'));
}

/** The files in a drop, also from inside dropped folders. */
export async function droppedFiles(transfer) {
  const entries = [...transfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean), loose = [...transfer.files];
  if (!entries.some(e => e.isDirectory)) return loose;
  const out = [];
  const walk = async e => {
    if (out.length > 300) return;
    if (e.isFile) out.push(await new Promise((ok, no) => e.file(ok, no)));
    else { const reader = e.createReader(); for (let part; (part = await new Promise((ok, no) => reader.readEntries(ok, no))).length;) for (const x of part) await walk(x); }
  };
  for (const e of entries) await walk(e).catch(() => {});
  return out;
}

// ── Which row belongs to which link ──
function score(link, p) {
  const u = parseLink(link);
  if (!u) return 0;
  if (p.url && parseLink(p.url) && parseLink(p.url).href.split(/[?#]/)[0] === u.href.split(/[?#]/)[0]) return 100;
  let slug = u.pathname.split('/').filter(Boolean).pop() || '';
  try { slug = decodeURIComponent(slug); } catch (e) { /* as it is */ }
  if (p.url && plain(p.url) === plain(slug)) return 90;
  if (p.part && plain(p.part).length > 3 && plain(slug).includes(plain(p.part))) return 80;
  const a = new Set(slug.toLowerCase().split(/[^a-z\d]+/).filter(Boolean)), b = String(p.title).toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
  const same = b.filter(w => a.has(w)).length / Math.max(1, b.length, a.size);
  return same > 0.5 ? same * 70 : 0;
}
/** The row that fits a link best, or -1. */
export function match(link) {
  const list = draft.sheet.products.map((p, i) => [score(link, p), i]).sort((a, b) => b[0] - a[0]);
  return list[0] && list[0][0] ? list[0][1] : -1;
}
export const rowOf = link => draft.sheet.rows[link] ?? match(link);

const PARTS = [
  ['title', 'Title', p => p.title && 1], ['crumbs', 'Breadcrumbs', p => (p.crumbs.length || p.lastCrumb ? 1 : 0)], ['images', 'Photos', p => p.images.length], ['description', 'Description', p => p.description && 1],
  ['features', 'Features', p => p.features.length], ['applications', 'Applications', p => p.applications.length], ['specs', 'Specifications', p => p.specs.length],
  ['docs', 'Attachments', p => (p.docs || []).length], ['part', 'Part number', p => p.part && 1], ['brand', 'Brand', p => p.brand && 1], ['price', 'Price', p => p.price && 1]
];
/** What one product sends to the server: everything that is switched on. */
export function contentOf(p) {
  if (!p) return null;
  const { off } = draft.sheet, on = k => !off.includes(k), out = {};
  for (const [k] of PARTS) if (on(k)) out[k] = p[k];
  if (on('crumbs')) out.lastCrumb = p.lastCrumb;
  // A picture, PDF or page shows one whole product. A sheet may hold only what changes.
  if (['image', 'pdf', 'link'].includes(draft.sheet.kind)) out.whole = true;
  return out;
}

// ── The card on the New PDF screen ──
const nameOf = p => p.title || p.part || 'Untitled product';
export const productOptions = (at, first = '') => first + draft.sheet.products.map((p, i) => `<option value="${i}" ${i === at ? 'selected' : ''}>${esc((p.part ? `${p.part}, ` : '') + nameOf(p)).slice(0, 120)}</option>`).join('');

const KINDS = `${icon('sheet')}${icon('image')}${icon('open')}`;
function emptyBox() {
  if (box && box.busy) return `<div class="sheet-add busy" role="status"><span class="kinds">${KINDS}</span><span class="say"><b>${esc(box.busy)}</b><span class="small-text">${box.link ? esc(shortLink(box.link)) : 'This stays on your computer'}</span></span>${box.stop ? '<button type="button" class="btn small" id="stoplink">Cancel</button>' : ''}<i class="run" aria-hidden="true"></i></div>`;
  if (box) return `<div class="sheet-add open"><span class="kinds">${icon('open')}</span><div class="say"><label class="sr" for="datalink">Link of the page with the product data</label>
      <input type="text" id="datalink" inputmode="url" spellcheck="false" autocomplete="off" placeholder="Paste the product page that has the data" value="${esc(box.link || '')}">
      ${box.password ? '<label class="sr" for="datapass">Store password</label><input type="password" id="datapass" autocomplete="off" placeholder="Store password">' : ''}
      ${box.error ? `<p class="error" role="alert">${esc(box.error)}</p>` : ''}</div>
      <button type="button" class="btn small primary" id="getlink">Get data</button><button type="button" class="icon-btn" id="nolink" aria-label="Close" title="Close">${icon('close')}</button></div>`;
  return `<div class="sheet-add"><span class="kinds" aria-hidden="true">${KINDS}</span><span class="say"><b>Add product data</b><span class="small-text">${draft.image ? 'Add a picture, PDF, Excel sheet or link, and its product goes into the layout of the picture above' : 'From an Excel sheet, picture, PDF or another product page. Its text and photos go into the same layout'}</span></span>
    <button type="button" class="btn small" id="addsheet">Choose file</button><button type="button" class="btn small" id="addlink">Use a link</button></div>`;
}
const FROM = { image: 'Read from a picture. Small print can be misread, so check it', pdf: 'Read from the PDF', link: 'Read from that page' };

/** What a picture, PDF or page didn't say, told before the PDF is made. */
const notFound = (sheet, p) => {
  if (!['image', 'pdf', 'link'].includes(sheet.kind)) return '';
  const none = [['title', p.title], ['brand', p.brand], ['price', p.price], ['description', p.description], ['specifications', p.specs.length], ['photos', p.images.length]].filter(x => !x[1]).map(x => x[0]);
  return none.length ? `Not found: ${none.join(', ')}` : '';
};
/** What a picture shows to be there without showing it, such as the files in a closed section. */
const hidden = (sheet, p) => {
  const says = (sheet.kind === 'image' && p.says) || {}, out = [];
  if (says.docs > (p.docs || []).length) out.push(`The picture says there ${says.docs === 1 ? 'is 1 attachment' : `are ${says.docs} attachments`}, but the section is closed`);
  if (says.specs > p.specs.length && p.specs.length) out.push(`${says.specs - p.specs.length} of ${says.specs} specifications couldn't be read`);
  return out.length ? `${out.join('. ')}. Add ${says.docs > (p.docs || []).length ? 'the file names' : 'them'} here, or use the link of that page instead` : '';
};

export function sheetCard(links) {
  const { sheet } = draft;
  if (!sheet) return emptyBox();
  const many = links.length > 1, list = sheet.products;
  if (!many && !sheet.chosen && links[0]) sheet.at = Math.max(0, match(links[0]));
  if (many) {
    const fit = links.filter(l => rowOf(l) >= 0).length;
    return `<section class="sheet ${sheet.fresh ? 'fresh' : ''}" aria-label="Product data">${head(sheet, `${plural(list.length, 'product')} found. ${fit} of ${links.length} links matched by name or part number`)}
      <div class="found">${chips(sheet, list)}</div></section>`;
  }
  const every = sheet.at === 'all', p = list[every ? 0 : sheet.at], crumbs = p.crumbs.length ? p.crumbs : p.lastCrumb ? [p.lastCrumb] : [];
  const ready = p.images.filter(i => i.id), waiting = p.images.filter(i => !i.id && i.url && !i.bad), missing = (every ? list.flatMap(x => x.images) : p.images).filter(i => !i.id && (!i.url || i.bad));
  const shows = k => !sheet.off.includes(k);
  return `<section class="sheet ${sheet.fresh ? 'fresh' : ''}" aria-label="Product data">${head(sheet, every ? `${plural(Math.min(50, list.length), 'PDF')} in the same layout, one for each product` : list.length > 1 ? `${list.length} products found${links[0] && !sheet.chosen && match(links[0]) < 0 ? '. Choose the one for this page' : ''}` : `${sheet.read ? FROM.image : (sheet.again ? 'Used for this PDF' : sheet.origin ? `Read from the page in your picture, on ${sheet.origin}` : FROM[sheet.kind] || 'Read from your sheet')}. ${links.length ? notFound(sheet, p) || 'Everything below goes into the page' : 'Now paste the link of the page whose layout you want'}`)}
    <div class="sheet-body">
      <div class="sheet-pics ${shows('images') ? '' : 'out'}">${ready[0] ? `<img src="/api/sheet/image/${ready[0].id}" alt="First photo of the product">` : `<button type="button" class="no-pic" id="addphotos">${waiting.length ? '<i class="ghost-pic"></i>' : `${icon('image')}<span>Add photos</span>`}</button>`}
        ${ready.length > 1 ? `<div class="strip">${ready.slice(1, 5).map(i => `<img src="/api/sheet/image/${i.id}" alt="">`).join('')}${ready.length > 5 ? `<span>+${ready.length - 5}</span>` : ''}</div>` : ''}</div>
      <div class="sheet-text">
        ${list.length > 1 ? `<label class="which"><span class="sr">Product</span><select id="product">${productOptions(sheet.at, list.length <= 50 ? `<option value="all" ${every ? 'selected' : ''}>All ${list.length} products, one PDF each</option>` : '')}</select></label>` : ''}
        ${crumbs.length ? `<p class="small-text crumbline ${shows('crumbs') ? '' : 'out'}">${crumbs.map(esc).join(' › ')}</p>` : ''}
        ${p.title ? `<h3 class="${shows('title') ? '' : 'out'}">${esc(p.title)}</h3>` : ''}
        ${p.description ? `<p class="lead ${shows('description') ? '' : 'out'}">${esc(words(p.description).slice(0, 320))}</p>` : ''}
        <div class="found">${chips(sheet, every ? list : [p])}</div>
        ${hidden(sheet, p) ? `<div class="missing">${icon('alert')}<span>${esc(hidden(sheet, p))}.</span><button type="button" class="btn small" id="editdata2">Add</button></div>` : ''}
        ${missing.length ? `<div class="missing">${icon('alert')}<span>${missing.some(i => i.bad) ? `${plural(missing.length, 'photo')} couldn't be loaded` : `The sheet has only file names for ${plural(missing.length, 'photo')}`}. ${ready.length ? '' : "Without them the page's own photos stay."}</span><button type="button" class="btn small" id="addphotos2">Add the photo files</button></div>` : ''}
      </div>
      ${p.specs.length ? `<dl class="sheet-specs ${shows('specs') ? '' : 'out'}" aria-label="First specifications">${p.specs.slice(0, 6).map(s => `<div><dt>${esc(s.name)}</dt><dd>${esc(s.value)}</dd></div>`).join('')}${p.specs.length > 6 ? `<div class="more">and ${p.specs.length - 6} more</div>` : ''}</dl>` : ''}
    </div></section>`;
}
const head = (sheet, text) => `<div class="sheet-head"><span class="sheet-ic">${icon({ image: 'image', link: 'open' }[sheet.kind] || 'sheet')}</span><div><b>${esc(sheet.name)}</b><span class="small-text">${esc(text)}</span></div>
  ${typeof sheet.at === 'number' ? `<label class="switch" id="beforebox"><span>Before and after</span><input type="checkbox" role="switch" id="before" ${sheet.before ? 'checked' : ''}></label>` : ''}
  ${typeof sheet.at === 'number' ? `<button type="button" class="btn small ${sheet.read ? 'primary' : ''}" id="editdata">${icon('pen')}Check and edit</button>` : ''}
  <button type="button" class="icon-btn" id="nosheet" aria-label="Remove this data" title="Remove this data">${icon('close')}</button></div>`;
const chips = (sheet, list) => PARTS.map(([k, name, has]) => [k, name, Math.max(...list.map(p => +has(p) || 0))]).filter(x => x[2])
  .map(([k, name, n], i) => `<button type="button" class="chip" data-part="${k}" style="--d:${150 + i * 70}ms" aria-pressed="${!sheet.off.includes(k)}" title="${sheet.off.includes(k) ? 'Use it' : "Keep the page's own"}">${icon('check')}${name}${n > 1 && list.length === 1 ? ` <b>${n}</b>` : ''}</button>`).join('');

// ── Checking and changing the data ──
const asText = html => {
  if (!/<[a-z][^>]*>/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html.replace(/\s*\n\s*/g, ' ').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol|li|tr)>/gi, '\n'), 'text/html');
  return doc.body.textContent.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
};
function editData(p, done) {
  const was = { title: p.title, crumbs: (p.crumbs.length ? p.crumbs : [p.lastCrumb].filter(Boolean)).join(' > '), part: p.part, brand: p.brand, price: p.price, description: asText(p.description),
    features: p.features.map(f => words(f)).join('\n'), applications: p.applications.map(f => words(f)).join('\n'), specs: p.specs.map(s => `${s.name}: ${s.value}`.replace(/\s+/g, ' ')).join('\n'), docs: (p.docs || []).map(d => (d.file && d.file !== d.name ? `${d.name}: ${d.file}` : d.name)).join('\n') };
  const field = (k, label, hint = '') => `<label class="field"><span>${label}${hint ? ` <small>${hint}</small>` : ''}</span><input type="text" name="${k}" value="${esc(was[k])}"></label>`;
  const area = (k, label, hint) => `<label class="field ${k}"><span>${label} <small>${hint}</small></span><textarea name="${k}" spellcheck="true">${esc(was[k])}</textarea></label>`;
  const d = document.createElement('dialog'), gone = new Set();
  d.className = 'edit';
  d.setAttribute('aria-labelledby', 'edit-title');
  d.innerHTML = `<form method="dialog"><header><h2 id="edit-title">Check the product data</h2><button type="button" class="icon-btn" data-x aria-label="Close without saving" title="Close">${icon('close')}</button></header>
    <div class="edit-body"><div class="edit-left">${field('title', 'Title')}${field('crumbs', 'Breadcrumbs', 'separate with >')}
      <div class="three">${field('part', 'Part number')}${field('brand', 'Brand')}${field('price', 'Price')}</div>
      ${area('description', 'Description', 'start a line with • for a point')}
      ${p.images.some(i => i.id) ? `<div class="edit-pics" role="group" aria-label="Photos">${p.images.map((i, n) => (i.id ? `<span><img src="/api/sheet/image/${i.id}" alt="Photo ${n + 1}"><button type="button" data-pic="${n}" aria-label="Remove photo ${n + 1}" title="Remove this photo">${icon('close')}</button></span>` : '')).join('')}</div>` : ''}</div>
      <div class="edit-right">${area('specs', 'Specifications', 'one per line, as Name: Value')}${area('features', 'Features', 'one per line')}${area('applications', 'Applications', 'one per line')}${area('docs', 'Attachments', 'one per line, as Name: file.pdf')}</div></div>
    <footer><button type="button" class="btn" data-x>Cancel</button><button class="btn primary" value="save">Save</button></footer></form>`;
  document.body.append(d);
  d.addEventListener('click', e => {
    if (e.target === d || e.target.closest('[data-x]')) return d.close('');
    const b = e.target.closest('[data-pic]');
    if (b) { gone.add(+b.dataset.pic); b.parentElement.remove(); }
  });
  d.addEventListener('close', () => {
    if (d.returnValue === 'save') {
      const now = Object.fromEntries([...$('form', d).elements].filter(f => f.name).map(f => [f.name, f.value.trim()])), lines = v => v.split('\n').map(l => l.replace(/^\s*[•*]\s*/, '').trim()).filter(Boolean);
      for (const k of ['title', 'part', 'brand', 'price', 'description']) if (now[k] !== was[k].trim()) p[k] = now[k];
      if (now.crumbs !== was.crumbs.trim()) { p.crumbs = now.crumbs.split(/\s*[>›»]\s*/).map(t => t.trim()).filter(Boolean); p.lastCrumb = ''; }
      for (const k of ['features', 'applications']) if (now[k] !== was[k].trim()) p[k] = lines(now[k]);
      if (now.specs !== was.specs.trim()) {
        const old = p.specs;
        p.specs = lines(now.specs).map(l => { const same = old.find(s => `${s.name}: ${s.value}`.replace(/\s+/g, ' ') === l); if (same) return same; const at = l.indexOf(':'), name = at < 0 ? l : l.slice(0, at).trim(); return { group: (old.find(s => s.name === name) || {}).group || '', name, value: at < 0 ? '' : l.slice(at + 1).trim() }; }).filter(s => s.name && s.value);
      }
      if (now.docs !== was.docs.trim()) p.docs = lines(now.docs).map(l => { const m = /^(.*?)\s*:\s*(\S.*\.\w{2,4})$/.exec(l); return m ? { name: m[1], file: m[2] } : { name: l, file: /\.\w{3,4}$/.test(l) ? l : '' }; });
      delete p.says;
      p.images = p.images.filter((i, n) => !gone.has(n));
      draft.sheet.read = false;
      done();
    }
    d.remove();
    const b = $('#editdata');
    if (b) b.focus();
  });
  d.showModal();
}

/** Draws the card and keeps it up to date. `links` gives the links typed so far; `changed` tells the form. */
export function mountSheet(host, links, changed) {
  const photos = $('#photofiles'), loading = new Set();
  const draw = () => {
    if (!host.isConnected) return;
    const focus = document.activeElement && host.contains(document.activeElement) && (document.activeElement.dataset.part ? `[data-part=${document.activeElement.dataset.part}]` : document.activeElement.id && `#${document.activeElement.id}`);
    host.innerHTML = draft.compare ? '' : sheetCard(links());
    if (draft.sheet) { draft.sheet.fresh = false; if (links().length > 1) $$('#beforebox,#editdata', host).forEach(b => b.remove()); if (draft.image) $$('#beforebox', host).forEach(b => b.remove()); load(); }
    if (focus && $(focus, host)) $(focus, host).focus({ preventScroll: true });
  };
  /** Gets the linked photos of the product on screen, so they can be seen before the PDF is made. */
  const load = async () => {
    const { sheet } = draft, p = links().length < 2 && typeof sheet.at === 'number' && sheet.products[sheet.at];
    const todo = p ? p.images.filter(i => i.url && !i.id && !i.bad && !loading.has(i)) : [];
    if (!todo.length) return;
    todo.forEach(i => loading.add(i));
    await Promise.all(todo.map(async i => {
      try { Object.assign(i, await send(`/api/sheet/image?link=${encodeURIComponent(i.url)}`, '')); } catch (e) { i.bad = true; }
      loading.delete(i);
    }));
    if (draft.sheet === sheet) draw();
  };
  host.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'addsheet') $('#sheetfile').click();
    if (b.id === 'addlink') { box = { link: '' }; draw(); $('#datalink', host).focus(); }
    if (b.id === 'nolink' || b.id === 'stoplink') { const { stop } = box || {}; box = null; if (stop) stop.abort(); draw(); $('#addlink', host).focus(); }
    if (b.id === 'getlink') getLink();
    if (b.id === 'editdata' || b.id === 'editdata2') editData(draft.sheet.products[draft.sheet.at], draw);
    if (b.id.startsWith('addphotos')) photos.click();
    if (b.id === 'nosheet') { draft.sheet = null; draw(); changed(); $('#addsheet', host).focus(); }
    if (b.dataset.part) {
      const { off } = draft.sheet, k = b.dataset.part;
      draft.sheet.off = off.includes(k) ? off.filter(x => x !== k) : [...off, k];
      draw();
    }
  });
  const getLink = () => {
    const input = $('#datalink', host), link = input.value.trim(), pass = $('#datapass', host);
    if (!parseLink(link)) { box = { ...box, link, error: link ? "That isn't a page link. It should look like shop.com/product" : 'Paste a link first.' }; draw(); $('#datalink', host).focus(); return; }
    useLink(link, pass ? pass.value : '');
  };
  host.addEventListener('keydown', e => {
    if (!/^data(link|pass)$/.test(e.target.id)) return;
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); getLink(); }
    if (e.key === 'Escape') { box = null; draw(); $('#addlink', host).focus(); }
  });
  host.addEventListener('input', e => { if (e.target.id === 'datalink' && box) box.link = e.target.value; });
  host.addEventListener('change', e => {
    e.stopPropagation();
    if (e.target.id === 'before') draft.sheet.before = e.target.checked;
    if (e.target.id === 'product') { draft.sheet.at = e.target.value === 'all' ? 'all' : +e.target.value; draft.sheet.chosen = true; draw(); changed(); }
  });
  draw();
  return draw;
}

/** The part of the request that comes from the sheet. */
export function sheetRequest(list, body) {
  const { sheet } = draft;
  if (!sheet || draft.compare) return;
  if (draft.image && sheet.at === 'all') { body.contents = sheet.products.slice(0, 50).map(contentOf); body.series = null; return; }
  if (list.length > 1) { body.contents = list.map(l => contentOf(sheet.products[rowOf(l)])); return; }
  if (sheet.at === 'all') {
    const rows = sheet.products.slice(0, 50);
    Object.assign(body, rows.length > 1 ? { urls: rows.map(() => list[0]), contents: rows.map(contentOf), series: null } : {});
    return;
  }
  body.options.content = contentOf(sheet.products[sheet.at]);
  if (sheet.before && !draft.image) Object.assign(body, { urls: [list[0], list[0]], compare: true });
}
