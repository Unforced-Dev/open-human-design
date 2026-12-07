/**
 * Tropical astrology — a natal wheel drawn in the app's ink-and-paper style,
 * the Big Three, a planet table (with houses when the angles are known),
 * the major aspects, and element / mode balance.
 *
 * The wheel uses CSS classes for every colour, so light, dark and print all
 * come from styles.css. Planets and aspects open the detail panel.
 */

import { esc } from '../../lib/format.js';
import { dt } from '../../lib/details.js';
import {
  TROPICAL_PLANETS, SIGNS, SIGN_GLYPHS, glyph, planetName, tropicalPoint, degreeInSign,
  signIndex, housesFor, houseOf, balanceOf
} from '../../lib/lenses.js';
import { aspectId } from '../../lib/lens-details.js';
import { HOUSE_SYSTEMS, HOUSE_LABELS, savePreferences } from '../../lib/preferences.js';
import { lensHead, timeNote } from './common.js';

const MAJOR = ['conjunction', 'opposition', 'trine', 'square', 'sextile'];
const HARD = new Set(['opposition', 'square']);
const norm = (x) => ((x % 360) + 360) % 360;

/**
 * Spread glyphs so none sit closer than `min` degrees, keeping each as near
 * its true longitude as possible. Returns display longitudes by key.
 */
export function spreadGlyphs(points, min = 8) {
  const n = points.length;
  if (!n) return {};
  const sorted = [...points].sort((a, b) => a.lon - b.lon);
  // Unroll around the widest gap so the circle becomes a line.
  let gapAt = 0, widest = -1;
  for (let i = 0; i < n; i++) {
    const gap = norm(sorted[(i + 1) % n].lon - sorted[i].lon) || (n === 1 ? 360 : 0);
    if (gap > widest) { widest = gap; gapAt = (i + 1) % n; }
  }
  const order = [...sorted.slice(gapAt), ...sorted.slice(0, gapAt)];
  const base = order[0].lon;
  const pos = order.map(p => norm(p.lon - base));
  const want = [...pos];
  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 1; i < n; i++) {
      const gap = pos[i] - pos[i - 1];
      if (gap < min) {
        const push = (min - gap) / 2;
        pos[i - 1] -= push; pos[i] += push; moved = true;
      }
    }
    // Ease back toward true positions where there is room.
    for (let i = 0; i < n; i++) {
      const lo = i ? pos[i - 1] + min : -Infinity;
      const hi = i < n - 1 ? pos[i + 1] - min : Infinity;
      const target = Math.min(Math.max(want[i], lo), hi);
      pos[i] += (target - pos[i]) * 0.3;
    }
    if (!moved) break;
  }
  return Object.fromEntries(order.map((p, i) => [p.key, norm(pos[i] + base)]));
}

/**
 * The wheel as an SVG string. `outer` (optional) adds a second ring outside
 * the signs: transiting planets [{ key, lon, label }], each opening tsky:<key>.
 */
export function wheelSvg({ points, aspects, asc, mc, cusps, outer = null }) {
  const R = 190, rSign = 158, rTick = 150, rGlyph = 132, rAsp = 104, rOuter = R + 20;
  const span = outer?.length ? 236 : 205;
  const rot = asc ?? 0; // the Ascendant (or 0° Aries) sits at nine o'clock
  const xy = (lon, r) => {
    const a = (180 + (lon - rot)) * Math.PI / 180;
    return [+(Math.cos(a) * r).toFixed(2), +(-Math.sin(a) * r).toFixed(2)];
  };
  const line = (lon, r1, r2, cls) => { const [x1, y1] = xy(lon, r1), [x2, y2] = xy(lon, r2); return `<line class="${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; };
  const arc = (l1, l2, r1, r2) => {
    const [a1, b1] = xy(l1, r2), [a2, b2] = xy(l2, r2), [c1, d1] = xy(l2, r1), [c2, d2] = xy(l1, r1);
    return `M${a1} ${b1}A${r2} ${r2} 0 0 0 ${a2} ${b2}L${c1} ${d1}A${r1} ${r1} 0 0 1 ${c2} ${d2}Z`;
  };

  const signs = SIGNS.map((s, i) => {
    const [gx, gy] = xy(i * 30 + 15, (R + rSign) / 2);
    return `<path class="wh-sign ${i % 2 ? 'alt' : ''}" d="${arc(i * 30, i * 30 + 30, rSign, R)}"/>
      ${line(i * 30, rSign, R, 'wh-rule')}
      <text class="wh-sign-glyph" x="${gx}" y="${gy}"><title>${s}</title>${SIGN_GLYPHS[i]}︎</text>`;
  }).join('');

  const ticks = [];
  for (let d = 0; d < 360; d += 5) ticks.push(line(d, rSign - (d % 10 ? 3 : 5), rSign, 'wh-tick'));

  const houses = cusps ? cusps.map((c, i) => {
    const mid = c + norm(cusps[(i + 1) % 12] - c) / 2;
    const [hx, hy] = xy(mid, rAsp + 10);
    return `${line(c, rAsp, rTick, 'wh-cusp')}<text class="wh-house-num" x="${hx}" y="${hy}">${i + 1}</text>`;
  }).join('') : '';

  const shown = spreadGlyphs(points.map(p => ({ key: p.key, lon: p.lon })));
  const planets = points.map(p => {
    const [tx1, ty1] = xy(p.lon, rSign), [tx2, ty2] = xy(p.lon, rTick);
    const [lx, ly] = xy(shown[p.key], rTick - 4);
    const [gx, gy] = xy(shown[p.key], rGlyph);
    return `<g class="wh-planet" ${dt('tplanet', p.key)} aria-label="${esc(planetName(p.key))} in ${esc(SIGNS[signIndex(p.lon)])} ${esc(degreeInSign(p.lon))}">
      <title>${esc(planetName(p.key))} · ${esc(SIGNS[signIndex(p.lon)])} ${esc(degreeInSign(p.lon))}</title>
      <line class="wh-ptick" x1="${tx1}" y1="${ty1}" x2="${tx2}" y2="${ty2}"/>
      <line class="wh-lead" x1="${tx2}" y1="${ty2}" x2="${lx}" y2="${ly}"/>
      <circle class="wh-hit" cx="${gx}" cy="${gy}" r="11"/>
      <text class="wh-glyph" x="${gx}" y="${gy}">${esc(glyph(p.key))}</text>
    </g>`;
  }).join('');

  const byKey = Object.fromEntries(points.map(p => [p.key, p.lon]));
  const aspectLines = aspects.filter(a => a.aspect !== 'conjunction' && byKey[a.planet1] != null && byKey[a.planet2] != null)
    .map(a => {
      const [x1, y1] = xy(byKey[a.planet1], rAsp), [x2, y2] = xy(byKey[a.planet2], rAsp);
      return `<line class="wh-aspect ${HARD.has(a.aspect) ? 'hard' : 'soft'}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }).join('');

  const axes = [];
  if (asc != null) {
    const [ax, ay] = xy(asc, R + 2), [dx, dy] = xy(asc + 180, R + 2);
    axes.push(line(asc, rAsp, R, 'wh-axis'), line(asc + 180, rAsp, R, 'wh-axis'),
      `<text class="wh-axis-label" x="${ax - 2}" y="${ay - 6}" text-anchor="end">AC</text>`,
      `<text class="wh-axis-label" x="${dx + 2}" y="${dy - 6}" text-anchor="start">DC</text>`);
  }
  if (mc != null) {
    const [mx, my] = xy(mc, R + 2);
    axes.push(line(mc, rAsp, R, 'wh-axis'), line(mc + 180, rAsp, R, 'wh-axis'),
      `<text class="wh-axis-label" x="${mx}" y="${my < 0 ? my - 4 : my + 12}">MC</text>`);
  }

  const outerShown = outer?.length ? spreadGlyphs(outer.map(p => ({ key: p.key, lon: p.lon })), 9) : {};
  const outerRing = outer?.length ? `<circle class="wh-ring faint" r="${R + 32}"/>` + outer.map(p => {
    const [x1, y1] = xy(p.lon, R), [x2, y2] = xy(p.lon, R + 6);
    const [lx, ly] = xy(outerShown[p.key], rOuter - 7);
    const [gx, gy] = xy(outerShown[p.key], rOuter);
    return `<g class="wh-planet wh-transit" ${dt('tsky', p.key)} aria-label="${esc(p.label)}">
      <title>${esc(p.label)}</title>
      <line class="wh-ptick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>
      <line class="wh-lead" x1="${x2}" y1="${y2}" x2="${lx}" y2="${ly}"/>
      <circle class="wh-hit" cx="${gx}" cy="${gy}" r="11"/>
      <text class="wh-glyph" x="${gx}" y="${gy}">${esc(glyph(p.key))}</text>
    </g>`;
  }).join('') : '';

  return `<svg class="natal-wheel${outer?.length ? ' has-transits' : ''}" viewBox="${-span} ${-span} ${span * 2} ${span * 2}" role="group" aria-label="${outer?.length ? 'Natal wheel with transits on the outer ring' : 'Natal wheel'}">
    <circle class="wh-ground" r="${R}"/>
    ${signs}
    <circle class="wh-ring" r="${R}"/><circle class="wh-ring" r="${rSign}"/>
    ${ticks.join('')}
    <circle class="wh-ring faint" r="${rAsp}"/>
    ${houses}
    ${aspectLines}
    ${axes.join('')}
    ${planets}
    ${outerRing}
  </svg>`;
}

export function renderTropical(container, data, { prefs }) {
  const astro = data.astrology(prefs.houseSystem);
  const houses = housesFor(astro, prefs.houseSystem, { anglesKnown: data.anglesKnown });
  const points = TROPICAL_PLANETS.map(key => ({ key, p: tropicalPoint(astro, key) }))
    .filter(x => x.p?.longitude != null).map(x => ({ key: x.key, lon: x.p.longitude, p: x.p }));
  const asc = data.anglesKnown ? astro.rising?.longitude : null;
  const mc = data.anglesKnown ? astro.midheaven?.longitude : null;
  const aspects = (astro.aspects || []).filter(a => MAJOR.includes(a.aspect)
    && (data.anglesKnown || !['rising', 'ascendant', 'midheaven'].includes(a.planet1) && !['rising', 'ascendant', 'midheaven'].includes(a.planet2)))
    .sort((a, b) => a.orb - b.orb);
  const bal = balanceOf(astro, { withAscendant: data.anglesKnown });
  const big = (key, label) => {
    const p = tropicalPoint(astro, key);
    if (!p || ((key === 'ascendant') && !data.anglesKnown)) {
      return `<div class="big3-item muted"><span class="b3-label">${label}</span><span class="b3-value">—</span><span class="b3-sub">needs birth time and place</span></div>`;
    }
    const i = signIndex(p.longitude);
    return `<button type="button" class="big3-item" ${dt('tplanet', key)}><span class="b3-label">${label}</span><span class="b3-value">${SIGN_GLYPHS[i]}︎ ${esc(SIGNS[i])}</span><span class="b3-sub">${esc(degreeInSign(p.longitude))}</span></button>`;
  };
  const bar = (label, n, total) => `
    <div class="bal-row"><span class="bal-label">${esc(label)}</span>
      <span class="bal-track" aria-hidden="true"><span class="bal-fill" style="width:${Math.round(n / total * 100)}%"></span></span>
      <span class="bal-n">${n}</span></div>`;
  const houseNote = !houses?.fallbackReason ? ''
    : `<p class="lens-note-inline">${houses.fallbackReason === 'polar-latitude'
      ? `${esc(HOUSE_LABELS[houses.requested])} houses can't be drawn this close to the pole, so these are Whole Sign.`
      : `${esc(HOUSE_LABELS[houses.requested])} houses couldn't be worked out for this chart, so these are Whole Sign.`}</p>`;

  container.innerHTML = `
    ${lensHead('Tropical', 'Western astrology: the planets against the twelve signs of the seasons.')}
    ${timeNote(data, 'The Moon may sit a few degrees off, and the Ascendant, Midheaven and houses are left out.')}
    <div class="tropical-layout">
      <div class="wheel-wrap">${wheelSvg({ points, aspects, asc, mc, cusps: houses?.cusps })}
        <p class="wheel-legend"><span class="lg-soft"></span>flowing <span class="lg-hard"></span>tense ${asc != null ? '· AC on the left' : '· 0° Aries on the left'}</p>
      </div>
      <div class="tropical-side">
        <div class="big3">${big('sun', 'Sun')}${big('moon', 'Moon')}${big('ascendant', 'Rising')}</div>
        <div class="lens-panel">
          <div class="lens-panel-head">
            <div class="panel-title">Planets</div>
            ${data.anglesKnown ? `<div class="seg seg-small" role="group" aria-label="House system">${HOUSE_SYSTEMS.map(h =>
              `<button type="button" data-house="${h}" class="${h === prefs.houseSystem ? 'active' : ''}" aria-pressed="${h === prefs.houseSystem}">${esc(HOUSE_LABELS[h])}</button>`).join('')}</div>` : ''}
          </div>
          ${houseNote}
          <div class="lens-list">
            ${points.map(({ key, lon }) => `
              <button type="button" class="lens-row" ${dt('tplanet', key)}>
                <span class="lr-glyph" aria-hidden="true">${esc(glyph(key))}</span>
                <span class="lr-name">${esc(planetName(key))}</span>
                <span class="lr-val">${SIGN_GLYPHS[signIndex(lon)]}︎ ${esc(SIGNS[signIndex(lon)])} ${esc(degreeInSign(lon))}</span>
                ${houses ? `<span class="lr-house" title="House">${houseOf(lon, houses.cusps)}</span>` : ''}
              </button>`).join('')}
            ${mc != null ? `
              <button type="button" class="lens-row" ${dt('tplanet', 'midheaven')}>
                <span class="lr-glyph" aria-hidden="true">MC</span><span class="lr-name">Midheaven</span>
                <span class="lr-val">${SIGN_GLYPHS[signIndex(mc)]}︎ ${esc(SIGNS[signIndex(mc)])} ${esc(degreeInSign(mc))}</span>
                ${houses ? '<span class="lr-house"></span>' : ''}
              </button>` : ''}
          </div>
          ${houses ? `<p class="lens-foot">The last column is the house (${esc(HOUSE_LABELS[houses.system])}).</p>` : ''}
        </div>
      </div>
    </div>

    <div class="tropical-lower">
      <div class="lens-panel">
        <div class="panel-title">Major aspects</div>
        <div class="lens-list">
          ${aspects.slice(0, 16).map(a => `
            <button type="button" class="lens-row aspect-row ${HARD.has(a.aspect) ? 'hard' : a.aspect === 'conjunction' ? 'conj' : 'soft'}" ${dt('aspect', aspectId(a))}>
              <span class="lr-name">${esc(planetName(a.planet1 === 'rising' ? 'ascendant' : a.planet1))} <span class="asp-sym" aria-hidden="true">${esc(a.symbol)}</span> ${esc(planetName(a.planet2 === 'rising' ? 'ascendant' : a.planet2))}</span>
              <span class="lr-val">${esc(a.aspect)} · ${esc(a.exactOrb || `${a.orb}°`)}</span>
            </button>`).join('') || '<p class="dp-muted">No major aspects.</p>'}
        </div>
      </div>
      <div class="lens-panel">
        <div class="panel-title">Balance</div>
        <div class="bal-group">${Object.entries(bal.elements).map(([k, n]) => bar(k, n, bal.total)).join('')}</div>
        <div class="bal-group">${Object.entries(bal.modalities).map(([k, n]) => bar(k, n, bal.total)).join('')}</div>
        <p class="lens-foot">Counted over the ten planets${data.anglesKnown ? ' and the Ascendant' : ''}.</p>
      </div>
    </div>`;

  container.querySelectorAll('[data-house]').forEach(b => b.addEventListener('click', () => {
    savePreferences({ houseSystem: b.dataset.house }); // re-renders through the preference listener
    container.querySelector(`[data-house="${b.dataset.house}"]`)?.focus();
  }));
}
