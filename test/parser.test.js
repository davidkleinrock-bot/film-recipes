// Ported from RecipeKit/Tests/RecipeKitTests/RecipeParserTests.swift
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, filmSimulationFrom, normalize } from '../js/parser.js';
import { recipeCard, isMonochrome } from '../js/model.js';
import { starterRecipes } from '../js/starters.js';
import { exportFile, readFile } from '../js/recipefile.js';

test('typical recipe card', () => {
  const text = `Kodachrome Vibes
Film Simulation: Classic Chrome
Grain Effect: Weak, Small
Color Chrome Effect: Strong
Color Chrome FX Blue: Weak
White Balance: 5500K, +2 Red & −4 Blue
Dynamic Range: DR400
Highlight: −1
Shadow: +0.5
Color: +2
Sharpness: −2
High ISO NR: −4
Clarity: −3
ISO: Auto, up to ISO 6400
Exposure Compensation: +1/3 to +2/3 (typically)`;
  const result = parse(text);
  const r = result.recipe;
  assert.equal(r.name, 'Kodachrome Vibes');
  assert.equal(r.filmSimulation, 'classicChrome');
  assert.equal(r.grain, 'weakSmall');
  assert.equal(r.colorChrome, 'strong');
  assert.equal(r.colorChromeFXBlue, 'weak');
  assert.equal(r.whiteBalance, 5600);
  assert.equal(r.wbShiftRed, 2);
  assert.equal(r.wbShiftBlue, -4);
  assert.equal(r.dynamicRange, 'dr400');
  assert.equal(r.highlight, -1);
  assert.equal(r.shadow, 0.5);
  assert.equal(r.color, 2);
  assert.equal(r.sharpness, -2);
  assert.equal(r.noiseReduction, -4);
  assert.equal(r.clarity, -3);
  assert.equal(r.isoNote, 'Auto, up to ISO 6400');
  assert.equal(r.exposureNote, '+1/3 to +2/3 (typically)');
  assert.ok(result.recognized.has('wbShift'));
  assert.deepEqual(result.unrecognizedLines, []);
});

test('OCR split lines and noise', () => {
  const text = `Film Simulation:
Nostalgic Neg.
Grain Effect:
Strong, Large
White Balance:
Auto, +3 Red & -5 Blue
Highlight: +O.5
Shadow: –1.5
D-Range Priority: Off`;
  const r = parse(text).recipe;
  assert.equal(r.filmSimulation, 'nostalgicNeg');
  assert.equal(r.grain, 'strongLarge');
  assert.equal(r.whiteBalance, 'auto');
  assert.equal(r.wbShiftRed, 3);
  assert.equal(r.wbShiftBlue, -5);
  assert.equal(r.highlight, 0.5);
  assert.equal(r.shadow, -1.5);
  assert.equal(r.dRangePriority, 'off');
});

test('monochrome and tone curve', () => {
  const text = `Film Simulation: Acros+R
Tone Curve: H+1 S+2
Monochromatic Color: WC +3 & MG -2
Clarity: +2`;
  const r = parse(text).recipe;
  assert.equal(r.filmSimulation, 'acrosR');
  assert.equal(r.highlight, 1);
  assert.equal(r.shadow, 2);
  assert.equal(r.monochromeWC, 3);
  assert.equal(r.monochromeMG, -2);
  assert.equal(r.clarity, 2);
});

test('film simulation variants', () => {
  const cases = [
    ['Pro Neg. Hi', 'proNegHi'], ['PRO Neg. Std', 'proNegStd'],
    ['Classic Negative', 'classicNeg'], ['Eterna Bleach Bypass', 'eternaBleachBypass'],
    ['Eterna', 'eterna'], ['Reala Ace', 'realaAce'], ['Velvia', 'velvia'],
    ['Provia/Standard', 'provia'], ['Astia/Soft', 'astia'],
    ['Monochrome+Ye', 'monochromeYe'], ['Acros', 'acros'], ['Sepia', 'sepia'],
  ];
  for (const [text, expected] of cases) {
    assert.equal(filmSimulationFrom(normalize(text)), expected, text);
  }
});

test('values are clamped', () => {
  const r = parse('Film Simulation: Provia\nHighlight: +7\nColor: -9\nClarity: 12').recipe;
  assert.equal(r.highlight, 4);
  assert.equal(r.color, -4);
  assert.equal(r.clarity, 5);
});

test('round trip through recipe card', () => {
  for (const original of starterRecipes()) {
    const parsed = parse(recipeCard(original)).recipe;
    const n = original.name;
    assert.equal(parsed.name, original.name);
    for (const k of ['filmSimulation', 'grain', 'colorChrome', 'colorChromeFXBlue', 'whiteBalance',
      'wbShiftRed', 'wbShiftBlue', 'dynamicRange', 'highlight', 'shadow', 'sharpness',
      'noiseReduction', 'clarity', 'isoNote', 'exposureNote']) {
      assert.equal(parsed[k], original[k], `${n}: ${k}`);
    }
    if (isMonochrome(original.filmSimulation)) {
      assert.equal(parsed.monochromeWC, original.monochromeWC, n);
      assert.equal(parsed.monochromeMG, original.monochromeMG, n);
    } else {
      assert.equal(parsed.color, original.color, n);
    }
  }
});

test('codable round trip (file export → import)', () => {
  const starters = starterRecipes();
  const back = readFile(exportFile(starters));
  assert.deepEqual(back, starters);
});

// Extra cases beyond the Swift suite, for the web app's paste box.

test('unrecognized lines are kept, in order, for the review screen', () => {
  const res = parse('My Look\nFilm Simulation: Velvia\nShot on a rainy day\nColor: +1\nwww.example.com');
  assert.equal(res.recipe.name, 'My Look');
  assert.deepEqual(res.unrecognizedLines, ['Shot on a rainy day', 'www.example.com']);
  assert.deepEqual([...res.recognized].sort(), ['color', 'filmSimulation', 'name']);
});

test('default name when the first line is a setting', () => {
  const res = parse('Film Simulation: Velvia', 'Imported Recipe 2');
  assert.equal(res.recipe.name, 'Imported Recipe 2');
  assert.ok(!res.recognized.has('name'));
});

test('white balance on the next line even when it looks like a label', () => {
  const r = parse('White Balance:\nAuto White Priority, R: +1, B: -2').recipe;
  assert.equal(r.whiteBalance, 'autoWhitePriority');
  assert.equal(r.wbShiftRed, 1);
  assert.equal(r.wbShiftBlue, -2);
});

test('separate WB shift line and kelvin rounding', () => {
  const r = parse('White Balance: 6500K\nWB Shift: Red +4, Blue -6').recipe;
  assert.equal(r.whiteBalance, 6300);
  assert.equal(r.wbShiftRed, 4);
  assert.equal(r.wbShiftBlue, -6);
});

test('half values round away from zero like Swift', () => {
  const r = parse('Film Simulation: Provia\nColor: -2.5\nSharpness: 1.5\nHighlight: -1.25').recipe;
  assert.equal(r.color, -3);
  assert.equal(r.sharpness, 2);
  assert.equal(r.highlight, -1.5);
});

test('empty input gives a default recipe and no recognized fields', () => {
  const res = parse('   \n\n');
  assert.equal(res.recognized.size, 0);
  assert.equal(res.recipe.filmSimulation, 'provia');
});
