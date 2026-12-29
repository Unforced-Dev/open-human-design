/**
 * Saved people → Open Birth Chart: the file and the direct link, plus the retirement banner on
 * server-rendered pages. The importing side is tested in the Open Birth Chart repo; the whole journey
 * is tests/retire-e2e.mjs with OBC_URL set. All people here are made up.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, buildHandoffUrl, exportFilename, mergePeople } from '../src/lib/migrate.js';
import { handleSeoPage } from '../worker/seo.js';

const MAYA = {
  id: 'p-maya', name: 'Maya Example', birthDate: '1988-04-12', birthTime: '09:15', timeUnknown: false,
  location: { lat: 40.015, lon: -105.2705, timezone: -6, iana: 'America/Denver', name: 'Boulder, Colorado, United States' },
  cachedData: { type: 'Projector' }
};
// Typed with a manual UTC offset and no birth time: stored as 12:00 plus a flag.
const DEVON = {
  id: 'p-devon', name: 'Devon Example', birthDate: '1993-11-23', birthTime: '12:00', timeUnknown: true,
  location: { lat: null, lon: null, timezone: 5.5, iana: null, name: null }
};

test('the export is the shape Open Birth Chart imports, birth details only', () => {
  const now = new Date('2026-12-28T18:00:00.000Z');
  assert.deepEqual(buildExport([MAYA, DEVON], now), {
    version: 1,
    source: 'openhumandesign.com',
    exportedAt: '2026-12-28T18:00:00.000Z',
    people: [
      {
        name: 'Maya Example', date: '1988-04-12', time: { certainty: 'exact', time: '09:15' },
        place: 'Boulder, Colorado, United States', lat: 40.015, lon: -105.2705, iana: 'America/Denver', utcOffset: -6
      },
      {
        name: 'Devon Example', date: '1993-11-23', time: { certainty: 'unknown' },
        place: null, lat: null, lon: null, iana: null, utcOffset: 5.5
      }
    ]
  });
  assert.equal(exportFilename(now), 'open-human-design-people-2026-12-28.json');
});

test('a damaged saved record is passed on for the import preview to report, never dropped', () => {
  const { people } = buildExport([MAYA, { id: 'x', name: '', birthDate: 'nonsense' }]);
  assert.equal(people.length, 2);
  assert.deepEqual([people[1].name, people[1].date, people[1].time], ['Unnamed', 'nonsense', { certainty: 'unknown' }]);
});

test('the direct link carries everyone after the #, never in the path or query', () => {
  const kenji = { ...MAYA, id: 'k', name: '佐藤 & Renée #1 50%' };
  const url = new URL(buildHandoffUrl([kenji, DEVON]));
  assert.equal(url.origin + url.pathname + url.search, 'https://openbirthchart.com/people');
  const { people } = JSON.parse(decodeURIComponent(url.hash.replace('#import=', '')));
  assert.deepEqual(people, buildExport([kenji, DEVON]).people);
});

test('no link when there is nobody, or too many to fit', () => {
  assert.equal(buildHandoffUrl([]), null);
  assert.ok(buildHandoffUrl(Array(20).fill(MAYA)));
  assert.equal(buildHandoffUrl(Array(200).fill(MAYA)), null);
});

test('people here and in the account: everyone once, the later edit, and no lost UTC offset', () => {
  const at = (day, p) => ({ ...p, updatedAt: `2026-12-${day}T00:00:00.000Z` });
  const merged = mergePeople(
    [at('10', MAYA), at('20', { ...DEVON, name: 'Devon Renamed', location: null }), at('10', { ...MAYA, id: 'only-here' })],
    [at('15', { ...MAYA, birthTime: '09:20' }), at('15', DEVON), at('15', { ...MAYA, id: 'only-account' })]
  );
  assert.deepEqual(merged.map(p => [p.id, p.name, p.birthTime, p.location.timezone]), [
    ['p-maya', 'Maya Example', '09:20', -6],
    ['p-devon', 'Devon Renamed', '12:00', 5.5],
    ['only-here', 'Maya Example', '09:15', -6],
    ['only-account', 'Maya Example', '09:15', -6]
  ]);
});

test('a copy without a date gives way to a dated one, on either side', () => {
  const dated = { ...MAYA, name: 'Dated', updatedAt: '2026-12-15T00:00:00.000Z' };
  for (const none of [undefined, null, '']) {
    const undated = { ...MAYA, name: 'Undated', updatedAt: none };
    assert.equal(mergePeople([undated], [dated])[0].name, 'Dated');
    assert.equal(mergePeople([dated], [undated])[0].name, 'Dated');
  }
});

test('someone deleted in the account since their last edit here is gone; an edit after the deletion stands', () => {
  const at = (day, id) => ({ ...MAYA, id, updatedAt: `2026-12-${day}T00:00:00.000Z` });
  const gone = (day, id) => ({ id, updatedAt: `2026-12-${day}T00:00:00.000Z`, deletedAt: `2026-12-${day}T00:00:00.000Z` });
  const merged = mergePeople([at('10', 'deleted'), at('20', 'edited-after')], [gone('15', 'deleted'), gone('15', 'edited-after'), gone('15', 'never-here')]);
  assert.deepEqual(merged.map(p => p.id), ['edited-after']);
});

test('server-rendered pages carry the banner, and skip copies cached before it', async () => {
  const keys = [];
  globalThis.caches = { default: { match: async (r) => { keys.push(r.url); }, put: async () => {} } };
  try {
    for (const path of ['/human-design', '/compatibility', '/celebrity', '/type/generator', '/gate/34', '/channel/20-34']) {
      const res = await handleSeoPage(new Request(`https://openhumandesign.com${path}`));
      const html = await res.text();
      assert.match(html, /<aside class="retire-banner"[^]*https:\/\/openbirthchart\.com[^]*href="\/\?export=1"/, path);
      assert.notEqual(keys.at(-1), `https://openhumandesign.com${path}`, 'the old cache key would serve the old page for a day');
    }
  } finally {
    delete globalThis.caches;
  }
});
