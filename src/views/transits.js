/**
 * Transits view — today's (or any date's) planetary weather over the
 * natal chart, with the transit gates ringed on a bodygraph.
 */

import { calculateHDTransits, calculateTransitGates } from 'natalengine';
import { renderBodygraph } from '../bodygraph.js';
import { esc } from '../lib/format.js';
import { transitInstants, engineTransitArguments, formatTransitOffset } from '../lib/transit-time.js';
import { buildTransitGraph } from '../lib/transit-graph.js';
import { renderTransitLegend, renderTransitSummary, highlightTransitRows } from './transit-presentation.js';

import { registerScope, openDetail, closeDetail, refreshDetail } from '../detail-panel.js';
import { getCurrentChart } from './chart.js';
import { lensData, astroTransits, transitAspectId, TROPICAL_PLANETS, tropicalPoint, glyph, planetName, SIGN_GLYPHS, signIndex } from '../lib/lenses.js';
import '../lib/lens-details.js'; // registers the ttaspect / tsky kinds
import { getPreferences, lensForContext, onPreferencesChange, HOUSE_LABELS } from '../lib/preferences.js';
import { wheelSvg } from './lenses/tropical.js';
import { dt } from '../lib/details.js';

// Which lens the Transits tab reads in: the Timing preference picks the first.
const TRANSIT_LENSES = ['human_design', 'tropical'];
let transitLens = null;     // the lens on screen
let transitLensChosen = false; // a click this session wins over the Timing preference
let astroContext = null; // { data, chart, geneKeys, houseSystem, transits } on screen

// A new Timing preference (set here or synced) beats a click from earlier in the session.
let lastTiming = JSON.stringify(getPreferences().contextLenses.timing);
onPreferencesChange((prefs) => {
  const timing = JSON.stringify(prefs.contextLenses.timing);
  if (timing === lastTiming) return;
  lastTiming = timing;
  transitLensChosen = false;
  if (!document.getElementById('transits-view')?.classList.contains('hidden')) renderTransits();
});

registerScope('astro-transit', {
  renderer: 'lens',
  context: () => astroContext
});

let transitDetailContext = null; // { transitGates, mode, model, api } of the graph on screen

// Same renderers as the chart, told which gates the sky lights at the chosen time.
registerScope('transit', {
  renderer: 'chart',
  context: () => {
    const current = getCurrentChart();
    return current && transitDetailContext && {
      chart: current.chart, geneKeys: current.geneKeys,
      transit: { activations: transitDetailContext.transitGates, model: transitDetailContext.model }
    };
  },
  onShow: (_entry, result) => transitDetailContext?.api?.setPinned?.(result.pin || null),
  onClose: () => transitDetailContext?.api?.setPinned?.(null)
});

export function setupTransitView() {
  // List items carry data-detail; the panel opens them in the 'transit' scope.
  document.getElementById('transit-content').dataset.detailScope = 'transit';
  const previewDetail = event => {
    if (event.pointerType === 'touch') return;
    const button = event.target.closest('#transit-content [data-detail]');
    if (!button) return;
    const [kind, id] = button.dataset.detail.split(':');
    transitDetailContext?.api?.highlightSelection({ kind, id: kind === 'gate' ? Number(id) : id });
  };
  const clearPreview = event => {
    const button = event.target.closest('#transit-content [data-detail]');
    if (button && !button.contains(event.relatedTarget)) transitDetailContext?.api?.highlightSelection(null);
  };
  const view = document.getElementById('transits-view');
  view.addEventListener('pointerover', previewDetail);
  view.addEventListener('focusin', previewDetail);
  view.addEventListener('pointerout', clearPreview);
  view.addEventListener('focusout', clearPreview);
  document.querySelectorAll('input[name="transit-mode"]').forEach(input => input.addEventListener('change', renderTransits));
  document.querySelectorAll('[data-transit-lens]').forEach(b => b.addEventListener('click', () => {
    if (transitLens === b.dataset.transitLens) return;
    transitLens = b.dataset.transitLens;
    transitLensChosen = true;
    closeDetail();
    renderTransits();
  }));
  const dateInput = document.getElementById('transit-date');
  const timeInput = document.getElementById('transit-time');
  let zoneInput = document.getElementById('transit-timezone');
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (Intl.supportedValuesOf) {
    const zones = [...new Set(['UTC', localZone, ...Intl.supportedValuesOf('timeZone')])].sort();
    zoneInput.innerHTML = zones.map(zone => `<option value="${esc(zone)}">${esc(zone)}</option>`).join('');
  } else {
    // Older browsers can still resolve a typed IANA zone, even without a zone list.
    const input = document.createElement('input');
    input.id = zoneInput.id;
    input.placeholder = 'e.g. Europe/London';
    input.setAttribute('aria-describedby', 'transit-status');
    zoneInput.replaceWith(input);
    zoneInput = input;
  }

  const setNow = () => {
    const now = new Date();
    dateInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    timeInput.value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zoneInput.tagName === 'SELECT' && ![...zoneInput.options].some(option => option.value === zone)) {
      zoneInput.add(new Option(zone, zone));
    }
    zoneInput.value = zone;
    renderTransits();
  };
  setNow();

  dateInput.addEventListener('change', renderTransits);
  timeInput.addEventListener('change', renderTransits);
  zoneInput.addEventListener('change', renderTransits);
  document.getElementById('transit-choice').addEventListener('change', renderTransits);
  document.getElementById('transit-now').addEventListener('click', setNow);
}

export function renderTransits() {
  const current = getCurrentChart();
  if (!current) return;
  transitDetailContext = null;
  const date = document.getElementById('transit-date').value;
  const time = document.getElementById('transit-time').value;
  const zone = document.getElementById('transit-timezone').value.trim();
  const status = document.getElementById('transit-status');
  const choiceLabel = document.getElementById('transit-choice-label');
  const choice = document.getElementById('transit-choice');
  let matches;
  try {
    matches = transitInstants(date, time, zone);
    if (!matches.length) throw new Error('This local time does not exist in that timezone. Choose another time.');
  } catch (error) {
    status.textContent = error instanceof RangeError ? 'Enter a valid IANA timezone.' : error.message;
    choiceLabel.hidden = true;
    document.getElementById('transit-bodygraph').replaceChildren();
    document.getElementById('transit-content').replaceChildren();
    document.getElementById('transit-astro').replaceChildren();
    astroContext = null;
    closeDetail(); // nothing on screen for an open item to belong to
    return;
  }


  const selected = matches.find(m => String(m.instant) === choice.value) || matches[0];
  choiceLabel.hidden = matches.length < 2;
  choice.innerHTML = matches.map(m => `<option value="${m.instant}">${formatTransitOffset(m.offset)} (${new Date(m.instant).toISOString()})</option>`).join('');
  choice.value = String(selected.instant);
  status.textContent = `${date} · ${time} · ${zone} (${formatTransitOffset(selected.offset)}) · ${new Date(selected.instant).toISOString().replace('.000Z', 'Z')}`;
  const [transitDate, engineOffset] = engineTransitArguments(selected.instant);

  if (!transitLensChosen) transitLens = lensForContext('timing', TRANSIT_LENSES, 'human_design');
  const astro = transitLens === 'tropical';
  document.querySelectorAll('[data-transit-lens]').forEach(b => {
    const on = b.dataset.transitLens === transitLens;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  document.querySelector('#transits-view .transit-view-toolbar').hidden = astro;
  document.querySelector('#transits-view .transit-layout').hidden = astro;
  document.getElementById('transit-astro').hidden = !astro;
  if (astro) {
    transitDetailContext = null;
    renderAstroTransits(current, selected.instant);
    refreshDetail('astro-transit');
    return;
  }
  astroContext = null;

  const overlay = calculateHDTransits(current.chart, transitDate, engineOffset);
  const transitGates = Object.values(calculateTransitGates(transitDate, engineOffset)?.gates || {})
    .filter(Boolean)
    .map(g => g.gate);

  const mode = document.querySelector('input[name="transit-mode"]:checked').value;
  const model = buildTransitGraph(current.chart, overlay.transitGates, mode);
  renderTransitLegend(mode);

  // Bodygraph colored by activation source
  const graphContainer = document.getElementById('transit-bodygraph');
  if (graphContainer) {
    const context = { transitGates: overlay.transitGates, mode, model };
    transitDetailContext = context;
    context.api = renderBodygraph(graphContainer, current.chart, {
      planetColumns: false,
      animate: false,
      transitGates,
      transitModel: model,
      onGateClick: gate => openDetail('transit', 'gate', gate),
      onCenterClick: center => openDetail('transit', 'center', center),
      onHighlight: highlightTransitRows
    });
  }

  renderTransitContent(overlay, date, time);
  refreshDetail('transit'); // an open panel follows the new time
}

export function renderTransitContent(overlay, date = null) {
  const current = getCurrentChart();
  const mode = document.querySelector('input[name="transit-mode"]:checked').value;
  renderTransitSummary(overlay, buildTransitGraph(current.chart, overlay.transitGates, mode),
    document.getElementById('transit-status')?.textContent || `${date} · 12:00 UTC`);

}

/** Astrology lens: transits as an outer ring on the natal wheel, then the aspects and the sky. */
function renderAstroTransits(current, instant) {
  const box = document.getElementById('transit-astro');
  const data = lensData(current);
  const houseSystem = getPreferences().houseSystem;
  const transits = astroTransits(data, houseSystem, instant);
  astroContext = { data, chart: current.chart, geneKeys: current.geneKeys, houseSystem, transits };
  box.innerHTML = astroTransitsHtml(data, houseSystem, transits);
}

const ord = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Pure HTML for the Astrology transits panel (every value escaped). */
export function astroTransitsHtml(data, houseSystem, transits) {
  const natal = data.astrology(houseSystem);
  const cusps = data.anglesKnown ? (natal.houses?.cusps || []).map(c => c.longitude) : null;
  const points = TROPICAL_PLANETS.map(key => ({ key, p: tropicalPoint(natal, key) }))
    .filter(x => x.p?.longitude != null).map(x => ({ key: x.key, lon: x.p.longitude }));
  const outer = transits.positions.map(p => ({
    key: p.key, lon: p.longitude,
    label: `${planetName(p.key)} now in ${p.sign} ${p.degree}${p.retrograde ? ', retrograde' : ''}`
  }));
  const wheel = wheelSvg({
    points, aspects: [], cusps: cusps?.length === 12 ? cusps : null, outer,
    asc: data.anglesKnown ? natal.rising?.longitude : null,
    mc: data.anglesKnown ? natal.midheaven?.longitude : null
  });
  const top = transits.aspects.slice(0, 12);
  const houseNote = data.anglesKnown
    ? `Houses: ${esc(HOUSE_LABELS[natal.houses?.system] || HOUSE_LABELS[houseSystem])}.`
    : 'Without an exact birth time and place, houses and the angles are left out.';
  return `
    <div class="tropical-layout">
      <div class="wheel-wrap">${wheel}
        <p class="wheel-legend">Inner: your birth chart · outer ring: the sky at this time</p>
      </div>
      <div class="tropical-side">
        <div class="lens-panel">
          <div class="panel-title">Touching your chart</div>
          <div class="lens-list">
            ${top.map(a => `
              <button type="button" class="lens-row aspect-row ${a.aspect === 'square' || a.aspect === 'opposition' ? 'hard' : a.aspect === 'conjunction' ? 'conj' : 'soft'}" ${dt('ttaspect', transitAspectId(a))}>
                <span class="lr-name">${esc(planetName(a.transitPlanet))} <span class="asp-sym" aria-hidden="true">${esc(a.symbol)}</span> natal ${esc(planetName(a.natalPlanet))}</span>
                <span class="lr-val">${esc(cap(a.aspect))} · ${esc(a.orb.toFixed(1))}° · ${a.applying ? 'applying' : 'separating'}${a.transitHouse ? ` · ${ord(a.transitHouse)} house` : ''}</span>
              </button>`).join('') || '<p class="dp-muted">No close aspects to your natal planets at this time.</p>'}
          </div>
          <p class="lens-foot">Tightest first. Applying aspects are building; separating ones are easing.</p>
        </div>
      </div>
    </div>
    <div class="lens-panel transit-sky">
      <div class="panel-title">In the sky</div>
      <div class="lens-list">
        ${transits.positions.map(p => `
          <button type="button" class="lens-row" ${dt('tsky', p.key)}>
            <span class="lr-glyph" aria-hidden="true">${esc(glyph(p.key))}</span>
            <span class="lr-name">${esc(planetName(p.key))}${p.retrograde ? ' <span class="lr-retro" title="Retrograde">℞</span>' : ''}</span>
            <span class="lr-val">${SIGN_GLYPHS[signIndex(p.longitude)]}︎ ${esc(p.sign)} ${esc(p.degree)}</span>
            ${p.house ? `<span class="lr-house" title="Your natal house">${p.house}</span>` : ''}
          </button>`).join('')}
      </div>
      <p class="lens-foot">${houseNote}${data.anglesKnown ? ' The last column is the natal house each planet is crossing.' : ''}</p>
    </div>`;
}
