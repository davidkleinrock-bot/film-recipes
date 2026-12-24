// My Taste: three real example photos of the same kind of scene, tap a
// favorite, then a second. It opens with ten fixed screens, then each new screen depends on
// what you've picked so far. Every screen is logged, and everything shown on
// the results page is worked out from that log. Pure functions only.

import { isMonochrome } from './model.js';
import { THEMES, OPENERS, LOOKS, recipeLook } from './pool.js';

export { OPENERS };

const AXES = [['warm', 'cool'], ['colorful', 'muted'], ['contrasty', 'soft'], ['bright', 'dark']];
const SIMS = ['provia', 'velvia', 'astia', 'classicChrome', 'realaAce', 'proNegHi', 'proNegStd', 'classicNeg', 'nostalgicNeg', 'eterna', 'eternaBleachBypass', 'bw'];
const lookOf = (r) => (isMonochrome(r.filmSimulation) ? 'bw' : r.filmSimulation);
const pick1 = (a) => a[Math.floor(Math.random() * a.length)];

const live = (log) => log.filter((e) => !e.removed);

/** Look up recipes by photo once per call; several recipes can share photos. */
function recipeIndex(recipes) {
  const by = new Map();
  for (const r of recipes) for (const p of r.photos || []) if (!by.has(p)) by.set(p, r);
  return by;
}

const features = (look, simId) => [...look, ...SIMS.map((s) => (s === simId ? 1 : 0))];

// MARK: - The model: what makes you pick one photo over the other two

const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

/** Cholesky factor of a small positive matrix. */
function cholesky(A) {
  const n = A.length, L = A.map((r) => r.map(() => 0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
    }
  }
  return L;
}
const forward = (L, b) => { const x = []; b.forEach((v, i) => { x[i] = (v - x.reduce((s, y, k) => s + L[i][k] * y, 0)) / L[i][i]; }); return x; };
const back = (L, b) => { const n = b.length, x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; } return x; };

/** Weights for looks and film sims, pulled toward "no preference", with how sure each is. */
function fit(log, by) {
  const n = AXES.length + SIMS.length;
  const pull = Array.from({ length: n }, (_, i) => (i < AXES.length ? 2.5 : 3));
  const screens = [];
  for (const e of live(log)) {
    if (e.pick < 0) continue;
    const xs = e.shown.map((p) => (LOOKS[p] && by.get(p) ? features(LOOKS[p], lookOf(by.get(p))) : null));
    if (!xs.every(Boolean)) continue;
    screens.push({ xs, pick: e.pick });
    // A ranked screen is two choices: first of three, then second of the two left.
    if (e.rank) {
      const left = [0, 1, 2].filter((i) => i !== e.rank[0]);
      screens.push({ xs: left.map((i) => xs[i]), pick: left.indexOf(e.rank[1]) });
    }
  }
  let w = Array(n).fill(0), L = null;
  for (let step = 0; step < 12; step++) {
    const g = w.map((v, i) => -pull[i] * v);
    const H = pull.map((p, i) => pull.map((_, j) => (i === j ? p : 0)));
    for (const { xs, pick } of screens) {
      const u = xs.map((x) => dot(w, x)), top = Math.max(...u);
      const e = u.map((v) => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0), p = e.map((v) => v / sum);
      const avg = w.map((_, i) => xs.reduce((s, x, k) => s + p[k] * x[i], 0));
      for (let i = 0; i < n; i++) {
        g[i] += xs[pick][i] - avg[i];
        for (let j = 0; j < n; j++) H[i][j] += xs.reduce((s, x, k) => s + p[k] * x[i] * x[j], 0) - avg[i] * avg[j];
      }
    }
    L = cholesky(H);
    const d = back(L, forward(L, g));
    w = w.map((v, i) => v + d[i]);
    if (Math.max(...d.map(Math.abs)) < 1e-5) break;
  }
  const sd = w.map((_, i) => { const y = forward(L, w.map((_, j) => (i === j ? 1 : 0))); return Math.sqrt(dot(y, y)); });
  return { w, sd, L };
}

/** One believable set of weights, so screens try things it isn't sure about. */
function sample({ w, L }) {
  const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  const d = back(L, w.map(normal));
  return w.map((v, i) => v + d[i]);
}

// MARK: - Next screen

/** { theme, shown: [3 library photos] }, or null if the library has none of them. */
export function nextScreen(log, recipes) {
  const by = recipeIndex(recipes);
  const done = live(log);
  const seen = new Set(done.flatMap((e) => e.shown));
  if (done.length < OPENERS.length) {
    const o = OPENERS.find((s) => s.shots.every((p) => !seen.has(p) && by.has(p)));
    if (o) return { theme: o.theme, shown: [...o.shots] };
  }
  const lately = new Set(done.slice(-5).map((e) => e.theme));
  const openTo = (from) => {
    const all = THEMES.map((t) => ({ name: t.name, shots: t.shots.filter((p) => by.has(p) && from(p)) })).filter((t) => t.shots.length >= 3);
    const fresh = all.filter((t) => !lately.has(t.name));
    return fresh.length ? fresh : all;
  };
  let themes = openTo((p) => !seen.has(p));
  if (!themes.length) { // seen them all: your favorites meet each other
    const won = new Set(done.filter((e) => e.pick >= 0).map((e) => e.shown[e.pick]));
    themes = openTo((p) => won.has(p));
    if (!themes.length) themes = openTo(() => true);
  }
  if (!themes.length) return null;
  const theme = pick1(themes);
  const model = fit(log, by);
  const x = new Map(theme.shots.map((p) => [p, features(LOOKS[p], lookOf(by.get(p)))]));
  const apart = (a, b) => Math.sqrt(LOOKS[a].reduce((s, v, i) => s + (v - LOOKS[b][i]) ** 2, 0)) + (lookOf(by.get(a)) === lookOf(by.get(b)) ? 0 : 0.8);
  // Each photo is one you might well love, but they mustn't look alike.
  const shown = [];
  while (shown.length < 3) {
    const w = sample(model);
    const score = (p) => dot(w, x.get(p)) + (shown.length ? 0.6 * Math.min(2.5, ...shown.map((q) => apart(p, q))) : 0);
    shown.push(theme.shots.filter((p) => !shown.includes(p)).sort((a, b) => score(b) - score(a))[0]);
  }
  for (let i = 2; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shown[i], shown[j]] = [shown[j], shown[i]]; }
  return { theme: theme.name, shown };
}

// MARK: - Results

const median = (a) => [...a].sort((x, y) => x - y)[(a.length - 1) >> 1];
const common = (a) => {
  const n = new Map();
  for (const v of a) n.set(v, (n.get(v) || 0) + 1);
  return [...n].sort((x, y) => y[1] - x[1])[0][0];
};
// "Pacific Blues" and "Pacific Blues (4th gen)" are one recipe to a person.
const family = (r) => r.name.replace(/\s*\(.*\)( \d+)?$/, '').replace(/\s+(Box Speed|Overexposed|(Pulled|Pushed) [-+−]\d+)$/, '').replace(/\s+v\d+$/, '');
const oneEach = (list) => list.filter((x, i) => list.findIndex((y) => family(y.recipe) === family(x.recipe)) === i);

/** What the log says so far. Null before the opening screens are done. */
export function readPicks(log, recipes) {
  const done = live(log);
  if (done.length < OPENERS.length) return null;
  const by = recipeIndex(recipes);
  const model = fit(log, by);
  const { w, sd } = model;

  const words = AXES.map(([hi, lo], i) => ({ word: w[i] > 0 ? hi : lo, sure: Math.abs(w[i]) / sd[i] }))
    .filter((x) => x.sure > 1.65).sort((a, b) => b.sure - a.sure).map((x) => x.word);

  const sims = new Map(), direct = new Map(), photoOf = new Map(), picked = [];
  for (const e of done) {
    e.shown.forEach((p, i) => {
      const r = by.get(p);
      if (!r) return;
      const s = sims.get(lookOf(r)) || { id: lookOf(r), won: 0, shown: 0 };
      s.shown++; if (e.pick === i) s.won++;
      sims.set(s.id, s);
      // A recipe's own photo coming first counts for it, and coming last counts against.
      direct.set(r, (direct.get(r) || 0) + (e.pick === i ? 0.7 : !e.rank ? -0.3 : e.rank[1] === i ? 0 : -0.5));
      if (e.pick === i) { photoOf.set(r, p); picked.push(r); }
    });
  }
  const simSure = (id) => w[AXES.length + SIMS.indexOf(id)];
  const ranked = recipes.filter((r) => recipeLook(r.photos)).map((recipe) => ({
    recipe, photo: photoOf.get(recipe) || null,
    score: dot(w, features(recipeLook(recipe.photos), lookOf(recipe))) + (direct.get(recipe) || 0),
  })).sort((a, b) => b.score - a.score);
  const top = oneEach(ranked.filter((x) => x.photo)).slice(0, 3);
  const more = oneEach(ranked.filter((x) => !direct.has(x.recipe))).slice(0, 6).map((x) => x.recipe);

  const color = picked.filter((r) => !isMonochrome(r.filmSimulation));
  const typical = color.length < 3 ? null : {
    ...Object.fromEntries(['highlight', 'shadow', 'color', 'clarity', 'wbShiftRed', 'wbShiftBlue'].map((k) => [k, median(color.map((r) => r[k]))])),
    ...Object.fromEntries(['dynamicRange', 'colorChrome', 'colorChromeFXBlue', 'grain'].map((k) => [k, common(color.map((r) => r[k]))])),
  };
  return {
    count: done.length, words, top, more, typical, picked, ranked: ranked.map((x) => x.recipe),
    sims: [...sims.values()].filter((s) => s.won).sort((a, b) => simSure(b.id) - simSure(a.id)).slice(0, 5),
  };
}
