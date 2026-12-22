import test from 'node:test';
import assert from 'node:assert/strict';
import { isZip, openZip, readPack, copyPhotos, mergePack } from '../js/recipepack.js';
import { deflateRawSync } from 'node:zlib';

function zip(entries) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, data, deflate] of entries) {
    const n = Buffer.from(name), raw = Buffer.from(data), d = deflate ? deflateRawSync(raw) : raw;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return new Blob([...parts, cd, e]);
}
const recipe = (o) => ({ name: 'A', filmSimulation: 'velvia', whiteBalance: { auto: {} }, sourceURL: 'https://example.com/a', ...o });

test('reads a pack, keeps same-settings recipes, and re-imports without duplicates', async () => {
  const blob = zip([
    ['recipes.json', JSON.stringify([recipe({ photos: ['x/1.jpg', 'x/missing.jpg'] }), recipe({ name: 'B', photos: ['x/1.jpg'] })]), true],
    ['x/1.jpg', 'photo'],
  ]);
  assert.equal(await isZip(blob), true);
  const files = await openZip(blob);
  const list = await readPack(files);
  assert.deepEqual(list.map((r) => r.photos), [['x/1.jpg'], ['x/1.jpg']]);
  const saved = [];
  assert.equal(await copyPhotos(files, list, async (i) => saved.push(...i)), 1);
  assert.equal(new TextDecoder().decode(saved[0].bytes), 'photo');
  const one = mergePack([], list);
  assert.deepEqual(one.recipes.map((r) => r.name), ['A', 'B']);
  one.recipes[0].isFavorite = true;
  const two = mergePack(one.recipes, await readPack(files));
  assert.equal(two.added, 0);
  assert.equal(two.recipes.length, 2);
  assert.equal(two.recipes[0].isFavorite, true);
});

test('reads the photoSet layout and rejects other zips', async () => {
  const files = await openZip(zip([
    ['recipes.json', JSON.stringify({ recipes: [recipe({ photoSet: 's' })] })],
    ['photos/s/00.webp', 't'], ['photos/s/02.webp', 'b'], ['photos/s/01.webp', 'a'],
  ]));
  assert.deepEqual((await readPack(files))[0].photos, ['photos/s/01.webp', 'photos/s/02.webp']);
  await assert.rejects(async () => readPack(await openZip(zip([['a.txt', 'x']]))), /recipes\.json/);
});
