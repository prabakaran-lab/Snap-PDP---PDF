const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

// Makes small photos four times larger with a model that runs on this computer. Nothing is sent anywhere.
// It guesses detail that the small photo does not have, so it only runs when the user asks for it.
const MODEL = path.join(__dirname, '..', 'models', 'real_esrgan_general_x4v3.onnx');
const SIDE = 128, EDGE = 12, STEP = SIDE - EDGE * 2, TIMES = 4;

let session = null;
function load() {
  if (!session) {
    session = (async () => {
      const ort = require('onnxruntime-node');
      return { ort, run: await ort.InferenceSession.create(MODEL) };
    })();
    session.catch(() => { session = null; });
  }
  return session;
}
const available = () => fs.existsSync(MODEL);

/** Returns the photo at four times its size as a PNG, or null when there is no time left. */
async function upscale(input, { until = Infinity, stopped = () => false } = {}) {
  const { ort, run } = await load();
  const { width: w, height: h, hasAlpha } = await sharp(input).metadata();
  const cols = Math.ceil(w / STEP), rows = Math.ceil(h / STEP);
  if (Math.min(w, h) < 24) return null;
  // Every tile sees a little of its neighbours, so the joins do not show.
  const padded = await sharp(input).flatten({ background: '#ffffff' }).toColourspace('srgb')
    .extend({ top: EDGE, left: EDGE, right: cols * STEP - w + EDGE, bottom: rows * STEP - h + EDGE, extendWith: 'copy' })
    .removeAlpha().raw().toBuffer();
  const pw = cols * STEP + EDGE * 2, W = w * TIMES, H = h * TIMES, out = Buffer.alloc(W * H * 3);
  const started = Date.now();
  for (let r = 0, done = 0; r < rows; r++) for (let c = 0; c < cols; c++, done++) {
    if (stopped()) return null;
    if (done === 4 && started + (Date.now() - started) / 4 * rows * cols > until) return null;
    const x = new Float32Array(3 * SIDE * SIDE);
    for (let y = 0, i = 0; y < SIDE; y++) for (let k = 0; k < SIDE; k++, i++) {
      const p = ((r * STEP + y) * pw + c * STEP + k) * 3;
      for (let ch = 0; ch < 3; ch++) x[ch * SIDE * SIDE + i] = padded[p + ch] / 255;
    }
    const res = await run.run({ [run.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, SIDE, SIDE]) });
    const big = res[run.outputNames[0]].data, S = SIDE * TIMES, E = EDGE * TIMES, N = STEP * TIMES;
    for (let y = 0; y < N; y++) {
      const oy = r * N + y;
      if (oy >= H) break;
      for (let k = 0; k < N; k++) {
        const ox = c * N + k;
        if (ox >= W) break;
        const from = (y + E) * S + k + E, to = (oy * W + ox) * 3;
        for (let ch = 0; ch < 3; ch++) out[to + ch] = Math.max(0, Math.min(255, Math.round(big[ch * S * S + from] * 255)));
      }
    }
  }
  let img = sharp(out, { raw: { width: W, height: H, channels: 3 }, limitInputPixels: false });
  if (hasAlpha) {
    const alpha = await sharp(input).ensureAlpha().extractChannel(3).resize(W, H, { fit: 'fill' }).raw().toBuffer();
    img = img.joinChannel(alpha, { raw: { width: W, height: H, channels: 1 } });
  }
  return img.png({ compressionLevel: 2 }).toBuffer();
}

module.exports = { upscale, available };
