import { $, esc, plural, api, toast, readFile, longDate } from './util.js';
import { S } from './state.js';
import { mountOptions } from './options.js';

const ink = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#12211C' : '#FFFFFF'; };

const TABS = [['', 'PDF'], ['cover', 'Cover page'], ['sites', 'Sites']];

export function viewSettings(el, arg, { rerender }) {
  const tab = TABS.some(t => t[0] === arg) ? arg : '';
  const b = { ...S.brand }, sites = Object.entries(S.sites);
  el.innerHTML = `<div class="head"><h1 tabindex="-1">Settings</h1></div>
    <nav class="tabs" aria-label="Settings">${TABS.map(([k, name]) => `<a href="#/settings${k ? `/${k}` : ''}" ${k === tab ? 'aria-current="page"' : ''}>${name}</a>`).join('')}</nav>
    ${tab ? '' : '<div id="options"></div>'}
    <div class="settings" ${tab === 'cover' ? '' : 'hidden'}><section><h2>Cover page</h2><p>Used when a PDF has the cover page. Turn it on under PDF.</p>
      <div class="brand-edit"><form><label class="field"><span>Company name</span><input type="text" id="company" maxlength="120" value="${esc(b.company)}"></label>
        <div class="field"><label for="hex">Cover colour</label><div class="color"><input type="color" id="color" value="${b.color}" aria-label="Pick a colour"><input type="text" id="hex" value="${b.color}" maxlength="7" spellcheck="false"></div></div>
        <div class="field"><span>Logo</span><div class="row"><button type="button" class="btn" id="pick"></button><button type="button" class="btn quiet danger" id="nologo">Remove</button></div><input type="file" id="logo" accept="image/png,image/jpeg,image/webp" hidden></div>
        <div><button class="btn primary">Save cover</button></div></form>
        <div class="cover-pv" aria-hidden="true"><div class="who"></div><b>Product name</b><div class="foot"><span>${longDate(new Date())}</span><span>shop.com</span></div></div></div></section></div>
    <div class="settings two-up" ${tab === 'sites' ? '' : 'hidden'}><section><h2>Always hidden parts</h2><p>${sites.length ? 'Parts you chose to hide on every page of a site.' : 'None yet. Open a PDF, choose "Hide parts", then tick "Always hide".'}</p>
      ${sites.length ? `<ul class="sites">${sites.map(([s, v]) => `<li><div><b>${esc(s)}</b><br><span class="small-text">${plural(v.hide.length, 'part')} hidden</span></div><button class="btn small" data-site="${esc(s)}">Show again</button></li>`).join('')}</ul>` : ''}</section>
    <section id="stores"></section></div>`;
  if (!tab) mountOptions($('#options', el));
  const drawStores = list => {
    const box = $('#stores', el);
    if (!box) return;
    box.innerHTML = `<h2>Store passwords</h2><p>${list.length ? 'Saved on this computer, so you are not asked again.' : 'None yet. When a store asks for a password, it is saved here after you enter it once.'}</p>
      ${list.length ? `<ul class="sites">${list.map(h => `<li><div><b>${esc(h)}</b></div><button class="btn small" data-store="${esc(h)}" aria-label="Remove the password for ${esc(h)}">Remove</button></li>`).join('')}</ul>` : ''}`;
  };
  api('GET', '/api/settings').then(s => drawStores(s.stores), () => {});
  const draw = () => {
    const pv = $('.cover-pv', el);
    pv.style.background = b.color; pv.style.color = ink(b.color);
    $('.who', pv).innerHTML = `${b.logo ? `<img src="${esc(b.logo)}" alt="">` : ''}<span>${esc(b.company)}</span>`;
    $('#nologo', el).hidden = !b.logo;
    $('#pick', el).textContent = b.logo ? 'Change logo' : 'Add logo';
  };
  $('#company', el).oninput = e => { b.company = e.target.value; draw(); };
  $('#color', el).oninput = e => { b.color = $('#hex', el).value = e.target.value.toUpperCase(); draw(); };
  $('#hex', el).oninput = e => { const v = `#${e.target.value.replace('#', '')}`; if (/^#[\da-f]{6}$/i.test(v)) { b.color = $('#color', el).value = v; draw(); } };
  $('#hex', el).onblur = e => { e.target.value = b.color; };
  $('#pick', el).onclick = () => $('#logo', el).click();
  $('#nologo', el).onclick = () => { b.logo = ''; draw(); };
  $('#logo', el).onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1048576) return toast('Use a logo under 2 MB.');
    b.logo = await readFile(file);
    draw();
  };
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    try { S.brand = await api('PUT', '/api/brand', b); toast('Cover saved'); } catch (x) { toast(x.message); }
  };
  el.onclick = async e => {
    const { site, store } = e.target.dataset;
    if (store) {
      try { drawStores(await api('DELETE', `/api/stores/${encodeURIComponent(store)}`)); toast('Password removed'); } catch (x) { toast(x.message); }
      return;
    }
    if (!site) return;
    try { S.sites = await api('PUT', `/api/sites/${encodeURIComponent(site)}`, { hide: [] }); rerender(); toast(`Nothing is hidden on ${site} now`); } catch (x) { toast(x.message); }
  };
  draw();
  return {};
}
