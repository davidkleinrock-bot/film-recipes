// Discovery: suggests recipes from like / nope swipes on example photos.
// The quick picks in picks.js are the main way to read taste.

import { isMonochrome } from './model.js';

/** Swipes needed before suggestions show. */
export const FIRST_ROUND = 24;

/** All black-and-white simulations count as one look. */
export const lookOf = (r) => (isMonochrome(r.filmSimulation) ? 'bw' : r.filmSimulation);

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

// How far apart two recipes look, from their settings.
const SCALE = { highlight: 2, shadow: 2, color: 2.6, clarity: 2.4, wbShiftRed: 4, wbShiftBlue: 4 };
function distance(a, b) {
  let d = lookOf(a) === lookOf(b) ? 0 : 1.2;
  for (const k in SCALE) d += 0.25 * ((a[k] - b[k]) / SCALE[k]) ** 2;
  return d;
}

/** Chance of a like, from the swipes on similar-looking recipes. */
export function likelihood(r, votes, base) {
  let w = 1, s = base;
  for (const v of votes) {
    const k = Math.exp(-distance(r, v.recipe));
    w += k; s += k * v.v;
  }
  return s / w;
}

/** Join saved swipes to recipes. Skips (v === null) and deleted recipes drop out. */
export function joinVotes(swipes, recipes) {
  const by = new Map(recipes.map((r) => [r.id, r]));
  return swipes.filter((s) => s.v !== null && by.has(s.id)).map((s) => ({ v: s.v, recipe: by.get(s.id) }));
}

const usable = (r) => r.photos?.length > 0 && r.dRangePriority === 'off';
const pick = (a) => a[Math.floor(Math.random() * a.length)];

/**
 * The next recipe to show. The first round covers every look evenly; after
 * that, two in three are close to what you like and the rest fill gaps.
 */
export function nextRecipe(recipes, swipes, queued = []) {
  const seen = new Set([...swipes.map((s) => s.id), ...queued.map((r) => r.id)]);
  const left = recipes.filter((r) => usable(r) && !seen.has(r.id));
  if (!left.length) return null;
  const votes = joinVotes(swipes, recipes);
  if (votes.length + queued.length >= FIRST_ROUND && Math.random() < 0.65) {
    const base = mean(votes.map((v) => v.v));
    const ranked = left.map((r) => ({ r, p: likelihood(r, votes, base) })).sort((a, b) => b.p - a.p);
    return pick(ranked.slice(0, 10)).r;
  }
  const count = new Map();
  for (const r of recipes) if (seen.has(r.id)) count.set(lookOf(r), (count.get(lookOf(r)) || 0) + 1);
  const looks = [...new Set(left.map(lookOf))];
  const fewest = Math.min(...looks.map((l) => count.get(l) || 0));
  const look = pick(looks.filter((l) => (count.get(l) || 0) === fewest));
  return pick(left.filter((r) => lookOf(r) === look));
}

/** What to suggest from the swipes, or null when there's too little to go on. */
export function readSwipes(swipes, recipes) {
  const votes = joinVotes(swipes, recipes);
  const liked = votes.filter((v) => v.v === 1).map((v) => v.recipe);
  if (votes.length < FIRST_ROUND || liked.length < 3) return null;
  const base = liked.length / votes.length;
  const seen = new Set(swipes.map((s) => s.id));
  const tryNext = recipes.filter((r) => usable(r) && !seen.has(r.id))
    .map((r) => ({ r, p: likelihood(r, votes, base) })).sort((a, b) => b.p - a.p).slice(0, 6).map((x) => x.r);
  return { total: votes.length, liked, tryNext };
}
