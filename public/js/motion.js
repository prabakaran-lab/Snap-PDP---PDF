import { $$, calm } from './util.js';

// Movement that explains something: what was chosen, what moved where, how far along the work is.
const SPRING = 'cubic-bezier(.2, 1.3, .4, 1)';

/** Runs `update`, then lets everything that stayed glide from its old place to the new one. */
export function glide(box, selector, update) {
  if (calm()) return update();
  const key = e => e.dataset.id, before = new Map($$(selector, box).map(e => [key(e), e.getBoundingClientRect()]));
  update();
  for (const e of $$(selector, box)) {
    const old = before.get(key(e)), now = e.getBoundingClientRect();
    if (!old) continue;
    e.style.animation = 'none';
    const dx = old.left - now.left, dy = old.top - now.top;
    if (dx || dy) e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }
}

/** Counts a number up to its value. `write` turns it into text. */
export function count(el, to, write, ms = 800) {
  if (!el) return;
  if (calm()) { el.textContent = write(to); return; }
  const from = performance.now();
  const step = now => {
    const k = Math.min(1, (now - from) / ms);
    el.textContent = write(to * (1 - (1 - k) ** 3));
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  step(from);
}

/** Small sheets of paper fly out once when a PDF is finished. */
export function celebrate(from) {
  if (calm() || !from) return;
  const r = from.getBoundingClientRect(), box = document.createElement('div');
  box.className = 'bits';
  box.setAttribute('aria-hidden', 'true');
  document.body.append(box);
  const all = Array.from({ length: 26 }, (_, i) => {
    const bit = document.createElement('i');
    bit.className = `b${i % 4}`;
    bit.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px`;
    box.append(bit);
    const turn = (i / 26 + Math.random() * 0.04) * Math.PI * 2, far = 90 + Math.random() * 190, x = Math.cos(turn) * far, y = Math.sin(turn) * far - 70, spin = Math.random() * 720 - 360;
    return bit.animate([
      { transform: 'translate(-50%, -50%) scale(.2)', opacity: 1 },
      { transform: `translate(${x}px, ${y}px) rotate(${spin}deg) scale(1)`, opacity: 1, offset: 0.45, easing: 'ease-in' },
      { transform: `translate(${x * 1.15}px, ${y + 260}px) rotate(${spin * 1.8}deg) scale(.9)`, opacity: 0 }
    ], { duration: 1300 + Math.random() * 600, easing: 'cubic-bezier(.1, .8, .3, 1)', fill: 'forwards' }).finished.catch(() => {});
  });
  Promise.all(all).then(() => box.remove());
}

/** The folder of a client on the screen. */
const folderOf = name => $$('.card.dir').find(d => d.dataset.folder === name);

/** Copies of the cards fly into the folder. */
export function flyInto(ids, name) {
  const dir = name && folderOf(name);
  if (calm() || !dir) return Promise.resolve();
  const to = dir.querySelector('.pic').getBoundingClientRect();
  return Promise.all($$('.card').filter(c => ids.includes(c.dataset.id)).slice(0, 12).map((c, i) => {
    const pic = c.querySelector('.pic'), r = pic.getBoundingClientRect(), ghost = document.createElement('div');
    ghost.className = 'ghost';
    ghost.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    const img = pic.querySelector('img');
    if (img) ghost.append(img.cloneNode());
    document.body.append(ghost);
    c.style.opacity = '.25';
    const x = to.left + to.width / 2 - r.left - r.width / 2, y = to.top + to.height * 0.45 - r.top - r.height / 2;
    return ghost.animate([{ transform: 'none' }, { transform: `translate(${x * 0.5}px, ${y * 0.5 - 70}px) scale(.62) rotate(${x < 0 ? -8 : 8}deg)`, offset: 0.5 }, { transform: `translate(${x}px, ${y}px) scale(.2)`, opacity: 0.3 }],
      { duration: 520, delay: i * 60, easing: 'cubic-bezier(.5, 0, .3, 1)', fill: 'both' }).finished.catch(() => {}).then(() => { ghost.remove(); c.style.opacity = ''; });
  }));
}
/** The folder gives way a little when something landed in it. */
export function gulp(name) {
  const dir = name && folderOf(name);
  if (calm() || !dir) return;
  dir.querySelector('.pic').animate([{ transform: 'none' }, { transform: 'scale(1.07, .93)' }, { transform: 'scale(.97, 1.04)' }, { transform: 'none' }], { duration: 460, easing: 'ease-out' });
  const n = dir.querySelector('.front b');
  if (n) n.animate([{ transform: 'scale(1.9)' }, { transform: 'none' }], { duration: 520, easing: SPRING });
}

/** The flap opens, then the PDFs come out of the folder and take their places. */
export async function openDir(dir, show) {
  if (calm()) return show();
  if (dir.classList.contains('opening')) return;
  dir.classList.add('opening');
  await new Promise(ok => setTimeout(ok, 230));
  if (!dir.isConnected) return;
  const from = dir.querySelector('.pic').getBoundingClientRect();
  show();
  $$('.recent .card, #cards .card').slice(0, 24).forEach((c, i) => {
    const to = c.getBoundingClientRect();
    c.style.animation = 'none';
    c.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(.45) rotate(${i % 2 ? 7 : -7}deg)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'none', opacity: 1 }],
      { duration: 480, delay: i * 38, easing: 'cubic-bezier(.2, 1, .3, 1)', fill: 'backwards' });
  });
}

// A soft light follows the pointer over the panels.
addEventListener('pointermove', e => {
  const box = e.pointerType === 'mouse' && e.target.closest && e.target.closest('.sheet-add, .brief, .opts, .panel, .shot');
  if (!box || calm()) return;
  const r = box.getBoundingClientRect();
  box.style.setProperty('--mx', `${e.clientX - r.left}px`);
  box.style.setProperty('--my', `${e.clientY - r.top}px`);
}, { passive: true });

// Cards lean towards the pointer, like a sheet picked up at that corner.
addEventListener('pointermove', e => {
  const pic = e.pointerType === 'mouse' && e.target.closest && e.target.closest('.grid .card .pic');
  if (!pic || calm()) return;
  const r = pic.getBoundingClientRect();
  pic.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 9}deg`);
  pic.style.setProperty('--rx', `${((e.clientY - r.top) / r.height - 0.5) * -7}deg`);
}, { passive: true });

// A press spreads from where the button was touched.
addEventListener('pointerdown', e => {
  const b = e.target.closest && e.target.closest('.btn, .tile, .tool, .side-link');
  if (!b || b.disabled || calm()) return;
  const r = b.getBoundingClientRect(), wave = document.createElement('i');
  wave.className = 'wave';
  wave.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px`;
  b.append(wave);
  wave.animate([{ transform: 'translate(-50%, -50%) scale(0)', opacity: 0.28 }, { transform: `translate(-50%, -50%) scale(${Math.hypot(r.width, r.height) / 10})`, opacity: 0 }], { duration: 520, easing: 'ease-out' }).finished.then(() => wave.remove(), () => wave.remove());
}, { passive: true });

// A switch or a choice answers with a small bounce.
addEventListener('change', e => {
  if (calm() || !e.target.closest) return;
  const draw = e.target.closest('.tile');
  if (draw) draw.animate([{ transform: 'scale(.95)' }, { transform: 'none' }], { duration: 320, easing: SPRING });
});
