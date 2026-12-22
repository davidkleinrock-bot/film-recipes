// The recipe library, slot memory and checklist progress, kept in localStorage.
// Mirrors App/Sources/Model/RecipeStore.swift.

import { starterRecipes } from './starters.js';
import { clampRecipe, newId, isoNow } from './model.js';
import { readFile, mergeImport, exportFile } from './recipefile.js';
import { openZip, readPack, copyPhotos, mergePack } from './recipepack.js';
import { savePhotos } from './photos.js';

const KEYS = {
  recipes: 'filmRecipes.recipes.v1',
  slots: 'filmRecipes.slots.v1',
  progress: 'filmRecipes.progress.v1',
  prefs: 'filmRecipes.prefs.v1',
};

const mem = new Map();
const storage = (() => {
  try {
    const t = '__t';
    localStorage.setItem(t, t);
    localStorage.removeItem(t);
    return localStorage;
  } catch {
    // Private mode or no storage: keep everything in memory for this session.
    return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  }
})();

function read(key, fallback) {
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const store = {
  recipes: [],
  /** { "C1": { recipeID, recipeName, date }, … } — same shape as the native app. */
  slots: {},
  recentlyDeleted: [],
  prefs: {},
  saveFailed: false,

  load() {
    const saved = read(KEYS.recipes, null);
    this.recipes = Array.isArray(saved) ? saved : starterRecipes();
    if (!Array.isArray(saved)) this.save();
    this.slots = read(KEYS.slots, {}) || {};
    this.prefs = read(KEYS.prefs, {}) || {};
  },

  save() {
    this.saveFailed = !write(KEYS.recipes, this.recipes);
    write(KEYS.slots, this.slots);
  },

  setPref(key, value) {
    this.prefs[key] = value;
    write(KEYS.prefs, this.prefs);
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

  /** A zip of recipes with example photos. Photos are saved before the recipes that use them. */
  async importPack(blob, onProgress) {
    const files = await openZip(blob);
    const incoming = await readPack(files);
    const photos = await copyPhotos(files, incoming, savePhotos, onProgress);
    const out = mergePack(this.recipes, incoming);
    this.recipes = out.recipes;
    this.save();
    if (this.saveFailed) throw new Error('There isn’t enough space to save these recipes.');
    // Ask the browser not to clear the library when the phone runs low on space.
    navigator.storage?.persist?.().catch(() => {});
    return { added: out.added, updated: out.updated, photos };
  },

  // Checklist progress, so a half-done checklist survives the app being closed.

  loadProgress() {
    return read(KEYS.progress, null);
  },

  saveProgress(p) {
    if (p) write(KEYS.progress, p);
    else storage.removeItem(KEYS.progress);
  },
};
