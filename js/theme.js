// Film-simulation colour palette for cards and badges (App/Sources/Support/Theme.swift).

import { isMonochrome } from './model.js';

const P = {
  provia: [[0.20, 0.45, 0.85], [0.95, 0.75, 0.30]],
  velvia: [[0.05, 0.55, 0.35], [0.90, 0.20, 0.35]],
  astia: [[0.95, 0.70, 0.70], [0.60, 0.75, 0.95]],
  classicChrome: [[0.35, 0.45, 0.50], [0.80, 0.62, 0.40]],
  realaAce: [[0.30, 0.55, 0.70], [0.92, 0.82, 0.62]],
  proNegHi: [[0.70, 0.45, 0.40], [0.35, 0.40, 0.55]],
  proNegStd: [[0.80, 0.66, 0.58], [0.55, 0.62, 0.66]],
  classicNeg: [[0.20, 0.40, 0.40], [0.85, 0.55, 0.30]],
  nostalgicNeg: [[0.90, 0.60, 0.25], [0.55, 0.35, 0.25]],
  eterna: [[0.15, 0.35, 0.40], [0.55, 0.60, 0.50]],
  eternaBleachBypass: [[0.40, 0.42, 0.40], [0.70, 0.68, 0.60]],
  sepia: [[0.55, 0.40, 0.25], [0.85, 0.75, 0.55]],
};
const MONO = [[0.12, 0.12, 0.12], [0.65, 0.65, 0.65]];

const css = ([r, g, b]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;

export function palette(simId) {
  if (simId !== 'sepia' && isMonochrome(simId)) return MONO;
  return P[simId] || P.provia;
}

/** CSS gradient from top-leading to bottom-trailing, like the SwiftUI LinearGradient. */
export function gradient(simId) {
  const [a, b] = palette(simId);
  return `linear-gradient(135deg, ${css(a)}, ${css(b)})`;
}
