// Sanity checks for the approximate "Preview on a Photo" renderer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLUT, renderPixels, lookParameters, transform, LUT_SIZE } from '../js/look.js';
import { starterRecipes } from '../js/starters.js';
import { FILM_SIMS, newRecipe } from '../js/model.js';

test('every film simulation builds a finite LUT inside 0…1', () => {
  for (const s of FILM_SIMS) {
    const lut = buildLUT(newRecipe({ filmSimulation: s.id, dRangePriority: 'strong', color: 4 }), 9);
    assert.equal(lut.length, 9 ** 3 * 3);
    for (const v of lut) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, s.id);
  }
});

test('monochrome sims produce neutral greys (no toning)', () => {
  const p = lookParameters(newRecipe({ filmSimulation: 'acros' }));
  const [r, g, b] = transform(p, 0.8, 0.3, 0.2);
  assert.ok(Math.abs(r - g) < 1e-9 && Math.abs(g - b) < 1e-9);
});

test('a lower Kelvin setting renders cooler', () => {
  const lut = buildLUT(newRecipe({ whiteBalance: 3200 }), LUT_SIZE);
  const mid = ((16 * LUT_SIZE + 16) * LUT_SIZE + 16) * 3; // mid grey
  assert.ok(lut[mid + 2] > lut[mid], 'blue above red');
});

test('renderPixels keeps size and alpha for every starter', () => {
  const w = 40, h = 30;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < src.length; i += 4) { src[i] = i % 255; src[i + 1] = (i * 7) % 255; src[i + 2] = 128; src[i + 3] = 255; }
  for (const r of starterRecipes()) {
    const out = renderPixels(src, w, h, r);
    assert.equal(out.length, src.length);
    assert.equal(out[3], 255);
  }
});
