const sharp = require('sharp');
const { Raster } = require('./raster');

// Puts the page's text into the PDF as real letters instead of a picture, so it stays sharp at any zoom.
// Every line is first compared with the original page. A line that would look different stays a picture.

const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

// Chrome rounds a line's baseline to whole pixels, and differently for screen and paper. For paper, letters are laid out
// this many times larger and scaled back, and then moved onto the baseline that was measured on the screen.
const BIG = 8;

/** One line of text drawn with its own font and colour, k times its size. */
function letters(r, k, from = 0, N = BIG) {
  const f = r.f;
  const extra = Object.entries(f.x || {}).map(([p, v]) => `${p}:${p === 'word-spacing' ? `${parseFloat(v) * k * N}px` : v};`).join('');
  return `<span class="v" data-w="${(r.w * k).toFixed(3)}"${r.base == null ? '' : ` data-b="${((r.base - from) * k).toFixed(3)}"`} style="${N > 1 ? `transform:scale(${1 / N});` : ''}left:${(r.x * k).toFixed(3)}px;top:${((r.y - from) * k).toFixed(3)}px;font-family:${esc(f.family)};font-size:${(r.s * k * N).toFixed(3)}px;line-height:${(r.h * k * N).toFixed(3)}px;font-weight:${f.weight};font-style:${f.style};letter-spacing:${(f.spacing * k * N).toFixed(3)}px;color:${f.color};${f.opacity < 1 ? `opacity:${f.opacity};` : ''}${esc(extra)}">${esc(r.t)}</span>`;
}

// The original can sit one screen pixel higher or lower because of rounding. 0 comes first: it is the usual case.
const SHIFTS = [0, -1, 1];

const LETTERS_CSS = '.v{position:absolute;white-space:pre;transform-origin:0 0;margin:0;padding:0}';

/** Runs in the page: waits for fonts, then makes every line exactly as wide as on the original. */
async function fitLetters() {
  await Promise.all([...document.fonts].map(f => f.load().catch(() => {})));
  const spans = [...document.querySelectorAll('.v')];
  const widths = spans.map(e => e.getBoundingClientRect().width);
  spans.forEach((e, i) => {
    const k = widths[i] ? e.dataset.w / widths[i] : 1, small = /scale\(([\d.]+)\)/.test(e.style.transform) ? +RegExp.$1 : 1;
    if (Math.abs(k - 1) > 0.0015) e.style.transform = `scale(${k * small}, ${small})`;
  });
}

/** Runs in the page: where the baseline of every line is. With `move`, lines that know their baseline are put on it. */
function baselines(move) {
  const spans = [...document.querySelectorAll('.v')], dots = spans.map(e => {
    const i = document.createElement('i');
    i.style.cssText = 'display:inline-block;width:0;height:0';
    e.append(i);
    return i;
  });
  const at = dots.map((i, n) => i.getBoundingClientRect().bottom - (move ? spans[n].parentElement.getBoundingClientRect().top : 0));
  dots.forEach(i => i.remove());
  if (move) spans.forEach((e, n) => { if (e.dataset.b) e.style.top = `${parseFloat(e.style.top) + +e.dataset.b - at[n]}px`; });
  return at;
}

/** The fonts the page loaded, as CSS with the font files inside. Families get a prefix so two captures never mix. */
async function pageFonts(page, files, prefix) {
  const client = await page.createCDPSession();
  const sheets = [];
  client.on('CSS.styleSheetAdded', e => sheets.push(e.header));
  await client.send('DOM.enable');
  await client.send('CSS.enable');
  const names = new Set(), css = [];
  for (const h of sheets) {
    const { text } = await client.send('CSS.getStyleSheetText', { styleSheetId: h.styleSheetId }).catch(() => ({ text: '' }));
    for (const [, body] of text.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
      const name = (/font-family\s*:\s*(["']?)(.+?)\1\s*(?:;|$)/i.exec(body) || [])[2];
      if (!name) continue;
      let src = '';
      for (const [, , ref] of body.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)) {
        if (ref.startsWith('data:')) { src = ref; break; }
        let file;
        try { file = await files.get(new URL(ref, h.sourceURL || page.url()).href); } catch (e) { /* not a usable address */ }
        if (file) { src = `data:font/woff2;base64,${file.toString('base64')}`; break; }
      }
      if (!src) continue;
      const keep = ['font-weight', 'font-style', 'font-stretch', 'unicode-range', 'size-adjust', 'ascent-override', 'descent-override', 'line-gap-override', 'font-feature-settings', 'font-variation-settings']
        .map(p => { const m = new RegExp(`(?:^|[;\\s])${p}\\s*:\\s*([^;]+)`, 'i').exec(body); return m ? `${p}:${m[1].trim()};` : ''; }).join('');
      names.add(name.toLowerCase());
      css.push({ name: name.toLowerCase(), rule: `@font-face{font-family:"${prefix}${name.toLowerCase().replace(/["\\]/g, '')}";src:url(${src});${keep}}` });
    }
  }
  await client.detach().catch(() => {});
  const used = new Set();
  const rename = list => list.split(',').map(s => {
    const name = s.trim().replace(/^["']|["']$/g, '').toLowerCase();
    if (!names.has(name)) return s.trim();
    used.add(name);
    return `"${prefix}${name.replace(/["\\]/g, '')}"`;
  }).join(', ');
  return { rename, css: () => [...new Set(css.filter(c => used.has(c.name)).map(c => c.rule))].join('\n') };
}

const raw = (buf, alpha) => {
  const s = sharp(buf, { limitInputPixels: false });
  return (alpha ? s.ensureAlpha() : s.flatten({ background: '#ffffff' }).removeAlpha()).raw().toBuffer();
};

/**
 * Compares, then builds the picture without the letters that are drawn for real.
 * `full` and `bare` are the page with and without its text, in the same tiles.
 */
async function separate(context, { text, full, bare, dpr, width, height, fontCss }) {
  const runs = text.filter(r => r.f);
  if (!runs.length) return null;
  const page = await context.newPage();
  const tileOf = t => ({ y: t.y / dpr, h: t.h / dpr });
  await page.setViewport({ width, height: 900, deviceScaleFactor: dpr });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>${fontCss}\n*{margin:0}body{position:relative;width:${width}px;height:${height}px;overflow:hidden;background:transparent}${LETTERS_CSS}</style><body>${runs.map(r => letters(r, 1, 0, 1)).join('')}`, { waitUntil: 'load', timeout: 60000 });
  await page.evaluate(fitLetters);
  const bases = await page.evaluate(baselines);
  runs.forEach((r, i) => { r.at = bases[i]; });

  const W = full.width;
  let score; // per stretch of the line: how much is wrong, how much ink there is, how much was drawn
  const area = (r, pad, t) => ({
    x0: Math.max(0, Math.floor(r.x * dpr) - pad), x1: Math.min(W, Math.ceil((r.x + r.w) * dpr) + pad),
    y0: Math.max(0, Math.floor(r.y * dpr) - t.y), y1: Math.min(t.h, Math.ceil((r.y + r.h) * dpr) - t.y)
  });
  const compare = async () => {
  score = runs.map(() => SHIFTS.map(() => new Map()));
  for (const [i, t] of full.tiles.entries()) {
    const here = runs.map((r, n) => [r, n, area(r, 0, t)]).filter(([, , a]) => a.y1 > a.y0 && a.x1 > a.x0);
    if (!here.length) continue;
    const at = tileOf(t);
    const shot = Buffer.from(await page.screenshot({ type: 'png', optimizeForSpeed: true, omitBackground: true, captureBeyondViewport: true, clip: { x: 0, y: at.y, width, height: at.h } }));
    const [A, B, T] = await Promise.all([raw(t.buf), raw(bare.tiles[i].buf), raw(shot, true)]);
    for (const [r, n, a] of here) {
      const stretch = Math.max(8, Math.round(r.h * dpr));
      for (const [v, shift] of SHIFTS.entries()) {
        const parts = score[n][v];
        for (let y = a.y0; y < a.y1; y++) {
          const from = y - shift;
          for (let x = a.x0; x < a.x1; x++) {
            const p = (y * W + x) * 3, q = (from * W + x) * 4;
            const al = from >= 0 && from < t.h ? T[q + 3] / 255 : 0;
            let wrong = 0, ink = 0, drawn = 0;
            for (let c = 0; c < 3; c++) {
              const mine = al ? B[p + c] + (T[q + c] - B[p + c]) * al : B[p + c];
              wrong += Math.abs(mine - A[p + c]);
              ink += Math.abs(A[p + c] - B[p + c]);
              drawn += Math.abs(mine - B[p + c]);
            }
            if (!wrong && !ink) continue;
            const key = Math.floor((x - a.x0) / stretch), s = parts.get(key) || [0, 0, 0];
            s[0] += wrong; s[1] += ink; s[2] += drawn;
            parts.set(key, s);
          }
        }
      }
    }
  }
  runs.forEach((r, n) => {
    if (r.gone) return;
    const tries = SHIFTS.map((shift, v) => {
      const parts = [...score[n][v].values()];
      const sum = i => parts.reduce((t, s) => t + s[i], 0);
      const ink = sum(1), most = Math.max(ink, sum(2));
      const worst = Math.max(0, ...parts.filter(s => Math.max(s[1], s[2]) > most / parts.length * 0.25).map(s => s[0] / Math.max(s[1], s[2])));
      return { shift, ink, ratio: most ? sum(0) / most : 1, worst };
    });
    const best = tries.reduce((a, b) => (b.ratio < a.ratio - 0.02 ? b : a));
    Object.assign(r, { ratio: best.ratio, worst: best.worst, shift: best.shift, real: best.ink > 0 && best.ratio < 0.3 && best.worst < 0.5 });
  });
  };

  // Text the page keeps behind or under something else would spoil the check of the lines around it.
  // So the clear misses are taken away first, and the rest is checked again.
  await compare();
  runs.forEach(r => { r.gone = !r.real && (r.ratio > 0.9 || r.worst > 0.9); });
  if (runs.some(r => r.gone)) {
    await page.evaluate(gone => document.querySelectorAll('.v').forEach((e, i) => { if (gone[i]) e.style.display = 'none'; }), runs.map(r => r.gone));
    await compare();
  }
  await page.close();
  // Take the letters out of the picture where they are drawn for real. Lines that stay a picture are put back last.
  const tiles = [];
  for (const [i, t] of full.tiles.entries()) {
    // One row more above and below, so no edge of a letter is left behind.
    const roomy = r => ({ ...r, y: r.y - 1 / dpr, h: r.h + 2 / dpr });
    const of = real => runs.filter(r => r.real === real).map(r => area(real ? roomy(r) : r, real ? 2 : 0, t)).filter(a => a.y1 > a.y0 && a.x1 > a.x0);
    const out = of(true), back = of(false);
    if (!out.length) { tiles.push(t); continue; }
    const [A, B] = await Promise.all([raw(t.buf), raw(bare.tiles[i].buf)]);
    const art = Buffer.from(A);
    for (const [from, areas] of [[B, out], [A, back]]) {
      for (const a of areas) for (let y = a.y0; y < a.y1; y++) from.copy(art, (y * W + a.x0) * 3, (y * W + a.x0) * 3, (y * W + a.x1) * 3);
    }
    tiles.push({ y: t.y, h: t.h, buf: await sharp(art, { raw: { width: W, height: t.h, channels: 3 }, limitInputPixels: false }).png({ compressionLevel: 1 }).toBuffer() });
  }
  for (const r of runs) if (r.real) r.base = (Math.round(r.at * dpr) + r.shift) / dpr;
  return new Raster(W, tiles);
}

module.exports = { letters, fitLetters, baselines, pageFonts, separate, LETTERS_CSS };
