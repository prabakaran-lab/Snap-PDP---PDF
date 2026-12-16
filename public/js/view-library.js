import { $, $$, esc, icon, plural, api, toast, downloadZip } from './util.js';
import { S, prefs, savePrefs, loadPdfs, latest, live, trashed, byId, versions, remove, refresh, put, go, pdfUrl } from './state.js';
import { card, wakeCards } from './card.js';
import { filter, filterBar, wireFilter, clearFilter, shelf, openFolder, wireFolders, moveTo } from './clients.js';
import { glide, gulp } from './motion.js';

let look = localStorage.getItem('snappdf-look') || 'grid';
const picked = new Set();

export function viewLibrary(el, _, { rerender }) {
  for (const id of picked) if (!latest().some(p => p.id === id)) picked.delete(id);
  const bin = trashed().length, head = `<div class="head"><h1 tabindex="-1">Library</h1>${bin ? `<a class="btn quiet" href="#/trash">${icon('trash')}Trash (${bin})</a>` : ''}</div>`;
  if (!latest().length && !S.clients.length) {
    el.innerHTML = `${head}<div class="empty"><h2>No PDFs yet</h2><p>Every PDF you make is kept here, so you can find it and send it again.</p><a class="btn primary" href="#/new">Make a PDF</a></div>`;
    return {};
  }
  el.innerHTML = `${head}
    <div class="filters">${filterBar()}
      <div class="seg" role="group" aria-label="View"><button data-look="grid" aria-label="Grid">${icon('grid')}</button><button data-look="list" aria-label="List">${icon('list')}</button></div></div>
    <div id="folder"></div><p class="sr" role="status" id="count"></p><div id="cards"></div><div id="bulk"></div>`;

  const bulk = () => {
    $('#cards', el).classList.toggle('picking', picked.size > 0);
    $('#bulk', el).innerHTML = picked.size ? `<div class="bulk"><b>${picked.size} selected</b><button class="btn primary small" id="zip">${icon('download', 'drop-ic')}Download</button><button class="btn quiet small" id="move">${icon('folder')}Move to</button><button class="btn quiet small danger" id="bin">Delete</button><button class="icon-btn" id="none" aria-label="Clear selection">${icon('close')}</button></div>` : '';
  };
  const draw = () => glide($('#cards', el), '.card', fill);
  const fill = () => {
    const { html, list, total } = shelf({ select: true, morph: true, picked }), name = openFolder();
    $$('[data-look]', el).forEach(b => b.setAttribute('aria-pressed', b.dataset.look === look));
    $('#count', el).textContent = `${plural(total, 'item')} shown`;
    $('#cards', el).className = look;
    $('#cards', el).innerHTML = html;
    $('#folder', el).innerHTML = name ? `<div class="folder"><button type="button" class="up" data-up>${icon('back')}Library</button>${icon('folder')}<b>${esc(name)}</b><span class="small-text">${plural(list.length, 'PDF')}</span><button class="btn quiet small" id="opendir">Show on this computer</button><button class="btn quiet small" id="renamedir">Rename</button><button class="btn quiet small danger" id="dropdir">Remove client</button></div>` : '';
    wakeCards(el);
    bulk();
  };
  const bin2trash = ids => {
    $$('.card', el).filter(c => ids.includes(c.dataset.id)).forEach(c => c.classList.add('gone'));
    picked.clear();
    // A card stands for all versions of that PDF.
    setTimeout(() => remove(ids.flatMap(id => versions(byId(id)).map(v => v.id))), 220);
  };
  const clear = () => { picked.clear(); draw(); };

  wireFilter(el, draw);
  const enter = name => { const left = openFolder(); filter.client = name; picked.clear(); rerender(); const next = $(name ? '[data-up]' : '#cards .name'); if (next) next.focus({ preventScroll: true }); if (!name) gulp(left); };
  wireFolders($('#cards', el), enter, picked);
  const at = () => `/api/clients/${encodeURIComponent(filter.client)}`;
  const folder = async b => {
    const name = filter.client;
    if (b.id === 'opendir') return api('POST', `${at()}/open`);
    if (b.id === 'dropdir') {
      // The second click on the same button is the confirmation.
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Remove? The PDFs stay'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Remove client'; } }, 5000); return; }
      S.clients = (await api('DELETE', at())).clients;
      filter.client = '';
      await loadPdfs(); rerender();
      return toast(`${name} removed. Its PDFs are still in the Library`);
    }
    const box = $('.folder', el);
    box.innerHTML = `<form class="rename"><input type="text" value="${esc(name)}" maxlength="60" aria-label="Client name"><button class="btn primary small">Save</button><button type="button" class="btn quiet small" id="keepname">Cancel</button></form>`;
    const input = $('input', box);
    input.focus(); input.select();
    input.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); fill(); } };
    $('form', box).onsubmit = async e => {
      e.preventDefault();
      try {
        const got = await api('PATCH', at(), { name: input.value });
        S.clients = got.clients; filter.client = got.name;
        if (prefs.client === name) prefs.client = got.name;
        if (prefs.folder === name) prefs.folder = got.name;
        savePrefs();
        await loadPdfs(); rerender(); toast('Client renamed');
      } catch (x) { toast(x.message); }
    };
  };
  $('#cards', el).onchange = e => {
    const c = e.target.closest('.card');
    if (e.target.checked) picked.add(c.dataset.id); else picked.delete(c.dataset.id);
    c.classList.toggle('picked', e.target.checked);
    bulk();
  };
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.look) { look = b.dataset.look; localStorage.setItem('snappdf-look', look); draw(); }
    if (b.dataset.do === 'delete') bin2trash([b.closest('.card').dataset.id]);
    if (['opendir', 'renamedir', 'dropdir'].includes(b.id)) folder(b).catch(x => toast(x.message));
    if ('up' in b.dataset) enter('');
    if (b.id === 'keepname') fill();
    if (b.dataset.do === 'move') moveTo([b.closest('.card').dataset.id]);
    if (b.id === 'move') moveTo([...picked]).then(ok => { if (ok) { picked.clear(); refresh(); } });
    if (b.id === 'clear') { clearFilter(); rerender(); $('#q').focus(); }
    if (b.id === 'zip') downloadZip([...picked]);
    if (b.id === 'bin') bin2trash([...picked]);
    if (b.id === 'none') clear();
  };
  draw();
  return { search: () => $('#q', el).focus(), escape: () => { if (picked.size) clear(); else if (openFolder()) enter(''); } };
}

export function viewTrash(el, _, { rerender }) {
  const list = trashed();
  el.innerHTML = `<div class="head"><h1 tabindex="-1">Trash</h1><a class="btn" href="#/library">Back to Library</a>${list.length ? '<button class="btn quiet danger" id="empty">Empty Trash</button>' : ''}</div>
    ${list.length ? `<p class="muted" style="margin-bottom:24px">PDFs stay here for 7 days, then they are deleted for good.</p><div class="grid">${list.map((p, i) => card(p, i, { trash: true })).join('')}</div>`
    : '<div class="empty"><h2>Trash is empty</h2><p>Deleted PDFs wait here for 7 days in case you need them back.</p></div>'}`;
  wakeCards(el);
  el.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.do === 'restore') {
        put(await api('POST', pdfUrl(b.closest('.card').dataset.id, '/restore')));
        rerender();
        toast('Restored to Library', { label: 'Open Library', run: () => go('#/library') });
      }
      if (b.id === 'empty' && b.dataset.sure) {
        await api('DELETE', '/api/trash');
        S.pdfs = live();
        rerender();
        toast('Trash emptied');
      } else if (b.id === 'empty') {
        // The second click on the same button is the confirmation.
        b.dataset.sure = 1;
        b.textContent = `Delete ${plural(list.length, 'PDF')} for good?`;
        setTimeout(() => { delete b.dataset.sure; b.textContent = 'Empty Trash'; }, 5000);
      }
    } catch (x) { toast(x.message); }
  };
  return {};
}
