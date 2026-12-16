export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
export const plural = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const ICONS = {
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  minus: '<path d="M5 12h14"/>',
  resize: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  eye: '<path d="M3 12c1-2 4-6 9-6s8 4 9 6c-1 2-4 6-9 6s-8-4-9-6z"/><circle cx="12" cy="12" r="2.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  library: '<rect x="4" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="6" height="7" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.5h16M4 14.5h16M10 9.5V20"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4 4 3 3-2.5 4 3.5"/>',
  compare: '<rect x="3.5" y="5" width="7" height="14" rx="1"/><rect x="13.5" y="5" width="7" height="14" rx="1"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  open: '<path d="M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4"/>',
  eyeoff: '<path d="M4 4l16 16M10 6.3A9.5 9.5 0 0 1 12 6c5 0 8 4 9 6a13 13 0 0 1-2.6 3.4M6.3 8A13 13 0 0 0 3 12c1 2 4 6 9 6a9 9 0 0 0 3.6-.7"/>',
  redo: '<path d="M19 8a8 8 0 1 0 1 6M19 4v4h-4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  pen: '<path d="m5 19 1-4L16 5l3 3L9 18zM14 7l3 3"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  alert: '<path d="M12 4 3 20h18zM12 10v4M12 17v.01"/>',
  folder: '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2.5H19A1.5 1.5 0 0 1 20.5 9.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z"/>',
  grid: '<path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z"/>',
  list: '<path d="M5 6h14M5 12h14M5 18h14"/>'
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
export const tick = (delay = 0) => `<svg class="tick" viewBox="0 0 22 22" style="--d:${delay}ms" aria-hidden="true"><circle cx="11" cy="11" r="11"/><path d="m6.5 11.5 3 3 6-6.5"/></svg>`;

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error("SnapPDF isn't running on this computer. Start it again, then retry."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

export function toast(message, action, ms = 6000) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) $('button', el).onclick = () => { el.remove(); action.run(); };
  $('#toasts').append(el);
  let timer = setTimeout(() => el.remove(), ms);
  // Keep the message while someone is reaching for its button.
  for (const on of ['mouseenter', 'focusin']) el.addEventListener(on, () => clearTimeout(timer));
  for (const off of ['mouseleave', 'focusout']) el.addEventListener(off, () => { timer = setTimeout(() => el.remove(), 2500); });
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
}

export const size = b => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
export const longDate = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
export function when(iso) {
  const d = new Date(iso), s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (d.toDateString() === new Date().toDateString()) return `today ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
export const clock = ms => { const s = Math.floor(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; };

export function parseLink(raw) {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    return /^https?:$/.test(u.protocol) && (/\.[a-z\d-]+$/i.test(u.hostname) || u.hostname === 'localhost') ? u : null;
  } catch (e) { return null; }
}
export function shortLink(u) {
  const x = typeof u === 'string' ? parseLink(u) : u;
  if (!x) return String(u);
  let path = x.pathname === '/' ? '' : x.pathname;
  try { path = decodeURI(path); } catch (e) { /* show it as it is */ }
  return x.host.replace(/^www\./, '') + path;
}
/** The site's own icon, or its first letter when there is none. */
export function siteIcon(u) {
  const x = typeof u === 'string' ? parseLink(u) : u;
  if (!x) return `<span class="site-ic">${icon('image')}</span>`;
  return `<span class="site-ic" data-letter="${esc(x.host.replace(/^www\./, '')[0].toUpperCase())}"><img src="${esc(x.origin)}/favicon.ico" alt="" referrerpolicy="no-referrer"></span>`;
}
document.addEventListener('error', e => {
  const box = e.target.closest && e.target.closest('.site-ic');
  if (box) box.textContent = box.dataset.letter;
}, true);

export const readFile = file => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => no(new Error("This file couldn't be read."));
  r.readAsDataURL(file);
});

export async function downloadZip(ids) {
  toast(`Packing ${plural(ids.length, 'PDF')} into a ZIP`);
  const res = await fetch('/api/zip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => null);
  if (!res || !res.ok) return toast("The ZIP couldn't be made. Try again.");
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await res.blob());
  a.download = `SnapPDF_${ids.length}_PDFs.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
