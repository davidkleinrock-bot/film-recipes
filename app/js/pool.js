// The photo pool for My Taste. It ships inside the app next to the photos
// (App/BuiltIn/taste.json), because the photos aren't ours to publish.

const data = await fetch('/builtin/taste.json').then((r) => r.json());

export const THEMES = data.themes;
export const OPENERS = data.openers;
/** Measured from the pixels, against the whole library: [warm, colorful, contrasty, bright]. */
export const LOOKS = data.looks;

/** The average look of a recipe's photos, or null. */
export function recipeLook(photos) {
  const list = (photos || []).map((p) => LOOKS[p]).filter(Boolean);
  if (!list.length) return null;
  return [0, 1, 2, 3].map((i) => list.reduce((s, l) => s + l[i], 0) / list.length);
}
