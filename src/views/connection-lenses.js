/**
 * Connection lenses beyond Human Design — Astrology Synastry and Gene Keys.
 * Pure templates: (pair context) → HTML, every value through esc(); items
 * carry data-detail kinds registered in lib/lens-details.js (pair scope).
 *
 * ctx: { nameA, nameB, astro (compareAstrology), gk (compareGeneKeys), gkA, gkB }
 */

import { esc } from '../lib/format.js';
import { dt, dl } from '../lib/details.js';

// ---------------------------------------------------------------------------
// Astrology Synastry
// ---------------------------------------------------------------------------

const KEY_LINKS = [
  ['sunMoon', 'Sun and Moon'], ['moonMoon', 'Moon and Moon'], ['venusMars', 'Venus and Mars'],
  ['venusVenus', 'Venus and Venus'], ['sunSun', 'Sun and Sun'], ['moonVenus', 'Moon and Venus']
];
const cap = (x) => x ? x.charAt(0).toUpperCase() + x.slice(1) : '';
const pName = (k) => ({ northNode: 'North Node', southNode: 'South Node' }[k] || cap(k));

export function synastryBody(ctx) {
  const { astro, nameA, nameB } = ctx;
  const list = astro.synastryAspects || [];
  const indexOf = (x) => list.findIndex(y => y.planetA === x.planetA && y.planetB === x.planetB && y.aspect === x.aspect);
  const keys = KEY_LINKS.map(([k, label]) => [astro.keyConnections?.[k], label]).filter(([x]) => x);
  const sorted = list.map((x, i) => ({ x, i })).filter(({ x }) => x.nature === 'major').sort((p, q) => p.x.orb - q.x.orb).slice(0, 24);
  const sum = astro.aspectSummary || {};
  return `
    <div class="conn-dynamic">
      <div class="panel-title">Astrology Synastry</div>
      <div class="conn-dynamic-sub">${esc(sum.harmonious ?? 0)} flowing · ${esc(sum.challenging ?? 0)} tense aspects between your planets</div>
      <p>${esc(astro.summary)}</p>
    </div>
    ${keys.length ? `
      <div class="panel-title" style="margin-top:22px">Key links</div>
      ${keys.map(([x, label]) => `
        <div class="conn-card syn-card ${x.harmony >= 0.5 ? 'soft' : 'hard'}" ${dt('synastry', indexOf(x))}>
          <div class="conn-channel">${esc(label)} · ${esc(x.aspect)} <span class="conn-gates">${esc(nameA)}'s ${esc(pName(x.planetA))} in ${esc(x.signA)}, ${esc(nameB)}'s ${esc(pName(x.planetB))} in ${esc(x.signB)}</span></div>
          <div class="conn-desc">${esc(x.meaning)}</div>
        </div>`).join('')}` : ''}
    ${astro.elementHarmony ? `
      <div class="conn-card">
        <div class="panel-title">Elements</div>
        <p class="panel-intro">${esc(nameA)}: mostly ${esc(astro.elementHarmony.personA?.dominant)} · ${esc(nameB)}: mostly ${esc(astro.elementHarmony.personB?.dominant)} — ${esc(astro.elementHarmony.description)}</p>
      </div>` : ''}
    <div class="panel-title" style="margin-top:22px">Closest aspects</div>
    <p class="panel-intro">${esc(nameA)}'s planet first, ${esc(nameB)}'s second; tighter orbs are felt more.</p>
    <div class="lens-list">
      ${sorted.map(({ x, i }) => `
        <button type="button" class="lens-row aspect-row ${x.harmony >= 0.5 ? 'soft' : 'hard'}" ${dt('synastry', i)}>
          <span class="lr-name">${esc(pName(x.planetA))} <span class="asp-sym" aria-hidden="true">${esc(x.symbol)}</span> ${esc(pName(x.planetB))}</span>
          <span class="lr-val">${esc(x.aspect)} · ${esc(x.orb)}°</span>
        </button>`).join('')}
    </div>
    <p class="lens-foot">Tropical positions. Without birth times the Moon may be a few degrees off.</p>`;
}

// ---------------------------------------------------------------------------
// Gene Keys
// ---------------------------------------------------------------------------

export function geneKeysBody(ctx) {
  const { gk, nameA, nameB, gkA, gkB } = ctx;
  const shared = gk.sharedKeys || [];
  const partners = gk.complementaryPairs || [];
  const align = [['activation', 'Activation', gk.activationAlignment], ['venus', 'Venus', gk.venusAlignment], ['pearl', 'Pearl', gk.pearlAlignment]];
  const lw = (g) => g.activationSequence.lifeWork;
  return `
    <div class="conn-dynamic">
      <div class="panel-title">Gene Keys</div>
      <div class="conn-dynamic-sub">${esc(nameA)} · Life's Work ${esc(lw(gkA).keyLine)} ${esc(lw(gkA).gift)} — ${esc(nameB)} · Life's Work ${esc(lw(gkB).keyLine)} ${esc(lw(gkB).gift)}</div>
      <p>${esc(gk.summary)}</p>
    </div>
    <div class="foundation-grid" style="margin-bottom:8px">
      ${align.map(([id, label, al]) => al ? `
        <div class="foundation-item foundation-clickable" ${dt('gkalign', id)}>
          <div class="label">${esc(label)} Sequences</div>
          <div class="detail">${esc(al.description)}</div>
        </div>` : '').join('')}
    </div>
    <div class="panel-title" style="margin-top:22px">Shared keys</div>
    ${shared.length ? `<div class="pills">${shared.map(x => dl('gkshared', x.key, `Key ${esc(x.key)} · ${esc(x.theme)}`, 'pill')).join('')}</div>`
      : '<div class="conn-empty">No Gene Key appears in both of your profiles.</div>'}
    <div class="panel-title" style="margin-top:22px">Programming partners</div>
    <p class="panel-intro">Opposite keys on the wheel — one of you carries what completes the other.</p>
    ${partners.length ? partners.map((x, i) => `
      <div class="conn-card" ${dt('gkpartner', i)}>
        <div class="conn-channel">Key ${esc(x.keyA)} ${esc(x.themeA)} ↔ Key ${esc(x.keyB)} ${esc(x.themeB)}</div>
        <div class="conn-desc">${esc(x.growthPath)}</div>
      </div>`).join('') : '<div class="conn-empty">No programming partner pairs between you.</div>'}`;
}
