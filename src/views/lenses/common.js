/** Small shared pieces for the lens views. */

import { esc } from '../../lib/format.js';

/** Lens heading: serif title, one plain line under it. */
export const lensHead = (title, sub) => `
  <header class="lens-head">
    <h2 class="lens-title">${esc(title)}</h2>
    ${sub ? `<p class="lens-sub">${esc(sub)}</p>` : ''}
  </header>`;

/** A calm inline note (no birth time, no place…). `html` is trusted markup. */
export const lensNote = (html) => `<p class="lens-note"><span class="reliability-dot" aria-hidden="true"></span><span>${html}</span></p>`;

export function timeNote(data, what) {
  if (data.timeKnown && data.placeKnown) return '';
  if (!data.timeKnown) return lensNote(`No birth time, so this uses noon. ${esc(what)}`);
  return lensNote('No birth place on file, so the Ascendant, Midheaven and houses are left out. Add a place to the chart to see them.');
}
