/**
 * Sidereal (Vedic) — Lahiri ayanamsa, the grahas by rashi and nakshatra, a
 * Moon nakshatra card, and the Vimshottari Mahadasha timeline across the
 * person's life with the current period marked.
 */

import { esc } from '../../lib/format.js';
import { dt } from '../../lib/details.js';
import { SIDEREAL_PLANETS, grahaName, grahaGlyph, degreeInSign, currentDasha } from '../../lib/lenses.js';
import { lensHead, timeNote } from './common.js';

const year = (iso) => new Date(iso).getUTCFullYear();

export function renderSidereal(container, data, { now = new Date() } = {}) {
  const v = data.vedic();
  const moon = v.moonSign;
  const keys = [...SIDEREAL_PLANETS, ...(data.anglesKnown ? ['ascendant'] : [])];
  const dashas = v.dasha?.dashas || [];
  const cur = data.timeKnown ? currentDasha(v.dasha, now) : null;
  const t0 = dashas.length ? Date.parse(dashas[0].startDate) : 0;
  const t1 = dashas.length ? Date.parse(dashas[dashas.length - 1].endDate) : 1;
  const nowPct = Math.min(100, Math.max(0, (now.getTime() - t0) / (t1 - t0) * 100));
  const age = (iso) => Math.round((Date.parse(iso) - t0) / (365.25 * 864e5));

  container.innerHTML = `
    ${lensHead('Sidereal', 'Vedic astrology: the planets against the fixed stars, with the lunar mansions and the planetary periods of your life.')}
    ${timeNote(data, 'The Moon’s nakshatra and every dasha date depend on it, so treat them as rough.')}
    <div class="sidereal-top">
      <button type="button" class="moon-card" ${dt('nakshatra', moon.nakshatra.number)}>
        <span class="wc-lens">Moon nakshatra</span>
        <span class="mc-name">${esc(moon.nakshatra.name)}</span>
        <span class="wc-sub">Pada ${esc(moon.nakshatra.pada)} · ruled by ${esc(moon.nakshatra.lord)} · ${esc(moon.nakshatra.symbol)}</span>
        <span class="wc-sub">Moon in ${esc(moon.rashi.name)} (${esc(moon.rashi.westernName)}) ${esc(degreeInSign(v.positions.moon.longitude))}</span>
      </button>
      <div class="ayanamsa">
        <span class="wc-lens">Ayanamsa</span>
        <span class="ay-value">${esc(v.ayanamsa.formatted)}</span>
        <span class="wc-sub">${esc(v.ayanamsa.system)}: the gap between the tropical and sidereal zodiacs at your birth.</span>
      </div>
    </div>

    <div class="lens-panel">
      <div class="panel-title">Vimshottari dasha</div>
      ${cur ? `<p class="dasha-now">Now in <strong>${esc(cur.lord)}</strong> Mahadasha, about <strong>${cur.yearsRemaining.toFixed(1)} years</strong> left (until ${year(cur.endDate)}).</p>` : ''}
      <div class="dasha-bar" aria-hidden="true">
        ${dashas.map((d, i) => `
          <button type="button" tabindex="-1" class="dasha-seg ${cur?.index === i ? 'now' : ''} ${i % 2 ? 'alt' : ''}" style="flex-grow:${d.years.toFixed(3)}" data-detail="dasha:${i}" title="${esc(d.lord)} · ${year(d.startDate)}–${year(d.endDate)}">
            <span class="ds-lord">${esc(d.lord.slice(0, 2))}</span>
          </button>`).join('')}
        ${cur ? `<span class="dasha-now-mark" style="left:${nowPct.toFixed(2)}%" aria-hidden="true"></span>` : ''}
      </div>
      <div class="dasha-scale" aria-hidden="true"><span>Birth</span><span>age ${age(dashas[dashas.length - 1]?.endDate)}</span></div>
      <ol class="dasha-list">
        ${dashas.map((d, i) => `
          <li><button type="button" class="lens-row ${cur?.index === i ? 'now' : ''}" ${dt('dasha', i)}>
            <span class="lr-name">${esc(d.lord)}</span>
            <span class="lr-val">${year(d.startDate)} – ${year(d.endDate)} · age ${age(d.startDate)}–${age(d.endDate)}</span>
            ${cur?.index === i ? '<span class="lr-house">now</span>' : '<span class="lr-house"></span>'}
          </button></li>`).join('')}
      </ol>
    </div>

    <div class="lens-panel">
      <div class="panel-title">Planets</div>
      <div class="lens-list">
        ${keys.map(k => {
          const p = v.positions[k];
          if (!p?.rashi) return '';
          return `
          <button type="button" class="lens-row sid-row" ${dt('splanet', k)}>
            <span class="lr-glyph" aria-hidden="true">${esc(k === 'ascendant' ? 'AC' : grahaGlyph(k))}</span>
            <span class="lr-name">${esc(k === 'ascendant' ? 'Lagna (Ascendant)' : grahaName(k))}</span>
            <span class="lr-val">${esc(p.rashi.name)} ${esc(degreeInSign(p.longitude))}</span>
            <span class="lr-nak">${esc(p.nakshatra.name)} · ${esc(p.nakshatra.pada)}</span>
          </button>`;
        }).join('')}
      </div>
      <p class="lens-foot">Rashi, degree, then nakshatra and pada. Uranus, Neptune and Pluto are not part of the classical Vedic chart; Woven shows their sidereal places.</p>
    </div>`;
}
