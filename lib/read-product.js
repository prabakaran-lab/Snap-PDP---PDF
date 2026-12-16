const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const sharp = require('sharp');
const { UserError } = require('./errors');
const { readLayout } = require('./read-layout');
const sheet = require('./sheet');

// Reads the data of one product from a picture or a PDF, on this computer.

const MAX_PAGES = 12;
const some = p => Boolean(p.title || p.description || p.specs.length || p.features.length);

// ── Text in pictures ──
const TILE = 2400, OVER = 160;
/** The words of a picture with their places, in pixels of the picture. Null when this computer can't read text. */
async function wordsIn(buf) {
  if (process.platform !== 'win32') return null;
  const { width, height } = await sharp(buf, { limitInputPixels: false }).metadata();
  // Small screen text is read far better when it is enlarged first.
  const k = Math.max(0.2, Math.min(3, 3000 / width)), w = Math.round(width * k), h = Math.round(height * k);
  const big = await sharp(buf, { limitInputPixels: false }).flatten({ background: '#fff' }).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).greyscale().raw().toBuffer();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snappdf-'));
  try {
    const tiles = [];
    for (let y = 0; y === 0 || y < h - OVER; y += TILE - OVER) {
      const rows = Math.min(TILE, h - y), file = path.join(dir, `${tiles.length}.png`);
      await sharp(big.subarray(y * w, (y + rows) * w), { raw: { width: w, height: rows, channels: 1 } }).png({ compressionLevel: 1 }).toFile(file);
      tiles.push({ y, rows, file });
    }
    fs.writeFileSync(path.join(dir, 'list.txt'), tiles.map(t => t.file).join('\n'));
    const out = await new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'read-text.ps1'), path.join(dir, 'list.txt')],
      { encoding: 'utf8', maxBuffer: 64e6, timeout: 180000, windowsHide: true }, (e, text) => (e ? no(e) : ok(text))));
    const words = [];
    out.split(/\r?\n/).filter(Boolean).forEach((line, i) => {
      const t = tiles[i], from = i ? OVER / 2 : 0, to = i < tiles.length - 1 ? t.rows - OVER / 2 : t.rows;
      for (const [text, x, y, ww, hh] of JSON.parse(line)) if (y + hh / 2 >= from && y + hh / 2 < to) words.push({ t: text, x: x / k, y: (y + t.y) / k, w: ww / k, h: hh / k });
    });
    return words;
  } catch (e) {
    console.warn('[SnapPDF] Text recognition failed:', e.message);
    return null;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── The photo in a picture ──
/** The place of the product's photo: the largest part that is neither text, a line nor one flat colour. */
async function photoBox(buf) {
  const meta = await sharp(buf, { limitInputPixels: false }).metadata(), W = 480, k = W / meta.width, H = Math.round(Math.min(meta.height, meta.width * 1.45) * k);
  const { data } = await sharp(buf, { limitInputPixels: false }).extract({ left: 0, top: 0, width: meta.width, height: Math.min(meta.height, Math.max(1, Math.round(H / k))) }).flatten({ background: '#fff' }).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const mask = new Uint8Array(W * H), at = i => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
  for (let i = 0; i < W * H; i++) { const [r, g, b] = at(i); if (Math.min(r, g, b) < 236) mask[i] = 1; }
  // Opening takes away letters and thin lines, such as the frame around a photo.
  const pass = (src, all) => { const out = new Uint8Array(W * H); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; let n = 0; for (let dy = -W; dy <= W; dy += W) n += src[i + dy - 1] + src[i + dy] + src[i + dy + 1]; out[i] = all ? +(n === 9) : +(n > 0); } return out; };
  const open = pass(pass(mask, true), false), seen = new Uint8Array(W * H), found = [];
  for (let s = 0; s < W * H; s++) {
    if (!open[s] || seen[s]) continue;
    const stack = [s], c = { x0: W, y0: H, x1: 0, y1: 0, n: 0, colours: new Map() };
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y); c.n++;
      const [r, g, b] = at(i), key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
      c.colours.set(key, (c.colours.get(key) || 0) + 1);
      for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < W * H && open[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    c.w = c.x1 - c.x0 + 1; c.h = c.y1 - c.y0 + 1; c.flat = Math.max(...c.colours.values()) / c.n;
    found.push(c);
  }
  const good = found.filter(c => c.w > W * 0.07 && c.h > W * 0.05 && c.w < W * 0.9 && c.w / c.h < 6 && c.h / c.w < 6 && c.flat < 0.6 && c.colours.size > 12);
  const best = good.sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (!best || best.w * best.h < W * W * 0.012) return null;
  // Loose parts close by belong to it.
  for (const c of found) if (c !== best && c.flat < 0.75 && c.n > 12 && c.x0 > best.x0 - W * 0.02 && c.x1 < best.x1 + W * 0.02 && c.y0 > best.y0 - W * 0.02 && c.y1 < best.y1 + W * 0.02) { best.x0 = Math.min(best.x0, c.x0); best.x1 = Math.max(best.x1, c.x1); best.y0 = Math.min(best.y0, c.y0); best.y1 = Math.max(best.y1, c.y1); }
  // Pale parts of the product, such as white plastic, are only a little darker than the paper.
  // A light colour that covers much of the page is the page's background, not a part of the product.
  const light = new Map();
  for (let i = 0; i < W * H; i++) { const c = at(i); if (Math.min(...c) >= 225) { const key = c.map(v => v >> 1).join(); light.set(key, (light.get(key) || 0) + 1); } }
  const flat = [...light].filter(([, n]) => n > W * H * 0.06).map(([key]) => key.split(',').map(v => v * 2 + 1)), ground = c => flat.some(f => Math.abs(f[0] - c[0]) < 4 && Math.abs(f[1] - c[1]) < 4 && Math.abs(f[2] - c[2]) < 4);
  const pale = (x0, y0, x1, y1) => { let n = 0; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const c = at(y * W + x); if (Math.min(...c) < 249 && !ground(c)) n++; } return n; };
  const most = Math.max(best.w, best.h) * 0.6, gap = 4;
  for (const [side, step] of [['y1', 1], ['y0', -1], ['x1', 1], ['x0', -1]]) {
    const down = side[0] === 'y', from = best[side], across = down ? [best.x0, best.x1] : [best.y0, best.y1], long = across[1] - across[0] + 1;
    for (let i = from + step; i > 0 && i < (down ? H : W) - 1 && Math.abs(i - from) < most && Math.abs(i - best[side]) <= gap; i += step) {
      const row = j => (j < 0 || j >= (down ? H : W) ? 0 : down ? pale(across[0], j, across[1], j) : pale(j, across[0], j, across[1])), n = row(i);
      if (n >= long * 0.85 && row(i + step * 3) < long * 0.1) break; // the frame around the photo
      if (n > long * 0.04) best[side] = i;
    }
  }
  best.w = best.x1 - best.x0 + 1; best.h = best.y1 - best.y0 + 1;
  const pad = Math.max(3, Math.max(best.w, best.h) * 0.03), x = Math.max(0, best.x0 - pad) / k, y = Math.max(0, best.y0 - pad) / k;
  return { x, y, w: Math.min(meta.width, (best.x1 + 1 + pad) / k) - x, h: Math.min(meta.height, (best.y1 + 1 + pad) / k) - y, share: best.w * best.h / (W * Math.min(H, meta.height * k)) };
}
const cut = (buf, b) => sharp(buf, { limitInputPixels: false }).extract({ left: Math.floor(b.x), top: Math.floor(b.y), width: Math.max(1, Math.floor(b.w)), height: Math.max(1, Math.floor(b.h)) }).flatten({ background: '#fff' }).png().toBuffer();
const inside = (w, b) => w.x + w.w / 2 > b.x && w.x + w.w / 2 < b.x + b.w && w.y + w.h / 2 > b.y && w.y + w.h / 2 < b.y + b.h;

/** A picture of a product page or a data sheet. `plain` is set when it is only a photo. */
async function fromImage(buf, name) {
  const file = await sharp(buf, { limitInputPixels: false }).rotate().png({ compressionLevel: 1 }).toBuffer().catch(() => null);
  if (!file) throw new UserError('SHEET', "This picture couldn't be read. Save it as PNG or JPG and add it again.");
  const { width, height } = await sharp(file, { limitInputPixels: false }).metadata();
  const words = await wordsIn(file), box = await photoBox(file);
  if (!words) throw new UserError('SHEET', 'Text in pictures can only be read on Windows 10 or later. Use a PDF, a link or an Excel sheet instead.');
  // Words printed on the product are part of the photo.
  const p = readLayout([{ w: width, h: height, words: box ? words.filter(w => !inside(w, box)) : words }], 0.95);
  if (!some(p) || (!p.specs.length && !p.description && !p.features.length && words.length < 25)) return { plain: true };
  // The small degree sign is read as a zero.
  const angle = /\b(30|45|60|90|120|180|270|360)0(?=\s?(?:inclin|swivel|rotat|tilt|angle|turn))/gi;
  const degrees = s => s.replace(angle, '$1°').replace(/\bfull 3600\b/gi, 'full 360°');
  p.description = degrees(p.description); p.features = p.features.map(degrees);
  p.specs.forEach(s => { s.value = degrees(s.value); });
  if (box) await addPhoto(p, await cut(file, box), name);
  return { product: p, read: true };
}
async function addPhoto(p, buf, name) {
  const got = await sheet.keepImage(buf);
  if (got && !p.images.some(i => i.id === got.id)) p.images.push({ name: `Photo from ${name}`, url: '', ...got });
}

// ── PDF ──
let pdfjs;
const asset = dir => `${path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), dir).replace(/\\/g, '/')}/`;
async function openPdf(buf) {
  pdfjs = pdfjs || await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  try { return await pdfjs.getDocument({ data: new Uint8Array(buf), standardFontDataUrl: asset('standard_fonts'), cMapUrl: asset('cmaps'), wasmUrl: asset('wasm'), cMapPacked: true, verbosity: 0, isEvalSupported: false }).promise; } catch (e) {
    throw new UserError('SHEET', e.name === 'PasswordException' ? 'This PDF is locked with a password. Save it without one and add it again.' : "This PDF couldn't be read. Check that it opens, then add it again.");
  }
}
async function draw(page, scale, b) {
  const { createCanvas } = require('@napi-rs/canvas'), v = page.getViewport({ scale, offsetX: b ? -b.x * scale : 0, offsetY: b ? -b.y * scale : 0 });
  const c = createCanvas(Math.max(1, Math.round(b ? b.w * scale : v.width)), Math.max(1, Math.round(b ? b.h * scale : v.height))), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: g, viewport: v }).promise;
  return c.toBuffer('image/png');
}
// Some PDFs lose the joined letters of a font: "specifications" arrives without its "fi".
const JOINED = [['ffi', /(^|[^a-z])(e|su|o|coe|di)\0(c|g)/i], ['ff', /(^|[^a-z])(o|e|di|su|sta|bu|sti|cut-?o|shut-?o|on\/o|a|tu|che|cli)\0/i], ['fl', /(^|[^a-z]|in|re|de|con|over|air|back|out)\0(ow|ex|at|ang|uid|oor|oat|ash|ush|uor|ux|ame|y|ank|ect)/i]];
const mend = word => { while (word.includes('\0')) { const [letters] = JOINED.find(([, t]) => t.test(word)) || ['fi']; word = word.replace('\0', letters); } return word; };
/** Letters of one word can arrive in several parts, so each part is mended with its neighbours in sight. */
function mendAll(words) {
  words.forEach((w, i) => {
    if (!w.t.includes('\0')) return;
    const near = (o, gap) => (o && Math.abs(o.y - w.y) < 1 && gap < w.h * 0.15 ? o.t : ''), a = words[i - 1], b = words[i + 1];
    const before = (/\S*$/.exec(near(a, a ? w.x - a.x - a.w : 9)) || [''])[0], after = (/^\S*/.exec(near(b, b ? b.x - w.x - w.w : 9)) || [''])[0];
    const whole = (before + w.t + after).split(/(\s+)/).map(mend).join('');
    w.t = whole.slice(before.length, whole.length - after.length);
  });
}
const times = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
/** Where the pictures of a page stand and how many pixels they have. */
async function pictures(page) {
  const { OPS } = pdfjs, ops = await page.getOperatorList(), out = [], stack = [];
  let m = page.getViewport({ scale: 1 }).transform;
  ops.fnArray.forEach((fn, i) => {
    const a = ops.argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() || m;
    else if (fn === OPS.transform) m = times(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (a[0]) m = times(m, a[0]); }
    else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
      const x = Math.min(...xs), y = Math.min(...ys);
      out.push({ id: String(typeof a[0] === 'string' ? a[0] : i), x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, px: typeof a[0] === 'string' ? a[1] : a[0].width });
    }
  });
  return out;
}

async function fromPdf(buf, name) {
  const doc = await openPdf(buf);
  try {
    const pages = [], count = Math.min(MAX_PAGES, doc.numPages);
    let read = false;
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }), { items } = await page.getTextContent();
      let words = items.filter(t => t.str && t.str.trim()).map(t => {
        const m = times(v.transform, t.transform), h = Math.hypot(m[2], m[3]);
        return Math.abs(m[1]) > Math.abs(m[0]) * 0.1 ? null : { t: t.str, x: m[4], y: m[5] - h * 0.8, w: t.width, h, font: t.fontName, space: /^\s/.test(t.str) };
      }).filter(w => w && w.h > 1 && w.x > -5 && w.x < v.width && w.y < v.height);
      mendAll(words);
      // A scan, or a page saved as one picture, has no text of its own.
      if (words.reduce((s, w) => s + w.t.length, 0) < 40) {
        const scale = Math.min(3, 2200 / v.width, 16000 / v.height), seen = await wordsIn(await draw(page, scale));
        if (seen && seen.length > words.length) { read = true; words = seen.map(w => ({ t: w.t, x: w.x / scale, y: w.y / scale, w: w.w / scale, h: w.h / scale })); }
      }
      pages.push({ w: v.width, h: v.height, words });
    }
    const first = await doc.getPage(1), v = first.getViewport({ scale: 1 }), zone = Math.min(v.height, v.width * 1.45);
    const list = (await pictures(first).catch(() => [])).filter(i => i.w > v.width * 0.04 && i.h > v.width * 0.04 && i.w < v.width * 0.85 && i.w / i.h < 5 && i.h / i.w < 5 && i.y < zone && i.y + i.h > 0 && i.px > 60);
    const main = list.filter(i => i.w > v.width * 0.14 && i.h > v.width * 0.1).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    let box = main;
    const boxes = [];
    if (main) {
      boxes.push(main);
      // Smaller pictures right beside it are the other photos, if they have enough detail.
      for (const i of list) if (i !== main && i.px >= 380 && !boxes.some(b => b.id === i.id) && i.x < main.x + main.w && i.x + i.w > main.x - v.width * 0.15 && i.y < main.y + main.h * 1.5 && i.y + i.h > main.y - 10 && !(i.x > main.x && i.x + i.w < main.x + main.w && i.y > main.y && i.y + i.h < main.y + main.h)) boxes.push(i);
    } else {
      const scale = Math.min(3, 2400 / v.width, 16000 / v.height), b = await photoBox(await draw(first, scale));
      if (b) { box = { x: b.x / scale, y: b.y / scale, w: b.w / scale, h: b.h / scale, px: 0 }; boxes.push(box); }
    }
    if (box) pages[0].words = pages[0].words.filter(w => !inside(w, box));
    const p = readLayout(pages, read ? 0.95 : 0.7);
    if (!some(p)) throw new UserError('SHEET', `No product data was found in ${name}. Use a product page or a data sheet.`);
    for (const b of boxes.slice(0, 8)) {
      const x = Math.max(0, b.x), y = Math.max(0, b.y), w = Math.min(v.width, b.x + b.w) - x, h = Math.min(v.height, b.y + b.h) - y;
      const scale = Math.max(1, Math.min(12, Math.max(b.px ? b.px / b.w : 4, 900 / Math.max(w, h)), 2600 / Math.max(w, h)));
      const png = await draw(first, scale, { x, y, w, h });
      // The empty edge around the photo is not needed.
      await addPhoto(p, await sharp(png).trim({ background: '#fff', threshold: 12 }).extend({ top: 12, bottom: 12, left: 12, right: 12, background: '#fff' }).png().toBuffer().catch(() => png), name);
    }
    return { product: p, read };
  } finally { await doc.loadingTask.destroy().catch(() => {}); }
}

const isPdf = buf => buf.subarray(0, 1024).includes('%PDF-');
const isPicture = async buf => { const m = await sharp(buf, { limitInputPixels: false }).metadata().catch(() => null); return Boolean(m && m.format !== 'svg' && m.format !== 'pdf'); };

/** The page a screenshot was taken of, when its file name tells and it is on a site used here before. */
function pageOf(name, hosts) {
  const m = /^screencapture-(.+?)-products-(.+?)-\d{4}-\d\d-\d\d-\d\d_\d\d_\d\d/i.exec(name);
  const host = m && hosts.find(h => [h, h.replace(/\.com\b/i, ''), h.replace(/\.[a-z]+$/i, '')].some(x => x.replace(/^www\./, '').replace(/[.:]/g, '-').toLowerCase() === m[1].replace(/^www-/, '').toLowerCase()));
  return host ? `https://${host}/products/${m[2]}` : '';
}

module.exports = { wordsIn, photoBox, cut, pageOf, fromImage, fromPdf, isPdf, isPicture, some };
