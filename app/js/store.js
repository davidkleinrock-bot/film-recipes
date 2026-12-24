// The recipe library, slot memory, taste picks and checklist progress. The app
// keeps the files; this holds them in memory and sends every change back.

import { starterRecipes } from './starters.js';
import { clampRecipe, newId, isoNow } from './model.js';
import { readFile, mergeImport, exportFile, fromSwiftRecipe, toSwiftRecipe } from './recipefile.js';
import { native, post } from './native.js';

/** App recipe to page recipe: its photos and source come along beside the settings. */
const fromApp = (o) => {
  const r = fromSwiftRecipe(o);
  r.photos = Array.isArray(o.photos) ? o.photos : [];
  return r;
};

// The app's taste file says { id, date, theme, shown, order }; these screens use { t, pick, rank }.
const pickFromApp = (e) => ({
  id: e.id, t: Math.round(e.date * 1000), theme: e.theme, shown: e.shown,
  pick: e.order.length ? e.order[0] : -1, ...(e.order.length === 3 ? { rank: e.order } : {}),
});
const pickToApp = (e) => ({ id: e.id, date: e.t / 1000, theme: e.theme, shown: e.shown, order: e.rank || (e.pick >= 0 ? [e.pick] : []) });

export const store = {
  recipes: [],
  /** { "C1": { recipeID, recipeName, date }, … } — same shape as the native app. */
  slots: {},
  /** What to send next time the camera is plugged in: { "C1": recipeID, … }. */
  plan: {},
  recentlyDeleted: [],
  /** Taste swipes in order: { id, v } with v 1 like, 0 nope, null skipped. */
  swipes: [],
  /** My Taste log: { id, t, theme, shown, pick, recipes, removed? } (see picks.js). */
  picks: [],
  prefs: {},
  saveFailed: false,

  load() {
    this.fromNative(native);
    this.prefs = native.state?.prefs || {};
    this.swipes = Array.isArray(native.state?.swipes) ? native.state.swipes : [];
    this.picks = (native.taste || []).map(pickFromApp);
  },

  /** Take the app's copy after it changed there (an import, a send, a restored backup). */
  fromNative({ recipes, slots, plan }) {
    this.recipes = recipes.map(fromApp);
    this.slots = slots || {};
    this.plan = plan || {};
  },

  save() {
    post('recipes', { recipes: JSON.stringify(this.recipes.map(toSwiftRecipe)), slots: JSON.stringify(this.slots) });
  },

  /** Small things only these screens care about, kept by the app in one file. */
  saveState(key, value) {
    post('state', { key, value: JSON.stringify(value ?? null) });
  },

  setPref(key, value) {
    this.prefs[key] = value;
    this.saveState('prefs', this.prefs);
  },

  setPicks(list) {
    this.picks = list;
    post('taste', { picks: JSON.stringify(list.filter((e) => !e.removed).map(pickToApp)) });
  },

  setSwipes(list) {
    this.swipes = list;
    this.saveState('swipes', list);
  },

  get(id) {
    return this.recipes.find((r) => r.id === id) || null;
  },

  uniqueName(name, excludingId) {
    const taken = new Set(this.recipes.filter((r) => r.id !== excludingId).map((r) => r.name));
    if (!taken.has(name)) return name;
    let n = 2;
    while (taken.has(`${name} ${n}`)) n++;
    return `${name} ${n}`;
  },

  add(recipe) {
    const r = clampRecipe({ ...recipe });
    r.name = this.uniqueName(r.name.trim() || 'New Recipe', r.id);
    this.recipes.unshift(r);
    this.save();
    return r;
  },

  update(recipe) {
    const i = this.recipes.findIndex((r) => r.id === recipe.id);
    if (i < 0) return this.add(recipe);
    const r = clampRecipe({ ...recipe });
    r.name = r.name.trim() || 'Untitled';
    this.recipes[i] = r;
    // Keep slot labels in step with renames.
    for (const a of Object.values(this.slots)) if (a.recipeID === r.id) a.recipeName = r.name;
    this.save();
    return r;
  },

  delete(ids) {
    const set = new Set(ids);
    this.recentlyDeleted = this.recipes
      .map((r, index) => ({ r, index }))
      .filter((x) => set.has(x.r.id));
    this.recipes = this.recipes.filter((r) => !set.has(r.id));
    this.save();
  },

  undoDelete() {
    for (const { r, index } of this.recentlyDeleted) {
      if (!this.get(r.id)) this.recipes.splice(Math.min(index, this.recipes.length), 0, r);
    }
    this.recentlyDeleted = [];
    this.save();
  },

  duplicate(recipe) {
    return this.add({ ...recipe, id: newId(), createdAt: isoNow(), name: `${recipe.name} Copy`, isFavorite: false });
  },

  toggleFavorite(id) {
    const r = this.get(id);
    if (!r) return;
    r.isFavorite = !r.isFavorite;
    this.save();
  },

  restoreStarters() {
    let added = 0;
    for (const s of starterRecipes()) {
      if (!this.get(s.id)) { this.recipes.push(s); added++; }
    }
    this.save();
    return added;
  },

  // Slots

  recordSlot(slot, recipe) {
    this.slots[slot] = { recipeID: recipe.id, recipeName: recipe.name, date: isoNow() };
    this.save();
  },

  clearSlot(slot) {
    delete this.slots[slot];
    this.save();
  },

  /** Slots with a recipe waiting, in order. A deleted recipe no longer counts. */
  planned() {
    return Object.keys(this.plan).sort().map((slot) => ({ slot, recipe: this.get(this.plan[slot]) })).filter((p) => p.recipe);
  },

  setPlan(plan) {
    this.plan = plan;
    post('plan', { plan: JSON.stringify(plan) });
  },

  planSlot(slot, recipeId) {
    const { [slot]: _, ...rest } = this.plan;
    this.setPlan(recipeId ? { ...rest, [slot]: recipeId } : rest);
  },

  slotsHolding(recipeId) {
    return Object.keys(this.slots).filter((s) => this.slots[s].recipeID === recipeId);
  },

  // Files

  exportJSON(subset) {
    return exportFile(subset || this.recipes);
  },

  importJSON(text) {
    const incoming = readFile(text);
    const out = mergeImport(this.recipes, incoming);
    this.recipes = out.recipes;
    this.save();
    return { added: out.added, skipped: out.skipped };
  },

  // Checklist progress, so a half-done checklist survives the app being closed.

  loadProgress() {
    return native.state?.progress || null;
  },

  saveProgress(p) {
    this.saveState('progress', p);
  },
};
