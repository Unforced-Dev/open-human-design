/**
 * Woven — the person through several lenses at once: a four-card synthesis
 * strip, then one row per planet across Tropical, Sidereal, Human Design and
 * Gene Keys. Columns follow the person's lens preferences and can be toggled.
 * Every card and row opens the shared detail panel.
 */

import { esc } from '../../lib/format.js';
import { dt } from '../../lib/details.js';
import { wovenSynthesis, housesFor } from '../../lib/lenses.js';
import { getPreferences, savePreferences, HOUSE_LABELS } from '../../lib/preferences.js';
import { lensHead, timeNote } from './common.js';

export const WOVEN_COLUMNS = [
  { id: 'tropical', label: 'Tropical' },
  { id: 'sidereal', label: 'Sidereal' },
  { id: 'human_design', label: 'Human Design' },
  { id: 'gene_keys', label: 'Gene Keys' }
];
const WEAVABLE = WOVEN_COLUMNS.map(c => c.id);

/**
 * Columns: the weavable lenses in the Self preference (defaults: Human
 * Design and Gene Keys). Fewer than two would not be a weave, so then all four.
 * The column chips edit that same preference.
 */
export function defaultColumns(prefs) {
  const self = new Set(prefs.contextLenses.self);
  const cols = WEAVABLE.filter(id => self.has(id));
  return cols.length >= 2 ? cols : [...WEAVABLE];
}

export function renderWoven(container, data, { prefs }) {
  const cols = defaultColumns(prefs);
  const syn = wovenSynthesis(data);
  const rows = data.woven(prefs.houseSystem);
  const drawn = housesFor(data.astrology(prefs.houseSystem), prefs.houseSystem, { anglesKnown: data.anglesKnown });
  const hd = syn.humanDesign, gk = syn.geneKeys, tr = syn.tropical, sd = syn.sidereal;
  const moonNak = sd.moon?.nakshatra;

  const cell = (id, label, html) => cols.includes(id)
    ? `<span class="wv-cell wv-${id}"><span class="wv-label">${label}</span>${html}</span>` : '';

  container.innerHTML = `
    ${lensHead('Woven', 'Your chart through several lenses at once. Tap any card or row for the combined reading.')}
    ${timeNote(data, 'The Moon, Ascendant and current dasha may be off.')}
    <div class="woven-strip">
      <button type="button" class="woven-card" ${dt('type', hd.type)}>
        <span class="wc-lens">Human Design</span>
        <span class="wc-main">${esc(hd.type)}</span>
        <span class="wc-sub">${esc(hd.strategy)} · ${esc(hd.authority)}</span>
        <span class="wc-sub">Profile ${esc(hd.profile)}</span>
      </button>
      <button type="button" class="woven-card" ${dt('sphere', 'activation.lifeWork')}>
        <span class="wc-lens">Gene Keys</span>
        <span class="wc-main">Life's Work ${esc(gk.lifeWork.keyLine)}</span>
        <span class="wc-sub">${esc(gk.lifeWork.shadow)} → <strong>${esc(gk.lifeWork.gift)}</strong></span>
        <span class="wc-sub">Evolution ${esc(gk.evolution.keyLine)} · ${esc(gk.evolution.shadow)} → <strong>${esc(gk.evolution.gift)}</strong></span>
      </button>
      <button type="button" class="woven-card" ${dt('tplanet', 'sun')}>
        <span class="wc-lens">Tropical</span>
        <span class="wc-main">${esc(tr.sun.symbol)} ${esc(tr.sun.sign)} Sun</span>
        <span class="wc-sub">${esc(tr.moon.symbol)} ${esc(tr.moon.sign)} Moon</span>
        <span class="wc-sub">${tr.rising ? `${esc(tr.rising.symbol)} ${esc(tr.rising.sign)} Rising` : 'Rising needs birth time and place'}</span>
      </button>
      <button type="button" class="woven-card" ${moonNak ? dt('nakshatra', moonNak.number) : ''}>
        <span class="wc-lens">Sidereal</span>
        <span class="wc-main">Moon in ${esc(sd.moon?.rashi?.name)}</span>
        <span class="wc-sub">${esc(moonNak?.name)} nakshatra, pada ${esc(moonNak?.pada)}</span>
        <span class="wc-sub">${sd.dasha ? `${esc(sd.dasha.lord)} dasha · ${sd.dasha.yearsRemaining.toFixed(1)} yrs left` : 'Dasha needs a birth time'}</span>
      </button>
    </div>

    <div class="woven-tools">
      <span class="wt-label" id="wv-cols-label">Columns</span>
      <div class="lp-chips" role="group" aria-labelledby="wv-cols-label">
        ${WOVEN_COLUMNS.map(c => {
          const on = cols.includes(c.id), locked = on && cols.length <= 2; // a weave needs two lenses
          return `<button type="button" class="lp-chip ${on ? 'on' : ''}" data-wv-col="${c.id}" aria-pressed="${on}" ${locked ? 'aria-disabled="true" title="Woven needs at least two lenses"' : ''}>${esc(c.label)}</button>`;
        }).join('')}
      </div>
    </div>

    <div class="woven-table" style="--wv-cols:${cols.length}">
      <div class="wv-row wv-headrow" aria-hidden="true">
        <span class="wv-planet">Planet</span>
        ${WOVEN_COLUMNS.filter(c => cols.includes(c.id)).map(c => `<span class="wv-cell">${esc(c.label)}</span>`).join('')}
      </div>
      ${rows.map(r => `
        <button type="button" class="wv-row" ${dt('woven', r.key)}>
          <span class="wv-planet"><span class="wv-glyph" aria-hidden="true">${esc(r.glyph)}</span>${esc(r.name)}</span>
          ${cell('tropical', 'Tropical', r.tropical ? `<span class="wv-main">${esc(r.tropical.symbol)} ${esc(r.tropical.sign)}</span><span class="wv-sub">${esc(r.tropical.degree)}${r.tropical.house ? ` · house ${r.tropical.house}` : ''}</span>` : '<span class="wv-sub">—</span>')}
          ${cell('sidereal', 'Sidereal', r.sidereal ? `<span class="wv-main">${esc(r.sidereal.rashi)}</span><span class="wv-sub">${esc(r.sidereal.nakshatra)} ${esc(r.sidereal.pada)}</span>` : '<span class="wv-sub">—</span>')}
          ${cell('human_design', 'Human Design', r.hd ? `<span class="wv-main"><span class="wv-p">${r.hd.personality.gate}.${r.hd.personality.line}</span>${r.hd.design ? ` <span class="wv-d">${r.hd.design.gate}.${r.hd.design.line}</span>` : ''}</span><span class="wv-sub">Personality · Design</span>` : '<span class="wv-sub">—</span>')}
          ${cell('gene_keys', 'Gene Keys', r.geneKey ? `<span class="wv-main">Key ${r.geneKey.key}.${r.geneKey.line}</span><span class="wv-sub">${esc(r.geneKey.shadow)} → ${esc(r.geneKey.gift)} → ${esc(r.geneKey.siddhi)}</span>` : '<span class="wv-sub">—</span>')}
        </button>`).join('')}
    </div>
    <p class="lens-foot">Tropical measures the zodiac from the seasons; Sidereal from the stars (Lahiri). Human Design and Gene Keys read the same tropical positions as 64 gates. Earth is the point opposite the Sun.${drawn ? ` Houses are ${esc(HOUSE_LABELS[drawn.system])}${drawn.fallbackReason ? ` (${esc(HOUSE_LABELS[drawn.requested])} ${drawn.fallbackReason === 'polar-latitude' ? "can't be drawn this close to the pole" : "couldn't be worked out for this chart"})` : ''}.` : ''}</p>`;

  // A column chip edits the Self lenses; the preference listener re-renders.
  container.querySelectorAll('[data-wv-col]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.wvCol;
    const on = cols.includes(id);
    if (on && cols.length <= 2) return; // a weave needs two lenses (the chip says so)
    // Add or remove just this lens, keeping the person's own order. With fewer
    // than two Self lenses all four show, so turning one off keeps the other three.
    const self = getPreferences().contextLenses.self;
    const base = self.filter(x => WEAVABLE.includes(x)).length >= 2 ? self : [...self, ...cols.filter(x => !self.includes(x))];
    savePreferences({ contextLenses: { self: on ? base.filter(x => x !== id) : [...base, id] } });
    container.querySelector(`[data-wv-col="${id}"]`)?.focus();
  }));
}
