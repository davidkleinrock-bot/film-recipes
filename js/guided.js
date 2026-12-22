// "Set Up on Camera": the hand-entry checklist, in the order of the camera's
// IMAGE QUALITY SETTING menu (port of App/Sources/Views/GuidedEntryView.swift),
// plus the steps to open and save into a C1–C7 or FS1–FS3 slot.

import {
  sim, isMonochrome, grainName, effectName, wbName, drName, drpName, signed, cameraName,
} from './model.js';

/** Recipe settings in camera-menu order: [{id, menu, value}]. */
export function settingSteps(r) {
  const mono = isMonochrome(r.filmSimulation);
  const s = [];
  s.push({ id: 'sim', menu: 'FILM SIMULATION', value: sim(r.filmSimulation).name });
  if (mono) {
    s.push({ id: 'mono', menu: 'MONOCHROMATIC COLOR', value: `WC ${signed(r.monochromeWC)}, MG ${signed(r.monochromeMG)}` });
  }
  s.push({ id: 'grain', menu: 'GRAIN EFFECT', value: grainName(r.grain) });
  if (!mono) {
    s.push({ id: 'cce', menu: 'COLOR CHROME EFFECT', value: effectName(r.colorChrome) });
    s.push({ id: 'ccb', menu: 'COLOR CHROME FX BLUE', value: effectName(r.colorChromeFXBlue) });
  }
  let wb = wbName(r.whiteBalance);
  if (!mono) wb += ` · shift R ${signed(r.wbShiftRed)} B ${signed(r.wbShiftBlue)}`;
  s.push({ id: 'wb', menu: 'WHITE BALANCE', value: wb });
  s.push({ id: 'drp', menu: 'D RANGE PRIORITY', value: drpName(r.dRangePriority) });
  if (r.dRangePriority === 'off') {
    s.push({ id: 'dr', menu: 'DYNAMIC RANGE', value: drName(r.dynamicRange) });
    s.push({ id: 'tone', menu: 'TONE CURVE', value: `H ${signed(r.highlight)} · S ${signed(r.shadow)}` });
  }
  if (!mono) s.push({ id: 'color', menu: 'COLOR', value: signed(r.color) });
  s.push({ id: 'sharp', menu: 'SHARPNESS', value: signed(r.sharpness) });
  s.push({ id: 'nr', menu: 'HIGH ISO NR', value: signed(r.noiseReduction) });
  s.push({ id: 'clarity', menu: 'CLARITY', value: signed(r.clarity) });
  return s;
}

export const isDialSlot = (slot) => /^FS[1-3]$/.test(slot);

/**
 * The full checklist for putting `r` into `slot` (null = just set it in the
 * IMAGE QUALITY SETTING menu). Returns { intro, steps, outro }, where every
 * step is {id, menu, value, kind: 'slot' | 'setting'}.
 */
export function checklist(r, slot = null) {
  const settings = settingSteps(r).map((x) => ({ ...x, kind: 'setting' }));
  const name = cameraName(r.name);
  if (!slot) {
    return {
      intro: 'Open MENU › IMAGE QUALITY SETTING (or EDIT/SAVE CUSTOM SETTING for a C slot) and set each item. Tap a row when it’s done.',
      steps: settings,
      outro: null,
    };
  }
  if (isDialSlot(slot)) {
    return {
      intro: `Turn the film simulation dial to ${slot}. Make sure MENU › IMAGE QUALITY SETTING › FS RECIPE is ON so ${slot} remembers these settings, then set each item below in the IMAGE QUALITY SETTING menu.`,
      steps: [
        { id: 'dial', kind: 'slot', menu: 'FILM SIMULATION DIAL', value: `Turn to ${slot}` },
        { id: 'fsrecipe', kind: 'slot', menu: 'MENU › IMAGE QUALITY SETTING › FS RECIPE', value: 'ON' },
        ...settings,
      ],
      outro: `To shoot with it: turn the film simulation dial to ${slot}.`,
    };
  }
  return {
    intro: `Open MENU › IMAGE QUALITY SETTING › EDIT/SAVE CUSTOM SETTING, choose ${slot}, then EDIT/CHECK, and set each item below. Tap a row when it’s done.`,
    steps: [
      { id: 'open', kind: 'slot', menu: 'EDIT/SAVE CUSTOM SETTING', value: `${slot} › EDIT/CHECK` },
      ...settings,
      { id: 'name', kind: 'slot', menu: `EDIT/SAVE CUSTOM SETTING › ${slot} › EDIT CUSTOM NAME`, value: name },
    ],
    outro: `To shoot with it: press Q, choose ${slot} (or MENU › IMAGE QUALITY SETTING › SELECT CUSTOM SETTING). Prefer to dial everything in first? Set the items in IMAGE QUALITY SETTING, then use EDIT/SAVE CUSTOM SETTING › ${slot} › SAVE CURRENT SETTINGS.`,
  };
}
