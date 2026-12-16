const zlib = require('zlib');
const crypto = require('crypto');
const sharp = require('sharp');
const { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream } = require('pdf-lib');

// Chrome stores pictures in a PDF almost unpacked. This packs the same dots much tighter. Flat pictures stay exact to the
// last dot. Photos with a see-through edge, which a PDF otherwise keeps unpacked, are stored the way cameras do, at high quality.

/** The packed part of a PNG file. PDF readers understand it as it is. */
function idat(png) {
  const parts = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  return Buffer.concat(parts);
}
const rawOf = (data, width, height, channels) => sharp(data, { raw: { width, height, channels }, limitInputPixels: false });

async function slim(doc, q) {
  const { context } = doc, name = v => PDFName.of(v);
  const get = (s, key) => { const v = s.dict.lookup(name(key)); return v instanceof PDFNumber ? v.asNumber() : v; };
  const images = context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && get(o, 'Subtype') === name('Image')
    && get(o, 'Filter') === name('FlateDecode') && !get(o, 'DecodeParms') && get(o, 'BitsPerComponent') === 8);
  const colours = space => {
    if (space instanceof PDFArray && space.lookup(0) === name('ICCBased')) { const n = get(space.lookup(1), 'N'); return n === 3 || n === 1 ? n : 0; }
    return space === name('DeviceRGB') ? 3 : space === name('DeviceGray') ? 1 : 0;
  };
  const queue = [...images];
  const one = async ([ref, img]) => {
    const w = get(img, 'Width'), h = get(img, 'Height'), space = get(img, 'ColorSpace'), ch = colours(space);
    if (!ch || w * h < 400) return;
    const data = zlib.inflateSync(img.contents);
    if (data.length !== w * h * ch) return;
    const png = await rawOf(data, w, h, ch).toColourspace(ch === 1 ? 'b-w' : 'srgb').png({ compressionLevel: 9, adaptiveFiltering: w * h < 4e6 }).toBuffer();
    let best = png[24] === 8 && png[25] === (ch === 1 ? 0 : 2) && png[28] === 0 ? { data: idat(png), filter: 'FlateDecode', parms: { Predictor: 15, Colors: ch, BitsPerComponent: 8, Columns: w } } : null;
    const maskRef = img.dict.get(name('SMask')), mask = maskRef && context.lookup(maskRef);
    if (ch === 3 && mask instanceof PDFRawStream) {
      const m = masks.get(maskRef);
      if (m && m.length === w * h) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < m.length; i += 7) if (m[i]) { r += data[i * 3]; g += data[i * 3 + 1]; b += data[i * 3 + 2]; n++; }
        if (n * 7 > m.length * 0.15) {
          // What lies under the see-through part gets a calm colour, so nothing bleeds into the edge.
          for (let i = 0; i < m.length; i++) if (!m[i]) { data[i * 3] = r / n; data[i * 3 + 1] = g / n; data[i * 3 + 2] = b / n; }
          const jpeg = await rawOf(data, w, h, 3).jpeg({ quality: q.alpha, chromaSubsampling: q.chroma, mozjpeg: true }).toBuffer();
          if (!best || jpeg.length < best.data.length * 0.6) best = { data: jpeg, filter: 'DCTDecode' };
        }
      }
    }
    if (!best || best.data.length >= img.contents.length) return;
    const dict = img.dict.clone(context);
    dict.set(name('Filter'), name(best.filter));
    dict.set(name('Length'), PDFNumber.of(best.data.length));
    if (best.parms) dict.set(name('DecodeParms'), context.obj(best.parms));
    context.assign(ref, PDFRawStream.of(dict, best.data));
  };
  // The masks are read first, because they are packed again themselves.
  const masks = new Map();
  for (const [, img] of images) {
    const ref = img.dict.get(name('SMask')), mask = ref && context.lookup(ref);
    if (mask instanceof PDFRawStream && get(mask, 'Filter') === name('FlateDecode') && !get(mask, 'DecodeParms')) masks.set(ref, zlib.inflateSync(mask.contents));
  }
  const worker = async () => { while (queue.length) await one(queue.shift()).catch(e => console.warn('[SnapPDF] A picture was not packed:', e.message)); };
  await Promise.all(Array.from({ length: 6 }, worker));
  share(context);
}

/** A photo that is used twice is stored once. Masks come first, so the photos that use them become equal too. */
function share(context) {
  for (let round = 0; round < 3; round++) {
    const seen = new Map(), same = new Map();
    for (const [ref, o] of context.enumerateIndirectObjects()) {
      if (!(o instanceof PDFRawStream) || o.contents.length < 500) continue;
      const id = crypto.createHash('sha1').update(o.contents).update(o.dict.toString()).digest('hex');
      if (seen.has(id)) same.set(ref, seen.get(id)); else seen.set(id, ref);
    }
    if (!same.size) return;
    const walk = o => {
      if (o instanceof PDFStream) walk(o.dict);
      else if (o instanceof PDFDict) { for (const [k, v] of o.entries()) if (v instanceof PDFRef) { if (same.has(v)) o.set(k, same.get(v)); } else walk(v); }
      else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) { const v = o.get(i); if (v instanceof PDFRef) { if (same.has(v)) o.set(i, same.get(v)); } else walk(v); }
    };
    for (const [, o] of context.enumerateIndirectObjects()) walk(o);
    for (const ref of same.keys()) context.delete(ref);
  }
}

module.exports = { slim };
