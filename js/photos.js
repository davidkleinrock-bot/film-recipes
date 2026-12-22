// Example photos, kept in IndexedDB on this device only (localStorage is too
// small for them). Recipes hold a list of photo keys in `recipe.photos`.

let dbPromise = null;
function db() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('film-recipes-photos', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

/** Save [{ key, type, bytes }] in one transaction. */
export async function savePhotos(items) {
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction('photos', 'readwrite');
    const os = tx.objectStore('photos');
    for (const { key, type, bytes } of items) os.put({ type, bytes }, key);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('There isn’t enough space for the photos.'));
  });
  for (const { key } of items) {
    if (urls.has(key)) URL.revokeObjectURL(urls.get(key));
    urls.delete(key);
  }
}

const urls = new Map(); // key → object URL, so re-renders don't flicker
async function photoURL(key) {
  if (urls.has(key)) return urls.get(key);
  const d = await db();
  const hit = await new Promise((resolve, reject) => {
    const req = d.transaction('photos').objectStore('photos').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (!hit) return null;
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(new Blob([hit.bytes], { type: hit.type })));
  return urls.get(key);
}

export const cachedURL = (key) => urls.get(key) || '';

/** Fill in every <img data-photo="key"> as it comes near the screen. */
export function watchPhotos(root) {
  const near = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      near.unobserve(target);
      photoURL(target.dataset.photo).then((u) => { if (u) target.src = u; else target.remove(); }, () => target.remove());
    }
  }, { rootMargin: '600px' });
  new MutationObserver((changes) => {
    for (const c of changes) {
      for (const n of c.addedNodes) {
        if (n.nodeType === 1) n.querySelectorAll('img[data-photo]:not([src])').forEach((i) => near.observe(i));
      }
      for (const n of c.removedNodes) {
        if (n.nodeType === 1) n.querySelectorAll('img[data-photo]').forEach((i) => near.unobserve(i));
      }
    }
  }).observe(root, { childList: true, subtree: true });
}
