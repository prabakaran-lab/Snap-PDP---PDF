import { api, toast, readFile } from './util.js';

export const S = { pdfs: [], jobs: new Map(), brand: null, sites: {}, clients: [], last: null, ready: false };
export const go = hash => { if (location.hash === hash) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; };
/** Redraws the screen if it shows a list of PDFs. */
export const refresh = () => dispatchEvent(new Event('snap:refresh'));

const read = (box, key) => { try { return JSON.parse(box.getItem(key)) || {}; } catch (e) { return {}; } };
const DEFAULTS = {
  preset: 'client', a4: true, width: 1280, paper: 'A4', landscape: false, margins: 'normal', scale: 1,
  quality: 'ultra', level: 'strong', maxMB: 0, openHidden: true, phoneToo: false, aiPhotos: false, cover: false, client: '', folder: ''
};
// Choices from before they moved to Settings start again from the defaults, except the ones that belong to the person.
const old = read(localStorage, 'snappdf-prefs'), { client = '', folder = '', aiPhotos = false } = old;
export const prefs = { ...DEFAULTS, ...(old.a4 === undefined ? { client, folder, aiPhotos } : old) };
export const savePrefs = () => localStorage.setItem('snappdf-prefs', JSON.stringify(prefs));
export const resetPrefs = () => { Object.assign(prefs, DEFAULTS, { client: prefs.client, folder: prefs.folder }); savePrefs(); };

// What the user is putting together. Links survive a refresh; an image is too large to keep.
const BLANK = { links: '', compare: false, second: '', series: null, seriesTitle: '', title: '', hide: [], image: null, sheet: null };
export const draft = { ...BLANK, ...read(sessionStorage, 'snappdf-draft') };
export const saveDraft = () => { const { image, sheet, ...rest } = draft; sessionStorage.setItem('snappdf-draft', JSON.stringify(rest)); };
export const resetDraft = (values = {}) => { Object.assign(draft, BLANK, { hide: [] }, values); saveDraft(); };

/** The product data a PDF was made with, ready to be changed. */
export function sheetFrom(options, kind) {
  const c = options && options.content;
  if (!c) return null;
  const product = { part: '', brand: '', price: '', title: '', url: '', lastCrumb: '', description: '', crumbs: [], features: [], applications: [], specs: [], docs: [], images: [], ...structuredClone(c) };
  return { name: 'Product data of this PDF', products: [product], kind: c.whole ? 'link' : 'sheet', again: true, at: 0, chosen: true, off: [], before: kind === 'compare', rows: {} };
}

export const live = () => S.pdfs.filter(p => !p.deletedAt);
export const trashed = () => S.pdfs.filter(p => p.deletedAt);
export const byId = id => S.pdfs.find(p => p.id === id);
export const versions = p => live().filter(x => x.series === p.series);
/** The newest version of each PDF. */
export const latest = () => { const seen = new Set(); return live().filter(p => !seen.has(p.series) && seen.add(p.series)); };
export const isReady = p => !p.checks || p.checks.every(c => c.ok);
export const activeJobs = () => [...S.jobs.values()].filter(j => j.status === 'queued' || j.status === 'running');

export const pdfUrl = (id, rest = '') => `/api/pdfs/${encodeURIComponent(id)}${rest}`;
export async function loadPdfs() { S.pdfs = await api('GET', '/api/pdfs'); }
export const put = p => { const i = S.pdfs.findIndex(x => x.id === p.id); if (i < 0) S.pdfs.unshift(p); else S.pdfs[i] = p; };

/** Starts work and opens the screen that shows it. */
export async function start(body) {
  const { jobs, batch } = await api('POST', '/api/jobs', body);
  for (const j of jobs) if (!S.jobs.has(j.id)) S.jobs.set(j.id, j);
  go(batch ? `#/batch/${batch}` : `#/job/${jobs[0].id}`);
}

/** Makes a PDF again as a new version, with some settings changed. */
export async function redo(p, changes = {}) {
  const options = { ...p.options, ...changes };
  try {
    if (p.kind === 'image') {
      const raw = await readFile(await (await fetch(pdfUrl(p.id, '/source'))).blob());
      await start({ image: raw.replace(/^data:[^;,]*/, 'data:image/png'), name: p.label, series: p.id, options });
    } else if (p.kind === 'compare') await start({ urls: p.urls, compare: true, series: p.id, options });
    else await start({ urls: [p.url], series: p.id, options });
  } catch (e) { toast(e.message); }
}

export async function remove(ids) {
  try { for (const id of ids) put(await api('DELETE', pdfUrl(id))); } catch (e) { refresh(); return toast(e.message); }
  refresh();
  toast(ids.length === 1 ? 'PDF moved to Trash' : `${ids.length} PDFs moved to Trash`, {
    label: 'Undo',
    run: async () => {
      try { for (const id of ids) put(await api('POST', pdfUrl(id, '/restore'))); } catch (e) { toast(e.message); }
      refresh();
    }
  });
}
