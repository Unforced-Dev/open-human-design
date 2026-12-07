/**
 * Lenses on the chart screen — the quiet bar under the person header, the
 * Lenses preferences popover, and switching between lens views in place.
 *
 * Human Design is the existing chart (bodygraph + panels); every other lens
 * renders into #lens-view. Switching never reloads or recomputes the person:
 * each system is computed once per chart (lib/lenses.js) and cached.
 */

import { esc } from '../../lib/format.js';
import {
  LENS_IDS, LENS_LABELS, HOUSE_SYSTEMS, HOUSE_LABELS, CONTEXTS, CONTEXT_LABELS,
  getPreferences, savePreferences, onPreferencesChange, isLens
} from '../../lib/preferences.js';
import { lensData } from '../../lib/lenses.js';
import '../../lib/lens-details.js'; // registers the lens detail kinds
import { registerScope, closeDetail, refreshDetail } from '../../detail-panel.js';
import { renderWoven } from './woven.js';
import { renderGeneKeys } from './genekeys.js';
import { renderTropical } from './tropical.js';
import { renderSidereal } from './sidereal.js';
import { renderAstrocartography, getPlace, closeAstrocartography } from './astrocartography.js';

const RENDERERS = {
  woven: renderWoven,
  gene_keys: renderGeneKeys,
  tropical: renderTropical,
  sidereal: renderSidereal,
  astrocartography: renderAstrocartography
};

/** Short labels for narrow screens. */
const SHORT = { human_design: 'Human Design', astrocartography: 'Map' };

let current = null;      // { birth, chart, geneKeys }
let lens = 'human_design';
let onChange = null;     // (lens) => void — main.js keeps the URL in step

registerScope('lens', {
  renderer: 'lens',
  context: () => current && {
    data: lensData(current),
    chart: current.chart,
    geneKeys: current.geneKeys,
    houseSystem: getPreferences().houseSystem,
    place: getPlace()
  }
});

export const getLens = () => lens;

/** Lens to open a chart on: a link's lens, else the person's default. */
export function initialLens(fromLink) {
  return isLens(fromLink) ? fromLink : getPreferences().defaultLens;
}

export function setupLenses({ onLensChange } = {}) {
  onChange = onLensChange;
  const bar = document.getElementById('lens-bar');
  bar.innerHTML = `
    <div class="lens-tabs" role="tablist" aria-label="Lens">
      ${LENS_IDS.map(id => `
        <button type="button" role="tab" class="lens-tab" data-lens-tab="${id}" aria-selected="false">
          <span class="lens-long">${esc(LENS_LABELS[id])}</span><span class="lens-short" aria-hidden="true">${esc(SHORT[id] || LENS_LABELS[id])}</span>
        </button>`).join('')}
    </div>
    <button type="button" class="lens-prefs-btn" aria-expanded="false" aria-controls="lens-prefs" aria-label="Lens preferences" title="Lens preferences">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 4h7M12 4h2M2 8h2M7 8h7M2 12h9M14 12h0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10.5" cy="4" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="5.5" cy="8" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12.5" cy="12" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
      <span>Lenses</span>
    </button>
    <div id="lens-prefs" class="lens-prefs" role="dialog" aria-label="Lens preferences" hidden></div>`;

  bar.querySelector('.lens-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-lens-tab]');
    if (tab) setLensTo(tab.dataset.lensTab);
  });
  // Arrow keys move along the tabs (WAI-ARIA tabs pattern).
  bar.querySelector('.lens-tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const i = LENS_IDS.indexOf(lens);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? LENS_IDS.length - 1
      : (i + (e.key === 'ArrowRight' ? 1 : -1) + LENS_IDS.length) % LENS_IDS.length;
    e.preventDefault();
    setLensTo(LENS_IDS[next]);
    bar.querySelector(`[data-lens-tab="${LENS_IDS[next]}"]`)?.focus();
  });

  const btn = bar.querySelector('.lens-prefs-btn');
  const pop = bar.querySelector('#lens-prefs');
  btn.addEventListener('click', () => (pop.hidden ? openPrefs() : closePrefs()));
  document.addEventListener('click', (e) => {
    // (A click that re-rendered the popover leaves its target detached: not outside.)
    if (!pop.hidden && e.target.isConnected && !pop.contains(e.target) && !btn.contains(e.target)) closePrefs();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) { closePrefs(); btn.focus(); }
  });

  // A change from elsewhere (sync, another control) re-renders what depends on it.
  onPreferencesChange((_prefs, { source }) => {
    if (!pop.hidden) renderPrefs(); // any change (a Woven chip, sync) shows in the open popover
    if (current && lens !== 'human_design' && !left) renderLens(); // off-screen: returnToLenses re-renders
  });
}

/** Show `data` (a new person, or the same one re-rendered) on `nextLens`. */
export function showChartLens(data, nextLens = lens) {
  current = data;
  lens = isLens(nextLens) ? nextLens : 'human_design';
  applyLens();
}

let left = false; // the chart screen was left, so the open lens let go of its listeners

/** Leaving the chart screen: release what a lens holds (the map's place search). */
export function leaveLenses() { closeAstrocartography(); left = true; }

/** Back on the chart screen: re-render the open lens if it was released. */
export function returnToLenses() {
  if (left && current && lens !== 'human_design') renderLens();
  left = false;
}

function setLensTo(next) {
  if (!isLens(next) || next === lens) return;
  lens = next;
  closeDetail();
  applyLens();
  onChange?.(lens);
}

function applyLens() {
  const hd = lens === 'human_design';
  document.querySelectorAll('#lens-bar [data-lens-tab]').forEach(t => {
    const on = t.dataset.lensTab === lens;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  document.getElementById('chart-view').dataset.lens = lens;
  document.getElementById('type-banner').classList.toggle('banner-compact', !hd);
  const view = document.getElementById('lens-view');
  if (lens !== 'astrocartography') closeAstrocartography();
  view.hidden = hd;
  left = false; // drawn now; coming back to the chart screen needn't draw again
  if (hd) { view.innerHTML = ''; return; }
  renderLens();
}

function renderLens() {
  const view = document.getElementById('lens-view');
  view.dataset.detailScope = 'lens';
  view.dataset.lens = lens;
  RENDERERS[lens](view, lensData(current), { prefs: getPreferences(), birth: current.birth });
  refreshDetail('lens');
}

// ---------------------------------------------------------------------------
// Preferences popover
// ---------------------------------------------------------------------------

const CONTEXT_HINTS = {
  self: 'Woven weaves these.',
  timing: 'Kept for timing views.',
  relationships: 'Connection opens on the first.',
  places: 'Kept for place views.'
};

function openPrefs() {
  const pop = document.getElementById('lens-prefs');
  renderPrefs();
  pop.hidden = false;
  document.querySelector('#lens-bar .lens-prefs-btn').setAttribute('aria-expanded', 'true');
  pop.querySelector('select')?.focus();
}

function closePrefs() {
  const pop = document.getElementById('lens-prefs');
  pop.hidden = true;
  document.querySelector('#lens-bar .lens-prefs-btn')?.setAttribute('aria-expanded', 'false');
}

function renderPrefs() {
  const pop = document.getElementById('lens-prefs');
  const prefs = getPreferences();
  pop.innerHTML = `
    <div class="lp-head">
      <div class="panel-title">Lens preferences</div>
      <button type="button" class="lp-close" aria-label="Close lens preferences">&times;</button>
    </div>
    <label class="lp-field">Open charts on
      <select id="lp-default">${LENS_IDS.map(id => `<option value="${id}" ${id === prefs.defaultLens ? 'selected' : ''}>${esc(LENS_LABELS[id])}</option>`).join('')}</select>
    </label>
    <div class="lp-field" role="group" aria-labelledby="lp-houses-label">
      <span id="lp-houses-label">House system</span>
      <div class="seg">${HOUSE_SYSTEMS.map(h => `<button type="button" data-house="${h}" aria-pressed="${h === prefs.houseSystem}" class="${h === prefs.houseSystem ? 'active' : ''}">${esc(HOUSE_LABELS[h])}</button>`).join('')}</div>
    </div>
    <div class="lp-contexts">
      ${CONTEXTS.map(c => `
        <div class="lp-context" role="group" aria-label="${esc(CONTEXT_LABELS[c])} lenses">
          <div class="lp-context-head"><strong>${esc(CONTEXT_LABELS[c])}</strong><span>${esc(CONTEXT_HINTS[c])}</span></div>
          <div class="lp-chips">${LENS_IDS.map(id => {
            const on = prefs.contextLenses[c].includes(id);
            return `<button type="button" class="lp-chip ${on ? 'on' : ''}" data-ctx="${c}" data-ctx-lens="${id}" aria-pressed="${on}">${esc(LENS_LABELS[id])}</button>`;
          }).join('')}</div>
        </div>`).join('')}
    </div>
    <p class="lp-note">Saved on this device.</p>`;

  pop.querySelector('.lp-close').addEventListener('click', () => { closePrefs(); document.querySelector('#lens-bar .lens-prefs-btn').focus(); });
  pop.querySelector('#lp-default').addEventListener('change', (e) => savePreferences({ defaultLens: e.target.value }));
  pop.querySelectorAll('[data-house]').forEach(b => b.addEventListener('click', () => {
    savePreferences({ houseSystem: b.dataset.house });
    renderPrefs();
    pop.querySelector(`[data-house="${b.dataset.house}"]`)?.focus();
  }));
  pop.querySelectorAll('[data-ctx]').forEach(b => b.addEventListener('click', () => {
    const c = b.dataset.ctx, id = b.dataset.ctxLens;
    const list = getPreferences().contextLenses[c];
    const next = list.includes(id) ? list.filter(x => x !== id) : [...list, id];
    if (!next.length) return; // every context keeps at least one lens
    savePreferences({ contextLenses: { [c]: next } });
    renderPrefs();
    pop.querySelector(`[data-ctx="${c}"][data-ctx-lens="${id}"]`)?.focus();
  }));
}
