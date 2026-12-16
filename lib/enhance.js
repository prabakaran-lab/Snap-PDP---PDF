const sharp = require('sharp');

// Upscale factor, sharpening and contrast for each level.
const PRESETS = {
  subtle: {
    scale: 1.5, normalise: false, gamma: null,
    sharpen: { sigma: 0.8, m1: 1.0, m2: 0.5, x1: 2, y2: 8, y3: 16 },
    modulate: { brightness: 1.02, saturation: 1.05 }
  },
  standard: {
    scale: 2, normalise: true, gamma: null,
    sharpen: { sigma: 1.2, m1: 1.5, m2: 0.7, x1: 2, y2: 10, y3: 20 },
    modulate: { brightness: 1.03, saturation: 1.08 }
  },
  strong: {
    scale: 3, normalise: true, gamma: 1.1,
    sharpen: { sigma: 2.0, m1: 2.0, m2: 0.9, x1: 2, y2: 15, y3: 30 },
    modulate: { brightness: 1.05, saturation: 1.12 }
  }
};
const MAX_SIDE = 8000;

async function enhance(input, level) {
  const cfg = PRESETS[level] || PRESETS.standard;
  const { data: upright, info } = await sharp(input).rotate().png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
  // Already larger than the limit: sharpen at the original size, never shrink.
  const scale = Math.max(1, Math.min(cfg.scale, MAX_SIDE / info.width, MAX_SIDE / info.height));
  let p = sharp(upright).resize(Math.round(info.width * scale), Math.round(info.height * scale), { fit: 'fill', kernel: 'lanczos3' });
  if (cfg.gamma) p = p.gamma(cfg.gamma);
  if (cfg.normalise) p = p.normalise();
  const out = await p.modulate(cfg.modulate).sharpen(cfg.sharpen).png({ compressionLevel: 3 }).toBuffer({ resolveWithObject: true });
  return { buffer: out.data, width: out.info.width, height: out.info.height, fromWidth: info.width, fromHeight: info.height };
}

module.exports = { enhance, LEVELS: Object.keys(PRESETS) };
