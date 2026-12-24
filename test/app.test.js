import test from 'node:test';
import assert from 'node:assert/strict';
import { build, current } from '../scripts/app-manifest.mjs';

test('the app manifest matches its files (run node scripts/app-manifest.mjs)', () => {
  const { web, ...rest } = current();
  assert.ok(web > 0);
  assert.deepEqual(rest, build());
});
