// The seven original starter recipes (RecipeKit/StarterRecipes.swift).
// Fixed IDs keep them stable, so "Restore starters" never duplicates them and
// they match the native app's copies.

import { newRecipe } from './model.js';

const STARTER_DATE = '2025-01-01T00:00:00Z';

const defs = [
  {
    id: '6F1C2E1A-0001-4C1B-9A11-000000000001',
    name: 'Golden Hour Chrome',
    notes: 'Warm, punchy color for late-afternoon light.',
    filmSimulation: 'classicChrome', grain: 'weakSmall',
    colorChrome: 'strong', colorChromeFXBlue: 'weak',
    whiteBalance: 5600, wbShiftRed: 2, wbShiftBlue: -4,
    dynamicRange: 'dr400', highlight: -1, shadow: 0.5,
    color: 2, sharpness: -1, noiseReduction: -4, clarity: -2,
    isoNote: 'Auto, up to ISO 6400', exposureNote: '+1/3 to +2/3',
  },
  {
    id: '6F1C2E1A-0002-4C1B-9A11-000000000002',
    name: 'Street Negative',
    notes: 'Muted, contrasty everyday look.',
    filmSimulation: 'classicNeg', grain: 'weakLarge',
    colorChrome: 'strong', colorChromeFXBlue: 'off',
    whiteBalance: 'auto', wbShiftRed: 1, wbShiftBlue: -2,
    dynamicRange: 'dr200', highlight: 0, shadow: 1,
    color: -1, sharpness: -2, noiseReduction: -4, clarity: 0,
    isoNote: 'Auto, up to ISO 3200', exposureNote: '0 to +1/3',
  },
  {
    id: '6F1C2E1A-0003-4C1B-9A11-000000000003',
    name: 'Soft Pastel Day',
    notes: 'Bright, airy, low-contrast portraits.',
    filmSimulation: 'astia', grain: 'off',
    colorChrome: 'weak', colorChromeFXBlue: 'weak',
    whiteBalance: 'autoWhitePriority', wbShiftRed: 1, wbShiftBlue: -1,
    dynamicRange: 'dr400', highlight: -2, shadow: -1.5,
    color: 1, sharpness: -2, noiseReduction: -4, clarity: -3,
    isoNote: 'Auto, up to ISO 3200', exposureNote: '+2/3 to +1',
  },
  {
    id: '6F1C2E1A-0004-4C1B-9A11-000000000004',
    name: 'Teal Night Cinema',
    notes: 'Cool, filmic look for city lights after dark.',
    filmSimulation: 'eterna', grain: 'strongSmall',
    colorChrome: 'off', colorChromeFXBlue: 'strong',
    whiteBalance: 3200, wbShiftRed: -1, wbShiftBlue: 2,
    dynamicRange: 'dr400', highlight: 1, shadow: 1,
    color: 3, sharpness: -1, noiseReduction: -2, clarity: 0,
    isoNote: 'Auto, up to ISO 12800', exposureNote: '-1/3',
  },
  {
    id: '6F1C2E1A-0005-4C1B-9A11-000000000005',
    name: 'Hard Light B&W',
    notes: 'Deep blacks with a red-filter sky.',
    filmSimulation: 'acrosR', grain: 'strongLarge',
    colorChrome: 'off', colorChromeFXBlue: 'off',
    whiteBalance: 'auto',
    dynamicRange: 'dr200', highlight: 2, shadow: 2,
    sharpness: 1, noiseReduction: -4, clarity: 2,
    monochromeWC: 2, monochromeMG: 0,
    isoNote: 'Auto, up to ISO 12800', exposureNote: '0',
  },
  {
    id: '6F1C2E1A-0006-4C1B-9A11-000000000006',
    name: 'Faded Summer Print',
    notes: 'Nostalgic amber tones like an old photo album.',
    filmSimulation: 'nostalgicNeg', grain: 'weakSmall',
    colorChrome: 'weak', colorChromeFXBlue: 'off',
    whiteBalance: 'daylight', wbShiftRed: 3, wbShiftBlue: -5,
    dynamicRange: 'auto', highlight: -1, shadow: -1,
    color: 0, sharpness: -2, noiseReduction: -4, clarity: -2,
    isoNote: 'Auto, up to ISO 6400', exposureNote: '+1/3 to +1',
  },
  {
    id: '6F1C2E1A-0007-4C1B-9A11-000000000007',
    name: 'Landscape Velvet',
    notes: 'Saturated greens and blues for scenery.',
    filmSimulation: 'velvia', grain: 'off',
    colorChrome: 'strong', colorChromeFXBlue: 'strong',
    whiteBalance: 'daylight', wbShiftRed: 0, wbShiftBlue: -1,
    dynamicRange: 'dr200', highlight: -0.5, shadow: 0.5,
    color: 0, sharpness: 0, noiseReduction: -2, clarity: 1,
    isoNote: 'Base ISO 125–800', exposureNote: '-1/3 to 0',
  },
];

/** Fresh copies of the starter recipes (safe to mutate). */
export function starterRecipes() {
  return defs.map((d) => newRecipe({ createdAt: STARTER_DATE, ...d }));
}

export const STARTER_IDS = defs.map((d) => d.id);
