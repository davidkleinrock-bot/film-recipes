// Recipe data model: a port of RecipeKit/Recipe.swift.
//
// In memory a recipe is a plain object whose field names match the Swift
// `Recipe` struct. Two fields differ in shape from Swift's JSON and are
// converted by recipefile.js on import/export:
//   whiteBalance  "auto" | "daylight" | ... (preset id) or a number (Kelvin)
//   createdAt     ISO-8601 string

export const FILM_SIMS = [
  { id: 'provia', name: 'Provia / Standard', code: 'STD', mono: false },
  { id: 'velvia', name: 'Velvia / Vivid', code: 'V', mono: false },
  { id: 'astia', name: 'Astia / Soft', code: 'S', mono: false },
  { id: 'classicChrome', name: 'Classic Chrome', code: 'CC', mono: false },
  { id: 'realaAce', name: 'Reala Ace', code: 'RA', mono: false },
  { id: 'proNegHi', name: 'Pro Neg. Hi', code: 'NH', mono: false },
  { id: 'proNegStd', name: 'Pro Neg. Std', code: 'NS', mono: false },
  { id: 'classicNeg', name: 'Classic Neg.', code: 'NC', mono: false },
  { id: 'nostalgicNeg', name: 'Nostalgic Neg.', code: 'NN', mono: false },
  { id: 'eterna', name: 'Eterna / Cinema', code: 'ET', mono: false },
  { id: 'eternaBleachBypass', name: 'Eterna Bleach Bypass', code: 'EB', mono: false },
  { id: 'acros', name: 'Acros', code: 'A', mono: true },
  { id: 'acrosYe', name: 'Acros + Ye', code: 'A+Ye', mono: true },
  { id: 'acrosR', name: 'Acros + R', code: 'A+R', mono: true },
  { id: 'acrosG', name: 'Acros + G', code: 'A+G', mono: true },
  { id: 'monochrome', name: 'Monochrome', code: 'B', mono: true },
  { id: 'monochromeYe', name: 'Monochrome + Ye', code: 'B+Ye', mono: true },
  { id: 'monochromeR', name: 'Monochrome + R', code: 'B+R', mono: true },
  { id: 'monochromeG', name: 'Monochrome + G', code: 'B+G', mono: true },
  { id: 'sepia', name: 'Sepia', code: 'SEP', mono: true },
];

export const GRAIN = [
  { id: 'off', name: 'Off' },
  { id: 'weakSmall', name: 'Weak, Small' },
  { id: 'weakLarge', name: 'Weak, Large' },
  { id: 'strongSmall', name: 'Strong, Small' },
  { id: 'strongLarge', name: 'Strong, Large' },
];

export const EFFECT = [
  { id: 'off', name: 'Off' },
  { id: 'weak', name: 'Weak' },
  { id: 'strong', name: 'Strong' },
];

export const DYNAMIC_RANGE = [
  { id: 'auto', name: 'DR-Auto' },
  { id: 'dr100', name: 'DR100' },
  { id: 'dr200', name: 'DR200' },
  { id: 'dr400', name: 'DR400' },
];

export const DRANGE_PRIORITY = [
  { id: 'off', name: 'Off' },
  { id: 'auto', name: 'Auto' },
  { id: 'weak', name: 'Weak' },
  { id: 'strong', name: 'Strong' },
];

export const WB_PRESETS = [
  { id: 'auto', name: 'Auto' },
  { id: 'autoWhitePriority', name: 'Auto White Priority' },
  { id: 'autoAmbiencePriority', name: 'Auto Ambience Priority' },
  { id: 'daylight', name: 'Daylight' },
  { id: 'shade', name: 'Shade' },
  { id: 'fluorescent1', name: 'Fluorescent 1' },
  { id: 'fluorescent2', name: 'Fluorescent 2' },
  { id: 'fluorescent3', name: 'Fluorescent 3' },
  { id: 'incandescent', name: 'Incandescent' },
  { id: 'underwater', name: 'Underwater' },
];

/** Kelvin values the camera's color-temperature menu offers (2500K–10000K). */
export const KELVIN_STEPS = [
  2500, 2550, 2650, 2700, 2800, 2850, 2950, 3000, 3100, 3200, 3300, 3400,
  3600, 3700, 3800, 4000, 4200, 4300, 4500, 4800, 5000, 5300, 5600, 5900,
  6300, 6700, 7100, 7700, 8300, 9100, 10000,
];

/** Camera slots: custom banks C1–C7 and film-dial positions FS1–FS3. */
export const CUSTOM_SLOTS = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'];
export const DIAL_SLOTS = ['FS1', 'FS2', 'FS3'];
export const ALL_SLOTS = [...CUSTOM_SLOTS, ...DIAL_SLOTS];

/** Longest name the camera stores for a custom slot. */
export const MAX_CAMERA_NAME = 14;

const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
const SIM_BY_ID = byId(FILM_SIMS);
const GRAIN_BY_ID = byId(GRAIN);
const EFFECT_BY_ID = byId(EFFECT);
const DR_BY_ID = byId(DYNAMIC_RANGE);
const DRP_BY_ID = byId(DRANGE_PRIORITY);
const WB_BY_ID = byId(WB_PRESETS);

export const sim = (id) => SIM_BY_ID[id] || SIM_BY_ID.provia;
export const isMonochrome = (simId) => sim(simId).mono;
export const grainName = (id) => (GRAIN_BY_ID[id] || GRAIN_BY_ID.off).name;
export const effectName = (id) => (EFFECT_BY_ID[id] || EFFECT_BY_ID.off).name;
export const drName = (id) => (DR_BY_ID[id] || DR_BY_ID.dr100).name;
export const drpName = (id) => (DRP_BY_ID[id] || DRP_BY_ID.off).name;
export const isValid = {
  sim: (v) => v in SIM_BY_ID,
  grain: (v) => v in GRAIN_BY_ID,
  effect: (v) => v in EFFECT_BY_ID,
  dr: (v) => v in DR_BY_ID,
  drp: (v) => v in DRP_BY_ID,
  wbPreset: (v) => v in WB_BY_ID,
};

export const isKelvin = (wb) => typeof wb === 'number';
export function wbName(wb) {
  if (isKelvin(wb)) return `${wb}K`;
  return (WB_BY_ID[wb] || WB_BY_ID.auto).name;
}

/** Nearest Kelvin step; ties go to the lower step, like Swift's `min(by:)`. */
export function nearestKelvin(k) {
  let best = KELVIN_STEPS[0];
  for (const s of KELVIN_STEPS) if (Math.abs(s - k) < Math.abs(best - k)) best = s;
  return best;
}

/** Swift's `.rounded()`: halves round away from zero. */
export function roundHalfAway(x) {
  return Math.sign(x) * Math.round(Math.abs(x));
}

const clampInt = (v, lo, hi) => Math.min(Math.max(roundHalfAway(Number(v) || 0), lo), hi);

/** Upper-case v4 UUID, the way Swift's `UUID().uuidString` prints. */
export function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID().toUpperCase();
  const b = new Uint8Array(16);
  for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`.toUpperCase();
}

/** ISO-8601 without fractional seconds (what Swift's `.iso8601` strategy reads). */
export function isoNow(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function newRecipe(fields = {}) {
  return {
    id: newId(),
    name: 'New Recipe',
    notes: '',
    filmSimulation: 'provia',
    grain: 'off',
    colorChrome: 'off',
    colorChromeFXBlue: 'off',
    whiteBalance: 'auto',
    wbShiftRed: 0,
    wbShiftBlue: 0,
    dynamicRange: 'dr100',
    dRangePriority: 'off',
    highlight: 0,
    shadow: 0,
    color: 0,
    sharpness: 0,
    noiseReduction: 0,
    clarity: 0,
    monochromeWC: 0,
    monochromeMG: 0,
    isoNote: '',
    exposureNote: '',
    createdAt: isoNow(),
    isFavorite: false,
    ...fields,
  };
}

/** Clamp every numeric field into the range the camera accepts (Recipe.clamped()). */
export function clampRecipe(recipe) {
  const r = { ...recipe };
  r.wbShiftRed = clampInt(r.wbShiftRed, -9, 9);
  r.wbShiftBlue = clampInt(r.wbShiftBlue, -9, 9);
  const half = (v) => roundHalfAway(Math.min(Math.max(Number(v) || 0, -2), 4) * 2) / 2;
  r.highlight = half(r.highlight);
  r.shadow = half(r.shadow);
  r.color = clampInt(r.color, -4, 4);
  r.sharpness = clampInt(r.sharpness, -4, 4);
  r.noiseReduction = clampInt(r.noiseReduction, -4, 4);
  r.clarity = clampInt(r.clarity, -5, 5);
  r.monochromeWC = clampInt(r.monochromeWC, -18, 18);
  r.monochromeMG = clampInt(r.monochromeMG, -18, 18);
  if (isKelvin(r.whiteBalance)) r.whiteBalance = nearestKelvin(r.whiteBalance);
  // Normalise -0 so equality and JSON stay clean.
  for (const k of ['highlight', 'shadow']) if (Object.is(r[k], -0)) r[k] = 0;
  return r;
}

/** "+1.5", "0", "−2" (U+2212) formatting used across the UI and share cards. */
export function signed(v) {
  const n = Number(v) || 0;
  const whole = roundHalfAway(n) === n;
  const body = whole ? String(Math.abs(n)) : Math.abs(n).toFixed(1);
  if (n > 0) return '+' + body;
  if (n < 0) return '−' + body;
  return '0';
}

/** A plain-text recipe card, the same layout the parser reads back. */
export function recipeCard(r) {
  const lines = [r.name, ''];
  lines.push(`Film Simulation: ${sim(r.filmSimulation).name}`);
  lines.push(`Grain Effect: ${grainName(r.grain)}`);
  lines.push(`Color Chrome Effect: ${effectName(r.colorChrome)}`);
  lines.push(`Color Chrome FX Blue: ${effectName(r.colorChromeFXBlue)}`);
  lines.push(`White Balance: ${wbName(r.whiteBalance)}, ${signed(r.wbShiftRed)} Red & ${signed(r.wbShiftBlue)} Blue`);
  lines.push(`Dynamic Range: ${drName(r.dynamicRange)}`);
  if (r.dRangePriority !== 'off') lines.push(`D-Range Priority: ${drpName(r.dRangePriority)}`);
  lines.push(`Highlight: ${signed(r.highlight)}`);
  lines.push(`Shadow: ${signed(r.shadow)}`);
  if (isMonochrome(r.filmSimulation)) {
    lines.push(`Monochromatic Color: WC ${signed(r.monochromeWC)} & MG ${signed(r.monochromeMG)}`);
  } else {
    lines.push(`Color: ${signed(r.color)}`);
  }
  lines.push(`Sharpness: ${signed(r.sharpness)}`);
  lines.push(`High ISO NR: ${signed(r.noiseReduction)}`);
  lines.push(`Clarity: ${signed(r.clarity)}`);
  if (r.isoNote) lines.push(`ISO: ${r.isoNote}`);
  if (r.exposureNote) lines.push(`Exposure Compensation: ${r.exposureNote}`);
  if (r.notes) { lines.push(''); lines.push(r.notes); }
  return lines.join('\n');
}

/** The name the camera shows for a custom slot (FujiSlotCodec.cameraName). */
export function cameraName(name) {
  const ascii = [...String(name)].map((c) => {
    const cp = c.codePointAt(0);
    return cp >= 0x20 && cp < 0x7f ? c : ' ';
  }).join('');
  const cleaned = ascii.split(' ').filter(Boolean).join(' ');
  const trimmed = cleaned.slice(0, MAX_CAMERA_NAME).trim();
  return trimmed || 'RECIPE';
}

/** One-line card summary, as on the native library cards. */
export function summary(r) {
  const parts = [wbName(r.whiteBalance), drName(r.dynamicRange)];
  if (r.grain !== 'off') parts.push(`Grain ${grainName(r.grain)}`);
  parts.push(`H ${signed(r.highlight)} · S ${signed(r.shadow)}`);
  return parts.join(' · ');
}
