// Functions that run inside the captured page. Each must be self-contained.

/** Scrolls through the page so lazy images load. */
async function scrollThrough(stepDelay) {
  const limit = 72000;
  let y = 0;
  while (y < Math.min(document.documentElement.scrollHeight, limit)) {
    window.scrollTo(0, y);
    window.__snapScroll = y / Math.max(1, Math.min(document.documentElement.scrollHeight, limit));
    y += Math.round(window.innerHeight * 0.7);
    await new Promise(r => setTimeout(r, stepDelay));
  }
  window.scrollTo(0, 0);
}

async function waitForImages(ms) {
  const pending = [...document.images].filter(i => !i.complete && i.getBoundingClientRect().width > 20);
  await Promise.race([
    Promise.all(pending.map(i => new Promise(r => {
      i.addEventListener('load', r, { once: true });
      i.addEventListener('error', r, { once: true });
    }))),
    new Promise(r => setTimeout(r, ms))
  ]);
}

/** Opens accordions, tabs and "read more" areas. With open=false it only counts them. */
async function hiddenSections(open) {
  const skip = 'header,nav,footer,form,dialog,[role=dialog],[role=menu],[role=navigation],[class*=menu],[class*=cart],[class*=drawer],[class*=filter],[class*=search],[class*=localization],[class*=country]';
  const carousel = '.slick-slider,.swiper,.carousel,.splide,.flickity-enabled,[class*=slider],[class*=slideshow],[class*=carousel]';
  const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const hasContent = el => el.textContent.trim().length > 2 || el.querySelector('img,video,table');
  const reveal = el => {
    el.hidden = false;
    el.removeAttribute('aria-hidden');
    const set = (k, v) => el.style.setProperty(k, v, 'important');
    if (getComputedStyle(el).display === 'none') set('display', 'block');
    set('height', 'auto'); set('max-height', 'none'); set('opacity', '1'); set('visibility', 'visible');
  };
  let opened = 0, closed = 0;

  for (const d of document.querySelectorAll('details:not([open])')) {
    if (d.closest(skip) || !shown(d) || !hasContent(d)) continue;
    if (open) { d.open = true; opened++; } else closed++;
  }

  // Clicking must never leave the page.
  const stay = e => { const a = e.target.closest && e.target.closest('a[href]'); if (a) e.preventDefault(); };
  if (open) window.addEventListener('click', stay, true);

  const buttons = [...document.querySelectorAll('[aria-expanded="false"]')].filter(b =>
    !b.closest(skip) && !b.closest(carousel) && shown(b) && !b.matches('input,select,[role=combobox],[aria-haspopup]:not([aria-haspopup=false])'));
  const targets = new Map();
  for (const b of buttons) {
    const id = (b.getAttribute('aria-controls') || '').trim().split(/\s+/)[0];
    const target = id && document.getElementById(id);
    const accordion = /accordion|collaps|toggle|expand|faq|read-?more|show-?more/i.test(
      `${b.className} ${b.parentElement && b.parentElement.className} ${b.id}`);
    if (target ? (shown(target) || !hasContent(target) || target.closest('dialog,[role=dialog],[class*=modal]')) : !accordion) continue;
    targets.set(b, target);
  }
  if (!open) closed += targets.size;
  else {
    for (const b of [...targets.keys()].slice(0, 60)) { try { b.click(); } catch (e) {} }
    await new Promise(r => setTimeout(r, 600));
    for (const [b, target] of targets) {
      if (target && target.getBoundingClientRect().height < 5) reveal(target);
      if (target ? shown(target) : b.getAttribute('aria-expanded') === 'true') opened++; else closed++;
    }
  }

  const more = [...document.querySelectorAll('button,[role=button],a')].filter(b =>
    /^\s*(read|show|see|view) (more|full (description|details|specs|specifications))\s*[.…+]*\s*$/i.test(b.textContent)
    && !b.closest(skip) && !targets.has(b) && shown(b)
    && !(b.tagName === 'A' && b.getAttribute('href') && !/^(#|javascript:)/i.test(b.getAttribute('href'))));
  if (open) {
    for (const b of more.slice(0, 20)) { try { b.click(); opened++; } catch (e) {} }
  } else closed += more.length;

  // Accordions that don't describe themselves: a stack of alike, wide buttons with an icon.
  const stacks = new Map();
  for (const b of document.querySelectorAll('button:not([aria-expanded]),[role=button]:not([aria-expanded])')) {
    const r = b.getBoundingClientRect();
    if (b.closest(skip) || b.closest(carousel) || targets.has(b) || r.width < 260 || r.height < 20 || r.height > 160 || !b.querySelector('svg,img,i')
      || b.textContent.trim().length < 4 || /add to|buy|cart|checkout|subscribe|sign|log ?in|select|choose/i.test(b.textContent)) continue;
    const key = `${b.className}|${Math.round(r.left)}|${Math.round(r.width)}`;
    stacks.set(key, [...(stacks.get(key) || []), b]);
  }
  for (const stack of stacks.values()) {
    if (stack.length < 2 || stack.length > 30) continue;
    if (!open) { closed += stack.length; continue; }
    const size = b => b.parentElement.getBoundingClientRect().height;
    const start = stack.map(size), grew = [];
    for (const [i, b] of stack.entries()) {
      try { b.click(); } catch (e) {}
      await new Promise(r => setTimeout(r, 350));
      grew[i] = size(b) > start[i] + 10;
      if (i === 0 && !grew[0]) break; // not an accordion after all
    }
    stack.forEach((b, i) => { if (grew[i]) { if (size(b) > start[i] + 10) opened++; else closed++; } });
  }

  // Tabs: show every panel one below another, each under its own tab name.
  const panels = [...document.querySelectorAll('[role=tabpanel],.tab-content > .tab-pane')].filter(p =>
    !p.closest(skip) && !p.closest(carousel) && !shown(p) && hasContent(p) && p.parentElement && shown(p.parentElement));
  for (const p of panels.slice(0, 20)) {
    if (!open) { closed++; continue; }
    const tab = document.getElementById(p.getAttribute('aria-labelledby') || '')
      || (p.id && document.querySelector(`[aria-controls="${CSS.escape(p.id)}"],a[href="#${CSS.escape(p.id)}"]`));
    reveal(p);
    if (tab && tab.textContent.trim()) {
      const h = document.createElement('h3');
      h.textContent = tab.textContent.trim().slice(0, 80);
      h.style.cssText = 'margin:24px 0 12px;font-weight:600';
      p.prepend(h);
    }
    if (shown(p)) opened++; else closed++;
  }
  await new Promise(r => setTimeout(r, 400));
  window.removeEventListener('click', stay, true);
  return { opened, closed };
}

/** Hides cookie banners, popups and floating widgets. Returns how many went. */
function cleanPage() {
  // Chat and shopping widgets often live inside shadow roots, out of reach of normal selectors.
  const everything = root => [...root.querySelectorAll('*')].flatMap(el => (el.shadowRoot ? [el, ...everything(el.shadowRoot)] : [el]));
  const hide = el => el.style.setProperty('display', 'none', 'important');
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && +s.opacity > 0.01; };
  const isPage = el => el.matches('html,body,main') || !!el.querySelector('main,h1');
  let removed = 0;
  const drop = el => { if (isPage(el)) return; if (visible(el)) removed++; hide(el); };

  document.querySelectorAll([
    '[id*=cookie i]', '[class*=cookie i]', '[id*=consent i]', '[class*=consent i]', '[id*=gdpr i]', '[class*=gdpr i]',
    '#onetrust-banner-sdk', '#onetrust-consent-sdk', '.qc-cmp2-container', '.fc-dialog-container', '#shopify-pc__banner',
    '#hubspot-messages-iframe-container', '[class*=intercom]', '[id*=intercom]', '[class*=zendesk]',
    'ins.adsbygoogle', 'iframe[src*=doubleclick]', 'iframe[src*=googlesyndication]'
  ].join(',')).forEach(drop);

  document.querySelectorAll('[id*=popup i],[class*=popup i],[id*=modal i],[class*=modal i],[class*=newsletter i],[class*=overlay i],[role=dialog],dialog[open]').forEach(el => {
    const pos = getComputedStyle(el).position;
    if (pos === 'fixed' || el.matches('[role=dialog],dialog[open]')) drop(el);
  });

  const vw = innerWidth, vh = innerHeight;
  everything(document.body).forEach(el => {
    const s = getComputedStyle(el);
    if (s.position === 'sticky') {
      for (const [k, v] of [['position', 'relative'], ['top', 'auto'], ['bottom', 'auto']]) el.style.setProperty(k, v, 'important');
    } else if (s.position === 'fixed' && !visible(el) && el.offsetWidth * el.offsetHeight === 0 && s.display !== 'none' && !isPage(el)
      && everything(el).some(c => { const r = c.getBoundingClientRect(); return r.top > 160 && r.width > 20 && r.height > 20 && visible(c); })) {
      drop(el); removed++; // a box without a size of its own that holds a floating button
    } else if (s.position === 'fixed' && visible(el)) {
      const r = el.getBoundingClientRect();
      // A bar pinned to the top belongs to the page. Anything else floats over it.
      const topBar = r.top < 160 && r.height < vh * 0.35 && r.width > vw * 0.6;
      if (!topBar && s.pointerEvents !== 'none') drop(el);
      else if (!topBar && r.height < vh * 0.9) drop(el);
    }
  });

  for (const el of [document.documentElement, document.body]) {
    el.style.setProperty('overflow', 'visible', 'important');
    el.style.setProperty('scroll-behavior', 'auto', 'important');
    if (getComputedStyle(el).position === 'fixed') el.style.setProperty('position', 'static', 'important');
  }

  // Some apps scroll an inner box instead of the page. Let it grow.
  if (document.documentElement.scrollHeight < vh * 1.2) {
    const box = [...document.querySelectorAll('body *')].find(el =>
      el.scrollHeight > vh * 1.5 && el.clientWidth > vw * 0.6 && /auto|scroll/.test(getComputedStyle(el).overflowY));
    for (let el = box; el && el !== document.documentElement; el = el.parentElement) {
      for (const [k, v] of [['height', 'auto'], ['max-height', 'none'], ['overflow', 'visible']]) el.style.setProperty(k, v, 'important');
    }
  }
  document.getAnimations().forEach(a => { try { a.finish(); } catch (e) {} });
  window.scrollTo(0, 0);
  return removed;
}

/** Swaps small pictures for the larger version the site itself has. Returns how many changed. */
async function sharpenImages(dpr, ms) {
  let changed = 0, over = false;
  const larger = (img, need) => {
    const found = [];
    for (const part of (img.getAttribute('srcset') || '').split(/,\s+/)) {
      const m = part.trim().match(/^(\S+)\s+(\d+)w$/);
      if (m) found.push({ u: new URL(m[1], document.baseURI).href, w: +m[2] });
    }
    found.sort((a, b) => a.w - b.w);
    const list = [];
    const u = new URL(img.currentSrc || img.src, document.baseURI);
    // Shopify makes any size on request, up to the size of the uploaded picture.
    if ((u.hostname === 'cdn.shopify.com' || u.pathname.includes('/cdn/shop/')) && !u.searchParams.has('crop') && !/_crop_/.test(u.pathname)) {
      u.pathname = u.pathname.replace(/_(\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande)(@\dx)?(?=\.\w+$)/, '');
      u.searchParams.delete('height');
      u.searchParams.set('width', Math.min(4000, need));
      list.push(u.href);
    }
    const best = found.find(f => f.w >= need) || found[found.length - 1];
    if (best) list.push(best.u);
    return list.filter(x => x !== img.currentSrc);
  };
  const load = src => new Promise(resolve => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });
  const one = async img => {
    const r = img.getBoundingClientRect();
    // With srcset, naturalWidth is the size on the page, so the file itself is measured instead.
    const file = await load(img.currentSrc || img.src);
    const need = Math.ceil(r.width * dpr);
    if (!file || over || file.naturalWidth >= need * 0.95) return;
    const had = file.naturalWidth, ratio = had / file.naturalHeight;
    for (const src of larger(img, need)) {
      const big = await load(src);
      if (over) return;
      // Same picture only: a different shape means a different crop.
      if (!big || big.naturalWidth < had * 1.1 || Math.abs(big.naturalWidth / big.naturalHeight / ratio - 1) > 0.02) continue;
      if (img.parentElement && img.parentElement.tagName === 'PICTURE') img.parentElement.querySelectorAll('source').forEach(s => s.remove());
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.loading = 'eager';
      img.src = src;
      await img.decode().catch(() => {});
      const now = img.getBoundingClientRect();
      if (Math.abs(now.width - r.width) > 1 || Math.abs(now.height - r.height) > 1) {
        img.style.setProperty('width', r.width + 'px', 'important');
        img.style.setProperty('height', r.height + 'px', 'important');
      }
      changed++;
      return;
    }
  };
  const queue = [...document.images].filter(i => {
    const r = i.getBoundingClientRect(), src = i.currentSrc || i.src;
    return r.width >= 40 && r.height >= 40 && r.left < innerWidth && r.right > 0 && i.naturalWidth > 1
      && /^https?:/.test(src) && !/\.(svg|gif)(\?|$)/i.test(src);
  }).slice(0, 150);
  const worker = async () => { while (queue.length && !over) await one(queue.shift()).catch(() => {}); };
  await Promise.race([Promise.all(Array.from({ length: 6 }, worker)), new Promise(r => setTimeout(r, ms))]);
  over = true;
  return changed;
}

/** Makes the page's own letters see-through. Icons drawn with ::before stay. */
function hideLetters() {
  const css = window.__snapLetters = new CSSStyleSheet();
  css.replaceSync('*{-webkit-text-fill-color:transparent!important}*::before,*::after{-webkit-text-fill-color:currentcolor!important}');
  // The style of a page does not reach inside a widget with its own shadow root, so each gets it too.
  const roots = r => [r, ...[...r.querySelectorAll('*')].filter(e => e.shadowRoot).flatMap(e => roots(e.shadowRoot))];
  window.__snapRoots = roots(document);
  for (const root of window.__snapRoots) root.adoptedStyleSheets = [...root.adoptedStyleSheets, css];
}
/** Makes the marked logos, icons and photos see-through as well. */
function hideGraphics() {
  const css = window.__snapGraphics = new CSSStyleSheet();
  css.replaceSync('[data-snap-g]{opacity:0!important}');
  for (const root of window.__snapRoots) root.adoptedStyleSheets = [...root.adoptedStyleSheets, css];
}
/** Runs before the page's own code, so that freeze() can also hold back its reactions to size and scroll changes. */
function prepare() {
  const hold = e => { if (window.__snapFrozen) e.stopImmediatePropagation(); };
  for (const name of ['resize', 'scroll', 'orientationchange']) window.addEventListener(name, hold, true);
  for (const name of ['ResizeObserver', 'IntersectionObserver']) {
    const Original = window[name];
    if (Original) window[name] = class extends Original { constructor(fn, options) { super((...a) => { if (!window.__snapFrozen) fn(...a); }, options); } };
  }
}
/** Stops sliders, countdowns and late widgets from changing the page while it is photographed. */
function freeze() {
  window.__snapFrozen = true;
  const last = setTimeout(() => {}, 0);
  for (let i = Math.max(0, last - 20000); i <= last; i++) { clearTimeout(i); clearInterval(i); }
  window.setTimeout = window.setInterval = window.requestAnimationFrame = window.requestIdleCallback = () => 0;
  document.querySelectorAll('video').forEach(v => { try { v.pause(); } catch (e) {} });
}
function bringLettersBack() {
  for (const root of window.__snapRoots || []) root.adoptedStyleSheets = root.adoptedStyleSheets.filter(s => s !== window.__snapLetters && s !== window.__snapGraphics);
}
/** Scrolls at once and says where it ended up. Bars fixed to the window belong at the top of the page only. */
function scrollToRow(y) {
  if (!window.__snapFixed) window.__snapFixed = [];
  for (const [el, old] of window.__snapFixed) el.style.opacity = old;
  window.__snapFixed = [];
  window.scrollTo({ top: y, behavior: 'instant' });
  if (scrollY > 0) {
    const all = root => [...root.querySelectorAll('*')].flatMap(el => (el.shadowRoot ? [el, ...all(el.shadowRoot)] : [el]));
    for (const el of all(document.body)) {
      const s = getComputedStyle(el);
      if (s.position === 'fixed' && s.visibility !== 'hidden') { window.__snapFixed.push([el, el.style.opacity]); el.style.setProperty('opacity', '0', 'important'); }
      // A background that stays put while the page scrolls would differ in every picture.
      if (s.backgroundAttachment.includes('fixed')) el.style.setProperty('background-attachment', 'scroll', 'important');
    }
  }
  return scrollY;
}
/** Where things are, as one line of text. If it changes between two pictures, the page moved. */
function positions() {
  const out = [document.documentElement.scrollHeight];
  for (const el of document.querySelectorAll('h1,h2,h3,h4,p,a,img,td,button,li')) {
    const r = el.getBoundingClientRect();
    if (r.width) out.push(Math.round(r.left) + ':' + Math.round(r.top + scrollY));
  }
  return out.join();
}

function hideSelectors(selectors) {
  let n = 0;
  for (const s of selectors) {
    try { document.querySelectorAll(s).forEach(el => { el.style.setProperty('display', 'none', 'important'); n++; }); } catch (e) {}
  }
  return n;
}

/** Reads text positions, hideable boxes and product facts from the final layout. */
function readPage() {
  const W = document.documentElement.clientWidth;
  const H = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  const round = n => Math.round(n * 1000) / 1000;

  // How a line is drawn. Null when it has no plain colour of its own, such as text filled with a gradient.
  const opacities = new Map();
  const opacityOf = el => {
    if (!el) return 1;
    if (!opacities.has(el)) opacities.set(el, opacityOf(el.parentElement) * +getComputedStyle(el).opacity);
    return opacities.get(el);
  };
  // Text for screen readers only: it sits in a box clipped down to nothing.
  const clipped = new Map();
  const isClipped = el => {
    if (!el || el === document.body) return false;
    if (!clipped.has(el)) {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      clipped.set(el, ((s.overflowX !== 'visible' || s.clip !== 'auto' || s.clipPath !== 'none') && s.display !== 'inline' && (r.width < 3 || r.height < 3 || /^rect\(0px, 0px, 0px, 0px\)|^rect\(1px, 1px, 1px, 1px\)/.test(s.clip) || s.clipPath === 'inset(50%)')) || isClipped(el.parentElement));
    }
    return clipped.get(el);
  };
  const fontOf = (el, cs) => {
    if (isClipped(el)) return null;
    const color = cs.webkitTextFillColor;
    if (/^rgba\(.*,\s*0\)$/.test(color) || color === 'transparent') return null;
    // The line under or through text stays in the picture, so it needs a colour of its own.
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.textDecorationLine !== 'none') e.style.setProperty('text-decoration-color', s.textDecorationColor, 'important');
    }
    const x = {};
    for (const [p, normal] of [['text-transform', 'none'], ['font-feature-settings', 'normal'], ['font-variation-settings', 'normal'], ['font-stretch', '100%'],
      ['font-variant-caps', 'normal'], ['font-variant-numeric', 'normal'], ['font-variant-ligatures', 'normal'], ['font-kerning', 'auto'], ['word-spacing', '0px'], ['text-rendering', 'auto'], ['font-optical-sizing', 'auto']]) {
      const v = cs.getPropertyValue(p);
      if (v && v !== normal) x[p] = v;
    }
    return { family: cs.fontFamily, weight: cs.fontWeight, style: cs.fontStyle, spacing: parseFloat(cs.letterSpacing) || 0, color, opacity: round(opacityOf(el)), x };
  };

  const text = [];
  const range = document.createRange();
  function* textNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      if (walker.currentNode.nodeType === 3) yield walker.currentNode;
      else if (walker.currentNode.shadowRoot) yield* textNodes(walker.currentNode.shadowRoot);
    }
  }
  /** A word broken over two lines is two pieces, each with its own place. */
  const pieces = (node, from, word) => {
    range.setStart(node, from); range.setEnd(node, from + word.length);
    const rects = range.getClientRects();
    if (rects.length < 2 || Math.abs(rects[0].top - rects[rects.length - 1].top) < 2) return [[word, range.getBoundingClientRect()]];
    const out = [];
    for (let i = 0; i < word.length; i++) {
      range.setStart(node, from + i); range.setEnd(node, from + i + 1);
      const r = range.getBoundingClientRect(), last = out[out.length - 1];
      if (!r.width) continue;
      if (last && Math.abs(last[1].top - r.top) < 2) { last[0] += word[i]; last[1] = new DOMRect(last[1].x, last[1].y, r.right - last[1].x, last[1].height); }
      else out.push([word[i], r]);
    }
    return out;
  };
  for (const node of textNodes(document.body)) {
    if (text.length >= 20000) break;
    const parent = node.parentElement;
    if (!node.data.trim() || !parent || parent.closest('script,style,noscript,template')) continue;
    if (parent.checkVisibility && !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const cs = getComputedStyle(parent), size = parseFloat(cs.fontSize) || 12, font = fontOf(parent, cs);
    const justified = cs.textAlign === 'justify';
    let run = null;
    for (const m of node.data.matchAll(/\S+/g)) {
      // PDF readers turn web and email addresses into links by themselves, so those stay a picture.
      const address = /https?:|www\.|@/i.test(m[0]);
      for (const [word, r] of pieces(node, m.index, m[0])) {
      if (r.width < 1 || r.height < 1 || r.left < -2 || r.right > W + 2) continue;
      if (run && !address && !justified && Math.abs(run.y - r.top) < 2 && r.left >= run.x) {
        run.t += ' ' + word; run.w = r.right - run.x;
      } else {
        run = { t: word, x: r.left, y: r.top, w: r.width, h: r.height, s: size, f: address ? null : font };
        text.push(run);
        if (address) run = null;
      }
      }
    }
  }
  for (const r of text) { r.x = round(r.x); r.y = round(r.y + scrollY); r.w = round(r.w); r.h = round(r.h); }

  const path = el => {
    const parts = [];
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) { parts.unshift('#' + CSS.escape(el.id)); return parts.join('>'); }
      let n = 1;
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === el.tagName) n++;
      parts.unshift(`${el.tagName.toLowerCase()}:nth-of-type(${n})`);
    }
    return 'body>' + parts.join('>');
  };
  const boxes = [];
  for (const el of document.querySelectorAll('body *')) {
    if (boxes.length >= 1500) break;
    if (el.matches('script,style,svg *,br,option,tr,td,th,tbody,thead,span,b,strong,em,i')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 24 || r.left >= W || r.width * r.height < 1600) continue;
    if (r.height > H * 0.92 && r.width > W * 0.9) continue;
    const parent = boxes.find(b => b.el === el.parentElement);
    if (parent && Math.abs(parent.w - r.width) < 3 && Math.abs(parent.h - r.height) < 3) continue;
    const heading = el.querySelector('h1,h2,h3,h4');
    const label = (el.getAttribute('aria-label') || (heading && heading.textContent) || el.getAttribute('alt')
      || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 48)
      || (el.querySelector('img') || el.tagName === 'IMG' ? 'Image' : 'Section');
    boxes.push({ el, s: path(el), l: label, x: r.left, y: r.top + scrollY, w: r.width, h: r.height });
  }

  const inPage = el => !el.closest('header,footer,nav') && el.getBoundingClientRect().width > 0;
  const specs = new Set();
  document.querySelectorAll('table tr').forEach(tr => {
    const cells = tr.querySelectorAll('td,th');
    if (cells.length === 2 && inPage(tr)) specs.add(cells[0].textContent.trim().replace(/\s+/g, ' ').replace(/:$/, '').slice(0, 60));
  });
  document.querySelectorAll('dl dt').forEach(dt => { if (inPage(dt)) specs.add(dt.textContent.trim().replace(/\s+/g, ' ').replace(/:$/, '').slice(0, 60)); });
  specs.delete('');
  const imgs = new Set();
  let broken = 0;
  for (const i of document.images) {
    const r = i.getBoundingClientRect();
    if (r.width < 40 || r.height < 40 || r.left >= W || r.right <= 0 || (i.checkVisibility && !i.checkVisibility())) continue;
    const src = i.currentSrc || i.src;
    if (src && !/\.svg|image\/svg/.test(src) && i.naturalWidth === 0) broken++;
    else if (r.width >= 80 && inPage(i)) imgs.add(src.split('?')[0]);
  }
  const main = document.querySelector('main') || document.body;
  // Things that look broken when a page ends in the middle of them.
  const keep = [];
  const hold = (top, bottom) => { if (bottom - top > 8) keep.push([round(top + scrollY), round(bottom + scrollY)]); };
  for (const el of document.querySelectorAll('tr,li,img,figure,dt,blockquote,button,article,summary,h1,h2,h3,h4,h5,[class*=card],[class*=product-item],[class*=review-item]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || r.height < 8 || r.right <= 0 || r.left >= W || (el.matches('li') && r.height > 400)) continue;
    // A heading stays with the first lines below it.
    hold(r.top, r.bottom + (/^H\d$/.test(el.tagName) ? 72 : 0));
  }
  for (const r of text) keep.push([r.y, r.y + r.h]);

  const outline = [];
  for (const el of document.querySelectorAll('h1,h2,h3,summary,[role=tab],button[aria-expanded=true]')) {
    const r = el.getBoundingClientRect(), t = (el.innerText || '').trim().replace(/\s+/g, ' ');
    if (r.width < 2 || r.height < 2 || isClipped(el) || r.right <= 0 || r.left >= W || t.length < 3 || t.length > 120 || el.closest('header,footer,nav,[class*=header-menu],[aria-hidden=true]')) continue;
    if (!/^H/.test(el.tagName) && el.querySelector('h1,h2,h3')) continue;
    outline.push({ t, h1: el.tagName === 'H1', y: round(r.top + scrollY) });
  }
  outline.sort((a, b) => a.y - b.y);

  return {
    keep, outline: outline.filter((o, i) => !outline.slice(0, i).some(p => p.t === o.t && Math.abs(p.y - o.y) < 60)).slice(0, 80),
    width: W, height: H, title: document.title.trim(),
    heading: ((document.querySelector('h1') || {}).textContent || '').trim().replace(/\s+/g, ' '),
    text, broken,
    boxes: boxes.map(({ s, l, x, y, w, h }) => ({ s, l, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) })),
    facts: {
      images: imgs.size,
      specs: [...specs].slice(0, 300),
      words: (main.innerText || '').split(/\s+/).filter(Boolean).length,
      documents: new Set([...document.querySelectorAll('a[href*=".pdf" i]')].map(a => a.href)).size,
      videos: document.querySelectorAll('video,iframe[src*=youtube],iframe[src*=vimeo]').length
    }
  };
}

/** Finds the logos, icons and photos, marks them, and notes how each is drawn. */
function readGraphics() {
  const W = document.documentElement.clientWidth, num = v => Math.round(v * 1000) / 1000;
  const list = [];
  let drawings = 0;
  const radiusOf = (s, w, h) => ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(c => {
    const [a, b = a] = s[`border${c}Radius`].split(' ');
    const px = (v, size) => (v.endsWith('%') ? parseFloat(v) / 100 * size : parseFloat(v) || 0);
    return [num(px(a, w)), num(px(b, h))];
  });
  const parentOf = el => el.parentElement || (el.getRootNode().host || null);
  /** The part that shows after every box around it has cut it, and whether it is drawn plainly. */
  const frame = (el, rect, own) => {
    let { left, top, right, bottom } = rect, radius = radiusOf(own, rect.width, rect.height), opacity = +own.opacity;
    let free = own.position === 'fixed';
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = parentOf(e)) {
      const s = getComputedStyle(e);
      if (s.filter !== 'none' || s.mixBlendMode !== 'normal' || s.clipPath !== 'none' || (s.maskImage && s.maskImage !== 'none')) return null;
      if (e === el) continue;
      opacity *= +s.opacity;
      if (free || (s.overflowX === 'visible' && s.overflowY === 'visible')) continue;
      const r = e.getBoundingClientRect();
      const b = { left: r.left + parseFloat(s.borderLeftWidth), top: r.top + parseFloat(s.borderTopWidth), right: r.right - parseFloat(s.borderRightWidth), bottom: r.bottom - parseFloat(s.borderBottomWidth) };
      if (s.overflowX !== 'visible') { left = Math.max(left, b.left); right = Math.min(right, b.right); }
      if (s.overflowY !== 'visible') { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); }
      const rr = radiusOf(s, r.width, r.height);
      if (rr.some(x => x[0]) && Math.abs(b.left - left) < 1 && Math.abs(b.right - right) < 1 && Math.abs(b.top - top) < 1 && Math.abs(b.bottom - bottom) < 1) radius = rr;
    }
    left = Math.max(0, left); right = Math.min(W, right); top = Math.max(-scrollY, top);
    return right - left < 2 || bottom - top < 2 ? null : { clip: { x: num(left), y: num(top + scrollY), w: num(right - left), h: num(bottom - top) }, radius, opacity: num(opacity) };
  };

  const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'clip-rule', 'stop-color', 'stop-opacity', 'display', 'visibility', 'paint-order', 'vector-effect'];
  const NS = 'http://www.w3.org/2000/svg';
  /** A copy of a drawing that looks the same on its own, without the page's styles. */
  const standalone = (svg, r) => {
    const copy = svg.cloneNode(true), parts = [svg, ...svg.querySelectorAll('*')], copies = [copy, ...copy.querySelectorAll('*')];
    if (parts.length > 900 || svg.querySelector('foreignObject,image,text,animate,animateTransform')) return null;
    for (const [i, el] of parts.entries()) {
      const s = getComputedStyle(el), c = copies[i];
      c.removeAttribute('class'); c.removeAttribute('style');
      for (const p of PAINT) { const v = s.getPropertyValue(p); if (v && !(i === 0 && (p === 'opacity' || p === 'display'))) c.style.setProperty(p, v); }
      if (i && s.transform !== 'none' && !el.hasAttribute('transform')) { c.style.transform = s.transform; c.style.transformOrigin = s.transformOrigin; c.style.transformBox = s.transformBox; }
    }
    for (const u of copy.querySelectorAll('use')) {
      const ref = u.getAttribute('href') || u.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
      if (!ref.startsWith('#')) return null;
      const from = svg.getRootNode().getElementById(ref.slice(1)) || document.getElementById(ref.slice(1));
      if (!from) return null;
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('style', u.getAttribute('style') || '');
      const x = u.getAttribute('x') || 0, y = u.getAttribute('y') || 0;
      g.setAttribute('transform', `${u.getAttribute('transform') || ''} translate(${parseFloat(x) || 0} ${parseFloat(y) || 0})`);
      let inner = from.cloneNode(true);
      inner.removeAttribute('id');
      if (from.tagName.toLowerCase() === 'symbol') {
        const s = document.createElementNS(NS, 'svg');
        for (const a of ['viewBox', 'preserveAspectRatio']) if (from.hasAttribute(a)) s.setAttribute(a, from.getAttribute(a));
        s.setAttribute('width', u.getAttribute('width') || '100%'); s.setAttribute('height', u.getAttribute('height') || '100%');
        s.append(...inner.childNodes);
        inner = s;
      }
      g.append(inner);
      u.replaceWith(g);
    }
    copy.querySelectorAll('script,a[href],title').forEach(e => { if (e.tagName === 'a') e.removeAttribute('href'); else e.remove(); });
    copy.setAttribute('xmlns', NS);
    if (!copy.hasAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${svg.clientWidth || r.width} ${svg.clientHeight || r.height}`);
    copy.setAttribute('width', num(r.width)); copy.setAttribute('height', num(r.height));
    const out = new XMLSerializer().serializeToString(copy);
    return out.length < 400000 ? out : null;
  };

  const roots = r => [r, ...[...r.querySelectorAll('*')].filter(e => e.shadowRoot).flatMap(e => roots(e.shadowRoot))];
  for (const root of roots(document)) for (const el of root.querySelectorAll('img,svg')) {
    el.removeAttribute('data-snap-g');
    if (list.length >= 900 || (el.parentElement && el.parentElement.closest('svg'))) continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect(), isSvg = el.tagName.toLowerCase() === 'svg';
    if (r.width < 5 || r.height < 5 || r.right <= 0 || r.left >= W || r.top + scrollY < -5) continue;
    if (isSvg && (r.width > 1400 || ++drawings > 700)) continue;
    const s = getComputedStyle(el), f = frame(el, r, s);
    if (!f || f.opacity < 0.02) continue;
    const k = isSvg || !el.offsetWidth ? 1 : r.width / el.offsetWidth, side = p => (parseFloat(s[`border${p}Width`]) + parseFloat(s[`padding${p}`])) * k || 0;
    const box = { x: num(r.left + side('Left')), y: num(r.top + scrollY + side('Top')), w: num(r.width - side('Left') - side('Right')), h: num(r.height - side('Top') - side('Bottom')) };
    if (box.w < 3 || box.h < 3) continue;
    const g = { ...f, box, fit: 'fill', pos: '50% 50%' };
    if (isSvg) {
      g.kind = 'svg';
      g.svg = standalone(el, { width: box.w, height: box.h });
      if (!g.svg) continue;
    } else {
      g.src = el.currentSrc || el.src;
      if (!g.src || !el.complete || !el.naturalWidth) continue;
      g.kind = /\.svg(\?|#|$)|^data:image\/svg/i.test(g.src) ? 'svg' : 'photo';
      g.fit = s.objectFit; g.pos = s.objectPosition;
    }
    el.setAttribute('data-snap-g', '');
    list.push(g);
  }
  return list;
}

/** Addresses of every photo in the product's own gallery, also the ones a slider hides. */
async function productPhotos() {
  const found = [], add = u => { if (typeof u === 'object' && u) u = u.src || u.url || u.contentUrl; if (u) try { found.push(new URL(u, location.href).href); } catch (e) {} };
  if (/\/products\/[^/]+/.test(location.pathname)) {
    try {
      const res = await fetch(location.pathname.replace(/\/+$/, '') + '.js', { headers: { accept: 'application/json' } });
      const p = res.ok && /json|javascript/.test(res.headers.get('content-type') || '') ? JSON.parse(await res.text()) : null;
      if (p && Array.isArray(p.images)) p.images.forEach(add);
    } catch (e) {}
  }
  if (!found.length) {
    const walk = o => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      if ([].concat(o['@type'] || []).some(t => /^Product(Group)?$/.test(t))) [].concat(o.image || []).forEach(add);
      if (o['@graph']) walk(o['@graph']);
      if (o.mainEntity) walk(o.mainEntity);
    };
    document.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { walk(JSON.parse(s.textContent)); } catch (e) {} });
    document.querySelectorAll('[class*=gallery i] img,[class*=product__media] img,[class*=product-media] img,[class*=product-image] img,[data-fancybox] img').forEach(i => {
      if (i.closest('header,footer,nav,[class*=recommend],[class*=related],[class*=card]')) return;
      const link = i.closest('a[href]');
      add(link && /\.(jpe?g|png|webp)(\?|$)/i.test(link.href) ? link.href : i.currentSrc || i.dataset.src || i.src);
    });
  }
  // One photo often comes in several sizes. The name without its size tells them apart.
  const seen = new Set();
  return found.filter(u => {
    if (!/^https?:/.test(u) || /\.svg(\?|$)/i.test(u)) return false;
    const key = new URL(u).pathname.replace(/[_-](\d{2,4}x\d{0,4}|x\d{2,4})(@\dx)?(?=\.\w+$)/, '');
    return !seen.has(key) && seen.add(key);
  }).slice(0, 30).map(u => {
    const x = new URL(u);
    if (x.hostname === 'cdn.shopify.com' || x.pathname.includes('/cdn/shop/')) { x.searchParams.delete('height'); x.searchParams.set('width', 3000); }
    return x.href;
  });
}

/** Large things still floating over the page after cleaning. */
function countOverlays() {
  const everything = root => [...root.querySelectorAll('*')].flatMap(el => (el.shadowRoot ? [el, ...everything(el.shadowRoot)] : [el]));
  return everything(document.body).filter(el => {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed' || s.visibility === 'hidden' || +s.opacity < 0.05 || s.pointerEvents === 'none') return false;
    const r = el.getBoundingClientRect();
    return r.width * r.height > innerWidth * innerHeight * 0.25 && r.bottom > 0 && r.top < innerHeight;
  }).length;
}

module.exports = { scrollThrough, waitForImages, hiddenSections, cleanPage, hideSelectors, sharpenImages, scrollToRow, hideLetters, hideGraphics, bringLettersBack, readGraphics, productPhotos, positions, prepare, freeze, readPage, countOverlays };
