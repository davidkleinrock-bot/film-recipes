import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settingSteps, checklist } from '../js/guided.js';
import { starterRecipes } from '../js/starters.js';
import { cameraName } from '../js/model.js';

const [golden, , , , hardLight] = starterRecipes();

test('color recipe steps follow the camera menu order', () => {
  assert.deepEqual(settingSteps(golden).map((s) => s.id),
    ['sim', 'grain', 'cce', 'ccb', 'wb', 'drp', 'dr', 'tone', 'color', 'sharp', 'nr', 'clarity']);
  const wb = settingSteps(golden).find((s) => s.id === 'wb');
  assert.equal(wb.value, '5600K · shift R +2 B −4');
});

test('B&W recipes show toning, hide color-only settings', () => {
  const ids = settingSteps(hardLight).map((s) => s.id);
  assert.deepEqual(ids, ['sim', 'mono', 'grain', 'wb', 'drp', 'dr', 'tone', 'sharp', 'nr', 'clarity']);
});

test('D-Range Priority hides DR and tone curve', () => {
  const ids = settingSteps({ ...golden, dRangePriority: 'strong' }).map((s) => s.id);
  assert.ok(!ids.includes('dr') && !ids.includes('tone'));
});

test('C slot checklist opens the bank and names it', () => {
  const c = checklist(golden, 'C3');
  assert.equal(c.steps[0].id, 'open');
  assert.match(c.steps[0].value, /C3/);
  assert.equal(c.steps.at(-1).value, cameraName(golden.name));
  assert.match(c.outro, /press Q, choose C3/);
});

test('FS slot checklist turns the dial and checks FS RECIPE', () => {
  const c = checklist(golden, 'FS2');
  assert.deepEqual(c.steps.slice(0, 2).map((s) => s.id), ['dial', 'fsrecipe']);
  assert.match(c.intro, /FS RECIPE is ON/);
});

test('camera names are ASCII and at most 14 characters', () => {
  assert.equal(cameraName('Golden Hour Chrome'), 'Golden Hour Ch');
  assert.equal(cameraName('Café  Noir ✓'), 'Caf Noir');
  assert.equal(cameraName('✓✓'), 'RECIPE');
});
