const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const sharp = require('sharp');
const { PDFDocument, PDFName, PDFRawStream } = require('pdf-lib');

const ROOT = path.join(__dirname, '..');
const EXPORTS = process.env.SNAPPDF_EXPORTS || path.join(ROOT, 'exports');
const DATA = process.env.SNAPPDF_DATA || path.join(ROOT, 'data');
const WORK = path.join(DATA, 'work');
for (const d of [EXPORTS, DATA, WORK]) fs.mkdirSync(d, { recursive: true });

const TRASH_DAYS = 7;
const items = new Map();

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } };
const writeJson = (file, value) => {
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2));
  fs.renameSync(file + '.tmp', file);
};
const siteOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

// PDFs made by the previous version have less information saved with them.
function normalise(m) {
  if (m.kind) return m;
  const image = Boolean(m.options && m.options.conversionMode === 'image');
  return {
    id: m.id, title: m.title || m.id, kind: image ? 'image' : 'webpage',
    url: image ? '' : m.url, site: image ? '' : siteOf(m.url),
    createdAt: m.createdAt, size: m.size, pages: null, previews: 0, checks: null, options: {}, series: m.id
  };
}

const rootPath = id => path.join(EXPORTS, `${id}.pdf`);
const clientDir = name => path.join(EXPORTS, name);
/** A PDF of a client is in the folder of that client. One that could not be moved is still found in the main folder. */
const pathOf = m => { const own = m && m.client && path.join(clientDir(m.client), `${m.id}.pdf`); return own && fs.existsSync(own) ? own : rootPath(m.id); };
const pdfPath = id => pathOf(items.get(id) || { id });
const metaPath = id => path.join(EXPORTS, `${id}.json`);
const workPath = (id, suffix) => path.join(WORK, `${id}${suffix}`);

function load() {
  for (const file of fs.readdirSync(EXPORTS).filter(f => f.endsWith('.json'))) {
    const m = readJson(path.join(EXPORTS, file));
    if (m && m.id && file === `${m.id}.json` && fs.existsSync(pathOf(m))) items.set(m.id, normalise(m));
  }
  purge();
}

/** Deletes trashed PDFs for good: the expired ones, or all of them. */
function purge(everything = false) {
  for (const m of [...items.values()]) {
    if (m.deletedAt && (everything || Date.now() - Date.parse(m.deletedAt) > TRASH_DAYS * 864e5)) remove(m.id);
  }
}
function remove(id) {
  for (const f of [pdfPath(id), metaPath(id)]) fs.rmSync(f, { force: true });
  for (const f of fs.readdirSync(WORK)) if (f.startsWith(id + '~')) fs.rmSync(path.join(WORK, f), { force: true });
  items.delete(id);
}

const save = m => { writeJson(metaPath(m.id), m); items.set(m.id, m); return m; };
const get = id => items.get(id);

// ── Clients: one folder each ──
const CLIENTS = path.join(DATA, 'clients.json');
const clients = () => readJson(CLIENTS, []);
const saveClients = list => writeJson(CLIENTS, list.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })));
/** The name as it is saved, or '' when there is no such client. */
const client = name => clients().find(c => c.toLowerCase() === String(name || '').toLowerCase()) || '';
/** A name that Windows also accepts as a folder. */
const clientName = text => {
  const name = String(text || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/^[. ]+|[. ]+$/g, '');
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name) ? `${name} client` : name;
};
function addClient(text) {
  const name = clientName(text);
  if (!name) return '';
  if (!client(name)) saveClients([...clients(), name]);
  fs.mkdirSync(clientDir(client(name)), { recursive: true });
  return client(name);
}
/** Puts a PDF in the folder of a client, or back in the main folder. Throws when another program has the file open. */
function setClient(id, name) {
  const m = items.get(id), from = pathOf(m), to = name ? path.join(clientDir(name), `${id}.pdf`) : rootPath(id);
  if (name) fs.mkdirSync(clientDir(name), { recursive: true });
  if (from !== to) fs.renameSync(from, to);
  const { client: was, ...rest } = m;
  return save(name ? { ...rest, client: name } : rest);
}
/** Renames a client and its folder. */
function renameClient(old, text) {
  const name = clientName(text), same = client(name);
  if (!name || (same && same !== old)) return '';
  if (name === old) return old;
  if (fs.existsSync(clientDir(old))) fs.renameSync(clientDir(old), clientDir(name)); else fs.mkdirSync(clientDir(name), { recursive: true });
  saveClients([...clients().filter(c => c !== old), name]);
  for (const m of [...items.values()]) if (m.client === old) save({ ...m, client: name });
  return name;
}
/** Takes a client off the list. Its PDFs go back to the main folder, and nothing is deleted. */
function dropClient(name) {
  for (const m of [...items.values()]) if (m.client === name) setClient(m.id, '');
  saveClients(clients().filter(c => c !== name));
  try { fs.rmdirSync(clientDir(name)); } catch (e) { /* someone keeps other files in it */ }
}
/** Moves a PDF out of the client's folder while it is in the Trash, and back in after that. */
function settle(m) {
  if (!m.client) return;
  const own = path.join(clientDir(m.client), `${m.id}.pdf`), from = pathOf(m), to = m.deletedAt ? rootPath(m.id) : own;
  try { fs.mkdirSync(clientDir(m.client), { recursive: true }); if (from !== to) fs.renameSync(from, to); } catch (e) { /* open in another program: it stays where it is */ }
}
const list = () => { purge(); return [...items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); };

const slug = (s, n) => String(s).normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').toLowerCase().slice(0, n).replace(/-+$/, '');

/** Readable and unique: shopinstruments_motor-circuit-breaker_2026-12-15 */
function makeId({ site, title, url, kind }) {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const host = slug(String(site || '').replace(/\.myshopify\.com$/, '').replace(/\.(com|net|org|in|io|co)(\.\w{2})?$/, '').replace(/\./g, '-'), 30);
  let name = slug(title, 60);
  if (!name && url) { try { name = slug(decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'home'), 60); } catch (e) { /* keep the fallback */ } }
  const base = [host, kind === 'compare' ? 'before-after' : '', name || kind, date].filter(Boolean).join('_');
  let id = base;
  for (let n = 2; items.has(id) || fs.existsSync(rootPath(id)); n++) id = `${base}_${n}`;
  return id;
}

async function saveThumb(id, picture) {
  const img = sharp(picture, { limitInputPixels: false });
  const { width, height } = await img.metadata();
  await img.extract({ left: 0, top: 0, width, height: Math.min(height, Math.round(width * 5)) })
    .resize(480).flatten({ background: '#fff' }).jpeg({ quality: 74 }).toFile(workPath(id, '~thumb.jpg'));
}

/** Makes a thumbnail for an older PDF from the largest picture inside it. */
async function backfillThumb(m) {
  if (fs.existsSync(workPath(m.id, '~thumb.jpg')) && m.pages) return;
  const doc = await PDFDocument.load(fs.readFileSync(pdfPath(m.id)));
  let best = null;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || String(obj.dict.get(PDFName.of('Subtype'))) !== '/Image') continue;
    const num = k => Number(String(doc.context.lookup(obj.dict.get(PDFName.of(k)))));
    const w = num('Width'), h = num('Height');
    if (!best || w * h > best.w * best.h) best = { obj, w, h };
  }
  if (best) {
    const filter = String(best.obj.dict.get(PDFName.of('Filter')));
    let img = null;
    if (filter.includes('DCTDecode')) img = sharp(Buffer.from(best.obj.contents), { limitInputPixels: false });
    else if (filter.includes('FlateDecode')) {
      const raw = zlib.inflateSync(best.obj.contents), channels = raw.length / (best.w * best.h);
      if (channels === 3 || channels === 1) img = sharp(raw, { raw: { width: best.w, height: best.h, channels }, limitInputPixels: false });
    }
    if (img) await saveThumb(m.id, await img.png({ compressionLevel: 1 }).toBuffer());
  }
  const now = items.get(m.id);
  if (now) save({ ...now, pages: doc.getPageCount() });
}
async function backfill() {
  for (const m of [...items.values()]) if (!m.previews) await backfillThumb(m).catch(e => console.warn(`No thumbnail for ${m.id}: ${e.message}`));
}

const BRAND = path.join(DATA, 'brand.json'), SITES = path.join(DATA, 'sites.json');
const brand = () => ({ company: '', color: '#0A6B4E', logo: '', ...readJson(BRAND, {}) });
const saveBrand = b => writeJson(BRAND, b);
const sites = () => readJson(SITES, {});
function saveSite(site, hide) {
  const all = sites();
  if (hide.length) all[site] = { hide }; else delete all[site];
  writeJson(SITES, all);
}

module.exports = { clients, client, clientDir, addClient, setClient, renameClient, dropClient, settle, load, backfill, purge, save, get, list, makeId, siteOf, saveThumb, brand, saveBrand, sites, saveSite, pdfPath, workPath };
