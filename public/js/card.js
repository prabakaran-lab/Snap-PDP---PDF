import { esc, icon, size, when, plural } from './util.js';
import { S, versions, isReady, pdfUrl } from './state.js';

const KIND = { webpage: 'Webpage', image: 'Image', compare: 'Before / After' };

export function card(p, i, { select = false, picked = false, trash = false, morph = false, small = false, tag = true } = {}) {
  const n = trash ? 1 : versions(p).length;
  const href = trash ? '' : `href="#/pdf/${encodeURIComponent(p.id)}"`;
  const left = trash ? Math.max(1, 7 - Math.floor((Date.now() - Date.parse(p.deletedAt)) / 864e5)) : 0;
  return `<article class="card ${picked ? 'picked' : ''}" style="--i:${i}" data-id="${esc(p.id)}" ${trash ? '' : 'draggable="true"'}>
    <a class="pic" draggable="false" ${href} tabindex="-1" aria-hidden="true" ${morph && p.id === S.last ? 'style="view-transition-name:stage"' : ''}>
      <img src="${pdfUrl(p.id, '/thumb')}" alt="" loading="lazy" draggable="false"></a>
    ${select ? `<label class="sel"><input type="checkbox" ${picked ? 'checked' : ''} aria-label="Select ${esc(p.title)}"></label>` : ''}
    <div class="about"><a class="name" draggable="false" ${href} title="${esc(p.title)}">${esc(p.title)}</a>
      ${small ? '' : `<div class="small-text">${esc(p.site || KIND[p.kind])}, ${when(p.createdAt)}</div>`}${tag && p.client && !trash ? `<div class="small-text of" title="${esc(p.client)}">${icon('folder')}${esc(p.client)}</div>` : ''}
      <div class="small-text">${trash ? `Deleted for good in ${plural(left, 'day')}` : `${small ? `${when(p.createdAt)}, ` : ''}${size(p.size)}${n > 1 ? `, ${n} versions` : ''}`}
        ${!trash && !isReady(p) ? `<span class="warn" title="Needs a look">${icon('alert')}${small ? '<span class="sr">Needs a look</span>' : 'Needs a look'}</span>` : ''}</div></div>
    <div class="tools">${trash ? '<button class="btn quiet small" data-do="restore">Restore</button>' : `
      <a class="btn quiet small" href="${pdfUrl(p.id, '/file?download=1')}" download aria-label="Download ${esc(p.title)}">${icon('download', 'drop-ic')}<span class="label">Download</span></a>
      <button class="icon-btn" data-do="move" aria-label="Move ${esc(p.title)} to a client" title="Move to a client">${icon('folder')}</button>
      <button class="icon-btn" data-do="delete" aria-label="Delete ${esc(p.title)}">${icon('trash')}</button>`}</div>
  </article>`;
}

/** The folder of a client, with its newest PDFs looking out. */
export function folderCard(name, list, i) {
  return `<article class="card dir" style="--i:${i}" data-id="/${esc(name)}" data-folder="${esc(name)}">
    <button type="button" class="pic" data-open tabindex="-1" aria-hidden="true"><i class="back"></i>${list.slice(0, 3).reverse().map(p => `<span class="leaf"><img src="${pdfUrl(p.id, '/thumb')}" alt="" loading="lazy" draggable="false"></span>`).join('')}<i class="front">${icon('folder')}<b>${list.length}</b></i></button>
    <div class="about"><button type="button" class="name" data-open title="${esc(name)}">${esc(name)}</button>
      <div class="small-text">${list.length ? `${plural(list.length, 'PDF')}, ${when(list[0].createdAt)}` : 'Empty folder'}</div></div></article>`;
}

/** Long thumbnails scroll on hover; missing ones get an icon. */
export function wakeCards(root) {
  root.querySelectorAll('.card:not(.dir) .pic img').forEach(img => {
    const done = () => img.classList.toggle('tall', img.naturalHeight / img.naturalWidth > 1.5);
    if (img.complete && img.naturalWidth) done();
    img.addEventListener('load', done);
    img.addEventListener('error', () => { img.outerHTML = `<span class="none">${icon('image')}</span>`; });
  });
}
