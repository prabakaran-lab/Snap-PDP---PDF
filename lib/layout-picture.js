const sharp = require('sharp');
const { readLayout, pieces } = require('./read-layout');
const { wordsIn, photoBox, cut } = require('./read-product');
const { UserError } = require('./errors');

// Makes a page out of a picture of a product page: the top and the bottom stay as they are in the picture, and the
// product between them becomes real text and boxes in the same places and colours. New product data can then be put into it.

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FOOT = /©|copyright|all rights reserved|privacy policy|terms (of|and|&)|quick links|newsletter|subscribe|follow us|contact us|about us|customer service|my account|opening hours|collections$/i;
const MORE = /frequently|related|similar|you may|also (like|bought|viewed)|recently|recommended|most viewed|best sell|customers? (also|who)|reviews?\b|ratings?\b|videos?\b|this month|featured products|fast .*delivery/i;
const BUTTON = /^\W*(?:\p{L}{1,2} )?(add to ?(?:cart|basket|quote|bag)|request (?:for |a )?quote|buy (?:it )?now|enquire(?: now)?|get a quote|add to enquiry)\W*$/iu;

/** `content` is the data that will go in. When it is a whole product, what it doesn't say is left out from the start. */
async function layoutPage(buf, content = {}) {
  const file = await sharp(buf, { limitInputPixels: false }).rotate().flatten({ background: '#fff' }).png({ compressionLevel: 1 }).toBuffer().catch(() => null);
  if (!file) throw new UserError('BAD_IMAGE', "This image couldn't be read. Save it as PNG or JPG and try again.");
  const meta = await sharp(file, { limitInputPixels: false }).metadata();
  // Screens with double density give pictures with twice the pixels.
  const W = meta.width > 2200 ? Math.round(meta.width / Math.round(meta.width / 1440)) : Math.max(1024, meta.width), k = W / meta.width, H = Math.round(meta.height * k);
  const [found, photo] = await Promise.all([wordsIn(file), photoBox(file)]);
  if (!found) throw new UserError('BAD_IMAGE', 'A picture can only be used as the layout on Windows 10 or later. Use the link of the page instead.');
  const scale = b => ({ ...b, x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k }), pic = photo && scale(photo);
  const words = found.map(scale).filter(w => !pic || !(w.x + w.w / 2 > pic.x && w.x + w.w / 2 < pic.x + pic.w && w.y + w.h / 2 > pic.y && w.y + w.h / 2 < pic.y + pic.h));
  const p = readLayout([{ w: W, h: H, words }], 0.95, true), { at } = p, text = pieces(words, 0.95);
  if (!at || !at.title) throw new UserError('BAD_IMAGE', 'No product page was recognised in this picture. Use a screenshot of the whole page, or its link.');

  if (content.whole) for (const key of ['price', 'brand', 'part']) if (!content[key]) p[key] = '';

  // ── Colours ──
  const { data } = await sharp(file, { limitInputPixels: false }).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const dot = (x, y) => { const i = (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 3; return [data[i], data[i + 1], data[i + 2]]; };
  const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]), css = c => `rgb(${c.map(Math.round).join(',')})`;
  /** The colour behind the words of a box, the colour of the words, and how much of the box they fill. */
  const look = b => {
    const counts = new Map(), dots = [];
    for (let y = b.y - 2; y < b.y + b.h + 2; y++) for (let x = b.x - 3; x < b.x + b.w + 3; x++) { const c = dot(x, y), key = c.map(v => v >> 3).join(); dots.push(c); const n = counts.get(key) || { n: 0, c }; n.n++; counts.set(key, n); }
    const back = [...counts.values()].sort((a, z) => z.n - a.n)[0].c, ink = dots.map(c => [far(c, back), c]).sort((a, z) => z[0] - a[0]), top = ink.slice(0, Math.max(1, Math.round(ink.length * 0.04)));
    return { back, color: [0, 1, 2].map(i => top.reduce((s, t) => s + t[1][i], 0) / top.length), fill: ink.filter(t => t[0] > 180).length / ink.length };
  };
  const calm = y => { const a = dot(2, y); let n = 0; for (let x = 0; x < W; x += 2) if (far(dot(x, y), dot(x + 2, y)) > 12) n++; return n <= 6 && a; };
  /** The calm row closest to `y`, going up, but not above `least`. */
  const gap = (y, least) => { for (let r = Math.round(y); r >= least; r--) if (calm(r)) return r; return Math.round(Math.max(least, y)); };

  // ── Where the product starts and ends ──
  if (!at.crumbs) {
    // Breadcrumbs the text recognition didn't see still show as one low band of ink between the menu and the product.
    const low = Math.min(at.title.y, pic ? pic.y : 1e9), high = Math.max(0, ...text.filter(s => s.y + s.h < low - 2).map(s => s.y + s.h));
    for (let y = Math.round(low) - 4, end = 0; y > high; y--) {
      const ink = !calm(y);
      if (ink && !end) end = y;
      if (!ink && end) { if (end - y >= 8 && end - y <= 26) at.crumbs = { x: Math.min(at.title.x, pic ? pic.x : 1e9), y: y + 1, w: W * 0.2, h: end - y }; if (end - y > 5) break; end = 0; }
    }
  }
  const start = Math.min(at.crumbs ? at.crumbs.y : 1e9, at.title.y, pic ? pic.y : 1e9, at.brand ? at.brand.y : 1e9);
  const above = Math.max(0, ...text.filter(s => s.y + s.h < start - 2).map(s => s.y + s.h)), head = start > 40 ? gap(start - 8, above) : 0;
  const body = Math.max(at.title.y + at.title.h, pic ? pic.y + pic.h * 0.6 : 0, ...at.sections.map(s => s.y + s.h));
  const ends = text.filter(s => s.y > body && s.t.length < 60 && (MORE.test(s.t) || FOOT.test(s.t))).sort((a, b) => a.y - b.y)[0];
  let foot = H;
  if (ends) {
    // Up to the empty space above the block this line belongs to.
    let y = ends.y;
    for (const s of text.filter(s => s.y < ends.y && s.y > body).sort((a, b) => b.y - a.y)) { if (y - s.y - s.h > 34 || MORE.test(ends.t)) break; y = Math.min(y, s.y); }
    foot = gap(y - 14, body);
  }
  const strip = async (y0, y1) => {
    if (y1 - y0 < 12) return '';
    const parts = [];
    for (let y = y0; y < y1; y += 1600) {
      const top = Math.round(y / k), rows = Math.min(meta.height, Math.round(Math.min(y1, y + 1600) / k)) - top;
      if (rows > 0) parts.push(`<img alt="" src="data:image/png;base64,${(await sharp(file, { limitInputPixels: false }).extract({ left: 0, top, width: meta.width, height: rows }).resize(meta.width * 2, rows * 2, { fit: 'fill', kernel: 'lanczos3' }).sharpen({ sigma: 1, m1: 0.8, m2: 1.4 }).png().toBuffer()).toString('base64')}" style="display:block;width:${W}px;height:${rows * k}px">`);
    }
    return parts.join('');
  };

  // ── The product ──
  const t = look(at.title), page = dot(5, at.title.y), card = far(t.back, page) > 9, line = 'rgba(128,128,128,.28)';
  const edge = Math.max(24, Math.min(W * 0.22, ...[pic, at.title, at.crumbs].filter(Boolean).map(b => b.x)));
  const size = Math.max(20, Math.min(W / 26, at.title.line / 0.98)), small = Math.max(14, Math.min(W / 78, at.body / 0.86));
  const long = text.filter(s => s.y > at.title.y + at.title.h && s.y < foot).sort((a, b) => b.t.length - a.t.length)[0], words1 = long && long.t.length > 25 ? look(long) : t;
  const beside = pic && Math.min(pic.y + pic.h, at.title.y + at.title.h + 400) > Math.max(pic.y, at.title.y), first = pic && pic.x < at.title.x;
  const inside = W - 2 * edge - (card ? 40 : 0);
  const share = beside && first && at.title.x - edge > inside * 0.25 && at.title.x - edge < inside * 0.65 ? at.title.x - edge - 36 : inside * 0.42;
  const paint = b => { const c = look(b); return far(c.color, c.back) > 90 ? css(c.color) : css(t.color); };
  const buttons = [];
  for (const s of text.filter(s => BUTTON.test(s.t) && s.y > at.title.y && s.y < at.title.y + 900)) {
    const c = look(s), name = BUTTON.exec(s.t)[1].replace(/\bto ?(?=\w)/i, 'to ');
    if (far(c.back, t.back) < 60 || buttons.length > 1 || buttons.some(b => b.name === name)) continue;
    const mid = s.y + s.h / 2;
    let l = s.x, r = s.x + s.w, u = s.y, d = s.y + s.h;
    while (l > 0 && far(dot(l - 1, u - 3), c.back) < 40) l--; while (r < W && far(dot(r + 1, u - 3), c.back) < 40) r++;
    while (u > mid - 40 && far(dot(s.x - 3, u - 1), c.back) < 40) u--; while (d < mid + 40 && far(dot(s.x - 3, d + 1), c.back) < 40) d++;
    buttons.push({ name, html: `<span class="buy" style="background:${css(c.back)};color:${far(c.color, c.back) > 120 ? css(c.color) : '#fff'};min-width:${Math.min(440, Math.max(120, r - l))}px;min-height:${Math.max(36, d - u)}px">${esc(name)}</span>` });
  }
  const rich = s => { let list = false, out = ''; for (const l of String(s).split('\n').filter(Boolean)) { const dotted = l.startsWith('• '); if (dotted !== list) { out += dotted ? '<ul>' : '</ul>'; list = dotted; } out += dotted ? `<li>${esc(l.slice(2))}</li>` : `<p>${esc(l)}</p>`; } return out + (list ? '</ul>' : ''); };
  const bullets = l => `<ul>${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`, titled = (kind, name) => `<h2>${esc((at.sections.find(s => s.kind === kind) || {}).t || name)}</h2>`;
  const trail = p.crumbs.length || at.crumbs ? [...(p.crumbs.length ? p.crumbs : ['Home']), p.title] : [], crumbLook = at.crumbs && look(at.crumbs);
  const section = html => `<section class="part${card ? ' card' : ''}">${html}</section>`;
  const photoHtml = pic ? `<div class="photo"><img alt="${esc(p.title)}" src="data:image/png;base64,${(await cut(file, photo)).toString('base64')}"></div>` : '';
  const info = `<div class="info">${p.brand && at.brand && !at.brand.label ? `<div class="brand">${esc(p.brand)}</div>` : ''}<h1>${esc(p.title)}</h1>
    ${['part', 'brand'].filter(key => p[key] && at[key] && at[key].label).map(key => `<div class="label">${esc(at[key].label)}: <span>${esc(p[key])}</span></div>`).join('')}
    ${p.price ? `<div class="price">${esc(p.price)}</div>` : ''}${buttons.length ? `<div class="buttons">${buttons.map(b => b.html).join('')}</div>` : ''}
    ${p.description ? `<div class="text">${titled('description', 'Product Description')}<div class="product-description">${rich(p.description)}</div></div>` : ''}
    ${p.features.length ? `<div class="text">${titled('features', 'Features')}${bullets(p.features)}</div>` : ''}${p.applications.length ? `<div class="text">${titled('applications', 'Applications')}${bullets(p.applications)}</div>` : ''}</div>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(p.title)}</title><style>
*{box-sizing:border-box}html,body{margin:0}body{width:${W}px;background:${css(page)};color:${far(words1.color, words1.back) > 150 ? css(words1.color) : css(t.color)};font:400 ${small}px/1.6 'Segoe UI',Arial,sans-serif}
main{display:block;padding:0 ${edge}px 36px}nav{padding:${at.crumbs ? Math.max(10, Math.min(24, at.crumbs.y - head)) : 12}px ${edge}px 12px;font-size:${Math.max(13, small * 0.88)}px;background:${css(crumbLook ? dot(5, at.crumbs.y) : page)}}
nav ol{display:flex;flex-wrap:wrap;gap:2px 8px;margin:0;padding:0;list-style:none}nav li+li::before{content:'›';margin-right:8px;opacity:.6}nav a{color:${crumbLook ? paint(at.crumbs) : 'inherit'};text-decoration:none}nav li:last-child a{font-weight:600}
.product{display:${beside || pic ? 'grid' : 'block'};grid-template-columns:${first || !beside ? `${share}px minmax(0,1fr)` : `minmax(0,1fr) ${share}px`};gap:36px;align-items:start;margin-top:${card ? 4 : 24}px}${beside && !first ? '.photo{order:2}' : ''}
.card{background:${css(t.back)};border:1px solid ${line};border-radius:8px;padding:20px}.photo{background:#fff;border:1px solid ${line};border-radius:4px;padding:12px}.photo img{display:block;width:100%;height:${Math.round(Math.min(share, 620) - 26)}px;object-fit:contain}
h1{font-size:${size}px;line-height:1.28;font-weight:${t.fill > 0.17 ? 600 : 400};margin:0 0 10px;color:${css(t.color)}}h2{color:${css(t.color)};font-size:${Math.min(size * 0.8, Math.max(18, small * 1.25))}px;line-height:1.35;font-weight:600;margin:0 0 8px}
p{margin:0 0 .8em}ul{margin:0 0 1em;padding-left:1.4em}.brand{font-size:13px;letter-spacing:.06em;text-transform:uppercase}.label{font-size:${small * 0.95}px}.price{margin:10px 0;font-size:${at.price ? Math.max(18, Math.min(W / 34, at.price.h / 0.85)) : 26}px;line-height:1.3;font-weight:700;color:${at.price ? paint(at.price) : 'inherit'}}
.buttons{display:flex;flex-wrap:wrap;gap:12px;margin:14px 0}.buy{display:inline-flex;align-items:center;justify-content:center;padding:6px 20px;border-radius:5px;font-weight:600}.text{margin-top:20px}.part{margin-top:24px}
dl{margin:8px 0 0;columns:2;column-gap:28px;border-top:1px solid ${line}}dl div{display:grid;grid-template-columns:9fr 11fr;gap:12px;padding:7px 8px;border-bottom:1px solid ${line};break-inside:avoid}dt{font-weight:600}dd{margin:0;overflow-wrap:anywhere}
</style></head><body><header>${await strip(0, head)}</header>${trail.length > 1 ? `<nav class="breadcrumb" aria-label="Breadcrumb"><ol>${trail.map(c => `<li><a>${esc(c)}</a></li>`).join('')}</ol></nav>` : ''}
<main><div class="product${card ? ' card' : ''}">${photoHtml}${info}</div>
${p.specs.length > 1 ? section(`${titled('specs', 'Technical Specifications')}<dl>${p.specs.map(s => `<div><dt>${esc(s.name)}</dt><dd>${esc(s.value)}</dd></div>`).join('')}</dl>`) : ''}</main><footer>${await strip(foot, H)}</footer></body></html>`;
  return { html, width: W, title: p.title };
}

module.exports = { layoutPage };
