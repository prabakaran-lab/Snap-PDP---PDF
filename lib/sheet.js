const crypto = require('crypto');
const fs = require('fs');
const path = require('path').posix;
const JSZip = require('jszip');
const sharp = require('sharp');
const store = require('./store');
const { UserError } = require('./errors');

// Reads product data from an Excel or CSV file and works out by itself what each column means.

const decode = s => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (m, d, h, n) => (d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n.toLowerCase()]))
  .replace(/_x([\dA-F]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/\r\n?/g, '\n');
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m => [m[1], decode(m[2] ?? m[3])]));
const texts = xml => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => decode(m[1])).join('');
const column = ref => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const MAX_ROWS = 2000, MAX_COLS = 1000;

async function workbook(buf) {
  const zip = await JSZip.loadAsync(buf);
  const read = async name => { const f = zip.file(name.replace(/^\//, '')); return f ? f.async('string') : ''; };
  const links = async part => {
    const xml = await read(path.join(path.dirname(part), '_rels', `${path.basename(part)}.rels`)), out = {};
    for (const [tag] of xml.matchAll(/<Relationship\b[^>]*>/g)) { const a = attrs(tag); out[a.Id] = a.Target.startsWith('/') ? a.Target.slice(1) : path.join(path.dirname(part), a.Target); }
    return out;
  };
  const book = await read('xl/workbook.xml');
  if (!book) throw new Error('no workbook');
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => texts(m[1] || ''));
  const rel = await links('xl/workbook.xml'), sheets = [];
  for (const [tag] of book.matchAll(/<sheet\b[^>]*>/g)) {
    const a = attrs(tag), part = rel[a['r:id']];
    if (!part || a.state === 'hidden' || a.state === 'veryHidden') continue;
    const xml = await read(part), rows = [];
    for (const [, rowTag, body] of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const r = (+attrs(rowTag).r || rows.length + 1) - 1, row = [];
      if (r >= MAX_ROWS) break;
      for (const [, cellTag, inner = ''] of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const c = attrs(cellTag), at = c.r ? column(c.r) : row.length;
        if (at >= MAX_COLS) continue;
        const v = (/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
        let value = c.t === 's' ? shared[+v] : c.t === 'inlineStr' ? texts(inner) : c.t === 'b' ? (v === '1' ? 'Yes' : 'No') : c.t === 'e' ? '' : decode(v || '');
        if (!c.t && /^-?[\d.]+(e[+-]?\d+)?$/i.test(value) && /\.\d{10,}|e/i.test(value)) value = String(+(+value).toPrecision(12));
        row[at] = (value || '').trim();
      }
      rows[r] = Array.from(row, x => x || '');
    }
    const images = [], rels = await links(part), drawing = /<drawing\b[^>]*r:id="([^"]+)"/.exec(xml);
    if (drawing && rels[drawing[1]]) {
      const d = await read(rels[drawing[1]]), pics = await links(rels[drawing[1]]);
      for (const [, , anchor] of d.matchAll(/<(?:\w+:)?(twoCellAnchor|oneCellAnchor)\b[^>]*>([\s\S]*?)<\/(?:\w+:)?\1>/g)) {
        const at = k => +(new RegExp(`<(?:\\w+:)?from>[\\s\\S]*?<(?:\\w+:)?${k}>(\\d+)<`).exec(anchor) || [])[1], id = (/r:embed="([^"]+)"/.exec(anchor) || [])[1];
        const file = id && pics[id] && zip.file(pics[id]);
        if (file) images.push({ row: at('row'), col: at('col'), buf: await file.async('nodebuffer') });
      }
    }
    sheets.push({ name: a.name, rows: Array.from(rows, x => x || []), images });
  }
  return sheets;
}

function csv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.slice(0, (text.indexOf('\n') + 1 || text.length)), sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep || c === '\n') { rows[rows.length - 1].push(cell.replace(/\r$/, '').trim()); cell = ''; if (c === '\n') { if (rows.length > MAX_ROWS) break; rows.push([]); } }
    else cell += c;
  }
  rows[rows.length - 1].push(cell.trim());
  return [{ name: 'CSV', rows, images: [] }];
}

// ── What a column is ──
const plain = s => s.toLowerCase().replace(/<[^>]*>/g, '').replace(/\(.*?\)/g, ' ').replace(/[^a-z\d]+/g, ' ').trim();
const KNOWN = [
  ['part', /^(supplier|mfr|mfg|manufacturer|vendor|rs|altiusnxt)?\s*(part|stock|item|model|catalog|catalogue|product)\s*(number|no|num|code|id)$|^(sku|mpn|variant sku|article number)$/],
  ['url', /^(product |page |source )?(url|link)$/],
  ['handle', /^handle$/],
  ['collection', /^(custom )?collections?$/],
  ['title', /^(product |cover |cover page |item |page |web |seo )?(title|name)$|^(h1|product)$/],
  ['category', /^(header|category|categories|common name|product common name|product category|sub ?category|type|product type|family)$/],
  ['crumbs', /^(bread ?crumbs?|category path|navigation path|taxonomy|hierarchy|path)$/],
  ['crumb', /^(category|bread ?crumb|level|l|category level|taxonomy level)\s*(level\s*)?\d$/],
  ['description', /^(product |long |marketing |full |detailed |web |item )*(description|overview|body|body html|details)$/],
  ['short', /^short description$|^summary$/],
  ['descriptionTitle', /^(product )?description title$/],
  ['features', /^(key |product )?(features?|feature list|bullets?|bullet points?|features benefits|features and benefits|highlights)$/],
  ['feature', /^(key )?(feature|bullet|bullet point|highlight)\s*(bullet\s*)?\d+$/],
  ['applications', /^(applications?|uses)$/],
  ['brand', /^(brand|brand name|manufacturer|manufacturer name|mfr name|mfg name|vendor)$/],
  ['price', /^(price|variant price|list price|selling price|unit price)$/],
  ['image', /\b(image|images|photo|photos|picture|pictures|diagram|diagrams|drawing|contact view|img)\b/],
  // What a store's export says about the store itself, not about the product.
  ['skip', /^((tags )?command|(created|updated|published) at|published scope|template suffix|total inventory qty|top row|smart collections|inventory .*|s ?no|sl ?no|sr ?no|id|row|status|published|remarks?|comments?|qty|quantity|image position|image alt text|tags|cover tagline|seo description|variant .*|option\d .*|gift card|feature list type)$/]
];
const attr = key => {
  const m = /^(?:attribute|attributes|attr|spec|specification|technical specification|property)?\s*(\d+)?\s*(name|label|key|value|values|uom|unit|units|group|section|heading)\s*(\d+)?$/.exec(key);
  if (!m || !/^(attr|spec|tech|prop)/.test(key)) return null;
  return { part: /name|label|key/.test(m[2]) ? 'name' : /value/.test(m[2]) ? 'value' : /uom|unit/.test(m[2]) ? 'unit' : 'group', n: +(m[1] || m[3] || 0) };
};
const DOCS = /^(documents?|spec(ification)? sheet|data ?sheet|technical data sheet|catalog(ue)?|brochure|(owner|user|installation|product)?s? ?manual|drawing sheet|instructions?|certifications?|certificates?|safety data sheet|sds|msds|warranty)$/;
/** The name of an extra field of a store export, "Metafield: custom.spec_sheet [type]", in plain words. */
const metafield = heading => /^(variant |collection )?metafield:\s*([\w-]+)\.([\w-]+)/i.exec(heading);
const nameOf = heading => { const m = metafield(heading); return m ? m[3].replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase()) : strip(heading); };
/** The meaning of a heading. Sheets with an old and a new column use the new one. */
function meaning(heading) {
  const field = metafield(heading);
  if (field) {
    const [, of, space, name] = field;
    if (/collection/i.test(of || '')) return { is: /parent/i.test(name) ? 'parent' : /level/i.test(name) ? 'level' : 'skip' };
    if (of || !/^custom$/i.test(space) || /^video$/i.test(name)) return { is: 'skip' };
    return meaning(name.replace(/[-]+/g, '_'));
  }
  let key = plain(heading.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'));
  if (!key) return null;
  if (/^(old|existing|current|before|original|source)\b/.test(key) && !/^source url/.test(key)) return { is: 'skip' };
  key = key.replace(/^(new|updated|enriched|revised|final|after|enhanced|optimized|optimised|suggested)\s+/, '').replace(/\s+(new|updated|enriched|revised|final|after)$/, '');
  if (key === 'variant json') return { is: 'json' };
  const a = /^(uom|unit of measure|units?)$/.test(key) ? { part: 'unit', n: 0 } : attr(key);
  if (a) return { is: 'attr', ...a };
  if (DOCS.test(key)) return { is: 'doc', unknown: true };
  const hit = KNOWN.find(([, test]) => test.test(key));
  return hit ? { is: hit[0] } : { is: 'spec', unknown: true };
}

const isFile = v => /^\S[^<>\n]*\.(pdf|docx?|xlsx?|zip|dwg|dxf|step|stp)(\?\S*)?$/i.test(v);
const isImage = v => !isFile(v) && /^(https?:\/\/\S+|[^<>\n]{1,200})\.(jpe?g|png|webp|gif|avif|tiff?|bmp)(\?\S*)?$/i.test(v) || /^https?:\/\/\S*\/(images?|cdn|media|files)\/\S+$/i.test(v);
const strip = v => decode(v.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Text or HTML of a list, as its points. */
const points = v => {
  const li = [...v.matchAll(/<li\b[^>]*>([\s\S]*?)(?=<\/li>|<li\b|<\/ul>|$)/gi)].map(m => m[1].trim());
  return (li.length ? li : v.replace(/<br\s*\/?>/gi, '\n').split(/\n|•|\|/)).map(s => s.replace(/^\s*[-*•·]\s*/, '').trim()).filter(Boolean);
};

const blank = () => ({ part: '', url: '', title: '', brand: '', price: '', category: '', crumbs: [], description: '', features: [], applications: [], images: [], specs: [], docs: [], tree: [] });

function json(p, value, label) {
  let j;
  try { j = JSON.parse(value); } catch (e) { return false; }
  for (const block of Array.isArray(j) ? j : [j]) {
    if (!block || typeof block !== 'object') continue;
    const group = String(block.section || block.title || strip(label).replace(/\(.*\)/, '').trim() || '');
    if (Array.isArray(block.rows)) {
      for (const r of block.rows) {
        if (Array.isArray(r)) {
          // A table of variants: the column of this product is the one with its own number above it.
          const ids = ((block.headerRows || []).map(h => h.values).filter(Array.isArray)[0] || []).map(String), at = Math.max(0, ids.findIndex(x => x && plain(x) === plain(p.part)));
          if (r[0] && r[at + 1] != null) p.specs.push({ group: 'Variants', name: String(r[0]), value: String(r[at + 1]) });
        } else if (r && r.label) p.specs.push({ group, name: String(r.label), value: String(r.value ?? '') });
      }
    } else for (const [k, v] of Object.entries(block)) if (['string', 'number', 'boolean'].includes(typeof v)) p.specs.push({ group, name: k, value: String(v) });
  }
  return true;
}

const fileName = v => { const s = v.split('?')[0]; try { return decodeURIComponent(s).split(/[\\/]/).pop(); } catch (e) { return s.split(/[\\/]/).pop(); } };

/** Puts one cell where it belongs. `at` collects attribute columns that belong together. */
function take(p, m, label, value, at) {
  if (!m || !value || m.is === 'skip') return;
  if (m.is === 'attr') { (at[m.n] = at[m.n] || {})[m.part] = value; return; }
  if (/^\s*[[{]/.test(value) && json(p, value, label)) return;
  const files = value.split(/[\s,;|]+(?=https?:)|\s*[\n;|]\s*/).map(v => v.replace(/,$/, '').trim()).filter(Boolean);
  if (files.every(isFile) || (m.is === 'doc' && files.every(v => /^https?:\/\/\S+$/.test(v) && !isImage(v)))) {
    for (const v of files) p.docs.push({ name: m.is === 'image' || m.is === 'url' ? 'Document' : nameOf(label), file: fileName(v) });
    return;
  }
  if (m.is === 'doc') m = { is: 'spec' };
  if (m.is === 'spec' && isImage(value)) m = { is: 'image' };
  switch (m.is) {
    case 'part': if (p.part && p.part !== value) p.specs.push({ group: '', name: label, value }); else p.part = value; break;
    case 'title': if (!p.title) p.title = strip(value.split(/\n/)[0]).slice(0, 400); break;
    case 'category': if (/[>|]|\s\/\s/.test(value)) p.crumbs.push(...split(value)); else if (!p.category) p.category = strip(value); break;
    case 'crumbs': p.crumbs.push(...split(value)); break;
    case 'crumb': p.crumbs.push(strip(value)); break;
    case 'description': p.description = p.description && p.description !== value ? `${p.description}\n\n${value}` : value; break;
    case 'short': p.short = value; break;
    case 'features': p.features.push(...points(value)); break;
    case 'feature': p.features.push(value); break;
    case 'applications': p.applications.push(...points(value)); break;
    case 'image': for (const v of value.split(/\s*[\n;|]\s*|\s*,\s*(?=https?:|[^\s,]+\.(?:jpe?g|png|webp))/i)) if (v && isImage(v)) p.images.push({ name: fileName(v), url: /^https?:/i.test(v) ? v : '' }); break;
    case 'spec': if (value.length < 600) p.specs.push({ group: '', name: nameOf(label), value }); break;
    case 'collection': case 'level': case 'parent': at.tree = { ...at.tree, [m.is]: strip(value) }; break;
    case 'handle': p.handle = value; break;
    case 'url': case 'brand': case 'price': if (!p[m.is]) p[m.is] = value; break;
  }
}
const split = v => strip(v.replace(/<\/(li|a)>/gi, ' > ')).split(/\s*(?:>|»|›|\||\s\/\s|\n)\s*/).map(s => s.trim()).filter(Boolean);

function close(p, at) {
  if (at.tree && at.tree.collection) p.tree.push(at.tree);
  delete at.tree;
  for (const k of Object.keys(at).sort((a, b) => a - b)) {
    const { name, value, unit = '', group = '' } = at[k];
    if (name && value) p.specs.push({ group, name, value: unit && !value.endsWith(unit) ? `${value} ${unit}` : value });
  }
}

/** The collections of a product from the widest to the narrowest. Each can name its parent, its level, or neither. */
function pathOf(tree) {
  const same = (a, b) => Boolean(a && b) && plain(a) === plain(b), list = tree.map(t => ({ ...t, level: parseInt(t.level, 10) || 0 }));
  if (!list.some(t => t.level || t.parent)) return list.map(t => t.collection);
  let at = list.reduce((a, b) => (b.level > a.level || (b.level === a.level && same(b.parent, a.collection)) ? b : a));
  const out = [at.collection];
  while (out.length < 12) {
    const above = at.parent ? list.find(t => same(t.collection, at.parent)) || { collection: at.parent, level: 0 } : at.level > 1 && list.find(t => t.level === at.level - 1);
    if (!above || out.some(n => same(n, above.collection))) break;
    out.unshift(above.collection);
    at = above;
  }
  return out;
}

function products(sheet) {
  const rows = sheet.rows, sure = r => (r || []).filter(c => { const m = c && c.length < 80 && !/^https?:/.test(c) ? meaning(c) : null; return m && !m.unknown; }).length;
  let head = -1, best = 1;
  rows.slice(0, 12).forEach((r, i) => { const s = sure(r); if (s > best) { best = s; head = i; } });
  const list = [], photos = (r, c, p) => { for (const i of sheet.images) if (i.row === r && (c == null || i.col === c)) p.images.push({ name: 'Picture from the sheet', buf: i.buf }); };

  // "Field | Value" sheets go down instead of across.
  const down = rows.filter(r => r[0] && r[1]).filter(r => { const m = r[0].length < 80 ? meaning(r[0]) : null; return m && !m.unknown; }).length;
  if (down >= 2 && down > best) {
    const top = rows.findIndex(r => r[0] && meaning(r[0]) && !meaning(r[0]).unknown), width = Math.max(...rows.map(r => r.length));
    const names = rows.slice(0, top + 1).find(r => /^(field|fields|attribute|attributes|name|column|property)$/i.test(r[0] || '')) || [];
    let columns = Array.from({ length: width - 1 }, (_, i) => i + 1).filter(c => rows.some(r => r[c]));
    const fresh = columns.filter(c => /\b(new|after|updated|enriched|revised|final)\b/i.test(names[c] || ''));
    if (fresh.length) columns = fresh;
    for (const c of columns) {
      const p = blank(), at = {};
      rows.forEach((r, i) => { if (r[0] && r !== names) take(p, meaning(r[0]), r[0], r[c] || '', at); photos(i, c, p); });
      close(p, at);
      list.push(p);
    }
    return list;
  }
  if (head < 0) return [];
  let labels = rows[head], first = head + 1;
  const means = labels.map(c => (c ? meaning(c) : null));
  // A second heading row with friendlier names.
  if (sure(rows[first]) >= 2 && sure(rows[first]) >= best * 0.4 && !(rows[first] || []).some(c => c.length > 80)) {
    labels = rows[first].map((c, i) => c || labels[i] || '');
    labels.forEach((c, i) => { if (c && (!means[i] || means[i].unknown)) means[i] = meaning(c); });
    first++;
  }
  // "New title" wins over a plain "Title" beside it.
  const order = labels.map((c, i) => i).sort((a, b) => /^(new|updated|enriched|revised|final)\b/i.test(labels[b] || '') - /^(new|updated|enriched|revised|final)\b/i.test(labels[a] || '') || a - b);
  const width = Math.max(labels.length, 0);
  let last = null;
  for (let i = first; i < rows.length; i++) {
    const r = rows[i] || [];
    if (!r.some(Boolean) && !sheet.images.some(x => x.row === i)) continue;
    const p = blank(), at = {};
    for (const c of order) if (c < width) take(p, means[c], labels[c], r[c] || '', at);
    close(p, at);
    photos(i, null, p);
    // Rows that only continue the product above, such as more photos or one specification per row.
    const same = last && ((!p.part && !p.title) || (p.part && p.part === last.part && (!p.title || p.title === last.title)) || (!p.title && ((p.url && p.url === last.url) || (p.handle && p.handle === last.handle))));
    if (same) merge(last, p); else { list.push(p); last = p; }
  }
  return list;
}
function merge(a, b) {
  for (const k of ['part', 'url', 'title', 'brand', 'price', 'category', 'description', 'short']) if (!a[k] && b[k]) a[k] = b[k];
  for (const k of ['crumbs', 'features', 'applications', 'images', 'specs', 'docs', 'tree']) a[k].push(...b[k]);
}

async function readSheet(buf, name) {
  let sheets;
  try {
    if (buf.subarray(0, 4).toString('latin1') === 'PK\x03\x04') sheets = await workbook(buf);
    else if (buf[0] === 0xd0 && buf[1] === 0xcf) throw new UserError('SHEET', 'This is an old or locked Excel file. Open it in Excel, save it as .xlsx without a password, and add it again.');
    else sheets = csv(new TextDecoder(buf[0] === 0xff && buf[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(buf));
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError('SHEET', "This sheet couldn't be read. Save it as .xlsx or .csv and add it again.");
  }
  const out = [];
  for (const s of sheets) for (const p of products(s)) {
    const twin = p.part && out.find(x => plain(x.part) === plain(p.part));
    if (twin) merge(twin, p); else out.push(p);
  }
  const seen = key => { const set = new Set(); return x => { const k = key(x); return !set.has(k) && set.add(k); }; };
  const list = out.map(p => {
    if (!p.description && p.short) p.description = p.short;
    delete p.short;
    if (!p.crumbs.length) p.crumbs = pathOf(p.tree);
    delete p.tree;
    p.url = p.url || p.handle || '';
    delete p.handle;
    p.docs = p.docs.filter(seen(d => d.file)).slice(0, 20);
    if (!p.crumbs.length && p.category) p.lastCrumb = p.category;
    p.specs = p.specs.filter(s => s.value && s.value !== '-').filter(seen(s => `${plain(s.name)}|${s.value}`)).slice(0, 400);
    p.images = p.images.filter(i => i.buf || i.name).filter(seen(i => i.buf || i.url || i.name.toLowerCase())).slice(0, 24);
    p.features = p.features.filter(seen(String)).slice(0, 60);
    p.crumbs = p.crumbs.filter(seen(String)).slice(0, 12);
    return p;
  }).filter(p => p.title || p.description || p.specs.length || p.images.length || p.features.length);
  if (!list.length) throw new UserError('SHEET', `No product data was found in ${name || 'this sheet'}. Use a heading row such as Title, Description, Image and Attribute Name 1.`);
  return list.slice(0, 500);
}

// ── What one PDF takes from the sheet ──
const line = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const lines = (v, many, n) => (Array.isArray(v) ? v.map(x => line(x, n)).filter(Boolean).slice(0, many) : []);
const ID = /^[a-f\d]{40}$/;
/** Product data sent by the screen, cut down to what the page can use. Null when there is nothing in it. */
function cleanContent(c) {
  if (!c || typeof c !== 'object') return null;
  const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  const out = {
    showPrice: c.showPrice === true,
    whole: c.whole === true, // all about another product, so nothing of the old one should stay
    part: line(c.part, 120), brand: line(c.brand, 120), price: line(c.price, 40), title: line(c.title, 400), crumbs: lines(c.crumbs, 12, 200), lastCrumb: line(c.lastCrumb, 200),
    description: line(c.description, 30000), features: lines(c.features, 60, 2000), applications: lines(c.applications, 60, 2000),
    specs: list(c.specs).slice(0, 400).map(s => ({ group: line(s.group, 120), name: line(s.name, 200), value: line(s.value, 2000) })).filter(s => s.name && s.value),
    docs: list(c.docs).slice(0, 20).map(d => ({ name: line(d.name, 120).replace(/(\s+(pdf file|open|view|download))+\W*$/i, ''), file: line(d.file, 200) })).filter(d => d.name),
    images: list(c.images).slice(0, 24).map(i => ({ id: ID.test(i.id) ? i.id : '', url: /^https?:\/\//i.test(i.url) ? line(i.url, 2000) : '', name: line(i.name, 300) })).filter(i => i.id || i.url || i.name)
  };
  return ['title', 'description', 'lastCrumb', 'price', 'part', 'brand'].some(k => out[k]) || ['crumbs', 'features', 'applications', 'specs', 'docs', 'images'].some(k => out[k].length) ? out : null;
}

const MAX_IMAGE = 25 * 1048576;
const fileOf = id => store.workPath('sheet-', id);
/** Keeps a photo under the fingerprint of its content, so the same one is stored once. Null when it is no picture. */
async function keepImage(buf) {
  try {
    const m = await sharp(buf, { limitInputPixels: false }).metadata();
    if (!['jpeg', 'png', 'webp', 'gif', 'tiff', 'heif', 'svg'].includes(m.format) || m.width < 8) return null;
    if (m.format === 'svg') buf = await sharp(buf, { density: 300 }).png().toBuffer();
    else if (['tiff', 'heif', 'gif'].includes(m.format) || Math.max(m.width, m.height) > 4500) {
      const img = sharp(buf, { limitInputPixels: false }).rotate().resize({ width: 4000, height: 4000, fit: 'inside', withoutEnlargement: true });
      buf = await (m.hasAlpha ? img.png() : img.jpeg({ quality: 95, chromaSubsampling: '4:4:4' })).toBuffer();
    }
    const id = crypto.createHash('sha1').update(buf).digest('hex');
    if (!fs.existsSync(fileOf(id))) fs.writeFileSync(fileOf(id), buf);
    const now = await sharp(buf).metadata();
    return { id, w: now.width, h: now.height };
  } catch (e) { return null; }
}
/** Loads a photo the sheet links to. Null when the link gives no picture. */
async function fetchImage(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36' } });
    if (!res.ok || +res.headers.get('content-length') > MAX_IMAGE) return null;
    const parts = [];
    let size = 0;
    for await (const part of res.body) { size += part.length; if (size > MAX_IMAGE) return null; parts.push(part); }
    return await keepImage(Buffer.concat(parts));
  } catch (e) { return null; }
}
const image = id => { try { return ID.test(id) ? fs.readFileSync(fileOf(id)) : null; } catch (e) { return null; } };
/** The photo files of one product in order, with the number that could not be loaded. Fetches what is not here yet. */
async function imagesFor(content) {
  const files = await Promise.all(content.images.map(async i => {
    const here = image(i.id);
    if (here) return here;
    // Only a file name, and the file was not added.
    if (!i.url) return undefined;
    const got = await fetchImage(i.url);
    i.id = got ? got.id : '';
    return got ? image(got.id) : null;
  }));
  return { files: files.filter(Boolean), lost: files.filter(f => f === null).length, named: files.filter(f => f === undefined).length };
}
const typeOf = buf => (buf[0] === 0xff ? 'image/jpeg' : buf.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : 'image/png');

module.exports = { readSheet, cleanContent, keepImage, fetchImage, image, imagesFor, typeOf };
