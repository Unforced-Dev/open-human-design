/**
 * Lens data — one funnel from a person's birth to every lens the chart view
 * can show: Human Design (already computed), Gene Keys, Tropical astrology,
 * Sidereal (Vedic) and Astrocartography, plus the Woven rows that line them
 * up planet by planet.
 *
 * Pure (no DOM), so node tests can check that the lenses agree. Each system
 * is computed on first use and cached per chart, so opening the Human Design
 * lens costs nothing extra.
 */

import {
  calculateAstrology, calculateAstrologyTransits, calculateVedic, calculateAstroCartography,
  getZodiacSign, getRashi, getNakshatra, GENE_KEY_DESCRIPTIONS
} from 'natalengine';
import { PLANET_GLYPHS, PLANET_NAMES } from './glossary.js';

export const SIGNS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
export const SIGN_GLYPHS = ['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'];
const SIGN_ELEMENT = ['Fire', 'Earth', 'Air', 'Water'];
const SIGN_MODALITY = ['Cardinal', 'Fixed', 'Mutable'];

/** Text presentation selector: keeps astro glyphs from turning into emoji. */
const TEXT = '︎';
export const glyph = (key) => (key === 'ascendant' ? 'AC' : key === 'midheaven' ? 'MC' : (PLANET_GLYPHS[key] || '') + TEXT);
export const planetName = (key) => (key === 'ascendant' ? 'Ascendant' : key === 'midheaven' ? 'Midheaven' : PLANET_NAMES[key] || key);

/** Rows of the Woven table, in reading order. Ascendant appears only when known. */
export const WOVEN_PLANETS = ['sun', 'earth', 'ascendant', 'moon', 'mercury', 'venus', 'mars',
  'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'northNode', 'southNode'];

/** Tropical planets the wheel and table show, in order. */
export const TROPICAL_PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter',
  'saturn', 'uranus', 'neptune', 'pluto', 'northNode', 'southNode'];

/** Sidereal grahas, in the traditional order. */
export const SIDEREAL_PLANETS = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'];
export const GRAHA_NAMES = { rahu: 'Rahu (North Node)', ketu: 'Ketu (South Node)' };
export const grahaName = (key) => GRAHA_NAMES[key] || planetName(key);
export const grahaGlyph = (key) => (key === 'rahu' ? glyph('northNode') : key === 'ketu' ? glyph('southNode') : glyph(key));

const norm = (lon) => ((lon % 360) + 360) % 360;
export const signIndex = (lon) => Math.floor(norm(lon) / 30) % 12;

/** 84.467 → "24°28′" (degrees and minutes within the sign). */
export function degreeInSign(lon) {
  const within = norm(lon) % 30;
  let d = Math.floor(within);
  let m = Math.round((within - d) * 60);
  if (m === 60) { d += 1; m = 0; }
  return `${d}°${String(m).padStart(2, '0')}′`;
}

const toHour = (t) => { const [h, m] = (t || '12:00').split(':').map(Number); return h + (m || 0) / 60; };

const cache = new WeakMap();

/**
 * Everything the lenses need for one chart. `current` is the app's
 * { birth, chart, geneKeys }. Systems are computed lazily and cached.
 */
export function lensData(current) {
  if (cache.has(current)) return cache.get(current);
  const { birth } = current;
  const hour = toHour(birth.birthTime);
  const tz = birth.timezone ?? 0;
  const lat = birth.location?.lat ?? null;
  const lon = birth.location?.lon ?? null;
  const timeKnown = !birth.timeUnknown;
  const placeKnown = lat != null && lon != null;
  const memo = {};
  const once = (k, fn) => () => (k in memo ? memo[k] : (memo[k] = fn()));
  const data = {
    current,
    timeKnown,
    placeKnown,
    /** Rising, Midheaven and houses need an exact time and a place. */
    anglesKnown: timeKnown && placeKnown,
    /** Tropical chart with houses in `houseSystem` (signs and aspects are the same in both). */
    astrology: (houseSystem = 'whole-sign') => once(`astrology:${houseSystem}`,
      () => calculateAstrology(birth.birthDate, hour, tz, lat, lon, { houseSystem }))(),
    vedic: once('vedic', () => calculateVedic(birth.birthDate, hour, tz, lat, lon)),
    acg: once('acg', () => calculateAstroCartography(birth.birthDate, hour, tz)),
    woven: (houseSystem = 'whole-sign') => once(`woven:${houseSystem}`, () => wovenRows(data, houseSystem))()
  };
  cache.set(current, data);
  return data;
}

// ---------------------------------------------------------------------------
// Tropical
// ---------------------------------------------------------------------------

/** { key, longitude } for each tropical point the engine gives. */
export function tropicalPoint(astrology, key) {
  if (key === 'sun' || key === 'moon') return astrology[key];
  if (key === 'northNode') return astrology.nodes?.north;
  if (key === 'southNode') return astrology.nodes?.south;
  if (key === 'ascendant') return astrology.rising;
  if (key === 'midheaven') return astrology.midheaven;
  return astrology.planets?.[key];
}

function tropicalOf(lon) {
  const i = signIndex(lon);
  return { longitude: norm(lon), sign: SIGNS[i], symbol: SIGN_GLYPHS[i] + TEXT, degree: degreeInSign(lon) };
}

/** Element and modality counts over the ten planets (and the Ascendant when known). */
export function balanceOf(astrology, { withAscendant = false } = {}) {
  const keys = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
  if (withAscendant) keys.push('ascendant');
  const elements = { Fire: 0, Earth: 0, Air: 0, Water: 0 };
  const modalities = { Cardinal: 0, Fixed: 0, Mutable: 0 };
  for (const k of keys) {
    const p = tropicalPoint(astrology, k);
    if (p?.longitude == null) continue;
    const i = signIndex(p.longitude);
    elements[SIGN_ELEMENT[i % 4]] += 1;
    modalities[SIGN_MODALITY[i % 3]] += 1;
  }
  return { elements, modalities, total: keys.length };
}

/**
 * House cusps from natalengine 1.7's calculateAstrology(…, { houseSystem }).
 * Pass the chart computed for `system` (data.astrology(system)). Near the
 * poles Placidus has no solution and the engine falls back to Whole Sign;
 * `fallbackReason` says so and `system` is what was actually drawn.
 *
 * @returns {{ system, requested, cusps: number[], fallbackReason?: string } | null}
 */
export function housesFor(astrology, system, { anglesKnown = true } = {}) {
  if (!anglesKnown) return null;
  const h = astrology?.houses;
  const cusps = (h?.cusps || []).slice(0, 12).map(c => Number(c?.longitude));
  if (cusps.length < 12 || !cusps.every(Number.isFinite)) return null;
  const drawn = h.system || system;
  return {
    system: drawn,
    requested: system,
    cusps: cusps.map(norm),
    ...(drawn !== system ? { fallbackReason: h.fallbackReason || 'unavailable' } : {})
  };
}

/** 1–12: the house a longitude falls in, given 12 cusps. */
export function houseOf(lon, cusps) {
  const x = norm(lon);
  for (let i = 0; i < 12; i++) {
    const a = cusps[i], b = cusps[(i + 1) % 12];
    const span = norm(b - a) || 360;
    if (norm(x - a) < span) return i + 1;
  }
  return 1;
}

// ---------------------------------------------------------------------------
// Astrology transits
// ---------------------------------------------------------------------------

const ANGLE_POINTS = ['ascendant', 'midheaven'];
export const transitAspectId = (a) => `${a.transitPlanet}~${a.natalPlanet}~${a.aspect}`;

/**
 * The sky at `when` (Date or ms) against the natal tropical chart, from
 * natalengine's calculateAstrologyTransits: each transiting planet (sign,
 * retrograde, the natal house it crosses) and every transit-to-natal aspect,
 * tightest first. Without an exact time and place the natal angles and
 * houses are unknown, so aspects to them and house numbers are left out.
 */
export function astroTransits(data, houseSystem, when) {
  const t = calculateAstrologyTransits(data.astrology(houseSystem), new Date(when));
  const angles = data.anglesKnown;
  return {
    utc: t.transitUtc,
    positions: Object.entries(t.positions).map(([key, p]) => ({
      key, longitude: norm(p.longitude), sign: SIGNS[signIndex(p.longitude)], degree: degreeInSign(p.longitude),
      retrograde: !!p.retrograde, house: angles ? p.transitHouse ?? null : null
    })),
    aspects: t.aspects
      .filter(a => angles || !ANGLE_POINTS.includes(a.natalPlanet))
      .map(a => ({ ...a, transitHouse: angles ? a.transitHouse ?? null : null }))
  };
}

// ---------------------------------------------------------------------------
// Sidereal
// ---------------------------------------------------------------------------

function siderealOf(tropicalLon, ayanamsa) {
  const lon = norm(tropicalLon - ayanamsa);
  const rashi = getRashi(lon);
  const nak = getNakshatra(lon);
  return {
    longitude: lon,
    rashi: rashi.name, westernName: rashi.westernName, symbol: rashi.symbol + TEXT,
    degree: degreeInSign(lon),
    nakshatra: nak.name, nakshatraNumber: nak.number, pada: nak.pada, lord: nak.lord
  };
}

/** The sidereal placement of a Woven row key (outer planets and Earth derived via the ayanamsa). */
function siderealForKey(vedic, key, tropicalLon) {
  const map = { northNode: 'rahu', southNode: 'ketu' };
  const p = vedic.positions?.[map[key] || key];
  if (p?.longitude != null) {
    return {
      longitude: p.longitude,
      rashi: p.rashi.name, westernName: p.rashi.westernName, symbol: p.rashi.symbol + TEXT,
      degree: degreeInSign(p.longitude),
      nakshatra: p.nakshatra.name, nakshatraNumber: p.nakshatra.number, pada: p.nakshatra.pada, lord: p.nakshatra.lord
    };
  }
  return tropicalLon == null ? null : siderealOf(tropicalLon, vedic.ayanamsa.value);
}

/** The Mahadasha running at `now` (Date), from the engine's list. */
export function currentDasha(dasha, now = new Date()) {
  const t = now.getTime();
  const list = dasha?.dashas || [];
  const i = list.findIndex(d => Date.parse(d.startDate) <= t && t < Date.parse(d.endDate));
  if (i < 0) return null;
  const d = list[i];
  return { ...d, index: i, yearsRemaining: (Date.parse(d.endDate) - t) / (365.25 * 864e5) };
}

// ---------------------------------------------------------------------------
// Woven
// ---------------------------------------------------------------------------

/**
 * One row per planet across the four reading systems:
 *   { key, name, glyph, tropical: { …, house }, sidereal, hd: { personality, design }, geneKey }
 * Earth has no astrology position of its own: it is the point opposite the
 * Sun (the Human Design Earth), placed in the houses like any planet. The
 * Ascendant has no gate. Houses follow `houseSystem` when the angles are known.
 */
export function wovenRows(data, houseSystem = 'whole-sign') {
  const { chart } = data.current;
  const astrology = data.astrology(houseSystem);
  const vedic = data.vedic();
  const houses = housesFor(astrology, houseSystem, { anglesKnown: data.anglesKnown });
  const rows = [];
  for (const key of WOVEN_PLANETS) {
    if (key === 'ascendant' && !data.anglesKnown) continue;
    const pAct = chart.gates.personality[key];
    const dAct = chart.gates.design[key];
    const tLon = key === 'earth' ? pAct?.longitude : tropicalPoint(astrology, key)?.longitude;
    const gk = pAct ? GENE_KEY_DESCRIPTIONS[pAct.gate] : null;
    rows.push({
      key,
      name: planetName(key),
      glyph: glyph(key),
      tropical: tLon == null ? null : { ...tropicalOf(tLon), house: houses && key !== 'ascendant' ? houseOf(tLon, houses.cusps) : null },
      sidereal: siderealForKey(vedic, key, tLon),
      hd: pAct ? {
        personality: { gate: pAct.gate, line: pAct.line },
        design: dAct ? { gate: dAct.gate, line: dAct.line } : null
      } : null,
      geneKey: pAct && gk ? {
        key: pAct.gate, line: pAct.line, name: gk.name,
        shadow: gk.shadow, gift: gk.gift, siddhi: gk.siddhi
      } : null
    });
  }
  return rows;
}

/** The four-card synthesis strip at the top of Woven. */
export function wovenSynthesis(data, now = new Date()) {
  const { chart, geneKeys } = data.current;
  const astrology = data.astrology();
  const vedic = data.vedic();
  const t = (k) => { const p = tropicalPoint(astrology, k); return p?.longitude == null ? null : tropicalOf(p.longitude); };
  return {
    humanDesign: {
      type: chart.type.name, strategy: chart.type.strategy,
      authority: chart.authority.name, profile: `${chart.profile.numbers} ${chart.profile.name}`
    },
    geneKeys: {
      lifeWork: geneKeys.lifeWork, evolution: geneKeys.evolution
    },
    tropical: { sun: t('sun'), moon: t('moon'), rising: data.anglesKnown ? t('ascendant') : null },
    sidereal: {
      moon: vedic.moonSign,
      dasha: data.timeKnown ? currentDasha(vedic.dasha, now) : null
    }
  };
}

// ---------------------------------------------------------------------------
// Astrocartography
// ---------------------------------------------------------------------------

/**
 * A line's points as polylines in map space (x = lon + 180, y = 90 − lat),
 * split where the curve wraps the date line or jumps between hemispheres.
 */
export function acgPolylines(line) {
  const out = [];
  let cur = [];
  let prev = null;
  for (const p of line.points || []) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    if (prev && (Math.abs(p.lon - prev.lon) > 90 || Math.abs(p.lat - prev.lat) > 30)) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    }
    cur.push([+(p.lon + 180).toFixed(2), +(90 - p.lat).toFixed(2)]);
    prev = p;
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

export const lineId = (line) => `${line.planet}-${line.angle}`;
