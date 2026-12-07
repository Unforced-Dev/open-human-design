/**
 * Detail renderers for the lens views (Woven, Gene Keys, Tropical, Sidereal,
 * Astrocartography) and the multi-lens Connection (Synastry, Gene Keys).
 *
 * Same contract as lib/details.js: pure (kind, id, ctx) → { label, title,
 * body } HTML strings, every value passed through esc(). Importing this
 * module registers the kinds:
 *
 *   lens scope (ctx: { data, chart, geneKeys, houseSystem, place? }), which
 *   also inherits every chart kind (gate, line, planet…):
 *     woven:<planet>  sphere:<sequence>.<sphere>  tplanet:<planet>
 *     aspect:<p1>~<p2>~<aspect>  splanet:<graha>  nakshatra:<1-27>
 *     dasha:<index>  acgline:<planet>-<angle>  place:here
 *
 *   pair scope (ctx adds { astro, gk } — see views/connection.js):
 *     synastry:<index>  gkpartner:<index>  gkshared:<key>  gkalign:<sequence>
 */

import {
  GATES, GENE_KEY_DESCRIPTIONS, HEXAGRAM_DESCRIPTIONS, GATE_DESCRIPTIONS, ACG_ANGLE_INFO, DASHA_YEARS,
  NAKSHATRAS, RASHIS
} from 'natalengine';
import { esc } from './format.js';
import { addRenderers, dl, section, para, gateLink } from './details.js';
import { PLANET_TEXT } from './glossary.js';
import {
  planetName, glyph, grahaName, grahaGlyph, tropicalPoint, degreeInSign, signIndex,
  SIGNS, SIGN_GLYPHS, housesFor, houseOf, currentDasha, transitAspectId
} from './lenses.js';

/** Points that need an exact birth time and place. The engine names them ascendant and
 * midheaven; 'rising' is accepted as an alias, defensively. */
const ANGLE_KEYS = ['ascendant', 'rising', 'midheaven'];
const touchesAngle = (a) => ANGLE_KEYS.includes(a.planet1) || ANGLE_KEYS.includes(a.planet2);

const row = (label, value) => `<div class="dp-row"><span>${label}</span><span class="dp-row-note">${value}</span></div>`;
const spectrum = (gk) => gk ? `<div class="gk-spectrum"><span class="gk-shadow">${esc(gk.shadow)}</span><span class="gk-arrow">→</span><span class="gk-gift">${esc(gk.gift)}</span><span class="gk-arrow">→</span><span class="gk-siddhi">${esc(gk.siddhi)}</span></div>` : '';
const yearOf = (iso) => new Date(iso).getUTCFullYear();

// Original, plain phrasing — what each placement speaks to.
const TROPICAL_EXTRA = {
  northNode: 'Where you are growing toward: unfamiliar ground that rewards the effort.',
  southNode: 'What comes easily from the past: talents to draw on, habits to grow beyond.',
  earth: 'The point opposite the Sun. Astrology rarely names it; Human Design reads it as what grounds you.',
  ascendant: 'The sign rising on the eastern horizon at birth: how you meet the world and how it first meets you.',
  midheaven: 'The highest point of the sky at birth: your public direction and the work you are seen for.'
};

const GRAHA_TEXT = {
  sun: 'Soul, father, authority and vitality.',
  moon: 'Mind, mother, feeling and how you settle.',
  mars: 'Courage, siblings, land and drive.',
  mercury: 'Speech, learning, trade and wit.',
  jupiter: 'Teachers, wisdom, children and grace.',
  venus: 'Love, beauty, comfort and partnership.',
  saturn: 'Time, work, endurance and duty.',
  rahu: 'Hunger for the new: ambition, foreign things, the unconventional.',
  ketu: 'Letting go: detachment, past skill, the inward turn.'
};

const DASHA_TEXT = {
  Ketu: 'A quieter, inward period: endings, simplification, spiritual turning.',
  Venus: 'A long period of relationships, comfort, art and enjoyment.',
  Sun: 'A short period of visibility, authority and finding your own light.',
  Moon: 'A period of feeling, home, care and public connection.',
  Mars: 'A period of drive, courage, competition and getting things done.',
  Rahu: 'A period of ambition and sudden change, often toward the unfamiliar.',
  Jupiter: 'A period of growth, learning, teachers and good counsel.',
  Saturn: 'A long period of work, structure and patient maturing.',
  Mercury: 'A period of study, speech, trade and quick connections.'
};

const ASPECT_PLAIN = {
  conjunction: 'The two blend into one force, for better and worse.',
  opposition: 'The two pull in opposite directions and ask for balance.',
  trine: 'The two support each other easily — a natural talent.',
  square: 'The two press on each other — friction that builds strength.',
  sextile: 'The two cooperate when you put in a little effort.'
};

/** What each house speaks to (original phrasing). */
export const HOUSE_TEXT = {
  1: 'self, body and how you begin things',
  2: 'money, possessions and what you value',
  3: 'learning, siblings, neighbours and everyday talk',
  4: 'home, family and roots',
  5: 'play, romance, creativity and children',
  6: 'daily work, routines and health',
  7: 'partners and one-to-one relationships',
  8: 'shared resources, intimacy and deep change',
  9: 'travel, study, belief and meaning',
  10: 'vocation, reputation and public direction',
  11: 'friends, groups and hopes',
  12: 'rest, retreat and what is hidden'
};
const ordinal = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const houseLine = (h) => para(`The ${ordinal(h)} house: ${HOUSE_TEXT[h]}.`);

// ---------------------------------------------------------------------------
// Woven
// ---------------------------------------------------------------------------

function wovenDetail(key, ctx) {
  const r = ctx.data.woven(ctx.houseSystem).find(x => x.key === key);
  if (!r) return null;
  const t = r.tropical, s = r.sidereal, hd = r.hd, gk = r.geneKey;
  const astro = ctx.data.astrology();
  const tp = key === 'earth' ? null : tropicalPoint(astro, key);
  const signTraits = t ? signTraitsOf(astro, t.sign) : '';
  const gkFull = hd ? GENE_KEY_DESCRIPTIONS[hd.personality.gate] : null;
  const gateDesc = hd ? GATE_DESCRIPTIONS[hd.personality.gate] : null;
  return {
    label: 'Across the lenses',
    title: `${esc(r.glyph)} ${esc(r.name)}`,
    pin: hd ? { kind: 'gate', id: hd.personality.gate } : null,
    body: `
      ${para(PLANET_TEXT[key] || tp?.meaning || TROPICAL_EXTRA[key])}
      ${t ? section('Tropical', `
        <div class="dp-row">${key === 'earth' ? `<span>${esc(t.symbol)} ${esc(t.sign)} ${esc(t.degree)}</span>` : dl('tplanet', key, `${esc(t.symbol)} ${esc(t.sign)} ${esc(t.degree)}`)}${t.house ? `<span class="dp-row-note">house ${t.house}</span>` : ''}</div>
        ${signTraits ? para(signTraits) : ''}`) : ''}
      ${s ? section('Sidereal', `
        <div class="dp-row">${dl('nakshatra', s.nakshatraNumber, `${esc(s.rashi)} (${esc(s.westernName)}) ${esc(s.degree)}`)}<span class="dp-row-note">${esc(s.nakshatra)} · pada ${esc(s.pada)}</span></div>`) : ''}
      ${hd ? section('Human Design', `
        <div class="dp-chips">
          ${dl('planet', `personality.${key}`, `Personality · ${hd.personality.gate}.${hd.personality.line}`, 'act-personality')}
          ${hd.design ? dl('planet', `design.${key}`, `Design · ${hd.design.gate}.${hd.design.line}`, 'act-design') : ''}
        </div>
        <div class="dp-row">${gateLink(hd.personality.gate)}</div>
        ${gateDesc?.keynote ? `<div class="dp-keynote">${esc(gateDesc.keynote)}</div>` : ''}`) : ''}
      ${gk ? section(`Gene Key ${gk.key}.${gk.line}`, `${spectrum(gk)}${para(gkFull?.description)}`) : ''}
      ${!hd ? '<p class="dp-note">The Ascendant depends on the place and minute of birth; Human Design and Gene Keys use planets only.</p>' : ''}`
  };
}

function signTraitsOf(astro, signName) {
  const all = [astro.sun, astro.moon, astro.rising, astro.midheaven, ...Object.values(astro.planets || {}),
    astro.nodes?.north, astro.nodes?.south];
  const sign = all.find(p => p?.sign?.name === signName)?.sign;
  return sign ? `${sign.name}: ${sign.traits}. In shadow: ${sign.shadow}.` : '';
}

// ---------------------------------------------------------------------------
// Gene Keys
// ---------------------------------------------------------------------------

export const GK_SEQUENCES = [
  { id: 'activation', key: 'activationSequence', label: 'Activation', note: 'Your core purpose: what you do, how you grow, how you shine, what grounds you.' },
  { id: 'venus', key: 'venusSequence', label: 'Venus', note: 'Your heart: how you attract, think, feel and love.' },
  { id: 'pearl', key: 'pearlSequence', label: 'Pearl', note: 'Your prosperity: the work, the people and the gift that bring abundance.' }
];

/** Which planet activation each sphere comes from (Personality = conscious, Design = unconscious). */
export const SPHERE_SOURCE = {
  lifeWork: ['personality', 'sun'], evolution: ['personality', 'earth'],
  radiance: ['design', 'sun'], purpose: ['design', 'earth'],
  attraction: ['design', 'moon'], iq: ['personality', 'venus'], eq: ['personality', 'mars'], sq: ['design', 'venus'],
  vocation: ['design', 'mars'], culture: ['design', 'jupiter'], pearl: ['personality', 'jupiter']
};

function sphereDetail(id, ctx) {
  const [seqId, sphereId] = String(id).split('.');
  const seq = GK_SEQUENCES.find(s => s.id === seqId);
  const sp = seq && ctx.geneKeys?.[seq.key]?.[sphereId];
  if (!sp) return null;
  const gk = GENE_KEY_DESCRIPTIONS[sp.key];
  const hx = HEXAGRAM_DESCRIPTIONS[sp.key];
  const src = SPHERE_SOURCE[sphereId];
  const gate = GATES[sp.key];
  return {
    label: `${esc(seq.label)} Sequence · ${esc(sp.sphere)}`,
    title: `Gene Key ${sp.key}.${sp.line} · ${esc(sp.name)}`,
    pin: { kind: 'gate', id: sp.key },
    body: `
      ${spectrum(sp)}
      ${para(gk?.description)}
      ${hx ? section(`I Ching · Hexagram ${sp.key} · ${esc(hx.name)}`, `${para(hx.meaning)}${hx.lines?.[sp.line] ? `<div class="dp-card"><strong>Line ${sp.line}</strong>${para(hx.lines[sp.line])}</div>` : ''}`) : ''}
      ${gate ? section('Human Design', `
        <div class="dp-row">${gateLink(sp.key)}<span class="dp-row-note">${src ? `${src[0] === 'design' ? 'Design' : 'Personality'} ${esc(planetName(src[1]))}` : ''}</span></div>
        ${src ? `<div class="dp-chips">${dl('planet', `${src[0]}.${src[1]}`, `${esc(planetName(src[1]))} · ${sp.key}.${sp.line}`, `act-${src[0]}`)}</div>` : ''}`) : ''}
      <p class="dp-note">${esc(seq.note)}</p>`
  };
}

// ---------------------------------------------------------------------------
// Tropical
// ---------------------------------------------------------------------------

function tropicalPlanetDetail(rawKey, ctx) {
  const key = rawKey === 'rising' ? 'ascendant' : rawKey;
  const astro = ctx.data.astrology(ctx.houseSystem);
  if (ANGLE_KEYS.includes(key) && !ctx.data.anglesKnown) return null;
  const p = tropicalPoint(astro, key);
  if (p?.longitude == null) return null;
  const i = signIndex(p.longitude);
  const houses = housesFor(astro, ctx.houseSystem, { anglesKnown: ctx.data.anglesKnown });
  const house = houses && key !== 'ascendant' ? houseOf(p.longitude, houses.cusps) : null;
  const aspects = (astro.aspects || []).filter(a => (a.planet1 === key || a.planet2 === key)
    && (ctx.data.anglesKnown || !touchesAngle(a)));
  const act = ctx.chart?.gates?.personality?.[key];
  return {
    label: 'Tropical',
    title: `${esc(glyph(key))} ${esc(planetName(key))} in ${esc(SIGNS[i])}`,
    body: `
      <div class="dp-keynote">${esc(SIGN_GLYPHS[i])}︎ ${esc(SIGNS[i])} ${esc(degreeInSign(p.longitude))}${house ? ` · house ${house}` : ''}</div>
      ${para(p.meaning || TROPICAL_EXTRA[key])}
      ${house ? houseLine(house) : ''}
      ${p.sign ? para(`${p.sign.name}: ${p.sign.traits}. In shadow: ${p.sign.shadow}.`) : ''}
      ${p.sign ? section('The sign', `${row('Element', esc(p.sign.element))}${row('Mode', esc(p.sign.modality))}${row('Ruled by', esc(p.sign.ruler))}`) : ''}
      ${aspects.length ? section('Aspects', aspects.map(a => {
        const other = a.planet1 === key ? a.planet2 : a.planet1;
        return `<div class="dp-row">${dl('aspect', aspectId(a), `${esc(a.symbol)} ${esc(cap(a.aspect))} ${esc(planetName(other))}`)}<span class="dp-row-note">orb ${esc(a.exactOrb || `${a.orb}°`)}</span></div>`;
      }).join('')) : ''}
      ${act ? section('Same planet in Human Design', `<div class="dp-row">${gateLink(act.gate)}<span class="dp-row-note">line ${act.line}</span></div>`) : ''}`
  };
}

const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
export const aspectId = (a) => `${a.planet1}~${a.planet2}~${a.aspect}`;

function aspectDetail(id, ctx) {
  const astro = ctx.data.astrology();
  const a = (astro.aspects || []).find(x => aspectId(x) === id);
  if (!a || (!ctx.data.anglesKnown && touchesAngle(a))) return null;
  return {
    label: 'Aspect',
    title: `${esc(planetName(a.planet1))} ${esc(a.symbol)} ${esc(planetName(a.planet2))}`,
    body: `
      <div class="dp-keynote">${esc(cap(a.aspect))} · ${esc(a.angle)}° · orb ${esc(a.exactOrb || `${a.orb}°`)}${a.applying ? ' · applying' : ''}</div>
      ${para(ASPECT_PLAIN[a.aspect] || a.meaning)}
      ${para(a.meaning)}
      ${section('The two', `<div class="dp-chips">${dl('tplanet', a.planet1, `${esc(glyph(a.planet1))} ${esc(planetName(a.planet1))}`)}${dl('tplanet', a.planet2, `${esc(glyph(a.planet2))} ${esc(planetName(a.planet2))}`)}</div>`)}`
  };
}

// ---------------------------------------------------------------------------
// Sidereal
// ---------------------------------------------------------------------------

function siderealPlanetDetail(key, ctx) {
  const vedic = ctx.data.vedic();
  const p = vedic.positions?.[key];
  if (!p?.rashi || ((key === 'ascendant' || key === 'midheaven') && !ctx.data.anglesKnown)) return null;
  return {
    label: 'Sidereal (Lahiri)',
    title: `${esc(grahaGlyph(key))} ${esc(grahaName(key))} in ${esc(p.rashi.name)}`,
    body: `
      <div class="dp-keynote">${esc(p.rashi.symbol)}︎ ${esc(p.rashi.name)} (${esc(p.rashi.westernName)}) ${esc(degreeInSign(p.longitude))}</div>
      ${para(GRAHA_TEXT[key] || TROPICAL_EXTRA[key])}
      ${section('Placement', `
        ${row('Rashi ruler', esc(p.rashi.ruler))}
        ${row('Element · quality', `${esc(p.rashi.element)} · ${esc(p.rashi.quality)}`)}
        <div class="dp-row">${dl('nakshatra', p.nakshatra.number, `${esc(p.nakshatra.name)} nakshatra`)}<span class="dp-row-note">pada ${esc(p.nakshatra.pada)}</span></div>`)}
      <p class="dp-note">Sidereal positions sit ${esc(vedic.ayanamsa.formatted)} behind the tropical ones: the zodiac is measured against the stars, not the seasons.</p>`
  };
}

function nakshatraDetail(id, ctx) {
  const n = Number(id);
  const vedic = ctx.data.vedic();
  const here = Object.entries(vedic.positions || {}).filter(([k, p]) => p?.nakshatra?.number === n
    && (ctx.data.anglesKnown || (k !== 'ascendant' && k !== 'midheaven')));
  const nk = here[0]?.[1]?.nakshatra || NAKSHATRA_BY_NUMBER(n);
  if (!nk) return null;
  const span = 360 / 27;
  const start = (n - 1) * span;
  return {
    label: `Nakshatra ${n} of 27`,
    title: esc(nk.name),
    body: `
      <div class="dp-keynote">Symbol: ${esc(nk.symbol)} · Deity: ${esc(nk.deity)}</div>
      ${section('Ruled by', `<p class="dp-text">${esc(nk.lord)} — and so its dasha period is ${esc(nk.lord)}'s. ${esc(DASHA_TEXT[nk.lord] || '')}</p>`)}
      ${section('Span', `<p class="dp-text">${esc(SIGNS_SID(start))} to ${esc(SIGNS_SID(start + span))} sidereal, in four padas of 3°20′.</p>`)}
      ${here.length ? section('In this chart', `<div class="dp-chips">${here.map(([k, p]) =>
        dl('splanet', k, `${esc(grahaGlyph(k))} ${esc(grahaName(k))} · pada ${esc(p.nakshatra.pada)}`)).join('')}</div>`) : ''}
      <p class="dp-note">The 27 nakshatras are the lunar mansions: the Moon passes through about one a day. Your Moon's nakshatra sets the order of your dashas.</p>`
  };
}

const NAKSHATRA_BY_NUMBER = (n) => NAKSHATRAS.find(x => x.number === n);
const SIGNS_SID = (lon) => {
  const i = Math.floor((((lon % 360) + 360) % 360) / 30) % 12;
  return `${RASHIS[i]?.name || SIGNS[i]} ${degreeInSign(lon)}`;
};

function dashaDetail(id, ctx) {
  const vedic = ctx.data.vedic();
  const i = Number(id);
  const d = vedic.dasha?.dashas?.[i];
  if (!d) return null;
  const now = currentDasha(vedic.dasha, ctx.now || new Date());
  const isNow = now?.index === i;
  return {
    label: 'Vimshottari Mahadasha',
    title: `${esc(d.lord)} period`,
    body: `
      <div class="dp-keynote">${yearOf(d.startDate)} – ${yearOf(d.endDate)} · ${d.years.toFixed(1)} years${d.isPartial ? ' (the part left at birth)' : ''}</div>
      ${isNow ? `<p class="dp-text"><strong>Running now</strong> — about ${now.yearsRemaining.toFixed(1)} years remain.</p>` : ''}
      ${para(DASHA_TEXT[d.lord])}
      ${section('The planet', `<div class="dp-row">${dl('splanet', d.lord.toLowerCase(), `${esc(grahaGlyph(d.lord.toLowerCase()))} ${esc(grahaName(d.lord.toLowerCase()))}`)}<span class="dp-row-note">full period ${esc(DASHA_YEARS[d.lord])} years</span></div>`)}
      <p class="dp-note">Vimshottari is a 120-year cycle of nine planetary periods. Where it starts depends on the Moon's nakshatra at birth, so an exact birth time matters.</p>`
  };
}

// ---------------------------------------------------------------------------
// Astrocartography
// ---------------------------------------------------------------------------

const ANGLE_PLAIN = {
  MC: 'Where this planet was overhead: it shows up in your public life and work there.',
  IC: 'Where this planet was underfoot: it colors home, family and roots there.',
  ASC: 'Where this planet was rising: it colors how you come across and feel in yourself there.',
  DSC: 'Where this planet was setting: it shows up through partners and close others there.'
};

function acgLineDetail(id, ctx) {
  const line = ctx.data.acg().lines.find(l => `${l.planet}-${l.angle}` === id);
  if (!line) return null;
  const angle = ACG_ANGLE_INFO[line.angle];
  return {
    label: `${esc(line.angleName)} line`,
    title: `${esc(glyph(line.planet))} ${esc(line.planetName)} ${esc(line.angle)}`,
    body: `
      <div class="dp-keynote">${esc(line.interpretation)}</div>
      ${para(ANGLE_PLAIN[line.angle])}
      ${angle ? section(`${esc(angle.name)} (${esc(angle.abbreviation)})`, para(angle.meaning)) : ''}
      ${section(`${esc(line.planetName)}`, para(PLANET_TEXT[line.planet]))}
      <p class="dp-note">Lines are strongest within a few hundred kilometres. ${line.type === 'meridian' ? 'MC and IC lines run north–south.' : 'Rising and setting lines curve with latitude.'}</p>`
  };
}

function placeDetail(_id, ctx) {
  const r = ctx.place?.report;
  if (!r) return null;
  return {
    label: 'Place report',
    title: esc(r.location.name || `${r.location.latitude.toFixed(2)}, ${r.location.longitude.toFixed(2)}`),
    body: `
      <div class="dp-keynote">${esc(r.summary)}</div>
      ${section('Lines nearby', r.activeLines.length ? r.activeLines.map(l => `
        <div class="dp-row">${dl('acgline', `${PLANET_KEY_BY_NAME[l.planet] || String(l.planet).toLowerCase()}-${l.angle}`, `${esc(l.symbol)}︎ ${esc(l.planet)} ${esc(l.angle)}`)}<span class="dp-row-note">${esc(l.distance)}° away</span></div>
        ${para(l.interpretation)}`).join('') : '<p class="dp-muted">No planetary line within about 3° of this place.</p>')}
      ${r.nearbyParans?.length ? section('Crossings nearby', r.nearbyParans.slice(0, 6).map(p => para(p.interpretation)).join('')) : ''}`
  };
}

const PLANET_KEY_BY_NAME = {
  Sun: 'sun', Moon: 'moon', Mercury: 'mercury', Venus: 'venus', Mars: 'mars', Jupiter: 'jupiter',
  Saturn: 'saturn', Uranus: 'uranus', Neptune: 'neptune', Pluto: 'pluto'
};
export const planetKeyOfName = (name) => PLANET_KEY_BY_NAME[name] || String(name).toLowerCase();

// ---------------------------------------------------------------------------
// Connection: Astrology Synastry and Gene Keys
// ---------------------------------------------------------------------------

function synastryDetail(id, ctx) {
  const a = ctx.astro?.synastryAspects?.[Number(id)];
  if (!a) return null;
  return {
    label: 'Synastry aspect',
    title: `${esc(ctx.nameA)}'s ${esc(planetName(a.planetA))} ${esc(a.symbol)} ${esc(ctx.nameB)}'s ${esc(planetName(a.planetB))}`,
    body: `
      <div class="dp-keynote">${esc(cap(a.aspect))} · orb ${esc(a.orb)}° · ${a.harmony >= 0.5 ? 'flowing' : 'challenging'}</div>
      ${para(ASPECT_PLAIN[a.aspect])}
      ${para(a.meaning)}
      ${section('Placements', `${row(`${esc(ctx.nameA)}`, `${esc(planetName(a.planetA))} in ${esc(a.signA)}`)}${row(`${esc(ctx.nameB)}`, `${esc(planetName(a.planetB))} in ${esc(a.signB)}`)}`)}`
  };
}

function gkPartnerDetail(id, ctx) {
  const p = ctx.gk?.complementaryPairs?.[Number(id)];
  if (!p) return null;
  const ga = GENE_KEY_DESCRIPTIONS[p.keyA], gb = GENE_KEY_DESCRIPTIONS[p.keyB];
  return {
    label: esc(p.relationship),
    title: `Gene Keys ${p.keyA} & ${p.keyB}`,
    body: `
      <div class="dp-keynote">${esc(p.growthPath)}</div>
      ${section(`${esc(ctx.nameA)} · Key ${p.keyA} · ${esc(p.themeA)}`, spectrum(ga))}
      ${section(`${esc(ctx.nameB)} · Key ${p.keyB} · ${esc(p.themeB)}`, spectrum(gb))}
      <p class="dp-note">Programming partners sit opposite each other on the wheel: each key completes the other.</p>`
  };
}

function gkSharedDetail(id, ctx) {
  const k = Number(id);
  const s = (ctx.gk?.sharedKeys || []).find(x => Number(x.key ?? x) === k);
  const gk = GENE_KEY_DESCRIPTIONS[k];
  if (!s || !gk) return null;
  return {
    label: 'Shared Gene Key',
    title: `Gene Key ${k}`,
    body: `${spectrum(gk)}
      ${section('Where it sits', `${row(esc(ctx.nameA), esc((s.spheresA || []).join(', ')))}${row(esc(ctx.nameB), esc((s.spheresB || []).join(', ')))}`)}
      ${s.resonance ? para(s.resonance) : ''}
      ${para(gk.description)}
      <p class="dp-note">You both carry this key, so you recognize its shadow and its gift in each other.</p>`
  };
}

const ALIGN = { activation: ['activationAlignment', 'Activation'], venus: ['venusAlignment', 'Venus'], pearl: ['pearlAlignment', 'Pearl'] };
function gkAlignDetail(id, ctx) {
  const [field, label] = ALIGN[id] || [];
  const al = field && ctx.gk?.[field];
  if (!al) return null;
  const seq = GK_SEQUENCES.find(s => s.id === id);
  const sideBySide = (gks) => Object.values(gks?.[seq.key] || {}).map(sp =>
    `${row(esc(sp.sphere), `${sp.key}.${sp.line} · ${esc(sp.gift)}`)}`).join('');
  return {
    label: 'Gene Keys',
    title: `${esc(label)} Sequences together`,
    body: `
      <div class="dp-keynote">${esc(al.description)}</div>
      ${section(esc(ctx.nameA), sideBySide(ctx.gkA))}
      ${section(esc(ctx.nameB), sideBySide(ctx.gkB))}
      <p class="dp-note">${esc(seq.note)}</p>`
  };
}

// ---------------------------------------------------------------------------
// Astrology transits (ctx.transits from lenses.js#astroTransits)
// ---------------------------------------------------------------------------

/** What a transiting planet colours, and roughly for how long (original phrasing). */
const TRANSIT_TEXT = {
  sun: 'Where your attention and vitality go, for about a month.',
  moon: 'The mood of the next day or two.',
  mercury: 'What you think and talk about: plans, messages, small decisions.',
  venus: 'What you enjoy and value, and how you relate, for a few weeks.',
  mars: 'Where your drive and friction go, for a few weeks.',
  jupiter: 'Where things open up and grow, over about a year.',
  saturn: 'What asks for structure and patience, over two or three years.',
  uranus: 'Where change and surprise arrive, slowly, over years.',
  neptune: 'Where things soften, blur or inspire, over many years.',
  pluto: 'Where deep change works on you, over many years.',
  northNode: 'The shared direction of growth, for about eighteen months.',
  southNode: 'What the moment asks everyone to loosen their grip on.'
};

const motion = (a) => a.applying
  ? 'Applying: the angle is still closing, so this is building.'
  : 'Separating: the exact moment has passed, so this is easing.';

function transitAspectDetail(id, ctx) {
  const a = ctx.transits?.aspects.find(x => transitAspectId(x) === id);
  if (!a) return null;
  const pos = ctx.transits.positions.find(p => p.key === a.transitPlanet);
  return {
    label: 'Transit',
    title: `${esc(glyph(a.transitPlanet))} ${esc(planetName(a.transitPlanet))} ${esc(a.symbol)} natal ${esc(glyph(a.natalPlanet))} ${esc(planetName(a.natalPlanet))}`,
    body: `
      <div class="dp-keynote">${esc(cap(a.aspect))} · orb ${esc(a.orb.toFixed(2))}° · ${a.applying ? 'applying' : 'separating'}${a.transitHouse ? ` · through your ${ordinal(a.transitHouse)} house` : ''}</div>
      ${para(ASPECT_PLAIN[a.aspect])}
      ${para(motion(a))}
      ${a.transitHouse ? houseLine(a.transitHouse) : ''}
      ${section('The two', `<div class="dp-chips">
        ${pos ? dl('tsky', pos.key, `Now: ${esc(glyph(pos.key))} ${esc(planetName(pos.key))} in ${esc(pos.sign)} ${esc(pos.degree)}`) : ''}
        ${dl('tplanet', a.natalPlanet, `Natal ${esc(glyph(a.natalPlanet))} ${esc(planetName(a.natalPlanet))}`)}</div>`)}`
  };
}

function transitSkyDetail(key, ctx) {
  const p = ctx.transits?.positions.find(x => x.key === key);
  if (!p) return null;
  const aspects = ctx.transits.aspects.filter(a => a.transitPlanet === key);
  return {
    label: 'In the sky now',
    title: `${esc(glyph(key))} ${esc(planetName(key))} in ${esc(p.sign)}`,
    body: `
      <div class="dp-keynote">${esc(SIGN_GLYPHS[signIndex(p.longitude)])}︎ ${esc(p.sign)} ${esc(p.degree)}${p.retrograde ? ' · retrograde' : ''}${p.house ? ` · your ${ordinal(p.house)} house` : ''}</div>
      ${para(TRANSIT_TEXT[key])}
      ${p.house ? houseLine(p.house) : ''}
      ${p.retrograde ? para('Retrograde: seen from Earth it is moving backwards for a while, a time to review what it stands for.') : ''}
      ${aspects.length ? section('Touching your chart', aspects.map(a =>
        `<div class="dp-row">${dl('ttaspect', transitAspectId(a), `${esc(a.symbol)} ${esc(cap(a.aspect))} natal ${esc(planetName(a.natalPlanet))}`)}<span class="dp-row-note">orb ${esc(a.orb.toFixed(2))}°</span></div>`).join(''))
        : para('No close aspects to your natal planets right now.')}`
  };
}

addRenderers('lens', {
  ttaspect: transitAspectDetail,
  tsky: transitSkyDetail,
  woven: wovenDetail,
  sphere: sphereDetail,
  tplanet: tropicalPlanetDetail,
  aspect: aspectDetail,
  splanet: siderealPlanetDetail,
  nakshatra: nakshatraDetail,
  dasha: dashaDetail,
  acgline: acgLineDetail,
  place: placeDetail
}, { base: 'chart' });

addRenderers('pair', {
  synastry: synastryDetail,
  gkpartner: gkPartnerDetail,
  gkshared: gkSharedDetail,
  gkalign: gkAlignDetail
});
