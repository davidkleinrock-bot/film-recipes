// The .filmrecipes file format, compatible with the native app's
// RecipeStore.RecipeFile: {"format":"filmrecipes","version":1,"exported":…,"recipes":[…]}.
//
// Swift encodes each Recipe with synthesized Codable, so:
//   - every field is present (Swift's decoder requires them all),
//   - UUIDs are upper-case strings,
//   - dates are ISO-8601 without fractional seconds,
//   - WhiteBalance (an enum with an associated value) is {"auto":{}} or {"kelvin":{"_0":5600}}.

import {
  newRecipe, clampRecipe, isoNow, newId, isValid, nearestKelvin, isKelvin,
} from './model.js';
import { sameStoredSettings } from './duplicates.js';

export const FILE_EXTENSION = '.filmrecipes';

const INT_FIELDS = ['wbShiftRed', 'wbShiftBlue', 'color', 'sharpness', 'noiseReduction', 'clarity',
  'monochromeWC', 'monochromeMG'];

function swiftDate(value) {
  const d = new Date(value);
  return isoNow(Number.isNaN(d.getTime()) ? new Date() : d);
}

/** In-memory recipe → the JSON object Swift's JSONDecoder expects. */
export function toSwiftRecipe(recipe) {
  const r = clampRecipe(recipe);
  const wb = isKelvin(r.whiteBalance) ? { kelvin: { _0: r.whiteBalance } } : { [r.whiteBalance]: {} };
  const out = {
    id: String(r.id).toUpperCase(),
    name: String(r.name ?? ''),
    notes: String(r.notes ?? ''),
    filmSimulation: r.filmSimulation,
    grain: r.grain,
    colorChrome: r.colorChrome,
    colorChromeFXBlue: r.colorChromeFXBlue,
    whiteBalance: wb,
    wbShiftRed: r.wbShiftRed,
    wbShiftBlue: r.wbShiftBlue,
    dynamicRange: r.dynamicRange,
    dRangePriority: r.dRangePriority,
    highlight: r.highlight,
    shadow: r.shadow,
    color: r.color,
    sharpness: r.sharpness,
    noiseReduction: r.noiseReduction,
    clarity: r.clarity,
    monochromeWC: r.monochromeWC,
    monochromeMG: r.monochromeMG,
    isoNote: String(r.isoNote ?? ''),
    exposureNote: String(r.exposureNote ?? ''),
    createdAt: swiftDate(r.createdAt),
    isFavorite: !!r.isFavorite,
  };
  for (const k of INT_FIELDS) out[k] = Math.trunc(out[k]);
  if (r.sourceURL) out.sourceURL = r.sourceURL; // extra key; the native app ignores it
  return out;
}

function whiteBalanceFromJSON(wb) {
  if (typeof wb === 'number') return nearestKelvin(wb);
  if (typeof wb === 'string') return isValid.wbPreset(wb) ? wb : 'auto';
  if (wb && typeof wb === 'object') {
    if (wb.kelvin !== undefined) {
      const k = typeof wb.kelvin === 'object' ? wb.kelvin._0 : wb.kelvin;
      const n = Number(k);
      return Number.isFinite(n) ? nearestKelvin(n) : 5600;
    }
    const key = Object.keys(wb)[0];
    if (key && isValid.wbPreset(key)) return key;
  }
  return 'auto';
}

const pick = (v, ok, fallback) => (typeof v === 'string' && ok(v) ? v : fallback);

/** A JSON object from either app → an in-memory recipe (tolerant: fills defaults). */
export function fromSwiftRecipe(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Not a recipe');
  const d = newRecipe();
  const r = {
    ...d,
    id: typeof obj.id === 'string' && obj.id ? obj.id.toUpperCase() : newId(),
    name: typeof obj.name === 'string' ? obj.name : d.name,
    notes: typeof obj.notes === 'string' ? obj.notes : '',
    filmSimulation: pick(obj.filmSimulation, isValid.sim, d.filmSimulation),
    grain: pick(obj.grain, isValid.grain, d.grain),
    colorChrome: pick(obj.colorChrome, isValid.effect, d.colorChrome),
    colorChromeFXBlue: pick(obj.colorChromeFXBlue, isValid.effect, d.colorChromeFXBlue),
    whiteBalance: whiteBalanceFromJSON(obj.whiteBalance),
    dynamicRange: pick(obj.dynamicRange, isValid.dr, d.dynamicRange),
    dRangePriority: pick(obj.dRangePriority, isValid.drp, d.dRangePriority),
    isoNote: typeof obj.isoNote === 'string' ? obj.isoNote : '',
    exposureNote: typeof obj.exposureNote === 'string' ? obj.exposureNote : '',
    isFavorite: obj.isFavorite === true,
  };
  for (const k of ['wbShiftRed', 'wbShiftBlue', 'highlight', 'shadow', ...INT_FIELDS]) {
    const n = Number(obj[k]);
    r[k] = Number.isFinite(n) ? n : 0;
  }
  if (typeof obj.sourceURL === 'string' && /^https?:\/\//i.test(obj.sourceURL)) r.sourceURL = obj.sourceURL;
  // Swift's .iso8601 dates are strings; its default strategy is seconds since 2001-01-01.
  if (typeof obj.createdAt === 'string' && !Number.isNaN(new Date(obj.createdAt).getTime())) {
    r.createdAt = isoNow(new Date(obj.createdAt));
  } else if (typeof obj.createdAt === 'number') {
    r.createdAt = isoNow(new Date((obj.createdAt + 978307200) * 1000));
  }
  return clampRecipe(r);
}

/** The whole file as pretty-printed JSON with sorted keys, like the native export. */
export function exportFile(recipes, exported = new Date()) {
  const file = {
    exported: isoNow(exported),
    format: 'filmrecipes',
    recipes: recipes.map(toSwiftRecipe),
    version: 1,
  };
  return JSON.stringify(sortKeys(file), null, 2);
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  }
  return v;
}

/** Reads a .filmrecipes file (or a plain JSON array of recipes). Throws on bad input. */
export function readFile(text) {
  let json;
  try {
    json = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    throw new Error('That file isn’t valid JSON.');
  }
  let list;
  if (Array.isArray(json)) list = json;
  else if (json && typeof json === 'object' && Array.isArray(json.recipes)) {
    if (json.format && json.format !== 'filmrecipes') throw new Error('That isn’t a Film Recipes file.');
    if (typeof json.version === 'number' && json.version > 1) {
      throw new Error('That file was made by a newer version of Film Recipes.');
    }
    list = json.recipes;
  } else {
    throw new Error('That isn’t a Film Recipes file.');
  }
  return list.map(fromSwiftRecipe);
}

/**
 * Merge imported recipes into a library, like RecipeStore.importFile: skip any
 * with the same id or the same stored settings; added ones get a fresh date
 * and go to the top. Returns { recipes, added, skipped }.
 */
export function mergeImport(library, incoming, now = new Date()) {
  const recipes = [...library];
  let added = 0, skipped = 0;
  for (const r of incoming) {
    if (recipes.some((x) => x.id === r.id || sameStoredSettings(x, r))) {
      skipped++;
      continue;
    }
    recipes.unshift({ ...r, createdAt: isoNow(now) });
    added++;
  }
  return { recipes, added, skipped };
}
