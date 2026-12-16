const crypto = require('crypto');
const sharp = require('sharp');
const { UserError } = require('./errors');
const { Raster } = require('./raster');
const inPage = require('./page-scripts');
const passwords = require('./passwords');
const realText = require('./real-text');
const graphics = require('./graphics');
const { upscale } = require('./upscale');
const sheet = require('./sheet');
const { applyData, dataLost } = require('./apply-data');
const { QUALITY } = require('./build');

const MAX_HEIGHT = 72000; // CSS px. Anything taller is cut, and the check says so.
// Device pixels per CSS px for pictures: 4 is about 384 dpi. Taller pages use less, so they stay quick to make and open.
const SHARP = 4;
const sharpFor = (height, ultra) => (ultra ? (height <= 30000 ? 4 : 3) : height <= 9000 ? 4 : height <= 18000 ? 3 : 2);
// All photos of one page together may take this long to enlarge.
const AI_TIME = 150000;
let captures = 0;
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Mobile Safari/537.36';
const PASSWORD_FIELD = 'form[action*="/password"] input[type="password"]';

const delay = ms => new Promise(r => setTimeout(r, ms));

/** Resolves when the promise does, the time is up, or the user says "use what's loaded". */
function settle(promise, ms, job) {
  return new Promise(resolve => {
    const timer = setInterval(() => { if (job.skipWait || Date.now() > end) done(); }, 150);
    const end = Date.now() + ms;
    const done = () => { clearInterval(timer); resolve(); };
    promise.then(done, done);
  });
}

/**
 * Opens the page. A busy site can refuse some of its own files when many are asked for at once, and then parts of the
 * page stay empty. After a pause the page is loaded again, and the files that did arrive come from the browser's memory.
 */
async function open(page, url, opts, job) {
  let refused = 0, wait = 0;
  const count = r => {
    if (![429, 503].includes(r.status()) || !['script', 'stylesheet', 'xhr', 'fetch', 'document'].includes(r.request().resourceType()) || new URL(r.url()).host !== new URL(url).host) return;
    refused++;
    wait = Math.max(wait, Math.min(20, +r.headers()['retry-after'] || 0));
  };
  page.on('response', count);
  try {
    for (let again = 1; ; again++) {
      refused = 0;
      try { await openOnce(page, url, opts, job); } catch (e) { if (!refused || e.code !== 'BLOCKED' || again > 2 || job.cancelled) throw e; }
      if (!refused || again > 2 || job.skipWait) return;
      await settle(delay(Math.max(wait, again * 5) * 1000), 25000, job);
    }
  } finally { page.off('response', count); }
}
async function openOnce(page, url, opts, job) {
  let response;
  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  } catch (err) {
    if (job.cancelled) throw err;
    if (/ERR_NAME_NOT_RESOLVED|ERR_ADDRESS|ERR_CONNECTION_REFUSED/.test(err.message)) {
      throw new UserError('NOT_FOUND', "We couldn't find that page. Check the link for typing mistakes.");
    }
    if (/ERR_INTERNET_DISCONNECTED/.test(err.message)) {
      throw new UserError('OFFLINE', 'This computer is offline. Connect to the internet and try again.');
    }
    if (/ERR_CERT|ERR_SSL/.test(err.message)) {
      throw new UserError('UNSAFE', "This site's security certificate isn't valid, so the page wasn't opened.");
    }
    if (/timeout/i.test(err.message)) {
      throw new UserError('TIMEOUT', 'This page took too long to open. Try again, or check the link in your browser.');
    }
    if (/ERR_ABORTED/.test(err.message)) {
      throw new UserError('NOT_A_PAGE', 'That link downloads a file instead of opening a page. Use the link of the page itself.');
    }
    throw new UserError('OPEN_FAILED', "This page didn't open. Check that the link works in your browser, then try again.");
  }
  await settle(page.waitForNetworkIdle({ idleTime: 800, concurrency: 2, timeout: 0 }), opts.patient ? 45000 : 12000, job);

  if (await page.$(PASSWORD_FIELD)) {
    const host = new URL(page.url()).host;
    const password = opts.storePassword || await passwords.get(host);
    if (!password) throw new UserError('PASSWORD', 'This store needs a password. Enter it to continue.');
    // Password forms are often inside a closed popup, so fill and submit directly.
    const [answered] = await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).then(() => true, () => false),
      page.$eval(PASSWORD_FIELD, (el, value) => { el.value = value; el.form.submit(); }, password)
    ]);
    // A slow store says nothing about the password, so the saved one is kept.
    if (!answered) throw new UserError('TIMEOUT', 'The store took too long to open. Try again.');
    if (await page.$(PASSWORD_FIELD)) {
      if (opts.storePassword) throw new UserError('PASSWORD', "That password didn't work. Check it and try again.");
      await passwords.forget(host);
      throw new UserError('PASSWORD', 'The saved password no longer works. Enter the new one.');
    }
    await passwords.set(host, password);
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await settle(page.waitForNetworkIdle({ idleTime: 800, concurrency: 2, timeout: 0 }), 20000, job);
  }

  const status = response ? response.status() : 200;
  const title = await page.title().catch(() => '');
  if (status === 404 || status === 410) {
    throw new UserError('NOT_FOUND', "That page doesn't exist on the site any more. Check the link, or search for the product on the site.");
  }
  if ([401, 403, 429, 503].includes(status) || /^(just a moment|attention required|access denied)/i.test(title)) {
    throw new UserError('BLOCKED', 'This site blocked the capture. Take a screenshot and drop it here instead.');
  }
  if (status >= 500) {
    throw new UserError('SITE_ERROR', 'The site itself is having a problem right now. Try again in a few minutes.');
  }
}

/**
 * Captures one webpage. `report(step, progress)` drives the live progress view.
 */
async function capture(context, url, opts, job, report) {
  const page = await context.newPage();
  page.on('dialog', d => d.dismiss().catch(() => {}));
  const ultra = opts.quality === 'ultra';
  const most = ultra || opts.quality === 'best' || opts.maxMB ? SHARP : 2;
  let dpr = most;
  const phone = opts.width <= 480;
  await page.setViewport({ width: opts.width, height: phone ? 844 : 900, deviceScaleFactor: dpr, isMobile: phone, hasTouch: phone });
  await page.setUserAgent(phone ? PHONE_UA : DESKTOP_UA);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'light' }]);

  const VIEW = phone ? 844 : 900;
  /**
   * A picture of rows y .. y+h, at most one window tall. The page is scrolled there, like a visitor would. Asking
   * Chrome for parts outside the window makes the window 2 pixels wide for a moment, which breaks some layouts.
   */
  const shoot = async (y, h, format) => {
    const top = await page.evaluate(inPage.scrollToRow, y);
    await delay(40);
    const buf = Buffer.from(await page.screenshot({ ...format, captureBeyondViewport: false }));
    const { width, height: rows } = await sharp(buf).metadata(), from = Math.round((y - top) * dpr), want = Math.round(h * dpr);
    if (!from && want === rows) return buf;
    const have = Math.max(1, Math.min(want, rows - from)), top0 = Math.min(from, rows - have);
    const cut = sharp(buf, { limitInputPixels: false }).extract({ left: 0, top: top0, width, height: have });
    // A page can end between two dots, and then its last row or two are missing. They repeat the row above.
    return (have < want ? cut.extend({ bottom: want - have, extendWith: 'copy' }) : cut).png({ compressionLevel: 1 }).toBuffer();
  };
  const preview = async full => {
    try {
      const h = full ? await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 5000)) : VIEW;
      const w = Math.min(900, opts.width), k = w / opts.width, parts = [];
      for (let y = 0; y < h; y += VIEW) {
        const top = Math.round(y * k), rows = Math.round(Math.min(h, y + VIEW) * k) - top;
        if (rows < 1) break;
        parts.push({ input: await sharp(await shoot(y, Math.min(VIEW, h - y), { type: 'jpeg', quality: 70 })).resize(w, rows, { fit: 'fill' }).toBuffer(), left: 0, top });
      }
      await page.evaluate(inPage.scrollToRow, 0);
      job.shot = await sharp({ create: { width: w, height: Math.round(h * k), channels: 3, background: '#ffffff' } }).composite(parts).jpeg({ quality: 70 }).toBuffer();
      job.shotVersion = (job.shotVersion || 0) + 1;
      job.touch();
    } catch (e) { /* the preview is a nicety; the capture goes on without it */ }
  };

  await page.evaluateOnNewDocument(inPage.prepare);
  const fontFiles = new Map();
  page.on('response', r => {
    if (r.request().resourceType() !== 'font' || !r.ok()) return;
    const before = fontFiles.get(r.url());
    fontFiles.set(r.url(), Promise.resolve(before).then(b => b || r.buffer().catch(() => null)));
  });

  // The sheet's photos are put in as files, so the page's own rules about pictures don't matter.
  let data = null, pictures = null, applied = null;
  if (opts.content) {
    report('open', null, 'Loading the photos of your product');
    pictures = await sheet.imagesFor(opts.content);
    data = { ...opts.content, images: pictures.files.slice(0, 16).map(f => `data:${sheet.typeOf(f)};base64,${f.toString('base64')}`) };
    await page.setBypassCSP(true);
  }
  const fill = async () => {
    applied = await page.evaluate(applyData, data);
    await settle(page.evaluate(inPage.waitForImages, 8000), 9000, job);
  };
  report('open');
  await open(page, url, opts, job);
  // Sites without a phone layout would be cut at the right edge. Reflow them at this width instead.
  if (phone && await page.evaluate(() => document.documentElement.clientWidth) > opts.width + 2) {
    await page.setViewport({ width: opts.width, height: 844, deviceScaleFactor: dpr });
    await delay(500);
  }
  await page.addStyleTag({ content: '*{content-visibility:visible!important}*,*::before,*::after{transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important}' }).catch(() => {});
  await preview(false);

  report('images', 0);
  let scrolling = true;
  const scrolled = page.evaluate(inPage.scrollThrough, opts.patient ? 500 : 130).finally(() => { scrolling = false; });
  const watch = (async () => {
    while (scrolling && !job.cancelled) {
      await delay(400);
      const p = await page.evaluate(() => window.__snapScroll || 0).catch(() => 0);
      if (scrolling) report('images', p);
    }
  })();
  await settle(scrolled, 60000, job);
  await settle(page.evaluate(inPage.waitForImages, opts.patient ? 25000 : 8000), 26000, job);
  scrolling = false;
  await watch;

  report('sections');
  const before = page.url();
  let sections = await page.evaluate(inPage.hiddenSections, !!opts.openHidden).catch(() => ({ opened: 0, closed: 0 }));
  if (page.url().split('#')[0] !== before.split('#')[0]) { // a site script navigated away: start again without clicking
    await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(inPage.scrollThrough, 130);
    sections = await page.evaluate(inPage.hiddenSections, false);
  }
  if (sections.opened) await settle(page.evaluate(inPage.waitForImages, 6000), 7000, job);

  report('clean');
  const removed = await page.evaluate(inPage.cleanPage);
  const hidden = opts.hide && opts.hide.length ? await page.evaluate(inPage.hideSelectors, opts.hide) : 0;
  if (data) {
    report('data');
    const now = page.url();
    if (wentElsewhere(url, now) && !/\/products?\//i.test(new URL(now).pathname)) { data = null; applied = { placed: {}, missed: [], kept: [], gone: [], elsewhere: true }; }
    else await fill();
  }
  const sharper = await page.evaluate(inPage.sharpenImages, ultra ? 6 : dpr, opts.patient ? 25000 : 12000).catch(() => 0);
  await delay(300);
  const overlays = await page.evaluate(inPage.countOverlays);
  await preview(true);

  report('shoot', 0);
  const best = Math.min(most, sharpFor(await page.evaluate(() => document.documentElement.scrollHeight), ultra));
  if (dpr > best) {
    dpr = best;
    await page.setViewport({ ...page.viewport(), deviceScaleFactor: dpr });
    await delay(500);
  }
  // Once more from top to bottom, for the parts that only load when they are seen at their final place. Then the page's
  // timers are stopped, so nothing moves between the pictures.
  await settle(page.evaluate(inPage.scrollThrough, 60), 20000, job);
  await delay(700);
  await settle(page.evaluate(inPage.waitForImages, 8000), 9000, job);
  // Chat and reward buttons often arrive late.
  const late = await page.evaluate(inPage.cleanPage).catch(() => 0);
  if (data && (await page.evaluate(dataLost)).length) {
    await fill();
    for (const part of await page.evaluate(dataLost)) { delete applied.placed[part]; applied.missed.push(part); }
  }
  await page.evaluate(inPage.freeze);
  let info, height, tiles, bare, empty, drawn;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const start = await page.evaluate(inPage.positions);
    info = await page.evaluate(inPage.readPage);
    height = Math.max(1, Math.min(info.height, MAX_HEIGHT));
    drawn = await page.evaluate(inPage.readGraphics).catch(() => []);
    tiles = []; bare = []; empty = [];
    const passes = drawn.length ? [tiles, bare, empty] : [tiles, bare];
    for (const [n, list] of passes.entries()) {
      if (n) { await page.evaluate(n === 1 ? inPage.hideLetters : inPage.hideGraphics); await delay(250); }
      for (let y = 0; y < height; y += VIEW) {
        const h = Math.min(VIEW, height - y);
        list.push({ y: Math.round(y * dpr), h: Math.round(h * dpr), buf: await shoot(y, h, { type: 'png', optimizeForSpeed: true }) });
        report('shoot', (n + (y + h) / height) / passes.length);
      }
    }
    await page.evaluate(inPage.scrollToRow, 0);
    const after = await page.evaluate(inPage.positions), same = after === start;
    if (same) break;
    await page.evaluate(inPage.bringLettersBack);
    await delay(500);
  }
  const finalUrl = page.url();
  const raster = new Raster(Math.round(opts.width * dpr), tiles);
  let art = null, fontCss = '';
  try {
    const fonts = await realText.pageFonts(page, fontFiles, `s${++captures}-`);
    for (const r of info.text) if (r.f) r.f = { ...r.f, family: fonts.rename(r.f.family) };
    fontCss = fonts.css();
    art = await realText.separate(context, { text: info.text, full: raster, bare: new Raster(raster.width, bare), dpr, width: opts.width, height, fontCss });
  } catch (e) {
    if (job.cancelled) throw e;
    console.warn('[SnapPDF] Text kept as a picture:', e.message);
    for (const r of info.text) r.real = false;
  }
  let shapes = null, photos = null;
  try {
    if (drawn.length) {
      const list = await graphics.prepare(page, drawn);
      shapes = await graphics.separate(context, { list, art: art || raster, empty: new Raster(raster.width, empty), dpr, width: opts.width, height, quality: QUALITY.best });
      art = shapes.art;
    }
  } catch (e) {
    if (job.cancelled) throw e;
    console.warn('[SnapPDF] Logos and photos kept as a picture:', e.message);
  }
  await page.close();
  if (shapes) photos = await improve(shapes.graphics, opts, job, report);

  return {
    raster, art, fontCss,
    graphics: shapes ? shapes.graphics : [], patches: shapes ? shapes.patches : [], keep: info.keep, outline: info.outline,
    dpr, width: opts.width, height, fullHeight: info.height,
    title: info.heading || info.title || finalUrl, finalUrl,
    text: info.text, boxes: info.boxes, facts: info.facts,
    found: { elsewhere: wentElsewhere(url, finalUrl) ? finalUrl : '', broken: info.broken, removed: removed + late, hidden, sharper, photos, data: applied && { ...applied, lost: pictures.lost, named: pictures.named, upper: !opts.content.crumbs.length && applied.placed.crumbs > 3 }, overlays, sections }
  };
}

const hash = buf => crypto.createHash('sha1').update(buf).digest('hex');

/** Counts the photos that are too small for how large they are shown, and enlarges them when asked. */
async function improve(list, opts, job, report) {
  const shown = new Map();
  for (const g of list) if (g.photo) shown.set(g.photo, Math.max(shown.get(g.photo) || 0, graphics.shownWidth(g)));
  // The same file can be on the page twice. It counts, and is enlarged, once.
  const known = new Map();
  for (const g of list) if (g.photo) { const id = hash(g.photo.file); if (known.has(id)) g.photo = known.get(id); else known.set(id, g.photo); }
  for (const p of [...shown.keys()]) { const one = known.get(hash(p.file)); if (one !== p) { shown.set(one, Math.max(shown.get(one), shown.get(p))); shown.delete(p); } }
  // The top and bottom of a layout that comes from a picture are pictures of text, not photos.
  const all = [...shown].filter(([, w]) => w >= 120 && !(opts.picture && w > opts.width * 0.98)), small = all.filter(([p, w]) => p.w < w * 1.2);
  const res = { all: all.length, small: small.length, least: Math.min(...small.map(([p]) => p.w)), better: 0 };
  if (!opts.aiPhotos) return res;
  const todo = all.filter(([p, w]) => p.w < w * 2 && p.w * p.h < 2.2e6).sort((a, b) => a[0].w / a[1] - b[0].w / b[1]);
  const until = Date.now() + AI_TIME;
  for (const [i, [p, w]] of todo.entries()) {
    report('ai', i / todo.length);
    if (Date.now() > until) break;
    try {
      const png = await upscale(p.file, { until, stopped: () => job.cancelled });
      if (!png) continue;
      const better = await graphics.photo(png);
      p.better = { ...better, opaque: p.opaque };
      p.made = null; // what was made from the small file
      res.better++;
      if (p.w < w * 1.2) res.small--;
    } catch (e) {
      if (job.cancelled) throw e;
      console.warn('[SnapPDF] A photo could not be enlarged:', e.message);
    }
  }
  return res;
}

/** True when a product link was sent somewhere else, such as a category page. */
function wentElsewhere(asked, got) {
  const last = u => { const p = new URL(u).pathname.split('/').filter(Boolean); return (p[p.length - 1] || '').toLowerCase().replace(/\.html?$/, ''); };
  return last(asked) !== '' && last(asked) !== last(got);
}

module.exports = { capture, open, settle, wentElsewhere, MAX_HEIGHT };
