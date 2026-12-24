// Example photos come straight from the app's files.

export const photoURL = (key) => `/photos/${encodeURIComponent(key)}`;

/** Drop a photo that can't be shown, so there's no broken-image box. */
document.addEventListener('error', (ev) => {
  if (ev.target instanceof HTMLImageElement && ev.target.dataset.photo) ev.target.remove();
}, true);
