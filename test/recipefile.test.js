// Import/export round trip and compatibility with the native app's .filmrecipes files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportFile, readFile, mergeImport, toSwiftRecipe, fromSwiftRecipe } from '../js/recipefile.js';
import { starterRecipes } from '../js/starters.js';
import { newRecipe } from '../js/model.js';

test('export has the native RecipeFile shape', () => {
  const json = JSON.parse(exportFile(starterRecipes(), new Date('2026-12-21T10:20:30.456Z')));
  assert.equal(json.format, 'filmrecipes');
  assert.equal(json.version, 1);
  assert.equal(json.exported, '2026-12-21T10:20:30Z', 'no fractional seconds (Swift .iso8601)');
  assert.equal(json.recipes.length, 7);
  const r = json.recipes[0];
  assert.deepEqual(Object.keys(r).sort(), [
    'clarity', 'color', 'colorChrome', 'colorChromeFXBlue', 'createdAt', 'dRangePriority', 'dynamicRange',
    'exposureNote', 'filmSimulation', 'grain', 'highlight', 'id', 'isFavorite', 'isoNote', 'monochromeMG',
    'monochromeWC', 'name', 'noiseReduction', 'notes', 'shadow', 'sharpness', 'wbShiftBlue', 'wbShiftRed',
    'whiteBalance',
  ]);
  assert.deepEqual(r.whiteBalance, { kelvin: { _0: 5600 } });
  assert.deepEqual(json.recipes[1].whiteBalance, { auto: {} });
  assert.equal(r.id, '6F1C2E1A-0001-4C1B-9A11-000000000001');
});

test('round trip keeps every field', () => {
  const lib = starterRecipes();
  lib[2].isFavorite = true;
  lib[3].notes = 'Line one\nLine "two" — with unicode ✓';
  assert.deepEqual(readFile(exportFile(lib)), lib);
});

test('reads a file written by the native app (Swift Codable JSON)', () => {
  const swiftJSON = `{
  "exported" : "2026-11-02T08:15:00Z",
  "format" : "filmrecipes",
  "recipes" : [
    {
      "clarity" : -2, "color" : 1, "colorChrome" : "weak", "colorChromeFXBlue" : "off",
      "createdAt" : "2026-10-30T19:00:00Z", "dRangePriority" : "off", "dynamicRange" : "dr200",
      "exposureNote" : "+1\\/3", "filmSimulation" : "realaAce", "grain" : "weakLarge",
      "highlight" : -1.5, "id" : "0B7E9C2A-1111-4C1B-9A11-ABCDEFABCDEF", "isFavorite" : true,
      "isoNote" : "Auto", "monochromeMG" : 0, "monochromeWC" : 0, "name" : "Swift Made",
      "noiseReduction" : -4, "notes" : "", "shadow" : 0.5, "sharpness" : -1,
      "wbShiftBlue" : -3, "wbShiftRed" : 2,
      "whiteBalance" : { "autoAmbiencePriority" : { } }
    }
  ],
  "version" : 1
}`;
  const [r] = readFile(swiftJSON);
  assert.equal(r.name, 'Swift Made');
  assert.equal(r.whiteBalance, 'autoAmbiencePriority');
  assert.equal(r.highlight, -1.5);
  assert.equal(r.exposureNote, '+1/3');
  assert.equal(r.isFavorite, true);
  assert.equal(r.createdAt, '2026-10-30T19:00:00Z');
  // And it goes back out in the same shape.
  assert.deepEqual(toSwiftRecipe(r).whiteBalance, { autoAmbiencePriority: {} });
});

test('reads a plain JSON array and fills missing fields', () => {
  const [r] = readFile('[{"name":"Sparse","filmSimulation":"acros","whiteBalance":{"kelvin":{"_0":5550}}}]');
  assert.equal(r.name, 'Sparse');
  assert.equal(r.filmSimulation, 'acros');
  assert.equal(r.whiteBalance, 5600);
  assert.equal(r.grain, 'off');
  assert.match(r.id, /^[0-9A-F-]{36}$/);
});

test('rejects files that are not recipes', () => {
  assert.throws(() => readFile('not json'), /valid JSON/);
  assert.throws(() => readFile('{"hello":1}'), /Film Recipes file/);
  assert.throws(() => readFile('{"format":"other","recipes":[]}'), /Film Recipes file/);
  assert.throws(() => readFile('{"format":"filmrecipes","version":2,"recipes":[]}'), /newer version/);
});

test('import skips same id and same settings, adds the rest on top', () => {
  const lib = starterRecipes();
  const sameSettings = { ...lib[0], id: 'AAAAAAAA-0000-4000-8000-000000000000', name: 'Renamed copy' };
  const fresh = newRecipe({ name: 'Brand New', filmSimulation: 'sepia', clarity: 4 });
  const incoming = readFile(exportFile([lib[1], sameSettings, fresh]));
  const out = mergeImport(lib, incoming, new Date('2026-12-21T00:00:00Z'));
  assert.equal(out.added, 1);
  assert.equal(out.skipped, 2);
  assert.equal(out.recipes.length, 8);
  assert.equal(out.recipes[0].name, 'Brand New');
  assert.equal(out.recipes[0].createdAt, '2026-12-21T00:00:00Z');
});

test('fromSwiftRecipe clamps out-of-range values', () => {
  const r = fromSwiftRecipe({ name: 'x', highlight: 9, color: -12, wbShiftRed: 20, filmSimulation: 'bogus' });
  assert.equal(r.highlight, 4);
  assert.equal(r.color, -4);
  assert.equal(r.wbShiftRed, 9);
  assert.equal(r.filmSimulation, 'provia');
});
