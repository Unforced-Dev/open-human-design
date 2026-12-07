/**
 * Astrocartography — where on Earth each planet sat on an angle (MC, IC,
 * Ascendant, Descendant) at the birth moment, on a calm equirectangular map.
 *
 * Planet and angle chips keep the map legible (four planets by default).
 * "Explore any place" reuses the place search: pick a city, a marker drops
 * on the map and getLocationReport() says which lines run nearby.
 */

import { getLocationReport, ACG_PLANET_INFO } from 'natalengine';
import { esc } from '../../lib/format.js';
import { dt, dl } from '../../lib/details.js';
import { LAND_PATH } from '../../lib/worldmap.js';
import { acgPolylines, lineId, glyph } from '../../lib/lenses.js';
import { planetKeyOfName } from '../../lib/lens-details.js';
import { createPlaceSearch } from '../../lib/placesearch.js';
import { lensHead, lensNote } from './common.js';

const PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const ANGLES = ['MC', 'IC', 'ASC', 'DSC'];
const ANGLE_LABEL = { MC: 'Midheaven', IC: 'Imum Coeli', ASC: 'Rising', DSC: 'Setting' };

// Map box: latitude 84°N to 58°S (where people live), all longitudes.
const TOP = 6, BOTTOM = 148;
const VIEWBOX = `0 ${TOP} 360 ${BOTTOM - TOP}`;

let shownPlanets = new Set(['sun', 'moon', 'venus', 'jupiter']);
let shownAngles = new Set(ANGLES);
let place = null;   // { name, lat, lon, report } — survives lens switches, cleared per person
let placeFor = null;
let search = null;

/** The place on the map, for the detail panel's place:here kind. */
export const getPlace = () => place;

/** Leaving the map: drop the place search's document listener. */
export function closeAstrocartography() { search?.destroy(); search = null; }

const pathOf = (poly) => 'M' + poly.map(([x, y]) => `${x} ${y}`).join('L');

export function mapSvg(acg, { planets, angles, marker }) {
  const lines = acg.lines.filter(l => planets.has(l.planet) && angles.has(l.angle));
  const graticule = [-60, -30, 0, 30, 60].map(lat =>
    `<line class="acg-grat ${lat === 0 ? 'eq' : ''}" x1="0" x2="360" y1="${90 - lat}" y2="${90 - lat}"/>`).join('')
    + [-120, -60, 0, 60, 120].map(lon => `<line class="acg-grat" y1="${TOP}" y2="${BOTTOM}" x1="${lon + 180}" x2="${lon + 180}"/>`).join('');
  const drawn = lines.map(l => {
    const d = acgPolylines(l).map(pathOf).join('');
    if (!d) return '';
    const label = `${l.planetName} ${ANGLE_LABEL[l.angle]} line`;
    const tag = l.angle === 'MC' ? `<text class="acg-tag" x="${(l.longitude + 180 + 360) % 360}" y="${TOP + 5}">${esc(glyph(l.planet))}</text>` : '';
    return `<g class="acg-g p-${esc(l.planet)} a-${esc(l.angle)}" ${dt('acgline', lineId(l))} aria-label="${esc(label)}">
      <title>${esc(label)}</title>
      <path class="acg-hit" d="${d}"/>
      <path class="acg-line" d="${d}"/>
      ${tag}
    </g>`;
  }).join('');
  const m = marker ? (() => {
    const x = marker.lon + 180, y = 90 - marker.lat;
    return `<g class="acg-marker" transform="translate(${x.toFixed(2)} ${y.toFixed(2)})"><circle r="2.6" class="acg-marker-ring"/><circle r="1.1" class="acg-marker-dot"/></g>`;
  })() : '';
  return `<svg class="acg-map" viewBox="${VIEWBOX}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="World map of planetary lines">
    <rect class="acg-sea" x="0" y="${TOP}" width="360" height="${BOTTOM - TOP}"/>
    ${graticule}
    <path class="acg-land" d="${LAND_PATH}"/>
    ${drawn}
    ${m}
  </svg>`;
}

function reportHtml() {
  if (!place) return '<p class="dp-muted acg-empty">Pick a place to see which of your lines run through it.</p>';
  const r = place.report;
  return `
    <div class="acg-report" ${dt('place', 'here')}>
      <div class="acg-report-head"><strong>${esc(place.name)}</strong><span>${place.lat.toFixed(2)}°, ${place.lon.toFixed(2)}°</span></div>
      <p class="acg-summary">${esc(r.summary)}</p>
    </div>
    ${r.activeLines.length ? `<div class="lens-list">${r.activeLines.map(l => {
      const key = planetKeyOfName(l.planet);
      return `<button type="button" class="lens-row" ${dt('acgline', `${key}-${l.angle}`)}>
        <span class="lr-glyph acg-dot p-${esc(key)}" aria-hidden="true"></span>
        <span class="lr-name">${esc(l.planet)} ${esc(ANGLE_LABEL[l.angle] || l.angle)}</span>
        <span class="lr-val">${esc(l.interpretation)}</span>
        <span class="lr-house">${esc(l.distance)}°</span>
      </button>`;
    }).join('')}</div>` : ''}
    ${r.nearbyParans?.length ? `<p class="lens-foot">${r.nearbyParans.length} line crossing${r.nearbyParans.length === 1 ? '' : 's'} nearby — ${dl('place', 'here', 'see the full report', 'inline-link')}.</p>` : ''}`;
}

export function renderAstrocartography(container, data, { birth }) {
  if (placeFor !== data.current) { place = null; placeFor = data.current; }
  closeAstrocartography();

  if (!data.timeKnown) {
    container.innerHTML = `
      ${lensHead('Astrocartography', 'Where on Earth each of your planets was rising, setting or overhead when you were born.')}
      <div class="lens-panel acg-locked">
        ${lensNote('Astrocartography needs an exact birth time. The Earth turns one degree every four minutes, so a guessed time moves every line by hundreds of kilometres.')}
        <p class="lens-foot">Add your birth time to this chart (choose <em>Edit</em> or enter it again from <em>+ New chart</em>) and the map appears here.</p>
      </div>`;
    return;
  }

  const acg = data.acg();
  const birthPlace = birth.location?.lat != null ? { name: birth.location.name || 'Birth place', lat: birth.location.lat, lon: birth.location.lon } : null;

  container.innerHTML = `
    ${lensHead('Astrocartography', 'Where on Earth each of your planets was rising, setting or overhead when you were born. Tap a line, or explore a place.')}
    <div class="acg-filters">
      <div class="lp-chips" role="group" aria-label="Planets">
        ${PLANETS.map(p => `<button type="button" class="lp-chip acg-chip ${shownPlanets.has(p) ? 'on' : ''}" data-acg-planet="${p}" aria-pressed="${shownPlanets.has(p)}"><span class="acg-dot p-${p}" aria-hidden="true"></span>${esc(ACG_PLANET_INFO[p]?.name || p)}</button>`).join('')}
      </div>
      <div class="lp-chips" role="group" aria-label="Angles">
        ${ANGLES.map(a => `<button type="button" class="lp-chip acg-chip ${shownAngles.has(a) ? 'on' : ''}" data-acg-angle="${a}" aria-pressed="${shownAngles.has(a)}"><svg class="acg-swatch" viewBox="0 0 22 6" aria-hidden="true"><line class="a-${a}" x1="1" y1="3" x2="21" y2="3"/></svg>${esc(a)} · ${esc(ANGLE_LABEL[a])}</button>`).join('')}
      </div>
    </div>
    <div class="acg-map-wrap" id="acg-map" data-hscroll-ok>${mapSvg(acg, { planets: shownPlanets, angles: shownAngles, marker: place })}</div>

    <div class="lens-panel acg-explore">
      <div class="panel-title">Explore any place</div>
      <div class="acg-search-row">
        <div id="acg-search" class="acg-search"></div>
        ${birthPlace ? '<button type="button" class="btn-secondary btn-small" id="acg-birthplace">Birth place</button>' : ''}
      </div>
      <div id="acg-report" aria-live="polite">${reportHtml()}</div>
    </div>
    <p class="lens-foot">MC lines (solid) mark where a planet was overhead; IC (long dash) underfoot; rising (dash-dot) and setting (dotted) lines curve with latitude.</p>`;

  const wrap = container.querySelector('#acg-map');
  // On a phone the map is wider than the screen and pans sideways: keep the
  // chosen place (else the birth place) in the middle.
  const centerOn = (p) => {
    if (!p || wrap.scrollWidth <= wrap.clientWidth) return;
    wrap.scrollLeft = (p.lon + 180) / 360 * wrap.scrollWidth - wrap.clientWidth / 2;
  };
  const redrawMap = () => {
    const keep = wrap.scrollLeft;
    wrap.innerHTML = mapSvg(acg, { planets: shownPlanets, angles: shownAngles, marker: place });
    wrap.scrollLeft = keep;
  };
  requestAnimationFrame(() => centerOn(place || birthPlace));
  const choose = (p) => {
    place = { ...p, report: getLocationReport(acg, p.lat, p.lon, p.name) };
    redrawMap();
    centerOn(place);
    container.querySelector('#acg-report').innerHTML = reportHtml();
  };

  container.querySelectorAll('[data-acg-planet]').forEach(b => b.addEventListener('click', () => {
    const p = b.dataset.acgPlanet;
    shownPlanets.has(p) ? shownPlanets.delete(p) : shownPlanets.add(p);
    b.classList.toggle('on', shownPlanets.has(p));
    b.setAttribute('aria-pressed', String(shownPlanets.has(p)));
    redrawMap();
  }));
  container.querySelectorAll('[data-acg-angle]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.acgAngle;
    shownAngles.has(a) ? shownAngles.delete(a) : shownAngles.add(a);
    b.classList.toggle('on', shownAngles.has(a));
    b.setAttribute('aria-pressed', String(shownAngles.has(a)));
    redrawMap();
  }));
  container.querySelector('#acg-birthplace')?.addEventListener('click', () => choose(birthPlace));

  search = createPlaceSearch(container.querySelector('#acg-search'), {
    placeholder: 'Search any city',
    manualOffset: false,
    onPick: (p) => choose({ name: p.label, lat: p.latitude, lon: p.longitude })
  });
}
