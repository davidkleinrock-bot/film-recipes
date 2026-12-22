// Ported from RecipeKit/Tests/RecipeKitTests/RecipeTextExtractorTests.swift
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  textFromHTML, decodeEntities, parseRecipeFromHTML, parseRecipeFromText, recipeBlocks, titleFromHTML, findWebURL,
} from '../js/extractor.js';

/** A made-up blog page: navigation, a script and a style that mention settings,
 *  prose, a short partial recipe, then a full one, then a comment section. */
const blogPage = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Two Recipes for Grey Afternoons | Sample Photo Notes</title>
  <meta property="og:description" content="Two invented film recipes for testing.">
  <style>.recipe li { color: #333; } /* Highlight: +4 */</style>
  <script>
    window.cfg = { text: "Film Simulation: Velvia\\nGrain Effect: Strong, Large\\nHighlight: +4" };
  </script>
</head>
<body>
<nav><a href="/">Home</a> | <a href="/recipes">Recipes</a> | <a href="/about">About</a></nav>
<!-- Film Simulation: Acros (commented out) -->
<article>
  <h1>Two Recipes for Grey Afternoons</h1>
  <p>These were written during a rainy week. The film look leans muted,
     and color stays gentle &amp; soft.</p>
  <h2>Harbor Fog</h2>
  <p>Film Simulation: Classic Negative<br>Grain Effect: Weak, Small<br/>White Balance: 4800K, +1 Red &amp; &minus;3 Blue</p>
  <p>A short note between the two recipes.</p>
  <h2>Lantern Light</h2>
  <p>Made for tungsten-lit streets after dark.</p>
  <ul class="recipe">
    <li><strong>Film Simulation:</strong> Eterna</li>
    <li>Dynamic Range: DR400</li>
    <li>Highlight: &#8722;1</li>
    <li>Shadow: &ndash;0.5</li>
    <li>Color: &#43;2</li>
    <li>Sharpness: &minus;2</li>
    <li>High ISO NR: &#x2212;4</li>
    <li>Clarity: &minus;1</li>
    <li>Grain Effect: Strong, Large</li>
    <li>Color Chrome Effect: Strong</li>
    <li>White Balance: 3200K, +2 Red &amp; &minus;1 Blue</li>
    <li>ISO: Auto, up to ISO&nbsp;3200</li>
  </ul>
  <p>Try it at dusk. Let me know what you think!</p>
</article>
<section class="comments"><h3>Comments</h3><div>Great colors, thanks.</div></section>
<script>console.log("Shadow: +4");</script>
</body>
</html>`;

test('HTML to text strips scripts, styles and tags', () => {
  const text = textFromHTML(blogPage);
  assert.ok(!text.includes('Velvia'), 'script content must be dropped');
  assert.ok(!text.includes('+4'), 'style/script content must be dropped');
  assert.ok(!text.includes('Acros'), 'comments must be dropped');
  assert.ok(!text.includes('<'));
  assert.ok(!text.includes('Sample Photo Notes'), 'head content must be dropped');
  const lines = text.split('\n');
  assert.ok(lines.includes('Film Simulation: Classic Negative'));
  assert.ok(lines.includes('Grain Effect: Weak, Small'), '<br> and <br/> become line breaks');
  assert.ok(lines.includes('White Balance: 4800K, +1 Red & −3 Blue'));
  assert.ok(lines.includes('Film Simulation: Eterna'), 'inline tags are removed, </li> ends the line');
  assert.ok(lines.includes('Highlight: −1'));
  assert.ok(lines.includes('Shadow: –0.5'));
  assert.ok(lines.includes('High ISO NR: −4'));
  assert.ok(lines.includes('ISO: Auto, up to ISO 3200'), '&nbsp; becomes a plain space');
  assert.ok(lines.includes('Lantern Light'));
  assert.ok(lines.includes('These were written during a rainy week. The film look leans muted, and color stays gentle & soft.'),
    'source newlines inside a paragraph are just spaces');
});

test('entity decoding', () => {
  const decoded = decodeEntities(
    'a &amp; b &minus;1 &#8722;2 &#x2212;3 &ndash; &mdash; &lt;tag&gt; &quot;q&quot; &#39;s &amp;lt; &bogus; &#0; &frac12;');
  assert.equal(decoded, 'a & b −1 −2 −3 – — <tag> "q" \'s &lt; &bogus; &#0; ½');
});

test('picks densest recipe and nearest heading', () => {
  const result = parseRecipeFromHTML(blogPage);
  assert.ok(result);
  const r = result.recipe;
  assert.equal(r.name, 'Lantern Light', 'sentence between heading and list is skipped');
  assert.equal(r.filmSimulation, 'eterna');
  assert.equal(r.dynamicRange, 'dr400');
  assert.equal(r.highlight, -1);
  assert.equal(r.shadow, -0.5);
  assert.equal(r.color, 2);
  assert.equal(r.sharpness, -2);
  assert.equal(r.noiseReduction, -4);
  assert.equal(r.clarity, -1);
  assert.equal(r.grain, 'strongLarge');
  assert.equal(r.colorChrome, 'strong');
  assert.equal(r.whiteBalance, 3200);
  assert.equal(r.wbShiftRed, 2);
  assert.equal(r.wbShiftBlue, -1);
  assert.equal(r.isoNote, 'Auto, up to ISO 3200');
});

test('separates back-to-back recipes', () => {
  const blocks = recipeBlocks(textFromHTML(blogPage));
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].name, 'Harbor Fog');
  assert.equal(blocks[0].lines[0], 'Film Simulation: Classic Negative');
  assert.equal(blocks[0].score, 3);
  assert.equal(blocks[1].name, 'Lantern Light');
  assert.ok(blocks[1].score > 9);
});

test('recipes without a gap are split when a setting repeats', () => {
  const text = `First Light
Film Simulation: Provia
Highlight: +1
Second Light
Film Simulation: Acros + R
Highlight: -1
Shadow: +2`;
  const blocks = recipeBlocks(text);
  assert.deepEqual(blocks.map((b) => b.name), ['First Light', 'Second Light']);
  const best = parseRecipeFromText(text);
  assert.equal(best.recipe.name, 'Second Light');
  assert.equal(best.recipe.filmSimulation, 'acrosR');
  assert.equal(best.recipe.highlight, -1);
});

test('table layout and generic heading', () => {
  const html = `<html><head><title>Quiet Mornings - Notes</title></head><body>
<h3>Quiet Mornings</h3>
<h4>Settings</h4>
<table>
  <tr><th>Film Simulation</th><td>Nostalgic Neg.</td></tr>
  <tr><td>Grain Effect</td><td>Weak, Large</td></tr>
  <tr><td>White Balance</td><td>Daylight, -2 Red &amp; +1 Blue</td></tr>
  <tr><td>Dynamic Range</td><td>DR200</td></tr>
  <tr><td>Tone Curve</td><td>H &minus;0.5 S +1</td></tr>
</table>
</body></html>`;
  const r = parseRecipeFromHTML(html).recipe;
  assert.equal(r.name, 'Quiet Mornings');
  assert.equal(r.filmSimulation, 'nostalgicNeg');
  assert.equal(r.grain, 'weakLarge');
  assert.equal(r.whiteBalance, 'daylight');
  assert.equal(r.wbShiftRed, -2);
  assert.equal(r.wbShiftBlue, 1);
  assert.equal(r.dynamicRange, 'dr200');
  assert.equal(r.highlight, -0.5);
  assert.equal(r.shadow, 1);
});

test('title is the fallback name', () => {
  const html = `<html><head><title>Copper Dusk &ndash; A Sample Site</title></head><body>
<p>Film Simulation: Classic Chrome</p><p>Color Chrome Effect: Weak</p>
</body></html>`;
  assert.equal(titleFromHTML(html), 'Copper Dusk');
  const r = parseRecipeFromHTML(html).recipe;
  assert.equal(r.name, 'Copper Dusk');
  assert.equal(r.filmSimulation, 'classicChrome');
});

test('meta description fallback', () => {
  const html = `<html><head>
<meta property="og:description" content="Salt Air&#10;Film Simulation: Astia&#10;Grain Effect: Weak, Small&#10;Color: &#8722;1">
</head><body><p>Log in to see more.</p></body></html>`;
  const r = parseRecipeFromHTML(html).recipe;
  assert.equal(r.name, 'Salt Air');
  assert.equal(r.filmSimulation, 'astia');
  assert.equal(r.color, -1);
});

test('no recipe returns null', () => {
  const html = '<html><body><h1>Hello</h1><p>Nothing about cameras here. Color me surprised.</p></body></html>';
  assert.equal(parseRecipeFromHTML(html), null);
  assert.equal(parseRecipeFromText('Just a note.\nAnother line.'), null);
});

test('pasted page text with prose around the recipe', () => {
  const text = `Menu
Home
My favourite recipe
I love this one for city walks.
Film Simulation: Classic Chrome
Grain Effect: Weak, Small
Highlight: -1
Shadow: +1
Thanks for reading!`;
  const res = parseRecipeFromText(text);
  assert.equal(res.recipe.name, 'My favourite recipe');
  assert.equal(res.recipe.filmSimulation, 'classicChrome');
});

test('finds a web link in pasted text', () => {
  assert.equal(findWebURL('see https://example.com/recipe/1). thanks')?.href, 'https://example.com/recipe/1');
  assert.equal(findWebURL('Film Simulation: Velvia'), null);
});

import { parsePastedText } from '../js/extractor.js';

test('pasted Live Text keeps skipped lines and the name', () => {
  const res = parsePastedText(`Kodachrome Vibes
Shared by a friend — try it at sunset!
Film Simulation: Classic Chrome
Highlight: -1`);
  assert.equal(res.recipe.name, 'Kodachrome Vibes');
  assert.deepEqual(res.unrecognizedLines, ['Shared by a friend — try it at sunset!']);
});

test('pasted page text: heading above the settings wins, nav line kept as skipped', () => {
  const res = parsePastedText(`Menu
Harbor Fog
Film Simulation: Classic Negative
Grain Effect: Weak, Small`);
  assert.equal(res.recipe.name, 'Harbor Fog');
  assert.deepEqual(res.unrecognizedLines, ['Menu']);
});

test('pasted text with two recipes takes the fuller one', () => {
  const res = parsePastedText(`First Light
Film Simulation: Provia
Highlight: +1
Second Light
Film Simulation: Acros + R
Highlight: -1
Shadow: +2`);
  assert.equal(res.recipe.name, 'Second Light');
  assert.equal(res.recipe.filmSimulation, 'acrosR');
});
