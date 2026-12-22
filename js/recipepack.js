// Recipe packs: a zip with recipes.json plus example photos. Two layouts:
//   recipes.json = [{ …recipe, photos: ["Folder/1.jpg", …] }]
//   recipes.json = { recipes: [{ …recipe, photoSet: "x" }] } with photos/x/01.webp …

import { fromSwiftRecipe } from './recipefile.js';
import { sameStoredSettings } from './duplicates.js';
import { isoNow } from './model.js';

const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const typeOf = (path) => TYPES[path.split('.').pop().toLowerCase()];

export async function isZip(blob) {
  const b = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
}

/** Minimal zip reader (stored and deflated entries). Returns Map(path → read()). */
export async function openZip(blob) {
  const bad = () => new Error('That zip file is damaged or incomplete.');
  const tailAt = Math.max(0, blob.size - 65557);
  const tail = new DataView(await blob.slice(tailAt).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  const size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
  const dir = new DataView(await blob.slice(at, at + size).arrayBuffer());
  const files = new Map();
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const method = dir.getUint16(p + 10, true), packed = dir.getUint32(p + 20, true);
    const nameLen = dir.getUint16(p + 28, true);
    const local = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLen));
    p += 46 + nameLen + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    files.set(name, async () => {
      const h = new DataView(await blob.slice(local, local + 30).arrayBuffer());
      if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad();
      const start = local + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const data = blob.slice(start, start + packed);
      if (method === 0) return data.arrayBuffer();
      if (method === 8) return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      throw bad();
    });
  }
  return files;
}

/** The same recipe gets the same id every time, so importing twice is harmless. */
export function packID(source, name) {
  const s = `${source}|${name}`;
  let hex = '';
  for (let seed = 0; seed < 4; seed++) {
    let h = 0x811c9dc5 ^ (seed * 0x9e3779b1);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
    hex += (h >>> 0).toString(16).padStart(8, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-A${hex.slice(17, 20)}-${hex.slice(20)}`.toUpperCase();
}

/** Reads the pack's recipes, each with `photos` (paths that exist in the zip). */
export async function readPack(files) {
  const read = files.get('recipes.json');
  if (!read) throw new Error('That zip has no recipes.json in it.');
  let json;
  try { json = JSON.parse(new TextDecoder().decode(await read())); } catch { throw new Error('The recipe list in that zip can’t be read.'); }
  const list = Array.isArray(json) ? json : json?.recipes;
  if (!Array.isArray(list)) throw new Error('That zip isn’t a recipe pack.');
  const sets = new Map();
  for (const path of [...files.keys()].sort()) {
    const m = /^photos\/([^/]+)\/([^/]+)$/.exec(path);
    if (!m || !typeOf(path) || /^00\./.test(m[2])) continue; // 00 is a thumbnail
    if (!sets.has(m[1])) sets.set(m[1], []);
    sets.get(m[1]).push(path);
  }
  return list.map((o) => {
    const r = fromSwiftRecipe(o);
    if (r.sourceURL) r.id = packID(r.sourceURL, r.name);
    const paths = Array.isArray(o.photos) ? o.photos : sets.get(String(o.photoSet)) || [];
    r.photos = paths.filter((p) => typeof p === 'string' && files.has(p) && typeOf(p));
    return r;
  });
}

/** Copies every photo the recipes use out of the zip, a batch at a time. */
export async function copyPhotos(files, recipes, save, onProgress = () => {}) {
  const paths = [...new Set(recipes.flatMap((r) => r.photos))];
  for (let i = 0; i < paths.length; i += 40) {
    const items = await Promise.all(paths.slice(i, i + 40).map(async (key) => ({ key, type: typeOf(key), bytes: await files.get(key)() })));
    await save(items);
    onProgress(Math.min(i + 40, paths.length), paths.length);
  }
  return paths.length;
}

/**
 * Adds pack recipes to the top of the library in pack order. A recipe already
 * there (same id, or same name and settings) keeps its edits and gets the photos.
 */
export function mergePack(library, incoming, now = new Date()) {
  const recipes = [...library];
  const fresh = [];
  let updated = 0;
  for (const r of incoming) {
    const i = recipes.findIndex((x) => x.id === r.id || (x.name === r.name && sameStoredSettings(x, r)));
    if (i < 0) { fresh.push({ ...r, createdAt: isoNow(now) }); continue; }
    recipes[i] = { ...recipes[i], photos: r.photos.length ? r.photos : recipes[i].photos, sourceURL: recipes[i].sourceURL || r.sourceURL };
    updated++;
  }
  return { recipes: [...fresh, ...recipes], added: fresh.length, updated };
}
