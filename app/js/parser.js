// Tolerant recipe-card parser: a faithful port of RecipeKit/RecipeParser.swift.
//
// Turns the text of a recipe card (typed, pasted, or OCR'd from a screenshot)
// into a recipe. Tolerant of OCR noise: unicode minus signs, labels and values
// split across lines, "O" read for "0", missing colons, two-column layouts.

import { newRecipe, clampRecipe, nearestKelvin, roundHalfAway } from './model.js';

export const FIELDS = [
  'name', 'filmSimulation', 'grain', 'colorChrome', 'colorChromeFXBlue',
  'whiteBalance', 'wbShift', 'dynamicRange', 'dRangePriority',
  'highlight', 'shadow', 'color', 'sharpness', 'noiseReduction', 'clarity',
  'monochrome', 'iso', 'exposure',
];

// Order matters: longer, more specific labels come first.
const LABELS = [
  ['colorChromeFXBlue', ['color chrome fx blue', 'colour chrome fx blue', 'color chrome blue', 'cc fx blue', 'fx blue', 'ccfxb']],
  ['colorChrome', ['color chrome effect', 'colour chrome effect', 'color chrome', 'colour chrome', 'cce']],
  ['filmSimulation', ['film simulation', 'film sim', 'simulation', 'film']],
  ['grain', ['grain effect', 'grain']],
  ['wbShift', ['wb shift', 'white balance shift']],
  ['whiteBalance', ['white balance', 'wb']],
  ['dRangePriority', ['d range priority', 'drange priority', 'd-range priority', 'dr priority', 'drp']],
  ['dynamicRange', ['dynamic range', 'd range', 'dr']],
  ['highlight', ['highlight tone', 'highlights', 'highlight', 'h tone']],
  ['shadow', ['shadow tone', 'shadows', 'shadow', 's tone']],
  ['monochrome', ['monochromatic color', 'monochromatic colour', 'mono color', 'toning']],
  ['color', ['color', 'colour', 'saturation']],
  ['sharpness', ['sharpness', 'sharpening', 'sharp']],
  ['noiseReduction', ['high iso nr', 'high iso noise reduction', 'noise reduction', 'nr']],
  ['clarity', ['clarity']],
  ['iso', ['iso']],
  ['exposure', ['exposure compensation', 'exposure comp', 'exp comp', 'exposure', 'ev']],
];

const LETTER = /\p{L}/u;
const isLetter = (c) => LETTER.test(c);

/** Trim any of `chars` from both ends (Swift's trimmingCharacters(in:)). */
export function trimChars(s, chars) {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

const toDouble = (t) => {
  const s = t.replace(/ /g, '');
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
};

// MARK: Parse

export function parse(text, defaultName = 'Imported Recipe') {
  const recipe = newRecipe({ name: defaultName });
  const recognized = new Set();
  const unrecognized = [];

  const rawLines = String(text)
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const lines = joinLabelLines(rawLines);

  for (const line of lines) {
    const m = matchLabel(line);
    if (!m || m[1] === '') {
      // The first unlabelled line is the recipe's name.
      if (!recognized.has('name') && recognized.size === 0 && plausibleName(line)) {
        recipe.name = trimChars(line, ' :–-—');
        recognized.add('name');
      } else {
        unrecognized.push(line);
      }
      continue;
    }
    if (apply(m[0], m[1], recipe, recognized) === false) unrecognized.push(line);
  }

  // A tone curve written as "Tone Curve: H-1 S+0.5".
  for (const line of lines) {
    const v = normalize(line);
    if (!v.startsWith('tone curve')) continue;
    const h = numberAfter('h', v);
    if (h !== null) { recipe.highlight = h; recognized.add('highlight'); }
    const s = numberAfter('s', v);
    if (s !== null) { recipe.shadow = s; recognized.add('shadow'); }
  }

  return { recipe: clampRecipe(recipe), recognized, unrecognizedLines: unrecognized };
}

/** Join a bare "Label:" line with the value on the following line. */
export function joinLabelLines(raw) {
  const out = [];
  let i = 0;
  while (i < raw.length) {
    const line = raw[i];
    const m = i + 1 < raw.length ? matchLabel(line) : null;
    if (m && m[1] === '' &&
        (matchLabel(raw[i + 1]) === null || (m[0] === 'whiteBalance' && looksLikeWBValue(raw[i + 1])))) {
      out.push(line + ' ' + raw[i + 1]);
      i += 2;
    } else {
      out.push(line);
      i += 1;
    }
  }
  return out;
}

// MARK: Field application

function apply(field, raw, r, recognized) {
  const v = normalize(raw);
  switch (field) {
    case 'name':
      return false;
    case 'filmSimulation': {
      const s = filmSimulationFrom(v);
      if (!s) return false;
      r.filmSimulation = s;
      break;
    }
    case 'grain':
      r.grain = grainFrom(v);
      break;
    case 'colorChrome': {
      const e = effectFrom(v);
      if (!e) return false;
      r.colorChrome = e;
      break;
    }
    case 'colorChromeFXBlue': {
      const e = effectFrom(v);
      if (!e) return false;
      r.colorChromeFXBlue = e;
      break;
    }
    case 'whiteBalance': {
      const wb = whiteBalanceFrom(v);
      if (wb === null) return false;
      r.whiteBalance = wb;
      const shift = wbShiftFrom(v);
      if (shift) {
        [r.wbShiftRed, r.wbShiftBlue] = shift;
        recognized.add('wbShift');
      }
      break;
    }
    case 'wbShift': {
      const shift = wbShiftFrom(v);
      if (!shift) return false;
      [r.wbShiftRed, r.wbShiftBlue] = shift;
      break;
    }
    case 'dynamicRange':
      if (v.includes('auto')) r.dynamicRange = 'auto';
      else if (v.includes('400')) r.dynamicRange = 'dr400';
      else if (v.includes('200')) r.dynamicRange = 'dr200';
      else if (v.includes('100')) r.dynamicRange = 'dr100';
      else return false;
      break;
    case 'dRangePriority':
      if (v.includes('off')) r.dRangePriority = 'off';
      else if (v.includes('auto')) r.dRangePriority = 'auto';
      else if (v.includes('strong')) r.dRangePriority = 'strong';
      else if (v.includes('weak')) r.dRangePriority = 'weak';
      else return false;
      break;
    case 'highlight':
    case 'shadow': {
      const n = firstNumber(v);
      if (n === null) return false;
      r[field] = n;
      break;
    }
    case 'color':
    case 'sharpness':
    case 'noiseReduction':
    case 'clarity': {
      const n = firstNumber(v);
      if (n === null) return false;
      r[field] = roundHalfAway(n);
      break;
    }
    case 'monochrome': {
      const wc = numberAfter('wc', v) ?? numberAfter('warm', v);
      const mg = numberAfter('mg', v) ?? numberAfter('magenta', v);
      if (wc === null && mg === null) return false;
      r.monochromeWC = roundHalfAway(wc ?? 0);
      r.monochromeMG = roundHalfAway(mg ?? 0);
      break;
    }
    case 'iso':
      r.isoNote = raw.trim();
      break;
    case 'exposure':
      r.exposureNote = raw.trim().replace(/−/g, '-');
      break;
    default:
      return false;
  }
  recognized.add(field);
  return true;
}

// MARK: Label matching

/** Returns [field, value] when `line` starts with a known label, else null. */
export function matchLabel(line) {
  const n = normalize(line);
  for (const [field, keys] of LABELS) {
    for (const key of keys) {
      if (!n.startsWith(key)) continue;
      const after = n.slice(key.length);
      const c = after[0];
      // Require a word boundary so "color chrome" isn't read as "color".
      if (c !== undefined && isLetter(c)) continue;
      // Short ambiguous keys ("dr", "wb", "nr", "ev", "film") need a separator.
      if (key.length <= 4 && c !== undefined && !(c === ':' || c === ' ' || c === '-' || c === '=')) continue;
      const value = trimChars(after, ' :=-–—\t');
      // Use the original line's text for the value (keeps ISO/exposure notes readable).
      let rawValue;
      const colon = line.search(/[:=]/);
      if (colon >= 0) rawValue = line.slice(colon + 1).trim();
      else rawValue = value;
      return [field, rawValue === '' ? value : rawValue];
    }
  }
  return null;
}

export function looksLikeWBValue(line) {
  const n = normalize(line);
  return /\d{4}\s*k/.test(n) || n.includes('auto') || n.includes('daylight');
}

const JUNK_NAMES = ['fujifilm', 'recipe', 'x-trans', 'compatible', 'settings'];

export function plausibleName(line) {
  const n = normalize(line);
  const len = [...n].length;
  if (len < 2 || len > 60 || n.includes(':') || n.startsWith('tone curve')) return false;
  if (JUNK_NAMES.includes(n)) return false;
  return LETTER.test(n);
}

// MARK: Value parsing

/** Lowercase, normalize dashes/minus signs and common OCR confusions. */
export function normalize(s) {
  let t = String(s).toLowerCase();
  for (const dash of ['−', '–', '—', '‒', '﹣', '－']) t = t.split(dash).join('-');
  t = t.split('½').join('.5'); // ½
  t = t.split('colour').join('color');
  t = t.split('  ').join(' ');
  // "+O.5" / "-O" -> digits
  t = t.replace(/(?<=[+\-])o(?=[\s.,]|$)/g, '0');
  return t.trim();
}

export function firstNumber(s) {
  const m = s.match(/[+\-]?\s?\d+(\.\d+)?/);
  if (!m) {
    if (s.includes('zero') || s.includes('standard') || s.includes('off')) return 0;
    return null;
  }
  return toDouble(m[0]);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function numberAfter(key, s) {
  const re = new RegExp('(?<![a-z])' + escapeRe(key) + String.raw`\s*[:=]?\s*([+\-]?\s?\d+(\.\d+)?)`);
  const m = s.match(re);
  return m ? toDouble(m[1]) : null;
}

export function filmSimulationFrom(v) {
  const s = v.split('.').join('');
  const has = (k) => s.includes(k);
  let filter = null;
  if (has('+ye') || has('+ y') || has('yellow') || s.endsWith(' ye')) filter = 'ye';
  else if (has('+r') || has('+ r') || has('red filter') || s.endsWith(' r')) filter = 'r';
  else if (has('+g') || has('+ g') || has('green filter') || s.endsWith(' g')) filter = 'g';

  if (has('acros')) return { ye: 'acrosYe', r: 'acrosR', g: 'acrosG' }[filter] || 'acros';
  if (has('sepia')) return 'sepia';
  if (has('monochrome') || has('mono') || has('b&w') || has('black and white')) {
    return { ye: 'monochromeYe', r: 'monochromeR', g: 'monochromeG' }[filter] || 'monochrome';
  }
  if (has('bleach')) return 'eternaBleachBypass';
  if (has('eterna') || has('cinema')) return 'eterna';
  if (has('nostalgic')) return 'nostalgicNeg';
  if (has('classic neg') || has('classic negative') || has('classicneg')) return 'classicNeg';
  if (has('classic chrome') || has('classicchrome') || s === 'cc') return 'classicChrome';
  if (has('reala')) return 'realaAce';
  if (has('neg hi') || has('pro neg h') || has('neghi') || has('negative hi')) return 'proNegHi';
  if (has('neg std') || has('pro neg s') || has('negstd') || has('negative std') || has('neg standard')) return 'proNegStd';
  if (has('velvia') || has('vivid')) return 'velvia';
  if (has('astia') || has('soft')) return 'astia';
  if (has('provia') || has('standard') || s === 'std') return 'provia';
  return null;
}

export function grainFrom(v) {
  if (v.includes('off') || v.includes('none')) return 'off';
  const strong = v.includes('strong');
  const large = v.includes('large') || v.includes('big');
  if (strong) return large ? 'strongLarge' : 'strongSmall';
  if (v.includes('weak')) return large ? 'weakLarge' : 'weakSmall';
  return 'off';
}

export function effectFrom(v) {
  if (v.includes('strong')) return 'strong';
  if (v.includes('weak')) return 'weak';
  if (v.includes('off') || v.includes('none')) return 'off';
  return null;
}

export function whiteBalanceFrom(v) {
  const km = v.match(/(\d{4,5})\s*k/);
  if (km) {
    const k = parseInt(km[0].replace(/\D/g, ''), 10);
    if (!Number.isNaN(k)) return nearestKelvin(k);
  }
  if (v.includes('white priority') || v.includes('auto white') || v.includes('awb white')) return 'autoWhitePriority';
  if (v.includes('ambience') || v.includes('ambiance')) return 'autoAmbiencePriority';
  if (v.includes('daylight') || v.includes('fine') || v.includes('sunny')) return 'daylight';
  if (v.includes('shade')) return 'shade';
  if (v.includes('fluorescent 1') || v.includes('fluorescent1')) return 'fluorescent1';
  if (v.includes('fluorescent 2') || v.includes('fluorescent2')) return 'fluorescent2';
  if (v.includes('fluorescent')) return 'fluorescent3';
  if (v.includes('incandescent') || v.includes('tungsten')) return 'incandescent';
  if (v.includes('underwater')) return 'underwater';
  if (v.includes('auto') || v.includes('awb')) return 'auto';
  return null;
}

/** "+2 Red & -4 Blue", "R+2 B-4", "2R -4B", "Red +2, Blue -4" → [red, blue]. */
export function wbShiftFrom(v) {
  let red = null, blue = null;
  const patterns = [
    [/([+\-]?\s?\d+)\s*(red|r)(?![a-z])/, true],
    [/(?<![a-z])(red|r)\s*[:=]?\s*([+\-]?\s?\d+)/, true],
    [/([+\-]?\s?\d+)\s*(blue|b)(?![a-z])/, false],
    [/(?<![a-z])(blue|b)\s*[:=]?\s*([+\-]?\s?\d+)/, false],
  ];
  for (const [re, isRed] of patterns) {
    const m = v.match(re);
    if (!m) continue;
    // Number is group 1 for "N red" patterns and group 2 for "red N" patterns.
    const g1 = m[1] || '', g2 = m[2] || '';
    const numText = /\d/.test(g1) ? g1 : g2;
    const n = toDouble(numText);
    // Skip Kelvin digits mis-read as a shift.
    if (n === null || Math.abs(n) > 9) continue;
    if (isRed && red === null) red = n;
    if (!isRed && blue === null) blue = n;
  }
  if (red === null && blue === null) return null;
  return [roundHalfAway(red ?? 0), roundHalfAway(blue ?? 0)];
}

/** True when a parse found at least one camera setting (not just a name). */
export function hasSettings(result) {
  for (const f of result.recognized) if (f !== 'name') return true;
  return false;
}
