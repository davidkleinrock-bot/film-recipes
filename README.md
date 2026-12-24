# Film Recipes (web)

A home-screen web app for keeping Fujifilm film-simulation recipes and dialing them into your camera by hand. It is the web version of the native **Film Recipes** iPhone app ([fuji-recipe-sync](https://github.com/davidkleinrock-bot/fuji-recipe-sync)), with menu steps written for the **Fujifilm X-T30 III**.

- **Library**: recipe cards coloured by film simulation, search, filters (All / Favorites / Color / B&W), favorite, duplicate, delete with Undo. Seven starter recipes on first launch.
- **Add a recipe**: paste text (including Live Text copied from a screenshot), read screenshots with on-device OCR, load a recipe web page, or start blank. Every path goes to a review screen that shows the recognized settings, flags missing ones, lists the lines it skipped (with "Use as name"), and warns about duplicates.
- **Set Up on Camera**: pick C1–C7 or FS1–FS3, then follow a checklist in the camera's IMAGE QUALITY SETTING menu order and tick each row. **My Camera** remembers what you put in each slot. **Load Camera** fills several C slots with one checklist that goes slot by slot.
- **Preview on a Photo**: an approximate rendering of the recipe on your own photo or a built-in sample, with Original / Split / Recipe views.
- **Import and export** `.filmrecipes` files in the same format as the native app, so recipes move between the two.
- **Recipe packs**: import a `.zip` with a `recipes.json` and example photos. Photos show on the cards and recipe pages, and are stored only on the device (IndexedDB). No photos are included in this repo.
- Works offline once installed. Light and dark mode. Scales with the iPhone's text size.

## Install on iPhone

1. Open the site in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch **Recipes** from the Home Screen. It opens full screen and works offline.

Your recipes are stored in that browser on that device. Use **Settings › Share Library File** now and then as a backup.

## The limitation: no cable transfer

Safari on iPhone has no WebUSB or Web Bluetooth, so a web page can't talk to the camera. This version can't send settings over USB-C the way the native app does. Instead, **Set Up on Camera** walks you through each menu item so you can set it by hand, which takes about two minutes. For cable transfer, use the [native app](https://github.com/davidkleinrock-bot/fuji-recipe-sync).

Two other web limits:

- **Web links**: the app asks the recipe site for the page directly from your device, with no proxy. Most sites don't allow that (CORS), so the app then explains how to copy the page text and paste it instead.
- **Screenshot OCR** uses [Tesseract.js](https://github.com/naptha/tesseract.js) v5. It is loaded from jsDelivr only the first time you use it (about 7 MB with English language data), then cached. Your images never leave the device. Copying the text with Live Text and pasting it is usually faster and more accurate.

## Privacy

No accounts, analytics, or tracking. The only outside request is to jsDelivr for the OCR engine, plus any recipe link you ask the app to load.

## Development

There is no build step. It is plain HTML, CSS, and ES modules served as static files with relative paths, so it works from any sub-path (for example `https://<user>.github.io/<repo>/`).

```sh
python -m http.server 8000   # then open http://localhost:8000/
node --test                  # parser, extractor, duplicate check, file format, checklist, preview
```

Add `?nosw` to the URL to skip the service worker while developing. When you change any app file, bump `VERSION` in `sw.js` so installed copies pick up the new version.

| Path | What it is |
|---|---|
| `index.html`, `css/app.css`, `js/app.js` | The app shell and UI |
| `js/model.js` | Recipe model, film simulations, ranges, recipe card text (port of `Recipe.swift`) |
| `js/parser.js` | Tolerant recipe text parser (port of `RecipeParser.swift`) |
| `js/extractor.js` | Finds a recipe in page text or HTML (port of `RecipeTextExtractor.swift`) |
| `js/duplicates.js` | Same-settings check (port of `Recipe+Duplicates.swift`) |
| `js/recipefile.js` | `.filmrecipes` import and export, compatible with the native app's `RecipeFile` |
| `js/recipepack.js`, `js/photos.js` | Recipe pack (zip) import and on-device photo storage |
| `js/guided.js` | Camera checklist steps (port of `GuidedEntryView.swift`) |
| `js/look.js` | Photo preview renderer (port of `FilmLook.swift`) |
| `js/ocr.js` | Lazy Tesseract.js loader |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline cache and home-screen install |

Not affiliated with or endorsed by FUJIFILM Corporation.

## `app/`: screens for the iPhone app

The Film Recipes iPhone app loads its screens from `app/` on this site and keeps a copy on the phone, so changes here reach the app without a new install. They only run inside the app, which brings the recipes and photos.

After changing anything in `app/`, run `node scripts/app-manifest.mjs` and commit the new `app/manifest.json`. Phones pick up a higher version when the app opens and show it the next time.
