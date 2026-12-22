// Ported from RecipeDuplicateTests in RecipeTextExtractorTests.swift
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasSameSettings, findDuplicate } from '../js/duplicates.js';
import { newRecipe, newId, recipeCard } from '../js/model.js';
import { parse } from '../js/parser.js';

const base = () => newRecipe({
  name: 'A', notes: 'n', filmSimulation: 'classicChrome', grain: 'weakSmall', colorChrome: 'strong',
  colorChromeFXBlue: 'weak', whiteBalance: 5600, wbShiftRed: 2, wbShiftBlue: -4,
  dynamicRange: 'dr400', dRangePriority: 'off', highlight: -1, shadow: 0.5, color: 2,
  sharpness: -2, noiseReduction: -4, clarity: -3, isoNote: 'Auto', exposureNote: '+1/3',
});

test('ignores identity and notes', () => {
  const a = base();
  const b = { ...base(), id: newId(), name: 'Something Else', notes: 'different',
    createdAt: '1970-01-01T00:00:00Z', isFavorite: true, isoNote: 'ISO 400', exposureNote: '0' };
  assert.ok(hasSameSettings(a, b));
  assert.ok(hasSameSettings(b, a));
});

test('every setting counts', () => {
  const a = base();
  const changes = {
    filmSimulation: { filmSimulation: 'eterna' },
    grain: { grain: 'strongLarge' },
    colorChrome: { colorChrome: 'weak' },
    colorChromeFXBlue: { colorChromeFXBlue: 'off' },
    whiteBalance: { whiteBalance: 'daylight' },
    kelvin: { whiteBalance: 5000 },
    wbShiftRed: { wbShiftRed: 3 },
    wbShiftBlue: { wbShiftBlue: -3 },
    dynamicRange: { dynamicRange: 'dr200' },
    dRangePriority: { dRangePriority: 'weak' },
    highlight: { highlight: -0.5 },
    shadow: { shadow: 1 },
    color: { color: 1 },
    sharpness: { sharpness: 0 },
    noiseReduction: { noiseReduction: -2 },
    clarity: { clarity: 0 },
  };
  for (const [label, change] of Object.entries(changes)) {
    assert.ok(!hasSameSettings(a, { ...a, ...change }), `${label} should make recipes differ`);
  }
});

test('monochrome ignores color but not toning', () => {
  const a = { ...base(), filmSimulation: 'acrosR', monochromeWC: 2 };
  const b = { ...a, color: -3 };
  assert.ok(hasSameSettings(a, b), 'camera ignores Color for monochrome sims');
  b.monochromeMG = 4;
  assert.ok(!hasSameSettings(a, b));
  const c = { ...base(), monochromeWC: 5 };
  assert.ok(hasSameSettings(base(), c), 'toning is ignored for color sims');
});

test('compares clamped values', () => {
  assert.ok(hasSameSettings({ ...base(), whiteBalance: 5550 }, { ...base(), whiteBalance: 5600 }));
});

test('parsed card matches original', () => {
  const original = base();
  assert.ok(hasSameSettings(parse(recipeCard(original)).recipe, original));
});

test('findDuplicate skips the recipe itself', () => {
  const a = base();
  assert.equal(findDuplicate(a, [a]), null);
  const twin = { ...a, id: newId(), name: 'Twin' };
  assert.equal(findDuplicate(a, [a, twin]).name, 'Twin');
});
