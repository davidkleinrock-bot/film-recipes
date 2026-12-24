// Duplicate checks: a port of RecipeKit/Recipe+Duplicates.swift and the
// import de-duplication in App/Sources/Model/RecipeStore.swift.

import { clampRecipe, isMonochrome } from './model.js';

/**
 * True when both recipes would put the same settings into a custom slot.
 * Ignores identity and bookkeeping (id, name, notes, dates, favorite) and the
 * dial notes (ISO, exposure). Color is ignored for monochrome simulations and
 * WC/MG toning for color ones, because the camera ignores them there.
 */
export function hasSameSettings(x, y) {
  const a = clampRecipe(x), b = clampRecipe(y);
  const keys = ['filmSimulation', 'grain', 'colorChrome', 'colorChromeFXBlue', 'whiteBalance',
    'wbShiftRed', 'wbShiftBlue', 'dynamicRange', 'dRangePriority', 'highlight', 'shadow',
    'sharpness', 'noiseReduction', 'clarity'];
  for (const k of keys) if (a[k] !== b[k]) return false;
  if (isMonochrome(a.filmSimulation)) return a.monochromeWC === b.monochromeWC && a.monochromeMG === b.monochromeMG;
  return a.color === b.color;
}

const STORED_KEYS = ['filmSimulation', 'grain', 'colorChrome', 'colorChromeFXBlue', 'whiteBalance',
  'wbShiftRed', 'wbShiftBlue', 'dynamicRange', 'dRangePriority', 'highlight', 'shadow', 'color',
  'sharpness', 'noiseReduction', 'clarity', 'monochromeWC', 'monochromeMG'];

/**
 * RecipeStore.sameSettings: every stored field equal after clamping, ignoring
 * name, notes, dial notes, dates and favorite. Used when importing a file.
 */
export function sameStoredSettings(x, y) {
  const a = clampRecipe(x), b = clampRecipe(y);
  return STORED_KEYS.every((k) => a[k] === b[k]);
}

/** The first library recipe with the same slot settings as `recipe` (not itself). */
export function findDuplicate(recipe, library) {
  return library.find((r) => r.id !== recipe.id && hasSameSettings(r, recipe)) || null;
}
