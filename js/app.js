// Film Recipes — the web app UI. Plain ES modules, no build step.
//
// Screens are rendered from template strings into "layers": the tab view at
// the bottom, then pages (slide in from the right) and sheets (slide up) on
// top. Clicks are routed by data-act, form edits by data-input. Every piece of
// user text goes through esc() before it reaches innerHTML.

import {
  FILM_SIMS, GRAIN, EFFECT, DYNAMIC_RANGE, DRANGE_PRIORITY, WB_PRESETS, KELVIN_STEPS,
  CUSTOM_SLOTS, DIAL_SLOTS, MAX_CAMERA_NAME,
  sim, isMonochrome, grainName, effectName, wbName, drName, drpName, isKelvin, nearestKelvin,
  signed, recipeCard, cameraName, summary, newRecipe, clampRecipe, newId, isoNow,
} from './model.js';
import { parse, hasSettings } from './parser.js';
import { parsePastedText, parseRecipeFromHTML, findWebURL } from './extractor.js';
import { findDuplicate } from './duplicates.js';
import { checklist, isDialSlot } from './guided.js';
import { store } from './store.js';
import { gradient } from './theme.js';
import { icon } from './icons.js';
import { isZip } from './recipepack.js';
import { cachedURL, watchPhotos } from './photos.js';

const NATIVE_REPO = 'https://github.com/davidkleinrock-bot/fuji-recipe-sync';
const CAMERA = 'Fujifilm X-T30 III';

// MARK: - Utilities

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const fmtDate = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
const tickLabel = (v) => (v === 0 ? '0' : v > 0 ? `+${v}` : `−${-v}`);

const FIELD_LABELS = {
  filmSimulation: 'Film Sim', grain: 'Grain', colorChrome: 'Color Chrome', colorChromeFXBlue: 'FX Blue',
  whiteBalance: 'White Balance', dynamicRange: 'DR', highlight: 'Highlight', shadow: 'Shadow',
  color: 'Color', sharpness: 'Sharpness', noiseReduction: 'NR', clarity: 'Clarity',
};
const IMPORTANT_FIELDS = Object.keys(FIELD_LABELS);
const NUMERIC_KEYS = new Set(['wbShiftRed', 'wbShiftBlue', 'highlight', 'shadow', 'color', 'sharpness',
  'noiseReduction', 'clarity', 'monochromeWC', 'monochromeMG']);

// MARK: - UI state

const ui = {
  tab: 'recipes',
  filter: 'all',
  search: '',
  layers: [],
};
let layerSeq = 0;

// MARK: - Toast

let toastTimer = 0;
let toastAction = null;
function toast(message, action = null, ms = 4500) {
  const el = $('#toast');
  $('.msg', el).textContent = message;
  const btn = $('button', el);
  toastAction = action?.run || null;
  btn.hidden = !action;
  btn.textContent = action?.label || '';
  el.classList.toggle('above-sheet', ui.layers.length > 0);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? Math.max(ms, 6000) : ms);
}

// MARK: - Layers

function openLayer(view, state = {}) {
  const def = VIEWS[view];
  const layer = { id: ++layerSeq, view, state, kind: def.kind, el: null };
  const el = document.createElement('section');
  el.className = `layer ${def.kind}${def.variant ? ' ' + def.variant : ''}`;
  el.dataset.layer = String(layer.id);
  layer.el = el;
  ui.layers.push(layer);
  $('#layers').appendChild(el);
  renderLayer(layer);
  def.mount?.(layer);
  updateInert();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.classList.add('shown');
    const focus = el.querySelector('[autofocus]') || el.querySelector('.panel') || el;
    focus.focus?.({ preventScroll: true });
  }));
  return layer;
}

function closeLayer(layer, { silent = false } = {}) {
  if (!layer || !ui.layers.includes(layer)) return;
  VIEWS[layer.view].unmount?.(layer);
  ui.layers = ui.layers.filter((l) => l !== layer);
  const el = layer.el;
  el.classList.remove('shown');
  el.classList.add('leaving');
  const done = () => el.remove();
  el.addEventListener('transitionend', done, { once: true });
  setTimeout(done, 450);
  updateInert();
  if (!silent) refresh();
}

const topLayer = () => ui.layers[ui.layers.length - 1] || null;
const layerOf = (node) => {
  const el = node.closest?.('[data-layer]');
  return el ? ui.layers.find((l) => String(l.id) === el.dataset.layer) || null : null;
};

function updateInert() {
  const app = $('#app');
  const top = topLayer();
  app.inert = !!top;
  for (const l of ui.layers) l.el.inert = l !== top;
  document.body.style.overflow = top ? 'hidden' : '';
}

function navbar({ left = '', title = '', right = '' }) {
  return `<header class="navbar"><div class="nav-left">${left}</div><div class="nav-title" role="heading" aria-level="1">${esc(title)}</div><div class="nav-right">${right}</div></header>`;
}

function renderLayer(layer) {
  const def = VIEWS[layer.view];
  const out = def.render(layer);
  const sc = layer.el.querySelector('.scroller');
  const top = sc ? sc.scrollTop : 0;
  const body = `${navbar(out.nav || {})}<div class="scroller"><div class="inner">${out.body || ''}</div></div>${out.footer ? `<footer class="bottom-bar">${out.footer}</footer>` : ''}`;
  if (layer.kind === 'sheet') {
    layer.el.innerHTML = `<div class="backdrop" data-act="dismiss"></div><div class="panel" role="dialog" aria-modal="true" aria-label="${esc(out.nav?.title || '')}" tabindex="-1">${body}</div>`;
  } else {
    layer.el.innerHTML = body;
    layer.el.setAttribute('aria-label', out.nav?.title || '');
  }
  const sc2 = layer.el.querySelector('.scroller');
  if (sc2 && top) sc2.scrollTop = top;
}

function refresh() {
  renderTab();
  for (const l of ui.layers) {
    if (VIEWS[l.view].static) continue;
    if (VIEWS[l.view].needsRecipe && !store.get(l.state.recipeId)) { closeLayer(l, { silent: true }); continue; }
    renderLayer(l);
  }
}

// MARK: - Shared bits

function badge(simId, cls = 'badge') {
  return `<span class="${cls}" style="background:${gradient(simId)}" aria-hidden="true">${esc(sim(simId).code)}</span>`;
}

function group({ header = '', footer = '', body = '', raw = false, id = '' }) {
  return `<section class="group"${id ? ` id="${id}"` : ''}>${header ? `<h2 class="group-header">${esc(header)}</h2>` : ''}${raw ? body : `<div class="list">${body}</div>`}${footer ? `<p class="group-footer">${footer}</p>` : ''}</section>`;
}

function valueRow(label, value) {
  return `<div class="row"><span class="grow">${esc(label)}</span><span class="value strong">${esc(value)}</span></div>`;
}

function actionRow(act, iconName, label, extra = '', cls = 'accent') {
  return `<button type="button" class="row ${cls}" data-act="${act}" ${extra}>${icon(iconName, 'icon row-icon')}<span class="grow">${esc(label)}</span></button>`;
}

function note(html, kind = '', iconName = 'info') {
  return `<div class="note ${kind}">${icon(iconName)}<div>${html}</div></div>`;
}

function recipeStatus(r) {
  return store.slotsHolding(r.id).map((s) => `<span class="chip">${esc(s)}</span>`).join('');
}

// MARK: - Tabs

const TABS = [
  { id: 'recipes', label: 'Recipes', icon: 'cards' },
  { id: 'camera', label: 'My Camera', icon: 'camera' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];

function renderTabbar() {
  $('.tabbar').innerHTML = TABS.map((t) => `<button type="button" role="tab" data-act="tab" data-tab="${t.id}" aria-selected="${ui.tab === t.id}">${icon(t.icon)}<span>${t.label}</span></button>`).join('');
}

function renderTab() {
  renderTabbar();
  const view = $('#tabview');
  const html = ui.tab === 'recipes' ? libraryView() : ui.tab === 'camera' ? cameraView() : settingsView();
  const searchHadFocus = document.activeElement?.dataset?.input === 'search';
  view.innerHTML = html;
  if (searchHadFocus) {
    const input = $('[data-input="search"]', view);
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }
}

// MARK: Library

function filteredRecipes() {
  const q = ui.search.trim().toLowerCase();
  return store.recipes.filter((r) => {
    if (ui.filter === 'favorites' && !r.isFavorite) return false;
    if (ui.filter === 'color' && isMonochrome(r.filmSimulation)) return false;
    if (ui.filter === 'bw' && !isMonochrome(r.filmSimulation)) return false;
    if (!q) return true;
    return `${r.name}\n${r.notes}\n${sim(r.filmSimulation).name}`.toLowerCase().includes(q);
  });
}

function photoHTML(key, alt = '') {
  const u = cachedURL(key);
  return `<img data-photo="${esc(key)}"${u ? ` src="${u}"` : ''} alt="${esc(alt)}" decoding="async">`;
}

function cardHTML(r) {
  return `<article class="card">
    <div class="card-art${r.photos?.length ? ' has-photo' : ''}" style="background:${gradient(r.filmSimulation)}">
      ${r.photos?.length ? photoHTML(r.photos[0]) : ''}
      <div class="card-top">${recipeStatus(r)}</div>
      <div class="card-sim">${esc(sim(r.filmSimulation).name)}</div>
    </div>
    <div class="card-body">
      <div class="card-name">${esc(r.name)}</div>
      <div class="card-summary">${esc(summary(r))}</div>
    </div>
    <button type="button" class="card-hit" data-act="open" data-id="${esc(r.id)}" aria-label="${esc(r.name)}, ${esc(sim(r.filmSimulation).name)}"></button>
    <button type="button" class="fav-btn" data-act="fav" data-id="${esc(r.id)}" aria-pressed="${r.isFavorite}" aria-label="Favorite">${icon(r.isFavorite ? 'starFill' : 'star')}</button>
    <button type="button" class="more-btn" data-act="cardMenu" data-id="${esc(r.id)}" aria-label="More for ${esc(r.name)}">${icon('more')}</button>
  </article>`;
}

function gridHTML() {
  const list = filteredRecipes();
  if (!store.recipes.length) {
    return `<div class="empty">${icon('cards', 'icon icon-lg')}<h2>No Recipes</h2><p>Add one from a screenshot, pasted text, or from scratch.</p><button type="button" class="btn btn-primary" data-act="add">${icon('plus')} Add Recipe</button><p class="small mt"><button type="button" class="btn btn-plain" data-act="restoreStarters">Restore starter recipes</button></p></div>`;
  }
  if (!list.length) {
    return `<div class="empty">${icon('search', 'icon icon-lg')}<h2>No Matches</h2><p>${ui.search ? `Nothing matches “${esc(ui.search)}”.` : ui.filter === 'favorites' ? 'Tap the star on a recipe to add it to Favorites.' : 'No recipes in this group yet.'}</p></div>`;
  }
  return `<div class="grid">${list.map(cardHTML).join('')}</div>`;
}

function libraryView() {
  const filters = [['all', 'All'], ['favorites', 'Favorites'], ['color', 'Color'], ['bw', 'B&W']];
  const showInstall = isIOS && !isStandalone() && !store.prefs.installTipDismissed;
  return `
  <div class="large-title-row"><h1 class="large-title">Recipes</h1>
    <button type="button" class="icon-btn" data-act="add" aria-label="Add Recipe">${icon('plus')}</button></div>
  ${showInstall ? `<div class="banner">${icon('share', 'icon icon-lg')}<div class="grow"><strong>Install Film Recipes</strong><br>Tap Share, then <b>Add to Home Screen</b>. It opens full screen and works offline.</div><button type="button" class="icon-btn" data-act="dismissInstall" aria-label="Dismiss">${icon('close')}</button></div>` : ''}
  <label class="search">${icon('search')}<span class="sr-only">Search recipes</span><input type="search" data-input="search" placeholder="Search" value="${esc(ui.search)}" autocomplete="off" autocorrect="off" enterkeyhint="search"></label>
  <div class="segmented filters" role="group" aria-label="Filter">${filters.map(([id, label]) => `<button type="button" data-act="filter" data-v="${id}" aria-pressed="${ui.filter === id}">${label}</button>`).join('')}</div>
  <div id="grid">${gridHTML()}</div>`;
}

// MARK: My Camera

function slotRow(slot) {
  const a = store.slots[slot];
  const r = a ? store.get(a.recipeID) : null;
  const name = r ? r.name : a ? `${a.recipeName} (deleted)` : null;
  return `<button type="button" class="row" data-act="slotTap" data-slot="${slot}">
    <span class="slot-label-inline">${slot}</span>
    ${r ? badge(r.filmSimulation) : ''}
    <span class="grow">${name ? `<div>${esc(name)}</div><div class="subtitle">Set ${esc(fmtDate(a.date))}</div>` : '<span class="muted">Empty</span>'}</span>
    <span class="chev">${icon('chevRight')}</span></button>`;
}

function cameraView() {
  return `
  <div class="large-title-row"><h1 class="large-title">My Camera</h1></div>
  ${note(`<strong>${CAMERA}</strong><br>What you’ve set up with Film Recipes. The web app can’t read the camera, so this is your own record of which recipe went where.`, 'info', 'camera')}
  ${group({ header: 'Custom Settings', body: CUSTOM_SLOTS.map(slotRow).join(''), footer: 'To shoot with one: press <kbd>Q</kbd> and choose the C slot (or MENU › IMAGE QUALITY SETTING › SELECT CUSTOM SETTING).' })}
  ${group({ header: 'Film Simulation Dial', body: DIAL_SLOTS.map(slotRow).join(''), footer: 'FS1–FS3 remember a recipe when MENU › IMAGE QUALITY SETTING › FS RECIPE is on.' })}
  <button type="button" class="btn btn-primary btn-big" data-act="openBatch">${icon('slots')} Load Camera…</button>
  <p class="group-footer center">Fill several C slots in one go, with one checklist that walks slot by slot.</p>`;
}

// MARK: Settings

function settingsView() {
  return `
  <div class="large-title-row"><h1 class="large-title">Settings</h1></div>
  ${group({
    header: 'Library',
    body: [
      actionRow('exportShare', 'share', 'Share Library File'),
      actionRow('exportDownload', 'download', 'Download Library File'),
      `<label class="row accent">${icon('upload', 'icon row-icon')}<span class="grow">Import Recipes File</span><input type="file" class="sr-only" data-input="importFile"></label>`,
      actionRow('shareLibraryText', 'text', 'Share Library as Text'),
      actionRow('restoreStarters', 'cards', 'Restore Starter Recipes'),
    ].join(''),
    footer: `Library files use the same <b>.filmrecipes</b> format as the Film Recipes iPhone app, so recipes move between the two. You can also import a <b>.zip</b> of recipes with example photos; the photos stay on this device and aren’t part of the library file. Your ${plural(store.recipes.length, 'recipe')} live in this browser on this device — export a file now and then as a backup.`,
  })}
  ${group({
    header: 'Camera',
    body: valueRow('My Camera', CAMERA),
    footer: 'Menu names in the checklists follow the X-T30 III. Other recent Fujifilm bodies use the same names.',
  })}
  ${group({
    header: 'Why No Cable Transfer?',
    raw: true,
    body: note(`The Film Recipes iPhone app can write a recipe straight into C1–C7 over a USB-C cable. Safari on iPhone can’t talk to USB or Bluetooth devices (there’s no WebUSB or Web Bluetooth), so this web version can’t send settings to the camera.<br><br>Instead, <strong>Set Up on Camera</strong> walks you through each menu item in order so you can dial the recipe in by hand — it takes about two minutes. For cable transfer, use the <a href="${NATIVE_REPO}" target="_blank" rel="noopener noreferrer">native app</a>.`, 'info', 'info'),
  })}
  ${group({
    header: 'Install on iPhone',
    raw: true,
    body: note(isStandalone() ? 'Installed — you’re running Film Recipes from the Home Screen. It works offline.' : 'Open this page in Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. It opens full screen and works offline.', '', 'share'),
  })}
  ${group({
    header: 'About',
    raw: true,
    body: note('No accounts, no analytics, no tracking. Recipes stay in this browser. Screenshot text is read on your device; only the text-reader engine is downloaded (from jsDelivr) the first time you use it. Photo previews are approximate. Not affiliated with or endorsed by FUJIFILM Corporation.', '', 'shield'),
  })}`;
}

// MARK: - Recipe form (editor and review)

function flagMark(on) {
  return on ? ` <span class="flag" title="Not found">${icon('warn')}<span class="sr-only">(not found)</span></span>` : '';
}

function selectRow(label, key, value, options, flagged = false, valueLabel = null, disabled = false) {
  const current = valueLabel ?? (options.find((o) => String(o.id) === String(value))?.name || '');
  return `<div class="row select-row${disabled ? ' disabled' : ''}"><span class="grow">${esc(label)}${flagMark(flagged)}</span><span class="value">${esc(current)}</span><span class="chev">${icon('chevUpDown')}</span>
    <select data-input="setSelect" data-k="${key}" aria-label="${esc(label)}" ${disabled ? 'disabled' : ''}>${options.map((o) => `<option value="${esc(o.id)}"${String(o.id) === String(value) ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>`;
}

function segRow(label, key, value, options, flagged = false, disabled = false) {
  return `<div class="row-block${disabled ? ' disabled' : ''}"><div class="row-title"><span>${esc(label)}${flagMark(flagged)}</span></div>
    <div class="segmented" role="group" aria-label="${esc(label)}">${options.map((o) => `<button type="button" data-act="set" data-k="${key}" data-v="${esc(o.id)}" aria-pressed="${o.id === value}" ${disabled ? 'disabled' : ''}>${esc(o.name)}</button>`).join('')}</div></div>`;
}

function tickRow(label, key, value, lo, hi, flagged = false, tint = '') {
  const vals = [];
  for (let v = lo; v <= hi; v++) vals.push(v);
  return `<div class="row-block"${tint ? ` style="--tint:${tint}"` : ''}><div class="row-title"><span>${esc(label)}${flagMark(flagged)}</span><span class="num${value ? ' on' : ''}">${signed(value)}</span></div>
    <div class="ticks" style="--n:${vals.length}" role="group" aria-label="${esc(label)}">${vals.map((v) => `<button type="button" data-act="set" data-k="${key}" data-v="${v}" aria-pressed="${v === value}" aria-label="${esc(label)} ${signed(v)}">${tickLabel(v)}</button>`).join('')}</div></div>`;
}

function rangeRow(label, key, value, lo, hi, step, flagged = false, tint = '', disabled = false) {
  return `<div class="row-block${disabled ? ' disabled' : ''}"${tint ? ` style="--tint:${tint}"` : ''}><div class="row-title"><span>${esc(label)}${flagMark(flagged)}</span><span class="num${value ? ' on' : ''}" data-role="num-${key}">${signed(value)}</span></div>
    <div class="stepper">
      <button type="button" class="circle-btn" data-act="step" data-k="${key}" data-d="${-step}" aria-label="Decrease ${esc(label)}" ${disabled ? 'disabled' : ''}>−</button>
      <input type="range" min="${lo}" max="${hi}" step="${step}" value="${value}" data-input="range" data-k="${key}" aria-label="${esc(label)}" aria-valuetext="${signed(value)}" ${disabled ? 'disabled' : ''}>
      <button type="button" class="circle-btn" data-act="step" data-k="${key}" data-d="${step}" aria-label="Increase ${esc(label)}" ${disabled ? 'disabled' : ''}>+</button>
    </div></div>`;
}

const STEP_LIMITS = {
  wbShiftRed: [-9, 9], wbShiftBlue: [-9, 9], highlight: [-2, 4], shadow: [-2, 4],
  monochromeWC: [-18, 18], monochromeMG: [-18, 18],
};

function formSections(r, flags = new Set()) {
  const mono = isMonochrome(r.filmSimulation);
  const f = (k) => flags.has(k);
  const wbOptions = [...WB_PRESETS, { id: 'kelvin', name: 'Color Temperature (K)' }];
  const out = [];

  out.push(group({
    header: 'Film Simulation',
    body: [
      selectRow('Film Simulation', 'filmSimulation', r.filmSimulation, FILM_SIMS, f('filmSimulation')),
      selectRow('Grain Effect', 'grain', r.grain, GRAIN, f('grain')),
      mono ? '' : segRow('Color Chrome Effect', 'colorChrome', r.colorChrome, EFFECT, f('colorChrome')),
      mono ? '' : segRow('Color Chrome FX Blue', 'colorChromeFXBlue', r.colorChromeFXBlue, EFFECT, f('colorChromeFXBlue')),
    ].join(''),
  }));

  out.push(group({
    header: 'White Balance',
    body: [
      selectRow('White Balance', 'whiteBalance', isKelvin(r.whiteBalance) ? 'kelvin' : r.whiteBalance, wbOptions, f('whiteBalance'), wbName(r.whiteBalance)),
      isKelvin(r.whiteBalance)
        ? selectRow('Temperature', 'kelvin', r.whiteBalance, [...KELVIN_STEPS].reverse().map((k) => ({ id: k, name: `${k}K` })))
        : '',
      mono ? '' : rangeRow('Red', 'wbShiftRed', r.wbShiftRed, -9, 9, 1, false, 'var(--red)'),
      mono ? '' : rangeRow('Blue', 'wbShiftBlue', r.wbShiftBlue, -9, 9, 1, false, 'var(--blue)'),
    ].join(''),
    footer: mono ? 'White balance shift doesn’t affect black-and-white simulations.' : '',
  }));

  const drpOn = r.dRangePriority !== 'off';
  out.push(group({
    header: 'Tone',
    body: [
      segRow('D-Range Priority', 'dRangePriority', r.dRangePriority, DRANGE_PRIORITY, f('dRangePriority')),
      segRow('Dynamic Range', 'dynamicRange', r.dynamicRange, DYNAMIC_RANGE, f('dynamicRange'), drpOn),
      rangeRow('Highlight', 'highlight', r.highlight, -2, 4, 0.5, f('highlight'), '', drpOn),
      rangeRow('Shadow', 'shadow', r.shadow, -2, 4, 0.5, f('shadow'), '', drpOn),
    ].join(''),
    footer: drpOn ? 'With D-Range Priority on, the camera controls dynamic range and the tone curve.'
      : r.dynamicRange === 'dr400' ? 'DR400 needs ISO 500 or higher; DR200 needs ISO 250 or higher.'
        : r.dynamicRange === 'dr200' ? 'DR200 needs ISO 250 or higher.' : '',
  }));

  out.push(group({
    header: 'Color & Detail',
    body: [
      mono ? rangeRow('Mono Warm ↔ Cool', 'monochromeWC', r.monochromeWC, -18, 18, 1, false, 'var(--orange)') : '',
      mono ? rangeRow('Mono Magenta ↔ Green', 'monochromeMG', r.monochromeMG, -18, 18, 1, false, 'var(--green)') : '',
      mono ? '' : tickRow('Color', 'color', r.color, -4, 4, f('color')),
      tickRow('Sharpness', 'sharpness', r.sharpness, -4, 4, f('sharpness')),
      tickRow('High ISO NR', 'noiseReduction', r.noiseReduction, -4, 4, f('noiseReduction')),
      tickRow('Clarity', 'clarity', r.clarity, -5, 5, f('clarity')),
    ].join(''),
  }));

  out.push(group({
    header: 'Dial Notes',
    body: `<div class="row"><input class="field" data-input="text" data-k="isoNote" value="${esc(r.isoNote)}" placeholder="ISO, e.g. Auto up to 6400" aria-label="ISO note"></div>
      <div class="row"><input class="field" data-input="text" data-k="exposureNote" value="${esc(r.exposureNote)}" placeholder="Exposure comp, e.g. +1/3 to +2/3" aria-label="Exposure compensation note"></div>`,
    footer: 'ISO and exposure compensation live on the camera’s dials, so they’re saved as reminders.',
  }));

  out.push(group({
    header: 'Notes',
    body: `<div class="row"><textarea class="field" data-input="text" data-k="notes" rows="3" placeholder="Where it shines, credits, links…" aria-label="Notes">${esc(r.notes)}</textarea></div>`,
  }));
  return out.join('');
}

/** The recipe being edited in a layer (editor draft, or the current review draft). */
function draftOf(layer) {
  if (layer.view === 'editor') return layer.state.draft;
  if (layer.view === 'review') return layer.state.drafts[layer.state.i].result.recipe;
  return null;
}

function setDraftValue(layer, key, raw) {
  const r = draftOf(layer);
  if (!r) return;
  if (key === 'whiteBalance') {
    r.whiteBalance = raw === 'kelvin' ? (isKelvin(r.whiteBalance) ? r.whiteBalance : 5600) : raw;
  } else if (key === 'kelvin') {
    r.whiteBalance = nearestKelvin(Number(raw));
  } else if (NUMERIC_KEYS.has(key)) {
    r[key] = Number(raw);
  } else {
    r[key] = raw;
  }
}

// MARK: - Views

const VIEWS = {};

// Recipe detail (page)

VIEWS.detail = {
  kind: 'page',
  needsRecipe: true,
  render(layer) {
    const r = store.get(layer.state.recipeId);
    if (!r) return { nav: { title: 'Recipe' }, body: '' };
    const mono = isMonochrome(r.filmSimulation);
    const slots = store.slotsHolding(r.id);
    const body = `
      <div class="hero" style="background:${gradient(r.filmSimulation)}">
        ${badge(r.filmSimulation, 'badge lg')}
        <div><div class="h-name">${esc(r.name)}</div>
          <div class="h-sub">${esc(sim(r.filmSimulation).name)} · ${esc(drName(r.dynamicRange))}</div>
          ${slots.length ? `<div class="chips">${icon('camera')}${slots.map((s) => `<span class="chip light">${esc(s)}</span>`).join('')}</div>` : ''}
        </div>
      </div>
      ${r.photos?.length ? `<div class="photo-strip" role="group" aria-label="Example photos" tabindex="0">${r.photos.map((k, i) => photoHTML(k, `${r.name}, example photo ${i + 1}`)).join('')}</div>` : ''}
      ${group({ header: 'Film Simulation', body: [
        valueRow('Film Simulation', sim(r.filmSimulation).name),
        valueRow('Grain Effect', grainName(r.grain)),
        mono ? '' : valueRow('Color Chrome Effect', effectName(r.colorChrome)),
        mono ? '' : valueRow('Color Chrome FX Blue', effectName(r.colorChromeFXBlue)),
      ].join('') })}
      ${group({ header: 'White Balance', body: [
        valueRow('White Balance', wbName(r.whiteBalance)),
        mono ? '' : valueRow('Shift', `${signed(r.wbShiftRed)} Red, ${signed(r.wbShiftBlue)} Blue`),
      ].join('') })}
      ${group({ header: 'Tone', body: [
        r.dRangePriority !== 'off' ? valueRow('D-Range Priority', drpName(r.dRangePriority)) : '',
        valueRow('Dynamic Range', drName(r.dynamicRange)),
        valueRow('Highlight', signed(r.highlight)),
        valueRow('Shadow', signed(r.shadow)),
      ].join('') })}
      ${group({ header: 'Color & Detail', body: [
        mono ? valueRow('Monochromatic Color', `WC ${signed(r.monochromeWC)}, MG ${signed(r.monochromeMG)}`) : valueRow('Color', signed(r.color)),
        valueRow('Sharpness', signed(r.sharpness)),
        valueRow('High ISO NR', signed(r.noiseReduction)),
        valueRow('Clarity', signed(r.clarity)),
      ].join('') })}
      ${r.isoNote || r.exposureNote ? group({ header: 'On the Dials', body: [
        r.isoNote ? valueRow('ISO', r.isoNote) : '',
        r.exposureNote ? valueRow('Exposure Comp.', r.exposureNote) : '',
      ].join('') }) : ''}
      ${r.notes ? group({ header: 'Notes', body: `<div class="row"><div class="notes-text">${esc(r.notes)}</div></div>` }) : ''}
      ${r.sourceURL ? group({ body: `<a class="row accent" href="${esc(r.sourceURL)}" target="_blank" rel="noopener noreferrer">${icon('link', 'icon row-icon')}<span class="grow">Recipe and photos from ${esc(new URL(r.sourceURL).hostname.replace(/^www\./, ''))}</span></a>` }) : ''}
      ${group({ body: [
        actionRow('preview', 'photo', 'Preview on a Photo', `data-id="${esc(r.id)}"`),
        actionRow('shareText', 'share', 'Share as Text', `data-id="${esc(r.id)}"`),
        actionRow('shareFile', 'doc', 'Share as File (opens in Film Recipes)', `data-id="${esc(r.id)}"`),
        actionRow('duplicate', 'copy', 'Duplicate', `data-id="${esc(r.id)}"`),
        actionRow('delete', 'trash', 'Delete Recipe', `data-id="${esc(r.id)}"`, 'danger'),
      ].join('') })}`;
    return {
      nav: {
        left: `<button type="button" class="back-btn" data-act="back">${icon('chevLeft')}<span>Recipes</span></button>`,
        title: r.name,
        right: `<button type="button" class="icon-btn" data-act="fav" data-id="${esc(r.id)}" aria-pressed="${r.isFavorite}" aria-label="${r.isFavorite ? 'Unfavorite' : 'Favorite'}">${icon(r.isFavorite ? 'starFill' : 'star')}</button>
                <button type="button" class="btn btn-plain bold" data-act="edit" data-id="${esc(r.id)}">Edit</button>`,
      },
      body,
      footer: `<button type="button" class="btn btn-primary btn-big" data-act="setup" data-id="${esc(r.id)}">${icon('checklist')} Set Up on Camera</button>`,
    };
  },
};

// Editor (sheet)

VIEWS.editor = {
  kind: 'sheet',
  render(layer) {
    const { draft: r, isNew } = layer.state;
    const body = `
      ${group({ body: `
        <div class="row"><span>${badge(r.filmSimulation)}</span><input class="field" style="font-size:1.25rem;font-weight:700" data-input="name" value="${esc(r.name)}" placeholder="Recipe Name" aria-label="Recipe name" autocomplete="off"></div>
        <div class="row"><span class="grow subtitle">Name on camera</span><span class="value" data-role="camname">${esc(cameraName(r.name))}</span></div>`,
        footer: `Custom slots hold up to ${MAX_CAMERA_NAME} characters (plain letters, numbers and symbols), so the camera shows the shortened name.` })}
      ${formSections(r)}`;
    return {
      nav: {
        left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>',
        title: isNew ? 'New Recipe' : 'Edit Recipe',
        right: `<button type="button" class="btn btn-plain bold" data-act="saveEditor" data-role="save" ${r.name.trim() ? '' : 'disabled'}>${isNew ? 'Add' : 'Done'}</button>`,
      },
      body,
    };
  },
};

// Add (compact sheet)

VIEWS.add = {
  kind: 'sheet',
  variant: 'compact',
  render() {
    const action = (act, iconName, t, s) => `<button type="button" class="action" data-act="${act}"><span class="action-icon">${icon(iconName)}</span><span><div class="t">${t}</div><div class="s">${s}</div></span></button>`;
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: 'Add Recipe' },
      body: `<div class="action-list">
        ${action('addPaste', 'paste', 'Paste Text', 'From a website, message, note — or a screenshot via Live Text.')}
        ${action('addOCR', 'textScan', 'Read Screenshots', 'Pick one or more screenshots; the text is read on this device.')}
        ${action('addLink', 'link', 'From a Web Link', 'Paste the address of a recipe page.')}
        ${action('addBlank', 'pencil', 'Blank Recipe', 'Start from default settings.')}
      </div>`,
    };
  },
};

// Paste text (sheet)

function pasteResult(text) {
  if (!text.trim()) return null;
  return parsePastedText(text);
}

function pastePreviewHTML(layer) {
  const text = layer.state.text;
  const url = findWebURL(text);
  const res = pasteResult(text);
  const ok = res && hasSettings(res);
  let html = '';
  if (url && !ok) {
    html += note(`That looks like a link to <strong>${esc(url.hostname)}</strong>. <button type="button" class="btn btn-plain bold" data-act="pasteToLink">Load the link instead</button>`, 'info', 'link');
  }
  if (ok) {
    const n = [...res.recognized].filter((f) => f !== 'name').length;
    html += group({ header: 'Preview', body: [
      valueRow('Name', res.recipe.name),
      valueRow('Film Simulation', sim(res.recipe.filmSimulation).name),
      valueRow('Recognized', plural(n, 'setting')),
    ].join('') });
  } else if (text.trim()) {
    html += `<p class="group-footer">No settings recognized yet. Each setting on its own line works best, e.g. “Film Simulation: Classic Chrome”.</p>`;
  }
  return html;
}

VIEWS.paste = {
  kind: 'sheet',
  render(layer) {
    const res = pasteResult(layer.state.text);
    const ok = res && hasSettings(res);
    return {
      nav: {
        left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>',
        title: 'Paste Recipe',
        right: `<button type="button" class="btn btn-plain bold" data-act="pasteReview" data-role="review" ${ok ? '' : 'disabled'}>Review</button>`,
      },
      body: `
        ${note('<strong>Got a screenshot?</strong> Open it in Photos, touch and hold the text (Live Text), tap <strong>Select All</strong>, then <strong>Copy</strong> — and paste it here.', '', 'textScan')}
        <div class="gap-row mb"><button type="button" class="btn" data-act="pasteClipboard">${icon('paste')} Paste</button><button type="button" class="btn" data-act="pasteClear">Clear</button></div>
        <textarea class="paste-box" data-input="pasteText" aria-label="Recipe text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Film Simulation: Classic Chrome&#10;Grain Effect: Weak, Small&#10;White Balance: 5500K, +2 Red &amp; -4 Blue&#10;Highlight: -1&#10;…">${esc(layer.state.text)}</textarea>
        <p class="group-footer">Paste a recipe from a website, message or note. Settings are read as you type.</p>
        <div data-role="paste-preview" class="mt">${pastePreviewHTML(layer)}</div>`,
    };
  },
};

// Read screenshots (sheet)

VIEWS.ocr = {
  kind: 'sheet',
  render(layer) {
    const s = layer.state;
    let status = '';
    if (s.busy) {
      status = `<div class="note">${'<span class="spinner" aria-hidden="true"></span>'}<div style="flex:1"><div data-role="ocr-msg">${esc(s.message || 'Starting…')}</div><div class="progress mt"><div data-role="ocr-bar" style="width:${Math.round((s.fraction || 0) * 100)}%"></div></div></div></div>`;
    } else if (s.error) {
      status = note(esc(s.error), 'warn', 'warn');
    }
    return {
      nav: { left: `<button type="button" class="btn btn-plain" data-act="dismiss">${s.busy ? 'Stop' : 'Cancel'}</button>`, title: 'Read Screenshots' },
      body: `
        ${note('Pick screenshots of recipe cards. The text is read <strong>on this device</strong> and turned into settings you can review before saving.', '', 'textScan')}
        <label class="btn btn-primary btn-big${s.busy ? ' disabled' : ''}" ${s.busy ? 'aria-disabled="true"' : ''}>${icon('photo')} Choose Screenshots<input type="file" accept="image/*" multiple class="sr-only" data-input="ocrFiles" ${s.busy ? 'disabled' : ''}></label>
        <div class="mt">${status}</div>
        <p class="group-footer">The first time, the text reader (about 7 MB) downloads from jsDelivr; after that it’s cached for offline use. Faster alternative: open the screenshot in Photos, copy its text with Live Text, and use <button type="button" class="btn btn-plain bold" data-act="addPaste">Paste Text</button>.</p>`,
    };
  },
};

// From a web link (sheet)

VIEWS.link = {
  kind: 'sheet',
  render(layer) {
    const s = layer.state;
    let status = '';
    if (s.busy) status = `<div class="note"><span class="spinner" aria-hidden="true"></span><div>Loading ${esc(s.host || 'page')}…</div></div>`;
    else if (s.blocked) {
      status = `${note(`<strong>${esc(s.host)}</strong> doesn’t let other web apps read its pages (most sites don’t), so Film Recipes can’t load it directly.<br><br>Instead:<br>1. Open the page.<br>2. Touch and hold the recipe text, drag to select the settings (or tap Select All), then tap <strong>Copy</strong>.<br>3. Come back and paste it.`, 'warn', 'warn')}
        <div class="gap-row"><a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${icon('link')} Open Page</a><button type="button" class="btn btn-primary" data-act="addPaste">${icon('paste')} Paste Text</button></div>`;
    } else if (s.error) status = note(esc(s.error), 'warn', 'warn');
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: 'From a Web Link' },
      body: `
        ${group({ header: 'Recipe page address', body: `<div class="row"><input class="field" type="url" inputmode="url" data-input="linkUrl" value="${esc(s.url || '')}" placeholder="https://…" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Web address" enterkeyhint="go"></div>` })}
        <div class="gap-row mb"><button type="button" class="btn" data-act="linkPaste">${icon('paste')} Paste</button><button type="button" class="btn btn-primary" data-act="linkLoad" ${s.busy ? 'disabled' : ''}>Load Recipe</button></div>
        ${status}
        <p class="group-footer">Film Recipes asks the site for the page directly from this device — no third-party proxy. That only works when a site allows it; otherwise you’ll get copy-and-paste steps.</p>`,
    };
  },
};

// Review imported drafts (sheet)

function missingFields(draft) {
  const r = draft.result.recipe;
  const mono = isMonochrome(r.filmSimulation);
  return IMPORTANT_FIELDS.filter((f) => !draft.result.recognized.has(f) &&
    !(mono && (f === 'color' || f === 'colorChrome' || f === 'colorChromeFXBlue')));
}

VIEWS.review = {
  kind: 'sheet',
  render(layer) {
    const { drafts, i } = layer.state;
    const d = drafts[i];
    const r = d.result.recipe;
    const dup = findDuplicate(r, store.recipes);
    const found = [...d.result.recognized].filter((f) => f !== 'name').length;
    const missing = missingFields(d);
    const skipped = d.result.unrecognizedLines;
    const last = i === drafts.length - 1;
    const body = `
      ${dup ? group({ body: `
        <div class="row">${icon('copy', 'icon row-icon')}<span class="grow">Looks like <strong>“${esc(dup.name)}”</strong> is already in your library — same settings.</span></div>
        <label class="row"><span class="grow">Skip this one</span><input type="checkbox" class="switch" data-input="skipDup" ${d.skip ? 'checked' : ''}></label>` }) : ''}
      ${group({ body: `
        <div class="row review-head">${badge(r.filmSimulation)}
          <div class="grow"><input class="field" data-input="name" value="${esc(r.name)}" placeholder="Name" aria-label="Recipe name" autocomplete="off">
            <div class="ok-label">${icon('checkSeal')} ${plural(found, 'setting')} recognized</div>
            ${d.sourceNote ? `<div class="subtitle">${icon('link')} ${esc(d.sourceNote)}</div>` : ''}
          </div></div>
        <div class="row"><span class="grow subtitle">Name on camera</span><span class="value" data-role="camname">${esc(cameraName(r.name))}</span></div>
        ${d.imageURL ? `<details class="row-block"><summary class="row-title"><span>Original Screenshot</span><span class="chev">${icon('chevRight')}</span></summary><img class="shot-thumb" src="${esc(d.imageURL)}" alt="Original screenshot"></details>` : ''}` })}
      ${missing.length ? note(`Not found, left at default: <strong>${missing.map((m) => esc(FIELD_LABELS[m])).join(', ')}</strong>`, 'warn', 'warn') : ''}
      ${skipped.length ? group({ body: `<details class="row-block" ${skipped.length <= 8 ? 'open' : ''}><summary class="row-title"><span>Lines we skipped <span class="muted">(${skipped.length})</span></span><span class="chev">${icon('chevRight')}</span></summary>
          ${skipped.map((line, k) => `<div class="skipped-line"><span class="grow">${esc(line)}</span><button type="button" class="btn btn-plain" data-act="useName" data-k="${k}">Use as name</button></div>`).join('')}
        </details>`, footer: 'Lines that didn’t match a setting. If the recipe name is among them, tap “Use as name”.' }) : ''}
      ${formSections(r, new Set(missing))}`;
    return {
      nav: {
        left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>',
        title: drafts.length > 1 ? `Review ${i + 1} of ${drafts.length}` : 'Review',
        right: `<button type="button" class="btn btn-plain bold" data-act="reviewNext">${dup && d.skip ? (last ? 'Skip' : 'Skip, Next') : last ? 'Add' : 'Add, Next'}</button>`,
      },
      body,
    };
  },
  unmount(layer) {
    for (const d of layer.state.drafts) if (d.imageURL) URL.revokeObjectURL(d.imageURL);
  },
};

// Slot picker (sheet)

function slotTile(slot, act, extra = '') {
  const a = store.slots[slot];
  const r = a ? store.get(a.recipeID) : null;
  return `<button type="button" class="slot-tile" data-act="${act}" data-slot="${slot}" ${extra}><span class="slot-label">${slot}</span><span class="slot-what">${r ? `Has “${esc(r.name)}”` : a ? `Had “${esc(a.recipeName)}”` : 'Empty'}</span></button>`;
}

VIEWS.slotPicker = {
  kind: 'sheet',
  needsRecipe: true,
  render(layer) {
    const r = store.get(layer.state.recipeId);
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: 'Set Up on Camera' },
      body: `
        <div class="caption">${badge(r.filmSimulation)}<div><div style="font-weight:600">${esc(r.name)}</div><div class="subtitle">Where should it go on your X-T30 III?</div></div></div>
        ${group({ header: 'Custom Settings', raw: true, body: `<div class="slot-grid">${CUSTOM_SLOTS.map((s) => slotTile(s, 'pickSlot')).join('')}</div>`, footer: 'C1–C7 hold every image setting plus a name. You pick them from the Q menu.' })}
        ${group({ header: 'Film Simulation Dial', raw: true, body: `<div class="slot-grid">${DIAL_SLOTS.map((s) => slotTile(s, 'pickSlot')).join('')}</div>`, footer: 'FS1–FS3 sit on the film simulation dial and need FS RECIPE turned on.' })}
        ${group({ body: actionRow('pickSlot', 'checklist', 'Just the Settings, No Slot', 'data-slot=""') })}
        ${note('Safari can’t connect to the camera, so you’ll dial each setting in by hand. The checklist follows the camera’s menu order — tap each row as you go.', 'info', 'info')}`,
    };
  },
};

// Pick a recipe for a slot (sheet)

VIEWS.recipePicker = {
  kind: 'sheet',
  render(layer) {
    const list = store.recipes;
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: `Recipe for ${layer.state.slot}` },
      body: list.length ? group({ body: list.map((r) => `<button type="button" class="row" data-act="pickRecipeForSlot" data-id="${esc(r.id)}">${badge(r.filmSimulation)}<span class="grow"><div>${esc(r.name)}</div><div class="subtitle">${esc(sim(r.filmSimulation).name)}</div></span><span class="chev">${icon('chevRight')}</span></button>`).join('') })
        : '<div class="empty"><h2>No Recipes</h2><p>Add a recipe first.</p></div>',
    };
  },
};

// Slot actions (compact sheet)

VIEWS.slotMenu = {
  kind: 'sheet',
  variant: 'compact',
  render(layer) {
    const { slot } = layer.state;
    const a = store.slots[slot];
    const r = a ? store.get(a.recipeID) : null;
    const action = (act, iconName, t, extra = '') => `<button type="button" class="action" data-act="${act}" data-slot="${slot}" ${extra}><span class="action-icon">${icon(iconName)}</span><span class="t">${t}</span></button>`;
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: r ? `${slot} · ${r.name}` : `${slot} · ${a?.recipeName || ''}` },
      body: `<div class="action-list">
        ${r ? action('slotOpen', 'cards', 'Open Recipe', `data-id="${esc(r.id)}"`) : ''}
        ${r ? action('slotAgain', 'checklist', 'Walk Through Again', `data-id="${esc(r.id)}"`) : ''}
        ${action('slotReplace', 'slots', 'Put a Different Recipe Here')}
        ${action('slotClear', 'trash', `Clear ${slot}`)}
      </div>`,
    };
  },
};

// Card menu (compact sheet)

VIEWS.cardMenu = {
  kind: 'sheet',
  variant: 'compact',
  needsRecipe: true,
  render(layer) {
    const r = store.get(layer.state.recipeId);
    const action = (act, iconName, t) => `<button type="button" class="action" data-act="${act}" data-id="${esc(r.id)}"><span class="action-icon">${icon(iconName)}</span><span class="t">${t}</span></button>`;
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: r.name },
      body: `<div class="action-list">
        ${action('menuSetup', 'checklist', 'Set Up on Camera')}
        ${action('menuShare', 'share', 'Share as Text')}
        ${action('menuDuplicate', 'copy', 'Duplicate')}
        ${action('menuDelete', 'trash', 'Delete')}
      </div>`,
    };
  },
};

// Checklist (fullscreen sheet): one recipe, or a batch walking slot by slot

function checklistSections(state) {
  return state.sections.map((s) => {
    const recipe = store.get(s.recipeId);
    return recipe ? { ...s, recipe, cl: checklist(recipe, s.slot || null) } : null;
  }).filter(Boolean);
}

function checklistCounts(state) {
  const sections = checklistSections(state);
  let done = 0, total = 0;
  for (const s of sections) {
    for (const st of s.cl.steps) {
      total++;
      if (state.checked.includes(`${s.slot}:${st.id}`)) done++;
    }
  }
  return { sections, done, total };
}

VIEWS.checklist = {
  kind: 'sheet',
  variant: 'fullscreen',
  render(layer) {
    const st = layer.state;
    const { sections, done, total } = checklistCounts(st);
    const batch = sections.length > 1;
    const single = sections[0];
    const title = batch ? 'Load Camera' : single?.slot ? `Set ${single.slot} by Hand` : 'Set by Hand';
    const pct = total ? Math.round((done / total) * 100) : 0;
    const body = sections.map((s) => {
      const r = s.recipe;
      const keys = s.cl.steps.map((x) => `${s.slot}:${x.id}`);
      const sd = keys.filter((k) => st.checked.includes(k)).length;
      return `<section class="group">
        ${batch ? `<div class="caption"><span class="slot-big">${esc(s.slot)}</span><div class="grow"><div style="font-weight:700">${esc(r.name)}</div><div class="subtitle">${sd} of ${keys.length} done</div></div></div>`
          : `<div class="caption">${badge(r.filmSimulation)}<div><div style="font-weight:700">${esc(r.name)}</div><div class="subtitle">${s.slot ? `Into ${esc(s.slot)} on your X-T30 III` : 'On your X-T30 III'}</div></div></div>`}
        ${note(esc(s.cl.intro), '', 'camera')}
        <div class="list">${s.cl.steps.map((x) => {
          const key = `${s.slot}:${x.id}`;
          const on = st.checked.includes(key);
          return `<button type="button" class="row check-row${x.kind === 'slot' ? ' slot-step' : ''}" role="checkbox" aria-checked="${on}" data-act="check" data-key="${esc(key)}">
            <span class="ring">${icon('check')}</span><span class="grow"><div class="menu">${esc(x.menu)}</div><div class="val">${esc(x.value)}</div></span></button>`;
        }).join('')}</div>
        ${r.isoNote || r.exposureNote ? `<h3 class="group-header mt">On the Dials</h3><div class="list">${r.isoNote ? valueRow('ISO', r.isoNote) : ''}${r.exposureNote ? valueRow('Exposure Comp.', r.exposureNote) : ''}</div>` : ''}
        ${s.cl.outro ? `<p class="group-footer">${esc(s.cl.outro)}</p>` : ''}
      </section>`;
    }).join('');
    const all = total > 0 && done === total;
    const slots = sections.map((s) => s.slot).filter(Boolean);
    return {
      nav: {
        left: '<button type="button" class="btn btn-plain" data-act="checklistClose">Close</button>',
        title,
        right: `<button type="button" class="btn btn-plain" data-act="checklistReset" ${done ? '' : 'disabled'}>Reset</button>`,
      },
      body: `<div class="check-head"><div class="count"><span>${done} of ${total} done</span><span>${pct}%</span></div><div class="progress${all ? ' green' : ''}"><div style="width:${pct}%"></div></div></div>${body}`,
      footer: `<button type="button" class="btn btn-primary btn-big" data-act="checklistDone">${icon(all ? 'checkSeal' : 'check')} ${
        !slots.length ? 'Finished'
          : all ? (slots.length > 1 ? 'Done — All Slots Set' : `Done — ${slots[0]} Is Set`)
            : slots.length > 1 ? `Mark ${slots.length} Slots as Set` : `Mark ${slots[0]} as Set`}</button>`,
    };
  },
  async mount(layer) {
    try { layer.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  },
  unmount(layer) {
    try { layer.wakeLock?.release(); } catch { /* ignore */ }
    // Closed on purpose: keep the ticks for next time, but don't reopen it at launch.
    const p = store.loadProgress();
    if (p && p.key === layer.state.key) store.saveProgress({ ...p, closed: true });
  },
};

// Batch "Load Camera" planner (sheet)

VIEWS.batch = {
  kind: 'sheet',
  render(layer) {
    const plan = layer.state.plan;
    const n = Object.values(plan).filter(Boolean).length;
    const opts = (slot) => `<option value="">Leave as is</option>${store.recipes.map((r) => `<option value="${esc(r.id)}"${plan[slot] === r.id ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}`;
    return {
      nav: {
        left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>',
        title: 'Load Camera',
        right: `<button type="button" class="btn btn-plain bold" data-act="batchStart" ${n ? '' : 'disabled'}>Start${n ? ` (${n})` : ''}</button>`,
      },
      body: `
        ${note('Pick a recipe for each custom slot. One checklist then walks you through the camera slot by slot.', '', 'slots')}
        ${group({ header: 'Choose a recipe for each slot', body: CUSTOM_SLOTS.map((slot) => {
          const cur = store.slots[slot];
          const now = cur && store.get(cur.recipeID);
          return `<label class="row"><span class="slot-label-inline">${slot}</span><span class="grow"><select class="inline-select" data-input="planSlot" data-slot="${slot}" aria-label="Recipe for ${slot}">${opts(slot)}</select>${now && !plan[slot] ? `<div class="subtitle" style="text-align:right">Now: ${esc(now.name)}</div>` : ''}</span><span class="chev">${icon('chevUpDown')}</span></label>`;
        }).join(''), footer: 'Slots left as is aren’t touched.' })}
        ${group({ body: [
          actionRow('batchFill', 'starFill', 'Fill with Favorites', 'data-v="favorites"'),
          actionRow('batchFill', 'cards', 'Fill with Newest', 'data-v="newest"'),
          actionRow('batchClear', 'close', 'Clear', '', 'danger'),
        ].join('') })}`,
    };
  },
};

// Preview on a Photo (sheet). Rendered once; canvases are updated in place.

VIEWS.preview = {
  kind: 'sheet',
  static: true,
  needsRecipe: true,
  render(layer) {
    const r = store.get(layer.state.recipeId);
    const modes = [['before', 'Original'], ['split', 'Split'], ['after', 'Recipe']];
    return {
      nav: { title: 'Preview Look', right: '<button type="button" class="btn btn-plain bold" data-act="dismiss">Done</button>' },
      body: `
        <div class="compare" data-role="compare"><div class="placeholder"><span class="spinner"></span></div></div>
        <div class="segmented big" role="group" aria-label="Comparison">${modes.map(([id, label]) => `<button type="button" data-act="previewMode" data-v="${id}" aria-pressed="${layer.state.mode === id}">${label}</button>`).join('')}</div>
        <p class="hint" data-role="preview-hint"></p>
        <div class="caption">${badge(r.filmSimulation)}<div><div style="font-weight:600">${esc(r.name)}</div><div class="subtitle">${esc(sim(r.filmSimulation).name)}</div><div class="subtitle" data-role="preview-source">On the built-in sample</div></div></div>
        ${note('Approximate preview — your camera’s JPEG will differ. The camera develops from raw sensor data; this works on an already finished photo.', '', 'info')}
        <div data-role="preview-error"></div>`,
      footer: `<div class="split"><label class="btn btn-primary">${icon('photo')} <span data-role="choose-label">Choose Photo</span><input type="file" accept="image/*" class="sr-only" data-input="previewFile"></label><button type="button" class="btn" data-act="previewSample" data-role="sample-btn" hidden>Use Sample</button></div>`,
    };
  },
  mount(layer) {
    import('./look.js').then((look) => {
      layer.look = look;
      previewUseSample(layer);
    });
  },
};

const PREVIEW_PIXELS = 1200;
const PREVIEW_HINTS = {
  before: 'Your photo without the recipe.',
  split: 'Drag across the photo to move the divider.',
  after: 'Touch and hold the photo to see the original.',
};

function previewSetSource(layer, canvas, isSample) {
  layer.state.source = canvas;
  layer.state.isSample = isSample;
  const root = layer.el;
  $('[data-role="preview-source"]', root).textContent = isSample ? 'On the built-in sample' : 'On your photo';
  $('[data-role="choose-label"]', root).textContent = isSample ? 'Choose Photo' : 'Choose Another';
  $('[data-role="sample-btn"]', root).hidden = isSample;
  const box = $('[data-role="compare"]', root);
  box.innerHTML = '';
  canvas.className = 'before';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Original photo');
  const after = document.createElement('canvas');
  after.width = canvas.width; after.height = canvas.height;
  after.className = 'after';
  after.setAttribute('role', 'img');
  after.setAttribute('aria-label', 'Photo with the recipe applied');
  box.append(canvas, after);
  box.insertAdjacentHTML('beforeend', '<div class="divider" aria-hidden="true"></div><div class="handle" aria-hidden="true">⟷</div><span class="tag" style="left:.5rem" data-role="tag-left">Original</span><span class="tag" style="right:.5rem" data-role="tag-right">Recipe</span><span class="busy spinner" aria-hidden="true"></span>');
  layer.state.after = after;
  layer.state.rendered = false;
  previewApplyMode(layer);
  setTimeout(() => previewRender(layer), 30);
}

function previewRender(layer) {
  const { source, after } = layer.state;
  const r = store.get(layer.state.recipeId);
  if (!source || !after || !r || !layer.look) return;
  const t0 = performance.now();
  const ctx = source.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, source.width, source.height);
  const out = layer.look.renderPixels(img.data, source.width, source.height, r);
  after.getContext('2d').putImageData(new ImageData(out, source.width, source.height), 0, 0);
  layer.state.rendered = true;
  layer.state.renderMs = Math.round(performance.now() - t0);
  previewApplyMode(layer);
}

function previewApplyMode(layer) {
  const { mode, split, rendered, holding } = layer.state;
  const root = layer.el;
  const box = $('[data-role="compare"]', root);
  const after = layer.state.after;
  $('[data-role="preview-hint"]', root).textContent = PREVIEW_HINTS[mode];
  root.querySelectorAll('[data-act="previewMode"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === mode)));
  if (!after) return;
  const showAfter = rendered && (mode === 'split' || (mode === 'after' && !holding));
  after.style.display = showAfter ? '' : 'none';
  after.style.clipPath = mode === 'split' ? `inset(0 0 0 ${split * 100}%)` : 'none';
  const divider = $('.divider', box), handle = $('.handle', box);
  divider.hidden = handle.hidden = mode !== 'split' || !rendered;
  divider.style.left = handle.style.left = `${split * 100}%`;
  $('[data-role="tag-left"]', box).hidden = mode === 'after' && !holding;
  $('[data-role="tag-left"]', box).textContent = 'Original';
  $('[data-role="tag-right"]', box).hidden = mode === 'before' || (mode === 'after' && holding);
  $('.busy', box).hidden = rendered;
}

function previewUseSample(layer) {
  const look = layer.look;
  const c = document.createElement('canvas');
  c.width = PREVIEW_PIXELS; c.height = Math.round(PREVIEW_PIXELS * 1066 / 1600);
  look.drawSampleScene(c.getContext('2d'), c.width, c.height);
  previewSetSource(layer, c, true);
}

async function previewLoadFile(layer, file) {
  const errBox = $('[data-role="preview-error"]', layer.el);
  errBox.innerHTML = '';
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, PREVIEW_PIXELS / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    previewSetSource(layer, c, false);
  } catch {
    errBox.innerHTML = note('That photo couldn’t be loaded. Try a JPEG, PNG or HEIC photo.', 'warn', 'warn');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// MARK: - Flows

function openRecipe(id) {
  openLayer('detail', { recipeId: id });
}

function openEditor(recipe, isNew) {
  openLayer('editor', { draft: { ...recipe }, isNew });
}

function startReview(drafts) {
  if (!drafts.length) return;
  openLayer('review', { drafts: drafts.map((d) => ({ skip: true, ...d })), i: 0, added: [], skipped: 0 });
}

function startChecklist(sections) {
  const key = sections.map((s) => `${s.slot}|${s.recipeId}`).join(',');
  const saved = store.loadProgress();
  const checked = saved && saved.key === key ? saved.checked : [];
  const layer = openLayer('checklist', { key, sections, checked });
  saveChecklistProgress(layer);
}

function saveChecklistProgress(layer) {
  const { key, sections, checked } = layer.state;
  store.saveProgress({ key, sections, checked, at: Date.now() });
}

async function shareText(title, text) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied to the clipboard');
  } catch {
    toast('Couldn’t share or copy here.');
  }
}

function fileName(base) {
  const safe = String(base).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Film Recipes';
  return `${safe}.filmrecipes`;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function shareFile(json, name, { forceDownload = false } = {}) {
  const blob = new Blob([json], { type: 'application/json' });
  if (!forceDownload) {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;
      }
    }
  }
  download(blob, name);
  toast(`Saved “${name}”`);
}

function deleteRecipes(ids) {
  const names = ids.map((id) => store.get(id)?.name).filter(Boolean);
  store.delete(ids);
  refresh();
  toast(names.length === 1 ? `Deleted “${names[0]}”` : `Deleted ${plural(names.length, 'recipe')}`, {
    label: 'Undo',
    run: () => { store.undoDelete(); refresh(); },
  });
}

async function runOCR(layer, files) {
  const s = layer.state;
  s.busy = true; s.error = ''; s.message = 'Downloading text reader…'; s.fraction = 0;
  renderLayer(layer);
  let results;
  try {
    const ocr = await import('./ocr.js');
    results = await ocr.recognizeImages(files, ({ message, fraction }) => {
      if (!ui.layers.includes(layer)) return;
      const m = $('[data-role="ocr-msg"]', layer.el), bar = $('[data-role="ocr-bar"]', layer.el);
      if (m) m.textContent = message;
      if (bar) bar.style.width = `${Math.round((fraction || 0) * 100)}%`;
    });
  } catch (e) {
    s.busy = false;
    s.error = e?.message || 'The text reader couldn’t start.';
    if (ui.layers.includes(layer)) renderLayer(layer);
    return;
  }
  if (!ui.layers.includes(layer)) return; // cancelled
  const many = results.length > 1;
  const drafts = results.map((res, k) => ({
    result: parsePastedText(res.text, many ? `Imported Recipe ${k + 1}` : 'Imported Recipe'),
    imageURL: URL.createObjectURL(res.file),
  }));
  const good = drafts.filter((d) => hasSettings(d.result));
  for (const d of drafts) if (!good.includes(d)) URL.revokeObjectURL(d.imageURL);
  if (!good.length) {
    s.busy = false;
    s.error = 'We couldn’t find recipe settings in that image. Try a screenshot where the settings list is clearly visible — or copy its text with Live Text and use Paste Text.';
    renderLayer(layer);
    return;
  }
  closeLayer(layer, { silent: true });
  startReview(good);
  if (good.length < drafts.length) toast(`${plural(drafts.length - good.length, 'image')} had no recipe settings`);
}

async function loadLink(layer) {
  const s = layer.state;
  const raw = (s.url || '').trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) throw new Error();
  } catch {
    s.error = 'That doesn’t look like a web address.';
    s.blocked = false;
    renderLayer(layer);
    return;
  }
  s.url = url.href; s.host = url.hostname.replace(/^www\./, ''); s.busy = true; s.error = ''; s.blocked = false;
  renderLayer(layer);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  let html = null;
  try {
    const res = await fetch(url.href, { mode: 'cors', credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer', signal: ctl.signal });
    if (!res.ok) throw Object.assign(new Error(`The page answered with an error (${res.status}).`), { http: true });
    html = await res.text();
  } catch (e) {
    s.busy = false;
    if (e?.http) s.error = e.message;
    else s.blocked = true; // CORS refusal and network errors look the same from here
    if (ui.layers.includes(layer)) renderLayer(layer);
    return;
  } finally {
    clearTimeout(timer);
  }
  if (!ui.layers.includes(layer)) return;
  s.busy = false;
  const result = parseRecipeFromHTML(html);
  if (!result || !hasSettings(result)) {
    s.error = `We couldn’t find recipe settings on ${s.host}. Try a screenshot of the recipe instead.`;
    renderLayer(layer);
    return;
  }
  closeLayer(layer, { silent: true });
  startReview([{ result, sourceNote: s.host }]);
}

// MARK: - Actions (data-act)

const ACTIONS = {
  tab(el) {
    ui.tab = el.dataset.tab;
    renderTab();
    window.scrollTo(0, 0);
  },
  filter(el) {
    ui.filter = el.dataset.v;
    renderTab();
  },
  dismissInstall() {
    store.setPref('installTipDismissed', true);
    renderTab();
  },
  add() { openLayer('add'); },
  open(el) { openRecipe(el.dataset.id); },
  fav(el) {
    store.toggleFavorite(el.dataset.id);
    refresh();
  },
  cardMenu(el) { openLayer('cardMenu', { recipeId: el.dataset.id }); },
  menuSetup(el, layer) { closeLayer(layer, { silent: true }); openLayer('slotPicker', { recipeId: el.dataset.id }); },
  menuShare(el, layer) {
    const r = store.get(el.dataset.id);
    closeLayer(layer);
    if (r) shareText(r.name, recipeCard(r));
  },
  menuDuplicate(el, layer) {
    const r = store.get(el.dataset.id);
    closeLayer(layer, { silent: true });
    if (r) { const copy = store.duplicate(r); refresh(); toast(`Added “${copy.name}”`); }
  },
  menuDelete(el, layer) {
    closeLayer(layer, { silent: true });
    deleteRecipes([el.dataset.id]);
  },
  back(el, layer) { closeLayer(layer); },
  dismiss(el, layer) { closeLayer(layer); },

  // Detail
  edit(el) {
    const r = store.get(el.dataset.id);
    if (r) openEditor(r, false);
  },
  setup(el) { openLayer('slotPicker', { recipeId: el.dataset.id }); },
  preview(el) { openLayer('preview', { recipeId: el.dataset.id, mode: 'split', split: 0.5 }); },
  shareText(el) {
    const r = store.get(el.dataset.id);
    if (r) shareText(r.name, recipeCard(r));
  },
  shareFile(el) {
    const r = store.get(el.dataset.id);
    if (r) shareFile(store.exportJSON([r]), fileName(r.name));
  },
  duplicate(el) {
    const r = store.get(el.dataset.id);
    if (!r) return;
    const copy = store.duplicate(r);
    refresh();
    toast(`Added “${copy.name}”`);
  },
  delete(el, layer) {
    closeLayer(layer, { silent: true });
    deleteRecipes([el.dataset.id]);
  },

  // Editor & review form
  set(el, layer) {
    setDraftValue(layer, el.dataset.k, el.dataset.v);
    renderLayer(layer);
  },
  step(el, layer) {
    const r = draftOf(layer);
    const k = el.dataset.k;
    const [lo, hi] = STEP_LIMITS[k];
    r[k] = Math.min(hi, Math.max(lo, Math.round((r[k] + Number(el.dataset.d)) * 2) / 2));
    renderLayer(layer);
  },
  saveEditor(el, layer) {
    const { draft, isNew } = layer.state;
    if (!draft.name.trim()) return;
    const saved = isNew ? store.add(clampRecipe(draft)) : store.update(clampRecipe(draft));
    closeLayer(layer);
    if (isNew) openRecipe(saved.id);
  },

  // Add flows
  addPaste(el, layer) {
    const text = layer?.view === 'paste' ? layer.state.text : '';
    if (layer) closeLayer(layer, { silent: true });
    openLayer('paste', { text });
  },
  addOCR(el, layer) { closeLayer(layer, { silent: true }); openLayer('ocr', {}); },
  addLink(el, layer) { closeLayer(layer, { silent: true }); openLayer('link', { url: '' }); },
  addBlank(el, layer) {
    closeLayer(layer, { silent: true });
    openEditor(newRecipe(), true);
  },
  async pasteClipboard(el, layer) {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) return toast('The clipboard is empty.');
      layer.state.text = t;
      renderLayer(layer);
    } catch {
      toast('Touch and hold in the box, then tap Paste.');
      $('[data-input="pasteText"]', layer.el)?.focus();
    }
  },
  pasteClear(el, layer) { layer.state.text = ''; renderLayer(layer); },
  pasteToLink(el, layer) {
    const url = findWebURL(layer.state.text);
    closeLayer(layer, { silent: true });
    const l = openLayer('link', { url: url?.href || '' });
    loadLink(l);
  },
  pasteReview(el, layer) {
    const res = pasteResult(layer.state.text);
    if (!res || !hasSettings(res)) return;
    closeLayer(layer, { silent: true });
    startReview([{ result: res }]);
  },
  async linkPaste(el, layer) {
    try {
      const t = await navigator.clipboard.readText();
      const u = findWebURL(t);
      layer.state.url = u ? u.href : t.trim();
      renderLayer(layer);
    } catch {
      $('[data-input="linkUrl"]', layer.el)?.focus();
    }
  },
  linkLoad(el, layer) { loadLink(layer); },

  // Review
  useName(el, layer) {
    const d = layer.state.drafts[layer.state.i];
    const line = d.result.unrecognizedLines[Number(el.dataset.k)] || '';
    d.result.recipe.name = line.replace(/^[\s:–\-—•*#|\t]+|[\s:–\-—•*#|\t]+$/g, '').slice(0, 60);
    renderLayer(layer);
  },
  reviewNext(el, layer) {
    const st = layer.state;
    const d = st.drafts[st.i];
    const r = d.result.recipe;
    const dup = findDuplicate(r, store.recipes);
    if (dup && d.skip) st.skipped++;
    else st.added.push(store.add({ ...clampRecipe(r), name: r.name.trim() || 'Imported Recipe', id: newId(), createdAt: isoNow() }));
    if (st.i < st.drafts.length - 1) {
      st.i++;
      renderLayer(layer);
      layer.el.querySelector('.scroller').scrollTop = 0;
      refresh();
      return;
    }
    closeLayer(layer);
    const msg = [st.added.length ? `Added ${plural(st.added.length, 'recipe')}` : '', st.skipped ? `skipped ${plural(st.skipped, 'duplicate')}` : '']
      .filter(Boolean).join(', ');
    if (msg) toast(msg.charAt(0).toUpperCase() + msg.slice(1));
    if (st.added.length === 1) { ui.tab = 'recipes'; renderTab(); openRecipe(st.added[0].id); }
  },

  // Slots & checklist
  pickSlot(el, layer) {
    const recipeId = layer.state.recipeId;
    closeLayer(layer, { silent: true });
    startChecklist([{ slot: el.dataset.slot || '', recipeId }]);
  },
  check(el, layer) {
    const key = el.dataset.key;
    const st = layer.state;
    const adding = !st.checked.includes(key);
    st.checked = adding ? [...st.checked, key] : st.checked.filter((k) => k !== key);
    saveChecklistProgress(layer);
    // A slot counts as set the moment its last step is ticked.
    if (adding) {
      const section = checklistSections(st).find((s) => key.startsWith(`${s.slot}:`));
      if (section?.slot && section.cl.steps.every((x) => st.checked.includes(`${section.slot}:${x.id}`))) {
        store.recordSlot(section.slot, section.recipe);
        toast(`${section.slot} now holds “${section.recipe.name}”`);
      }
    }
    renderLayer(layer);
    renderTab();
  },
  checklistReset(el, layer) {
    layer.state.checked = [];
    saveChecklistProgress(layer);
    renderLayer(layer);
  },
  checklistClose(el, layer) { closeLayer(layer); },
  checklistDone(el, layer) {
    const st = layer.state;
    const slotted = checklistSections(st).filter((s) => s.slot);
    const unfinished = slotted.filter((s) => !s.cl.steps.every((x) => st.checked.includes(`${s.slot}:${x.id}`)));
    if (unfinished.length) {
      const names = unfinished.map((s) => s.slot).join(', ');
      if (!confirm(`${names} ${unfinished.length > 1 ? 'aren’t' : 'isn’t'} finished yet. Mark ${unfinished.length > 1 ? 'them' : 'it'} as set anyway?`)) return;
    }
    for (const s of slotted) store.recordSlot(s.slot, s.recipe);
    store.saveProgress(null);
    closeLayer(layer);
    if (slotted.length === 1) toast(`${slotted[0].slot} now holds “${slotted[0].recipe.name}”`);
    else if (slotted.length) toast(`${plural(slotted.length, 'slot')} set — see My Camera`);
  },
  slotTap(el) {
    const slot = el.dataset.slot;
    if (store.slots[slot]) openLayer('slotMenu', { slot });
    else openLayer('recipePicker', { slot });
  },
  slotOpen(el, layer) { closeLayer(layer, { silent: true }); openRecipe(el.dataset.id); },
  slotAgain(el, layer) {
    closeLayer(layer, { silent: true });
    startChecklist([{ slot: el.dataset.slot, recipeId: el.dataset.id }]);
  },
  slotReplace(el, layer) { closeLayer(layer, { silent: true }); openLayer('recipePicker', { slot: el.dataset.slot }); },
  slotClear(el, layer) {
    store.clearSlot(el.dataset.slot);
    closeLayer(layer);
    toast(`Cleared ${el.dataset.slot}`);
  },
  pickRecipeForSlot(el, layer) {
    const slot = layer.state.slot;
    closeLayer(layer, { silent: true });
    startChecklist([{ slot, recipeId: el.dataset.id }]);
  },

  // Batch
  openBatch() { openLayer('batch', { plan: {} }); },
  batchFill(el, layer) {
    const list = el.dataset.v === 'favorites' ? store.recipes.filter((r) => r.isFavorite) : store.recipes;
    if (!list.length) { toast(el.dataset.v === 'favorites' ? 'No favorites yet — tap the star on a recipe.' : 'No recipes yet.'); return; }
    layer.state.plan = {};
    list.slice(0, 7).forEach((r, k) => { layer.state.plan[CUSTOM_SLOTS[k]] = r.id; });
    renderLayer(layer);
  },
  batchClear(el, layer) { layer.state.plan = {}; renderLayer(layer); },
  batchStart(el, layer) {
    const sections = CUSTOM_SLOTS.filter((s) => layer.state.plan[s]).map((slot) => ({ slot, recipeId: layer.state.plan[slot] }));
    if (!sections.length) return;
    closeLayer(layer, { silent: true });
    startChecklist(sections);
  },

  // Preview
  previewMode(el, layer) {
    layer.state.mode = el.dataset.v;
    previewApplyMode(layer);
  },
  previewSample(el, layer) {
    if (layer.look) previewUseSample(layer);
  },

  // Settings
  exportShare() { shareFile(store.exportJSON(), fileName(`Film Recipes ${isoNow().slice(0, 10)}`)); },
  exportDownload() { shareFile(store.exportJSON(), fileName(`Film Recipes ${isoNow().slice(0, 10)}`), { forceDownload: true }); },
  shareLibraryText() {
    shareText('My Fujifilm Recipes', store.recipes.map(recipeCard).join('\n\n———\n\n'));
  },
  restoreStarters() {
    const n = store.restoreStarters();
    refresh();
    toast(n ? `Restored ${plural(n, 'starter recipe')}` : 'All starter recipes are already in your library');
  },
};

// MARK: - Inputs (data-input)

const INPUTS = {
  search(el) {
    ui.search = el.value;
    $('#grid').innerHTML = gridHTML();
  },
  name(el, layer) {
    const r = draftOf(layer);
    r.name = el.value;
    const cam = $('[data-role="camname"]', layer.el);
    if (cam) cam.textContent = cameraName(r.name);
    const save = $('[data-role="save"]', layer.el);
    if (save) save.disabled = !r.name.trim();
  },
  text(el, layer) {
    draftOf(layer)[el.dataset.k] = el.value;
  },
  setSelect(el, layer) {
    setDraftValue(layer, el.dataset.k, el.value);
    renderLayer(layer);
  },
  range(el, layer) {
    const r = draftOf(layer);
    const k = el.dataset.k;
    r[k] = Number(el.value);
    const num = $(`[data-role="num-${k}"]`, layer.el);
    if (num) { num.textContent = signed(r[k]); num.classList.toggle('on', r[k] !== 0); }
    el.setAttribute('aria-valuetext', signed(r[k]));
  },
  skipDup(el, layer) {
    layer.state.drafts[layer.state.i].skip = el.checked;
    renderLayer(layer);
  },
  pasteText(el, layer) {
    layer.state.text = el.value;
    clearTimeout(layer.parseTimer);
    layer.parseTimer = setTimeout(() => {
      $('[data-role="paste-preview"]', layer.el).innerHTML = pastePreviewHTML(layer);
      const res = pasteResult(layer.state.text);
      $('[data-role="review"]', layer.el).disabled = !(res && hasSettings(res));
    }, 120);
  },
  ocrFiles(el, layer) {
    const files = [...(el.files || [])];
    el.value = '';
    if (files.length) runOCR(layer, files);
  },
  linkUrl(el, layer) { layer.state.url = el.value; },
  planSlot(el, layer) {
    layer.state.plan[el.dataset.slot] = el.value || undefined;
    renderLayer(layer);
  },
  previewFile(el, layer) {
    const f = el.files?.[0];
    el.value = '';
    if (f) previewLoadFile(layer, f);
  },
  async importFile(el) {
    const f = el.files?.[0];
    el.value = '';
    if (!f) return;
    try {
      if (await isZip(f)) {
        toast('Importing recipes and photos…', null, 600000);
        const r = await store.importPack(f, (n, of) => toast(`Importing photos… ${n} of ${of}`, null, 600000));
        ui.tab = 'recipes';
        refresh();
        scrollTo(0, 0);
        toast(`Added ${plural(r.added, 'recipe')} and ${plural(r.photos, 'photo')}${r.updated ? `, updated ${r.updated}` : ''}`);
        return;
      }
      const { added, skipped } = store.importJSON(await f.text());
      refresh();
      toast(added || skipped
        ? `Imported ${plural(added, 'recipe')}${skipped ? `, skipped ${plural(skipped, 'duplicate')}` : ''}`
        : 'That file has no recipes.');
    } catch (e) {
      toast(e?.message || 'That file couldn’t be imported.');
    }
  },
};

// MARK: - Event wiring

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
  const fn = ACTIONS[el.dataset.act];
  if (!fn) return;
  ev.preventDefault();
  fn(el, layerOf(el), ev);
});

const CHANGE_TYPES = new Set(['select-one', 'file', 'checkbox']);
function onInput(ev) {
  const el = ev.target;
  const name = el?.dataset?.input;
  if (!name || !INPUTS[name]) return;
  const isChangeType = CHANGE_TYPES.has(el.type);
  if ((ev.type === 'change') !== isChangeType) return;
  INPUTS[name](el, layerOf(el), ev);
}
document.addEventListener('input', onInput);
document.addEventListener('change', onInput);

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && topLayer()) {
    closeLayer(topLayer());
  } else if (ev.key === 'Enter' && ev.target?.dataset?.input === 'linkUrl') {
    ev.preventDefault();
    loadLink(layerOf(ev.target));
  }
});

$('#toast button').addEventListener('click', () => {
  const run = toastAction;
  toastAction = null;
  $('#toast').classList.remove('show');
  run?.();
});

// Split-view dragging and press-and-hold on the preview.
function comparePointer(ev) {
  const box = ev.target.closest?.('[data-role="compare"]');
  if (!box) return null;
  const layer = layerOf(box);
  return layer && layer.view === 'preview' ? { box, layer } : null;
}
document.addEventListener('pointerdown', (ev) => {
  const hit = comparePointer(ev);
  if (!hit) return;
  const { box, layer } = hit;
  const st = layer.state;
  box.setPointerCapture?.(ev.pointerId);
  const move = (e) => {
    if (st.mode !== 'split') return;
    const rect = box.getBoundingClientRect();
    st.split = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    previewApplyMode(layer);
  };
  if (st.mode === 'after') { st.holding = true; previewApplyMode(layer); }
  move(ev);
  const up = () => {
    st.holding = false;
    previewApplyMode(layer);
    box.removeEventListener('pointermove', move);
    box.removeEventListener('pointerup', up);
    box.removeEventListener('pointercancel', up);
  };
  box.addEventListener('pointermove', move);
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
});

// MARK: - Start

store.load();
watchPhotos(document.body);
renderTab();

// Pick up a checklist that was in progress when the app was closed (iOS often
// unloads home-screen apps while you're busy with the camera).
const progress = store.loadProgress();
if (progress && !progress.closed && Date.now() - progress.at < 12 * 3600 * 1000 && progress.checked?.length &&
    progress.sections?.every((s) => store.get(s.recipeId))) {
  openLayer('checklist', { key: progress.key, sections: progress.sections, checked: progress.checked });
  toast('Picked up where you left off');
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !new URLSearchParams(location.search).has('nosw')) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// Expose a tiny hook for automated screenshots/tests (no effect on normal use).
window.__filmRecipes = { ui, store, openLayer, openRecipe, startChecklist, startReview, refresh, ACTIONS };
