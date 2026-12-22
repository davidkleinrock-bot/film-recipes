// "Read screenshot": on-device OCR with Tesseract.js v5, loaded from jsDelivr
// only when first used. Images never leave the phone; only the OCR engine and
// the English language data are downloaded (once, then cached).

const CDN = 'https://cdn.jsdelivr.net/npm';
export const TESSERACT = {
  script: `${CDN}/tesseract.js@5.1.1/dist/tesseract.min.js`,
  workerPath: `${CDN}/tesseract.js@5.1.1/dist/worker.min.js`,
  corePath: `${CDN}/tesseract.js-core@5.1.1`,
  langPath: `${CDN}/@tesseract.js-data/eng@1.0.0/4.0.0_best_int`,
};

let scriptPromise = null;

function loadScript() {
  if (globalThis.Tesseract) return Promise.resolve(globalThis.Tesseract);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT.script;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = () => (globalThis.Tesseract ? resolve(globalThis.Tesseract) : reject(new Error('OCR engine did not load')));
      s.onerror = () => {
        scriptPromise = null;
        s.remove();
        reject(new Error('Couldn’t download the text reader. Check your connection and try again.'));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

const STATUS = {
  'loading tesseract core': 'Downloading text reader…',
  'initializing tesseract': 'Starting text reader…',
  'loading language traineddata': 'Downloading English language data…',
  'loading language traineddata (from cache)': 'Loading English language data…',
  'initializing api': 'Starting text reader…',
  'recognizing text': 'Reading text…',
};

/** Decode any image Safari can open (HEIC included) and prepare it for OCR. */
async function prepare(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    // Small images read better upscaled; huge ones are slow, so cap the long edge.
    const scale = Math.min(3000 / Math.max(w0, h0), Math.max(1, 1400 / Math.max(w0, h0)));
    const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    // Greyscale, and invert dark-mode screenshots so text is dark on light.
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      const y = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
      px[i] = px[i + 1] = px[i + 2] = y;
      sum += y;
    }
    if (sum / (px.length / 4) < 110) {
      for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 255 - px[i];
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * OCR each image file in turn. `onProgress({ index, count, message, fraction })`.
 * Resolves to [{ file, text, error }].
 */
export async function recognizeImages(files, onProgress = () => {}) {
  const count = files.length;
  let index = 0;
  const report = (message, fraction) => onProgress({ index, count, message, fraction });
  report('Downloading text reader…', 0);
  const T = await loadScript();
  const worker = await T.createWorker('eng', 1, {
    workerPath: TESSERACT.workerPath,
    corePath: TESSERACT.corePath,
    langPath: TESSERACT.langPath,
    logger: (m) => {
      const msg = STATUS[m.status] || 'Working…';
      const reading = m.status === 'recognizing text';
      report(reading && count > 1 ? `Reading screenshot ${index + 1} of ${count}…` : msg,
        reading ? (index + (m.progress || 0)) / count : m.progress || 0);
    },
  });
  const out = [];
  try {
    for (index = 0; index < count; index++) {
      const file = files[index];
      try {
        const canvas = await prepare(file);
        const { data } = await worker.recognize(canvas);
        out.push({ file, text: data.text || '' });
      } catch (e) {
        out.push({ file, text: '', error: e?.message || 'Couldn’t read that image.' });
      }
    }
  } finally {
    await worker.terminate();
  }
  return out;
}
