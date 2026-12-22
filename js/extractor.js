// Finds a recipe inside a web page or a long piece of text.
// A port of RecipeKit/RecipeTextExtractor.swift.
//
// Recipe pages carry navigation, prose, comments and often several recipes.
// `textFromHTML` turns the page into plain lines; `bestRecipeBlock` then picks
// the run of lines with the most recognized settings and names it after the
// nearest heading-like line above it.

import { parse, matchLabel, looksLikeWBValue, normalize, trimChars } from './parser.js';

// MARK: HTML → text

/** Visible text of an HTML page, one block-level element per line. */
export function textFromHTML(html) {
  let s = String(html);
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  for (const tag of ['script', 'style', 'noscript', 'template', 'svg', 'head', 'iframe', 'object', 'select']) {
    s = s.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, 'gi'), ' ');
  }
  // Source newlines are only whitespace in HTML; structure comes from tags.
  s = s.replace(/[\r\n\t]+/g, ' ');
  s = s.replace(/<br\b[^>]*>/gi, '\n');
  const blocks = 'p|li|h[1-6]|div|tr|dt|dd|table|thead|tbody|ul|ol|dl|section|article|header|footer|' +
    'blockquote|pre|figure|figcaption|caption|nav|aside|main|form|fieldset|address';
  s = s.replace(new RegExp(`</(${blocks})\\s*>`, 'gi'), '\n');
  s = s.replace(new RegExp(`<(${blocks}|hr)\\b[^>]*>`, 'gi'), '\n');
  s = s.replace(/<\/t[dh]\s*>/gi, ' ');
  s = s.replace(/<[^>]*>/g, '');
  s = decodeEntities(s);
  return tidy(s);
}

/** The page's <title>, without a trailing " | Site Name" style suffix. */
export function titleFromHTML(html) {
  const m = String(html).match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  if (!m) return null;
  const t = tidy(decodeEntities(m[1].replace(/<[^>]*>/g, ''))).replace(/\n/g, ' ');
  let best = t;
  for (const sep of [' | ', ' – ', ' — ', ' - ', ' :: ', ' · ']) best = best.split(sep)[0];
  best = best.trim();
  if (!best || [...best].length > 80) return t ? [...t].slice(0, 80).join('') : null;
  return best;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The `content` of <meta name|property="…">, entity-decoded. */
export function metaContent(key, html) {
  const keyRe = new RegExp(`(?:name|property)\\s*=\\s*["']${escapeRe(key)}["']`, 'i');
  for (const m of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!keyRe.test(tag)) continue;
    const c = tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i);
    if (c) {
      const decoded = tidy(decodeEntities(c[1]));
      return decoded || null;
    }
  }
  return null;
}

// MARK: Entities

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  minus: '−', ndash: '–', mdash: '—', hyphen: '‐', dash: '‐',
  plus: '+', plusmn: '±', equals: '=', colon: ':', comma: ',', period: '.',
  sol: '/', num: '#', percnt: '%', lpar: '(', rpar: ')', excl: '!', quest: '?',
  hellip: '…', lsquo: '‘', rsquo: '’', sbquo: '‚',
  ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»',
  prime: '′', Prime: '″', deg: '°', times: '×', divide: '÷',
  frac12: '½', half: '½', frac14: '¼', frac34: '¾',
  frac13: '⅓', frac23: '⅔',
  middot: '·', bull: '•', copy: '©', reg: '®', trade: '™',
  ensp: ' ', emsp: ' ', thinsp: ' ', zwj: '', zwnj: '', shy: '', lrm: '', rlm: '',
  eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à',
  ouml: 'ö', uuml: 'ü', auml: 'ä', szlig: 'ß', ccedil: 'ç',
};

/** Decodes named and numeric entities in one pass, so "&amp;lt;" becomes "&lt;". */
export function decodeEntities(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (whole, body) => {
    const d = decodeEntity(body);
    return d === null ? whole : d;
  });
}

function decodeEntity(body) {
  let code = null;
  if (body.startsWith('#x') || body.startsWith('#X')) code = parseInt(body.slice(2), 16);
  else if (body.startsWith('#')) code = parseInt(body.slice(1), 10);
  else {
    if (Object.hasOwn(NAMED, body)) return NAMED[body];
    const lower = body.toLowerCase();
    return Object.hasOwn(NAMED, lower) ? NAMED[lower] : null;
  }
  // Valid Unicode scalar: not 0, not a surrogate, not past U+10FFFF.
  if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
  return String.fromCodePoint(code);
}

// MARK: Finding the recipe

const NOT_SCORED = new Set(['name', 'iso', 'exposure', 'wbShift']);

function makeBlock(name, lines, fields) {
  let score = 0;
  for (const f of fields) if (!NOT_SCORED.has(f)) score++;
  return { name, lines, fields, score, text: lines.join('\n') };
}

const without = (set, drop) => new Set([...set].filter((x) => !drop.includes(x)));
const disjoint = (a, b) => { for (const x of a) if (b.has(x)) return false; return true; };

/**
 * Every recipe-like run of lines, in page order. A run ends after more than
 * `maxGap` non-setting lines in a row, or when a setting repeats (the next recipe).
 */
export function recipeBlocks(text, maxGap = 2) {
  const lines = logicalLines(text);
  const fieldsPerLine = lines.map((line) => {
    const isToneCurve = normalize(line).startsWith('tone curve');
    if (matchLabel(line) === null && !isToneCurve) return new Set();
    return without(parse(line).recognized, ['name']);
  });

  const blocks = [];
  let run = null;
  let gap = 0;
  let previousEnd = -1;

  const close = () => {
    if (!run) return;
    const name = heading(run.start, previousEnd, lines, fieldsPerLine);
    blocks.push(makeBlock(name, lines.slice(run.start, run.end + 1), run.fields));
    previousEnd = run.end;
    run = null;
  };

  fieldsPerLine.forEach((fields, i) => {
    if (fields.size === 0) {
      if (run) {
        gap += 1;
        if (gap > maxGap) close();
      }
      return;
    }
    if (run && disjoint(without(run.fields, ['wbShift']), without(fields, ['wbShift']))) {
      run.end = i;
      for (const f of fields) run.fields.add(f);
    } else {
      close();
      run = { start: i, end: i, fields: new Set(fields) };
    }
    gap = 0;
  });
  close();
  return blocks;
}

/** The block with the most recognized camera settings (the first one wins a tie). */
export function bestRecipeBlock(text) {
  let best = null;
  for (const b of recipeBlocks(text)) {
    if (b.score > 0 && b.score > (best ? best.score : 0)) best = b;
  }
  return best;
}

/** Parses the most recipe-like block of `text`, or null when it holds no settings. */
export function parseRecipeFromText(text, defaultName = 'Imported Recipe') {
  const block = bestRecipeBlock(text);
  if (!block) return null;
  return parse(block.text, block.name ?? defaultName);
}

/**
 * Parses the most recipe-like block of a web page: its visible text, or failing
 * that its description meta tags. Falls back to the page title for the name.
 */
export function parseRecipeFromHTML(html, defaultName = null) {
  const fallbackName = defaultName ?? titleFromHTML(html) ?? 'Imported Recipe';
  const candidates = [textFromHTML(html)];
  for (const key of ['og:description', 'description', 'twitter:description']) {
    const c = metaContent(key, html);
    if (c) candidates.push(c);
  }
  let best = null;
  for (const c of candidates) {
    const b = bestRecipeBlock(c);
    if (b && b.score > (best ? best.score : 0)) best = b;
  }
  if (!best) return null;
  return parse(best.text, best.name ?? fallbackName);
}

/**
 * Pasted text (Live Text from a screenshot, or a copied page). With one recipe
 * in it, parse every line so the review can list the lines that were skipped;
 * name it after the heading the extractor finds above the settings. With
 * several recipes, take the most complete one, like parseRecipeFromText.
 */
export function parsePastedText(text, defaultName = 'Imported Recipe') {
  const scored = recipeBlocks(text).filter((b) => b.score > 0);
  if (scored.length > 1) return parseRecipeFromText(text, defaultName);
  const full = parse(text, defaultName);
  const heading = scored[0]?.name;
  if (heading && heading !== full.recipe.name) {
    if (full.recognized.has('name')) full.unrecognizedLines.unshift(full.recipe.name);
    full.recipe.name = heading;
    full.unrecognizedLines = full.unrecognizedLines.filter((l) => l.trim() !== heading);
    full.recognized.add('name');
  }
  return full;
}

// MARK: Helpers

/** Trimmed, non-empty lines, with a bare "Label:" joined to the value on the next line. */
export function logicalLines(text) {
  const raw = String(text).replace(/\r/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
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

const GENERIC_HEADINGS = new Set([
  'recipe', 'the recipe', 'recipes', 'settings', 'the settings', 'recipe settings', 'camera settings',
  'film recipe', 'fujifilm recipe', 'fuji recipe', 'fujifilm', 'fuji', 'x-trans', 'x-trans iv', 'x-trans v',
  'compatible', 'compatibility', 'share', 'comments', 'menu', 'home',
]);

/**
 * Looks up to six lines above `start` (never into the previous block) for a short,
 * title-like line: not a sentence, not a setting, not a generic word like "Settings".
 */
export function heading(start, previousEnd, lines, fieldsPerLine) {
  const floor = Math.max(previousEnd + 1, start - 6);
  for (let i = start - 1; i >= floor; i--) {
    if (fieldsPerLine[i].size > 0) continue;
    const candidate = trimChars(lines[i], ' :–-—•*#|');
    const n = normalize(candidate);
    const len = [...n].length;
    if (len < 2 || len > 60 || !/\p{L}/u.test(n)) continue;
    if (GENERIC_HEADINGS.has(n)) continue;
    const last = candidate[candidate.length - 1];
    if (last && '.!?,;)'.includes(last)) continue;
    if (candidate.split(' ').filter(Boolean).length > 10) continue;
    return candidate;
  }
  return null;
}

export function tidy(s) {
  return String(s)
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line
      .replace(/[   　]/g, ' ')
      .replace(/[​‌‍﻿­]/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim())
    .filter(Boolean)
    .join('\n');
}

/** First http(s) URL in a piece of text, if any. */
export function findWebURL(text) {
  const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return null;
  try {
    const u = new URL(m[0].replace(/[).,;!?]+$/, ''));
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}
