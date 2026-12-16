const sharp = require('sharp');

/**
 * A tall picture kept as horizontal tiles, so very long pages never need one
 * giant bitmap. All public coordinates are device pixels.
 */
class Raster {
  constructor(width, tiles) {
    this.width = width;
    this.tiles = tiles; // [{ y, h, buf }]
    const last = tiles[tiles.length - 1];
    this.height = last.y + last.h;
  }

  /** Returns a sharp instance holding rows y .. y+h. */
  async region(y, h) {
    y = Math.max(0, Math.round(y));
    h = Math.max(1, Math.min(Math.round(h), this.height - y));
    const parts = [];
    for (const t of this.tiles) {
      const top = Math.max(y, t.y);
      const bottom = Math.min(y + h, t.y + t.h);
      if (bottom <= top) continue;
      const input = await sharp(t.buf, { limitInputPixels: false })
        .extract({ left: 0, top: top - t.y, width: this.width, height: bottom - top })
        .flatten({ background: '#ffffff' })
        .png({ compressionLevel: 1 })
        .toBuffer();
      parts.push({ input, left: 0, top: top - y });
    }
    if (parts.length === 1) return sharp(parts[0].input, { limitInputPixels: false });
    const raw = await sharp({
      create: { width: this.width, height: h, channels: 3, background: '#ffffff' },
      limitInputPixels: false
    }).composite(parts).png({ compressionLevel: 1 }).toBuffer();
    return sharp(raw, { limitInputPixels: false });
  }

  /** Whole picture, scaled to the given width, down to maxRows device rows. */
  async scaled(width, maxRows = this.height) {
    const rows = Math.min(maxRows, this.height);
    const k = width / this.width;
    const parts = [];
    let top = 0;
    for (const t of this.tiles) {
      if (t.y >= rows) break;
      const h = Math.min(t.h, rows - t.y);
      const bottom = Math.max(top + 1, Math.round((t.y + h) * k));
      const input = await sharp(t.buf, { limitInputPixels: false })
        .extract({ left: 0, top: 0, width: this.width, height: h })
        .flatten({ background: '#ffffff' })
        .resize(width, bottom - top, { fit: 'fill' })
        .png({ compressionLevel: 1 })
        .toBuffer();
      parts.push({ input, left: 0, top });
      top = bottom;
    }
    const buf = await sharp({
      create: { width, height: top, channels: 3, background: '#ffffff' },
      limitInputPixels: false
    }).composite(parts).png({ compressionLevel: 1 }).toBuffer();
    return sharp(buf, { limitInputPixels: false });
  }

  /** Looks upwards from y for a row of one flat colour, so text is not sliced. */
  async findBreak(y, maxUp) {
    const start = Math.max(0, Math.round(y - maxUp));
    const { data, info } = await (await this.region(start, y - start))
      .removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const need = 8;
    let run = 0;
    for (let row = info.height - 1; row >= 0; row--) {
      if (flatRow(data, row, info.width, info.channels)) {
        if (++run >= need) return start + row + Math.floor(need / 2);
      } else run = 0;
    }
    return Math.round(y);
  }

  /** Height in device pixels of the tallest area with nothing in it. */
  async longestBlank() {
    const step = 8;
    let best = 0, run = 0, prev = null;
    for (const t of this.tiles) {
      const { data, info } = await sharp(t.buf, { limitInputPixels: false })
        .flatten({ background: '#ffffff' })
        .resize(200, Math.max(1, Math.round(t.h / step)), { fit: 'fill' })
        .removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let row = 0; row < info.height; row++) {
        const i = row * info.width * info.channels;
        const colour = [data[i], data[i + 1], data[i + 2]];
        const same = prev && colour.every((c, n) => Math.abs(c - prev[n]) < 6);
        if (flatRow(data, row, info.width, info.channels, 5)) {
          run = same ? run + step : step;
          best = Math.max(best, run);
        } else run = 0;
        prev = colour;
      }
    }
    return best;
  }
}

function flatRow(data, row, width, channels, tolerance = 8) {
  const base = row * width * channels;
  for (let x = 1; x < width; x++) {
    const i = base + x * channels;
    for (let c = 0; c < 3; c++) {
      if (Math.abs(data[i + c] - data[base + c]) > tolerance) return false;
    }
  }
  return true;
}

module.exports = { Raster };
