/**
 * Chart lenses shared by the MCP server (worker/mcp.js) and the in-app guide
 * (worker/guide.js): strict birth-input checks, lens names and aliases, and
 * compact, token-efficient serializers for each system.
 *
 * Everything here is pure: birth data in, JSON out. Nothing reads storage.
 */

import {
  calculateHumanDesign,
  calculateGeneKeys,
  calculateAstrology,
  calculateAstrologyTransits,
  calculateFullProfile,
  calculateVedic,
  calculateAstroCartography,
  getLinesAtLocation,
  getLocationReport,
  compareHumanDesign,
  compareAstrology,
  compareGeneKeys,
  GENE_KEY_DESCRIPTIONS
} from 'natalengine';

// ---------------------------------------------------------------------------
// Lens names
// ---------------------------------------------------------------------------

/** Lens names a person can save as a preference (and the app can show). */
export const PREF_LENSES = ['human_design', 'woven', 'gene_keys', 'tropical', 'sidereal', 'astrocartography'];
/** What compute_chart accepts: the lenses plus two familiar aliases. */
export const MCP_SYSTEMS = ['human_design', 'gene_keys', 'tropical', 'astrology', 'sidereal', 'vedic', 'astrocartography', 'woven'];
export const LENS_ALIASES = { astrology: 'tropical', vedic: 'sidereal' };
export const HOUSE_SYSTEMS = ['whole-sign', 'placidus'];

/**
 * Requested names → [{ lens, key }] in request order, one entry per lens.
 * `key` is the name the caller used, so an AI that asked for "astrology"
 * finds its answer under "astrology" (and old clients keep working).
 */
export function normalizeSystems(systems) {
  const seen = new Set();
  const out = [];
  for (const name of systems) {
    const lens = LENS_ALIASES[name] || name;
    if (seen.has(lens)) continue;
    seen.add(lens);
    out.push({ lens, key: name });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Strict birth input
// ---------------------------------------------------------------------------

export const DATE_HELP = 'Use YYYY-MM-DD, a real calendar date (e.g. 1990-06-15).';
export const TIME_HELP = 'Use 24-hour HH:MM (e.g. 14:30 for 2:30 pm), or leave the time out if it is unknown.';

/** A real calendar date in YYYY-MM-DD (same rule as /api/sync, so every
 *  saved person stays usable by name). */
export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// Years the engine computes. Far-future dates cost seconds of CPU (the
// solar-arc search slows away from J2000), so compute paths stop here.
export const MIN_YEAR = 1000;
export const MAX_YEAR = 2500;
export const YEAR_HELP = `Charts are computed for years ${MIN_YEAR} to ${MAX_YEAR}.`;
export const isSupportedYear = (s) => {
  const y = Number(String(s).slice(0, 4));
  return y >= MIN_YEAR && y <= MAX_YEAR;
};

/** 24-hour H:MM / HH:MM. */
export function isValidTime(s) {
  return typeof s === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(s);
}

export const isNum = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/**
 * Throws a helpful Error for impossible dates, 12-hour or malformed times and
 * out-of-range coordinates/offsets — never computes noon or a rolled-over
 * date silently. `label` names the field in the message.
 */
export function assertBirthFields(input, label = 'birth') {
  if (!isValidDate(input.birthDate)) {
    throw new Error(`${label}.birthDate "${String(input.birthDate ?? '').slice(0, 40)}" is not a valid date. ${DATE_HELP}`);
  }
  if (!isSupportedYear(input.birthDate)) throw new Error(`${label}.birthDate ${input.birthDate} is out of range. ${YEAR_HELP}`);
  if (input.birthTime != null && input.birthTime !== '' && !isValidTime(input.birthTime)) {
    throw new Error(`${label}.birthTime "${String(input.birthTime).slice(0, 40)}" is not a valid time. ${TIME_HELP}`);
  }
  if (input.lat != null && !isNum(input.lat, -90, 90)) throw new Error(`${label}.lat must be a number from -90 to 90.`);
  if (input.lon != null && !isNum(input.lon, -180, 180)) throw new Error(`${label}.lon must be a number from -180 to 180.`);
  if (input.utcOffset != null && !isNum(input.utcOffset, -14, 14)) throw new Error(`${label}.utcOffset must be hours from -14 to 14 (e.g. -6, 5.5).`);
}

export function birthHourOf(time) {
  const [h, m] = (time || '12:00').split(':').map(Number);
  return h + (m || 0) / 60;
}

// ---------------------------------------------------------------------------
// Serializers — compact, numbers rounded, no prose the model doesn't need
// ---------------------------------------------------------------------------

const r1 = (n) => Math.round(n * 10) / 10;
const signName = (s) => s?.name || s;
const PLANET_ORDER = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

/**
 * Tropical (Western) astrology. lat/lon unlock rising, midheaven and houses
 * (natalengine 1.7: real Whole Sign or Placidus cusps, each planet's house).
 * `timeUnknown` drops the houses: at a guessed noon they would mislead.
 */
export function tropicalSummary(a, houseSystem = 'whole-sign', { timeUnknown = false } = {}) {
  const withHouses = a.hasLocation && !timeUnknown && a.houses?.cusps?.length === 12;
  const place = (p) => p
    ? `${signName(p.sign)} ${p.degree || ''}`.trim() + (withHouses && p.house ? ` · house ${p.house}` : '')
    : undefined;
  const planets = { sun: place(a.sun), moon: place(a.moon) };
  for (const p of PLANET_ORDER.slice(2)) if (a.planets?.[p]) planets[p] = place(a.planets[p]);
  return {
    zodiac: 'tropical',
    sun: signName(a.sun?.sign),
    moon: signName(a.moon?.sign),
    rising: a.hasLocation && a.rising ? signName(a.rising.sign) : 'needs birth place (lat/lon)',
    ...(a.hasLocation && a.rising ? { ascendant: place(a.rising), midheaven: place(a.midheaven) } : {}),
    planets,
    nodes: a.nodes ? { north: place(a.nodes.north), south: place(a.nodes.south) } : undefined,
    majorAspects: (a.aspects || [])
      .filter(x => x.nature === 'major')
      .sort((x, y) => x.orb - y.orb)
      .slice(0, 10)
      .map(x => `${x.planet1} ${x.aspect} ${x.planet2} (${x.orb}°)`),
    balance: a.balance ? {
      elements: a.balance.elements,
      dominantElement: a.balance.dominantElement?.name,
      dominantModality: a.balance.dominantModality?.name
    } : undefined,
    houses: withHouses ? housesSummary(a.houses, houseSystem)
      : `Houses need the birth place and an exact birth time (house system on file: ${houseSystem}).`
  };
}

/** 84.467 → "24°28'" within its sign (no seconds: compact for the model). */
const dm = (lon) => {
  const w = ((lon % 30) + 30) % 30;
  let d = Math.floor(w), m = Math.round((w - d) * 60);
  if (m === 60) { d += 1; m = 0; }
  return `${d}°${String(m).padStart(2, '0')}'`;
};

function housesSummary(h, requested) {
  return {
    system: h.system,
    ...(h.system !== requested
      ? { note: `${requested} houses are not defined here (${h.fallbackReason || 'unavailable'}), so these are whole-sign.` }
      : {}),
    // Whole Sign cusps all sit at 0° of their sign: the sign is the whole answer.
    cusps: h.cusps.map(c => `${c.house}: ${signName(c.sign)}${h.system === 'whole-sign' ? '' : ` ${dm(c.longitude)}`}`)
  };
}

/**
 * Western transits to the natal tropical chart on `date` (noon UTC):
 * where each transiting planet is (and which natal house it crosses), then
 * the tightest transit-to-natal aspects, applying or separating.
 */
export function tropicalTransitsSummary(natal, date, { limit = 12, withHouses = true } = {}) {
  const t = calculateAstrologyTransits(natal, date, 0, { transitHour: 12 });
  const house = (h) => (withHouses && h ? `, natal house ${h}` : '');
  return {
    zodiac: 'tropical',
    transitDate: t.transitDate,
    at: '12:00 UTC',
    positions: Object.fromEntries(Object.entries(t.positions).map(([k, p]) =>
      [k, `${signName(p.sign)} ${dm(p.longitude)}${p.retrograde ? ' retrograde' : ''}${house(p.transitHouse)}`])),
    aspects: t.aspects.slice(0, limit).map(x =>
      `${x.transitPlanet} ${x.aspect} natal ${x.natalPlanet} (orb ${x.orb}°, ${x.applying ? 'applying' : 'separating'})`)
  };
}

const siderealPlace = (p) => {
  if (!p) return undefined;
  const nak = p.nakshatra ? ` · ${p.nakshatra.name} pada ${p.nakshatra.pada}` : '';
  return `${p.rashi?.name} (${p.rashi?.westernName}) ${p.degree}${nak}`;
};

/** Current + next Vimshottari mahadashas at `now`. */
function dashaWindow(dasha, now = new Date()) {
  const list = dasha?.dashas || [];
  const t = now.getTime();
  const idx = list.findIndex(d => new Date(d.startDate).getTime() <= t && t < new Date(d.endDate).getTime());
  const day = (x) => new Date(x).toISOString().slice(0, 10);
  const fmt = (d) => d && { lord: d.lord, from: day(d.startDate), to: day(d.endDate) };
  // Not inside any period: either before the first (a future birth) or
  // after the 120-year cycle has run out (an old birth).
  const beforeAll = list.length && t < new Date(list[0].startDate).getTime();
  const upcoming = idx >= 0 ? list.slice(idx + 1, idx + 4) : beforeAll ? list.slice(0, 3) : [];
  return {
    birthLord: dasha?.birthLord,
    current: idx >= 0 ? fmt(list[idx]) : null,
    upcoming: upcoming.map(fmt)
  };
}

/** Sidereal / Vedic (Jyotish), Lahiri ayanamsa. */
export function siderealSummary(v, now = new Date()) {
  const pos = v.positions || {};
  const planets = {};
  for (const p of ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'rahu', 'ketu']) {
    if (pos[p]) planets[p] = siderealPlace(pos[p]);
  }
  const moon = v.moonSign;
  const houses = {};
  for (const [n, h] of Object.entries(v.houses || {})) {
    if (h.planets?.length) houses[n] = `${h.sign?.name}: ${h.planets.map(x => x.name || x.planet || x).join(', ')}`;
  }
  return {
    zodiac: 'sidereal',
    ayanamsa: `${v.ayanamsa?.system} ${v.ayanamsa?.formatted}`,
    lagna: pos.ascendant ? siderealPlace(pos.ascendant) : 'needs birth place (lat/lon)',
    moon: moon ? {
      rashi: `${moon.rashi?.name} (${moon.rashi?.westernName})`,
      nakshatra: moon.nakshatra?.name,
      pada: moon.nakshatra?.pada,
      nakshatraLord: moon.nakshatra?.lord,
      deity: moon.nakshatra?.deity
    } : undefined,
    planets,
    ...(Object.keys(houses).length ? { wholeSignHouses: houses } : {}),
    vimshottariDasha: dashaWindow(v.dasha, now)
  };
}

/** Lat where a horizon (ASC/DSC) curve crosses `targetLat`, as a lon (nearest sample). */
function curveLonNear(points, targetLat) {
  let best = null;
  for (const p of points || []) {
    const d = Math.abs(p.lat - targetLat);
    if (d <= 3 && (!best || d < best.d)) best = { d, lon: p.lon };
  }
  return best ? r1(best.lon) : null;
}

/** All 40 planetary lines, compact: MC/IC by longitude, ASC/DSC sampled. */
export function acgLines(acg) {
  const meridian = [];
  const horizon = [];
  for (const l of acg.lines) {
    const name = `${l.planetName} ${l.angle}`;
    if (l.type === 'meridian') meridian.push({ line: name, lon: r1(l.longitude) });
    else {
      const eq = curveLonNear(l.points, 0);
      const n40 = curveLonNear(l.points, 40);
      horizon.push({ line: name, lonAtEquator: eq, lonAt40N: n40 });
    }
  }
  return { meridian, horizon };
}

/** Lines within `orb` degrees of a place, plus parans within ~5°. */
export function acgLocation(acg, { lat, lon, name }, orb = 2, timeUnknown = false) {
  const active = getLinesAtLocation(acg, lat, lon, orb)
    .sort((a, b) => a.distance - b.distance)
    .map(l => ({ line: `${l.planetName} ${l.angle}`, distanceDeg: r1(l.distance), meaning: l.interpretation }));
  const engine = getLocationReport(acg, lat, lon, name || null);
  const planets = [...new Set(active.map(l => l.line.split(' ')[0]))];
  return {
    place: { name: name || null, lat, lon },
    orbDeg: orb,
    activeLines: active,
    nearbyParans: engine.nearbyParans.slice(0, 8).map(p => `${p.planets}`),
    summary: active.length
      ? `${planets.join(', ')} ${planets.length === 1 ? 'line runs' : 'lines run'} within ${orb}° of here: ${active.map(l => l.line).join(', ')}.`
      : `No planetary line runs within ${orb}° of here.`,
    ...(timeUnknown ? { caution: TIME_UNKNOWN_ACG } : {})
  };
}

const TIME_UNKNOWN_ACG = 'Birth time unknown: every line shifts about 15° of longitude per hour of error, so treat this as rough.';

export function acgSummary(acg, { location, orb = 2, timeUnknown = false } = {}) {
  return {
    method: 'Lines where each planet sat on an angle (MC, IC, ASC, DSC) at the birth moment.',
    ...acgLines(acg),
    parans: acg.parans.length,
    ...(location ? { location: acgLocation(acg, location, orb, timeUnknown) } : {}),
    ...(timeUnknown ? { caution: TIME_UNKNOWN_ACG } : {})
  };
}

const GK_ORDER = ['sun', 'earth', 'northNode', 'southNode', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

/**
 * Cross-lens weave from natalengine's calculateFullProfile: for each planet
 * (Earth included) where it sits in the tropical zodiac (with its house when
 * place and time are known) and the sidereal one, which Human Design
 * gate.line it activates on each side, and that gate's Gene Key.
 */
export function wovenMap(b, houseSystem = 'whole-sign') {
  const placed = !b.timeUnknown && b.lat != null && b.lon != null;
  const p = calculateFullProfile(b.birthDate, b.birthHour, b.utcOffset, placed ? b.lat : null, placed ? b.lon : null, {
    systems: ['human_design', 'gene_keys', 'tropical', 'sidereal'], houseSystem
  });
  const out = {};
  for (const k of GK_ORDER) {
    const r = p.woven.planets[k];
    if (!r?.humanDesign?.personality) continue;
    const per = r.humanDesign.personality, des = r.humanDesign.design;
    const row = { hd: `${per.gate}.${per.line}` };
    if (des) row.design = `${des.gate}.${des.line}`;
    if (r.tropical) row.tropical = `${r.tropical.sign} ${r.tropical.degree}${r.tropical.house ? ` · house ${r.tropical.house}` : ''}`;
    if (r.sidereal) row.sidereal = `${r.sidereal.rashi} ${r.sidereal.degree} · ${r.sidereal.nakshatra} ${r.sidereal.pada}`;
    const gk = r.geneKey?.personality;
    if (gk) row.geneKey = `${gk.key}: ${gk.shadow} → ${gk.gift} → ${gk.siddhi}`;
    out[k] = row;
  }
  return {
    note: 'One birth moment, four lenses: each row is the same planet. hd is the Personality (conscious) gate.line, design the Design (pre-natal) one; the Gene Key follows the Personality gate. Earth is the point opposite the Sun.',
    ayanamsa: p.sidereal?.ayanamsa?.formatted,
    ...(placed ? { houseSystem: p.meta.houseSystem } : {}),
    planets: out
  };
}

// ---------------------------------------------------------------------------
// One call: every requested lens for one resolved birth
// ---------------------------------------------------------------------------

/**
 * @param {object} b - resolved birth { birthDate, birthHour, utcOffset, lat, lon, timeUnknown }
 * @param {string[]} lenses - canonical lens names
 * @returns {{ hd, parts: Record<lens, object> }}
 */
export function computeLenses(b, lenses, { houseSystem = 'whole-sign', location = null, orb = 2, now = new Date() } = {}) {
  const hd = calculateHumanDesign(b.birthDate, b.birthHour, b.utcOffset);
  const lat = b.lat ?? null;
  const lon = b.lon ?? null;
  const memo = {};
  const astro = () => memo.astro ||= calculateAstrology(b.birthDate, b.birthHour, b.utcOffset, lat, lon, { houseSystem });
  const vedic = () => memo.vedic ||= calculateVedic(b.birthDate, b.birthHour, b.utcOffset, lat, lon);
  const parts = {};
  for (const lens of lenses) {
    if (lens === 'gene_keys') parts.gene_keys = geneKeysSummary(calculateGeneKeys(hd));
    else if (lens === 'tropical') parts.tropical = tropicalSummary(astro(), houseSystem, { timeUnknown: b.timeUnknown });
    else if (lens === 'sidereal') parts.sidereal = siderealSummary(vedic(), now);
    else if (lens === 'astrocartography') {
      parts.astrocartography = acgSummary(calculateAstroCartography(b.birthDate, b.birthHour, b.utcOffset), { location, orb, timeUnknown: b.timeUnknown });
    } else if (lens === 'woven') parts.woven = wovenMap(b, houseSystem);
  }
  return { hd, parts };
}

/** Gene Keys profile: the three sequences, each sphere as Shadow → Gift → Siddhi. */
export function geneKeysSummary(gk) {
  const sphere = (s) => s ? { key: s.keyLine || s.key, shadow: s.shadow, gift: s.gift, siddhi: s.siddhi } : null;
  return {
    activationSequence: {
      lifeWork: sphere(gk.activationSequence.lifeWork),
      evolution: sphere(gk.activationSequence.evolution),
      radiance: sphere(gk.activationSequence.radiance),
      purpose: sphere(gk.activationSequence.purpose)
    },
    venusSequence: {
      attraction: sphere(gk.venusSequence.attraction),
      iq: sphere(gk.venusSequence.iq),
      eq: sphere(gk.venusSequence.eq),
      sq: sphere(gk.venusSequence.sq)
    },
    pearlSequence: {
      vocation: sphere(gk.pearlSequence.vocation),
      culture: sphere(gk.pearlSequence.culture),
      pearl: sphere(gk.pearlSequence.pearl)
    }
  };
}

// ---------------------------------------------------------------------------
// Two people
// ---------------------------------------------------------------------------

export const COMPARE_SYSTEMS = ['human_design', 'astrology', 'tropical', 'gene_keys'];

/** Human Design connection (the original compare_charts payload). */
export function hdConnection(chartA, chartB) {
  const cmp = compareHumanDesign(chartA, chartB);
  const cc = cmp.connectionChart;
  const connList = (items) => items.map(c => ({ channel: `${c.channel} (${c.gates.join('-')})`, circuit: c.circuit, meaning: c.description }));
  const ti = cmp.typeInteraction || {}, ad = cmp.authorityDynamic || {}, ph = cmp.profileHarmony || {};
  const conditioning = (cmp.centerDynamics || [])
    .filter(c => /Conditions/.test(c.dynamic))
    .map(c => ({
      center: c.centerName,
      direction: c.dynamic === 'A Conditions B' ? 'personA conditions personB'
        : c.dynamic === 'B Conditions A' ? 'personB conditions personA' : c.dynamic,
      note: c.description
    }));
  return {
    compositeType: cc.compositeType,
    typeDynamic: ti.dynamic,
    dynamic: { gifts: ti.gifts, challenge: ti.challenges, makeItWork: ti.tips },
    decisionMaking: { authorities: `${ad.authorityA} + ${ad.authorityB}`, timing: ad.timing, note: ad.description },
    profiles: { combo: `${ph.profileA} ${ph.nameA} + ${ph.profileB} ${ph.nameB}`, harmony: ph.harmony, note: ph.description },
    electromagnetic: connList(cc.connections.electromagnetic),
    companionship: connList(cc.connections.companionship),
    compromise: connList(cc.connections.compromise),
    dominance: connList(cc.connections.dominance),
    centerConditioning: conditioning,
    createTogether: cmp.bridging ? { note: cmp.bridging.description, channels: (cmp.bridging.bridgedChannels || []).map(x => `${x.channel} (${x.theme})`) } : undefined,
    summary: cmp.summary
  };
}

/** Tropical synastry: the tightest cross-aspects, element harmony, key links. */
export function astroConnection(chartA, chartB) {
  const c = compareAstrology(chartA, chartB);
  const asp = (x) => x && `A ${x.personA} ${x.aspect} B ${x.personB} (${x.orb}°)${x.meaning ? ` — ${x.meaning}` : ''}`;
  return {
    score: `${c.overallScore}/100 (${c.scoreLabel})`,
    summary: c.summary,
    elementHarmony: c.elementHarmony?.description,
    keyConnections: Object.fromEntries(Object.entries(c.keyConnections || {}).filter(([, v]) => v).map(([k, v]) => [k, asp(v)])),
    tightestAspects: (c.synastryAspects || []).slice().sort((x, y) => x.orb - y.orb).slice(0, 10).map(asp),
    aspectBalance: c.aspectSummary ? `${c.aspectSummary.harmonious} harmonious / ${c.aspectSummary.challenging} challenging` : undefined
  };
}

/** Gene Keys connection. Key spectra come from our own descriptions: the
 *  engine's compare repeats the wrong key's Shadow/Gift/Siddhi (1.6.1). */
export function gkConnection(gkA, gkB) {
  const c = compareGeneKeys(gkA, gkB);
  const spectrum = (k) => GENE_KEY_DESCRIPTIONS[k] ? `${GENE_KEY_DESCRIPTIONS[k].shadow} → ${GENE_KEY_DESCRIPTIONS[k].gift} → ${GENE_KEY_DESCRIPTIONS[k].siddhi}` : undefined;
  return {
    summary: c.summary,
    sharedKeys: (c.sharedKeys || []).map(k => ({ key: k.key, spectrum: spectrum(k.key), spheresA: k.spheresA, spheresB: k.spheresB })),
    programmingPartners: (c.complementaryPairs || []).map(p => ({ keyA: p.keyA, keyB: p.keyB, spectrumA: spectrum(p.keyA), spectrumB: spectrum(p.keyB) })),
    activation: c.activationAlignment?.description,
    venus: c.venusAlignment?.description,
    pearl: c.pearlAlignment?.description
  };
}
