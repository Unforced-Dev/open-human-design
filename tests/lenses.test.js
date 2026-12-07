/**
 * Cross-lens data assembly: the Woven rows must describe the same sky in
 * every system, and the helpers behind the wheel, houses, dashas and map
 * must hold their edge cases.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GENE_KEY_DESCRIPTIONS } from 'natalengine';
import { computeChart } from '../src/lib/chartdata.js';
import {
  lensData, wovenSynthesis, housesFor, houseOf, balanceOf, currentDasha, acgPolylines,
  degreeInSign, SIGNS, WOVEN_PLANETS
} from '../src/lib/lenses.js';
import { spreadGlyphs } from '../src/views/lenses/tropical.js';
import { defaultColumns } from '../src/views/lenses/woven.js';
import { DEFAULT_PREFERENCES } from '../src/lib/preferences.js';

const PEOPLE = [
  { birthDate: '1990-06-15', birthTime: '14:30', timezone: -6, location: { lat: 39.74, lon: -104.98 } },
  { birthDate: '1955-02-24', birthTime: '19:15', timezone: -8, location: { lat: 37.77, lon: -122.42 } },
  { birthDate: '2001-12-31', birthTime: '23:50', timezone: 5.5, location: { lat: 28.61, lon: 77.21 } },
  { birthDate: '1972-08-09', birthTime: '04:05', timezone: 1, location: { lat: -33.92, lon: 18.42 } }
];
const diff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

for (const birth of PEOPLE) {
  test(`Woven rows agree across Tropical, Sidereal, Human Design and Gene Keys (${birth.birthDate})`, () => {
    const current = computeChart(birth);
    const data = lensData(current);
    const rows = data.woven();
    const ay = data.vedic().ayanamsa.value;
    assert.deepEqual(rows.map(r => r.key), WOVEN_PLANETS);

    for (const r of rows) {
      // Sidereal is tropical minus the ayanamsa, for every point.
      assert.ok(diff(r.tropical.longitude - ay, r.sidereal.longitude) < 0.01, `${r.key} sidereal`);
      assert.equal(r.tropical.sign, SIGNS[Math.floor(r.tropical.longitude / 30)], `${r.key} sign`);
      if (r.key === 'ascendant') { assert.equal(r.hd, null); assert.equal(r.geneKey, null); continue; }
      const p = current.chart.gates.personality[r.key];
      // The HD gate sits at the same tropical longitude the astrology lens shows.
      assert.ok(diff(r.tropical.longitude, p.longitude) < 0.01, `${r.key}: tropical ${r.tropical.longitude} vs HD ${p.longitude}`);
      assert.deepEqual(r.hd.personality, { gate: p.gate, line: p.line });
      assert.deepEqual(r.hd.design, { gate: current.chart.gates.design[r.key].gate, line: current.chart.gates.design[r.key].line });
      // The Gene Key is the same number and line as the gate.
      assert.equal(r.geneKey.key, p.gate);
      assert.equal(r.geneKey.line, p.line);
      assert.equal(r.geneKey.gift, GENE_KEY_DESCRIPTIONS[p.gate].gift);
    }
    const sun = rows.find(r => r.key === 'sun'), earth = rows.find(r => r.key === 'earth');
    assert.ok(Math.abs(diff(sun.tropical.longitude, earth.tropical.longitude) - 180) < 0.01, 'Earth opposes the Sun');
    // Gene Keys' Life's Work is the Personality Sun; Evolution the Personality Earth.
    assert.equal(current.geneKeys.lifeWork.key, sun.hd.personality.gate);
    assert.equal(current.geneKeys.evolution.key, earth.hd.personality.gate);

    const syn = wovenSynthesis(data, new Date('2026-12-06T00:00:00Z'));
    assert.equal(syn.tropical.sun.sign, sun.tropical.sign);
    assert.equal(syn.sidereal.moon.nakshatra.name, rows.find(r => r.key === 'moon').sidereal.nakshatra);
    assert.ok(syn.sidereal.dasha?.lord, 'a current dasha');
    assert.equal(syn.tropical.rising.sign, rows.find(r => r.key === 'ascendant').tropical.sign);
  });
}

test('without a birth time or place, the angles leave the weave', () => {
  const noTime = lensData(computeChart({ ...PEOPLE[0], timeUnknown: true }));
  assert.equal(noTime.anglesKnown, false);
  assert.ok(!noTime.woven().some(r => r.key === 'ascendant'));
  assert.equal(wovenSynthesis(noTime).sidereal.dasha, null);
  assert.equal(wovenSynthesis(noTime).tropical.rising, null);

  const noPlace = lensData(computeChart({ ...PEOPLE[0], location: null }));
  assert.equal(noPlace.anglesKnown, false);
  assert.equal(housesFor(noPlace.astrology(), 'whole-sign', { anglesKnown: false }), null);
  assert.equal(noPlace.woven().length, WOVEN_PLANETS.length - 1);
});

test('lens data is computed once per chart and cached', () => {
  const current = computeChart(PEOPLE[1]);
  const a = lensData(current);
  assert.equal(lensData(current), a);
  assert.equal(a.astrology(), a.astrology());
  assert.equal(a.woven(), a.woven());
});

test('houses: real Whole Sign and Placidus cusps from natalengine 1.7, and they differ', () => {
  const data = lensData(computeChart(PEOPLE[0]));
  const wsAstro = data.astrology('whole-sign'), plAstro = data.astrology('placidus');
  const ws = housesFor(wsAstro, 'whole-sign'), pl = housesFor(plAstro, 'placidus');
  assert.equal(ws.system, 'whole-sign');
  assert.equal(pl.system, 'placidus');
  assert.equal(pl.fallbackReason, undefined);
  // Whole Sign: every cusp on a sign boundary, house 1 is the Rising sign.
  for (const c of ws.cusps) assert.ok(Math.abs(c % 30) < 1e-9 || Math.abs(c % 30 - 30) < 1e-9, `cusp ${c}`);
  assert.equal(houseOf(wsAstro.rising.longitude, ws.cusps), 1);
  // Placidus: the 1st cusp is the Ascendant itself and the 10th the Midheaven.
  assert.ok(diff(pl.cusps[0], plAstro.rising.longitude) < 1e-6);
  assert.ok(diff(pl.cusps[9], plAstro.midheaven.longitude) < 1e-6);
  assert.notDeepEqual(ws.cusps, pl.cusps);
  // Our houseOf agrees with the engine's own planet.house in both systems.
  for (const [astro, h] of [[wsAstro, ws], [plAstro, pl]]) {
    for (const k of ['mercury', 'venus', 'mars', 'jupiter', 'saturn']) {
      assert.equal(houseOf(astro.planets[k].longitude, h.cusps), astro.planets[k].house, `${h.system} ${k}`);
    }
  }
  // Some planet changes house between the systems for at least one test person.
  const moved = PEOPLE.some(b => {
    const d = lensData(computeChart(b));
    const w = d.woven('whole-sign'), p = d.woven('placidus');
    return w.some((r, i) => r.tropical?.house !== p[i].tropical?.house);
  });
  assert.ok(moved, 'Placidus and Whole Sign put no planet in a different house for any test person');
  // Signs don't depend on the house system.
  assert.equal(wsAstro.sun.longitude, plAstro.sun.longitude);
});

test('houses: Placidus near the pole falls back to Whole Sign and says why; no place → no houses', () => {
  const polar = lensData(computeChart({ birthDate: '1990-06-15', birthTime: '14:30', timezone: 2, location: { lat: 78.22, lon: 15.65 } }));
  const h = housesFor(polar.astrology('placidus'), 'placidus');
  assert.equal(h.system, 'whole-sign');
  assert.equal(h.requested, 'placidus');
  assert.equal(h.fallbackReason, 'polar-latitude');
  const noPlace = lensData(computeChart({ birthDate: '1990-06-15', birthTime: '14:30', timezone: -6 }));
  assert.equal(housesFor(noPlace.astrology('placidus'), 'placidus'), null);
});

test('Woven: Earth sits opposite the Sun, in the opposite Whole Sign house', () => {
  const rows = lensData(computeChart(PEOPLE[1])).woven('whole-sign');
  const sun = rows.find(r => r.key === 'sun').tropical, earth = rows.find(r => r.key === 'earth').tropical;
  assert.ok(Math.abs(diff(sun.longitude, earth.longitude) - 180) < 0.01);
  assert.equal(earth.house, ((sun.house + 5) % 12) + 1);
  assert.equal(rows.find(r => r.key === 'ascendant').tropical.house, null);
});

test('houseOf handles cusps that wrap past 0° Aries', () => {
  const cusps = [300, 330, 0, 30, 60, 90, 120, 150, 180, 210, 240, 270];
  assert.equal(houseOf(305, cusps), 1);
  assert.equal(houseOf(359.9, cusps), 2);
  assert.equal(houseOf(0, cusps), 3);
  assert.equal(houseOf(299.9, cusps), 12);
});

test('element and mode balance count the ten planets', () => {
  const astro = lensData(computeChart(PEOPLE[2])).astrology();
  const b = balanceOf(astro);
  assert.equal(Object.values(b.elements).reduce((x, y) => x + y, 0), 10);
  assert.equal(Object.values(b.modalities).reduce((x, y) => x + y, 0), 10);
  assert.equal(Object.values(balanceOf(astro, { withAscendant: true }).elements).reduce((x, y) => x + y, 0), 11);
});

test('degreeInSign never prints 60 minutes', () => {
  assert.equal(degreeInSign(84.46766), '24°28′');
  assert.equal(degreeInSign(29.9999), '30°00′');
  assert.equal(degreeInSign(-0.5), '29°30′');
});

test('currentDasha finds the running period and the years left', () => {
  const dasha = { dashas: [
    { lord: 'Moon', startDate: '2000-01-01T00:00:00Z', endDate: '2010-01-01T00:00:00Z', years: 10 },
    { lord: 'Mars', startDate: '2010-01-01T00:00:00Z', endDate: '2017-01-01T00:00:00Z', years: 7 }
  ] };
  const d = currentDasha(dasha, new Date('2013-01-01T00:00:00Z'));
  assert.equal(d.lord, 'Mars');
  assert.equal(d.index, 1);
  assert.ok(Math.abs(d.yearsRemaining - 4) < 0.01);
  assert.equal(currentDasha(dasha, new Date('2020-01-01')), null);
});

test('glyph spreading keeps every glyph apart and near its planet', () => {
  // A tight stellium plus a pair across 0° Aries.
  const pts = [
    { key: 'a', lon: 100 }, { key: 'b', lon: 101 }, { key: 'c', lon: 102.5 }, { key: 'd', lon: 103 },
    { key: 'e', lon: 358 }, { key: 'f', lon: 1 }, { key: 'g', lon: 200 }
  ];
  const shown = spreadGlyphs(pts, 8);
  const vals = Object.values(shown).sort((x, y) => x - y);
  for (let i = 0; i < vals.length; i++) {
    const gap = (((vals[(i + 1) % vals.length] - vals[i]) % 360) + 360) % 360;
    assert.ok(gap >= 7.9, `glyphs ${vals[i]} and ${vals[(i + 1) % vals.length]} only ${gap}° apart`);
  }
  for (const p of pts) assert.ok(diff(shown[p.key], p.lon) < 16, `${p.key} drifted to ${shown[p.key]}`);
  assert.equal(shown.g, 200); // an isolated planet stays put
});

test('map lines split at the date line instead of streaking across the map', () => {
  const data = lensData(computeChart(PEOPLE[0]));
  for (const line of data.acg().lines) {
    for (const poly of acgPolylines(line)) {
      for (let i = 1; i < poly.length; i++) {
        assert.ok(Math.abs(poly[i][0] - poly[i - 1][0]) <= 90, `${line.planet} ${line.angle} jumps`);
        assert.ok(poly[i][0] >= 0 && poly[i][0] <= 360);
      }
    }
  }
});

test('Woven columns follow the Self lenses, in table order', () => {
  assert.deepEqual(defaultColumns(DEFAULT_PREFERENCES), ['human_design', 'gene_keys']);
  const self = (list) => ({ contextLenses: { ...DEFAULT_PREFERENCES.contextLenses, self: list } });
  assert.deepEqual(defaultColumns(self(['gene_keys', 'woven', 'sidereal'])), ['sidereal', 'gene_keys']);
  // Timing and Relationships do not leak into Woven.
  assert.deepEqual(defaultColumns({ contextLenses: { ...self(['human_design', 'gene_keys']).contextLenses, timing: ['sidereal'] } }), ['human_design', 'gene_keys']);
  assert.deepEqual(defaultColumns(self(['astrocartography'])), ['tropical', 'sidereal', 'human_design', 'gene_keys']); // one is not a weave
});

test('no birth time: a planet panel lists no aspects to the noon Ascendant or Midheaven', async () => {
  const { renderDetail } = await import('../src/lib/details.js');
  await import('../src/lib/lens-details.js');
  const current = computeChart({ ...PEOPLE[0], timeUnknown: true }); // place known, time not
  const data = lensData(current);
  assert.ok(data.astrology().aspects.some(a => ['ascendant', 'midheaven'].includes(a.planet2)), 'fixture has angle aspects');
  const ctx = { data, chart: current.chart, geneKeys: current.geneKeys, houseSystem: 'whole-sign' };
  for (const key of ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']) {
    const out = renderDetail('lens', 'tplanet', key, ctx);
    assert.ok(!/~(ascendant|midheaven)~|(ascendant|midheaven)~/.test(out.body), `${key} links an angle aspect`);
  }
});

test('no birth time: an angle aspect or the Rising point does not open at all', async () => {
  const { renderDetail } = await import('../src/lib/details.js');
  const current = computeChart({ ...PEOPLE[0], timeUnknown: true });
  const data = lensData(current);
  const ctx = { data, chart: current.chart, geneKeys: current.geneKeys, houseSystem: 'whole-sign' };
  const angleAspect = data.astrology().aspects.find(a => ['ascendant', 'midheaven'].some(k => k === a.planet1 || k === a.planet2));
  assert.ok(angleAspect, 'fixture has an angle aspect');
  assert.equal(renderDetail('lens', 'aspect', `${angleAspect.planet1}~${angleAspect.planet2}~${angleAspect.aspect}`, ctx), null);
  for (const k of ['ascendant', 'rising', 'midheaven']) assert.equal(renderDetail('lens', 'tplanet', k, ctx), null, k);
});

test('astrology transits: every aspect and planet opens a detail; no time → no houses or angles', async () => {
  const { astroTransits, transitAspectId } = await import('../src/lib/lenses.js');
  const { renderDetail } = await import('../src/lib/details.js');
  await import('../src/lib/lens-details.js');
  const when = Date.parse('2026-12-06T18:00:00Z');
  const data = lensData(computeChart(PEOPLE[0]));
  const t = astroTransits(data, 'placidus', when);
  assert.equal(t.utc, '2026-12-06T18:00:00.000Z');
  assert.ok(t.aspects.length > 3);
  assert.ok(t.aspects.every((a, i) => i === 0 || t.aspects[i - 1].orb <= a.orb), 'tightest first');
  assert.ok(t.positions.every(p => p.house >= 1 && p.house <= 12));
  const ctx = { data, chart: data.current.chart, geneKeys: data.current.geneKeys, houseSystem: 'placidus', transits: t };
  for (const a of t.aspects) {
    const r = renderDetail('lens', 'ttaspect', transitAspectId(a), ctx);
    assert.ok(r && r.body.includes(a.applying ? 'Applying' : 'Separating'), transitAspectId(a));
    if (a.transitHouse) assert.ok(r.body.includes('house'), 'the house it crosses is named');
  }
  for (const p of t.positions) assert.ok(renderDetail('lens', 'tsky', p.key, ctx), p.key);
  assert.equal(renderDetail('lens', 'ttaspect', 'sun~nobody~trine', ctx), null);

  const noTime = lensData(computeChart({ ...PEOPLE[0], birthTime: '', timeUnknown: true }));
  const n = astroTransits(noTime, 'placidus', when);
  assert.ok(n.positions.every(p => p.house === null));
  assert.ok(n.aspects.every(a => a.transitHouse === null && !['ascendant', 'midheaven'].includes(a.natalPlanet)));
});
