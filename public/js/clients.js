import { $, $$, esc, icon, api, toast, plural } from './util.js';
import { flyInto, gulp, openDir } from './motion.js';
import { card, folderCard } from './card.js';
import { S, prefs, savePrefs, byId, versions, latest, put, refresh } from './state.js';

export const countOf = name => latest().filter(p => (p.client || '') === name).length;

/** A small window to find, pick or add a client. Gives the name, '' for no client, or undefined when it was closed. */
export function chooseClient(title, value = '') {
  return new Promise(done => {
    const d = document.createElement('dialog');
    let out;
    d.className = 'who-box';
    d.setAttribute('aria-labelledby', 'who-title');
    d.innerHTML = `<form method="dialog"><header><h2 id="who-title">${esc(title)}</h2><button type="button" class="icon-btn" data-x aria-label="Close" title="Close">${icon('close')}</button></header>
      <div class="search">${icon('search')}<input type="text" id="who" maxlength="60" autocomplete="off" spellcheck="false" placeholder="${S.clients.length ? 'Find a client, or type a new name' : 'Type the name of a client'}" aria-label="Client name"></div>
      <div class="who-list"></div></form>`;
    const input = $('#who', d), list = $('.who-list', d);
    const draw = () => {
      const typed = input.value.trim(), low = typed.toLowerCase(), found = S.clients.filter(c => c.toLowerCase().includes(low)), exact = S.clients.some(c => c.toLowerCase() === low);
      const row = (name, text, note, ic) => `<button type="button" class="who-row" data-name="${esc(name)}" ${name === value ? 'aria-current="true"' : ''}>${icon(ic)}<span>${text}</span><small>${note}</small></button>`;
      list.innerHTML = found.map(c => row(c, esc(c), plural(countOf(c), 'PDF'), c === value ? 'check' : 'folder')).join('')
        + (typed && !exact ? `<button type="button" class="who-row new" data-new>${icon('plus')}<span>Add "${esc(typed)}"</span></button>` : '')
        + (!typed && (value || S.clients.length) ? row('', 'No client', '', value ? 'close' : 'check') : '')
        || '<p class="small-text">Each client gets a folder on this computer. Their PDFs are kept in it.</p>';
    };
    const pick = name => { out = name; d.close(); };
    const add = async () => {
      try { const got = await api('POST', '/api/clients', { name: input.value }); S.clients = got.clients; pick(got.name); } catch (e) { toast(e.message); }
    };
    input.oninput = draw;
    input.onkeydown = e => { if (e.key === 'ArrowDown') { e.preventDefault(); const b = $('.who-row', list); if (b) b.focus(); } };
    list.onkeydown = e => {
      const rows = $$('.who-row', list), to = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (to) { e.preventDefault(); (rows[rows.indexOf(document.activeElement) + to] || input).focus(); }
    };
    d.onclick = e => {
      const b = e.target.closest('button');
      if (e.target === d || (b && 'x' in b.dataset)) return d.close();
      if (b && 'new' in b.dataset) add(); else if (b && 'name' in b.dataset) pick(b.dataset.name);
    };
    $('form', d).onsubmit = e => {
      e.preventDefault();
      const first = input.value.trim() && ($$('[data-name]', list).find(b => b.dataset.name.toLowerCase() === input.value.trim().toLowerCase()) || $('[data-new]', list));
      if (first) first.click();
    };
    d.onclose = () => { d.remove(); done(out); };
    document.body.append(d);
    draw();
    d.showModal();
    input.focus();
  });
}

/** Moves PDFs, with all their versions, to a client. */
async function place(ids, name) {
  try {
    const [{ pdfs, stuck }] = await Promise.all([api('POST', '/api/move', { ids: ids.flatMap(id => versions(byId(id)).map(v => v.id)), client: name }), flyInto(ids, name)]);
    pdfs.forEach(put);
    toast(stuck ? `${plural(stuck, 'file')} could not be moved, because another program has it open` : name ? `Moved to ${name}` : 'Moved out of the client folder');
    refresh();
    gulp(name);
    return true;
  } catch (e) { toast(e.message); return false; }
}
/** The same, after the person picked the client. */
export async function moveTo(ids) {
  const first = byId(ids[0]), was = ids.every(id => byId(id).client === first.client) ? first.client || '' : '';
  const name = await chooseClient(ids.length > 1 ? `Move ${ids.length} PDFs to` : 'Move to', was);
  return name === undefined || (ids.length === 1 && name === was) ? false : place(ids, name);
}

// ── Where new PDFs go ──
export const target = () => (S.clients.includes(prefs.folder) ? prefs.folder : '');
export function setTarget(name) {
  // The cover shows the same client, unless another name was typed there.
  if (!prefs.client || prefs.client === prefs.folder) prefs.client = name;
  prefs.folder = name;
  savePrefs();
}

// ── Search and filters, the same on New PDF and in the Library ──
export const filter = { q: '', client: '', kind: '', days: 0 };
export const clearFilter = () => Object.assign(filter, { q: '', client: '', kind: '', days: 0 });
export const filtering = () => Boolean(filter.q.trim() || filter.client || filter.kind || filter.days);
const NONE = '/none'; // no client can have a slash in its name
const options = (list, value) => list.map(([k, t]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(t)}</option>`).join('');

export function filterBar() {
  if (filter.client && filter.client !== NONE && !S.clients.includes(filter.client)) filter.client = '';
  const set = v => (v ? 'class="set"' : '');
  return `<div class="search">${icon('search')}<input type="search" id="q" value="${esc(filter.q)}" placeholder="Search" aria-label="Search by product, site or client"></div>
    ${S.clients.length ? `<select id="client" aria-label="Client" ${set(filter.client)}>${options([['', 'All clients'], ...S.clients.map(c => [c, c]), [NONE, 'No client']], filter.client)}</select>` : ''}
    <select id="kind" aria-label="Type" ${set(filter.kind)}>${options([['', 'All types'], ['webpage', 'Webpages'], ['image', 'Images'], ['compare', 'Before / After']], filter.kind)}</select>
    <select id="days" aria-label="Date" ${set(filter.days)}>${options([[0, 'Any date'], [1, 'Last 24 hours'], [7, 'Last 7 days'], [30, 'Last 30 days']], filter.days)}</select>`;
}
/** Calls `draw` after each change of the filters in `root`. */
export function wireFilter(root, draw) {
  $('#q', root).oninput = e => { filter.q = e.target.value; draw(); };
  for (const key of ['client', 'kind', 'days']) {
    const box = $(`#${key}`, root);
    if (box) box.onchange = () => { filter[key] = key === 'days' ? +box.value : box.value; box.classList.toggle('set', Boolean(filter[key])); draw(); };
  }
}
function found() {
  const words = filter.q.toLowerCase().split(/\s+/);
  return latest().filter(p => {
    const text = `${p.title} ${p.site} ${p.label || ''} ${p.url} ${p.client || ''}`.toLowerCase();
    return words.every(w => text.includes(w)) && (!filter.client || (p.client || NONE) === filter.client) && (!filter.kind || p.kind === filter.kind) && (!filter.days || Date.now() - Date.parse(p.createdAt) < filter.days * 864e5);
  });
}
const NOTHING = '<div class="empty" style="grid-column:1/-1"><h2>Nothing matches</h2><p>Try a shorter word, or look through everything.</p><button type="button" class="btn" id="clear">Clear search</button></div>';
const EMPTY = '<div class="empty" style="grid-column:1/-1"><h2>This folder is empty</h2><p>Drag a PDF onto the folder, or choose this client under "Save to a client" when you make one.</p></div>';

/** The folder that is open, or ''. */
export const openFolder = () => (S.clients.includes(filter.client) ? filter.client : '');
const searching = () => Boolean(filter.q.trim() || filter.kind || filter.days);

/**
 * What a list of PDFs shows. PDFs of a client are only inside the folder of that client, and the others are beside the
 * folders. A search looks everywhere. `mixed` sorts folders and PDFs together by date.
 */
export function shelf({ most = Infinity, mixed = false, picked = new Set(), ...how } = {}) {
  const list = found();
  let all = list.map(p => ({ p, at: p.createdAt }));
  if (!searching() && !filter.client) {
    const dirs = S.clients.map(name => { const own = latest().filter(p => p.client === name); return { name, own, at: own.length ? own[0].createdAt : '9' }; /* a new folder comes first */ });
    all = [...dirs, ...all.filter(x => !S.clients.includes(x.p.client))];
    if (mixed) all.sort((a, b) => b.at.localeCompare(a.at));
  }
  const html = all.slice(0, most).map((x, i) => (x.p ? card(x.p, i, { ...how, picked: picked.has(x.p.id), tag: !filter.client }) : folderCard(x.name, x.own, i))).join('');
  return { html: html || (openFolder() && !searching() ? EMPTY : NOTHING), total: all.length, list };
}

/** Folders open with a click, and take PDFs that are dropped on them. `picked` are dragged together. */
export function wireFolders(box, open, picked = new Set()) {
  let dragged = [];
  const at = e => { const d = e.target.closest('.card.dir'); return dragged.length ? d : null; };
  const light = d => $$('.card.over', box).forEach(c => { if (c !== d) c.classList.remove('over'); });
  box.addEventListener('click', e => { const b = e.target.closest('[data-open]'); const d = b && b.closest('.card'); if (d) openDir(d, () => open(d.dataset.folder)); });
  box.addEventListener('dragstart', e => {
    const c = e.target.closest('.card:not(.dir)');
    if (!c) return;
    dragged = picked.has(c.dataset.id) ? [...picked] : [c.dataset.id];
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', $('.name', c).textContent);
    box.classList.add('dragging');
  });
  box.addEventListener('dragend', () => { dragged = []; light(); box.classList.remove('dragging'); });
  box.addEventListener('dragover', e => { const d = at(e); light(d); if (d) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; d.classList.add('over'); } });
  box.addEventListener('drop', e => {
    const d = at(e), ids = dragged;
    if (!d) return;
    e.preventDefault();
    dragged = [];
    place(ids, d.dataset.folder).then(ok => { if (ok) picked.clear(); });
  });
}
