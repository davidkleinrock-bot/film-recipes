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
import { parsePastedText, findWebURL } from './extractor.js';
import { findDuplicate } from './duplicates.js';
import { checklist, isDialSlot } from './guided.js';
import { store } from './store.js';
import { gradient } from './theme.js';
import { icon } from './icons.js';
import { photoURL } from './photos.js';
import { FIRST_ROUND, nextRecipe, readSwipes, joinVotes } from './taste.js';
import { OPENERS, nextScreen, readPicks } from './picks.js';
import { native, post, openNative, haptic, shareNative, shareFileNative, onNativeChange, onUpdateStatus } from './native.js';

const CAMERA = 'Fujifilm X-T30 III';

// MARK: - Utilities

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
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
  { id: 'taste', label: 'My Taste', icon: 'heart' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];

function renderTabbar() {
  $('.tabbar').innerHTML = TABS.map((t) => `<button type="button" role="tab" data-act="tab" data-tab="${t.id}" aria-selected="${ui.tab === t.id}">${icon(t.icon)}<span>${t.label}</span></button>`).join('');
}

function renderTab() {
  renderTabbar();
  const view = $('#tabview');
  const html = ui.tab === 'recipes' ? libraryView() : ui.tab === 'taste' ? tasteView() : ui.tab === 'camera' ? cameraView() : settingsView();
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
  return `<img data-photo="${esc(key)}" src="${esc(photoURL(key))}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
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
  return `
  <div class="large-title-row"><h1 class="large-title">Recipes</h1>
    <button type="button" class="icon-btn" data-act="add" aria-label="Add Recipe">${icon('plus')}</button></div>
  <label class="search">${icon('search')}<span class="sr-only">Search recipes</span><input type="search" data-input="search" placeholder="Search" value="${esc(ui.search)}" autocomplete="off" autocorrect="off" enterkeyhint="search"></label>
  <div class="segmented filters" role="group" aria-label="Filter">${filters.map(([id, label]) => `<button type="button" data-act="filter" data-v="${id}" aria-pressed="${ui.filter === id}">${label}</button>`).join('')}</div>
  <div id="grid">${gridHTML()}</div>`;
}

// MARK: My Taste

const voteCount = () => joinVotes(store.swipes, store.recipes).length;

const picksDone = () => store.picks.filter((e) => !e.removed);
const simLabel = (id) => (id === 'bw' ? 'Black & White' : sim(id).name);
const savedNote = () => 'Every pick is saved on this iPhone.';

function picksIntro() {
  const n = picksDone().length;
  return `<div class="taste-intro">
    <h2>${n ? `${n} of ${OPENERS.length} done` : 'Tap your favorites'}</h2>
    <p>Three photos a screen. Tap your favorite, then your second. After ${OPENERS.length} you get recipes to shoot. Keep going as long as you want and the photos adapt to you.</p>
    <button type="button" class="btn btn-primary btn-big" data-act="picksStart">${n ? 'Keep Going' : 'Start'}</button>
    <p class="group-footer center">${savedNote()}</p>
  </div>`;
}

function picksResults(t) {
  const go = `<button type="button" class="btn btn-primary btn-big" data-act="picksStart">${icon('heart')} Keep Picking</button><p class="group-footer center mb">${plural(t.count, 'screen')} so far. ${savedNote()}</p>`;
  if (!t.top.length) return `<div class="taste-intro"><h2>No favorites yet</h2><p>Keep going until something catches your eye.</p></div>${go}`;
  const s = t.typical;
  return `
  <h2 class="taste-line">${t.words.length ? `You like it ${esc(t.words.join(', '))}.` : 'No single look stands out yet.'}</h2>
  ${go}
  <h2 class="group-header">Shoot these three · tap for settings</h2>
  ${t.top.map(({ recipe: r, photo }) => `<button type="button" class="pick-card" data-act="open" data-id="${esc(r.id)}">${photoHTML(photo)}<span class="pick-name"><b>${esc(r.name)}</b><span class="subtitle">${esc(sim(r.filmSimulation).name)}</span></span>${icon('chevRight')}</button>`).join('')}
  ${group({ header: 'Your film sims, best first', body: t.sims.map((x) => `<button type="button" class="row" data-act="openSim" data-id="${esc(x.id)}">${badge(x.id === 'bw' ? 'acros' : x.id)}<span class="grow">${esc(simLabel(x.id))}</span><span class="value">1st in ${x.won} of ${x.shown}</span><span class="chev">${icon('chevRight')}</span></button>`).join(''), footer: 'Tap one for its recipes, best match first.' })}
  ${s ? group({
    header: 'Typical settings in your color picks',
    body: [
      valueRow('Highlight', signed(s.highlight)), valueRow('Shadow', signed(s.shadow)), valueRow('Color', signed(s.color)),
      valueRow('Dynamic Range', drName(s.dynamicRange)), valueRow('WB Shift', `${signed(s.wbShiftRed)} Red, ${signed(s.wbShiftBlue)} Blue`),
      valueRow('Color Chrome Effect', effectName(s.colorChrome)), valueRow('Color Chrome FX Blue', effectName(s.colorChromeFXBlue)),
      valueRow('Clarity', signed(s.clarity)), valueRow('Grain Effect', grainName(s.grain)),
    ].join(''),
    footer: 'The middle or most common value across those recipes. It gets steadier the more you pick, and shooting the recipes will tell you the most.',
  }) : ''}
  <button type="button" class="btn btn-big mb" data-act="picksShare">${icon('share')} Share Results</button>
  ${t.more.length ? `<h2 class="group-header">More like these</h2><div class="grid mb">${t.more.map(cardHTML).join('')}</div>` : ''}`;
}

function picksText(t) {
  const s = t.typical;
  return [
    `My Fujifilm taste, from ${plural(t.count, 'ranked screen')}`, '',
    `Look: ${t.words.join(', ') || 'nothing clear yet'}`,
    `Recipes to shoot: ${t.top.map((x) => x.recipe.name).join(', ')}`,
    `Film sims, best first: ${t.sims.map((x) => `${simLabel(x.id)} ${x.won}/${x.shown}`).join(', ')}`,
    `All picks: ${t.picked.map((r) => r.name).join(', ')}`,
    s ? `Typical: Highlight ${signed(s.highlight)}, Shadow ${signed(s.shadow)}, Color ${signed(s.color)}, ${drName(s.dynamicRange)}, WB shift R ${signed(s.wbShiftRed)} B ${signed(s.wbShiftBlue)}, Clarity ${signed(s.clarity)}` : '',
  ].filter((x, i) => x || i === 1).join('\n');
}

function tasteView() {
  const res = readPicks(store.picks, store.recipes);
  const n = voteCount();
  const t = readSwipes(store.swipes, store.recipes);
  return `<div class="large-title-row"><h1 class="large-title">My Taste</h1></div>
  ${res ? picksResults(res) : picksIntro()}
  ${group({
    header: 'Discover recipes',
    body: actionRow('tasteStart', 'heart', n ? 'Keep Swiping' : 'Swipe on Recipe Photos') + (n ? actionRow('tasteReset', 'undo', 'Clear Swipes') : ''),
    footer: t ? `${t.liked.length} likes in ${plural(n, 'swipe')}.` : `${n ? `${n} of ${FIRST_ROUND} swiped. ` : ''}Suggests recipes from the ones you like.`,
  })}
  ${t?.tryNext.length ? `<h2 class="group-header">Try these next</h2><div class="grid mb">${t.tryNext.map(cardHTML).join('')}</div>` : ''}
  ${t ? `<h2 class="group-header">Recipes you liked</h2><div class="grid mb">${t.liked.slice(-12).reverse().map(cardHTML).join('')}</div>` : ''}`;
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

/** C1–C7: what will be sent, or what's there now. Tapping always means "choose a recipe". */
function planRow(slot) {
  const next = store.get(store.plan[slot]);
  const a = store.slots[slot];
  const now = a ? store.get(a.recipeID)?.name || a.recipeName : '';
  return `<button type="button" class="row" data-act="planTap" data-slot="${slot}">
    <span class="slot-label-inline">${slot}</span>
    ${next ? badge(next.filmSimulation) : ''}
    <span class="grow">${next ? `<div>${esc(next.name)}</div><div class="subtitle accent-text">Ready to send</div>`
      : now ? `<div class="muted">${esc(now)}</div><div class="subtitle">On the camera</div>` : '<span class="muted">Choose a recipe</span>'}</span>
    <span class="chev">${icon('chevRight')}</span></button>`;
}

function cameraView() {
  const n = store.planned().length;
  return `
  <div class="large-title-row"><h1 class="large-title">Camera</h1></div>
  ${group({ header: 'Pick now, plug in later', body: CUSTOM_SLOTS.map(planRow).join('') })}
  <button type="button" class="btn btn-primary btn-big" data-act="openNative" data-v="load" ${n ? '' : 'disabled'}>${icon('camera')} ${n ? `Send ${plural(n, 'Recipe')}` : 'Send to Camera'}</button>
  <p class="group-footer center mb">${n ? 'Plug in the camera any time. Your picks stay here until they’re sent.' : 'Tap a slot to choose its recipe. The camera doesn’t need to be plugged in.'}</p>
  ${group({ body: [
    actionRow('planFill', 'starFill', 'Fill with Favorites'),
    n ? actionRow('planClear', 'close', 'Clear My Picks', '', 'danger') : '',
  ].join('') })}
  ${group({ header: 'More', body: [
    actionRow('openNative', 'camera', 'See What’s on the Camera', 'data-v="camera"'),
    actionRow('openNative', 'gear', 'Connection Settings', 'data-v="settings"'),
  ].join('') })}
  ${group({ header: 'Film Simulation Dial (by hand)', body: DIAL_SLOTS.map(slotRow).join(''), footer: 'FS1–FS3 remember a recipe when MENU › IMAGE QUALITY SETTING › FS RECIPE is on.' })}`;
}

// MARK: Settings

let updateNote = '';

function settingsView() {
  return `
  <div class="large-title-row"><h1 class="large-title">Settings</h1></div>
  ${group({
    header: 'Updates',
    body: valueRow('Screens', `Version ${native.web}`) + valueRow('App', native.build) + actionRow('checkUpdate', 'download', 'Check for Updates'),
    footer: esc(updateNote) || 'New screens download by themselves when you open the app and show the next time you open it.',
  })}
  ${group({
    header: 'Library',
    body: [
      `<label class="row accent">${icon('upload', 'icon row-icon')}<span class="grow">Import Recipes File</span><input type="file" class="sr-only" data-input="importFile"></label>`,
      actionRow('exportShare', 'share', 'Share Library as File'),
      actionRow('shareLibraryText', 'text', 'Share Library as Text'),
      actionRow('restoreStarters', 'cards', 'Add Starter Recipes'),
    ].join(''),
    footer: `${plural(store.recipes.length, 'recipe')}, saved on this iPhone and in its backup. You can also find them in Files › On My iPhone › Film Recipes.`,
  })}
  ${group({
    header: 'Camera',
    body: valueRow('My Camera', CAMERA) + actionRow('openNative', 'gear', 'Cable, Demo Camera and Diagnostics', 'data-v="settings"'),
  })}
  ${group({
    header: 'About',
    raw: true,
    body: note('No accounts, no analytics, no tracking. The only thing the app downloads by itself is new screens from your GitHub site. Photo previews are approximate. Not affiliated with or endorsed by FUJIFILM Corporation.', '', 'shield'),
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
        ? selectRow('Temperature', 'kelvin', r.whiteBalance, [...new Set([...KELVIN_STEPS, r.whiteBalance])].sort((a, b) => b - a).map((k) => ({ id: k, name: `${k}K` })))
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
        actionRow('setup', 'checklist', 'Set Up by Hand', `data-id="${esc(r.id)}"`),
        actionRow('preview', 'photo', 'Preview on a Photo', `data-id="${esc(r.id)}"`),
        actionRow('shareText', 'share', 'Share as Text', `data-id="${esc(r.id)}"`),
        actionRow('duplicate', 'copy', 'Duplicate', `data-id="${esc(r.id)}"`),
        actionRow('delete', 'trash', 'Delete Recipe', `data-id="${esc(r.id)}"`, 'danger'),
      ].join('') })}`;
    return {
      nav: {
        left: `<button type="button" class="back-btn" data-act="back">${icon('chevLeft')}<span>${{ taste: 'My Taste', camera: 'Camera' }[ui.tab] || 'Recipes'}</span></button>`,
        title: r.name,
        right: `<button type="button" class="icon-btn" data-act="fav" data-id="${esc(r.id)}" aria-pressed="${r.isFavorite}" aria-label="${r.isFavorite ? 'Unfavorite' : 'Favorite'}">${icon(r.isFavorite ? 'starFill' : 'star')}</button>
                <button type="button" class="btn btn-plain bold" data-act="edit" data-id="${esc(r.id)}">Edit</button>`,
      },
      body,
      footer: `<button type="button" class="btn btn-primary btn-big" data-act="send" data-id="${esc(r.id)}">${icon('camera')} Put on Camera</button>`,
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
        ${action('addPhotos', 'photo', 'From Screenshots', 'Pick screenshots of recipes. The text is read on your iPhone.')}
        ${action('addClipboard', 'copy', 'From the Clipboard', 'A copied screenshot, recipe text or link.')}
        ${action('addPaste', 'text', 'Paste or Type Text', 'From a website, message or note.')}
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
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: 'Set Up by Hand' },
      body: `
        <div class="caption">${badge(r.filmSimulation)}<div><div style="font-weight:600">${esc(r.name)}</div><div class="subtitle">Where should it go on your X-T30 III?</div></div></div>
        ${group({ header: 'Custom Settings', raw: true, body: `<div class="slot-grid">${CUSTOM_SLOTS.map((s) => slotTile(s, 'pickSlot')).join('')}</div>`, footer: 'C1–C7 hold every image setting plus a name. You pick them from the Q menu.' })}
        ${group({ header: 'Film Simulation Dial', raw: true, body: `<div class="slot-grid">${DIAL_SLOTS.map((s) => slotTile(s, 'pickSlot')).join('')}</div>`, footer: 'FS1–FS3 sit on the film simulation dial and need FS RECIPE turned on.' })}
        ${group({ body: actionRow('pickSlot', 'checklist', 'Just the Settings, No Slot', 'data-slot=""') })}
        ${note('The checklist follows the camera’s menu order. Tap each row as you go. With a USB-C cable, Put on Camera does this for you.', 'info', 'info')}`,
    };
  },
};

// Which slot should this recipe go in? (sheet) Works with no camera connected.

VIEWS.planPicker = {
  kind: 'sheet',
  needsRecipe: true,
  render(layer) {
    const r = store.get(layer.state.recipeId);
    const tile = (slot) => {
      const next = store.get(store.plan[slot]);
      const a = store.slots[slot];
      const now = a ? store.get(a.recipeID)?.name || a.recipeName : '';
      return `<button type="button" class="slot-tile" data-act="planPick" data-slot="${slot}"><span class="slot-label">${slot}</span><span class="slot-what">${next ? `Next: ${esc(next.name)}` : now ? `Now: ${esc(now)}` : 'Free'}</span></button>`;
    };
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: 'Which Slot?' },
      body: `
        <div class="caption">${badge(r.filmSimulation)}<div><div style="font-weight:600">${esc(r.name)}</div><div class="subtitle">The camera doesn’t need to be plugged in yet.</div></div></div>
        ${group({ raw: true, body: `<div class="slot-grid">${CUSTOM_SLOTS.map(tile).join('')}</div>` })}
        ${group({ body: actionRow('sendNow', 'camera', 'Send Just This One Now', `data-id="${esc(r.id)}"`) })}`,
    };
  },
};

// Pick a recipe for a slot (sheet)

function pickerRows(q) {
  const find = q.trim().toLowerCase();
  const list = store.recipes.filter((r) => !find || `${r.name}\n${sim(r.filmSimulation).name}`.toLowerCase().includes(find));
  return list.length
    ? group({ body: list.map((r) => `<button type="button" class="row" data-act="pickRecipeForSlot" data-id="${esc(r.id)}">${badge(r.filmSimulation)}<span class="grow"><div>${esc(r.name)}</div><div class="subtitle">${esc(sim(r.filmSimulation).name)}</div></span><span class="chev">${icon('chevRight')}</span></button>`).join('') })
    : '<p class="muted center">Nothing matches.</p>';
}

VIEWS.recipePicker = {
  kind: 'sheet',
  static: true,
  render(layer) {
    return {
      nav: { left: '<button type="button" class="btn btn-plain" data-act="dismiss">Cancel</button>', title: `Recipe for ${layer.state.slot}` },
      body: `<label class="search">${icon('search')}<span class="sr-only">Search recipes</span><input type="search" data-input="pickerSearch" placeholder="Search recipes or film sims" autocomplete="off" autocorrect="off" enterkeyhint="search"></label>${layer.state.plan && store.plan[layer.state.slot] ? group({ body: actionRow('planRemove', 'close', `Don’t Change ${layer.state.slot}`, '', 'danger') }) : ''}<div data-role="picker">${pickerRows('')}</div>`,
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
        ${action('menuSend', 'camera', 'Put on Camera')}
        ${action('menuSetup', 'checklist', 'Set Up by Hand')}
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

// All recipes on one film sim, best match first (page)

VIEWS.simList = {
  kind: 'page',
  render(layer) {
    const id = layer.state.sim;
    const ranked = readPicks(store.picks, store.recipes)?.ranked || store.recipes;
    const list = ranked.filter((r) => (id === 'bw' ? isMonochrome(r.filmSimulation) : r.filmSimulation === id));
    return {
      nav: { left: `<button type="button" class="back-btn" data-act="back">${icon('chevLeft')}<span>My Taste</span></button>`, title: simLabel(id) },
      body: `<div class="grid">${list.map(cardHTML).join('')}</div>`,
    };
  },
};

// Quick picks (page)

VIEWS.picks = {
  kind: 'page',
  variant: 'picks',
  static: true,
  render() {
    return {
      nav: {
        left: `<button type="button" class="back-btn" data-act="back">${icon('chevLeft')}<span>Done</span></button>`,
        title: '',
        right: `<button type="button" class="icon-btn" data-act="picksUndo" data-role="undo" aria-label="Undo last pick">${icon('undo')}</button>`,
      },
      body: '<p class="trio-ask" data-role="ask" aria-live="polite">Tap your favorite</p><div class="trio" data-role="trio"></div>',
      footer: '<button type="button" class="btn btn-plain btn-big" data-act="picksTap" data-v="-1">None of these</button>',
    };
  },
  mount(layer) { picksShow(layer); },
};

/** Show the 1, 2, 3 on the photos and what to do next. */
function picksRanks(layer) {
  const { order, el } = layer;
  el.querySelectorAll('.trio button').forEach((b, i) => {
    const at = order.indexOf(i);
    b.classList.toggle('ranked', at >= 0);
    b.dataset.rank = at >= 0 ? String(at + 1) : '';
    b.setAttribute('aria-label', `Photo ${i + 1}${at >= 0 ? `, ranked ${at + 1}` : ''}`);
  });
  $('[data-role="ask"]', el).textContent = order.length ? 'Now your second' : 'Tap your favorite';
  $('.bottom-bar button', el).textContent = order.length ? 'Can’t rank the other two' : 'None of these';
}

/** Log the screen: a full ranking, just a favorite, or none. */
function picksSave(layer) {
  layer.busy = true;
  const { order, screen } = layer;
  const t = Date.now();
  store.setPicks([...store.picks, {
    id: `${t}-${Math.random().toString(36).slice(2, 8)}`, t, theme: screen.theme, shown: screen.shown,
    pick: order.length ? order[0] : -1,
    ...(order.length === 3 ? { rank: [...order] } : {}),
    recipes: screen.shown.map((p) => store.recipes.find((r) => r.photos?.includes(p))?.name || ''),
  }]);
  layer.screen = null;
  const n = picksDone().length;
  if (n === OPENERS.length) { setTimeout(() => { closeLayer(layer); scrollTo(0, 0); }, 420); return; }
  if (n % 10 === 0) toast(`${n} screens. Your results are updated.`, null, 1800);
  setTimeout(() => picksShow(layer), order.length === 3 ? 380 : 120);
}

/** Resolves once a photo can be drawn, so three never pop in one by one. */
function ready(url) {
  const img = new Image();
  img.src = url;
  return img.decode().then(() => url);
}

async function picksShow(layer) {
  const n = picksDone().length;
  layer.busy = true;
  layer.screen ||= nextScreen(store.picks, store.recipes);
  $('[data-role="undo"]', layer.el).disabled = !n;
  layer.order = [];
  const box = $('[data-role="trio"]', layer.el);
  if (!layer.screen) { box.innerHTML = '<p class="muted center">The built-in recipes these photos come from aren’t in your library.</p>'; return; }
  $('.nav-title', layer.el).textContent = n < OPENERS.length ? `${layer.screen.theme} · ${n + 1} of ${OPENERS.length}` : `${layer.screen.theme} · ${n + 1}`;
  // Only show the spinner if the photos take a moment.
  const wait = setTimeout(() => { box.innerHTML = '<div class="spinner" role="status" aria-label="Loading photos"></div>'; }, box.children.length ? 400 : 0);
  try {
    const urls = await Promise.all(layer.screen.shown.map((p) => ready(photoURL(p))));
    clearTimeout(wait);
    if (!ui.layers.includes(layer)) return;
    box.innerHTML = urls.map((u, j) => `<button type="button" data-act="picksTap" data-v="${j}" aria-label="Photo ${j + 1}"><img src="${u}" alt="" draggable="false"></button>`).join('');
    picksRanks(layer);
    layer.busy = false;
  } catch {
    clearTimeout(wait);
    layer.screen = null;
    box.innerHTML = '<p class="muted center">The photos didn’t load. Go back and try again.</p>';
  }
}

// Taste swiping (page). The deck keeps the card on top plus two loaded behind it.

VIEWS.swipe = {
  kind: 'page',
  variant: 'swipe',
  static: true,
  render() {
    const n = voteCount();
    return {
      nav: {
        left: `<button type="button" class="back-btn" data-act="back">${icon('chevLeft')}<span>Done</span></button>`,
        title: n < FIRST_ROUND ? `${n} of ${FIRST_ROUND}` : `${n} swiped`,
        right: `<button type="button" class="icon-btn" data-act="tasteUndo" data-role="undo" aria-label="Undo last swipe">${icon('undo')}</button>`,
      },
      body: '<div class="deck" data-role="deck"></div>',
      footer: `<div class="swipe-btns">
        <button type="button" class="swipe-btn no" data-act="tasteVote" data-v="0" aria-label="Not for me">${icon('close')}</button>
        <button type="button" class="btn btn-plain" data-act="tasteVote" data-v="skip">Can’t tell</button>
        <button type="button" class="swipe-btn yes" data-act="tasteVote" data-v="1" aria-label="Like this look">${icon('heartFill')}</button>
      </div>`,
    };
  },
  mount(layer) { layer.queue = []; layer.started = voteCount(); deckFill(layer); },
};

function deckCard(r) {
  const el = document.createElement('div');
  el.className = 'swipe-card loading';
  el.recipe = r;
  el.innerHTML = `<div class="spinner" role="status" aria-label="Loading photos"></div><span class="stamp yes">Like</span><span class="stamp no">Nope</span>`;
  // Set src here, so a card can't be judged before its photos show.
  Promise.all(r.photos.slice(0, 3).map((k) => photoURL(k))).then((list) => {
    const ok = list.filter(Boolean);
    if (!ok.length) throw new Error('No photos');
    const box = document.createElement('div');
    box.className = 'shots';
    box.append(...ok.map((u, i) => {
      const img = new Image();
      img.src = u; img.alt = `Example photo ${i + 1}`; img.draggable = false;
      return img;
    }));
    box.firstChild.classList.add('on');
    if (ok.length > 1) box.insertAdjacentHTML('beforeend', `<div class="shot-dots">${ok.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>`);
    el.prepend(box);
    $('.spinner', el)?.remove();
    el.classList.remove('loading');
  }).catch(() => { el.classList.add('failed'); $('.spinner', el)?.replaceWith('Photos didn’t load. Tap “Can’t tell” to move on.'); });
  return el;
}

/** Tap a card to see the recipe's next photo. */
function nextShot(card) {
  const imgs = [...card.querySelectorAll('.shots img')];
  if (imgs.length < 2) return;
  const n = (imgs.findIndex((i) => i.classList.contains('on')) + 1) % imgs.length;
  imgs.forEach((x, i) => x.classList.toggle('on', i === n));
  card.querySelectorAll('.shot-dots i').forEach((x, i) => x.classList.toggle('on', i === n));
}

function deckFill(layer) {
  const deck = $('[data-role="deck"]', layer.el);
  while (layer.queue.length < 3) {
    const r = nextRecipe(store.recipes, store.swipes, layer.queue.map((c) => c.recipe));
    if (!r) break;
    const card = deckCard(r);
    layer.queue.push(card);
    deck.prepend(card); // the first in the queue stays last in the page, so on top
  }
  if (!layer.queue.length && !$('.deck-end', deck)) deck.innerHTML = '<p class="deck-end muted center">You’ve been through every recipe.</p>';
  deckStatus(layer);
}

function deckStatus(layer) {
  const n = voteCount();
  $('.nav-title', layer.el).textContent = n < FIRST_ROUND ? `${n} of ${FIRST_ROUND}` : `${n} swiped`;
  $('[data-role="undo"]', layer.el).disabled = !store.swipes.length;
  layer.queue.forEach((c, i) => { c.inert = i > 0; });
}

function deckVote(layer, v) {
  const card = layer.queue[0];
  if (!card || (v !== null && (card.classList.contains('loading') || card.classList.contains('failed')))) return;
  layer.queue.shift();
  store.setSwipes([...store.swipes, { id: card.recipe.id, v }]);
  card.classList.add('gone');
  card.style.setProperty('--like', v === 1 ? 1 : 0);
  card.style.setProperty('--nope', v === 0 ? 1 : 0);
  card.style.transform = v === null ? 'translateY(-110%)' : `translateX(${v ? 130 : -130}%) rotate(${v ? 14 : -14}deg)`;
  setTimeout(() => card.remove(), 260);
  if (layer.started < FIRST_ROUND && voteCount() >= FIRST_ROUND) {
    layer.started = Infinity;
    setTimeout(() => { closeLayer(layer); scrollTo(0, 0); }, 280);
    return;
  }
  deckFill(layer);
}

document.addEventListener('pointerdown', (ev) => {
  const card = ev.target.closest?.('.swipe-card');
  const layer = card && layerOf(card);
  if (!layer || layer.queue[0] !== card || card.classList.contains('loading') || !ev.isPrimary || ev.button) return;
  const x0 = ev.clientX, t0 = ev.timeStamp;
  let dx = 0;
  card.setPointerCapture(ev.pointerId);
  card.classList.add('dragging');
  const move = (e) => {
    dx = e.clientX - x0;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 28}deg)`;
    card.style.setProperty('--like', Math.min(1, Math.max(0, dx / 90)));
    card.style.setProperty('--nope', Math.min(1, Math.max(0, -dx / 90)));
  };
  const end = (e) => {
    card.removeEventListener('pointermove', move);
    card.removeEventListener('pointerup', end);
    card.removeEventListener('pointercancel', end);
    card.classList.remove('dragging');
    const flick = Math.abs(dx) > 35 && Math.abs(dx) / Math.max(1, e.timeStamp - t0) > 0.5;
    if (e.type === 'pointerup' && layer.queue[0] === card && (Math.abs(dx) > 90 || flick)) { deckVote(layer, dx > 0 ? 1 : 0); return; }
    if (e.type === 'pointerup' && Math.abs(dx) < 8) nextShot(card);
    card.style.transform = '';
    card.style.setProperty('--like', 0);
    card.style.setProperty('--nope', 0);
  };
  card.addEventListener('pointermove', move);
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
});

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

function shareText(title, text) {
  shareNative(text, title);
}

function fileName(base) {
  const safe = String(base).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Film Recipes';
  return `${safe}.filmrecipes`;
}

function shareFile(json, name) {
  shareFileNative(name, json);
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
  checkUpdate() { updateNote = 'Checking…'; renderTab(); post('checkUpdate'); },

  // My Taste
  tasteStart() { openLayer('swipe'); },
  tasteVote(el, layer) { deckVote(layer, el.dataset.v === 'skip' ? null : Number(el.dataset.v)); },
  tasteUndo(el, layer) {
    const last = store.swipes[store.swipes.length - 1];
    if (!last) return;
    store.setSwipes(store.swipes.slice(0, -1));
    const r = store.get(last.id);
    if (r) {
      const card = deckCard(r);
      layer.queue.unshift(card);
      const deck = $('[data-role="deck"]', layer.el);
      $('.deck-end', deck)?.remove();
      deck.append(card);
    }
    deckStatus(layer);
  },
  tasteReset() {
    const before = store.swipes;
    store.setSwipes([]);
    renderTab();
    scrollTo(0, 0);
    toast('Swipes cleared', { label: 'Undo', run() { store.setSwipes(before); renderTab(); } });
  },
  // Quick picks
  picksStart() { openLayer('picks'); },
  picksTap(el, layer) {
    if (layer.busy) return;
    const v = Number(el.dataset.v);
    const order = layer.order;
    if (v < 0) { picksSave(layer); return; }
    if (order.includes(v)) order.splice(order.indexOf(v)); // tap again to take it back
    else order.push(v);
    if (order.length === 2) order.push(3 - order[0] - order[1]);
    haptic();
    picksRanks(layer);
    if (order.length === 3) picksSave(layer);
  },
  picksUndo(el, layer) {
    if (!layer.busy && layer.order.length) { layer.order = []; picksRanks(layer); return; }
    const last = picksDone().pop();
    if (layer.busy || !last) return;
    store.setPicks(store.picks.map((e) => (e.id === last.id ? { ...e, removed: true } : e)));
      layer.screen = { theme: last.theme, shown: last.shown };
    picksShow(layer);
  },
  picksShare() {
    const t = readPicks(store.picks, store.recipes);
    if (t) shareText('My Fujifilm taste', picksText(t));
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
  menuSend(el, layer) { closeLayer(layer, { silent: true }); openLayer('planPicker', { recipeId: el.dataset.id }); },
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
  send(el) { openLayer('planPicker', { recipeId: el.dataset.id }); },
  sendNow(el, layer) { closeLayer(layer, { silent: true }); openNative('send', el.dataset.id); },
  openNative(el) { openNative(el.dataset.v); },
  openSim(el) { openLayer('simList', { sim: el.dataset.id }); },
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
  addPhotos(el, layer) { closeLayer(layer, { silent: true }); openNative('photos'); },
  addClipboard(el, layer) { closeLayer(layer, { silent: true }); openNative('clipboard'); },
  addPaste(el, layer) {
    const text = layer?.view === 'paste' ? layer.state.text : '';
    if (layer) closeLayer(layer, { silent: true });
    openLayer('paste', { text });
  },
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
    if (url) openNative('link', url.href);
  },
  pasteReview(el, layer) {
    const res = pasteResult(layer.state.text);
    if (!res || !hasSettings(res)) return;
    closeLayer(layer, { silent: true });
    startReview([{ result: res }]);
  },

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
    const { slot, plan } = layer.state;
    if (plan) {
      store.planSlot(slot, el.dataset.id);
      closeLayer(layer);
      refresh();
      return;
    }
    closeLayer(layer, { silent: true });
    startChecklist([{ slot, recipeId: el.dataset.id }]);
  },

  // Picks for the next time the camera is plugged in
  planTap(el) { openLayer('recipePicker', { slot: el.dataset.slot, plan: true }); },
  planRemove(el, layer) { store.planSlot(layer.state.slot, null); closeLayer(layer); refresh(); },
  planPick(el, layer) {
    const { slot } = el.dataset;
    store.planSlot(slot, layer.state.recipeId);
    closeLayer(layer);
    refresh();
    toast(`${slot} is ready to send`, { label: 'See All', run: () => { [...ui.layers].forEach((l) => closeLayer(l, { silent: true })); ui.tab = 'camera'; renderTab(); scrollTo(0, 0); } });
  },
  planFill() {
    const list = store.recipes.filter((r) => r.isFavorite).slice(0, 7);
    if (!list.length) { toast('No favorites yet. Tap the star on a recipe.'); return; }
    store.setPlan(Object.fromEntries(list.map((r, k) => [CUSTOM_SLOTS[k], r.id])));
    refresh();
  },
  planClear() {
    const before = store.plan;
    store.setPlan({});
    refresh();
    toast('Picks cleared', { label: 'Undo', run: () => { store.setPlan(before); refresh(); } });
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
  pickerSearch(el, layer) { $('[data-role="picker"]', layer.el).innerHTML = pickerRows(el.value); },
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
  } else if (topLayer()?.view === 'swipe' && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
    deckVote(topLayer(), ev.key === 'ArrowRight' ? 1 : 0);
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
if (TABS.some((t) => t.id === native.launch?.tab)) ui.tab = native.launch.tab;
renderTab();

onNativeChange((state) => { store.fromNative(state); refresh(); });
onUpdateStatus((text) => { updateNote = text; if (ui.tab === 'settings') renderTab(); });

// Pick up a checklist that was in progress when the app was closed (iOS often
// unloads home-screen apps while you're busy with the camera).
const progress = store.loadProgress();
if (progress && !progress.closed && Date.now() - progress.at < 12 * 3600 * 1000 && progress.checked?.length &&
    progress.sections?.every((s) => store.get(s.recipeId))) {
  openLayer('checklist', { key: progress.key, sections: progress.sections, checked: progress.checked });
  toast('Picked up where you left off');
}


// Screens the build's screenshot job opens on launch.
const routes = {
  pick: () => openLayer('picks'),
  open: () => openRecipe(readPicks(store.picks, store.recipes).top[0].recipe.id),
  sim: () => openLayer('simList', { sim: readPicks(store.picks, store.recipes).sims[0].id }),
  detail: () => openRecipe(store.recipes[0].id),
  send: () => { openRecipe(store.recipes[0].id); openNative('send', store.recipes[0].id); },
  editor: () => openEditor(store.recipes[0], false),
  preview: () => openLayer('preview', { recipeId: store.recipes[0].id, mode: 'split', split: 0.5 }),
  load: () => { store.setPlan({ C1: store.recipes[0].id, C2: store.recipes[1].id, C3: store.recipes[2].id }); openNative('load'); },
  plan: () => { store.setPlan({ C1: store.recipes[0].id, C3: store.recipes[2].id }); ui.tab = 'camera'; renderTab(); },
  slot: () => { openRecipe(store.recipes[0].id); openLayer('planPicker', { recipeId: store.recipes[0].id }); },
  update: () => ACTIONS.checkUpdate(),
};
if (native.launch?.route) routes[native.launch.route]?.();

// Tells the app these screens work. Without it, the app goes back to the last ones that did.
if (document.querySelector('#tabview h1')) post('ready', { web: native.web });
