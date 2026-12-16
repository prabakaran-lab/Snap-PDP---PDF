const { PDFDocument, PDFName, PDFHexString, PDFNumber } = require('pdf-lib');
const sharp = require('sharp');
const { Raster } = require('./raster');
const realText = require('./real-text');
const graphics = require('./graphics');
const { slim } = require('./slim');

// PDF readers stop at 14,400pt (19,200 CSS px) per page, so longer pages continue on another sheet.
const MAX_SHEET = 18000;
const STRIP = 1500;
const PAPER = { A4: [794, 1123], Letter: [816, 1056], A3: [1123, 1587] };
const MARGIN = { none: 0, compact: 24, normal: 48 };
const MAX_PREVIEWS = 40;

const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const inches = px => `${(px / 96).toFixed(4)}in`;

// How pictures are stored. `px` is the most picture dots per page px. Letters are real text and stay sharp in all of them.
// `photo` is the widest a photo file may be, `dots` how many of its dots go into one page px. More than 4 cannot be seen, even in print.
const QUALITY = {
  ultra: { jpeg: 97, chroma: '4:4:4', px: Infinity, png: 2, photo: 5000, dots: 6, alpha: 96 },
  best: { jpeg: 93, chroma: '4:4:4', px: Infinity, png: 1.6, photo: 3000, dots: 4, alpha: 90, file: 90 },
  balanced: { jpeg: 84, chroma: '4:4:4', px: 2, png: 1, photo: 2400, dots: 2, alpha: 84 },
  small: { jpeg: 66, chroma: '4:2:0', px: 1.25, png: 1, photo: 1400, dots: 1.25, alpha: 68 },
  tiny: { jpeg: 45, chroma: '4:2:0', px: 0.9, png: 1, photo: 900, dots: 0.9, alpha: 50 }
};
for (const name of Object.keys(QUALITY)) QUALITY[name].name = name;

async function encode(image, q, scale) {
  let img = image;
  if (scale < 0.99) {
    const { width } = await image.metadata();
    img = sharp(await image.png({ compressionLevel: 1 }).toBuffer(), { limitInputPixels: false }).resize(Math.round(width * scale));
  }
  const jpeg = await img.clone().jpeg({ quality: q.jpeg, chromaSubsampling: q.chroma, mozjpeg: true }).toBuffer();
  const png = await img.clone().png({ compressionLevel: 7 }).toBuffer();
  if (png.length < jpeg.length * q.png) return `data:image/png;base64,${png.toString('base64')}`;
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

/** PDF readers turn web and email addresses in the text into links by themselves, so those words are left out of the hidden text. */
const unlink = t => t.replace(/\S*(?:https?:|www\.|@)\S*/gi, m => '\u00A0'.repeat(m.length));

/**
 * One slice of a capture: the picture, with the page's letters drawn on top of it. Letters that had to stay
 * in the picture get a hidden copy underneath, so search still finds them. Nothing is clickable.
 */
async function slice(src, from, to, k, x, y, q) {
  const w = src.width * k, h = (to - from) * k;
  // Chrome is many times faster with several short pictures than with one very tall one.
  // Each strip runs 2 rows into the next, so no hairline can show between them.
  const starts = [];
  for (let y = from; y < to - 0.01; y += STRIP) starts.push(y);
  const imgs = (await Promise.all(starts.map(async top => {
    const rows = Math.min(STRIP + 2, to - top);
    const data = await encode(await (src.art || src.raster).region(top * src.dpr, rows * src.dpr), q, Math.min(1, q.px / src.dpr));
    return `<img src="${data}" style="top:${(top - from) * k}px;height:${rows * k}px">`;
  }))).join('');
  const rows = (src.text || []).filter(r => r.y + r.h / 2 >= from && r.y + r.h / 2 < to);
  const real = rows.filter(r => r.real).map(r => realText.letters(r, k, from)).join('');
  const text = rows.filter(r => !r.real).map(r =>
    `<span class="under" data-w="${(r.w * k).toFixed(1)}" style="left:${(r.x * k).toFixed(1)}px;top:${((r.y - from) * k).toFixed(1)}px;font-size:${(r.s * k).toFixed(1)}px;line-height:${(r.h * k).toFixed(1)}px">${esc(unlink(r.t))}</span>`).join('');
  const shows = a => a.y < to && a.y + a.h > from;
  const shapes = await Promise.all((src.graphics || []).filter(g => shows(g.clip)).map(async g => graphics.draw(g, k, from, await graphics.dataOf(g, q))));
  const patches = await Promise.all((src.patches || []).filter(shows).map(p => graphics.patchHtml(p, k, from, q)));
  return `<div class="slice" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">${text}${imgs}${shapes.join('')}${patches.join('')}${real}</div>`;
}

/** The headings inside one slice, with their place on the sheet. */
const marks = (src, from, to, k, top) => (src.outline || []).filter(o => o.y >= from && o.y < to).map(o => ({ t: o.t, y: top + (o.y - from) * k }));

/** The lowest place above `to` where a page can end without cutting a photo, a table row or a line. */
async function goodBreak(src, from, to, most) {
  const least = Math.max(from + 40, to - most), keep = (src.keep || []).filter(([a, b]) => b > least && a < to && b - a < most * 1.2);
  let y = to;
  for (let moved = true; moved && y > least;) {
    moved = false;
    for (const [a, b] of keep) if (a < y - 1 && b > y + 1) { y = a; moved = true; }
  }
  if (keep.length && y > least) {
    // Just above there is usually an empty row, which looks better than a cut right at the edge.
    const flat = (await src.raster.findBreak(y * src.dpr, Math.min(40, y - from - 1) * src.dpr)) / src.dpr;
    return keep.some(([a, b]) => a < flat - 1 && b > flat + 1) ? y : flat;
  }
  return (await src.raster.findBreak(to * src.dpr, most * src.dpr)) / src.dpr;
}

async function longSheets(src, q) {
  const sheets = [];
  for (let from = 0; from < src.height - 3;) {
    let to = Math.min(src.height, from + MAX_SHEET);
    if (to < src.height) to = await goodBreak(src, from, to, 900);
    sheets.push({ w: src.width, h: Math.max(8, Math.floor(to - from)), html: await slice(src, from, to, 1, 0, 0, q), marks: marks(src, from, to, 1, 0) });
    from = to;
  }
  return sheets;
}

function paperSize(opts) {
  const [w, h] = PAPER[opts.paper] || PAPER.A4;
  return opts.landscape ? { w: h, h: w } : { w, h };
}

async function paperSheets(src, opts, q) {
  const { w, h } = paperSize(opts);
  const m = MARGIN[opts.margins] ?? MARGIN.normal;
  const room = w - 2 * m;
  const k = Math.min(1, room / src.width);
  const x = m + (room - src.width * k) / 2;
  const step = (h - 2 * m) / k;
  const sheets = [];
  for (let from = 0; from < src.height - 3;) {
    let to = Math.min(src.height, from + step);
    if (to < src.height) to = await goodBreak(src, from, to, step * 0.5);
    sheets.push({ w, h, html: await slice(src, from, to, k, x, m, q), marks: marks(src, from, to, k, m) });
    from = to;
  }
  return sheets;
}

/** What the after page has that the before page did not. */
function difference(a, b) {
  const count = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
  const rows = [];
  const add = (from, to, one, many) => {
    if (from === to) return;
    rows.push({ up: to > from, text: to > from ? `${count(to - from, one, many)} added` : `${count(from - to, one, many)} fewer`, from, to });
  };
  add(a.images, b.images, 'image', 'images');
  add(a.specs.length, b.specs.length, 'specification', 'specifications');
  add(a.words, b.words, 'word', 'words');
  add(a.documents, b.documents, 'document', 'documents');
  add(a.videos, b.videos, 'video', 'videos');
  const old = new Set(a.specs.map(s => s.toLowerCase()));
  return { rows, newSpecs: b.specs.filter(s => !old.has(s.toLowerCase())).slice(0, 12) };
}

async function compareSheets(a, b, diff, q) {
  const pad = 48, gap = 40, col = 760, w = pad * 2 + col * 2 + gap;
  const k = col / a.width;
  const head = 190 + (diff.newSpecs.length ? 40 : 0);
  const total = Math.max(a.height, b.height);
  const sheets = [];
  for (let from = 0, first = true; from < total - 3; first = false) {
    const top = first ? head : 70;
    const to = Math.min(total, from + (MAX_SHEET - top - pad) / k);
    let html = '';
    if (first) {
      const list = diff.rows.map(r => `<li class="${r.up ? 'up' : ''}">${esc(r.text)}</li>`).join('') || '<li>No change in images, specifications or text</li>';
      html += `<div class="cmp"><h1>${esc(b.title)}</h1><ul>${list}</ul>${diff.newSpecs.length ? `<p>New specifications: ${esc(diff.newSpecs.join(', '))}</p>` : ''}</div>`;
    }
    for (const [src, x, label] of [[a, pad, 'Before'], [b, pad + col + gap, 'After']]) {
      html += `<div class="tag ${label}" style="left:${x}px;top:${top - 34}px;width:${col}px">${label}</div>`;
      if (from < src.height - 3) html += await slice(src, from, Math.min(to, src.height), k, x, top, q);
    }
    sheets.push({ w, h: Math.ceil(top + (to - from) * k + pad), html });
    from = to;
  }
  return sheets;
}

function coverSheet({ w, h }, cover, brand) {
  const u = Math.min(w, h * 1.2) / 100;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(brand.color.slice(i, i + 2), 16));
  const ink = (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#12211C' : '#FFFFFF';
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return {
    w, h,
    html: `<div class="cover" style="background:${brand.color};color:${ink};padding:${8 * u}px">
      <div class="who">${brand.logo ? `<img src="${esc(brand.logo)}" style="max-height:${9 * u}px;max-width:${34 * u}px">` : ''}
        ${brand.company ? `<span style="font-size:${2.4 * u}px">${esc(brand.company)}</span>` : ''}</div>
      <div><h1 style="font-size:${(cover.title.length > 70 ? 4.4 : 6) * u}px">${esc(cover.title)}</h1>
        ${cover.client ? `<p style="font-size:${2.6 * u}px">Prepared for ${esc(cover.client)}</p>` : ''}</div>
      <div class="foot" style="font-size:${1.8 * u}px"><span>${date}</span><span>${esc(cover.site || '')}</span></div></div>`
  };
}

const CSS = `*{margin:0;padding:0;box-sizing:border-box}html,body{background:#fff}
.sheet{position:relative;overflow:hidden;background:#fff;font-family:'Segoe UI',Arial,sans-serif;color:#12211C}
.slice{position:absolute;overflow:hidden}.slice img{position:absolute;left:0;width:100%;display:block}
.under{position:absolute;white-space:pre;transform-origin:0 0;font-family:Arial,sans-serif}
.cmp{position:absolute;left:48px;right:48px;top:36px}.cmp h1{font-size:30px;line-height:38px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cmp ul{display:flex;gap:10px;list-style:none;margin-top:12px}.cmp li{font-size:17px;line-height:24px;padding:4px 12px;border-radius:6px;background:#EEF1EF}.cmp li.up{background:#D9F0E6;color:#0A5C43}
.cmp p{margin-top:12px;font-size:16px;line-height:22px;color:#55655F;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tag{position:absolute;height:34px;line-height:34px;padding:0 12px;font-size:17px;font-weight:600;background:#E3E9E6}.tag.After{background:#0A6B4E;color:#fff}
.cover{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between}.cover h1{line-height:1.12;font-weight:700;letter-spacing:-.02em;overflow-wrap:anywhere}
.cover p{margin-top:1em}.cover .foot{display:flex;justify-content:space-between}.who{display:flex;align-items:center;gap:1.2em;font-weight:600}.who img{object-fit:contain}${realText.LETTERS_CSS}${graphics.GRAPHICS_CSS}
.slice .patch{width:auto}`;

/** A smooth picture of one sheet, taken in strips at double size and scaled down. */
async function picture(page, { w, h }) {
  const tiles = [];
  for (let y = 0; y < h; y += 2400) {
    const height = Math.min(2400, h - y);
    tiles.push({ y: y * 2, h: height * 2, buf: Buffer.from(await page.screenshot({ type: 'png', optimizeForSpeed: true, captureBeyondViewport: true, clip: { x: 0, y, width: w, height } })) });
  }
  return (await new Raster(w * 2, tiles).scaled(Math.min(2000, w * 2))).jpeg({ quality: 88 }).toBuffer();
}

/** The list of sections a PDF reader shows beside the page. It only jumps inside this PDF. */
function addOutline(out, sheets) {
  const items = sheets.flatMap((s, i) => (s.marks || []).map(m => ({ ...m, page: i, h: s.h }))).slice(0, 150);
  if (items.length < 2) return;
  const { context } = out, root = context.nextRef(), refs = items.map(() => context.nextRef()), pages = out.getPages();
  items.forEach((m, i) => {
    const page = pages[m.page];
    context.assign(refs[i], context.obj({
      Title: PDFHexString.fromText(m.t), Parent: root,
      ...(i ? { Prev: refs[i - 1] } : {}), ...(i < items.length - 1 ? { Next: refs[i + 1] } : {}),
      Dest: [page.ref, PDFName.of('XYZ'), PDFNumber.of(0), PDFNumber.of(Math.round(page.getHeight() * (1 - Math.max(0, m.y - 12) / m.h))), null]
    }));
  });
  context.assign(root, context.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: items.length }));
  out.catalog.set(PDFName.of('Outlines'), root);
}

/** Renders sheets to one PDF, plus a picture of each page for the preview. `wide` makes the widest sheet that many px wide, and the rest to the same scale. */
async function render(context, sheets, title, onProgress = () => {}, fontCss = '', quality = QUALITY.best, wide = 0) {
  const out = await PDFDocument.create();
  const previews = [], fit = wide ? wide / Math.max(...sheets.map(s => s.w)) : 1;
  const page = await context.newPage();
  for (let i = 0; i < sheets.length; i++) {
    const s = sheets[i];
    await page.setViewport({ width: s.w, height: Math.min(s.h, 2000), deviceScaleFactor: 2 });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${fontCss}\n${CSS}</style><div class="sheet" style="width:${s.w}px;height:${s.h}px">${s.html}</div>`, { waitUntil: 'load', timeout: 120000 });
    await page.evaluate(async () => {
      await Promise.all([...document.images].map(img => img.decode().catch(() => {})));
      const spans = [...document.querySelectorAll('.under')];
      const widths = spans.map(e => e.offsetWidth);
      spans.forEach((e, n) => { if (widths[n]) e.style.transform = `scaleX(${e.dataset.w / widths[n]})`; });
    });
    await page.evaluate(realText.fitLetters);
    await page.evaluate(realText.baselines, true);
    if (previews.length < MAX_PREVIEWS) {
      previews.push(await picture(page, s));
    }
    const bytes = await page.pdf({ width: inches(s.w), height: inches(s.h), printBackground: true, timeout: 120000 });
    const [copied] = await out.copyPages(await PDFDocument.load(bytes), [0]);
    if (fit !== 1) copied.scale(fit, fit);
    out.addPage(copied);
    onProgress((i + 1) / sheets.length);
  }
  await page.close();
  addOutline(out, sheets);
  out.setTitle(title);
  out.setCreator('SnapPDF');
  await slim(out, quality);
  return { pdf: Buffer.from(await out.save()), previews, pages: sheets.length };
}

module.exports = { QUALITY, longSheets, paperSheets, paperSize, compareSheets, coverSheet, difference, render };
