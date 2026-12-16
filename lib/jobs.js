const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const puppeteer = require('puppeteer');
const sharp = require('sharp');
const { UserError } = require('./errors');
const { capture, MAX_HEIGHT } = require('./capture');
const { enhance } = require('./enhance');
const { Raster } = require('./raster');
const build = require('./build');
const store = require('./store');
const { layoutPage } = require('./layout-picture');

const RUN_AT_ONCE = 2;
const SLOW_AFTER = 9000;
const JOB_LIMIT = 6 * 60000;
const LONG_LIMIT = 15 * 60000; // Ultra and AI photos need more time

const STEPS = {
  webpage: [['open', 'Opening page'], ['images', 'Loading images'], ['sections', 'Opening hidden sections'], ['clean', 'Cleaning popups'], ['data', 'Adding your product data'], ['shoot', 'Capturing page'], ['ai', 'Enlarging small photos'], ['pdf', 'Making PDF'], ['check', 'Checking']],
  compare: [['before', 'Capturing the before page'], ['after', 'Capturing the after page'], ['pdf', 'Making PDF'], ['check', 'Checking']],
  picture: [['read', 'Reading the layout in your picture'], ['data', 'Adding your product data'], ['shoot', 'Capturing page'], ['ai', 'Enlarging small photos'], ['pdf', 'Making PDF'], ['check', 'Checking']],
  image: [['enhance', 'Sharpening image'], ['pdf', 'Making PDF'], ['check', 'Checking']]
};

const jobs = new Map();
const events = new EventEmitter();
events.setMaxListeners(0);

let browser = null;
function getBrowser() {
  if (!browser) {
    browser = puppeteer.launch({ headless: true, protocolTimeout: 180000, args: ['--font-render-hinting=none', '--disable-gpu'] });
    browser.then(b => b.on('disconnected', () => { browser = null; }), () => { browser = null; });
  }
  return browser;
}

/** The part of a job the screen needs. */
const view = j => ({
  id: j.id, batch: j.batch, kind: j.kind, label: j.label, url: j.url, urls: j.urls, series: j.series, options: { ...j.options, storePassword: undefined },
  status: j.status, step: j.step, note: j.note, progress: j.progress, steps: j.steps, shot: j.shotVersion || 0, slow: j.slow,
  createdAt: j.createdAt, elapsed: j.startedAt ? (j.endedAt || Date.now()) - j.startedAt : 0, error: j.error, result: j.result
});
const list = () => [...jobs.values()].map(view);

function add(kind, { url, urls, image, label, batch, series, options }) {
  const job = {
    id: crypto.randomUUID(), kind, url, urls, image, label, batch, series, options, status: 'queued',
    steps: STEPS[kind === 'image' && options.content ? 'picture' : kind].filter(([key]) => (key !== 'enhance' || options.level) && (key !== 'ai' || options.aiPhotos) && (key !== 'data' || options.content) && (key !== 'sections' || options.openHidden))
      .map(([key, name]) => ({ key, name })),
    createdAt: Date.now(), touch() { events.emit('job', view(job)); }
  };
  jobs.set(job.id, job);
  // Finished jobs only matter after a refresh. Their PDFs live in the Library.
  for (const j of [...jobs.values()].slice(0, -200)) if (j.endedAt) jobs.delete(j.id);
  job.touch();
  next();
  return job;
}

function next() {
  const running = [...jobs.values()].filter(j => j.status === 'running').length;
  [...jobs.values()].filter(j => j.status === 'queued').slice(0, Math.max(0, RUN_AT_ONCE - running)).forEach(run);
}

/** Runs a job that stopped for a store password again, in its old place. */
function requeue(job, storePassword) {
  job.options.storePassword = storePassword;
  job.unlocked = Boolean(storePassword);
  Object.assign(job, { status: 'queued', error: null, step: null, note: '', progress: null, slow: false, startedAt: null, endedAt: null });
  job.touch();
}
function unlock(id, password) {
  const job = jobs.get(id);
  if (!job || job.status !== 'failed' || job.error.code !== 'PASSWORD') return false;
  requeue(job, password);
  next();
  return true;
}
/** One password is enough for a whole batch: the other links of that store carry on by themselves. */
function unlockBatch(done) {
  const host = u => new URL(u).host;
  for (const j of jobs.values()) {
    if (j.batch === done.batch && j.status === 'failed' && j.error.code === 'PASSWORD' && host(j.url) === host(done.url)) requeue(j);
  }
}

function cancel(id) {
  const job = jobs.get(id);
  if (!job || job.endedAt) return;
  job.cancelled = true;
  if (job.status === 'queued') finish(job, 'cancelled');
  else if (job.context) job.context.close().catch(() => {});
}

function finish(job, status) {
  job.status = status;
  job.endedAt = Date.now();
  job.image = null;
  job.options.storePassword = undefined;
  job.touch();
}

async function run(job) {
  job.status = 'running';
  job.startedAt = Date.now();
  job.touch();
  let stepStart = Date.now();
  const report = (step, progress = null, note = '') => {
    if (job.cancelled) throw new Error('cancelled');
    if (step !== job.step || note !== job.note) { stepStart = Date.now(); job.skipWait = false; job.slow = false; }
    Object.assign(job, { step, progress, note });
    job.touch();
  };
  const ticker = setInterval(() => {
    const waiting = ['open', 'images', 'before', 'after'].includes(job.step);
    if (waiting && !job.slow && !job.skipWait && Date.now() - stepStart > SLOW_AFTER) { job.slow = true; job.touch(); }
  }, 1000);
  const limit = setTimeout(() => { job.timedOut = true; if (job.context) job.context.close().catch(() => {}); }, job.options.quality === 'ultra' || job.options.aiPhotos ? LONG_LIMIT : JOB_LIMIT);

  try {
    job.context = await (await getBrowser()).createBrowserContext();
    if (job.cancelled) throw new Error('cancelled');
    job.result = await make(job, report);
    finish(job, 'done');
    if (job.batch && job.unlocked) unlockBatch(job);
  } catch (err) {
    if (job.cancelled) finish(job, 'cancelled');
    else if (!job.timedOut && !job.again && /\bclosed\b|disconnected|crashed/i.test(err.message)) {
      // The browser went away, for example because the computer slept. One more try.
      job.again = true;
      requeue(job, job.options.storePassword);
    } else {
      if (job.timedOut) err = new UserError('TIMEOUT', 'This page took too long to finish. Try again, or capture a shorter page.');
      if (!(err instanceof UserError)) console.error('[SnapPDF]', err);
      job.error = err instanceof UserError ? { code: err.code, message: err.message }
        : { code: 'FAILED', message: "The PDF couldn't be made. Try again. If it keeps failing, take a screenshot of the page and drop it here." };
      finish(job, 'failed');
    }
  } finally {
    clearInterval(ticker);
    clearTimeout(limit);
    if (job.context) await job.context.close().catch(() => {});
    job.context = null;
    next();
  }
}

async function imageSource(job, report) {
  const { level } = job.options;
  let buffer, width, height;
  try {
    if (level) {
      report('enhance');
      ({ buffer, width, height } = await enhance(job.image, level));
    } else {
      const { data, info } = await sharp(job.image).rotate().png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
      buffer = data;
      ({ width, height } = info);
    }
  } catch (e) {
    if (job.cancelled) throw e;
    throw new UserError('BAD_IMAGE', "This image couldn't be read. Save it as PNG or JPG and try again.");
  }
  const dpr = width / 1280;
  return {
    raster: new Raster(width, [{ y: 0, h: height, buf: buffer }]), dpr, width: 1280, height: height / dpr,
 title: job.label
  };
}

/** A picture gives the layout, and the product data goes into it. */
async function pictureSource(job, report) {
  report('read');
  const { html, width } = await layoutPage(job.image, job.options.content), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snappdf-')), file = path.join(dir, 'page.html');
  try {
    fs.writeFileSync(file, html);
    const known = STEPS.picture.map(s => s[0]);
    return await capture(job.context, pathToFileURL(file).href, { ...job.options, width, hide: [], openHidden: false, picture: true }, job, (step, ...rest) => report(known.includes(step) ? step : 'data', ...(known.includes(step) ? rest : [])));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const px = n => `${Math.round(n).toLocaleString('en')}px`;

/** Looks for the problems a client would notice. */
async function checks(job, sources) {
  const out = [], o = job.options;
  const add = (ok, good, bad, fix) => out.push(ok ? { ok, text: good } : { ok, text: bad, ...(fix ? { fix } : {}) });
  const wait = { label: 'Wait longer and redo', options: { patient: true } };
  const web = sources.filter(s => s.found);
  const from = web.map(s => s.found.data).find(Boolean);
  if (from) {
    const p = from.placed, n = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;
    const parts = [p.title && 'title', p.crumbs && 'breadcrumbs', p.images && n(p.images, 'photo'), p.description && 'description', p.features && n(p.features, 'feature'), p.applications && n(p.applications, 'application'),
      p.specs && n(p.specs, 'specification'), p.docs && n(p.docs, 'attachment'), p.part && 'part number', p.brand && 'brand', p.price && 'price'].filter(Boolean);
    add(parts.length > 0, `From your product data: ${parts.join(', ')}${p.specsKept ? `. ${n(p.specsKept, 'other specification')} kept` : ''}`, from.elsewhere ? 'Your product data was not used, because the site opened a different page' : 'Nothing from your product data fitted this page. Use the link of a product page');
    if (parts.length && from.missed.includes('price')) {
      from.missed = from.missed.filter(m => m !== 'price');
      out.push({ ok: true, text: `This site shows no price, so yours (${o.content.price}) was left out`, fix: { label: 'Add it under the title', options: { content: { ...o.content, showPrice: true } } } });
    }
    if (parts.length && from.missed.length) add(false, '', `This page has no place for: ${[...new Set(from.missed)].join(', ')}`);
    const whole = o.content.whole, names = list => list.join(', ');
    if (parts.length && from.gone.length) add(false, '', `Left out, because your product data doesn't have it: ${names(from.gone)}. To add it, choose Edit, then Check and edit`);
    if (parts.length && p.title && from.kept.length) add(!whole, `Not in your product data, so kept from the page: ${names(from.kept)}`, `Still from the old page: ${names(from.kept)}. To change it, choose Edit, then Check and edit`);
    if (p.more) add(false, '', `This page has room for one photo. ${n(p.more, 'more photo')} in your product data not shown`);
    if (from.upper) add(true, 'Only the category was in your product data. The breadcrumbs above it are from the page');
    if (from.named) add(false, '', `${n(from.named, 'photo')} in your product data ${from.named === 1 ? 'is' : 'are'} only a file name. Add the photo files to use them`);
    if (from.lost) add(false, '', `${n(from.lost, 'photo')} of your product data didn't load`);
  }
  if (web.length) {
    const moved = web.find(s => s.found.elsewhere);
    if (moved) add(false, '', `The site opened a different page: ${decodeURI(new URL(moved.found.elsewhere).pathname).slice(0, 80)}. The product may be gone.`);
    const sum = f => web.reduce((n, s) => n + f(s.found), 0);
    const broken = sum(f => f.broken), overlays = sum(f => f.overlays), removed = sum(f => f.removed);
    const opened = sum(f => f.sections.opened), closed = sum(f => f.sections.closed);
    add(!broken, 'All images loaded', `${broken} ${broken === 1 ? 'image' : 'images'} didn't load`, o.patient ? null : wait);
    add(!overlays, removed ? `${removed} ${removed === 1 ? 'popup or banner' : 'popups and banners'} removed` : 'No popups in the way', 'Something may be covering the page', job.kind === 'webpage' ? { label: 'Choose what to hide', action: 'hide' } : null);
    add(!closed, opened ? `${opened} hidden ${opened === 1 ? 'section' : 'sections'} opened` : 'No closed sections', `${closed} ${closed === 1 ? 'section is' : 'sections are'} still closed`, o.openHidden ? null : { label: 'Open and redo', options: { openHidden: true } });
  }
  const photos = web.map(s => s.found.photos).filter(Boolean), total = f => photos.reduce((n, p) => n + p[f], 0);
  if (total('all')) {
    const small = total('small'), better = total('better'), least = Math.min(...photos.map(p => p.least));
    if (better) add(true, `${better} ${better === 1 ? 'photo' : 'photos'} enlarged with AI. Check small print on labels`);
    add(!small, better ? 'Photos are sharp' : 'Photos are sharp on the site too', `${small} ${small === 1 ? 'photo is' : 'photos are'} small on the site${Number.isFinite(least) ? `, only ${least}px wide` : ''}`, o.aiPhotos ? null : { label: 'Enlarge with AI', options: { aiPhotos: true } });
  }
  let blank = 0;
  for (const s of sources) blank = Math.max(blank, await s.raster.longestBlank() / s.dpr);
  add(blank < 1100, 'No large empty areas', `Empty area about ${px(blank)} tall`, web.length && !o.patient ? wait : null);
  add(!web.some(s => s.fullHeight > MAX_HEIGHT), 'Nothing cut off', `Page is longer than ${px(MAX_HEIGHT)}, so the end is missing`);
  return out;
}

/** Parts hidden for this PDF plus the ones remembered for the site. */
function hideFor(url, extra = []) {
  const saved = store.sites()[store.siteOf(url)];
  return [...new Set([...(saved ? saved.hide : []), ...extra])];
}

async function make(job, report) {
  const o = job.options, ctx = job.context;
  const image = job.image;
  let sources, sheets, diff = null;

  if (job.kind === 'image') {
    sources = [await (o.content ? pictureSource : imageSource)(job, report)];
  } else if (job.kind === 'compare') {
    sources = [];
    for (const [i, step] of ['before', 'after'].entries()) {
      sources.push(await capture(ctx, job.urls[i], { ...o, content: i ? o.content : null, hide: hideFor(job.urls[i]) }, job,
        (inner, p) => report(step, inner === 'shoot' ? p : null, STEPS.webpage.find(s => s[0] === inner)[1])));
    }
  } else {
    const hide = hideFor(job.url, o.hide);
    sources = [await capture(ctx, job.url, { ...o, hide }, job, report)];
    if (o.phoneToo && o.width > 480) {
      sources.push(await capture(ctx, job.url, { ...o, width: 390, hide }, job, (s, p) => report(s, p, 'Phone version')));
    }
  }

  report('pdf', 0);
  const title = o.title || sources[job.kind === 'compare' ? 1 : 0].title;
  if (job.kind === 'compare') diff = build.difference(sources[0].facts, sources[1].facts);
  const site = job.kind === 'image' ? '' : store.siteOf(job.url || job.urls[1]);
  const makePdf = async q => {
    sheets = [];
    if (job.kind === 'compare') sheets = await build.compareSheets(sources[0], { ...sources[1], title }, diff, q);
    else for (const s of sources) sheets.push(...(await (o.layout === 'pages' ? build.paperSheets(s, o, q) : build.longSheets(s, q))).map(x => ({ ...x, from: s })));
    if (job.kind === 'webpage') {
      if (sources[1]) { const at = sheets.findIndex(s => s.from === sources[1]); if (at > 0) sheets[at].marks.unshift({ t: 'Phone version', y: 0 }); }
    }
    if (o.cover) {
      const { w, h } = sheets[0];
      const size = o.layout === 'pages' && job.kind !== 'compare' ? { w, h } : { w, h: Math.round(w * 0.64) };
      sheets.unshift(build.coverSheet(size, { title, client: o.client, site }, store.brand()));
    }
    return build.render(ctx, sheets, title, p => report('pdf', p), sources.map(s => s.fontCss || '').join('\n'), q, o.a4 && o.layout === 'long' ? build.paperSize({ paper: 'A4' }).w : 0);
  };
  // With a size limit, the best version that fits is kept.
  let made;
  for (const level of o.maxMB ? ['best', 'balanced', 'small', 'tiny'] : [o.quality]) {
    made = await makePdf(build.QUALITY[level]);
    if (!o.maxMB || made.pdf.length <= o.maxMB * 1048576) break;
  }
  const { pdf, previews, pages } = made;

  report('check');
  const found = await checks(job, sources);
  if (o.maxMB) {
    const ok = pdf.length <= o.maxMB * 1048576;
    found.push({ ok, text: ok ? `Under ${o.maxMB} MB` : `Could not get under ${o.maxMB} MB. This is the smallest possible` });
  }
  if (job.cancelled) throw new Error('cancelled');

  const id = store.makeId({ site, title, url: job.url, kind: job.kind });
  fs.writeFileSync(store.pdfPath(id), pdf);
  previews.forEach((p, i) => fs.writeFileSync(store.workPath(id, `~p${i}.jpg`), p));
  await store.saveThumb(id, previews[o.cover && previews.length > 1 ? 1 : 0]);
  let map = null;
  if (job.kind === 'webpage') {
    const s = sources[0], rows = Math.min(s.height, 20000);
    await (await s.raster.scaled(900, rows * s.dpr)).jpeg({ quality: 70 }).toFile(store.workPath(id, '~map.jpg'));
    map = { w: s.width, h: rows };
    fs.writeFileSync(store.workPath(id, '~boxes.json'), JSON.stringify(s.boxes.filter(b => b.y < rows)));
  }
  if (image) fs.writeFileSync(store.workPath(id, '~source'), image);

  const { storePassword, folder, ...options } = o;
  const parent = job.series && store.get(job.series);
  const saved = store.save({
    id, title, kind: job.kind, url: job.url || '', urls: job.urls || null, site, createdAt: new Date().toISOString(),
    size: pdf.length, pages, previews: previews.length, sheets: sheets.slice(0, previews.length).map(s => [s.w, s.h]),
    options, checks: found, difference: diff, map, label: job.label, series: parent ? parent.series : id
  });
  // A new version stays with the client of the earlier one.
  const client = store.client(parent ? parent.client : folder);
  if (client) { try { store.setClient(saved.id, client); } catch (e) { store.save({ ...saved, client }); console.warn(`[SnapPDF] Kept in the main folder: ${e.message}`); } }
  return id;
}

/** Starts Chrome early so the first PDF does not wait for it. */
const warm = () => { getBrowser().catch(e => console.error(`Chrome could not start: ${e.message}`)); };

async function close() { if (browser) await (await browser).close().catch(() => {}); }

module.exports = { getBrowser, add, cancel, unlock, list, view, jobs, events, warm, close };
