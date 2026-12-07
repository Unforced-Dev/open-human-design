/**
 * Escaping across the new lens surfaces: hostile names and places must come
 * out as text in every lens view, detail and connection lens.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareAstrology, compareGeneKeys } from 'natalengine';
import { computeChart } from '../src/lib/chartdata.js';
import { lensData } from '../src/lib/lenses.js';
import { renderDetail } from '../src/lib/details.js';
import '../src/lib/lens-details.js';
import { synastryBody, geneKeysBody } from '../src/views/connection-lenses.js';
import { renderWoven } from '../src/views/lenses/woven.js';
import { renderGeneKeys } from '../src/views/lenses/genekeys.js';
import { renderTropical } from '../src/views/lenses/tropical.js';
import { renderSidereal } from '../src/views/lenses/sidereal.js';
import { DEFAULT_PREFERENCES } from '../src/lib/preferences.js';

const EVIL = '<img src=x onerror=alert(1)>"\'&';
const RAW = /<img src=x|<script>/i; // the payloads, unescaped; escaped text (&lt;img …) is fine
const escapedEvil = '&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;';

const birth = (name, extra = {}) => ({
  name, birthDate: '1990-06-15', birthTime: '14:30', timezone: -6,
  location: { lat: 39.74, lon: -104.98, name: EVIL }, ...extra
});

// Just enough of an element for a view to render into and wire its buttons.
const fakeContainer = () => ({
  innerHTML: '', dataset: {},
  querySelectorAll: () => [], querySelector: () => null, addEventListener() {}
});

test('every lens view renders a hostile chart as text', () => {
  for (const extra of [{}, { timeUnknown: true }, { location: null }]) {
    const data = lensData(computeChart(birth(EVIL, extra)));
    for (const render of [renderWoven, renderGeneKeys, renderTropical, renderSidereal]) {
      const el = fakeContainer();
      render(el, data, { prefs: structuredClone(DEFAULT_PREFERENCES), birth: data.current.birth });
      assert.ok(el.innerHTML.length > 500, `${render.name} rendered nothing`);
      assert.ok(!RAW.test(el.innerHTML), `${render.name} leaked markup`);
    }
  }
});

test('lens details escape the place a person explores', () => {
  const current = computeChart(birth(EVIL));
  const data = lensData(current);
  const report = { location: { name: EVIL, latitude: 1, longitude: 2 }, summary: EVIL,
    activeLines: [{ planet: 'Sun', symbol: '☉', angle: 'MC', distance: 1, interpretation: EVIL }], nearbyParans: [{ interpretation: EVIL }] };
  const ctx = { data, chart: current.chart, geneKeys: current.geneKeys, houseSystem: 'whole-sign', place: { name: EVIL, lat: 1, lon: 2, report } };
  const out = renderDetail('lens', 'place', 'here', ctx);
  assert.ok(out.title.includes(escapedEvil));
  assert.ok(!RAW.test(out.title + out.body));
});

test('every lens detail kind renders and stays escaped', () => {
  const current = computeChart(birth(EVIL));
  const data = lensData(current);
  const ctx = { data, chart: current.chart, geneKeys: current.geneKeys, houseSystem: 'whole-sign', place: null };
  const astro = data.astrology();
  const ids = [
    ...data.woven().map(r => ['woven', r.key]),
    ...['activation.lifeWork', 'activation.purpose', 'venus.attraction', 'venus.sq', 'pearl.pearl'].map(id => ['sphere', id]),
    ...['sun', 'moon', 'pluto', 'northNode', 'ascendant', 'midheaven'].map(k => ['tplanet', k]),
    ...astro.aspects.map(a => ['aspect', `${a.planet1}~${a.planet2}~${a.aspect}`]),
    ...['sun', 'moon', 'rahu', 'ketu', 'ascendant'].map(k => ['splanet', k]),
    ...[1, 13, 27].map(n => ['nakshatra', n]),
    ...data.vedic().dasha.dashas.map((_, i) => ['dasha', i]),
    ...data.acg().lines.map(l => ['acgline', `${l.planet}-${l.angle}`]),
    ['gate', 12] // inherited from the chart scope
  ];
  for (const [kind, id] of ids) {
    const out = renderDetail('lens', kind, id, ctx);
    assert.ok(out, `${kind}:${id} rendered nothing`);
    assert.ok(out.title && out.body, `${kind}:${id} empty`);
    assert.ok(!RAW.test(out.label + out.title + out.body), `${kind}:${id} leaked markup`);
  }
  assert.equal(renderDetail('lens', 'woven', 'vulcan', ctx), null);
  assert.equal(renderDetail('lens', 'dasha', '99', ctx), null);
});

test('connection lenses (Synastry, Gene Keys) escape both names', () => {
  const a = computeChart(birth(EVIL));
  const b = computeChart({ ...birth('Bo<script>x</script>'), birthDate: '1988-02-03', birthTime: '09:00', timezone: 1 });
  const ctx = {
    nameA: EVIL, nameB: 'Bo<script>x</script>',
    astro: compareAstrology(lensData(a).astrology(), lensData(b).astrology()),
    gk: compareGeneKeys(a.geneKeys, b.geneKeys), gkA: a.geneKeys, gkB: b.geneKeys
  };
  for (const html of [synastryBody(ctx), geneKeysBody(ctx)]) {
    assert.ok(html.includes(escapedEvil), 'name missing');
    assert.ok(!RAW.test(html), 'leaked markup');
  }
  const pairCtx = { ...ctx, a, b };
  const kinds = [
    ...ctx.astro.synastryAspects.map((_, i) => ['synastry', i]),
    ...ctx.gk.complementaryPairs.map((_, i) => ['gkpartner', i]),
    ['gkalign', 'activation'], ['gkalign', 'venus'], ['gkalign', 'pearl']
  ];
  for (const [kind, id] of kinds) {
    const out = renderDetail('pair', kind, id, pairCtx);
    assert.ok(out, `${kind}:${id}`);
    assert.ok(!RAW.test(out.title + out.body), `${kind}:${id} leaked markup`);
  }
});
