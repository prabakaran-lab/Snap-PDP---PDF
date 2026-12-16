const sharp = require('sharp');
const { Raster } = require('./raster');

// Puts logos and icons into the PDF as shapes, and photos as the site's own files, instead of a picture of the screen.
// Like the text, each one is first compared with the original page. Whatever covers it, such as a badge, is laid back on top.

const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const n = v => +v.toFixed(3);
const uri = (type, buf) => `data:${type};base64,${buf.toString('base64')}`;

const GRAPHICS_CSS = '.g{position:absolute;overflow:hidden}.g img{position:absolute;max-width:none;display:block}';

/** One photo or drawing, k times its size, cut to the part that shows. */
function draw(g, k, from, data) {
  const { clip: c, box: b } = g;
  const radius = g.radius.some(r => r[0] && r[1]) ? `border-radius:${g.radius.map(r => `${n(r[0] * k)}px`).join(' ')} / ${g.radius.map(r => `${n(r[1] * k)}px`).join(' ')};` : '';
  const pos = g.pos.replace(/(-?[\d.]+)px/g, (_, v) => `${n(v * k)}px`);
  return `<div class="g" style="left:${n(c.x * k)}px;top:${n((c.y - from) * k)}px;width:${n(c.w * k)}px;height:${n(c.h * k)}px;${radius}${g.opacity < 1 ? `opacity:${g.opacity};` : ''}"><img src="${data}" style="left:${n((b.x - c.x) * k)}px;top:${n((b.y - c.y) * k)}px;width:${n(b.w * k)}px;height:${n(b.h * k)}px;object-fit:${esc(g.fit)};object-position:${esc(pos)}"></div>`;
}

/** Gets the files the page already loaded, without asking the site again. */
async function files(page, list) {
  const client = await page.createCDPSession(), got = new Map();
  await client.send('Page.enable');
  const { frameTree } = await client.send('Page.getFrameTree');
  for (const src of new Set(list.filter(g => g.src).map(g => g.src))) {
    if (src.startsWith('data:')) {
      const m = /^data:([^,]*),(.*)$/s.exec(src);
      if (m) try { got.set(src, /;base64/i.test(m[1]) ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]))); } catch (e) { /* not readable: it stays a picture */ }
      continue;
    }
    const r = await client.send('Page.getResourceContent', { frameId: frameTree.frame.id, url: src.split('#')[0] }).catch(() => null);
    if (r && r.content) got.set(src, Buffer.from(r.content, r.base64Encoded ? 'base64' : 'utf8'));
  }
  await client.detach().catch(() => {});
  return got;
}

/** What a photo file is, with the facts needed to store it well. Null when it is moving or cannot be read. */
async function photo(file) {
  const m = await sharp(file, { limitInputPixels: false }).metadata();
  if ((m.pages || 1) > 1 && m.format !== 'heif') return null;
  const turned = (m.orientation || 1) >= 5;
  const opaque = !m.hasAlpha || (await sharp(file, { limitInputPixels: false }).stats()).isOpaque;
  return {
    file, w: turned ? m.height : m.width, h: turned ? m.width : m.height, opaque,
    // Such a file goes into the PDF exactly as the site made it.
    plain: m.format === 'jpeg' && (m.orientation || 1) === 1 && m.space === 'srgb' && !m.hasProfile && m.depth === 'uchar'
  };
}

/** The photo as it goes into the PDF. `q` says how large and how strongly compressed. */
async function photoData(p, shown, q) {
  const key = `${q.name}|${Math.round(shown)}`;
  p.made = p.made || new Map();
  if (!p.made.has(key)) {
    p.made.set(key, (async () => {
      const src = p.better || p, width = Math.min(src.w, q.photo, Math.max(1, Math.ceil(shown * q.dots)));
      const whole = width >= src.w * 0.98;
      let img = sharp(src.file, { limitInputPixels: false }).rotate().toColourspace('srgb');
      if (!whole) img = img.resize(width);
      if (!src.opaque) return uri('image/png', await img.png({ compressionLevel: 8, ...(q.jpeg < 80 ? { palette: true, quality: 85 } : {}) }).toBuffer());
      const jpeg = await img.flatten({ background: '#ffffff' }).jpeg({ quality: q.file || q.jpeg, chromaSubsampling: q.chroma, mozjpeg: true }).toBuffer();
      return uri('image/jpeg', src.plain && whole && src.file.length < jpeg.length * 1.15 ? src.file : jpeg);
    })());
  }
  return p.made.get(key);
}
const dataOf = (g, q) => (g.photo ? photoData(g.photo, shownWidth(g), q) : g.data);

/** How wide the whole photo is drawn, also when only part of it shows. */
function shownWidth(g) {
  const { w, h } = g.box, p = g.photo;
  if (g.fit === 'cover') return Math.max(w, h * p.w / p.h);
  if (g.fit === 'contain' || g.fit === 'scale-down') return Math.min(w, h * p.w / p.h);
  return g.fit === 'none' ? p.w : w;
}

async function prepare(page, list) {
  const got = await files(page, list), photos = new Map(), out = [];
  for (const g of list) {
    try {
      if (g.svg) g.data = uri('image/svg+xml', Buffer.from(g.svg));
      else {
        const file = got.get(g.src);
        if (!file) continue;
        if (g.kind === 'svg' || /^\s*(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg/s.test(file.subarray(0, 600).toString())) { g.kind = 'svg'; g.data = uri('image/svg+xml', file); }
        else {
          if (g.box.w < 60) continue; // the picture already holds every dot of a small one
          if (!photos.has(g.src)) photos.set(g.src, await photo(file));
          g.photo = photos.get(g.src);
          if (!g.photo) continue;
        }
      }
      out.push(g);
    } catch (e) { /* stays a picture */ }
  }
  return out;
}

const raw = (buf, alpha) => {
  const s = sharp(buf, { limitInputPixels: false });
  return (alpha ? s.ensureAlpha() : s.flatten({ background: '#ffffff' }).removeAlpha()).raw().toBuffer();
};
const CELL = 8;

/**
 * Compares, then builds the picture without the graphics that are drawn for real.
 * `art` is the page without its real letters, `empty` the page without letters and graphics.
 * Returns the picture, the graphics to draw, and the patches that go over them.
 */
async function separate(context, { list, art, empty, dpr, width, height, quality }) {
  const W = art.width, page = await context.newPage();
  await page.setViewport({ width, height: 900, deviceScaleFactor: dpr });
  const html = await Promise.all(list.map(async g => draw(g, 1, 0, await dataOf(g, quality))));
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>*{margin:0}body{position:relative;width:${width}px;height:${height}px;overflow:hidden;background:transparent}${GRAPHICS_CSS}</style><body>${html.join('')}`, { waitUntil: 'load', timeout: 60000 });
  await page.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))));

  const area = (g, t) => ({
    x0: Math.max(0, Math.floor(g.clip.x * dpr)), x1: Math.min(W, Math.ceil((g.clip.x + g.clip.w) * dpr)),
    y0: Math.max(0, Math.floor(g.clip.y * dpr) - t.y), y1: Math.min(t.h, Math.ceil((g.clip.y + g.clip.h) * dpr) - t.y)
  });
  const within = (t, some) => some.map(g => [g, area(g, t)]).filter(([, a]) => a.y1 > a.y0 && a.x1 > a.x0);
  const shoot = async t => raw(Buffer.from(await page.screenshot({ type: 'png', optimizeForSpeed: true, omitBackground: true, captureBeyondViewport: true, clip: { x: 0, y: t.y / dpr, width, height: t.h / dpr } })), true);
  /** Calls back for every small square: how far off it is, and how much is there to see. */
  const cells = (a, A, under, T, fn) => {
    for (let cy = a.y0; cy < a.y1; cy += CELL) for (let cx = a.x0; cx < a.x1; cx += CELL) {
      const ey = Math.min(a.y1, cy + CELL), ex = Math.min(a.x1, cx + CELL);
      let wrong = 0, ink = 0;
      for (let y = cy; y < ey; y++) for (let x = cx; x < ex; x++) {
        const i = y * W + x, al = T[i * 4 + 3] / 255;
        for (let c = 0; c < 3; c++) {
          const u = under[i * 3 + c], o = A[i * 3 + c];
          wrong += Math.abs(u + (T[i * 4 + c] - u) * al - o);
          ink += Math.abs(o - u);
        }
      }
      fn(wrong, ink, (ey - cy) * (ex - cx) * 3, cx, cy, ex, ey);
    }
  };

  const score = new Map(list.map(g => [g, { wrong: 0, ink: 0, bad: 0, all: 0 }]));
  for (const [i, t] of art.tiles.entries()) {
    const here = within(t, list);
    if (!here.length) continue;
    const T = await shoot(t), [A, E] = await Promise.all([raw(t.buf), raw(empty.tiles[i].buf)]);
    for (const [g, a] of here) {
      const s = score.get(g);
      cells(a, A, E, T, (wrong, ink, size) => { s.wrong += wrong; s.ink += ink; s.all++; if (wrong / size > 10) s.bad++; });
    }
  }
  for (const g of list) {
    const s = score.get(g);
    g.off = g.kind === 'svg' ? (s.ink ? s.wrong / s.ink : 1) : s.bad / s.all;
    g.real = s.ink > 0 && g.off < (g.kind === 'svg' ? 0.3 : 0.35);
  }
  await page.evaluate(keep => document.querySelectorAll('.g').forEach((e, i) => { if (!keep[i]) e.style.display = 'none'; }), list.map(g => g.real));

  const kept = list.filter(g => g.real), tiles = [], patches = [];
  for (const [i, t] of art.tiles.entries()) {
    const here = within(t, kept);
    if (!here.length) { tiles.push(t); continue; }
    const T = await shoot(t), [A, E] = await Promise.all([raw(t.buf), raw(empty.tiles[i].buf)]);
    const out = Buffer.from(A);
    for (const [, a] of here) for (let y = a.y0; y < a.y1; y++) E.copy(out, (y * W + a.x0) * 3, (y * W + a.x0) * 3, (y * W + a.x1) * 3);
    for (const [, a] of here) {
      const spots = [];
      cells(a, A, out, T, (wrong, ink, size, ...spot) => { if (wrong / size > 8) spots.push(spot); });
      if (!spots.length) continue;
      const x0 = Math.min(...spots.map(s => s[0])), y0 = Math.min(...spots.map(s => s[1])), x1 = Math.max(...spots.map(s => s[2])), y1 = Math.max(...spots.map(s => s[3]));
      const w = x1 - x0, h = y1 - y0, p = Buffer.alloc(w * h * 4);
      for (const [sx, sy, ex, ey] of spots) for (let y = sy; y < ey; y++) for (let x = sx; x < ex; x++) {
        const from = (y * W + x) * 3, to = ((y - y0) * w + x - x0) * 4;
        p[to] = A[from]; p[to + 1] = A[from + 1]; p[to + 2] = A[from + 2]; p[to + 3] = 255;
      }
      patches.push({ x: x0 / dpr, y: (t.y + y0) / dpr, w: w / dpr, h: h / dpr, dpr, buf: await sharp(p, { raw: { width: w, height: h, channels: 4 }, limitInputPixels: false }).png({ compressionLevel: 2 }).toBuffer() });
    }
    tiles.push({ y: t.y, h: t.h, buf: await sharp(out, { raw: { width: W, height: t.h, channels: 3 }, limitInputPixels: false }).png({ compressionLevel: 1 }).toBuffer() });
  }
  await page.close();
  return { art: new Raster(W, tiles), graphics: kept, patches };
}

async function patchHtml(p, k, from, q) {
  let img = sharp(p.buf, { limitInputPixels: false });
  // Hard edges: the squares are either there or not, so nothing half see-through may appear at their rim.
  if (q.px < p.dpr) img = img.resize(Math.max(1, Math.round(p.w * q.px)), null, { kernel: 'nearest' });
  const data = uri('image/png', await img.png(q.jpeg < 80 ? { palette: true, quality: 80 } : { compressionLevel: 8 }).toBuffer());
  return `<img class="patch" src="${data}" style="left:${n(p.x * k)}px;top:${n((p.y - from) * k)}px;width:${n(p.w * k)}px;height:${n(p.h * k)}px">`;
}

module.exports = { draw, dataOf, photo, photoData, shownWidth, prepare, separate, patchHtml, GRAPHICS_CSS };
