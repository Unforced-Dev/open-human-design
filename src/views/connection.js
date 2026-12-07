/**
 * Connection view — how two people meet. Person A is the current chart;
 * Person B comes from saved people or a quick manual entry. Three lenses on
 * the same pair: Human Design (the combined bodygraph, default), Astrology
 * Synastry and Gene Keys. The first lens follows the Relationships lens
 * preference; every item opens the shared detail panel (pair scope).
 */

import { compareHumanDesign, compareAstrology, compareGeneKeys, CHANNELS } from 'natalengine';
import { lensData } from '../lib/lenses.js';
import { lensForContext } from '../lib/preferences.js';
import '../lib/lens-details.js'; // registers synastry / Gene Keys pair kinds
import { renderBodygraph } from '../bodygraph.js';
import { computeChart } from '../lib/chartdata.js';
import { listPeople, birthFromPerson, getSharedGuest } from '../lib/people.js';
import { createPlaceSearch } from '../lib/placesearch.js';
import { esc } from '../lib/format.js';
import { getCurrentChart } from './chart.js';
import { dt, dl, channelKeyOf, conditioningOf } from '../lib/details.js';
import { pairModel } from '../lib/pair.js';
import { CONNECTION_TYPES } from '../lib/glossary.js';
import { registerScope, openDetail, closeDetail, refreshDetail } from '../detail-panel.js';

let placeB = null;
let pairCtx = null;  // { a, b, nameA, nameB, comparison, model } of the comparison on screen
let compositeApi = null;

registerScope('pair', {
  context: () => pairCtx,
  onShow: (_entry, result) => compositeApi?.setPinned?.(result.pin || null),
  onClose: () => compositeApi?.setPinned?.(null)
});
let lastComparison = null;

export function rerenderConnectionGraphs() {
  if (lastComparison && lastComparison[1] === getCurrentChart()) {
    renderConnectionContent(...lastComparison, { keepPanel: true });
  }
}

export function setupConnectionView() {
  document.getElementById('conn-calculate').addEventListener('click', runComparison);
  placeB = createPlaceSearch(document.getElementById('conn-place'), {
    placeholder: 'Birth place (resolves the timezone)',
    getDateTime: () => ({
      date: document.getElementById('conn-date').value,
      time: document.getElementById('conn-time').value
    })
  });
}

/**
 * Is the shared guest the chart on screen? By id when either has one; an
 * unsaved chart (shared link, or a nameless invitee) has none, so compare
 * the birth data itself.
 */
function isSamePerson(guest, birth) {
  if (!birth) return false;
  if (guest.id || birth.id) return guest.id === birth.id;
  return guest.birthDate === birth.birthDate && guest.birthTime === birth.birthTime &&
    (guest.name || '') === (birth.name || '');
}

/** Refresh the saved-people picker each time the view opens. */
export function renderConnectionView() {
  const select = document.getElementById('conn-person');
  const people = listPeople();
  const current = getCurrentChart();
  const options = people
    .filter(p => p.id !== current?.birth?.id)
    .map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
    .join('');
  // A chart they arrived at via a share link stays comparable (P1-11).
  const guest = getSharedGuest();
  const guestOpt = guest?.name && guest?.birthDate && !isSamePerson(guest, current?.birth)
    ? `<option value="__guest">${esc(guest.name)} (shared chart)</option>` : '';
  select.innerHTML = `<option value="">— enter birth data below —</option>${guestOpt}${options}`;
  select.onchange = () => {
    document.getElementById('conn-manual').classList.toggle('hidden', !!select.value);
  };
}

/** Dyad loop: select the shared/invited person and run the comparison. */
export function compareWithGuest() {
  renderConnectionView();
  const select = document.getElementById('conn-person');
  if (!select || ![...select.options].some(o => o.value === '__guest')) return;
  select.value = '__guest';
  document.getElementById('conn-manual')?.classList.add('hidden');
  runComparison();
}

function runComparison() {
  const current = getCurrentChart();
  if (!current) return;

  const select = document.getElementById('conn-person');
  let birthB = null;

  if (select.value === '__guest') {
    birthB = getSharedGuest();
  } else if (select.value) {
    const person = listPeople().find(p => p.id === select.value);
    if (person) birthB = birthFromPerson(person);
  } else {
    const date = document.getElementById('conn-date').value;
    if (!date) return;
    const time = document.getElementById('conn-time').value || '12:00';
    const loc = placeB?.getBirthLocation(date, time);
    if (!loc) { placeB?.flagMissing(); return; } // no silent UTC=0
    birthB = {
      name: document.getElementById('conn-name').value.trim() || 'Person B',
      birthDate: date,
      birthTime: time,
      timezone: loc.timezone,
      location: loc.lat != null ? loc : null
    };
  }
  if (!birthB) return;

  const b = computeChart(birthB);
  const comparison = compareHumanDesign(current.chart, b.chart);
  renderConnectionContent(comparison, current, b);
}

// Person colors for the combined chart (theme-aware): teal = A, coral = B,
// gold = a channel/center the two only complete together.
function compositePalette() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  return dark
    ? { a: '#3db5a5', b: '#e8927a', bridged: '#cda64a' }
    : { a: '#2a9d8f', b: '#e07a5f', bridged: '#d4a23a' };
}


const CHANNEL_BY_NAME = Object.fromEntries(CHANNELS.map(ch => [ch.name, ch]));

const CONN_LENSES = [['human_design', 'Human Design'], ['synastry', 'Astrology Synastry'], ['gene_keys', 'Gene Keys']];
let connLens = null; // chosen this session; null = follow the Relationships preference

function relationshipLens() {
  const pref = lensForContext('relationships', ['human_design', 'tropical', 'sidereal', 'gene_keys'], 'human_design');
  return pref === 'tropical' || pref === 'sidereal' ? 'synastry' : pref;
}

function renderConnectionContent(comparison, a, b, { keepPanel = false } = {}) {
  lastComparison = [comparison, a, b];
  const container = document.getElementById('connection-content');
  container.dataset.detailScope = 'pair';
  if (!keepPanel) closeDetail(); // a panel from the previous comparison would be stale
  const nameA = a.birth.name || 'You';
  const nameB = b.birth.name || 'Person B';
  const astroA = lensData(a).astrology(), astroB = lensData(b).astrology();
  pairCtx = {
    a, b, nameA, nameB, comparison, model: pairModel(a.chart, b.chart),
    astro: compareAstrology(astroA, astroB),
    gk: compareGeneKeys(a.geneKeys, b.geneKeys),
    gkA: a.geneKeys, gkB: b.geneKeys
  };
  const lens = connLens || relationshipLens();

  container.innerHTML = `
    <div class="conn-lens-bar lens-switch" role="group" aria-label="Connection lens">
      ${CONN_LENSES.map(([id, label]) => `<button type="button" data-conn-lens="${id}" class="${id === lens ? 'active' : ''}" aria-pressed="${id === lens}">${label}</button>`).join('')}
    </div>
    <div id="conn-lens-body"></div>`;
  container.querySelectorAll('[data-conn-lens]').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.connLens === lens) return;
    connLens = btn.dataset.connLens;
    renderConnectionContent(comparison, a, b);
    container.querySelector(`[data-conn-lens="${connLens}"]`)?.focus();
  }));
  const body = container.querySelector('#conn-lens-body');
  if (lens === 'synastry') { compositeApi = null; body.innerHTML = synastryBody(pairCtx); return; }
  if (lens === 'gene_keys') { compositeApi = null; body.innerHTML = geneKeysBody(pairCtx); return; }
  renderHumanDesign(body, comparison, a, b, { keepPanel });
}

function renderHumanDesign(container, comparison, a, b, { keepPanel = false } = {}) {
  const { nameA, nameB } = pairCtx;
  const cc = comparison.connectionChart;
  const ti = comparison.typeInteraction;
  const ad = comparison.authorityDynamic;
  const ph = comparison.profileHarmony;
  const br = comparison.bridging;
  const stats = comparison.stats || {};

  const circuitBadge = (c) => c ? `<span class="circuit-badge ${esc(c)}">${esc(c)}</span>` : '';

  const connSection = ([key, t]) => {
    const items = cc.connections[key] || [];
    return `
      <div class="conn-section">
        <div class="conn-section-head">${dl('conntype', key, t.label, 'panel-title conn-type-link')}<span class="conn-count">${items.length}</span></div>
        <p class="panel-intro">${t.text}</p>
        ${items.length ? items.map(c => `
          <div class="connection-type" style="border-left:3px solid ${t.color}" ${dt('channel', channelKeyOf(c.gates))}>
            <div class="conn-channel">${esc(c.channel)} <span class="conn-gates">(${c.gates.join('–')})</span> ${circuitBadge(c.circuit)}</div>
            <div class="conn-desc">${esc(c.description)}</div>
          </div>`).join('')
        : `<div class="conn-empty">No ${t.label.toLowerCase()} channels between you.</div>`}
      </div>`;
  };

  // Center conditioning map — who steadily influences whom.
  const cd = comparison.centerDynamics || [];
  const conditioning = conditioningOf(comparison, nameA, nameB).map(c =>
    `<div class="conn-center" ${dt('center', c.center)}><strong>${esc(c.centerName)}</strong> — ${esc(c.from)} conditions ${esc(c.to)} <span class="conn-center-theme">${esc(c.theme)}</span></div>`);
  const centerLinks = (dyn) => cd.filter(c => c.dynamic === dyn).map(c => dl('center', c.center, esc(c.centerName), 'inline-link'));
  const bothDefined = centerLinks('Both Defined');
  const bothOpen = centerLinks('Both Open');

  const cpal = compositePalette();

  container.innerHTML = `
    <div class="composite-wrap">
      <div class="panel-title">Your charts combined</div>
      <p class="panel-intro">One body, both of you — each half-channel colored by who brings it. A <strong>two-tone</strong> channel is an electromagnetic bond you only complete together. Tap any gate, channel, center or item below to learn more.</p>
      <div class="composite-legend">
        <button type="button" class="lg" ${dt('person', 'a')}><i style="background:${cpal.a}"></i>${esc(nameA)}</button>
        <button type="button" class="lg" ${dt('person', 'b')}><i style="background:${cpal.b}"></i>${esc(nameB)}</button>
        <button type="button" class="lg" ${dt('conntype', 'companionship')}><i class="lg-stripe" style="background:linear-gradient(45deg, ${cpal.a} 0 50%, ${cpal.b} 50% 100%)"></i>Both have it</button>
        <button type="button" class="lg" ${dt('conntype', 'electromagnetic')}><i style="background:${cpal.bridged}"></i>Made together</button>
      </div>
      <div id="conn-composite" class="composite-graph"></div>
    </div>

    <details class="composite-individuals">
      <summary>See each chart on its own</summary>
      <div class="connection-graphs">
        <div class="connection-graph" ${dt('person', 'a')}>
          <div class="connection-graph-name">${esc(nameA)}</div>
          <div class="connection-graph-type">${esc(a.chart.type.name)} ${esc(a.chart.profile.numbers)}</div>
          <div id="conn-graph-a"></div>
        </div>
        <div class="connection-graph" ${dt('person', 'b')}>
          <div class="connection-graph-name">${esc(nameB)}</div>
          <div class="connection-graph-type">${esc(b.chart.type.name)} ${esc(b.chart.profile.numbers)}</div>
          <div id="conn-graph-b"></div>
        </div>
      </div>
    </details>

    <div class="conn-dynamic" ${dt('pairtypes', '-')}>
      <div class="panel-title">${esc(ti.dynamic)}</div>
      <div class="conn-dynamic-sub">${esc(ti.typeA)} + ${esc(ti.typeB)}</div>
      <p><strong>Gifts</strong> · ${esc(ti.gifts)}</p>
      <p><strong>Challenge</strong> · ${esc(ti.challenges)}</p>
      <p><strong>Make it work</strong> · ${esc(ti.tips)}</p>
    </div>

    <div class="foundation-grid" style="margin-bottom:8px">
      <div class="foundation-item foundation-clickable" ${dt('composite', '-')}><div class="label">Together you are</div><div class="value">${esc(cc.compositeType)}</div><div class="detail">${cc.compositeChannelCount} channels combined</div></div>
      <div class="foundation-item foundation-clickable" ${dt('conntype', 'electromagnetic')}><div class="label">Attraction</div><div class="value">${stats.electromagneticCount ?? cc.connections.electromagnetic.length}</div><div class="detail">electromagnetic links</div></div>
      <div class="foundation-item foundation-clickable" ${dt('conditioning', '-')}><div class="label">Conditioning</div><div class="value">${stats.conditioningCenters ?? conditioning.length}</div><div class="detail">centers one shapes in the other</div></div>
    </div>

    <div class="conn-card" ${dt('pairauthority', '-')}>
      <div class="panel-title">How you decide together</div>
      <p class="panel-intro">${esc(ad.authorityA)} + ${esc(ad.authorityB)} — ${esc(ad.description)} ${ad.timing ? `<em>Timing: ${esc(ad.timing)}.</em>` : ''}</p>
    </div>

    <div class="conn-card" ${dt('pairprofiles', '-')}>
      <div class="panel-title">Profiles</div>
      <p class="panel-intro">${esc(ph.nameA)} (${esc(ph.profileA)}) + ${esc(ph.nameB)} (${esc(ph.profileB)}) — ${esc(ph.description)}</p>
    </div>

    <div class="panel-title" style="margin-top:22px">The four ways your channels connect</div>
    ${Object.entries(CONNECTION_TYPES).map(connSection).join('')}

    <div class="panel-title" style="margin-top:22px">Your centers together</div>
    <p class="panel-intro">Where one of you is defined and the other open, the defined person steadily conditions the open one — a consistent, often unspoken influence.</p>
    ${conditioning.length ? conditioning.join('') : '<div class="conn-empty">Neither of you conditions the other’s centers — an unusually independent pairing.</div>'}
    ${bothDefined.length ? `<p class="conn-note"><strong>Both defined:</strong> ${bothDefined.join(', ')} — consistent, fixed common ground.</p>` : ''}
    ${bothOpen.length ? `<p class="conn-note"><strong>Both open:</strong> ${bothOpen.join(', ')} — you amplify each other (and the room) here; watch for shared not-self patterns.</p>` : ''}

    ${br?.bridgedChannels?.length ? `
      <div class="panel-title" style="margin-top:22px">What you create together</div>
      <p class="panel-intro">${esc(br.description)}</p>
      <div class="pills">${br.bridgedChannels.map(c => {
        const ch = CHANNEL_BY_NAME[c.channel];
        return ch ? dl('channel', channelKeyOf(ch.gates), `${esc(c.channel)} · ${esc(c.theme)}`, 'pill')
          : `<span class="pill">${esc(c.channel)} · ${esc(c.theme)}</span>`;
      }).join('')}</div>` : ''}

    <div class="panel-title" style="margin-top:22px">In a nutshell</div>
    <p>${esc(comparison.summary)}</p>
  `;

  // The hero: one combined bodygraph, colored by who brings each gate.
  compositeApi = renderBodygraph(container.querySelector('#conn-composite'), a.chart, {
    composite: {
      chartA: a.chart, chartB: b.chart,
      colorA: cpal.a, colorB: cpal.b, colorBridged: cpal.bridged,
      labelA: nameA, labelB: nameB
    },
    onGateClick: (g) => openDetail('pair', 'gate', g),
    onCenterClick: (key) => openDetail('pair', 'center', key)
  });

  renderBodygraph(container.querySelector('#conn-graph-a'), a.chart, { compact: true });
  renderBodygraph(container.querySelector('#conn-graph-b'), b.chart, { compact: true });
  if (keepPanel) refreshDetail('pair'); // re-pin the open item on the new graph
}

// ---------------------------------------------------------------------------
// Astrology Synastry
// ---------------------------------------------------------------------------

const KEY_LINKS = [
  ['sunMoon', 'Sun and Moon'], ['moonMoon', 'Moon and Moon'], ['venusMars', 'Venus and Mars'],
  ['venusVenus', 'Venus and Venus'], ['sunSun', 'Sun and Sun'], ['moonVenus', 'Moon and Venus']
];
const cap = (x) => x ? x.charAt(0).toUpperCase() + x.slice(1) : '';
const pName = (k) => ({ northNode: 'North Node', southNode: 'South Node' }[k] || cap(k));

function synastryBody(ctx) {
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

function geneKeysBody(ctx) {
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
