// Runs inside the page. Puts the product data of a sheet into the page's own layout: the same boxes, fonts and colours.

/**
 * `data`: { part, brand, price, title, crumbs, lastCrumb, description, features, applications, specs, images: [data URL] }.
 * Empty parts stay as they are on the page. Returns what was placed and what had no place.
 */
function applyData(data) {
  const placed = {}, missed = [], kept = [], gone = [];
  // The data is all about another product: what it doesn't say is left out, so no words of the old product stay.
  const whole = Boolean(data.whole && data.title), hide = el => {
    el.style.setProperty('display', 'none', 'important');
    // A box left with nothing to show would still take its space.
    const box = el.parentElement;
    if (box && box !== document.body && !box.querySelector('img,svg,button,input,h1') && ![...box.childNodes].some(n => (n.nodeType === 3 ? word(n.data) : n.nodeType === 1 && word(n.textContent) && getComputedStyle(n).display !== 'none'))) hide(box);
  };
  // Points written as "• one" become a real list.
  if (/^• /m.test(data.description || '') && !/<(p|ul|ol|li|div)\b/i.test(data.description)) {
    data.description = data.description.split(/\n+/).map(l => (l.startsWith('• ') ? `<li>${l.slice(2)}</li>` : `<p>${l}</p>`)).join('').replace(/(<li>.*?<\/li>)(?=<p>|$)/gs, '<ul>$1</ul>');
  }
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const low = s => clean(s).toLowerCase();
  const text = el => clean(el.textContent);
  const word = s => /[\p{L}\p{N}]/u.test(s);
  const shown = el => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden'; };
  const top = el => el.getBoundingClientRect().top + scrollY;
  const all = (sel, root = document) => [...root.querySelectorAll(sel)];
  const fontSize = el => parseFloat(getComputedStyle(el).fontSize);
  const byFont = (a, b) => fontSize(b) - fontSize(a);

  const heading = all('h1').filter(h => shown(h) && text(h) && !h.closest('header,footer,dialog')).sort(byFont)[0]
    || all('[itemprop=name],[class*=product__title],[class*=product-title],[class*=product-name]').find(e => shown(e) && text(e)) || null;
  const oldTitle = heading ? text(heading) : '';
  const OUT = 'header,footer,dialog,[role=dialog],[class*=related i],[class*=recommend i],[class*=upsell i],[class*=recently i],[id*=related i],[id*=recommend i],[class*=drawer i],[class*=review i],[id*=review i],[id*=cart i],[class*=bonus i]';
  const outside = el => { const x = el.closest(OUT); return Boolean(x && !(heading && x.contains(heading))); };

  /** Changes the words of an element and keeps everything else in it, such as icons and separators. */
  const setText = (el, value) => {
    const nodes = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (word(walk.currentNode.data) && !walk.currentNode.parentElement.closest('script,style,svg')) nodes.push(walk.currentNode);
    if (!nodes.length) { el.append(value); return; }
    const main = nodes.reduce((a, b) => (b.data.trim().length > a.data.trim().length ? b : a));
    for (const n of nodes) n.data = n === main ? `${/^\s/.test(n.data) ? ' ' : ''}${value}${/\s$/.test(n.data) ? ' ' : ''}` : '';
  };
  const fresh = el => { const c = el.cloneNode(true); [c, ...c.querySelectorAll('[id]')].forEach(x => x.removeAttribute('id')); return c; };
  /** A box with a fixed height must not cut the new text. */
  const grow = el => {
    for (let i = 0; el && el !== document.body && i < 5; el = el.parentElement, i++) {
      const s = getComputedStyle(el);
      if (el.scrollHeight > el.clientHeight + 3 && s.overflowY !== 'visible' && s.display !== 'inline') {
        for (const [k, v] of [['height', 'auto'], ['max-height', 'none'], ['-webkit-line-clamp', 'none']]) el.style.setProperty(k, v, 'important');
      }
    }
  };
  /** Goes inwards while a box holds nothing but one other box. */
  const inner = (box, stop) => {
    while (box) {
      const only = [...box.children].filter(c => word(c.textContent));
      if (only.length !== 1 || text(only[0]) !== text(box) || stop(only[0])) return box;
      [box] = only;
    }
    return box;
  };

  // ── Sections the page doesn't have yet ──
  all('[data-snap=docs]').forEach(e => e.remove()); // from an earlier run
  if (whole && heading) all('[class*=bonus i]').filter(e => shown(e) && !e.contains(heading) && !(e.parentElement && e.parentElement.closest('[class*=bonus i]'))).forEach(hide);
  /** Plain text under a heading, such as "Specifications" with one line per value, with that heading. */
  const textUnder = test => {
    for (const h of all('h2,h3,h4,h5,h6,summary,strong,b,p')) {
      if (!test.test(text(h).replace(/[:\s]+$/, '')) || outside(h) || !shown(h) || (heading && h.contains(heading))) continue;
      for (let el = h, i = 0; el && i < 2 && !(heading && el.contains(heading)); el = el.parentElement, i++) {
        const n = el.nextElementSibling;
        if (!n) continue;
        if (word(n.textContent) && shown(n) && !outside(n) && !/^H\d$/.test(n.tagName) && !n.querySelector('h1,h2,h3,h4,h5,h6,table,dl,ul,ol,form,button,img')) return { head: h, block: n };
        break;
      }
    }
    return null;
  };
  /** The part of the page that holds the title and the large photo. */
  const product = () => {
    let el = heading;
    while (el && el.parentElement && el.parentElement !== document.body && !/^(MAIN|BODY)$/.test(el.parentElement.tagName)) {
      if (all('img', el).some(i => i.getBoundingClientRect().width >= 160)) break;
      el = el.parentElement;
    }
    return el;
  };
  const anyHead = () => all('h2,h3,h4,h5').filter(h => h !== heading && shown(h) && !outside(h) && heading && Math.abs(top(h) - top(heading)) < 2500 && fontSize(h) <= fontSize(heading) && fontSize(h) >= 14 && text(h).length < 60).sort((a, b) => Math.abs(top(a) - top(heading)) - Math.abs(top(b) - top(heading)))[0];
  let last = null; // the newest section, so the next one follows it
  /** Adds a section in the page's own look. `at` is the element it stands in front of or behind. */
  const addSection = (kind, name, content, at, before) => {
    const like = anyHead(), box = document.createElement('div'), from = at || last || product(), sample = textUnder(/^((key|product|main) )*(features?|description|specifications?|overview)$/i), own = !at && !last;
    if (!from) return false;
    const head = like ? fresh(like) : document.createElement('h3');
    if (like) setText(head, name); else { head.textContent = name; head.style.cssText = 'font-family:inherit;font-size:22px;font-weight:600;line-height:1.3;margin:0 0 10px'; }
    box.dataset.snap = kind;
    box.style.cssText = 'margin:24px 0;box-sizing:border-box;grid-column:1/-1;flex:0 0 100%;max-width:100%;text-align:left';
    if (sample) { const s = getComputedStyle(sample.block); for (const k of ['fontFamily', 'fontSize', 'lineHeight', 'fontWeight', 'letterSpacing', 'color']) box.style[k] = s[k]; }
    box.append(head, ...[].concat(content));
    if (before) from.before(box); else from.after(box);
    if (own) {
      // Outside the product's own box it gets the same left and right edge.
      const a = from.getBoundingClientRect(), b = box.getBoundingClientRect(), s = getComputedStyle(from), inset = Math.max(parseFloat(s.paddingLeft) || 0, 16);
      box.style.paddingLeft = `${Math.max(0, a.left - b.left) + inset}px`;
      box.style.paddingRight = `${Math.max(0, b.right - a.right) + inset}px`;
    }
    if (from.dataset.snap && !before) { box.style.paddingLeft = from.style.paddingLeft; box.style.paddingRight = from.style.paddingRight; }
    grow(box.parentElement);
    last = box;
    return box;
  };
  const line = 'rgba(128,128,128,.28)';
  /** Names and values side by side. A long list gets two columns. */
  const specList = (specs, width) => {
    const list = document.createElement('dl'), groups = new Set(specs.map(s => s.group || '')).size > 1;
    list.dataset.snap = 'specs';
    list.style.cssText = `display:block;margin:8px 0 0;padding:0;border-top:1px solid ${line};${width >= 620 && specs.length >= 8 ? 'columns:2;column-gap:28px;' : ''}`;
    let group = '';
    for (const s of specs) {
      if (groups && s.group && s.group !== group) {
        ({ group } = s);
        const g = document.createElement('div');
        g.textContent = group;
        g.style.cssText = `font-weight:700;padding:12px 8px 6px;border-bottom:1px solid ${line};break-after:avoid`;
        list.append(g);
      }
      const row = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd');
      row.style.cssText = `display:grid;grid-template-columns:minmax(0,9fr) minmax(0,11fr);gap:12px;padding:7px 8px;border-bottom:1px solid ${line};break-inside:avoid;text-align:left`;
      a.style.cssText = 'margin:0;padding:0;font-weight:600;float:none;width:auto;overflow-wrap:anywhere';
      b.style.cssText = 'margin:0;padding:0;float:none;width:auto;overflow-wrap:anywhere';
      a.textContent = s.name;
      b.textContent = s.value.replace(/;(?=\S)/g, '; ');
      row.append(a, b);
      list.append(row);
    }
    return list;
  };

  /** Breadcrumbs the site never styled: blue underlined links stuck to the edge of the window. They get the product's edge and a calm look. */
  const tidy = box => {
    const links = all('a', box).filter(shown), first = links[0] || box, frame = product();
    const raw = links.length && links.filter(a => { const s = getComputedStyle(a); return /underline/.test(s.textDecorationLine) || /^rgb\(0, 0, (238|255)\)$/.test(s.color); }).length > links.length / 2;
    if (raw) {
      const { color } = getComputedStyle(heading || document.body);
      box.style.cssText += ';font-size:13px;line-height:1.7;letter-spacing:normal;padding-top:10px;padding-bottom:10px;box-sizing:border-box';
      box.style.color = color;
      const end = [...box.children].filter(c => word(c.textContent)).pop();
      for (const a of links) {
        a.style.setProperty('text-decoration', 'none', 'important');
        a.style.setProperty('color', color, 'important');
        a.style.setProperty('font-size', 'inherit', 'important');
        if (a !== links[0]) a.style.marginLeft = '4px';
        a.style.marginRight = '4px';
        if (end && (a === end || end.contains(a))) a.style.setProperty('font-weight', '600', 'important'); else a.style.setProperty('opacity', '.72');
      }
    }
    if (frame && first.getBoundingClientRect().left < 12) {
      const r = frame.getBoundingClientRect(), b = box.getBoundingClientRect(), s = getComputedStyle(frame);
      const left = r.left + (parseFloat(s.paddingLeft) || 0) - b.left, right = b.right - r.right + (parseFloat(s.paddingRight) || 0);
      if (left > 12 && left < innerWidth * 0.35) { box.style.boxSizing = 'border-box'; box.style.paddingLeft = `${left}px`; box.style.paddingRight = `${Math.max(0, right)}px`; }
    }
  };

  // ── Breadcrumbs ── (before the title, while its old name can still be found in them)
  const crumbs = whole && !(data.crumbs || []).length && data.lastCrumb ? [data.lastCrumb] : data.crumbs || [];
  const trails = all('nav[aria-label*=breadcrumb i],[itemtype*=BreadcrumbList],[class*=breadcrumb i],[id*=breadcrumb i],[class*=crumbs i],[aria-label*=breadcrumb i]')
    .filter(e => shown(e) && word(e.textContent) && text(e).length < 600 && !(heading && e.contains(heading)) && !e.closest('footer'));
  if (trails[0]) {
    const box = inner(trails[0], c => !c.children.length);
    const items = [...box.children].filter(c => word(c.textContent) && !/^(script|style)$/i.test(c.tagName) && shown(c));
    const names = items.map(i => clean(text(i).replace(/^[^\p{L}\p{N}]+|[\s/>›»|]+$/gu, '')));
    const end = names[names.length - 1] || '', cut = low(end).replace(/(\.{3}|…)$/, '');
    const endsWithTitle = Boolean(end && oldTitle) && (low(end) === low(oldTitle) || (cut.length > 12 && low(oldTitle).startsWith(cut)));
    const title = data.title || end;
    let want = [...names];
    if (crumbs.length || whole) {
      want = [...crumbs];
      const start = /^(home|home ?page|(all )?products|shop|store|catalog(ue)?)$/i; // the page's own first step stays in front
      if (start.test(names[0] || '') && !start.test(want[0])) want.unshift(names[0]);
      if (endsWithTitle && low(want[want.length - 1]) !== low(title)) want.push(title);
    } else if (want.length) {
      if (endsWithTitle) want[want.length - 1] = title;
      const up = want.length - (endsWithTitle ? 2 : 1);
      if (data.lastCrumb && !want.some(n => low(n) === low(data.lastCrumb))) { if (up >= 1) want[up] = data.lastCrumb; else want.splice(up + 1, 0, data.lastCrumb); }
    }
    if (items.length && want.join('|') !== names.join('|')) {
      const first = items[0], last = items[items.length - 1], middle = items.length > 2 ? items[1] : /^[/>›»|]/.test(text(last)) ? last : first, between = [], parts = [];
      if (items[1]) for (let n = first.nextSibling; n && n !== items[1]; n = n.nextSibling) between.push(n);
      const start = document.createComment('');
      box.insertBefore(start, first);
      want.forEach((name, i) => {
        const from = i === want.length - 1 ? last : i ? middle : first, el = fresh(from);
        // A first item that keeps its name also keeps its house icon.
        if (i || name !== names[0]) setText(el, name);
        if (i) parts.push(...between.map(n => n.cloneNode(true)));
        parts.push(el);
      });
      for (let n = first; n;) { const next = n.nextSibling, stop = n === last; n.remove(); if (stop) break; n = next; }
      start.replaceWith(...parts);
    }
    // The product's name at the end is sometimes loose text, not a link.
    const loose = [...box.childNodes].filter(n => n.nodeType === 3 && word(n.data)).pop();
    if (loose && data.title && oldTitle && low(loose.data).replace(/^[\s/>›»|]+/, '') === low(oldTitle)) loose.data = loose.data.replace(clean(loose.data).replace(/^[\s/>›»|]+/, ''), data.title);
    if (items.length && (crumbs.length || data.lastCrumb || whole)) placed.crumbs = want.length;
    if (placed.crumbs) tidy(box);
  }
  if (crumbs.length && !placed.crumbs) missed.push('breadcrumbs');

  // ── Title, part number, brand and price ──
  if (data.title && !heading) missed.push('title');
  if (data.title && heading) {
    setText(heading, data.title);
    grow(heading);
    placed.title = 1;
    if (oldTitle.length > 3) {
      for (const el of all('body *')) if (!el.children.length && el !== heading && !/^(script|style|option)$/i.test(el.tagName) && low(el.textContent) === low(oldTitle)) el.textContent = data.title;
      for (const el of all('[alt],[title],[aria-label]')) for (const a of ['alt', 'title', 'aria-label']) if (low(el.getAttribute(a)) === low(oldTitle)) el.setAttribute(a, data.title);
    }
    document.title = data.title;
  }
  const LABELS = [
    ['part', /^(sku|mpn|item\s*(no|number|#)|model(\s*(no|number))?|((mfr|mfg|manufacturer|supplier|vendor)\.?\s*)?(part|stock|product)\s*(no|number|#|code)|(mfr|mfg|manufacturer|supplier)\.?\s*(code|no|number|#))$/i],
    ['barcode', /^((main|product|unit)\s*)?(bar\s*code|ean|upc|gtin|ean\/upc)(\s*(no|number|code))?$/i],
    ['brand', /^(brand|vendor|manufacturer|(mfr|mfg)\.?(\s*name)?|manufacturer name|brand name)$/i]
  ];
  if (whole && !data.barcode) data.barcode = ((data.specs || []).find(s => /^(ean|upc|gtin|bar ?code)\b/i.test(s.name)) || {}).value || '';
  const bare = t => clean(t).replace(/\s*[.:]+$/, '');
  for (const [key, test] of LABELS) {
    if (!heading) continue;
    let seen = false;
    let old = '';
    for (const el of all('body *')) {
      if (el.children.length > 3 || !word(el.textContent) || text(el).length > 120 || el.closest('table,dl,nav,button,script,style') || outside(el) || !shown(el) || Math.abs(top(el) - top(heading)) > 1600) continue;
      const own = [...el.childNodes].filter(n => n.nodeType === 3 && word(n.data));
      // "SKU: 123" in one piece
      const m = own.length === 1 && !el.children.length && /^(.{2,28}?)\s*[:#]\s*(\S.*)$/.exec(clean(own[0].data));
      if (m && test.test(bare(m[1]))) { seen = true; if (!data[key]) { if (!whole) break; old = old || m[2]; hide(el); continue; } old = old || m[2]; own[0].data = `${own[0].data.slice(0, own[0].data.lastIndexOf(m[2]))}${data[key]}`; placed[key] = 1; continue; }
      // The label, with the value in or after it
      const label = own.length ? own.map(n => n.data).join('') : el.children.length ? '' : el.textContent;
      if (!test.test(bare(label))) continue;
      seen = true;
      if (!data[key] && !whole) break;
      const next = [...el.children].find(c => word(c.textContent)) || el.nextElementSibling;
      if (next && !next.children.length && word(next.textContent) && text(next).length < 80 && !/:\s*$/.test(text(next))) { old = old || text(next); if (data[key]) { next.textContent = data[key]; placed[key] = 1; } else { hide(el); hide(next); } }
      else if (!next && el.nextSibling && el.nextSibling.nodeType === 3 && word(el.nextSibling.data)) { old = old || clean(el.nextSibling.data); el.nextSibling.data = data[key] ? ` ${data[key]}` : ' '; if (data[key]) placed[key] = 1; else hide(el); }
    }
    if (seen && !data[key] && key !== 'barcode') (whole ? gone : kept).push(key === 'part' ? 'part number' : key);
    if (old.length > 2) for (const el of all('body *')) if (!el.children.length && !el.closest('script,style,table,dl') && text(el) === old && !outside(el)) { if (data[key]) el.textContent = data[key]; else hide(el); }
  }
  // The brand as a line of its own beside the title, without a label.
  if (heading && !placed.brand && (data.brand || whole)) {
    const box = heading.getBoundingClientRect();
    const el = all('body *').find(e => {
      if (e.children.length || e === heading || text(e).length < 2 || text(e).length > 40 || low(text(e)) === low(data.title) || e.closest('nav,button,table,dl,script,style') || outside(e) || !shown(e)) return false;
      const r = e.getBoundingClientRect();
      return r.bottom > box.top - 60 && r.top < box.bottom + 60 && r.left < box.right && r.right > box.left && (low(oldTitle).startsWith(`${low(text(e))} `) || /vendor|brand/i.test(`${e.className} ${e.parentElement.className}`));
    });
    if (el && data.brand) { el.textContent = data.brand; placed.brand = 1; } else if (el) { hide(el); if (!gone.includes('brand')) gone.push('brand'); }
  }
  let priceAt = null;
  if (heading) {
    const struck = e => { for (let i = 0; e && i < 4; e = e.parentElement, i++) if (/line-through/.test(getComputedStyle(e).textDecorationLine)) return true; return false; };
    const money = /(?:[$€£₹]|Rs\.?|USD|EUR|INR|GBP)\s*\d[\d.,]*|\d[\d.,]*\s*(?:€|kr|zł)/i;
    const el = all('body *').filter(e => !e.children.length && money.test(text(e)) && text(e).length < 30 && !outside(e) && shown(e) && !struck(e) && Math.abs(top(e) - top(heading)) < 900)
      .sort((a, b) => Math.abs(top(a) - top(heading)) - Math.abs(top(b) - top(heading)))[0];
    if (!data.price) { if (el) kept.push('price'); }
    else if (el) { el.textContent = /^[\d.,\s]+$/.test(data.price) ? text(el).replace(/\d[\d.,]*/, was => (/[.,]\d\d$/.test(was) && /^\d+$/.test(clean(data.price)) ? `${Number(clean(data.price)).toLocaleString('en')}.00` : clean(data.price))) : data.price;
      placed.price = 1;
      priceAt = { el, text: text(el) };
      // The crossed-out price beside it belongs to the old product.
      for (const e of all('body *')) if (!e.children.length && money.test(text(e)) && struck(e) && Math.abs(top(e) - top(el)) < 40 && !outside(e)) e.style.setProperty('display', 'none', 'important');
    } else if (data.showPrice) {
      const tag = document.createElement('div');
      tag.textContent = data.price;
      tag.style.cssText = `font-family:${getComputedStyle(heading).fontFamily.replace(/"/g, "'")};font-size:${Math.max(18, fontSize(heading) * 0.85)}px;font-weight:700;line-height:1.3;margin:8px 0;color:${getComputedStyle(heading).color};text-align:${getComputedStyle(heading).textAlign}`;
      heading.after(tag);
      placed.price = 1;
      priceAt = { el: tag, text: text(tag) };
    } else missed.push('price');
  }

  // ── Specifications ──
  const specHead = all('h2,h3,h4,h5,h6,summary,button,[role=tab],strong,legend').filter(e => text(e).length < 70 && /\b(spec(ification)?s?|technical (data|details|information)|attributes|product details)\b/i.test(text(e)) && shown(e) && !outside(e));
  const worded = el => [...el.children].filter(c => word(c.textContent));
  /** Places on the page that hold pairs of a name and a value. */
  const holders = [];
  for (const t of all('table')) {
    if (!shown(t) || outside(t) || (heading && t.contains(heading))) continue;
    const rows = [...t.rows].filter(r => r.cells.length === 2 && word(r.cells[0].textContent));
    if (rows.length >= 2 && rows.length >= t.rows.length * 0.6) holders.push({ el: t, rows, pair: r => [r.cells[0], r.cells[1]] });
  }
  for (const d of all('dl')) {
    if (!shown(d) || outside(d)) continue;
    const wraps = [...d.children].filter(c => c.querySelector(':scope > dt') && c.querySelector(':scope > dd'));
    const dts = [...d.children].filter(c => c.tagName === 'DT' && c.nextElementSibling && c.nextElementSibling.tagName === 'DD');
    if (wraps.length >= 2) holders.push({ el: d, rows: wraps, pair: r => [r.querySelector('dt'), r.querySelector('dd')] });
    else if (dts.length >= 2) holders.push({ el: d, rows: dts, dl: true, pair: r => [r, r.nextElementSibling] });
  }
  for (const h of specHead) { // rows made of plain boxes: many alike siblings with two texts each
    let area = h.closest('details,section,article') || h.parentElement;
    for (let i = 0; i < 4 && area && text(area).length < text(h).length + 30; i++) area = area.parentElement;
    if (!area || (heading && area.contains(heading)) || holders.some(x => area.contains(x.el))) continue;
    const boxes = [area, ...all('div,ul,section', area)]
      .map(el => ({ el, rows: [...el.children].filter(c => worded(c).length === 2 && text(c).length < 300 && !c.querySelector('h1,h2,h3,summary')) }))
      .filter(x => x.rows.length >= 3 && x.rows.length >= x.el.children.length * 0.6).sort((a, b) => b.rows.length - a.rows.length);
    if (boxes[0]) holders.push({ ...boxes[0], pair: r => worded(r) });
  }
  // The list in a section named "Specifications" wins. Otherwise the longest one.
  for (const h of holders) {
    for (let a = h.el.parentElement, i = 0; a && a !== document.body && i < 7 && !(heading && a.contains(heading)); a = a.parentElement, i++) if (specHead.some(x => a.contains(x))) { h.section = a; break; }
  }
  const main = holders.filter(h => h.section).sort((a, b) => top(a.el) - top(b.el))[0] || [...holders].sort((a, b) => b.rows.length - a.rows.length)[0];
  const specRoot = main ? main.section || main.el : null, specs = data.specs || [];
  if (!main && specs.length) {
    // No table here. The values take the place of the plain text under "Specifications", or get a section of their own.
    const spot = textUnder(/^((technical|product|full|key|general) )?(specifications?|specs|technical data|attributes)$/i);
    let all = specs;
    if (spot && !whole) {
      const old = spot.block.innerText.split(/\n|•/).map(l => /^\s*([^:]{2,60}?)\s*:\s*(\S.*)$/.exec(l)).filter(Boolean).map(m => ({ group: '', name: clean(m[1]), value: clean(m[2]) })), given = new Map(specs.map(s => [low(s.name), s]));
      if (specs.length <= old.length * 0.6 && specs.every(s => old.some(o => low(o.name) === low(s.name)))) { all = old.map(o => given.get(low(o.name)) || o); placed.specsKept = old.length - specs.length; }
    }
    const wide = product() ? product().getBoundingClientRect().width : 0, room = spot ? spot.block.getBoundingClientRect().width : 0;
    // A long list beside the photo would leave a tall empty space under it, so it goes below over the full width.
    if (spot && all.length > 12 && room < wide * 0.75 && product().contains(spot.block) && addSection('specs-box', text(spot.head), specList(all, wide))) { hide(spot.head); hide(spot.block); placed.specs = specs.length; }
    else if (spot) { const list = specList(all, spot.block.getBoundingClientRect().width); spot.block.replaceWith(list); grow(list.parentElement); last = list; placed.specs = specs.length; }
    else if (heading && addSection('specs-box', 'Technical Specifications', specList(all, product().getBoundingClientRect().width))) placed.specs = specs.length;
    else missed.push('specifications');
  }
  if (!main && !specs.length && whole) {
    const spot = textUnder(/^((technical|product|full|key|general) )?(specifications?|specs|technical data|attributes)$/i);
    if (spot) { hide(spot.head); hide(spot.block); gone.push('specifications'); }
  }
  if (!specs.length && main && whole) {
    if (main.section && text(main.section).length < text(main.el).length * 2.4) hide(main.section);
    else holders.filter(h => specRoot.contains(h.el)).forEach(h => hide(h.el));
    gone.push('specifications');
  }
  if (specs.length && main) {
    const same = holders.filter(h => specRoot.contains(h.el) && h.el.tagName === main.el.tagName);
    const now = same.flatMap(h => h.rows.map(r => h.pair(r))), key = s => low(s).replace(/[:\s]+$/, ''), known = new Map(now.map(([a, b]) => [key(text(a)), b]));
    const put = (cell, value) => { if (cell.closest('[data-snap]')) value = value.replace(/;(?=\S)/g, '; '); if (cell.querySelector('ul,br,table,input')) cell.textContent = value; else setText(cell, value); };
    if (!whole && specs.length <= now.length * 0.6 && specs.every(s => known.has(key(s.name)))) {
      // Only some values changed: the rest of the list stays.
      for (const s of specs) put(known.get(key(s.name)), s.value);
      placed.specs = specs.length;
      placed.specsKept = now.length - new Set(specs.map(s => key(s.name))).size;
    } else {
      const groupRow = same.map(h => (h.el.tagName === 'TABLE' ? [...h.el.rows].find(r => r.cells.length === 1 && word(r.textContent)) : null)).find(Boolean);
      const each = Math.ceil(specs.length / same.length);
      let group = null;
      same.forEach((h, t) => {
        const second = h.rows[1] || h.rows[0], shapes = [h.rows[0], second].map(r => r.cloneNode(true)), values = h.dl ? [h.rows[0], second].map(r => r.nextElementSibling.cloneNode(true)) : null;
        const mark = document.createComment('');
        h.rows[0].before(mark);
        if (h.el.tagName === 'TABLE') [...h.el.rows].forEach(r => { if (h.rows.includes(r) || r.cells.length === 1) r.remove(); });
        else h.rows.forEach(r => { if (h.dl) r.nextElementSibling.remove(); r.remove(); });
        const part = specs.slice(t * each, (t + 1) * each);
        part.forEach((s, i) => {
          if (groupRow && s.group && s.group !== group) { ({ group } = s); const g = fresh(groupRow); setText(g, group); mark.before(g); }
          const row = fresh(shapes[i % 2]), dd = values && fresh(values[i % 2]);
          mark.before(row, ...(dd ? [dd] : []));
          const [a, b] = h.pair(row);
          setText(a, s.name + (/:\s*$/.test(text(a)) ? ':' : ''));
          put(b, s.value);
        });
        mark.remove();
        if (!part.length) h.el.style.setProperty('display', 'none', 'important');
      });
      placed.specs = specs.length;
      for (const el of all('*', specRoot)) {
        if (!el.children.length && /^\(?\d+ (attribute|spec(ification)?|row|item)s?\)?$/i.test(text(el))) el.textContent = text(el).replace(/\d+ (\w+?)s?(?=\)?$)/i, (m, w) => `${specs.length} ${w}${specs.length === 1 ? '' : 's'}`);
      }
    }
    same.forEach(h => grow(h.el));
  }

  // ── Attachments ── (names only: the PDF holds no links)
  const docs = data.docs || [];
  if (docs.length) {
    const h = all('summary,h2,h3,h4,h5,button').find(e => /^((product|technical|related) )?(attachments?|documents?|documentation|downloads?|resources|data ?sheets?)( (and|&) \w+)?\s*[:+]?\s*(\(?\d+( files?| documents?)?\)?|no files?)?$/i.test(text(e)) && shown(e) && !outside(e));
    let area = h && (h.closest('details') || h.parentElement);
    for (let i = 0; i < 3 && area && text(area) === text(h); i++) area = area.parentElement;
    if (area && !(heading && area.contains(heading))) {
      const named = d => (d.file ? `${d.name}: ${d.file}` : d.name), empty = all('*', area).find(e => !e.children.length && /^(no|there are no)\b.*(attachment|document|download|file)/i.test(text(e)));
      const items = all('a[href]', area).filter(a => !h.contains(a)).map(a => { let el = a; while (el.parentElement !== area && all('a[href]', el.parentElement).length === 1) el = el.parentElement; return el; });
      if (empty) {
        const list = document.createElement('div');
        list.style.cssText = 'display:grid;gap:10px;text-align:left';
        list.append(...docs.map(d => { const row = document.createElement('div'), b = document.createElement('strong'); b.textContent = d.name; row.append(b, ...(d.file ? [document.createElement('br'), d.file] : [])); return row; }));
        empty.replaceChildren(list);
        placed.docs = docs.length;
      } else if (items.length) {
        const shape = items[0].cloneNode(true), mark = document.createComment('');
        items[0].before(mark);
        items.forEach(i => i.remove());
        mark.replaceWith(...docs.map(d => { const el = fresh(shape); setText(el, named(d)); return el; }));
        placed.docs = docs.length;
      }
      if (placed.docs) for (const el of all('*', area)) if (!el.children.length && /^\(?\d+ files?\)?$/i.test(text(el))) el.textContent = text(el).replace(/\d+ files?/i, `${docs.length} file${docs.length === 1 ? '' : 's'}`);
      grow(area);
    }
    if (!placed.docs && heading) {
      const list = document.createElement('div');
      list.style.cssText = 'display:grid;gap:8px;margin-top:8px';
      list.append(...docs.map(d => {
        const row = document.createElement('div'), words = document.createElement('div'), b = document.createElement('div'), kind = (/\.(\w{2,4})$/.exec(d.file || '') || [, 'file'])[1].toUpperCase(), tag = document.createElement('span');
        row.style.cssText = `display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid ${line};border-radius:6px`;
        tag.textContent = kind;
        tag.style.cssText = 'flex:none;min-width:40px;box-sizing:border-box;text-align:center;padding:4px 6px;border-radius:4px;background:#c62828;color:#fff;font-size:11px;font-weight:700;line-height:1.3';
        b.textContent = d.name;
        b.style.fontWeight = '600';
        words.style.cssText = 'min-width:0;overflow-wrap:anywhere;line-height:1.4';
        words.append(b);
        if (d.file && low(d.file) !== low(d.name)) { const f = document.createElement('div'); f.textContent = d.file; f.style.cssText = 'font-size:.88em;opacity:.75'; words.append(f); }
        row.append(tag, words);
        return row;
      }));
      if (addSection('docs', 'Attachments', list, specRoot)) placed.docs = docs.length;
    }
    if (!placed.docs) missed.push('attachments');
  }

  // ── Description, features and applications ──
  /** The sheet's text as page content. Only plain text marks are let through, without links, styles or scripts. */
  const toNodes = html => {
    const keep = /^(P|UL|OL|LI|H2|H3|H4|H5|H6|STRONG|B|EM|I|U|BR|SUB|SUP|TABLE|THEAD|TBODY|TR|TD|TH)$/, doc = new DOMParser().parseFromString(html, 'text/html');
    const copy = (from, to) => {
      for (const n of from.childNodes) {
        if (n.nodeType === 3) to.append(n.data);
        else if (n.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE|NOSCRIPT)$/.test(n.tagName)) {
          if (keep.test(n.tagName)) to.append(copy(n, document.createElement(n.tagName))); else copy(n, to);
        }
      }
      return to;
    };
    return [...copy(doc.body, document.createElement('div')).childNodes];
  };
  const FEATURES = /^((key|product|main) )*(features?|highlights|features (and|&) benefits|benefits)$/i, USES = /^((typical|common|product) )?(applications?|uses|ideal for)$/i;
  const textF = textUnder(FEATURES), textA = textUnder(USES), uses = data.applications || [];
  let features = data.features || [];
  if (whole && !features.length && textF && /<ul\b/i.test(data.description || '')) {
    // The page shows features apart, so the points of the description go there.
    const doc = new DOMParser().parseFromString(data.description, 'text/html'), list = doc.querySelector('ul');
    features = [...list.children].map(li => clean(li.textContent)).filter(Boolean);
    list.remove();
    data.description = word(doc.body.textContent) ? doc.body.innerHTML : '';
  }
  /** Points as lines of text, in the place and look of the old ones. */
  const write = (spot, points) => { spot.block.style.whiteSpace = 'pre-line'; spot.block.textContent = points.map(p => `• ${clean(toNodes(p).map(n => n.textContent).join(''))}`).join('\n'); grow(spot.block); };
  const aside = e => [textF, textA].some(s => s && (s.block === e || s.block.contains(e) || e.contains(s.block)));
  if (data.description || features.length || uses.length || whole) {
    const no = el => outside(el) || (heading && el.contains(heading)) || (specRoot && (specRoot.contains(el) || el.contains(specRoot))) || el.closest('nav,form,button,table') || !shown(el);
    const size = el => text(el).length - all('button,summary', el).reduce((n, b) => n + text(b).length, 0);
    const named = e => /^(product |full |item )?(description|overview|details|information|about this (item|product)|about the product)$/i.test(text(e).replace(/[:+\-\s]+$/, ''));
    let pool = all('[itemprop=description],[id*=desc i],[class*=description i],[class~=rte],[class*=product-desc i]').filter(e => !/^(h\d|summary|button|label|img|meta)$/i.test(e.tagName) && size(e) > 20 && !no(e) && !aside(e));
    if (!pool.length) {
      for (const h of all('h2,h3,h4,h5,h6,summary,button,[role=tab],strong,p,span,div')) {
        if (!named(h) || outside(h) || !shown(h)) continue;
        let at = h;
        for (let i = 0; i < 4 && at && !(at.nextElementSibling && size(at.nextElementSibling) > 20); i++) at = at.parentElement;
        if (at && at.nextElementSibling && !no(at.nextElementSibling)) { pool = [at.nextElementSibling]; break; }
      }
    }
    // What the product is comes before its specifications, so a place further down is not used.
    const ours = all('[data-snap=specs-box],[data-snap=specs]')[0], specsAt = ours || specRoot, near = product();
    if (data.description && specsAt && (whole || ours)) {
      const above = pool.filter(e => top(e) < top(specsAt)), below = pool.filter(e => !above.includes(e));
      below.filter(e => !below.some(o => o !== e && o.contains(e)) && !above.some(a => e.contains(a) || a.contains(e))).forEach(hide);
      pool = above;
    }
    pool.sort((a, b) => size(b) - size(a));
    if (whole && data.description && near && pool.some(e => near.contains(e))) {
      // Beside the title is the best place. Other texts about the old product go.
      const best = pool.find(e => near.contains(e));
      pool.filter(e => !e.contains(best) && !best.contains(e) && e.matches('[itemprop=description],[id*=desc i],[class*=description i],[class*=product-desc i]')).forEach(hide);
      pool = [best];
    }
    // The box with the most text, then inwards to the one that holds the paragraphs themselves.
    const box = inner(pool[0], c => /^(P|UL|OL|SPAN|H\d|B|STRONG|EM)$/.test(c.tagName));
    const isHead = el => /^H\d$/.test(el.tagName) || (text(el).length < 60 && (el.matches('strong,b') || (el.matches('p,div') && el.firstElementChild && el.firstElementChild.matches('strong,b') && text(el.firstElementChild) === text(el))));
    /** A list that already has its own place on the page, under a heading such as "Key features". */
    const listUnder = test => {
      for (const h of all('h2,h3,h4,h5,h6,summary,strong,b,p')) {
        if (!test.test(text(h).replace(/[:\s]+$/, '')) || outside(h) || !shown(h)) continue;
        for (let el = h, i = 0; el && i < 3 && !(heading && el.contains(heading)); el = el.parentElement, i++) {
          const n = el.nextElementSibling, list = n && (n.matches('ul,ol') ? n : n.querySelector('ul,ol'));
          if (list && list.querySelector('li')) return list;
        }
      }
      return null;
    };
    const fill = (list, points) => {
      const li = list.querySelector('li'), shape = li ? fresh(li) : document.createElement('li'), icons = shape.querySelector('svg,img,i');
      list.replaceChildren(...points.map(p => {
        const el = shape.cloneNode(true), nodes = toNodes(p);
        if (icons) setText(el, clean(nodes.map(n => n.textContent).join(''))); else el.replaceChildren(...nodes);
        return el;
      }));
      grow(list);
    };
    const ownF = features.length && !textF ? listUnder(/^(key |product |main )?(features?|highlights|features (and|&) benefits|benefits)$/i) : null;
    const ownA = uses.length && !textA ? listUnder(/^((typical |common |product )?applications?|uses|ideal for)$/i) : null;
    if (box) {
      const flat = /^(P|SPAN)$/.test(box.tagName); // the text sits in one paragraph, so nothing else fits in it
      const kids = flat ? [] : [...box.children].filter(c => shown(c) && word(c.textContent)), lists = kids.filter(c => /^(UL|OL)$/.test(c.tagName));
      const p = kids.find(c => c.tagName === 'P' && !isHead(c)), ul = lists[0], head = kids.find(isHead);
      const para = html => { const el = p ? fresh(p) : document.createElement('p'); el.replaceChildren(...toNodes(html)); return el; };
      if (data.description) {
        const rich = /<(p|ul|ol|li|h[2-6]|table|div)\b/i.test(data.description);
        const blocks = rich ? toNodes(data.description).filter(n => word(n.textContent)).map(n => {
          if (n.nodeType === 3 || !/^(P|UL|OL|H\d|TABLE)$/.test(n.tagName)) { const el = para(''); el.append(n); return el; }
          const like = { P: p, UL: ul, OL: ul }[n.tagName];
          if (like) { n.className = like.className; if (like.getAttribute('style')) n.setAttribute('style', like.getAttribute('style')); }
          return n;
        }) : data.description.split(/\n+/).map(s => s.trim()).filter(Boolean).map(para);
        if (flat) box.replaceChildren(...blocks.flatMap((b, i) => [...(i ? [document.createElement('br'), document.createElement('br')] : []), ...b.childNodes]));
        else {
          // The page's own lists stay, unless the sheet brings its own.
          const before = l => { const b = kids[kids.indexOf(l) - 1]; return b && isHead(b) ? [b] : []; };
          const stay = whole || blocks.some(b => /^(UL|OL)$/.test(b.tagName)) ? [] : lists.flatMap(l => [...before(l), l]);
          const lead = kids[0] && isHead(kids[0]) && named(kids[0]) ? [kids[0]] : [];
          const rest = [...box.children].filter(c => c.matches('button,script,style') || (!word(c.textContent) && c.querySelector('img,video')));
          if (stay.length && !features.length) kept.push('bullet points');
          box.replaceChildren(...lead, ...blocks, ...stay, ...rest);
          for (const l of all('ul,ol', box)) if (!l.className && (getComputedStyle(l).listStyleType === 'none' || parseFloat(getComputedStyle(l).paddingLeft) < 10)) l.style.cssText = 'list-style:disc;padding-left:1.4em;margin:.6em 0 1em';
          // A short text without a heading, now with the whole description in it, gets one.
          let led = Boolean(lead.length) || !near || !near.contains(box);
          for (let e = box, i = 0; e && e !== near && i < 4 && !led && !e.contains(heading); e = e.parentElement, i++) led = Boolean(e.closest('details,[role=tabpanel]')) || [e.previousElementSibling].some(x => x && (named(x) || all('h2,h3,h4,h5,strong,b,button', x).some(named)));
          const like = whole && !led && anyHead();
          if (like) { const h = fresh(like); setText(h, 'Product Description'); h.style.marginTop = '0'; box.prepend(h); }
        }
        placed.description = 1;
      }
      if (whole && !data.description) {
        if (flat) box.textContent = '';
        else for (const n of [...box.childNodes]) {
          if (!word(n.textContent) || (n.nodeType === 1 && (n.matches('button,script,style') || (features.length && n === lists[0]) || (n === kids[0] && isHead(n) && named(n))))) continue;
          n.remove();
        }
        const title = box.previousElementSibling;
        if (!features.length && !uses.length) { hide(box); if (title && named(title)) hide(title); }
        gone.push('description');
      }
      const section = (name, points) => {
        const h = head ? fresh(head) : document.createElement('p'), list = ul ? fresh(ul) : document.createElement('ul');
        if (head) setText(h, name);
        else { const b = document.createElement('strong'); b.textContent = name; h.append(b); if (p) h.className = p.className; h.style.margin = '1em 0 .5em'; }
        if (!ul) list.style.cssText = 'list-style:disc;padding-left:1.25em;margin:0 0 1em';
        fill(list, points);
        if (flat) { box.after(h, list); return; }
        const last = [...box.children].reverse().find(c => !c.matches('button,script,style'));
        if (last) last.after(h, list); else box.append(h, list);
      };
      if (features.length && !ownF && !textF) { const free = lists.find(l => l !== ownA && l.isConnected); if (free) fill(free, features); else section('Features', features); placed.features = features.length; }
      if (uses.length && !ownA && !textA) { section('Applications', uses); placed.applications = uses.length; }
      grow(box);
    } else if (data.description && heading) {
      const own = textF || textA, body = document.createElement('div'), flow = /<(p|ul|ol|div|h\d|table)\b/i.test(data.description) ? toNodes(data.description) : data.description.split(/\n+/).filter(word).map(t => { const p = document.createElement('p'); p.append(...toNodes(t)); return p; });
      body.append(...flow);
      all('p', body).forEach(p => { p.style.margin = '0 0 .8em'; });
      all('ul,ol', body).forEach(l => { l.style.cssText = 'list-style:disc;padding-left:1.25em;margin:0 0 1em'; });
      // In front of the features, inside the box they share with their heading when they have one.
      let at = null;
      if (own) { at = own.head; if (at.parentElement.contains(own.block) && clean(at.parentElement.textContent).length < text(own.head).length + text(own.block).length + 12) at = at.parentElement; }
      // Without features it goes to the end of the column the title stands in.
      let col = heading;
      const frame = product();
      while (col !== frame && col.parentElement !== frame && frame.contains(col)) col = col.parentElement;
      const end = !own && col !== heading && col !== frame ? [...col.children].filter(shown).pop() : null;
      const spot = at || end || all('[data-snap=specs-box]')[0] || null;
      if (addSection('description', 'Product Description', body, spot, Boolean(spot && spot !== end))) placed.description = 1;
      else missed.push('description');
    }
    if (!box && heading) for (const [key, name, points, own] of [['features', 'Features', features, textF || ownF], ['applications', 'Applications', uses, textA || ownA]]) {
      if (!points.length || own) continue;
      const list = document.createElement('ul');
      list.style.cssText = 'list-style:disc;padding-left:1.25em;margin:0 0 1em';
      fill(list, points);
      const before = all('[data-snap=specs-box]')[0];
      if (addSection(key, name, list, before, Boolean(before))) placed[key] = points.length;
    }
    for (const [key, points, spot] of [['features', features, textF], ['applications', uses, textA]]) {
      if (!spot) continue;
      if (points.length) { write(spot, points); placed[key] = points.length; } else if (whole) { hide(spot.head); hide(spot.block); }
    }
    if (ownF) { fill(ownF, features); placed.features = features.length; }
    if (ownA) { fill(ownA, uses); placed.applications = uses.length; }
    if (features.length && !placed.features) missed.push('features');
    if (uses.length && !placed.applications) missed.push('applications');
  }

  // ── Photos ──
  const photos = data.images || [];
  if (!photos.length) kept.push('photos');
  if (!data.description && !whole) kept.push('description');
  if (!specs.length && main && !whole) kept.push('specifications');
  if (photos.length) {
    const rect = el => el.getBoundingClientRect(), from = heading ? top(heading) : 400;
    const weight = i => rect(i).width * rect(i).height * (top(i) > from + 700 ? 0.4 : 1);
    // The enlarged copy a zoom effect lays over the photo, invisible until someone points at it.
    for (const i of all('img')) {
      const mate = i.parentElement && all(':scope > img', i.parentElement).some(o => o !== i && shown(o) && +getComputedStyle(o).opacity > 0), s = getComputedStyle(i);
      if (mate && s.position === 'absolute' && +s.opacity === 0 && (/zoom/i.test(i.className) || i.getAttribute('role') === 'presentation')) i.remove();
    }
    const big = all('img').filter(i => { const r = rect(i); return r.width >= 160 && r.height >= 120 && r.left < innerWidth && r.right > 0 && Math.abs(top(i) - from) < 1100 && shown(i) && !i.closest('nav,table') && !outside(i); }).sort((a, b) => weight(b) - weight(a))[0];
    if (!big) missed.push('photos');
    else {
      let root = big;
      while (root.parentElement && root.parentElement !== document.body && !(heading && root.parentElement.contains(heading)) && clean(root.parentElement.innerText).length < 400) root = root.parentElement;
      const put = (img, src) => {
        const r = rect(img), stage = img.parentElement, sr = rect(stage), s = getComputedStyle(stage), px = (...names) => names.reduce((n, k) => n + (parseFloat(s[k]) || 0), 0);
        // A wide photo must not stay as narrow as the tall one it replaces, so it gets the whole frame when there is one.
        const loose = getComputedStyle(img).position === 'absolute', pad = (...sides) => (loose ? 0 : px(...sides));
        let w = sr.width - pad('paddingLeft', 'paddingRight') - px('borderLeftWidth', 'borderRightWidth'), h = sr.height - pad('paddingTop', 'paddingBottom') - px('borderTopWidth', 'borderBottomWidth');
        const alone = !word(stage.textContent) && all('img', stage).length === 1 && s.display !== 'inline' && w >= r.width - 1 && h >= Math.min(40, r.height) && sr.height < 1200;
        if (!alone) ({ width: w, height: h } = r);
        if (stage.tagName === 'PICTURE') all('source', stage).forEach(x => x.remove());
        for (const a of ['srcset', 'sizes', 'data-src', 'data-srcset', 'data-zoom', 'width', 'height']) img.removeAttribute(a);
        img.loading = 'eager';
        img.src = src;
        for (const [k, v] of [['width', `${w}px`], ['height', `${h}px`], ['max-width', 'none'], ['max-height', 'none'], ['min-width', '0'], ['object-fit', 'contain'], ['aspect-ratio', 'auto']]) img.style.setProperty(k, v, 'important');
      };
      /** Photos that repeat side by side, each with its own wrapper. */
      const pack = list => {
        const boxes = new Map();
        for (const img of list) {
          let item = img;
          while (item !== root && item.parentElement && item.parentElement !== root.parentElement && all('img', item.parentElement).length === 1) item = item.parentElement;
          const box = item.parentElement;
          boxes.set(box, [...(boxes.get(box) || []), { item, img }]);
        }
        return [...boxes].sort((a, b) => b[1].length - a[1].length)[0];
      };
      const others = all('img', root).filter(i => i !== big && shown(i)), full = rect(big).width;
      let thumbs = pack(others.filter(i => rect(i).width >= 20 && rect(i).width < full * 0.5)), slides = pack([big, ...others.filter(i => rect(i).width >= full * 0.5)]);
      // A large photo with smaller ones in the same grid: together they are the gallery.
      if (thumbs && thumbs[0].contains(big)) { slides = pack([big, ...thumbs[1].map(x => x.img)]); thumbs = null; }
      const repeat = ([box, list]) => {
        const shape = list[list.length - 1].item.cloneNode(true), { width, height } = rect(list[list.length - 1].img);
        list.slice(photos.length).forEach(x => x.item.remove());
        list.slice(0, photos.length).forEach((x, i) => put(x.img, photos[i]));
        let last = list[Math.min(list.length, photos.length) - 1].item;
        for (const src of photos.slice(list.length)) {
          const item = fresh(shape), img = item.matches('img') ? item : item.querySelector('img');
          item.removeAttribute('aria-current'); item.removeAttribute('aria-selected');
          img.style.setProperty('width', `${width}px`); img.style.setProperty('height', `${height}px`);
          last.after(item);
          last = item;
          put(img, src);
        }
        // Counters such as "+4" belong to the old photos.
        for (const el of all('*', box)) if (!el.children.length && /^\+\s?\d+$/.test(text(el))) el.remove();
      };
      const many = slides[1].length > 1;
      if (many) repeat(slides); else put(big, photos[0]);
      if (thumbs) repeat(thumbs);
      placed.images = many || thumbs ? photos.length : 1;
      if (!many && !thumbs && photos.length > 1) {
        // The page showed a single photo, so it has no row of small ones. One is added right below.
        const frame = rect(big), strip = document.createElement('div'), small = Math.round(Math.min(72, (frame.width - 8 * 5) / 6));
        strip.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 0;width:auto';
        strip.append(...photos.map(src => { const i = new Image(); i.src = src; i.style.cssText = `width:${small}px;height:${small}px;object-fit:contain;background:#fff;border:1px solid rgba(0,0,0,.15);border-radius:6px;padding:4px;box-sizing:border-box;margin:0;flex:none`; return i; }));
        for (let el = big; el; el = el === root ? null : el.parentElement) {
          el.after(strip);
          const s = rect(strip), next = strip.nextElementSibling, clip = [...function* () { for (let p = strip.parentElement; p && p !== document.body; p = p.parentElement) yield p; }()].some(p => getComputedStyle(p).overflowY !== 'visible' && rect(p).bottom < s.bottom - 1 && rect(p).height < 1500);
          const below = s.top >= rect(el).bottom - 1 && s.top >= rect(big).bottom - 1, straight = Math.abs(s.left - rect(el).left) < 40 && s.width >= small * Math.min(photos.length, 4);
          const free = (!next || !shown(next) || rect(next).top >= s.bottom - 1) && rect(root.parentElement).bottom >= s.bottom - 1;
          if (below && straight && free && !clip) { placed.images = photos.length; break; }
          strip.remove();
        }
        if (placed.images === 1) placed.more = photos.length - 1;
      }
      for (const el of all('*', root)) if (!el.children.length && /^\d+\s*(\/|of)\s*\d+$/.test(text(el))) el.textContent = text(el).replace(/\d+$/, photos.length);
    }
  }
  window.__snapApplied = { title: heading && data.title ? clean(data.title) : '', heading, priceAt };
  return { placed, missed, kept, gone };
}

/** What the page's own code has changed back to the old product: "title", "price" or both. */
function dataLost() {
  const a = window.__snapApplied, same = (el, value) => el.isConnected && el.textContent.replace(/\s+/g, ' ').trim() === value;
  return a ? [a.title && !same(a.heading, a.title) && 'title', a.priceAt && !same(a.priceAt.el, a.priceAt.text) && 'price'].filter(Boolean) : [];
}

module.exports = { applyData, dataLost };
