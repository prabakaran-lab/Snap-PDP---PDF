const inPage = require('./page-scripts');
const { open, settle, wentElsewhere } = require('./capture');
const { UserError } = require('./errors');
const { readLayout, plain } = require('./read-layout');
const { some } = require('./read-product');
const sheet = require('./sheet');

// Reads the data of one product from its own web page.

/** Runs in the page: what the page says about its product in data for search engines, its store, its tables and its text. */
async function collect() {
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const out = { name: '', html: '', brand: '', part: '', price: '', currency: '', crumbs: [], tables: [], docs: [], words: [], w: innerWidth, h: document.documentElement.scrollHeight };
  const nodes = [], walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { nodes.push(o); walk(o['@graph']); walk(o.mainEntity); walk(o.breadcrumb); } };
  document.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { walk(JSON.parse(s.textContent)); } catch (e) {} });
  const is = (o, t) => [].concat(o['@type'] || []).some(x => t.test(x));
  const p = nodes.find(o => is(o, /^Product(Group)?$/)), trail = nodes.find(o => is(o, /^BreadcrumbList$/));
  if (p) {
    const offer = [].concat(p.offers || [])[0] || {}, price = offer.price || offer.lowPrice || (offer.priceSpecification && [].concat(offer.priceSpecification)[0].price);
    Object.assign(out, { name: clean(p.name), html: String(p.description || ''), brand: clean(p.brand && (p.brand.name || p.brand)), part: clean(p.mpn || p.sku), price: clean(price), currency: clean(offer.priceCurrency) });
    for (const a of [].concat(p.additionalProperty || [])) if (a && a.name && a.value != null) out.tables.push({ group: '', name: clean(a.name), value: clean(a.value) });
  }
  if (trail) out.crumbs = [].concat(trail.itemListElement || []).map(i => clean(i.name || (i.item && i.item.name))).filter(Boolean);
  if (/\/products\/[^/]+/.test(location.pathname)) {
    try {
      const r = await fetch(location.pathname.replace(/\/+$/, '') + '.js', { headers: { accept: 'application/json' } });
      const j = r.ok ? JSON.parse(await r.text()) : null;
      if (j && j.title) { out.name = clean(j.title); out.html = j.description || out.html; out.brand = out.brand || clean(j.vendor); out.part = out.part || clean(j.variants && j.variants[0] && j.variants[0].sku); if (!out.price && j.price) out.price = (j.price / 100).toFixed(2); }
    } catch (e) {}
  }
  const OUT = 'header,footer,nav,dialog,[role=dialog],[class*=related i],[class*=recommend i],[class*=upsell i],[class*=recently i],[class*=drawer i],[class*=cart i],[class*=review i],[class*=cookie i],[class*=shipping i]';
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const h1 = [...document.querySelectorAll('h1')].filter(h => shown(h) && !h.closest('header,footer,dialog')).sort((a, b) => parseFloat(getComputedStyle(b).fontSize) - parseFloat(getComputedStyle(a).fontSize))[0];
  if (h1) out.heading = clean(h1.innerText);
  const bar = [...document.querySelectorAll('nav[aria-label*=breadcrumb i],[itemtype*=BreadcrumbList],[class*=breadcrumb i],[id*=breadcrumb i]')].find(e => shown(e) && clean(e.innerText) && clean(e.innerText).length < 600);
  if (bar) {
    const items = [...bar.querySelectorAll('li')].filter(shown), parts = items.length > 1 ? items : [...bar.querySelectorAll('a,span:not(:has(*))')].filter(shown);
    const names = parts.map(i => clean(i.innerText).replace(/^[^\p{L}\p{N}]+|[\s/>›»|]+$/gu, '')).filter((t, i, a) => t && t !== a[i - 1]);
    if (names.length > 1 && names.length >= out.crumbs.length) out.crumbs = names;
  }
  const add = (group, name, value) => { name = clean(name).replace(/\s*:$/, ''); value = clean(value); if (name && value && name.length < 120 && value.length < 1500) out.tables.push({ group, name, value }); };
  const heading = el => { for (let e = el; e && e !== document.body; e = e.parentElement) for (let s = e.previousElementSibling, n = 0; s && n < 3; s = s.previousElementSibling, n++) { const h = /^H[1-6]$/.test(s.tagName) ? s : s.querySelector('h2,h3,h4,h5,h6'); if (h && clean(h.innerText)) return clean(h.innerText).slice(0, 80); if (clean(s.innerText).length > 60) return ''; } return ''; };
  document.querySelectorAll('table').forEach(t => {
    if (t.closest(OUT) || t.querySelector('table') || !shown(t)) return;
    const rows = [...t.rows].map(r => [...r.cells].map(c => c.innerText));
    if (rows.length && rows.filter(r => r.length === 2 || r.length === 4).length >= rows.length * 0.7) { const g = heading(t); for (const r of rows) { if (r.length === 2 || r.length === 4) for (let i = 0; i < r.length; i += 2) add(g, r[i], r[i + 1]); } }
  });
  document.querySelectorAll('dl').forEach(d => { if (!d.closest(OUT) && shown(d)) { const g = heading(d); d.querySelectorAll('dt').forEach(t => { let n = t.nextElementSibling; if (n && n.tagName === 'DD') add(g, t.innerText, n.innerText); }); } });
  document.querySelectorAll('a[href]').forEach(a => { if (/\.(pdf|docx?|zip|dwg|step|stp)([?#]|$)/i.test(a.href) && !a.closest('header,footer,nav')) { const file = decodeURIComponent(new URL(a.href).pathname.split('/').pop()); out.docs.push({ name: clean(a.innerText).replace(/[^\p{L}\p{N})]+$/u, '').replace(/(\s+(pdf( file)?|file|open|download|view|\(?[\d.]+ ?[km]b\)?))+$/i, '').slice(0, 100) || file.replace(/\.\w+$/, '').replace(/[-_]+/g, ' '), file }); } });
  // The largest picture near the title, for pages whose photos have no known name.
  const big = [...document.images].filter(i => shown(i) && !i.closest(OUT)).map(i => ({ i, r: i.getBoundingClientRect() })).filter(x => x.r.width >= 180 && x.r.height >= 140 && x.r.top + scrollY < 1300 && x.r.width < innerWidth * 0.8).sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0];
  if (big) out.photo = (big.i.closest('a[href]') && /\.(jpe?g|png|webp)(\?|$)/i.test(big.i.closest('a[href]').href) && big.i.closest('a[href]').href) || big.i.currentSrc || big.i.src;
  // The text with its places, for pages that say nothing in a form made for reading.
  const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (text.nextNode() && out.words.length < 9000) {
    const n = text.currentNode, el = n.parentElement;
    if (!n.data.trim() || !el || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION|TITLE)$/.test(el.tagName) || !shown(el) || el.closest('header,footer,nav[class*=menu i],dialog,svg')) continue;
    const s = getComputedStyle(el), size = parseFloat(s.fontSize), font = `${s.fontFamily.slice(0, 40)}|${s.fontWeight}|${s.color}`;
    if (s.display === 'list-item' || (el.closest('li') && el.closest('li').innerText.trimStart().startsWith(n.data.trim().slice(0, 12)))) { const r = el.closest('li') || el, b = r.getBoundingClientRect(); if (getComputedStyle(r).listStyleType !== 'none') { range.selectNodeContents(n); const q = range.getClientRects()[0]; if (q) out.words.push({ t: '•', x: Math.min(b.left, q.left) - size, y: q.top + scrollY + (q.height - size) / 2, w: size * 0.4, h: size, font }); } }
    for (const m of n.data.matchAll(/\S+/g)) {
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const r = range.getClientRects()[0];
      if (r && r.width) out.words.push({ t: m[0], x: r.left, y: r.top + scrollY + (r.height - size) / 2, w: r.width, h: size, font });
    }
  }
  return out;
}

const SIGN = { USD: '$', AUD: '$', CAD: '$', NZD: '$', GBP: '£', EUR: '€', INR: '₹' };
const GENERIC = /^(product |technical |full |key )?(specifications?|specs|attributes|details|information|technical (data|details)|description|features|product (information|details|attributes))$/;
/** Joins what the page says in data with what can be read on it. The data comes first. */
function combine(d, url) {
  const t = readLayout([{ w: d.w, h: d.h, words: d.words }], 0.6), words = s => plain(String(s).replace(/<[^>]*>/g, ' '));
  const p = { ...t, url, title: d.heading || d.name || t.title, brand: d.brand || t.brand, part: t.part || d.part, images: [] };
  p.price = t.price || (d.price && +String(d.price).replace(/,/g, '') ? `${SIGN[d.currency] ?? (d.currency ? `${d.currency} ` : '$')}${(+String(d.price).replace(/,/g, '')).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '');
  const crumbs = d.crumbs.length > 1 ? d.crumbs : t.crumbs, end = words(crumbs[crumbs.length - 1] || ''), name = words(p.title);
  p.crumbs = end && (end === name || (end.length > 12 && name.startsWith(end.slice(0, 24))) || (d.name && end === words(d.name))) ? crumbs.slice(0, -1) : crumbs;
  if (d.tables.length > 1 && d.tables.length >= t.specs.length * 0.6) p.specs = d.tables.map(s => ({ ...s, group: GENERIC.test(words(s.group)) || words(s.group) === name ? '' : s.group }));
  p.specs = p.specs.filter((s, i, a) => a.findIndex(o => words(o.name) === words(s.name) && o.value === s.value) === i);
  // The data often holds only the start of the description, cut for search engines.
  if (words(d.html).length > words(t.description).length * 0.8 || !t.description) p.description = d.html || t.description;
  p.docs = (d.docs.length ? d.docs : t.docs).filter((x, i, a) => a.findIndex(o => o.file === x.file && (x.file || o.name === x.name)) === i).slice(0, 20);
  return p;
}

/** Opens a product page and returns `{ product }`. */
async function fromPage(context, url, opts) {
  const page = await context.newPage(), job = {};
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.setViewport({ width: 1366, height: 900 });
  await page.evaluateOnNewDocument(inPage.prepare);
  await open(page, url, opts, job);
  if (wentElsewhere(url, page.url()) && !/\/products?\//i.test(new URL(page.url()).pathname)) throw new UserError('ELSEWHERE', 'The site opened a different page for this link. Use the link of one product.');
  await settle(page.evaluate(inPage.scrollThrough, 90), 25000, job);
  const before = page.url();
  await page.evaluate(inPage.hiddenSections, true).catch(() => {});
  if (page.url().split('#')[0] !== before.split('#')[0]) await open(page, url, opts, job);
  await page.evaluate(inPage.cleanPage).catch(() => {});
  await page.evaluate(() => scrollTo(0, 0));
  const said = await page.evaluate(collect), p = combine(said, url);
  const found = await page.evaluate(inPage.productPhotos).catch(() => []), photos = found.filter(u => !/logo/i.test(new URL(u).pathname.split('/').pop())), links = photos.length ? photos : found.length ? found : [said.photo].filter(u => /^https?:/.test(u || ''));
  // Loaded in the same visit, so the photos of a locked store work too.
  for (const link of links.slice(0, 12)) {
    const got = await page.goto(link, { waitUntil: 'load', timeout: 20000 }).then(r => (r && r.ok() ? r.buffer() : null)).then(b => b && sheet.keepImage(b), () => null);
    if (got && got.w >= 120 && got.h >= 120 && !p.images.some(i => i.id === got.id)) p.images.push({ name: decodeURIComponent(new URL(link).pathname.split('/').pop()), url: link, ...got });
  }
  await page.close().catch(() => {});
  if (!some(p)) throw new UserError('EMPTY', 'No product was found on that page. Use the link of one product, or a screenshot or PDF of it.');
  return { product: p };
}

/** A link that leads straight to a file, such as a data sheet. Null when it is a page. */
async function fileAt(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(40000), headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36' } });
    if (!res.ok || !/pdf|image\/|octet-stream/i.test(res.headers.get('content-type') || '') || +res.headers.get('content-length') > 60e6) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch (e) { return null; }
}

module.exports = { fromPage, fileAt };
