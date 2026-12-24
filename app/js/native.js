// The bridge to the iPhone app (App/Sources/Web/WebShell.swift in the native repo).
//
// The app injects window.__native before any script runs:
//   { api, build, web, recipes, slots, taste, state, launch }
// and listens for { type, ... } messages. Everything the user makes is kept by
// the app in its own files; this page never relies on browser storage.

const N = globalThis.__native || null;

export const native = N;

export function post(type, body = {}) {
  globalThis.webkit?.messageHandlers?.native?.postMessage({ type, ...body });
}

/** Open one of the app's built-in screens: send, camera, load, settings, photos, clipboard. */
export const openNative = (screen, id = '') => post('open', { screen, id });
export const haptic = (kind = 'tap') => post('haptic', { kind });
export const shareNative = (text, title = '') => post('share', { text, title });
export const shareFileNative = (name, data) => post('shareFile', { name, data });

/** The app calls this when recipes or slots changed on its side. */
export function onNativeChange(fn) {
  globalThis.__nativeChanged = fn;
}
/** The app calls this with how an update check went. */
export function onUpdateStatus(fn) {
  globalThis.__updateStatus = fn;
}
