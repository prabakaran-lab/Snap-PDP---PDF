// Finds the product in words with positions: the title, breadcrumbs, description, features, specifications and so on.
// The words can come from a picture, a PDF or a web page.

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const plain = s => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const BULLET = /^[•●▪■◦○‣⁃∙·*✓✔➤►»-]$/;
const DASH = /^[-*·]$/;
const letters = s => (s.match(/\p{L}/gu) || []).length;

/** Joins words on one line into pieces of text. A wide gap, as between two table cells, starts a new piece. */
function pieces(words, reach) {
  const left = words.filter(w => clean(w.t)).map(w => ({ ...w, t: clean(w.t) })).sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2), rows = [];
  for (const w of left) {
    const mid = w.y + w.h / 2;
    const row = rows.slice(-12).reverse().find(r => Math.abs(r.mid - mid) < Math.min(r.h, Math.max(w.h, r.h * 0.5)) * 0.5 || (BULLET.test(w.t) && Math.abs(r.mid - mid) < r.h * 0.6));
    if (row) { row.list.push(w); if (w.h > row.h) { row.h = w.h; row.mid = mid; } } else rows.push({ mid, h: w.h, list: [w] });
  }
  const out = [];
  for (const r of rows.sort((a, b) => a.mid - b.mid)) {
    let at = null;
    for (const w of r.list.sort((a, b) => a.x - b.x)) {
      const size = at && Math.max(Math.min(at.h, w.h), r.h * 0.6), gap = at ? w.x - at.x - at.w : 0;
      if (at && !BULLET.test(at.t) && (!BULLET.test(w.t) || DASH.test(w.t)) && gap < size * reach && gap > -size * 2 && Math.max(at.h, w.h) < Math.min(at.h, w.h) * 2.6 && (!at.font || !w.font || at.h === w.h || gap < size * 0.5)) {
        at.t += `${gap > size * 0.12 || w.space ? ' ' : ''}${w.t}`;
        at.w = Math.max(at.w, w.x + w.w - at.x);
        const bottom = Math.max(at.y + at.h, w.y + w.h);
        at.y = Math.min(at.y, w.y); at.h = Math.min(bottom - at.y, Math.max(at.h, w.h) * 1.3);
      } else { at = { ...w }; out.push(at); }
    }
  }
  return out.map(s => ({ ...s, t: clean(s.t) }));
}

// ── What a heading says ──
const HEADINGS = [
  ['description', /^((full|long|product|item) )?(description|overview|details|summary)$|^about (this|the) (item|product)$|^product (information|info)$/],
  ['features', /^((key|product|main|top) )*(features?|highlights|benefits|bullet points?)( (and|&) (benefits|advantages|highlights))?$/],
  ['applications', /^((typical|product|common|key) )*(applica\w*ons?|uses)$/],
  ['docs', /^(product )?(attachments?|documents?|documentation|downloads?|resources|data ?sheets?|technical documents?)( (and|&) \w+)?$/],
  ['specs', /^((full|key|product|general|technical|mechanical|electrical|physical|environmental|thermal|optical|other|operation|operating|environment|additional|main|\w+) ){0,3}(specifications?|specs|technical data|tech data|attributes|characteristics|dimensions|parameters)$|^(additional|more|technical) (information|details)$|^approvals$/],
  ['end', /^(installation videos?|videos?|(customer |product )?reviews?( (and|&) ratings?)?|ratings?|questions?( (and|&) answers?)?|faqs?|shipping.*|returns?.*|delivery.*|payment.*|warranty information|company|support|newsletter|stay updated|follow us|contact( us)?|share( this)?)$|frequently|related|similar|you may|also (like|bought|viewed)|recently|recommended|subscribe|customers? |gift card|discount code|contact view|accessories/]
];
const kindOf = t => { const p = plain(t.replace(/&/g, ' and ')).replace(/ \d+ (attributes?|files?|videos?)$/, ''); return p.length < 60 ? (HEADINGS.find(([, test]) => test.test(p)) || [''])[0] : ''; };
const NOISE = /^(read (more|less)|show (more|less)|view (all|more|less)|see (more|less|all)|learn more|add to (cart|wishlist|compare|basket|bag|quote)|buy now|compare|share|wishlist|request a quote|click to (zoom|enlarge|expand).*|in stock|out of stock|write a review|no reviews yet|print|email|download|quantity|\d+ (attributes?|files?|videos?|items?|reviews?)|no attachments.*|page \d+( of \d+)?|https?:\S+)$/i;
// Icons in front of a button are often read as a letter.
const noise = t => NOISE.test(t) || NOISE.test(t.replace(/^\S{1,2} /, ''));
const PRICE = /^(?:from |price:? |now )?(?:(?:US|AU|CA|NZ)?[$€£₹]|Rs\.?|INR|USD|AUD|EUR|GBP)\s?\d[\d,. ]*(?:\s?(?:USD|AUD|EUR|GBP|INR|CAD))?(?: (?:each|ex|inc|incl|excl|per)\b.*)?$/i;
const LABELS = [
  ['part', /(?:(?:mfr\.?|mfg\.?|manufacturers?|supplier|vendor|rs|product|model|item|catalog(?:ue)?)\.?\s+)?(?:part|stock|item|model|catalog(?:ue)?)\s*(?:number|no|num|code|#)\.?|\b(?:mfr\.?|mfg\.?|manufacturer|supplier) code\b|\bSKU\b|\bMPN\b|\bproduct code\b/i],
  ['brand', /\b(?:mfr\.?|mfg\.?|manufacturer) name\b|\bbrand(?: name)?\b|\bmanufacturer\b|\bvendor\b/i]
];
const START = /^(?:\W|\p{L}{1,2}\s)*(home ?page|home|all products|products|shop|store|catalog(?:ue)?)$/iu;

/** Puts the lines of one block back together into paragraphs or list items. */
function paragraphs(lines) {
  const out = [], right = Math.max(...lines.map(l => l.x + l.w)), steps = [];
  for (let i = 1; i < lines.length; i++) { const s = lines[i].y - lines[i - 1].y; if (s > 0) steps.push(s); }
  const step = steps.sort((a, b) => a - b)[Math.floor(steps.length / 3)] || 0;
  let last = null;
  // A point whose dot was not seen still stands in line with the others.
  const dots = lines.filter(l => l.bullet), edge = dots.length > 1 ? dots[0].x : 0, plainEdge = Math.min(...lines.filter(l => !l.bullet).map(l => l.x));
  const inLine = l => !l.bullet && edge && Math.abs(l.x - edge) < l.h * 0.6 && plainEdge < edge - l.h * 1.5;
  for (const l of lines) {
    if (last && !l.bullet && l.page === last.page && Math.abs(l.y + l.h / 2 - last.y - last.h / 2) < last.h * 0.5 && l.x > last.x) { out[out.length - 1].t += ` ${l.t}`; last = { ...last, w: l.x + l.w - last.x }; continue; }
    const first = l.t.split(' ')[0].length / Math.max(1, l.t.length) * l.w;
    // The next line starts something new after a gap, at a bullet, or when its first word still had room above.
    const fresh = !last || l.bullet || l.y - last.y > step * 1.3 || l.page !== last.page || (last.x + last.w + first + l.h * 1.2 < right && !/[,;:&-]$|\b(and|or|of|for|the|to|with|a|in)$/i.test(last.t)) || l.x - last.x > l.h * 1.5;
    if (fresh) out.push({ t: l.t, bullet: l.bullet || Boolean(inLine(l)) }); else { const o = out[out.length - 1]; o.t = /\p{L}-$/u.test(o.t) ? o.t + l.t : `${o.t} ${l.t}`; }
    last = l;
  }
  return out;
}

const span = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);

/** Pairs of name and value from a table with two, four or six columns. */
function pairs(list) {
  const cols = [];
  for (const s of list) {
    const c = cols.find(c => Math.abs(c.x - s.x) < s.h * 1.1);
    if (c) c.list.push(s); else cols.push({ x: s.x, list: [s] });
  }
  const most = Math.max(0, ...cols.map(c => c.list.length)), real = cols.filter(c => c.list.length >= Math.max(1, most * 0.3)).sort((a, b) => a.x - b.x);
  for (const c of cols) if (!real.includes(c)) { const home = real.filter(r => r.x <= c.x).pop() || real[0]; if (home) home.list.push(...c.list); }
  if (real.length < 2 || real.length > 6) return [];
  const out = [];
  for (let i = 0; i + 1 < real.length; i += real.length === 3 ? 3 : 2) {
    const values = [...real[i + 1].list, ...(real.length === 3 ? real[2].list : [])], names = real[i].list;
    const cells = lines => {
      const other = lines === names ? values : names, res = [];
      lines.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
      // A line alone on its row, close under the one above, continues that cell.
      const alone = s => !other.some(o => Math.abs(o.y + o.h / 2 - s.y - s.h / 2) < s.h * 0.45);
      let prev = null;
      for (const s of lines) {
        const gap = prev && s.page === prev.page ? s.y - prev.y : 1e9;
        if (prev && (gap < s.h * 0.5 || (gap < s.h * 1.9 && (alone(s) || alone(prev))))) { const c = res[res.length - 1]; c.t += ` ${s.t}`; c.b = s.y + s.h; } else res.push({ t: s.t, a: s.y, b: s.y + s.h });
        prev = s;
      }
      return res;
    };
    const v = cells(values);
    for (const n of cells(names)) {
      const near = v.filter(x => !x.used).map(x => ({ x, d: Math.abs((x.a + x.b) / 2 - (n.a + n.b) / 2), over: Math.min(x.b, n.b) - Math.max(x.a, n.a) })).filter(o => o.over > 0).sort((a, b) => a.d - b.d)[0];
      if (near && letters(n.t) > 1) { near.x.used = true; out.push({ name: n.t.replace(/\s*:$/, ''), value: near.x.t, y: n.a }); }
    }
  }
  return out;
}

/**
 * `pages`: [{ w, h, words: [{ t, x, y, w, h, font? }] }]. `reach` is the widest gap inside a piece of text, in text heights.
 * Returns the product in the form a sheet gives, without photos. With `where` it also says in `at` where each part stands.
 */
function readLayout(pages, reach = 0.8, where = false) {
  const at = {};
  const p = { part: '', url: '', title: '', brand: '', price: '', category: '', crumbs: [], description: '', features: [], applications: [], images: [], specs: [], docs: [] };
  // Headers and footers stand at the same place on every page.
  const sheets = pages.map(g => pieces(g.words, reach)), again = new Map();
  const spot = s => `${plain(s.t.replace(/\d+/g, '0'))}|${Math.round(s.y / 12)}`;
  if (pages.length > 1) sheets.forEach((list, i) => { for (const k of new Set(list.filter(s => s.y < pages[i].h * 0.1 || s.y > pages[i].h * 0.9).map(spot))) again.set(k, (again.get(k) || 0) + 1); });
  const repeats = s => pages.length > 1 && again.get(spot(s)) >= Math.max(2, pages.length * 0.6);
  const header = (sheets[0] || []).find(s => repeats(s) && s.y < pages[0].h * 0.1 && letters(s.t) > 3 && !/https?:|www\.|page \d/i.test(s.t) && s.t.length < 60);
  let top = 0;
  const all = [];
  sheets.forEach((list, i) => { for (const s of list) if (!repeats(s)) all.push({ ...s, y: s.y + top, page: i }); top += pages[i].h; });
  if (!all.length) return p;
  const width = pages[0].w, body = all.filter(s => s.t.length > 3).map(s => s.h).sort((a, b) => a - b)[Math.floor(all.length / 2)] || 10;

  // ── Title ──
  const limit = Math.min(pages[0].h, Math.max(width * 1.1, 900));
  const line = s => s.y < limit && letters(s.t) >= 3 && !PRICE.test(s.t) && !noise(s.t) && !/https?:|www\.|@/.test(s.t);
  const starts = all.filter(s => line(s) && !kindOf(s.t) && s.h > body * 1.15), used = new Set(), titles = [];
  for (const s of starts) {
    if (used.has(s)) continue;
    const t = { x: s.x, y: s.y, w: s.w, h: s.h, b: s.y + s.h, lines: [s] };
    for (const n of all) {
      const last = t.lines[t.lines.length - 1];
      if (n === s || used.has(n) || n.y <= last.y + last.h * 0.5 || n.y - last.y > last.h * 2.1 || !span(n, t) || span(n, t) < Math.min(n.w, t.w) * 0.6) continue;
      if (n.h > s.h * 0.72 && n.h < s.h * 1.35 && n.h > body * 1.1 && (!s.font || s.font === n.font) && !PRICE.test(n.t) && !LABELS.some(([, l]) => l.test(n.t) && /:/.test(n.t))) { t.lines.push(n); used.add(n); t.b = n.y + n.h; t.x = Math.min(t.x, n.x); t.w = Math.max(t.w, n.w); }
    }
    t.t = clean(t.lines.map(l => l.t).join(' '));
    const n = t.t.split(' ').length, size = t.lines.reduce((m, l) => Math.max(m, l.h), 0);
    t.score = size * (n < 2 ? 0.35 : n < 4 ? 0.8 : 1) * (t.t.length > 300 ? 0.2 : 1) * (t.y > width * 0.75 ? 0.6 : 1);
    if (t.t.length > 5) titles.push(t);
  }
  // Breadcrumbs usually end with the name of the product, which then proves the title.
  const alike = (a, b) => { const x = new Set(plain(a).split(' ')), y = plain(b).split(' ').filter(Boolean); return y.length ? y.filter(w => x.has(w)).length / Math.max(1, Math.min(x.size, y.length)) : 0; };
  const twin = t => all.some(s => s.y + s.h <= t.y && !t.lines.includes(s) && s.h < t.h && s.t.length > 8 && alike(t.t, s.t.split(/\s*[>›»/]\s*/).pop()) > 0.7 && s.t.split(/\s*[>›»/]\s*/).pop().length > 8);
  for (const t of titles) if (t.t.split(' ').length > 2 && twin(t)) t.score *= 1.6;
  const title = titles.sort((a, b) => b.score - a.score)[0];
  if (title) p.title = title.t.replace(/^["'.,|\s]+|[|\s]+$/g, '');

  if (title) at.title = { x: title.x, y: title.y, w: title.w, h: title.b - title.y, line: title.lines[0].h };
  at.body = body;

  // ── Breadcrumbs ──
  if (title) {
    const above = all.filter(s => s.y + s.h * 0.5 < title.y && s.y > title.y - width * 0.3), rows = [];
    for (const s of above) { const r = rows.find(r => Math.abs(r[0].y + r[0].h / 2 - s.y - s.h / 2) < s.h * 0.6); if (r) r.push(s); else rows.push([s]); }
    const steps = r => r.sort((a, b) => a.x - b.x).flatMap(s => s.t.split(/\s*[>›»→]\s*|\s+[/|\\]\s+/)).map(t => clean(t).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})"'.%]+$/gu, '')).filter(t => letters(t) > 1);
    let best = null;
    rows.forEach((r, i) => {
      const list = steps(r), marks = r.map(s => s.t).join(' ').match(/[>›»→]|\s[/|\\]\s/g);
      // A long trail goes on in the next row.
      let end = list[list.length - 1] || '', whole = list;
      for (const n of rows.slice(i + 1, i + 3)) { if (n[0].y - r[0].y > r[0].h * 5 || alike(p.title, end) > 0.7) break; const more = steps(n); if (START.test(more[0] || '') || (!marks && Math.abs(n[0].x - r[0].x) > width * 0.03)) break; /* a menu above the trail */ if (more.length && alike(p.title, more[more.length - 1]) > 0.7 && plain(more[more.length - 1]).length > 6) { whole = [...list, ...more]; end = more[more.length - 1]; } }
      const ends = plain(end).length > 6 && alike(p.title, end) > 0.7, starts = START.test(whole[0] || '');
      const score = whole.length < 2 ? 0 : (ends ? 3 : 0) + (starts ? 1 : 0) + (marks ? 1.5 : 0);
      if (score >= 2 && (!best || score >= best.score)) best = { score, row: r, list: ends ? whole.slice(0, -1) : whole };
    });
    if (best) { const [a] = best.row; at.crumbs = { x: a.x, y: a.y, h: a.h, w: best.row[best.row.length - 1].x + best.row[best.row.length - 1].w - a.x }; }
    if (best) p.crumbs = best.list.map(t => (START.test(t) ? START.exec(t)[1] : t)).filter((t, i, a) => t !== a[i - 1]).slice(0, 10);
  }
  if (!p.crumbs.length && header && header !== title) p.category = p.lastCrumb = header.t;

  // ── Labels ──
  for (const [key, test] of LABELS) {
    for (const s of all) {
      const m = test.exec(s.t);
      if (!m || m.index > 60) continue;
      const rest = s.t.slice(m.index + m[0].length), after = /^\s*[:#]\s*(.*)$/.exec(rest);
      let v = after ? after[1] : '';
      const cut = LABELS.map(([, l]) => l.exec(v)).filter(Boolean).map(x => x.index).sort((a, b) => a - b)[0];
      if (cut >= 0) v = v.slice(0, cut);
      if (!v && (after || rest === '')) { const next = all.filter(n => n !== s && n.x > s.x && Math.abs(n.y + n.h / 2 - s.y - s.h / 2) < s.h * 0.5 && n.x - s.x - s.w < s.h * (after ? 8 : 0)).sort((a, b) => a.x - b.x)[0]; if (next) v = next.t; }
      v = clean(v).replace(/^[^\p{L}\p{N}]+|[|,;]+$/gu, '').trim();
      if (v && v.length < 80 && !(key === 'part' && !/\d/.test(v))) { p[key] = v; at[key] = { x: s.x, y: s.y, w: s.w, h: s.h, label: clean(m[0]) }; break; }
    }
  }
  const price = all.filter(s => PRICE.test(s.t) && /[1-9]/.test(s.t) && s.y < (title ? title.y : 0) + width * 0.7 && (!title || s.y > title.y - width * 0.15)).sort((a, b) => b.h - a.h)[0];
  if (price) at.price = { x: price.x, y: price.y, w: price.w, h: price.h };
  if (price) p.price = price.t.replace(/^(from|price:?|now) /i, '').replace(/ (each|ex|inc|incl|excl|per)\b.*$/i, '');

  // ── Sections ──
  const inTitle = new Set(title ? title.lines : []);
  const flows = s => /^\p{Ll}/u.test(s.t) || all.some(o => o !== s && o.page === s.page && s.y > o.y && s.y - o.y < s.h * 1.75 && Math.abs(o.x - s.x) < s.h && Math.abs(o.h - s.h) < s.h * 0.12);
  const heads = all.filter(s => !inTitle.has(s) && kindOf(s.t)).filter(s => {
    // A word at the end of a wrapped sentence is no heading.
    if (s.h < body * 1.13 && flows(s)) return false;
    if (kindOf(s.t) === 'end') return s.h > body * 0.8;
    // In a table "Application" is a name, not a heading: its value stands beside it.
    const beside = all.filter(o => o !== s && o.x > s.x + s.w && Math.abs(o.y + o.h / 2 - s.y - s.h / 2) < s.h * 0.5 && !noise(o.t) && letters(o.t) > 1);
    return s.h > body * 1.13 || !beside.length;
  }).map(s => ({ ...s, kind: kindOf(s.t) }));
  // Other headings of the document have the look of the known ones.
  const fonts = new Map();
  for (const s of all) fonts.set(s.font, (fonts.get(s.font) || 0) + s.t.length);
  const usual = [...fonts].sort((a, b) => b[1] - a[1])[0][0];
  const looks = heads.filter(h => h.kind !== 'end' && h.font && h.h > body * 0.9 && (h.font !== usual || h.h > body * 1.12));
  const last = Math.min(...heads.filter(h => h.kind === 'end' && (!title || h.y > title.y + title.h * 6)).map(h => h.y));
  for (const s of all) if (s.font && !inTitle.has(s) && !noise(s.t) && letters(s.t) > 4 && s.y < last && title && s.y > title.y && !flows(s) && !heads.some(h => h.x === s.x && h.y === s.y) && s.t.split(' ').length < 7 && looks.some(h => h.font === s.font && Math.abs(h.h - s.h) < 0.4)) heads.push({ ...s, kind: 'other' });
  heads.sort((a, b) => a.y - b.y);
  at.sections = heads.filter(h => !['end', 'other'].includes(h.kind)).map(({ t, kind, x, y, w, h }) => ({ t, kind, x, y, w, h }));
  const isHead = new Set(heads.map(h => `${h.x}|${h.y}`)), text = all.filter(s => !isHead.has(`${s.x}|${s.y}`) && !inTitle.has(s));
  const docs = [], free = new Set(text);

  for (const h of heads) {
    if (h.kind === 'end') continue;
    const table = ['specs', 'other', 'docs'].includes(h.kind);
    // The section ends at the next heading in its way: one that starts at the same edge, or stands over its text.
    const below = text.filter(s => s.y > h.y + h.h * 0.4);
    let box = { x: h.x, w: h.w }, end = Infinity;
    const stops = heads.filter(o => o !== h && o.y > h.y + h.h * 0.5);
    for (const o of stops) if (o.y < end && (table ? o.h > body * 0.95 && o.x < h.x + width * 0.45 : Math.abs(o.x - h.x) < width * 0.06 || span(o, box) > 0)) end = o.y;
    const list = [];
    let lastY = h.y + h.h, lastPage = h.page;
    for (const s of below) {
      if (s.y >= end) break;
      const on = !table && list.some(o => Math.abs(o.y + o.h / 2 - s.y - s.h / 2) < s.h * 0.6 && s.x >= o.x && s.x - o.x - o.w < s.h * 2);
      if (!table && !on && span(s, box) <= -s.h * 0.2 && !(BULLET.test(s.t) && s.x > box.x - s.h * 4 && s.x < box.x + box.w)) continue;
      if (s.page === lastPage && s.y - lastY > Math.max(s.h * 7, 60 * width / 1280)) break;
      if (noise(s.t)) continue;
      list.push(s);
      lastY = Math.max(lastY, s.y + s.h); lastPage = s.page;
      if (!table && !BULLET.test(s.t)) box = { x: Math.min(box.x, s.x), w: Math.max(box.x + box.w, s.x + s.w) - Math.min(box.x, s.x) };
    }
    if (!list.length) continue;
    const lines = [];
    for (const [i, s] of list.entries()) {
      if (BULLET.test(s.t)) continue;
      const dot = (i && BULLET.test(list[i - 1].t)) || list.some(b => BULLET.test(b.t) && b.x < s.x && s.x - b.x < s.h * 5 && Math.abs(b.y + b.h / 2 - s.y - s.h / 2) < s.h * 0.7);
      const own = /^[•●▪■◦○‣∙✓✔➤►]\s*/.exec(s.t);
      lines.push({ ...s, src: s, t: own ? s.t.slice(own[0].length) : s.t, bullet: dot || Boolean(own) });
    }
    if (!lines.length) continue;
    if (table && h.kind !== 'docs') {
      const bulleted = lines.filter(l => l.bullet).length > lines.length * 0.4;
      let found = bulleted ? [] : pairs(lines);
      if (found.length < 1) found = paragraphs(lines).map(x => /^([^:]{2,60}):\s+(.+)$/.exec(x.t)).filter(Boolean).map(m => ({ name: m[1], value: m[2] }));
      if (h.kind === 'other' && (found.length < 1 || heads.filter(x => x.kind === 'specs').length < 1)) continue;
      const group = /^(product |technical |full )?(specifications?|specs|attributes|details|information|technical data)$/i.test(plain(h.t)) ? '' : h.t;
      for (const f of found) p.specs.push({ group, name: f.name, value: f.value });
      if (found.length) lines.forEach(l => free.delete(l.src));
    } else if (h.kind === 'docs') docs.push(...paragraphs(lines.filter(l => /\.(pdf|docx?|xlsx?|zip|dwg|step)\b|sheet|manual|guide|drawing|certificate|brochure|catalog/i.test(l.t) && l.t.length < 120)).map(x => x.t));
    else {
      const parts = paragraphs(lines).filter(x => letters(x.t) > 1);
      if (h.kind === 'description') { if (!p.description) p.description = parts.map(x => (x.bullet ? `• ${x.t}` : x.t)).join('\n'); }
      else p[h.kind].push(...parts.map(x => x.t));
      lines.forEach(l => free.delete(l.src));
    }
  }
  // "35 attributes", "1 file": how many there are, also when a section is closed.
  const says = (kind, test) => { for (const h of heads.filter(x => x.kind === kind)) for (const s of all) { const m = Math.abs(s.y + s.h / 2 - h.y - h.h / 2) < h.h && test.exec(s.t); if (m) return +m[1]; } return 0; };
  p.says = { specs: says('specs', /^\(?(\d+) (?:attributes?|specs?|specifications?|items?)\)?$/i), docs: says('docs', /^\(?(\d+) (?:files?|documents?|items?|attachments?)\)?$/i) };
  p.docs = [...new Set(docs)].slice(0, 20).map(name => ({ name, file: /\.\w{3,4}$/.test(name) ? name : '' }));
  // Without a heading the first long text under the title is the description.
  if (!p.description && title) {
    const rest = text.filter(s => free.has(s) && s.y > title.y && s.y < title.y + width * 1.5 && s.t.length > 40);
    const block = rest[0] ? text.filter(s => free.has(s) && s.y >= rest[0].y && s.y < rest[0].y + rest[0].h * 24 && Math.abs(s.x - rest[0].x) < rest[0].h * 1.5) : [];
    const stop = block.findIndex((s, i) => i && s.y - block[i - 1].y > s.h * 3.2);
    const t = block.length ? paragraphs(block.slice(0, stop > 0 ? stop : undefined)).map(x => x.t).join('\n') : '';
    if (t.length > 80) p.description = t;
  }
  p.specs = p.specs.filter((s, i) => p.specs.findIndex(o => o.name === s.name && o.value === s.value) === i);
  const spec = test => (p.specs.find(s => test.test(plain(s.name))) || {}).value || '';
  p.brand = p.brand || spec(/^(brand|brand name|manufacturer|manufacturer name|mfr name)$/);
  p.part = p.part || spec(/^((mfr|manufacturer|supplier) )?(part|model|item) (number|no)$|^(sku|mpn|model)$/);
  if (where) p.at = { ...at, sections: at.sections || [] };
  return p;
}

module.exports = { readLayout, pieces, plain };
