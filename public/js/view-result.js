import { $, $$, esc, icon, tick, api, toast, size, when, plural, shortLink, calm } from './util.js';
import { S, go, byId, put, versions, isReady, redo, remove, draft, resetDraft, sheetFrom, prefs, savePrefs, pdfUrl } from './state.js';
import { moveTo } from './clients.js';
import { useImage } from './view-new.js';
import { sizePicker, readSize } from './size.js';
import { count, celebrate } from './motion.js';

export function viewResult(el, id, { rerender, from }) {
  const p = byId(id);
  if (!p || p.deletedAt) {
    el.innerHTML = `<div class="empty"><h2 tabindex="-1">${p ? 'This PDF is in the Trash' : 'This PDF is no longer here'}</h2><p>${p ? 'Restore it to open it again.' : 'It may have been deleted.'}</p><a class="btn primary" href="${p ? '#/trash' : '#/library'}">${p ? 'Open Trash' : 'Open Library'}</a></div>`;
    return {};
  }
  S.last = id;
  const o = p.options || {}, ready = isReady(p), all = versions(p), fresh = Boolean(from && from.startsWith('#/job/'));
  const facts = [p.pages && plural(p.pages, 'page'), size(p.size), o.level && 'sharpened', when(p.createdAt)].filter(Boolean).join(', ');
  const file = pdfUrl(id, '/file');
  const tool = (name, ic, text, tag = 'button', href = '') => `<${tag} class="tool" ${tag === 'a' ? `href="${href}"` : `type="button" id="${name}"`}>${icon(ic)}<span>${text}</span></${tag}>`;
  const pageSize = o.layout === 'pages' ? o.paper : 'long';
  el.innerHTML = `<div class="result">
    <div class="rhead"><a class="icon-btn" href="#/library" aria-label="Back to Library" title="Back to Library">${icon('back')}</a>
      <div class="rname"><div class="titleline" id="title"><h1 tabindex="-1" title="${esc(p.title)}">${esc(p.title)}</h1><button class="icon-btn" id="rename" aria-label="Rename" title="Rename">${icon('pen')}</button></div>
      ${p.url ? `<a class="small-text link" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(shortLink(p.url))}</a>` : ''}</div>
      <button class="btn small saveto ${p.client ? 'on' : ''}" id="folder" aria-label="${p.client ? `Saved for ${esc(p.client)}. Change the client` : 'Save to a client'}">${icon('folder')}<span>${p.client ? esc(p.client) : 'Save to a client'}</span></button>
      <button class="icon-btn danger" id="delete" aria-label="Delete" title="Delete">${icon('trash')}</button></div>
    <div class="rbody">
      ${p.previews ? `<div class="look"><div class="mini" aria-hidden="true"><div class="mini-in">${p.sheets.map((_, i) => `<img src="${pdfUrl(id, `/page${i}`)}" alt="" draggable="false">`).join('')}<div class="here"></div></div></div>
        <div class="viewer ${fresh ? 'arrive' : ''}" tabindex="0" role="region" aria-label="PDF preview">${p.sheets.map(([w, h], i) =>
        `<div class="paper"><img src="${pdfUrl(id, `/page${i}`)}" width="${w}" height="${h}" alt="Page ${i + 1} of ${p.pages}"></div>`).join('')}
        ${p.pages > p.previews ? `<p class="muted">Open the PDF to see all ${p.pages} pages.</p>` : ''}</div>
        <div class="zoom" role="group" aria-label="Preview size"><button type="button" data-zoom="out" aria-label="Zoom out">${icon('minus')}</button><output>Fit</output><button type="button" data-zoom="in" aria-label="Zoom in">${icon('plus')}</button>
          <button type="button" class="word" data-zoom="fit">Fit width</button><button type="button" class="word" data-zoom="whole">Whole page</button></div></div>`
      : `<div class="viewer frame"><iframe src="${file}#view=FitH" title="PDF preview"></iframe></div>`}
      <aside class="panel">
        <div class="state ${ready ? '' : 'look-at'}"><span class="badge">${icon(ready ? 'check' : 'alert')}</span><div><h2>${p.checks ? (ready ? 'Ready to send' : 'Needs a look') : 'Saved PDF'}</h2><span class="small-text" id="facts">${esc(facts)}</span></div></div>
        <div class="get"><a class="btn primary big" href="${file}?download=1" download>${icon('download', 'drop-ic')}Download PDF</a>
          <a class="btn big only" href="${file}" target="_blank" rel="noopener" aria-label="Open in a new tab" title="Open in a new tab">${icon('open')}</a></div>
        <div class="toolset">
          ${p.map ? tool('', 'eyeoff', 'Hide parts', 'a', `#/hide/${encodeURIComponent(id)}`) : ''}
          ${o.layout ? tool('size', 'resize', 'Change size') : ''}
          ${o.layout || p.url ? tool('change', 'pen', 'Edit') : ''}
          ${p.url || p.urls ? tool('again', 'redo', 'Recapture') : ''}
          ${p.map && o.hide && o.hide.length ? tool('unhide', 'eye', 'Show hidden') : ''}</div>
        ${o.layout ? `<form class="resize" hidden>${sizePicker(o)}
          ${p.kind === 'compare' ? '' : `<fieldset><legend class="opt-title">Pages</legend><div class="tiles four">${[['long', 'One page'], ['A4', 'A4'], ['Letter', 'Letter'], ['A3', 'A3']].map(([v, t]) => `<label class="tile"><input type="radio" name="page" value="${v}" ${v === pageSize ? 'checked' : ''}><b>${t}</b></label>`).join('')}</div></fieldset>`}
          <button class="btn primary">Make this size</button><p class="small-text">Saved as a new version. This one stays.</p></form>` : ''}
        <div class="notes">
        ${p.checks ? `<div><div class="side-title">Checked for you</div><ul class="checks">${[...p.checks.entries()].sort((a, b) => a[1].ok - b[1].ok).map(([i, c], n) => `<li style="--d:${fresh ? 200 + n * 120 : 0}ms">${c.ok ? tick(fresh ? 300 + n * 120 : -1000) : '<span class="bang" role="img" aria-label="Needs a look">!</span>'}<div>${esc(c.text.replace('open Settings, then', 'choose Edit, then'))}${c.fix ? `<br><button class="btn small" data-fix="${i}">${esc(c.fix.label)}</button>` : ''}</div></li>`).join('')}</ul></div>` : ''}
        ${p.difference && p.difference.rows.length ? `<div><div class="side-title">What changed</div><ul class="diff">${p.difference.rows.map(r => `<li class="${r.up ? 'up' : ''}">${esc(r.text)}</li>`).join('')}</ul>${p.difference.newSpecs.length ? `<p class="small-text" style="margin-top:8px">New: ${esc(p.difference.newSpecs.join(', '))}</p>` : ''}</div>` : ''}
        ${all.length > 1 ? `<div class="vers"><div class="side-title">Versions</div>${all.map((v, i) => `<a href="#/pdf/${encodeURIComponent(v.id)}" ${v.id === id ? 'aria-current="true"' : ''}><span>${i ? `Version ${all.length - i}` : 'Latest'}</span><span class="small-text">${when(v.createdAt)}, ${size(v.size)}</span></a>`).join('')}</div>` : ''}</div>
      </aside></div></div>`;

  if (fresh) {
    const shown = facts.replace(size(p.size), '\u0000').split('\u0000');
    count($('#facts', el), p.size, v => `${shown[0]}${size(v)}${shown[1] || ''}`, 900);
    if (ready) setTimeout(() => { if (el.isConnected) celebrate($('.badge', el)); }, 350);
  }
  const stop = p.previews ? preview($('.look', el), p.sheets) : null;
  const on = (sel, fn) => { const b = $(sel, el); if (b) b.onclick = fn; };
  const again = changes => async e => { const b = e.currentTarget; b.disabled = true; await redo(p, changes); b.disabled = false; };
  $$('[data-fix]', el).forEach(b => {
    const { fix } = p.checks[b.dataset.fix];
    b.onclick = fix.action === 'hide' ? () => go(`#/hide/${encodeURIComponent(id)}`) : again(fix.options);
  });
  const resize = $('.resize', el);
  if (resize) {
    on('#size', () => {
      resize.hidden = !resize.hidden;
      $('.notes', el).hidden = !resize.hidden;
      $('#size', el).setAttribute('aria-expanded', String(!resize.hidden));
    });
    resize.onsubmit = async e => {
      e.preventDefault();
      const size = readSize(resize), picked = $('[name=page]:checked', resize), page = picked && picked.value, b = $('button', resize);
      if (!size) return;
      b.disabled = true;
      await redo(p, { ...size, email: false, ...(page ? { layout: page === 'long' ? 'long' : 'pages', ...(page === 'long' ? { a4: !(o.width <= 768) } : { paper: page }) } : {}) });
      b.disabled = false;
    };
  }
  on('#again', again({}));
  on('#unhide', again({ hide: [] }));
  on('#delete', () => { go('#/library'); remove([id]); });
  on('#change', () => change(p));
  on('#folder', async () => { if (await moveTo([id])) rerender(); });
  on('#rename', () => {
    const box = $('#title', el);
    box.innerHTML = `<form class="rename"><input type="text" value="${esc(p.title)}" maxlength="200" aria-label="PDF name"><button class="btn primary">Save</button><button type="button" class="btn quiet">Cancel</button></form>`;
    const input = $('input', box);
    input.focus(); input.select();
    $('[type=button]', box).onclick = rerender;
    input.onkeydown = e => { if (e.key === 'Escape') rerender(); };
    $('form', box).onsubmit = async e => {
      e.preventDefault();
      try { put(await api('PATCH', pdfUrl(id), { title: input.value })); rerender(); toast('Renamed'); } catch (x) { toast(x.message); }
    };
  });
  return { leave: stop || (() => {}) };
}

/** Zoom, and a small map of the whole PDF that shows where you are and takes you anywhere. */
function preview(box, sheets) {
  const viewer = $('.viewer', box), mini = $('.mini', box), inner = $('.mini-in', box), here = $('.here', box), out = $('output', box);
  let mode = 'fit', scale = 1;
  const fitWidth = () => Math.max(120, viewer.clientWidth - 48);
  const wholeScale = () => Math.min(1, (viewer.clientHeight - 48) / (fitWidth() * sheets[0][1] / sheets[0][0]));
  const track = () => {
    const total = viewer.scrollHeight, h = inner.offsetHeight;
    here.style.height = `${Math.min(1, viewer.clientHeight / total) * h}px`;
    here.style.transform = `translateY(${viewer.scrollTop / total * h}px)`;
  };
  const layout = () => {
    if (mode === 'whole') scale = wholeScale();
    const at = viewer.scrollTop / Math.max(1, viewer.scrollHeight);
    viewer.style.setProperty('--paper', `${fitWidth() * scale}px`);
    viewer.scrollTop = at * viewer.scrollHeight;
    out.textContent = `${Math.round(scale * 100)}%`;
    $$('[data-zoom=fit],[data-zoom=whole]', box).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.zoom === mode)));
    // The map is as wide as fits, and never taller than the space it has.
    const tall = sheets.reduce((n, [w, h]) => n + h / w, 0), room = mini.clientHeight;
    inner.style.width = `${Math.min(88, Math.max(14, (room - (sheets.length - 1) * 3) / tall))}px`;
    track();
  };
  const zoom = how => {
    if (how === 'fit') { mode = 'fit'; scale = 1; }
    else if (how === 'whole') mode = 'whole';
    else { mode = ''; scale = Math.min(3, Math.max(0.1, scale * (how === 'in' ? 1.25 : 0.8))); if (Math.abs(scale - 1) < 0.08) { scale = 1; mode = 'fit'; } }
    layout();
  };
  box.addEventListener('click', e => { const b = e.target.closest('[data-zoom]'); if (b) zoom(b.dataset.zoom); });
  viewer.addEventListener('scroll', track, { passive: true });
  viewer.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 'in' : 'out'); } }, { passive: false });
  viewer.addEventListener('keydown', e => { const how = { '+': 'in', '=': 'in', '-': 'out', 0: 'fit' }[e.key]; if (how && !e.ctrlKey && !e.metaKey) { e.preventDefault(); zoom(how); } });
  const jump = (e, smooth) => {
    const r = inner.getBoundingClientRect(), at = (e.clientY - r.top) / r.height;
    viewer.scrollTo({ top: at * viewer.scrollHeight - viewer.clientHeight / 2, behavior: smooth ? 'smooth' : 'instant' });
  };
  mini.addEventListener('pointerdown', e => { mini.setPointerCapture(e.pointerId); jump(e, !calm()); });
  mini.addEventListener('pointermove', e => { if (mini.hasPointerCapture(e.pointerId)) jump(e, false); });
  const watch = new ResizeObserver(layout);
  watch.observe(viewer); watch.observe(mini);
  $$('img', inner).forEach(i => i.addEventListener('load', track));
  layout();
  return () => watch.disconnect();
}

/** Opens the New PDF screen with this PDF's link and product data filled in. */
async function change(p) {
  const o = p.options || {};
  if (o.client) { prefs.client = o.client; savePrefs(); }
  const base = { series: p.id, seriesTitle: p.title, title: o.title || '', hide: o.hide || [] };
  if (p.kind === 'image') {
    const res = await fetch(pdfUrl(p.id, '/source')).catch(() => null);
    if (!res || !res.ok) return toast("The original image isn't available any more.");
    // The saved copy carries no type. The picture decoder works it out from the content.
    if (!await useImage(new File([await res.blob()], `${p.label}.png`, { type: 'image/png' }))) return;
    Object.assign(draft, base);
    draft.sheet = sheetFrom(o, p.kind);
  } else {
    const sheet = sheetFrom(o, p.kind);
    resetDraft({ ...base, links: p.urls ? p.urls[0] : p.url, second: p.urls && !sheet ? p.urls[1] : '', compare: p.kind === 'compare' && !sheet, sheet });
  }
  go('#/new');
}

// ── Click to hide ──
export function viewHide(el, id) {
  const p = byId(id);
  if (!p || !p.map) { el.innerHTML = '<div class="empty"><h2 tabindex="-1">Nothing to hide here</h2><p>This works on PDFs made from a page link.</p><a class="btn primary" href="#/library">Open Library</a></div>'; return {}; }
  let boxes = [], picked = [];
  const { w, h } = p.map, back = `#/pdf/${encodeURIComponent(id)}`;
  const place = b => `left:${b.x / w * 100}%;top:${b.y / h * 100}%;width:${Math.min(b.w, w - b.x) / w * 100}%;height:${Math.min(b.h, h - b.y) / h * 100}%`;
  el.innerHTML = `<div class="head"><h1 tabindex="-1">Click what you want to hide</h1><a class="btn" href="${back}">Cancel</a></div>
    <div class="two"><div class="viewer" tabindex="0" role="region" aria-label="Captured page"><div class="map" aria-hidden="true"><img src="${pdfUrl(id, '/map')}" width="${w}" height="${h}" alt=""><div class="hot" hidden></div><div id="cuts"></div></div></div>
      <div class="info"><div id="picked"></div>
        <label class="check" id="remember"><input type="checkbox"><span>Always hide on ${esc(p.site)}<small>Applies to every page you capture from this site</small></span></label>
        <button class="btn primary big wide" id="apply" disabled>Hide and redo</button>
        <details><summary class="act" style="cursor:pointer">Choose from a list instead</summary><div class="parts"></div></details></div></div>`;
  const map = $('.map', el), hot = $('.hot', el), area = b => b.w * b.h;
  const holds = (a, b) => a.x <= b.x + 1 && a.y <= b.y + 1 && a.x + a.w >= b.x + b.w - 1 && a.y + a.h >= b.y + b.h - 1;
  const larger = b => boxes.filter(x => x !== b && holds(x, b) && area(x) > area(b) * 1.05).sort((x, y) => area(x) - area(y))[0];

  const draw = () => {
    $('#cuts', el).innerHTML = picked.map(b => `<div class="cutout" style="${place(b)}"></div>`).join('');
    $('#picked', el).innerHTML = picked.length ? `<div class="side-title">${plural(picked.length, 'part')} to hide</div><ul class="chips">${picked.map((b, i) => `<li><span>${esc(b.l)}</span>${larger(b) ? `<button class="btn quiet small" data-up="${i}" title="Select the larger area around this">Bigger</button>` : ''}<button class="icon-btn" data-x="${i}" aria-label="Keep ${esc(b.l)}">${icon('close')}</button></li>`).join('')}</ul>`
      : '<p class="muted">Move over the page and click a banner, button or section. Click it again to keep it.</p>';
    const apply = $('#apply', el);
    apply.disabled = !picked.length;
    apply.textContent = picked.length ? `Hide ${plural(picked.length, 'part')} and redo` : 'Hide and redo';
    $$('.parts input', el).forEach(i => { i.checked = picked.includes(boxes[i.value]); });
  };
  const add = b => { picked = [...picked.filter(x => !holds(b, x)), b]; draw(); };
  const toggle = b => { if (picked.includes(b)) { picked = picked.filter(x => x !== b); draw(); } else add(b); };
  const at = e => {
    const r = map.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * w, y = (e.clientY - r.top) / r.height * h;
    return boxes.filter(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h).sort((a, b) => area(a) - area(b));
  };
  map.onpointermove = e => { const b = at(e)[0]; hot.hidden = !b; if (b) hot.style.cssText = place(b); };
  map.onpointerleave = () => { hot.hidden = true; };
  map.onclick = e => { const under = at(e), b = under.find(x => picked.includes(x)) || under[0]; if (b) toggle(b); };
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x) toggle(picked[b.dataset.x]);
    if (b.dataset.up) add(larger(picked[b.dataset.up]));
  };
  $('#apply', el).onclick = async () => {
    $('#apply', el).disabled = true;
    const selectors = picked.map(b => b.s);
    if ($('#remember input', el).checked) {
      const saved = (S.sites[p.site] || {}).hide || [];
      try { S.sites = await api('PUT', `/api/sites/${encodeURIComponent(p.site)}`, { hide: [...new Set([...saved, ...selectors])] }); } catch (x) { toast(x.message); }
    }
    await redo(p, { hide: [...new Set([...(p.options.hide || []), ...selectors])] });
    if (el.isConnected) $('#apply', el).disabled = false;
  };
  draw();
  fetch(pdfUrl(id, '/boxes')).then(r => r.json()).then(list => {
    boxes = list;
    // The list keeps to parts someone would recognise: wide sections, top to bottom.
    $('.parts', el).innerHTML = boxes.map((b, i) => [b, i]).filter(([b]) => b.w > w * 0.4 && b.h > 40 && b.h < h * 0.6).sort((a, b) => a[0].y - b[0].y).slice(0, 40)
      .map(([b, i]) => `<label class="check"><input type="checkbox" value="${i}"><span>${esc(b.l)}</span></label>`).join('') || '<p class="small-text">Nothing to list on this page.</p>';
    $('.parts', el).onchange = e => toggle(boxes[e.target.value]);
  }).catch(() => toast("The page parts couldn't be loaded. Capture the page again."));
  return { escape: () => go(back) };
}
