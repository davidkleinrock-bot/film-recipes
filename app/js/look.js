// "Preview on a Photo": an approximate rendering of a recipe on a photo.
// A port of App/Sources/Support/FilmLook.swift from Core Image to plain JS.
//
// This is a look-alike, not an emulation of the camera's processing: the camera
// develops from raw sensor data, while this works on an already developed photo.
// Colour and tone (white balance, dynamic range, film simulation character,
// colour, tone curve, Color Chrome, FX Blue, monochrome toning) are baked into
// one 3D lookup table; clarity, sharpness and grain are spatial passes.

import { clampRecipe, isKelvin } from './model.js';

/** Long edge, in pixels, the spatial effects are tuned for. */
export const TUNED_PIXELS = 1600;
export const LUT_SIZE = 33;

// MARK: - Colour helpers

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const toLinear = (x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
export const toGamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);

function rgbToHSV(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-9) {
    if (mx === r) h = 60 * ((g - b) / d);
    else if (mx === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return [h, mx > 1e-9 ? d / mx : 0, mx];
}

function hsvToRGB(hue, s, v) {
  let h = hue % 360;
  if (h < 0) h += 360;
  const hh = h / 60, i = Math.floor(hh), f = hh - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  switch (i) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

function band(center, width, { hueShift = 0, saturation = 1, value = 1 } = {}) {
  return { center, width, hueShift, saturation, value };
}

function bandWeight(b, hue) {
  const dist = Math.abs(((hue - b.center + 540) % 360) - 180);
  const t = Math.max(0, 1 - dist / b.width);
  return t * t * (3 - 2 * t);
}

const BLUE_BAND = band(222, 45);
const LUMA = [0.2126, 0.7152, 0.0722];

// MARK: - White balance & dynamic range (global approximations)

/** Approximate illuminant each preset assumes; null = leave the photo's balance alone. */
export function assumedKelvin(wb) {
  if (isKelvin(wb)) return wb;
  return {
    auto: null, daylight: null, autoWhitePriority: 5200, autoAmbiencePriority: 6100, shade: 7500,
    fluorescent1: 6500, fluorescent2: 3800, fluorescent3: 4300, incandescent: 3000, underwater: 8500,
  }[wb] ?? null;
}

/** Linear-light RGB of a blackbody-ish white at `k` Kelvin (Tanner Helland's fit). */
function kelvinWhite(k) {
  const t = k / 100;
  let r, g, b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return [r, g, b].map((x) => toLinear(clamp01(x / 255)));
}

/** Per-channel linear gains for the recipe's white balance and WB shift. */
export function whiteBalanceGains(recipe) {
  let gains = [1, 1, 1];
  const k = assumedKelvin(recipe.whiteBalance);
  // Treat the photo as balanced for 5500K daylight: a lower Kelvin setting than
  // the light renders cooler, a higher one warmer.
  if (k !== null && Math.abs(k - 5500) > 50) {
    const from = kelvinWhite(k), to = kelvinWhite(5500);
    gains = to.map((x, i) => x / from[i]);
    const y = gains[0] * LUMA[0] + gains[1] * LUMA[1] + gains[2] * LUMA[2];
    gains = gains.map((x) => x / y);
  }
  if (recipe.wbShiftRed || recipe.wbShiftBlue) {
    const r = Math.exp(0.03 * recipe.wbShiftRed), b = Math.exp(0.03 * recipe.wbShiftBlue);
    const g = 1 / Math.pow(r * b, 0.12);
    gains = [gains[0] * r, gains[1] * g, gains[2] * b];
  }
  return gains;
}

/** Highlight recovery (1 = none) and shadow lift (0 = none), as in applyDynamicRange. */
export function dynamicRangeAmounts(recipe) {
  let highlight = 1, shadow = 0;
  switch (recipe.dRangePriority) {
    case 'weak': highlight = 0.82; shadow = 0.22; break;
    case 'auto': highlight = 0.76; shadow = 0.30; break;
    case 'strong': highlight = 0.65; shadow = 0.45; break;
    default:
      highlight = { dr100: 1, auto: 0.92, dr200: 0.85, dr400: 0.72 }[recipe.dynamicRange] ?? 1;
  }
  return { highlight, shadow };
}

// MARK: - Look parameters (LookParameters in Swift)

export function lookParameters(recipe) {
  const r = clampRecipe(recipe);
  const p = {
    saturation: 1, contrast: 0, highlight: 0, shadow: 0, lift: 0,
    shadowTint: [0, 0, 0], highlightTint: [0, 0, 0], bands: [],
    chrome: 0, fxBlue: 0, monoWeights: null, toning: [0, 0, 0],
  };
  let baseH = 0, baseS = 0;
  const reds = 0, oranges = 28, yellows = 55, greens = 115, blues = 220;

  switch (r.filmSimulation) {
    case 'provia': p.contrast = 0.06; break;
    case 'velvia':
      p.saturation = 1.32; p.contrast = 0.28; baseS = 0.5;
      p.bands = [band(greens, 60, { saturation: 1.10 }), band(blues, 50, { saturation: 1.10, value: 0.94 }),
        band(reds, 40, { saturation: 1.08 })];
      break;
    case 'astia':
      p.saturation = 1.06; p.contrast = 0; baseH = -0.5; baseS = 0.25;
      p.bands = [band(oranges, 30, { saturation: 0.94, value: 1.03 }), band(blues, 50, { saturation: 1.06 })];
      break;
    case 'classicChrome':
      p.saturation = 0.80; p.contrast = 0.10; baseH = -0.5; baseS = 1.0;
      p.shadowTint = [-0.015, 0.004, 0.012];
      p.highlightTint = [0.008, 0.004, -0.010];
      p.bands = [band(blues, 60, { hueShift: -8, saturation: 0.72, value: 0.95 }),
        band(reds, 35, { hueShift: 4, saturation: 0.86 }),
        band(greens - 15, 50, { hueShift: -8, saturation: 0.85 })];
      break;
    case 'realaAce': p.saturation = 1.02; p.contrast = 0.08; break;
    case 'proNegHi':
      p.saturation = 0.96; p.contrast = 0.14;
      p.bands = [band(oranges, 30, { saturation: 0.95 })];
      break;
    case 'proNegStd':
      p.saturation = 0.88; p.contrast = -0.10; p.lift = 0.01;
      p.bands = [band(oranges, 30, { saturation: 0.90, value: 1.02 })];
      break;
    case 'classicNeg':
      p.saturation = 0.90; p.contrast = 0.22; baseS = 0.5;
      p.shadowTint = [-0.020, 0.006, 0.014];
      p.highlightTint = [0.018, -0.004, -0.004];
      p.bands = [band(greens - 5, 55, { hueShift: 12, saturation: 0.80 }), band(yellows, 25, { hueShift: -6 }),
        band(355, 30, { hueShift: -6, saturation: 0.95 }), band(blues, 50, { hueShift: -8, saturation: 0.85 })];
      break;
    case 'nostalgicNeg':
      p.saturation = 1.02; p.contrast = 0.06; baseS = -0.5;
      p.highlightTint = [0.030, 0.014, -0.030];
      p.shadowTint = [0.006, 0, -0.006];
      p.bands = [band(40, 30, { hueShift: -3, saturation: 1.10 }), band(blues, 50, { saturation: 0.90 })];
      break;
    case 'eterna':
      p.saturation = 0.68; p.contrast = -0.30; p.lift = 0.035;
      p.shadowTint = [-0.008, 0.004, 0.008];
      p.bands = [band(greens, 50, { hueShift: 6, saturation: 0.90 })];
      break;
    case 'eternaBleachBypass': p.saturation = 0.38; p.contrast = 0.42; baseH = 0.5; break;
    case 'acros': case 'acrosYe': case 'acrosR': case 'acrosG': p.contrast = 0.18; baseS = 0.5; break;
    case 'monochrome': case 'monochromeYe': case 'monochromeR': case 'monochromeG': p.contrast = 0.06; break;
    case 'sepia': p.contrast = 0; p.lift = 0.02; p.toning = [0.10, 0.035, -0.09]; break;
    default: break;
  }

  // Monochrome channel mix, including the Ye / R / G filter variants.
  p.monoWeights = {
    acros: [0.30, 0.59, 0.11], monochrome: [0.30, 0.59, 0.11], sepia: [0.30, 0.59, 0.11],
    acrosYe: [0.40, 0.54, 0.06], monochromeYe: [0.40, 0.54, 0.06],
    acrosR: [0.62, 0.34, 0.04], monochromeR: [0.62, 0.34, 0.04],
    acrosG: [0.22, 0.70, 0.08], monochromeG: [0.22, 0.70, 0.08],
  }[r.filmSimulation] || null;

  if (p.monoWeights) {
    // Monochromatic Color: warm/cool and magenta/green, as a midtone tint.
    if (r.filmSimulation !== 'sepia') {
      const wc = r.monochromeWC / 18, mg = r.monochromeMG / 18;
      p.toning = [0.08 * wc + 0.05 * mg, -0.08 * mg, -0.08 * wc + 0.05 * mg];
    }
  } else {
    p.saturation *= 1 + 0.08 * r.color;
    p.chrome = { off: 0, weak: 0.08, strong: 0.15 }[r.colorChrome] ?? 0;
    p.fxBlue = { off: 0, weak: 0.09, strong: 0.17 }[r.colorChromeFXBlue] ?? 0;
  }

  // Tone curve. D-Range Priority overrides H/S and DR on the camera.
  let h, s;
  switch (r.dRangePriority) {
    case 'weak': h = -0.5; s = -0.5; break;
    case 'auto': h = -1.0; s = -1.0; p.contrast -= 0.04; break;
    case 'strong': h = -1.5; s = -1.5; p.contrast -= 0.08; break;
    default:
      h = r.highlight; s = r.shadow;
      h -= { dr100: 0, auto: 0.4, dr200: 0.75, dr400: 1.5 }[r.dynamicRange] ?? 0;
  }
  p.highlight = Math.min(Math.max(h + baseH, -2.5), 4.5);
  p.shadow = Math.min(Math.max(s + baseS, -2.5), 4.5);
  return p;
}

const bump = (t) => (t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t));

/** Contrast S-curve plus Fuji-style highlight/shadow tone (−2…+4). */
function tone(p, x) {
  let y = x - p.contrast * Math.sin(2 * Math.PI * x) / (2 * Math.PI);
  y += 0.03 * p.highlight * bump((y - 0.35) / 0.65);
  y -= 0.03 * p.shadow * bump(y / 0.65);
  return clamp01(y);
}

/** The colour/tone transform for one gamma-encoded sRGB colour. */
export function transform(p, r, g, b) {
  if (p.monoWeights) {
    const w = p.monoWeights;
    let y = toGamma(Math.max(0, toLinear(r) * w[0] + toLinear(g) * w[1] + toLinear(b) * w[2]));
    y = tone(p, y);
    const k = 4 * y * (1 - y);
    return [0, 1, 2].map((i) => clamp01(p.lift + (y + p.toning[i] * k) * (1 - p.lift)));
  }

  if (p.bands.length || p.chrome > 0 || p.fxBlue > 0) {
    let [h, s, v] = rgbToHSV(r, g, b);
    const chromaGate = Math.min(1, s * 3); // leave near-greys alone
    for (const bd of p.bands) {
      const w = bandWeight(bd, h) * chromaGate;
      if (w <= 0) continue;
      h += w * bd.hueShift;
      s *= 1 + w * (bd.saturation - 1);
      v *= 1 + w * (bd.value - 1);
    }
    const wb = bandWeight(BLUE_BAND, h);
    if (p.fxBlue > 0) {
      v *= 1 - p.fxBlue * wb * s;
      s *= 1 + 0.5 * p.fxBlue * wb;
    }
    if (p.chrome > 0) {
      // Deeper, more graded saturated colours (blues are FX Blue's job).
      v *= 1 - p.chrome * s * s * (1 - 0.7 * wb);
    }
    [r, g, b] = hsvToRGB(h, clamp01(s), clamp01(v));
  }

  const y = r * LUMA[0] + g * LUMA[1] + b * LUMA[2];
  r = tone(p, clamp01(y + (r - y) * p.saturation));
  g = tone(p, clamp01(y + (g - y) * p.saturation));
  b = tone(p, clamp01(y + (b - y) * p.saturation));

  const y2 = r * LUMA[0] + g * LUMA[1] + b * LUMA[2];
  const sw = (1 - y2) * (1 - y2), hw = y2 * y2;
  const out = [r, g, b].map((c, i) => c + p.shadowTint[i] * sw + p.highlightTint[i] * hw);
  return out.map((c) => clamp01(p.lift + c * (1 - p.lift)));
}

/** Global stand-in for CIHighlightShadowAdjust on a gamma-encoded colour. */
function applyDynamicRange(dr, r, g, b) {
  if (dr.highlight >= 1 && dr.shadow <= 0) return [r, g, b];
  const y = r * LUMA[0] + g * LUMA[1] + b * LUMA[2];
  if (y < 1e-4) return [r, g, b];
  let y2 = y;
  const hi = Math.max(0, (y - 0.4) / 0.6);
  y2 -= (1 - dr.highlight) * 0.45 * hi * hi * y;
  if (y < 0.6) {
    const t = 1 - y / 0.6;
    y2 += dr.shadow * 0.7 * y * t * t;
  }
  const k = y2 / y;
  return [clamp01(r * k), clamp01(g * k), clamp01(b * k)];
}

/** A size³ RGB table (Float32, r fastest) holding every colour/tone step for `recipe`. */
export function buildLUT(recipe, size = LUT_SIZE) {
  const r = clampRecipe(recipe);
  const p = lookParameters(r);
  const gains = whiteBalanceGains(r);
  const dr = dynamicRangeAmounts(r);
  const lut = new Float32Array(size * size * size * 3);
  const d = size - 1;
  let i = 0;
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        let c = [ri / d, gi / d, bi / d];
        c = c.map((x, k) => clamp01(toGamma(toLinear(x) * gains[k])));
        c = applyDynamicRange(dr, c[0], c[1], c[2]);
        c = transform(p, c[0], c[1], c[2]);
        lut[i++] = c[0]; lut[i++] = c[1]; lut[i++] = c[2];
      }
    }
  }
  return lut;
}

/** Trilinear lookup of RGBA bytes through `lut`, into a Float32 RGB buffer (0…1). */
function applyLUT(src, lut, size) {
  const n = src.length / 4;
  const out = new Float32Array(n * 3);
  const d = size - 1, s1 = size, s2 = size * size;
  for (let p = 0, o = 0, q = 0; p < n; p++, o += 3, q += 4) {
    const fr = (src[q] / 255) * d, fg = (src[q + 1] / 255) * d, fb = (src[q + 2] / 255) * d;
    const r0 = Math.min(fr | 0, d - 1), g0 = Math.min(fg | 0, d - 1), b0 = Math.min(fb | 0, d - 1);
    const tr = fr - r0, tg = fg - g0, tb = fb - b0;
    const base = (b0 * s2 + g0 * s1 + r0) * 3;
    for (let c = 0; c < 3; c++) {
      const i000 = base + c;
      const c00 = lut[i000] + (lut[i000 + 3] - lut[i000]) * tr;
      const i010 = i000 + s1 * 3;
      const c10 = lut[i010] + (lut[i010 + 3] - lut[i010]) * tr;
      const i001 = i000 + s2 * 3;
      const c01 = lut[i001] + (lut[i001 + 3] - lut[i001]) * tr;
      const i011 = i001 + s1 * 3;
      const c11 = lut[i011] + (lut[i011 + 3] - lut[i011]) * tr;
      const c0 = c00 + (c10 - c00) * tg, cc1 = c01 + (c11 - c01) * tg;
      out[o + c] = c0 + (cc1 - c0) * tb;
    }
  }
  return out;
}

// MARK: - Spatial passes

/** Box sizes approximating a Gaussian of `sigma` with three passes. */
function boxesForGauss(sigma, n = 3) {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const sizes = [];
  for (let i = 0; i < n; i++) sizes.push(i < m ? wl : wu);
  return sizes;
}

function boxBlurH(src, dst, w, h, r) {
  const scale = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w * 3;
    for (let c = 0; c < 3; c++) {
      const first = src[row + c], last = src[row + (w - 1) * 3 + c];
      let acc = (r + 1) * first;
      for (let x = 0; x < r; x++) acc += src[row + Math.min(x, w - 1) * 3 + c];
      for (let x = 0; x < w; x++) {
        const addX = x + r, subX = x - r - 1;
        acc += addX < w ? src[row + addX * 3 + c] : last;
        acc -= subX >= 0 ? src[row + subX * 3 + c] : first;
        dst[row + x * 3 + c] = acc * scale;
      }
    }
  }
}

function boxBlurV(src, dst, w, h, r) {
  const scale = 1 / (r + r + 1);
  const stride = w * 3;
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 3; c++) {
      const col = x * 3 + c;
      const first = src[col], last = src[(h - 1) * stride + col];
      let acc = (r + 1) * first;
      for (let y = 0; y < r; y++) acc += src[Math.min(y, h - 1) * stride + col];
      for (let y = 0; y < h; y++) {
        const addY = y + r, subY = y - r - 1;
        acc += addY < h ? src[addY * stride + col] : last;
        acc -= subY >= 0 ? src[subY * stride + col] : first;
        dst[y * stride + col] = acc * scale;
      }
    }
  }
}

export function gaussianBlur(src, w, h, sigma) {
  if (sigma < 0.3) return Float32Array.from(src);
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  for (const size of boxesForGauss(sigma)) {
    const r = (size - 1) / 2;
    if (r < 1) continue;
    boxBlurH(a, b, w, h, r);
    boxBlurV(b, a, w, h, r);
  }
  return a;
}

function applyClarity(img, w, h, clarity, scale) {
  if (!clarity) return img;
  const blurred = gaussianBlur(img, w, h, 24 * scale * 0.5);
  if (clarity > 0) {
    const k = 0.11 * clarity;
    for (let i = 0; i < img.length; i++) img[i] = img[i] + k * (img[i] - blurred[i]);
  } else {
    // Negative clarity: soft, slightly glowing local contrast.
    const t = 0.07 * -clarity;
    for (let i = 0; i < img.length; i++) img[i] = img[i] + (blurred[i] - img[i]) * t;
  }
  return img;
}

function applySharpness(img, w, h, sharpness, scale) {
  if (!sharpness) return img;
  if (sharpness > 0) {
    const blurred = gaussianBlur(img, w, h, Math.max(0.8, 1.6 * scale * 0.6));
    const k = 0.22 * sharpness;
    // Sharpen luminance only, like CISharpenLuminance.
    for (let i = 0; i < img.length; i += 3) {
      const y = img[i] * LUMA[0] + img[i + 1] * LUMA[1] + img[i + 2] * LUMA[2];
      const yb = blurred[i] * LUMA[0] + blurred[i + 1] * LUMA[1] + blurred[i + 2] * LUMA[2];
      const delta = k * (y - yb);
      img[i] += delta; img[i + 1] += delta; img[i + 2] += delta;
    }
  } else {
    const blurred = gaussianBlur(img, w, h, Math.max(0.6, 0.9 * scale));
    const t = 0.18 * -sharpness;
    for (let i = 0; i < img.length; i++) img[i] = img[i] + (blurred[i] - img[i]) * t;
  }
  return img;
}

/** Small deterministic PRNG so the grain doesn't shimmer between renders. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function applyGrain(img, w, h, grain, scale) {
  const spec = {
    weakSmall: [0.10, 1.0], weakLarge: [0.10, 2.2], strongSmall: [0.18, 1.0], strongLarge: [0.18, 2.2],
  }[grain];
  if (!spec) return img;
  const [amplitude, size] = spec;
  const cell = Math.max(size * scale, 0.5);
  const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
  const rand = mulberry32(0x5eed + gw * 31 + gh);
  const grid = new Float32Array(gw * gh);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  for (let y = 0; y < h; y++) {
    const gy = y / cell, y0 = gy | 0, ty = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = x / cell, x0 = gx | 0, tx = gx - x0;
      const i = y0 * gw + x0;
      const a = grid[i] + (grid[i + 1] - grid[i]) * tx;
      const b = grid[i + gw] + (grid[i + gw + 1] - grid[i + gw]) * tx;
      // Monochrome noise centred on 50% grey (neutral for overlay blending).
      const n = 0.5 + amplitude * ((a + (b - a) * ty) - 0.5);
      const o = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        const base = img[o + c];
        img[o + c] = base < 0.5 ? 2 * base * n : 1 - 2 * (1 - base) * (1 - n);
      }
    }
  }
  return img;
}

// MARK: - Render

/**
 * Apply an approximation of `recipe` to RGBA pixels. Returns a new
 * Uint8ClampedArray of the same size. Pure function of its inputs.
 */
export function renderPixels(rgba, width, height, recipe) {
  const r = clampRecipe(recipe);
  const scale = Math.max(width, height) / TUNED_PIXELS;
  let img = applyLUT(rgba, buildLUT(r), LUT_SIZE);
  img = applyClarity(img, width, height, r.clarity, scale);
  img = applySharpness(img, width, height, r.sharpness, scale);
  img = applyGrain(img, width, height, r.grain, scale);
  const out = new Uint8ClampedArray(rgba.length);
  for (let p = 0, o = 0; o < out.length; p += 3, o += 4) {
    out[o] = img[p] * 255 + 0.5;
    out[o + 1] = img[p + 1] * 255 + 0.5;
    out[o + 2] = img[p + 2] * 255 + 0.5;
    out[o + 3] = rgba[o + 3];
  }
  return out;
}

// MARK: - Built-in sample

/**
 * A procedural test scene drawn on a 2D canvas context: sky gradient, sun and
 * clouds, hills of greens, a skin-tone disc and a colour-checker style card.
 * (FilmLook.makeSampleImage, flipped from Core Image's bottom-up coordinates.)
 */
export function drawSampleScene(ctx, W, H) {
  const k = W / 1600;
  const rgb = (r, g, b, a = 1) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
  const Y = (yUp) => H - yUp;
  const radial = (cx, cyUp, r0, r1, c0, c1) => {
    const gr = ctx.createRadialGradient(cx, Y(cyUp), r0, cx, Y(cyUp), r1);
    gr.addColorStop(0, c0);
    gr.addColorStop(1, c1);
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
  };

  // Sky, sun, clouds.
  let g = ctx.createLinearGradient(0, Y(H), 0, Y(H * 0.42));
  g.addColorStop(0, rgb(0.14, 0.36, 0.78));
  g.addColorStop(1, rgb(0.80, 0.88, 0.96));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  radial(W * 0.80, H * 0.82, 16 * k, 240 * k, rgb(1, 0.97, 0.86, 1), rgb(1, 0.90, 0.70, 0));
  for (const [x, y, r] of [[0.18, 0.86, 120], [0.30, 0.83, 90], [0.52, 0.90, 70]]) {
    radial(W * x, H * y, r * 0.35 * k, r * k, rgb(1, 1, 1, 0.85), rgb(1, 1, 1, 0));
  }

  // Hills: a blue-green far ridge and a yellow-green near hill.
  radial(W * 0.78, -H * 0.50, H * 0.97, H * 0.985, rgb(0.26, 0.45, 0.34), rgb(0.26, 0.45, 0.34, 0));
  radial(W * 0.18, -H * 0.95, H * 1.38, H * 1.395, rgb(0.42, 0.60, 0.20), rgb(0.42, 0.60, 0.20, 0));
  ctx.fillStyle = rgb(0.13, 0.33, 0.12);
  ctx.fillRect(0, Y(H * 0.14), W, H * 0.14);
  // Ground shading towards the bottom.
  g = ctx.createLinearGradient(0, Y(H * 0.45), 0, Y(0));
  g.addColorStop(0, rgb(0, 0, 0, 0));
  g.addColorStop(1, rgb(0, 0, 0, 0.35));
  ctx.fillStyle = g;
  ctx.fillRect(0, Y(H * 0.45), W, H * 0.45);

  // Skin-tone disc with soft key-light shading.
  const fx = W * 0.22, fy = H * 0.36, fr = H * 0.17;
  ctx.save();
  ctx.beginPath();
  ctx.arc(fx, Y(fy), fr + 1, 0, Math.PI * 2);
  ctx.clip();
  const sx = fx - fr * 0.35, sy = Y(fy + fr * 0.35);
  g = ctx.createRadialGradient(sx, sy, fr * 0.1, sx, sy, fr * 1.5);
  g.addColorStop(0, rgb(0.98, 0.82, 0.70));
  g.addColorStop(1, rgb(0.62, 0.40, 0.31));
  ctx.fillStyle = g;
  ctx.fillRect(fx - fr * 2, Y(fy) - fr * 2, fr * 4, fr * 4);
  ctx.restore();

  // Colour-checker style card: 2 rows of colours + a grey ramp.
  const card = { x: W * 0.46, yUp: H * 0.05, w: W * 0.50, h: H * 0.36 };
  const top = Y(card.yUp + card.h);
  ctx.fillStyle = rgb(0.07, 0.07, 0.07);
  ctx.fillRect(card.x, top, card.w, card.h);
  const patches = [
    [[0.45, 0.32, 0.26], [0.76, 0.59, 0.51], [0.38, 0.48, 0.61], [0.35, 0.42, 0.26], [0.51, 0.50, 0.69], [0.40, 0.74, 0.67]],
    [[0.84, 0.48, 0.17], [0.29, 0.36, 0.65], [0.76, 0.33, 0.38], [0.36, 0.24, 0.42], [0.62, 0.73, 0.25], [0.88, 0.63, 0.18]],
    [[0.95, 0.95, 0.94], [0.78, 0.78, 0.78], [0.62, 0.62, 0.62], [0.47, 0.47, 0.47], [0.33, 0.33, 0.33], [0.20, 0.20, 0.20]],
  ];
  const gap = 12 * k;
  const pw = (card.w - gap * 7) / 6, ph = (card.h - gap * 4) / 3;
  patches.forEach((row, ri) => row.forEach((c, ci) => {
    ctx.fillStyle = rgb(...c);
    ctx.fillRect(card.x + gap + ci * (pw + gap), top + gap + ri * (ph + gap), pw, ph);
  }));
}
