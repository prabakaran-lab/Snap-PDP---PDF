const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { exec, execFile } = require('child_process');
const express = require('express');
const JSZip = require('jszip');
const sharp = require('sharp');
const jobs = require('./lib/jobs');
const store = require('./lib/store');
const passwords = require('./lib/passwords');
const { enhance, LEVELS } = require('./lib/enhance');
const sheet = require('./lib/sheet');
const read = require('./lib/read-product');
const { fromPage, fileAt } = require('./lib/read-page');
const { UserError } = require('./lib/errors');

// Only this computer can connect, unless network access is turned on on purpose.
const NETWORK = process.env.ALLOW_NETWORK === '1';
const FIRST_PORT = Number(process.env.PORT) || 3000;
const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  const host = (req.headers.host || '').replace(/:\d+$/, '');
  if (!NETWORK && !['localhost', '127.0.0.1'].includes(host)) return res.status(403).send('SnapPDF only accepts connections from this computer.');
  // Other websites open in the same browser must not be able to change anything here.
  const { origin } = req.headers;
  if (req.method !== 'GET' && origin && origin !== `http://${req.headers.host}`) return res.status(403).json({ error: 'This request came from another site.' });
  next();
});
app.use(express.json({ limit: '30mb' }));
// The browser asks each time whether a file changed, so the parts of the app are never from different versions.
const files = express.static(path.join(__dirname, 'public'), { setHeaders: res => res.set('Cache-Control', 'no-cache') });
app.use('/v2', files); // a new address, for browsers that still keep files from before this rule
app.use(files);

const bad = (res, message, status = 400) => { res.status(status).json({ error: message }); };
const route = fn => (req, res) => Promise.resolve(fn(req, res)).catch(err => {
  console.error('[SnapPDF]', err);
  if (!res.headersSent) bad(res, 'Something went wrong. Try again.', 500);
});
/** Finds the PDF in the address, or answers 404 and returns undefined. */
const item = (req, res) => {
  const m = store.get(req.params.id);
  if (!m) bad(res, 'That PDF is no longer here.', 404);
  return m;
};
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const oneOf = (v, list) => (list.includes(v) ? v : list[0]);

function cleanUrl(input) {
  let s = str(input, 4000);
  if (!s) return null;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !(u.hostname.includes('.') || u.hostname === 'localhost')) return null;
    return u.href;
  } catch (e) { return null; }
}
function cleanImage(dataUrl) {
  const m = /^data:image\/(?:png|jpe?g|webp);base64,/.exec(typeof dataUrl === 'string' ? dataUrl.slice(0, 40) : '');
  return m ? Buffer.from(dataUrl.slice(m[0].length), 'base64') : null;
}
function cleanOptions(o) {
  o = o || {};
  return {
    layout: oneOf(o.layout, ['long', 'pages']), a4: o.a4 === true,
    width: Math.min(1920, Math.max(320, parseInt(o.width, 10) || 1280)),
    paper: oneOf(o.paper, ['A4', 'Letter', 'A3']),
    landscape: o.landscape === true,
    margins: oneOf(o.margins, ['normal', 'compact', 'none']),
    // PDFs from before the size choice only know "email".
    quality: o.quality ? oneOf(o.quality, ['best', 'ultra', 'balanced', 'small']) : o.email ? 'small' : 'best',
    maxMB: o.maxMB > 0 ? Math.min(100, Math.max(0.2, Math.round(o.maxMB * 10) / 10)) || 0 : 0,
    openHidden: o.openHidden !== false, phoneToo: o.phoneToo === true, aiPhotos: o.aiPhotos === true, patient: o.patient === true,
    cover: o.cover === true, client: str(o.client, 120), folder: str(o.folder, 60) || undefined, title: str(o.title, 200),
    level: LEVELS.includes(o.level) ? o.level : '',
    hide: Array.isArray(o.hide) ? o.hide.filter(s => typeof s === 'string' && s.length < 2000).slice(0, 100) : [],
    content: sheet.cleanContent(o.content) || undefined,
    storePassword: str(o.storePassword, 200) || undefined
  };
}

// ── Making PDFs ─────────────────────────────────────
app.post('/api/jobs', route((req, res) => {
  const { urls, compare, image, name, series, contents, options: raw } = req.body || {};
  const options = cleanOptions(raw);
  if (image) {
    const buf = cleanImage(image);
    if (!buf) return bad(res, 'Use a PNG, JPG or WEBP image.');
    // The picture can be the layout for the data of several products.
    const rows = Array.isArray(contents) ? contents.slice(0, 50).map(c => sheet.cleanContent(c) || undefined) : [options.content], batch = rows.length > 1 ? crypto.randomUUID() : undefined;
    return res.json({ batch, jobs: rows.map(content => jobs.view(jobs.add('image', { image: buf, label: (content && content.title) || str(name, 200) || 'Image', batch, series, options: { ...options, content } }))) });
  }
  const list = (Array.isArray(urls) ? urls : []).slice(0, 50).map(cleanUrl);
  if (!list.length || list.includes(null)) return bad(res, 'Check the link. It should look like https://shop.com/product');
  if (compare) {
    if (list.length !== 2) return bad(res, 'Add both links: the before page and the after page.');
    return res.json({ jobs: [jobs.view(jobs.add('compare', { urls: list, label: store.siteOf(list[1]), series, options }))] });
  }
  const batch = list.length > 1 ? crypto.randomUUID() : undefined;
  res.json({ batch, jobs: list.map((url, i) => {
    // Each link of a batch can have its own row of the sheet.
    const o = { ...options, ...(Array.isArray(contents) ? { content: sheet.cleanContent(contents[i]) || undefined } : {}) };
    return jobs.view(jobs.add('webpage', { url, label: (o.content && o.content.title) || store.siteOf(url), batch, series, options: o }));
  }) });
}));
app.get('/api/jobs/:id/shot', (req, res) => {
  const job = jobs.jobs.get(req.params.id);
  if (!job || !job.shot) return res.status(404).end();
  res.type('jpeg').send(Buffer.from(job.shot));
});
app.post('/api/jobs/:id/cancel', (req, res) => { jobs.cancel(req.params.id); res.json({ ok: true }); });
app.post('/api/jobs/:id/skip', (req, res) => {
  const job = jobs.jobs.get(req.params.id);
  if (job) { job.skipWait = true; job.slow = false; job.touch(); }
  res.json({ ok: true });
});

app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  const onJob = j => send('job', j);
  send('hello', { jobs: jobs.list() });
  jobs.events.on('job', onJob);
  const beat = setInterval(() => res.write(': still here\n\n'), 20000);
  req.on('close', () => { clearInterval(beat); jobs.events.off('job', onJob); });
});

app.post('/api/enhance', route(async (req, res) => {
  const buf = cleanImage(req.body.image);
  if (!buf) return bad(res, 'Use a PNG, JPG or WEBP image.');
  let out;
  try { out = await enhance(buf, req.body.level); } catch (e) { return bad(res, "This image couldn't be read. Save it as PNG or JPG and try again."); }
  const preview = await sharp(out.buffer).flatten({ background: '#fff' }).resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  res.json({ image: `data:image/jpeg;base64,${preview.toString('base64')}`, from: [out.fromWidth, out.fromHeight], to: [out.width, out.height] });
}));

// ── Product data from a sheet, a picture, a PDF or another page ──
const upload = express.raw({ type: () => true, limit: '60mb' });
/** Reads one file. `read` is set when the words were recognised in a picture, and `plain` when it is only a photo. */
async function readFile(buf, name) {
  if (read.isPdf(buf)) { const r = await read.fromPdf(buf, name); return { products: [r.product], kind: 'pdf', read: r.read }; }
  if (await read.isPicture(buf)) { const r = await read.fromImage(buf, name); return r.plain ? { products: [], kind: 'image', plain: true } : { products: [r.product], kind: 'image', read: true }; }
  const products = await sheet.readSheet(buf, name);
  for (const p of products) {
    const photos = await Promise.all(p.images.map(async i => { const got = i.buf && await sheet.keepImage(i.buf); return i.buf ? got && { name: i.name, url: '', ...got } : i; }));
    p.images = photos.filter(Boolean);
  }
  return { products, kind: 'sheet' };
}
const refuse = (res, e) => { if (!(e instanceof UserError)) throw e; res.status(400).json({ error: e.message, code: e.code }); };
/** The address of the page a screenshot shows, when its file name tells. */
async function pageOf(name) {
  const used = store.list().flatMap(p => [p.url, ...(p.urls || [])]).filter(Boolean).map(u => { try { return new URL(u).host; } catch (e) { return ''; } });
  return read.pageOf(name, [...new Set([...await passwords.hosts(), ...used])].filter(Boolean)) || undefined;
}
app.get('/api/page-of', route(async (req, res) => res.json({ url: await pageOf(str(req.query.name, 300)) })));
app.post('/api/sheet', upload, route(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return bad(res, 'This file is empty.');
  const name = str(req.query.name, 300) || 'this file';
  try {
    const got = await readFile(req.body, name);
    if (got.kind === 'image' && got.products.length) got.page = await pageOf(name);
    res.json(got);
  } catch (e) { refuse(res, e); }
}));
/** Reads the product of another page. Leaving the request stops the work. */
app.post('/api/sheet/link', route(async (req, res) => {
  const url = cleanUrl(req.body && req.body.url);
  if (!url) return bad(res, "That isn't a page link. It should look like shop.com/product");
  const last = new URL(url).pathname.split('/').pop(), direct = /\.(pdf|png|jpe?g|webp)$/i.test(last);
  let context = null, gone = false;
  const stop = () => { gone = true; if (context) context.close().catch(() => {}); }, limit = setTimeout(stop, 180000);
  res.on('close', () => { if (!res.writableEnded) stop(); });
  try {
    const file = direct && await fileAt(url);
    if (file) return res.json(await readFile(file, decodeURIComponent(last)));
    context = await (await jobs.getBrowser()).createBrowserContext();
    if (gone) return;
    const { product } = await fromPage(context, url, { storePassword: str(req.body.password, 200) || undefined });
    res.json({ products: [product], kind: 'link' });
  } catch (e) {
    if (gone) { if (!res.headersSent && !res.destroyed) bad(res, 'This page took too long to read. Try again, or use a screenshot or PDF of it.'); return; }
    const again = e.code === 'NOT_A_PAGE' && await fileAt(url);
    if (again) { try { return res.json(await readFile(again, last || 'this file')); } catch (x) { return refuse(res, x); } }
    refuse(res, e);
  } finally { clearTimeout(limit); if (context) context.close().catch(() => {}); }
}));
/** A photo for the sheet: the file itself, or the link it can be loaded from. */
app.post('/api/sheet/image', upload, route(async (req, res) => {
  const link = str(req.query.link, 2000);
  const got = link ? /^https?:\/\//i.test(link) && await sheet.fetchImage(link) : Buffer.isBuffer(req.body) && await sheet.keepImage(req.body);
  if (!got) return bad(res, "This photo couldn't be loaded.");
  res.json(got);
}));
app.get('/api/sheet/image/:id', route(async (req, res) => {
  const buf = sheet.image(req.params.id);
  if (!buf) return res.status(404).end();
  const small = await sharp(buf, { limitInputPixels: false }).rotate().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 84 }).toBuffer();
  res.set('Cache-Control', 'max-age=86400').type('jpeg').send(small);
}));

// ── Library ─────────────────────────────────────────
app.get('/api/pdfs', (req, res) => res.json(store.list()));
app.patch('/api/pdfs/:id', (req, res) => {
  const m = item(req, res);
  if (!m) return;
  const title = str(req.body.title, 200);
  if (!title) return bad(res, 'Type a name for this PDF.');
  res.json(store.save({ ...m, title, renamed: true }));
});
app.delete('/api/pdfs/:id', (req, res) => {
  const m = item(req, res);
  if (!m) return;
  const gone = store.save({ ...m, deletedAt: new Date().toISOString() });
  store.settle(gone);
  res.json(gone);
});
app.post('/api/pdfs/:id/restore', (req, res) => {
  const m = item(req, res);
  if (!m) return;
  const { deletedAt, ...rest } = m;
  const back = store.save(rest);
  store.settle(back);
  res.json(back);
});
app.delete('/api/trash', (req, res) => { store.purge(true); res.json({ ok: true }); });

const fileName = m => `${(m.renamed && m.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim()) || m.id}.pdf`;
app.get('/api/pdfs/:id/file', (req, res) => {
  const m = item(req, res);
  if (!m) return;
  if (req.query.download) return res.download(store.pdfPath(m.id), fileName(m));
  res.type('pdf').sendFile(store.pdfPath(m.id));
});
const PARTS = { thumb: '~thumb.jpg', map: '~map.jpg', boxes: '~boxes.json', source: '~source' };
app.get('/api/pdfs/:id/:part', (req, res) => {
  const m = item(req, res);
  if (!m) return;
  const page = /^page(\d+)$/.exec(req.params.part);
  const suffix = page ? `~p${page[1]}.jpg` : PARTS[req.params.part];
  if (!suffix || !fs.existsSync(store.workPath(m.id, suffix))) return res.status(404).end();
  if (suffix === '~source') res.type('application/octet-stream');
  res.sendFile(store.workPath(m.id, suffix));
});
app.post('/api/zip', route(async (req, res) => {
  const list = (Array.isArray(req.body.ids) ? req.body.ids : []).map(store.get).filter(Boolean);
  if (!list.length) return bad(res, 'Select at least one PDF.');
  const zip = new JSZip(), used = new Set();
  for (const m of list) {
    let name = fileName(m);
    for (let n = 2; used.has(name.toLowerCase()); n++) name = fileName(m).replace(/\.pdf$/, ` (${n}).pdf`);
    used.add(name.toLowerCase());
    zip.file(name, fs.createReadStream(store.pdfPath(m.id)));
  }
  res.attachment(`SnapPDF_${list.length}_PDFs.zip`);
  zip.generateNodeStream({ streamFiles: true, compression: 'STORE' }).pipe(res);
}));

// ── Clients ─────────────────────────────────────────
const busy = (res, e) => { if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e; bad(res, 'A PDF of this client is open in another program. Close it there, then try again.', 409); };
/** Finds the client in the address, or answers 404. */
const clientOf = (req, res) => store.client(req.params.name) || (bad(res, 'That client is no longer here.', 404), '');
app.post('/api/clients', (req, res) => {
  const name = store.addClient(str(req.body.name, 200));
  if (!name) return bad(res, 'Type the name of the client.');
  res.json({ name, clients: store.clients() });
});
app.patch('/api/clients/:name', route((req, res) => {
  const old = clientOf(req, res);
  if (!old) return;
  try {
    const name = store.renameClient(old, str(req.body.name, 200));
    if (!name) return bad(res, str(req.body.name, 200) ? 'You already have a client with this name.' : 'Type the name of the client.');
    res.json({ name, clients: store.clients() });
  } catch (e) { busy(res, e); }
}));
app.delete('/api/clients/:name', route((req, res) => {
  const name = clientOf(req, res);
  if (!name) return;
  try { store.dropClient(name); res.json({ clients: store.clients() }); } catch (e) { busy(res, e); }
}));
/** Shows the folder of a client in the file manager of this computer. */
app.post('/api/clients/:name/open', (req, res) => {
  const name = clientOf(req, res);
  if (!name) return;
  const dir = store.clientDir(name);
  fs.mkdirSync(dir, { recursive: true });
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return bad(res, 'This works only on the computer that runs SnapPDF.');
  execFile({ win32: 'explorer.exe', darwin: 'open' }[process.platform] || 'xdg-open', [dir], () => {});
  res.json({ ok: true });
});
/** Moves PDFs to a client, or away from one when the name is empty. */
app.post('/api/move', route((req, res) => {
  const list = (Array.isArray(req.body.ids) ? req.body.ids : []).map(store.get).filter(Boolean), asked = str(req.body.client, 60), name = store.client(asked);
  if (!list.length) return bad(res, 'Select at least one PDF.');
  if (asked && !name) return bad(res, 'That client is no longer here.', 404);
  const moved = [];
  let stuck = 0;
  for (const m of list) { try { moved.push(store.setClient(m.id, name)); } catch (e) { if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e; stuck++; } }
  if (!moved.length) return bad(res, 'This PDF is open in another program. Close it there, then try again.', 409);
  res.json({ pdfs: moved, stuck });
}));

app.post('/api/jobs/:id/password', (req, res) => {
  const password = str((req.body || {}).password, 200);
  if (!password) return bad(res, 'Enter the store password.');
  if (!jobs.unlock(req.params.id, password)) return bad(res, 'This job is no longer here. Start it again from New PDF.', 404);
  res.json({ ok: true });
});

// ── Brand and remembered sites ──────────────────────
app.get('/api/settings', route(async (req, res) => res.json({ brand: store.brand(), sites: store.sites(), clients: store.clients(), stores: await passwords.hosts() })));
app.delete('/api/stores/:host', route(async (req, res) => {
  await passwords.forget(req.params.host);
  res.json(await passwords.hosts());
}));
app.put('/api/brand', (req, res) => {
  const { company, color, logo } = req.body || {};
  if (logo && (!cleanImage(logo) || logo.length > 3e6)) return bad(res, 'Use a PNG, JPG or WEBP logo under 2 MB.');
  store.saveBrand({ company: str(company, 120), color: /^#[\da-f]{6}$/i.test(color) ? color : '#0A6B4E', logo: logo || '' });
  res.json(store.brand());
});
app.put('/api/sites/:site', (req, res) => {
  const { site } = req.params;
  if (!/^[a-z\d][\w.-]*$/i.test(site)) return bad(res, 'Unknown site.');
  store.saveSite(site, cleanOptions({ hide: req.body.hide }).hide);
  res.json(store.sites());
});

app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return bad(res, 'That file is too large. Use an image under 15 MB, or a sheet or PDF under 60 MB.', 413);
  if (err instanceof SyntaxError) return bad(res, 'The request could not be read.');
  next(err);
});

function listen(port, triesLeft) {
  const server = NETWORK ? app.listen(port) : app.listen(port, '127.0.0.1');
  server.on('listening', () => {
    const url = `http://localhost:${port}`;
    console.log(`SnapPDF is running at ${url}`);
    if (process.argv.includes('--open')) exec(process.platform === 'win32' ? `start "" ${url}` : `open ${url}`);
    jobs.warm();
    store.backfill();
  });
  server.on('error', err => {
    if (err.code === 'EADDRINUSE' && triesLeft > 0) {
      console.log(`Port ${port} is used by another app. Trying ${port + 1}.`);
      listen(port + 1, triesLeft - 1);
    } else {
      console.error(`SnapPDF could not start: ${err.message}`);
      process.exit(1);
    }
  });
}
store.load();
listen(FIRST_PORT, process.env.PORT ? 0 : 20);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => jobs.close().finally(() => process.exit(0)));
