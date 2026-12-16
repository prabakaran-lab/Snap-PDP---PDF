import { $, esc, icon, tick, plural, api, toast, clock, shortLink, siteIcon, downloadZip } from './util.js';
import { S, go, start, byId, resetDraft, sheetFrom, pdfUrl } from './state.js';

const linkOf = j => j.url || (j.urls && j.urls[j.step && j.step !== 'before' ? 1 : 0]) || '';
const act = async (j, what) => { try { await api('POST', `/api/jobs/${j.id}/${what}`); } catch (e) { toast(e.message); } };
const retry = j => start({
  ...(j.kind === 'compare' ? { urls: j.urls, compare: true } : { urls: [j.url] }), series: j.series, options: j.options
}).catch(e => toast(e.message));
/** Puts the job's link back into the New PDF screen. */
const backToDraft = j => {
  const parent = j.series && byId(j.series), sheet = sheetFrom(j.options, j.kind);
  resetDraft({
    links: j.urls ? j.urls[0] : j.url || '', second: j.urls && !sheet ? j.urls[1] : '', compare: j.kind === 'compare' && !sheet, sheet,
    series: parent ? parent.id : null, seriesTitle: parent ? parent.title : '', hide: j.options.hide || []
  });
  go('#/new');
};
const gone = (el, title, text) => { el.innerHTML = `<div class="empty"><h2 tabindex="-1">${title}</h2><p>${text}</p><a class="btn primary" href="#/library">Open Library</a></div>`; };

// ── One PDF being made ──
export function viewJob(el, id) {
  let shotShown = '', failed = false;
  const job = () => S.jobs.get(id);

  const draw = () => {
    const j = job();
    if (!j) return gone(el, 'This job has finished', "If it made a PDF, you'll find it in the Library.");
    if (j.status === 'done') return location.replace(`#/pdf/${encodeURIComponent(j.result)}`);
    if (j.status === 'cancelled') return gone(el, 'This PDF was cancelled', 'Nothing was saved.');
    if (j.status === 'failed') { if (!failed) { failed = true; showFailure(el, j); } return; }
    if (failed) return go(location.hash); // the password was accepted for another try, so draw the live view again
    if (!$('.stage', el)) frame(j);
    // Only touch what changed, so screen readers and animations are not restarted.
    const link = linkOf(j), bar = $('.stage-url', el);
    if (bar.dataset.for !== link + j.label) { bar.dataset.for = link + j.label; bar.innerHTML = `${siteIcon(link)}<span>${esc(link ? shortLink(link) : j.label)}</span>`; }
    steps(j);
    far(j);
    const slow = $('#slow', el);
    if (Boolean(j.slow) !== Boolean(slow.firstChild)) {
      slow.innerHTML = j.slow ? '<div class="call"><span>This page is still loading. You can keep waiting, or use what has loaded so far.</span><button class="btn small">Use what\'s loaded</button></div>' : '';
      if (j.slow) $('button', slow).onclick = () => act(j, 'skip');
    }
    picture(j);
  };

  const frame = j => {
    el.innerHTML = `<div class="head"><h1 tabindex="-1">Making your PDF</h1></div><div class="two">
      <div class="stage"><div class="stage-url"></div><div class="stage-view idle"><div class="stage-page"><div class="ghost"><i></i><i></i><i></i><i></i></div></div><div class="stage-veil"></div><div class="stage-line"></div><div class="corners" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div></div>
      <div class="info"><div><div class="percent" aria-hidden="true"><b>0</b><span>%</span></div><div class="track" aria-hidden="true"><i></i></div></div><div><ol class="steps"></ol><p class="sr" role="status" id="say"></p><div id="slow"></div><p class="small-text" id="time" style="margin-bottom:16px"></p>
        <div class="row"><a class="btn" href="#/new">Make another</a><button class="btn quiet danger" id="cancel">Cancel</button></div>
        <p class="small-text" style="margin-top:12px">You can leave this screen. The PDF will keep going.</p></div></div></div>`;
    $('#cancel', el).onclick = () => { act(j, 'cancel'); if (j.kind === 'image') go('#/new'); else backToDraft(j); toast('Cancelled'); };
  };

  // How far along it is. It only ever goes up, also when the second capture starts over.
  const SHARE = { open: 12, images: 20, sections: 6, clean: 8, shoot: 34, ai: 20, before: 40, after: 40, enhance: 30, pdf: 16, check: 4 };
  let most = 0, shownFar = 0, rolling = 0;
  const far = j => {
    const now = j.steps.findIndex(s => s.key === j.step), total = j.steps.reduce((n, s) => n + (SHARE[s.key] || 10), 0);
    if (now < 0) return;
    const done = j.steps.slice(0, now).reduce((n, s) => n + (SHARE[s.key] || 10), 0) + (SHARE[j.step] || 10) * (j.progress ?? 0.4);
    most = Math.max(most, Math.min(99, done / total * 100));
    $('.track', el).style.setProperty('--far', most / 100);
    if (!rolling) rolling = setInterval(() => {
      const b = $('.percent b', el);
      if (!b || shownFar >= Math.floor(most)) { clearInterval(rolling); rolling = 0; return; }
      b.textContent = ++shownFar;
    }, 28);
  };

  const steps = j => {
    // A running job shows its first step until the server names one.
    const now = j.step ? j.steps.findIndex(s => s.key === j.step) : j.status === 'running' ? 0 : -1, ol = $('.steps', el), key = [now, j.note, j.status].join();
    if (ol.dataset.key === key) return;
    const before = Number(ol.dataset.now ?? now);
    ol.dataset.key = key; ol.dataset.now = now;
    ol.innerHTML = (j.status === 'queued' ? '<li class="now"><span class="dot"></span>Waiting for the other PDFs</li>' : '')
      + j.steps.map((s, i) => `<li class="${i < now ? 'was' : i === now ? 'now' : ''}">${i < now ? tick(i < before ? -1000 : 0) : '<span class="dot"></span>'}<span>${esc(s.name)}${i === now && j.note ? `<span class="small-text" style="display:block;font-weight:400">${esc(j.note)}</span>` : ''}</span></li>`).join('');
    if (now >= 0) $('#say', el).textContent = `${j.steps[now].name}${j.note ? `, ${j.note}` : ''}`;
  };

  const picture = j => {
    const key = `${j.id}/${j.shot}`;
    if (j.shot && key !== shotShown) {
      shotShown = key;
      const img = new Image();
      img.alt = 'The page being captured';
      img.onload = () => { if (key === shotShown && el.isConnected && $('.stage-page', el)) { $('.stage-page', el).replaceChildren(img); move(job()); } };
      img.src = `/api/jobs/${j.id}/shot?v=${j.shot}`;
    }
    move(j);
  };
  // The line follows the server's real position on the page.
  const move = j => {
    const view = $('.stage-view', el), page = $('.stage-page', el);
    if (!view || !j) return;
    const height = page.offsetHeight, room = view.clientHeight;
    const tracking = j.progress != null && $('img', page) && ['images', 'shoot', 'before', 'after'].includes(j.step);
    view.classList.toggle('idle', !tracking);
    const line = tracking ? j.progress * height : 0, shift = Math.max(0, Math.min(line - room * 0.6, height - room));
    page.style.transform = `translateY(${-shift}px)`;
    view.style.setProperty('--at', `${line - shift}px`);
  };

  draw();
  const began = performance.now() - ((job() || {}).elapsed || 0);
  const beat = () => { const t = $('#time', el); if (t) t.textContent = `${clock(performance.now() - began)} so far`; };
  beat();
  const timer = setInterval(beat, 1000);
  return { onJob: j => { if (j.id === id) draw(); }, leave: () => { clearInterval(timer); clearInterval(rolling); } };
}

function showFailure(el, j) {
  const password = j.error.code === 'PASSWORD', blocked = ['BLOCKED', 'FAILED'].includes(j.error.code), image = j.kind === 'image';
  el.innerHTML = `<div class="fail"><h1 tabindex="-1">${password ? 'This store is locked' : "This one didn't work"}</h1><p role="alert">${esc(j.error.message)}</p>
    ${password ? `<form><label class="field"><span>Store password</span><input type="password" autocomplete="off" required></label><button class="btn primary">Continue</button>
      <span class="small-text">You only enter this once. It's saved on this computer, and you can remove it in Settings.</span></form>` : ''}
    <div class="row">${password || image ? '' : '<button class="btn primary" id="again">Try again</button>'}
      ${blocked || image ? `<button class="btn" id="image">${icon('image')}${image ? 'Choose another image' : 'Use a screenshot'}</button>` : ''}
      ${image ? '' : '<button class="btn" id="change">Change the link</button>'}</div>
    ${linkOf(j) ? `<p class="small-text" style="margin-top:24px;overflow-wrap:anywhere">${esc(linkOf(j))}</p>` : ''}</div>`;
  const on = (sel, fn) => { const b = $(sel, el); if (b) b.onclick = fn; };
  on('#again', () => retry(j));
  on('#image', () => document.querySelector('#file').click());
  on('#change', () => backToDraft(j));
  if (password) {
    $('form', el).onsubmit = async e => { e.preventDefault();
      try {
        await api('POST', `/api/jobs/${j.id}/password`, { password: $('input', el).value });
        if (S.jobs.get(j.id).status === 'failed') S.jobs.set(j.id, { ...j, status: 'queued', error: null, step: null, progress: null });
        go(j.batch ? `#/batch/${j.batch}` : `#/job/${j.id}`);
      } catch (x) { toast(x.message); }
    };
    setTimeout(() => { if (el.isConnected) $('input', el).focus(); });
  }
}

// ── Many PDFs at once ──
export function viewBatch(el, batch) {
  const mine = () => [...S.jobs.values()].filter(j => j.batch === batch);
  if (!mine().length) { gone(el, 'This batch has finished', 'Its PDFs are in the Library.'); return {}; }
  el.innerHTML = '<div class="head"><h1 tabindex="-1" aria-live="polite"></h1><button class="btn primary" id="zip" hidden></button></div><div class="pile" aria-hidden="true" hidden></div><ul class="jobs"></ul>';
  const draw = () => {
    const jobs = mine(), done = jobs.filter(j => j.status === 'done'), busy = jobs.some(j => ['queued', 'running'].includes(j.status));
    const title = busy ? `${done.length} of ${jobs.length} PDFs ready` : done.length === jobs.length ? `All ${jobs.length} PDFs are ready` : `${done.length} ready, ${jobs.length - done.length} didn't finish`;
    const h = $('h1', el), zip = $('#zip', el), pile = $('.pile', el);
    if (h.textContent !== title) h.textContent = title;
    zip.hidden = !done.length;
    zip.innerHTML = `${icon('download', 'drop-ic')}Download ${done.length < jobs.length ? plural(done.length, 'PDF') : 'all'}`;
    zip.onclick = () => downloadZip(done.map(j => j.result));
    pile.hidden = !done.length;
    done.slice(0, 12).filter(j => !pile.querySelector(`[data-job="${j.id}"]`)).forEach(j => {
      const img = new Image();
      img.alt = ''; img.dataset.job = j.id; img.src = pdfUrl(j.result, '/thumb'); img.style.setProperty('--n', pile.children.length);
      pile.append(img);
    });
    const list = $('.jobs', el);
    jobs.forEach((j, i) => {
      let li = list.children[i];
      if (!li) { li = document.createElement('li'); list.append(li); }
      const step = j.steps.find(s => s.key === j.step), key = [j.status, j.step, j.note].join();
      if (li.dataset.key === key) return;
      li.dataset.key = key;
      li.className = j.status === 'running' ? 'now' : '';
      const text = { queued: 'Waiting', running: step ? step.name : 'Starting', done: 'Ready', failed: j.error && j.error.message, cancelled: 'Cancelled' }[j.status];
      const mark = j.status === 'done' ? tick() : j.status === 'failed' ? `<span style="color:var(--error)">${icon('alert')}</span>` : '<span class="dot"></span>';
      li.innerHTML = `${mark}<div><span class="u">${esc((j.options.content && j.options.content.title) || shortLink(j.url))}</span><span class="small-text">${esc(text)}</span></div><div class="row">${
        j.status === 'done' ? `<a class="btn small" href="#/pdf/${encodeURIComponent(j.result)}">Open</a>`
        : j.status === 'failed' ? `<a class="btn small" href="#/job/${j.id}">${j.error.code === 'PASSWORD' ? 'Enter password' : 'Fix it'}</a>`
        : j.status === 'cancelled' ? '' : '<button class="btn quiet small danger">Cancel</button>'}</div>`;
      const cancel = $('button', li);
      if (cancel) cancel.onclick = () => act(j, 'cancel');
    });
  };
  draw();
  return { onJob: j => { if (j.batch === batch) draw(); } };
}
