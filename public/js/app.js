import { $, icon, toast, api, calm, shortLink } from './util.js';
import { S, go, loadPdfs, activeJobs, latest, byId, resetDraft, draft } from './state.js';
import { viewNew, useImage } from './view-new.js';
import { useData, addPhotos, isData, isPhoto, droppedFiles } from './sheet.js';
import { viewJob, viewBatch } from './view-job.js';
import { viewResult, viewHide } from './view-result.js';
import { viewLibrary, viewTrash } from './view-library.js';
import { viewSettings } from './view-settings.js';
import './motion.js';

// address: [screen, window title, highlighted menu item]
const ROUTES = {
  new: [viewNew, 'New PDF', 'new'], job: [viewJob, 'Making your PDF', 'new'], batch: [viewBatch, 'Making your PDFs', 'new'],
  pdf: [viewResult, 'PDF', 'library'], hide: [viewHide, 'Hide something', 'library'], library: [viewLibrary, 'Library', 'library'],
  trash: [viewTrash, 'Trash', 'library'], settings: [viewSettings, 'Settings', 'settings']
};
const NAV = [['new', 'plus', 'New PDF'], ['library', 'library', 'Library'], ['settings', 'settings', 'Settings']];
let current = {}, shown = '', section = 'new';

// ── Screens ──
function address() {
  const [, name, arg] = /^#\/(\w+)(?:\/(.+))?$/.exec(location.hash) || [];
  if (!ROUTES[name]) return ['new', ''];
  try { return [name, decodeURIComponent(arg || '')]; } catch (e) { return ['new', '']; }
}
function paint(moved) {
  const [name, arg] = address(), [view, title, menu] = ROUTES[name], from = shown;
  if (current.leave) current.leave();
  shown = location.hash;
  section = menu;
  // A fresh element per screen, so listeners never pile up.
  const el = document.createElement('div');
  // Only a new screen comes in with movement. A redraw of the same one stays still.
  if (!moved) el.className = 'still';
  $('#main').replaceChildren(el);
  current = { name, arg };
  Object.assign(current, view(el, arg, { rerender: () => paint(false), from: moved ? from : '' }));
  nav();
  tray();
  const pdf = name === 'pdf' && byId(arg);
  document.title = `${pdf ? pdf.title : title} | SnapPDF`;
  if (!moved) return;
  scrollTo(0, 0);
  if (current.focus && current.focus()) return;
  const h = $('h1,h2', el);
  if (h) h.focus({ preventScroll: true });
}
function show() {
  if (!S.ready) return;
  if (!document.startViewTransition || calm() || document.hidden) return paint(true);
  const t = document.startViewTransition(() => paint(true));
  t.ready.catch(() => {}); t.finished.catch(() => {});
}
function nav() {
  const n = latest().length;
  const box = $('#nav'), at = NAV.findIndex(x => x[0] === section);
  // The marker stays the same element, so it slides from one item to the next.
  if (!$('.marker', box)) box.innerHTML = '<i class="marker"></i><div class="side-items"></div>';
  box.style.setProperty('--n', at);
  const before = +box.dataset.count, up = box.dataset.count && n !== before;
  box.dataset.count = n;
  $('.side-items', box).innerHTML = NAV.map(([key, ic, text]) => `<a class="side-link" href="#/${key}" ${key === section ? 'aria-current="page"' : ''}>${icon(ic)}<span>${text}</span>${key === 'library' && n ? `<span class="count ${up ? 'bump' : ''}">${n}</span>` : ''}</a>`).join('');
}
const watching = j => (current.name === 'job' && current.arg === j.id) || (current.name === 'batch' && current.arg === j.batch);

/** A small card that follows running work onto other screens. */
function tray() {
  const jobs = activeJobs().filter(j => !watching(j)), box = $('#tray'), j = jobs.find(x => x.status === 'running') || jobs[0];
  if (!j) return box.replaceChildren();
  if (!box.firstChild) box.innerHTML = '<a><span class="now"><span class="dot" style="display:block"></span></span><span style="min-width:0"><b></b><span class="small-text"></span></span></a>';
  const step = j.steps.find(s => s.key === j.step);
  $('a', box).href = j.batch ? `#/batch/${j.batch}` : `#/job/${j.id}`;
  $('b', box).textContent = jobs.length > 1 ? `Making ${jobs.length} PDFs` : j.url ? shortLink(j.url) : j.label;
  $('.small-text', box).textContent = step ? step.name : 'Waiting';
}

// ── Live updates from the server ──
const ENDED = ['done', 'failed', 'cancelled'];
function connect() {
  const events = new EventSource('/api/events');
  events.addEventListener('hello', async e => {
    const back = S.ready && !$('#offline').hidden;
    S.jobs = new Map(JSON.parse(e.data).jobs.map(j => [j.id, j]));
    try {
      const [, settings] = await Promise.all([loadPdfs(), api('GET', '/api/settings')]);
      Object.assign(S, settings);
    } catch (x) { $('#offline').hidden = false; return; }
    $('#offline').hidden = true;
    if (!S.ready) { S.ready = true; paint(true); }
    else if (back && current.name !== 'new') paint(false); // never wipe something half typed
    else { nav(); tray(); }
  });
  events.addEventListener('job', async e => {
    const j = JSON.parse(e.data);
    if (j.status === 'done' && !byId(j.result)) await loadPdfs().catch(() => {});
    const was = S.jobs.get(j.id), justEnded = was && !ENDED.includes(was.status) && ENDED.includes(j.status), away = !watching(j);
    S.jobs.set(j.id, j);
    if (justEnded && j.status === 'done') {
      snap();
      nav();
      if (away && !j.batch) toast('Your PDF is ready', { label: 'Open', run: () => go(`#/pdf/${encodeURIComponent(j.result)}`) }, 9000);
    }
    if (justEnded && away && j.status === 'failed' && !j.batch) toast(`${j.label} didn't work`, { label: 'See why', run: () => go(`#/job/${j.id}`) }, 9000);
    if (justEnded && away && j.batch && !activeJobs().some(x => x.batch === j.batch)) toast('Your PDFs are ready', { label: 'Open', run: () => go(`#/batch/${j.batch}`) }, 9000);
    if (current.onJob) current.onJob(j);
    tray();
  });
  events.onerror = () => {
    $('#offline').hidden = false;
    if (events.readyState === EventSource.CLOSED) setTimeout(connect, 2000);
  };
  $('#retry').onclick = () => { events.close(); connect(); };
}
function snap() { const m = $('.mark'); m.classList.remove('snap'); void m.getBoundingClientRect(); m.classList.add('snap'); }

// ── Theme ──
function themeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#theme').innerHTML = `${icon(dark ? 'sun' : 'moon')}<span>${dark ? 'Light' : 'Dark'}</span>`;
  $('#theme').setAttribute('aria-label', `${dark ? 'Light' : 'Dark'} colours`);
}
$('#theme').onclick = () => {
  const root = document.documentElement;
  const swap = () => { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('snappdf-theme-2', root.dataset.theme); themeButton(); };
  if (!document.startViewTransition || calm()) return swap();
  const r = $('#theme').getBoundingClientRect(), at = `${r.left + 22}px ${r.top + 22}px`;
  root.classList.add('theming');
  const t = document.startViewTransition(swap);
  t.ready.then(() => root.animate({ clipPath: [`circle(0 at ${at})`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${at})`] }, { duration: 420, easing: 'ease-out', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  t.finished.catch(() => {}).then(() => root.classList.remove('theming'));
};

// ── Paste, drop and keys work on every screen ──
async function takeImage(file) { if (await useImage(file)) { if (current.name === 'new') paint(false); else go('#/new'); } }
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) takeImage(f); };
async function takeData(list) { if (await useData(list)) { if (current.name === 'new') paint(false); else go('#/new'); } }
$('#sheetfile').onchange = e => { const list = [...e.target.files]; e.target.value = ''; if (list.length) takeData(list); };
$('#photofiles').onchange = e => { const list = [...e.target.files]; e.target.value = ''; if (list.length && draft.sheet) addPhotos(list); };
/**
 * Sheets and PDFs hold product data. So does a picture that is dropped on the data box, or while a page link waits for
 * its data. Other pictures belong to the product that is open, and otherwise become a PDF themselves.
 */
async function takeFiles(list, onBox) {
  const data = list.filter(isData), photos = list.filter(isPhoto), waits = current.name === 'new' && !draft.compare && (onBox || (!draft.image && draft.links.trim()));
  if (photos.length && !data.length && waits && !draft.sheet) return takeData(photos);
  if (data.length) await takeData(data);
  if (photos.length && draft.sheet) return addPhotos(photos);
  if (!data.length && list[0]) takeImage(photos[0] || list[0]);
}
const typing = t => Boolean(t.matches && t.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,select'));
addEventListener('paste', e => {
  const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/') || isData(f));
  if (file) { e.preventDefault(); takeFiles([file]); return; }
  const text = e.clipboardData.getData('text').trim();
  if (typing(e.target) || !/^(https?:\/\/|[\w-]+(\.[\w-]+)+([/\s]|$))/i.test(text)) return;
  e.preventDefault();
  resetDraft({ links: text.split(/[\s,]+/).join(' '), sheet: draft.sheet });
  if (current.name === 'new') { paint(false); $('#link-a').focus(); } else go('#/new');
});
let depth = 0;
const dropping = on => $('#drop').classList.toggle('on', on);
const hasFile = e => Boolean(e.dataTransfer && [...e.dataTransfer.types].includes('Files'));
addEventListener('dragenter', e => { if (hasFile(e)) { depth++; dropping(true); } });
addEventListener('dragleave', e => { if (hasFile(e) && --depth <= 0) { depth = 0; dropping(false); } });
addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); });
addEventListener('drop', e => {
  if (!hasFile(e)) return;
  e.preventDefault();
  depth = 0;
  dropping(false);
  const box = $('#sheet'), r = box && box.getBoundingClientRect(), onBox = Boolean(r && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8);
  droppedFiles(e.dataTransfer).then(list => takeFiles(list, onBox));
});
addEventListener('keydown', e => {
  if (e.key === '/' && !typing(e.target) && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    if (current.search) current.search(); else { go('#/library'); setTimeout(() => current.search && current.search(), 500); }
  }
  if (e.key === 'Escape' && current.escape) current.escape();
});

addEventListener('hashchange', show);
addEventListener('snap:refresh', () => { if (['library', 'trash', 'new'].includes(current.name)) paint(false); else nav(); });
themeButton();
nav();
snap();
connect();
