/**
 * MCP server tests — drive the actual request handler with web-standard
 * Requests (no wrangler needed; the handler is pure web-platform code).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleMcpRequest } from '../worker/mcp.js';

let id = 0;
async function rpc(method, params = {}) {
  const res = await handleMcpRequest(new Request('http://localhost/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })
  }));
  assert.equal(res.status, 200, `${method} → HTTP ${res.status}`);
  const body = await res.json();
  assert.ok(!body.error, `${method} → ${JSON.stringify(body.error)}`);
  return body.result;
}

async function callTool(name, args) {
  const result = await rpc('tools/call', { name, arguments: args });
  const text = result.content?.[0]?.text || '';
  assert.ok(!result.isError, `${name} errored: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

test('initialize handshake', async () => {
  const result = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '0' }
  });
  assert.equal(result.serverInfo.name, 'open-human-design');
});

test('tools/list exposes the six compute tools without auth props', async () => {
  const { tools } = await rpc('tools/list');
  const names = tools.map(t => t.name).sort();
  assert.deepEqual(names, ['analyze_team', 'compare_charts', 'compute_chart', 'get_astrocartography', 'get_descriptions', 'get_transits']);
  for (const t of tools) {
    assert.ok(t.description.length > 40, `${t.name} needs a real description`);
    assert.ok(t.inputSchema.type === 'object');
  }
});

// --- Personal toolset (with OAuth props + stub D1) -------------------------

function stubDb(rows = []) {
  return {
    prepare(sql) {
      return {
        bind() {
          return {
            all: async () => ({ results: rows }),
            first: async () => (sql.includes('COUNT') ? { hidden: 0, cnt: rows.length, units: 0 } : rows[0] || null),
            run: async () => ({})
          };
        }
      };
    }
  };
}

const ALL_SCOPES = ['charts:read', 'charts:write'];

async function rpcPersonal(method, params, db, scope = ALL_SCOPES) {
  const res = await handleMcpRequest(new Request('http://localhost/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })
  }), { DB: db || stubDb() }, { userId: 'user-1', email: 't@example.com', ...(scope ? { scope } : {}) });
  const body = await res.json();
  assert.ok(!body.error, JSON.stringify(body.error));
  return body.result;
}

test('personal props expose all ten tools', async () => {
  const { tools } = await rpcPersonal('tools/list');
  const names = tools.map(t => t.name).sort();
  assert.deepEqual(names, ['analyze_team', 'compare_charts', 'compute_chart', 'delete_person',
    'get_astrocartography', 'get_descriptions', 'get_preferences', 'get_transits', 'list_people', 'save_person']);
});

test('saved-name birth input resolves through ai_access-gated lookup', async () => {
  const db = stubDb([{
    id: 'p1', user_id: 'user-1', name: 'Mom', birth_date: '1962-04-11',
    birth_time: '08:15', time_unknown: 0, loc_lat: 39.7, loc_lon: -105,
    loc_timezone: -7, loc_iana: 'America/Denver', loc_name: 'Denver',
    ai_access: 1, deleted_at: null
  }]);
  const result = await rpcPersonal('tools/call', { name: 'compute_chart', arguments: { birth: 'Mom' } }, db);
  const out = JSON.parse(result.content[0].text);
  assert.equal(out.person, 'Mom');
  assert.ok(out.humanDesign.type);
});

test('ai_access off → same refusal as a missing name (no probing hidden people)', async () => {
  const db = stubDb([{
    id: 'p1', user_id: 'user-1', name: 'Mom', birth_date: '1962-04-11',
    birth_time: '08:15', time_unknown: 0, loc_timezone: -7,
    ai_access: 0, deleted_at: null
  }]);
  const hidden = await rpcPersonal('tools/call', { name: 'compute_chart', arguments: { birth: 'Mom' } }, db);
  const missing = await rpcPersonal('tools/call', { name: 'compute_chart', arguments: { birth: 'Mom' } }, stubDb([]));
  assert.ok(hidden.isError);
  assert.match(hidden.content[0].text, /No saved person named "Mom" that your AI can see/);
  assert.equal(hidden.content[0].text, missing.content[0].text);
});

// --- OAuth scopes (audit M5: a charts:read token deleted people) ----------

test('charts:read token lists no write tools and cannot delete or save', async () => {
  const mom = [{ id: 'p1', name: 'Mom', birth_date: '1962-04-11', loc_name: null, ai_access: 1, deleted_at: null }];
  const { tools } = await rpcPersonal('tools/list', {}, null, ['charts:read']);
  const names = tools.map(t => t.name);
  assert.ok(names.includes('list_people'));
  assert.ok(!names.includes('delete_person') && !names.includes('save_person'), names.join(','));
  for (const [name, args] of [['delete_person', { id: 'p1' }], ['save_person', { name: 'X', birth: { birthDate: '1990-01-01', utcOffset: 0 } }]]) {
    const r = await rpcPersonal('tools/call', { name, arguments: args }, stubDb(mom), ['charts:read']);
    assert.ok(r.isError, `${name} ran with a read-only token`);
    assert.match(r.content[0].text, /charts:write/);
  }
});

test('token without charts:read cannot list or resolve saved people', async () => {
  const mom = [{ id: 'p1', name: 'Mom', birth_date: '1962-04-11', birth_time: '08:15', loc_timezone: -7, ai_access: 1, deleted_at: null }];
  const { tools } = await rpcPersonal('tools/list', {}, null, []);
  assert.ok(!tools.some(t => t.name === 'list_people'));
  const r = await rpcPersonal('tools/call', { name: 'compute_chart', arguments: { birth: 'Mom' } }, stubDb(mom), []);
  assert.ok(r.isError);
  assert.match(r.content[0].text, /charts:read/);
});

test('tokens minted before scopes were enforced (no props.scope) are read-only', async () => {
  const { tools } = await rpcPersonal('tools/list', {}, null, null);
  const names = tools.map(t => t.name);
  assert.ok(names.includes('list_people') && !names.includes('delete_person'), names.join(','));
});

test('saved names rejected without auth props', async () => {
  const result = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: 'Mom' } });
  assert.ok(result.isError);
  assert.match(result.content[0].text, /personal connector|sign in/i);
});

test('compute_chart default renders the inline panel (structuredContent + _meta, zero-token)', async () => {
  const result = await rpc('tools/call', {
    name: 'compute_chart',
    arguments: { birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 } }
  });
  assert.equal(result.content[0].type, 'text'); // JSON data still first
  // Panel data delivered out-of-band via structuredContent (not model context).
  const sc = result.structuredContent;
  assert.ok(sc?.svg?.startsWith('<svg'), 'inline SVG markup in structuredContent');
  assert.ok(sc.svg.includes('<path'), 'svg is the real bodygraph');
  assert.ok(!sc.svg.includes('data-gate'), 'svg is trimmed (interactive hooks stripped)');
  assert.ok(sc.svgUrl?.includes('/chart.svg?'), 'svgUrl fallback present');
  assert.equal(result._meta?.ui?.resourceUri, 'ui://open-human-design/chart');
  // No heavy SVG markup dumped into MODEL context — that's the zero-token win.
  assert.ok(!result.content.some(c => c.text?.includes('<svg')), 'no inline SVG in model content');
  const link = result.content.find(c => c.text?.includes('openhumandesign.com/?'));
  assert.ok(link, 'interactive link fallback present');
});

test('compute_chart image:"svg" embeds the artifact for non-panel clients', async () => {
  const result = await rpc('tools/call', {
    name: 'compute_chart',
    arguments: { birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 }, image: 'svg' }
  });
  const svgBlock = result.content.find(c => c.type === 'text' && c.text.includes('<svg') && /artifact/i.test(c.text));
  assert.ok(svgBlock, 'SVG-for-artifact block present');
  assert.ok(svgBlock.text.includes('data-gate'));
  assert.ok(result.structuredContent?.svgUrl, 'panel data still attached alongside the fallback');
});

test('compute_chart image:"none" omits the fallback image but keeps the panel', async () => {
  const result = await rpc('tools/call', {
    name: 'compute_chart',
    arguments: { birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 }, image: 'none' }
  });
  assert.equal(result.content.length, 1); // JSON only
  assert.equal(result.content[0].type, 'text');
  assert.ok(result.structuredContent?.svgUrl, 'panel still renders'); // tool-scoped
});

test('MCP Apps: compute_chart tool definition links the ui:// panel resource', async () => {
  const { tools } = await rpc('tools/list');
  const cc = tools.find(t => t.name === 'compute_chart');
  assert.equal(cc._meta?.ui?.resourceUri, 'ui://open-human-design/chart');
  assert.equal(cc._meta?.['ui/resourceUri'], 'ui://open-human-design/chart'); // legacy alias too
});

test('MCP Apps: resources/list + resources/read expose the panel with the resourceDomains CSP', async () => {
  const { resources } = await rpc('resources/list');
  const r = resources.find(x => x.uri === 'ui://open-human-design/chart');
  assert.ok(r, 'widget resource listed');
  assert.equal(r.mimeType, 'text/html;profile=mcp-app');

  const read = await rpc('resources/read', { uri: 'ui://open-human-design/chart' });
  const c0 = read.contents[0];
  assert.equal(c0.mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(c0._meta?.ui?.csp?.resourceDomains, ['https://openhumandesign.com']);
  assert.ok(c0.text.startsWith('<!doctype html'), 'serves the panel HTML');
  assert.ok(!c0.text.includes('1990'), 'panel HTML is static (no baked-in birth data)');
});

test('resources/read rejects an unknown uri', async () => {
  await assert.rejects(() => rpc('resources/read', { uri: 'ui://open-human-design/nope' }));
});

test('delete_person disambiguates duplicate names; deletes by id', async () => {
  const dup = [
    { id: 'a', name: 'Kurt Cobain', birth_date: '1967-02-20', loc_name: 'Aberdeen, Scotland' },
    { id: 'b', name: 'Kurt Cobain', birth_date: '1967-02-20', loc_name: 'Aberdeen, Washington' }
  ];
  const ambiguous = await rpcPersonal('tools/call', { name: 'delete_person', arguments: { name: 'Kurt Cobain' } }, stubDb(dup));
  const out = JSON.parse(ambiguous.content[0].text);
  assert.ok(out.ambiguous, 'returns an ambiguity note');
  assert.equal(out.candidates.length, 2);
  assert.ok(out.candidates.every(c => c.id && c.place));

  const byId = await rpcPersonal('tools/call', { name: 'delete_person', arguments: { id: 'a' } }, stubDb([dup[0]]));
  assert.equal(JSON.parse(byId.content[0].text).deleted, 'Kurt Cobain');
});

test('list_people exposes ids for precise deletion', async () => {
  const db = stubDb([{ id: 'p1', name: 'Mom', birth_date: '1962-04-11', time_unknown: 0, birth_time: '08:15', loc_name: 'Denver', ai_access: 1, deleted_at: null }]);
  const out = JSON.parse((await rpcPersonal('tools/call', { name: 'list_people', arguments: {} }, db)).content[0].text);
  assert.equal(out.people[0].id, 'p1');
});

test('compute_chart with explicit offset', async () => {
  const out = await callTool('compute_chart', {
    birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 }
  });
  assert.equal(out.humanDesign.type, 'Manifestor');
  assert.equal(out.humanDesign.profile.startsWith('2/5'), true);
  assert.ok(out.humanDesign.channels.length >= 1);
  assert.ok(out.humanDesign.channels[0].keynote.length > 10, 'keynotes inlined (one-shot)');
  assert.ok(out.humanDesign.variable.notation);
});

test('compute_chart geocodes place and resolves historical offset', async () => {
  const out = await callTool('compute_chart', {
    birth: { birthDate: '1990-06-15', birthTime: '14:30', place: 'Boulder, Colorado' }
  });
  assert.equal(out.place.utcOffsetAtBirth, -6); // MDT June 1990
  assert.equal(out.place.ianaTimezone, 'America/Denver');
  assert.equal(out.humanDesign.type, 'Manifestor');
});

test('compute_chart multi-system: gene keys + astrology', async () => {
  const out = await callTool('compute_chart', {
    birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6, lat: 40.0, lon: -105.3 },
    systems: ['human_design', 'gene_keys', 'astrology'],
    detail: 'full'
  });
  assert.ok(out.geneKeys.activationSequence.lifeWork.gift);
  assert.ok(out.astrology.sun);
  assert.ok(out.humanDesign.substructure.personality.sun.tone >= 1);
});

test('compute_chart without birth time flags unknown', async () => {
  const out = await callTool('compute_chart', {
    birth: { birthDate: '1990-06-15', utcOffset: -6 }
  });
  assert.match(out.input.birthTime, /unknown/);
});

test('compare_charts returns typed connections', async () => {
  const out = await callTool('compare_charts', {
    personA: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 },
    personB: { birthDate: '1985-03-20', birthTime: '08:00', utcOffset: 1 }
  });
  assert.ok(out.compositeType);
  assert.ok(Array.isArray(out.electromagnetic));
  assert.ok(out.summary.length > 20);
});

test('get_transits', async () => {
  const out = await callTool('get_transits', {
    birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 },
    date: '2026-06-04'
  });
  assert.match(out.transitSun, /^Gate \d+\.\d/);
  assert.ok(Array.isArray(out.channelCompletions));
});

test('analyze_team', async () => {
  const out = await callTool('analyze_team', {
    members: [
      { name: 'A', birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 },
      { name: 'B', birthDate: '1985-03-20', birthTime: '08:00', utcOffset: 1 },
      { name: 'C', birthDate: '1992-11-02', birthTime: '22:00', utcOffset: -7 }
    ]
  });
  assert.equal(out.members.length, 3);
  assert.ok(out.groupType);
  assert.ok(out.filledRoles.length + out.missingRoles.length > 0);
});

test('get_descriptions', async () => {
  const out = await callTool('get_descriptions', {
    gates: [34, 20],
    channels: ['20-34'],
    centers: ['sacral']
  });
  assert.ok(out.gates[34].keynote);
  assert.ok(out.channels['20-34'].whenDefined);
  assert.ok(out.centers.sacral.notSelfQuestion);
});

test('helpful errors: bad date, missing tz, unknown place', async () => {
  const r1 = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: { birthDate: 'junk' } } });
  assert.ok(r1.isError && /YYYY-MM-DD/.test(r1.content[0].text));
  const r2 = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: { birthDate: '1990-06-15' } } });
  assert.ok(r2.isError && /place.*or.*utcOffset/i.test(r2.content[0].text));
  const r3 = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: { birthDate: '1990-06-15', place: 'Xyzzyqwobble' } } });
  assert.ok(r3.isError && /no match/i.test(r3.content[0].text));
});

// --- Multi-lens (T-598) ----------------------------------------------------

import { createD1 } from './d1-sqlite.mjs';
import { FREE_UNITS_PER_MONTH } from '../worker/mcp.js';
import { FREE_UNITS_LABEL } from '../worker/limits.js';
import { consentPage } from '../worker/oauth-ui.js';
import { handlePreferences } from '../worker/preferences.js';

const SAM = { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6, lat: 40.0, lon: -105.3 };

test('compute_chart: every lens, aliases answer under the name asked for', async () => {
  const out = await callTool('compute_chart', {
    birth: SAM,
    systems: ['human_design', 'gene_keys', 'astrology', 'vedic', 'astrocartography', 'woven'],
    location: { name: 'Boulder', lat: 40.01, lon: -105.27 }
  });
  assert.deepEqual(out.lenses.used, ['human_design', 'gene_keys', 'tropical', 'sidereal', 'astrocartography', 'woven']);
  assert.equal(out.humanDesign.type, 'Manifestor');
  assert.equal(out.geneKeys.activationSequence.lifeWork.key, '12.2');
  // tropical under "astrology" (old shape kept: sun/moon/rising at the top)
  assert.equal(out.astrology.sun, 'Gemini');
  assert.equal(out.astrology.rising, 'Libra');
  assert.ok(out.astrology.majorAspects.length > 0);
  // sidereal under "vedic": Lahiri, rashis, Moon nakshatra + pada, dashas
  assert.match(out.vedic.ayanamsa, /^Lahiri/);
  assert.match(out.vedic.planets.sun, /^Mithuna \(Gemini\)/);
  assert.equal(out.vedic.moon.nakshatra, 'Purva Bhadrapada');
  assert.equal(out.vedic.moon.pada, 2);
  assert.equal(out.vedic.vimshottariDasha.birthLord, 'Jupiter');
  assert.ok(out.vedic.vimshottariDasha.current?.lord);
  assert.equal(out.vedic.vimshottariDasha.upcoming.length, 3);
  // astrocartography: 20 meridian + 20 horizon lines, and the place report
  assert.equal(out.astrocartography.meridian.length, 20);
  assert.equal(out.astrocartography.horizon.length, 20);
  assert.deepEqual(out.astrocartography.meridian[0], { line: 'Sun MC', lon: -127.4 });
  assert.equal(out.astrocartography.location.place.name, 'Boulder');
  assert.ok(Array.isArray(out.astrocartography.location.activeLines));
  // woven: same planet, every lens
  assert.deepEqual(out.woven.planets.sun, {
    hd: '12.2', design: '36.5', tropical: 'Gemini 24°28\'03" · house 9', sidereal: 'Mithuna 0°45\' · Mrigashira 3', geneKey: '12: Vanity → Discrimination → Purity'
  });
  // Earth comes from the engine's woven profile: opposite the Sun, in its own house.
  assert.deepEqual(out.woven.planets.earth, {
    hd: '11.2', design: '6.5', tropical: 'Sagittarius 24°28\'03" · house 3', sidereal: 'Dhanu 0°45\' · Mula 1', geneKey: '11: Obscurity → Idealism → Light'
  });
  assert.equal(out.woven.houseSystem, 'whole-sign');
});

test('compute_chart: houses need place and time; Placidus near the pole says it fell back', async () => {
  const noTime = await callTool('compute_chart', { birth: { ...SAM, birthTime: undefined }, systems: ['tropical'], houseSystem: 'placidus' });
  assert.match(noTime.tropical.houses, /need the birth place and an exact birth time/);
  assert.ok(!/house/.test(noTime.tropical.planets.sun), 'no house numbers at a guessed noon');
  const polar = await callTool('compute_chart', { birth: { ...SAM, utcOffset: 2, lat: 78.22, lon: 15.65 }, systems: ['tropical'], houseSystem: 'placidus' });
  assert.equal(polar.tropical.houses.system, 'whole-sign');
  assert.match(polar.tropical.houses.note, /placidus houses are not defined here \(polar-latitude\)/);
  const bad = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: SAM, systems: ['tropical'], houseSystem: 'koch' } });
  assert.ok(bad.isError && /houseSystem must be one of/.test(bad.content[0].text));
});

test('get_transits: tropical transits to the natal chart, with houses; Human Design stays the default', async () => {
  const both = await callTool('get_transits', { birth: SAM, date: '2026-12-06', systems: ['human_design', 'astrology'], houseSystem: 'placidus' });
  assert.ok(both.channelCompletions && both.natalType === 'Manifestor', 'Human Design part kept');
  assert.equal(both.astrology.transitDate, '2026-12-06');
  assert.equal(both.astrology.houseSystem, 'placidus');
  assert.match(both.astrology.positions.saturn, /^Aries 7°5\d' retrograde, natal house \d+$/);
  assert.ok(both.astrology.aspects.length > 0 && both.astrology.aspects.length <= 12);
  assert.match(both.astrology.aspects[0], /^\w+ (conjunction|opposition|trine|square|sextile|\w+) natal \w+ \(orb [\d.]+°, (applying|separating)\)$/);
  const hdOnly = await callTool('get_transits', { birth: SAM, date: '2026-12-06' });
  assert.equal(hdOnly.tropical, undefined);
  assert.equal(hdOnly.astrology, undefined);
  const noPlace = await callTool('get_transits', { birth: { ...SAM, lat: undefined, lon: undefined }, date: '2026-12-06', systems: ['tropical'] });
  assert.match(noPlace.tropical.houses, /need the birth place/);
  assert.ok(!/house/.test(noPlace.tropical.positions.sun));
  const bad = await rpc('tools/call', { name: 'get_transits', arguments: { birth: SAM, systems: ['sidereal'] } });
  assert.ok(bad.isError && /Unknown transit system "sidereal"/.test(bad.content[0].text));
});

test('compute_chart: sidereal and tropical name the same planets one sign-ish apart', async () => {
  const out = await callTool('compute_chart', { birth: SAM, systems: ['tropical', 'sidereal'] });
  assert.match(out.tropical.planets.moon, /^Pisces 20°/);
  assert.match(out.sidereal.planets.moon, /^Kumbha \(Aquarius\) 26°/);
  assert.match(out.sidereal.lagna, /^Kanya/);
});

test('compute_chart: astrology-only answers carry a panel note, not a bodygraph', async () => {
  const result = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: SAM, systems: ['sidereal'] } });
  assert.ok(!result.isError);
  assert.equal(result.structuredContent.svg, undefined);
  assert.match(result.structuredContent.panelNote, /No bodygraph/);
  const withHd = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: SAM, systems: ['woven'] } });
  assert.ok(withHd.structuredContent.svg.startsWith('<svg'));
  const { contents } = await rpc('resources/read', { uri: 'ui://open-human-design/chart' });
  assert.ok(contents[0].text.includes('panelNote'), 'the panel knows how to show the note');
});

test('compute_chart: unknown system is a helpful error', async () => {
  const r = await rpc('tools/call', { name: 'compute_chart', arguments: { birth: SAM, systems: ['numerology'] } });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /Unknown system "numerology".*sidereal/);
});

test('get_astrocartography: world lines without locations, place reports with them', async () => {
  const world = await callTool('get_astrocartography', { birth: SAM });
  assert.equal(world.astrocartography.meridian.length, 20);
  assert.equal(world.locations, undefined);

  // The Sun MC line sits at -127.4°: a place on it reports it; one far away doesn't.
  const out = await callTool('get_astrocartography', {
    birth: SAM,
    locations: [{ name: 'On the Sun MC line', lat: 45, lon: -127.0 }, { name: 'Lisbon', lat: 38.72, lon: -9.14 }],
    orb: 1
  });
  assert.equal(out.locations.length, 2);
  const [on, off] = out.locations;
  assert.equal(on.orbDeg, 1);
  assert.ok(on.activeLines.some(l => l.line === 'Sun MC' && l.distanceDeg <= 1), JSON.stringify(on.activeLines));
  assert.match(on.summary, /Sun MC/);
  assert.ok(!off.activeLines.some(l => l.line === 'Sun MC'));

  const tooMany = await rpc('tools/call', { name: 'get_astrocartography', arguments: { birth: SAM, locations: Array(6).fill({ lat: 0, lon: 0 }) } });
  assert.ok(tooMany.isError && /at most 5/.test(tooMany.content[0].text));
  const badPlace = await rpc('tools/call', { name: 'get_astrocartography', arguments: { birth: SAM, locations: [{ lat: 95, lon: 0 }] } });
  assert.ok(badPlace.isError && /lat/.test(badPlace.content[0].text));
});

test('compare_charts: astrology synastry and Gene Keys on request, Human Design by default', async () => {
  const personA = SAM;
  const personB = { birthDate: '1985-03-20', birthTime: '08:00', utcOffset: 1, lat: 51.5, lon: -0.1 };
  const hdOnly = await callTool('compare_charts', { personA, personB });
  assert.ok(hdOnly.compositeType && !hdOnly.astrology && !hdOnly.geneKeys);

  const all = await callTool('compare_charts', { personA, personB, systems: ['human_design', 'astrology', 'gene_keys'] });
  assert.ok(all.compositeType);
  assert.match(all.astrology.score, /^\d+\/100/);
  assert.ok(all.astrology.tightestAspects.length > 0);
  assert.ok(all.geneKeys.sharedKeys.length > 0);
  // Spectra come from our own Gene Key text (the engine's compare mislabels them).
  const k19 = all.geneKeys.sharedKeys.find(k => k.key === 19);
  assert.equal(k19.spectrum, 'Co-Dependence → Sensitivity → Sacrifice');

  const astroOnly = await callTool('compare_charts', { personA, personB, systems: ['tropical'] });
  assert.ok(astroOnly.astrology && !astroOnly.compositeType);
});

test('analyze_team: every member property is spelled out in the schema', async () => {
  const { tools } = await rpc('tools/list');
  const items = tools.find(t => t.name === 'analyze_team').inputSchema.properties.members.items;
  const obj = items.oneOf.find(x => x.type === 'object');
  assert.deepEqual(Object.keys(obj.properties).sort(), ['birthDate', 'birthTime', 'lat', 'lon', 'name', 'place', 'utcOffset']);
  for (const [k, v] of Object.entries(obj.properties)) assert.ok(v.type && v.description, k);
  assert.ok(items.oneOf.some(x => x.type === 'string'), 'saved names allowed');
});

// --- Strict input + metering (audit) ---------------------------------------

test('impossible dates and 12-hour times are errors with the expected format, not noon or a rollover', async () => {
  for (const [birth, re] of [
    [{ birthDate: '2026-02-30', birthTime: '10:00', utcOffset: 0 }, /2026-02-30.*not a valid date.*YYYY-MM-DD/],
    [{ birthDate: '1990-06-15', birthTime: '2:30pm', utcOffset: 0 }, /"2:30pm" is not a valid time.*24-hour HH:MM/],
    [{ birthDate: '1990-06-15', birthTime: '24:00', utcOffset: 0 }, /not a valid time/],
    [{ birthDate: '1990-6-15', utcOffset: 0 }, /YYYY-MM-DD/],
    [{ birthDate: '1990-06-15', utcOffset: 20 }, /utcOffset/],
    [{ birthDate: '9999-12-31', birthTime: '10:00', utcOffset: 0 }, /out of range.*1000 to 2500/]
  ]) {
    const r = await rpc('tools/call', { name: 'compute_chart', arguments: { birth } });
    assert.ok(r.isError, JSON.stringify(birth));
    assert.match(r.content[0].text, re);
  }
});

test('quota: failed calls cost nothing, a good call costs one unit, the limit still holds', async () => {
  const db = createD1();
  db.addUser('user-1');
  const call = (name, args) => rpcPersonal('tools/call', { name, arguments: args }, db);

  for (const birth of [{ birthDate: '2026-02-30', utcOffset: 0 }, { birthDate: '1990-06-15', birthTime: '2:30pm', utcOffset: 0 }]) {
    const r = await call('compute_chart', { birth });
    assert.ok(r.isError);
  }
  assert.ok((await call('get_astrocartography', { birth: SAM, locations: [{ lat: 99, lon: 0 }] })).isError);
  assert.equal(db.units('user-1'), 0, 'validation errors did not burn quota');

  assert.ok(!(await call('compute_chart', { birth: SAM })).isError);
  assert.ok(!(await call('get_astrocartography', { birth: SAM })).isError);
  assert.equal(db.units('user-1'), 2);

  const month = new Date().toISOString().slice(0, 7);
  db.sqlite.prepare('UPDATE usage SET units = ? WHERE user_id = ? AND month = ?').run(FREE_UNITS_PER_MONTH, 'user-1', month);
  const over = await call('compute_chart', { birth: SAM });
  assert.ok(over.isError);
  assert.match(over.content[0].text, new RegExp(`Monthly limit reached \\(${FREE_UNITS_PER_MONTH} `));
  assert.equal(db.units('user-1'), FREE_UNITS_PER_MONTH, 'a refused call is not counted either');
});

test('one FREE_UNITS_PER_MONTH: the consent screen shows the number the meter enforces', () => {
  assert.equal(FREE_UNITS_LABEL, FREE_UNITS_PER_MONTH.toLocaleString('en-US'));
  return consentPage('Claude', 'a@example.com', '?x=1', 'https://claude.ai/api/mcp/auth_callback', ['charts:read']).text().then(html => {
    assert.ok(html.includes(`${FREE_UNITS_LABEL} a month free`), 'consent copy uses the shared constant');
    assert.ok(!/\b50 (calls|chart)/.test(html));
  });
});

// --- Preferences through MCP -----------------------------------------------

async function savePrefs(db, userId, prefs) {
  const r = await handlePreferences({ DB: db }, { user: { id: userId } }, new Request('http://localhost/api/preferences', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(prefs)
  }));
  assert.equal(r.status, 200);
}

test('compute_chart without systems uses the saved self lenses; explicit systems win; none saved → Human Design', async () => {
  const db = createD1();
  db.addUser('user-1');
  const lensesOf = async (args) => JSON.parse((await rpcPersonal('tools/call', { name: 'compute_chart', arguments: args }, db)).content[0].text);

  const none = await lensesOf({ birth: SAM });
  assert.deepEqual(none.lenses, { used: ['human_design'], from: 'default' });

  await savePrefs(db, 'user-1', { defaultLens: 'woven', houseSystem: 'placidus', contextLenses: { self: ['sidereal', 'gene_keys'], connection: ['tropical'] } });
  const saved = await lensesOf({ birth: SAM });
  assert.deepEqual(saved.lenses, { used: ['sidereal', 'gene_keys'], from: 'saved preferences' });
  assert.ok(saved.sidereal && saved.geneKeys && !saved.humanDesign);

  const tropical = await lensesOf({ birth: SAM, systems: ['tropical'] });
  assert.deepEqual(tropical.lenses, { used: ['tropical'], from: 'requested' });
  assert.equal(tropical.tropical.houses.system, 'placidus', 'house-system preference is carried');
  // An explicit houseSystem wins over the saved one, and the cusps really differ.
  const ws = await lensesOf({ birth: SAM, systems: ['tropical'], houseSystem: 'whole-sign' });
  assert.equal(ws.tropical.houses.system, 'whole-sign');
  assert.deepEqual(ws.tropical.houses.cusps.slice(0, 2), ['1: Libra', '2: Scorpio']);
  assert.deepEqual(tropical.tropical.houses.cusps.slice(0, 2), ["1: Libra 12°49'", "2: Scorpio 9°56'"]);

  // No self context → the default lens.
  await savePrefs(db, 'user-1', { defaultLens: 'astrocartography', contextLenses: {} });
  assert.deepEqual((await lensesOf({ birth: SAM })).lenses.used, ['astrocartography']);

  // Public connector: no preferences, Human Design.
  assert.deepEqual((await callTool('compute_chart', { birth: SAM })).lenses, { used: ['human_design'], from: 'default' });
});

test('get_preferences returns the saved lenses; needs charts:read', async () => {
  const db = createD1();
  db.addUser('user-1');
  const empty = JSON.parse((await rpcPersonal('tools/call', { name: 'get_preferences', arguments: {} }, db)).content[0].text);
  assert.equal(empty.preferences, null);

  await savePrefs(db, 'user-1', { defaultLens: 'gene_keys', contextLenses: { self: ['gene_keys', 'woven'] } });
  const out = JSON.parse((await rpcPersonal('tools/call', { name: 'get_preferences', arguments: {} }, db)).content[0].text);
  assert.equal(out.preferences.defaultLens, 'gene_keys');
  assert.deepEqual(out.selfLenses, ['gene_keys', 'woven']);
  assert.ok(out.preferences.updatedAt);

  const noRead = await rpcPersonal('tools/call', { name: 'get_preferences', arguments: {} }, db, []);
  assert.ok(noRead.isError && /charts:read/.test(noRead.content[0].text));
  // Without charts:read, compute_chart ignores saved preferences too.
  const r = await rpcPersonal('tools/call', { name: 'compute_chart', arguments: { birth: SAM } }, db, []);
  assert.deepEqual(JSON.parse(r.content[0].text).lenses.used, ['human_design']);
});

test('saved people outside any year range still work by name; ended dasha cycles list nothing as upcoming', async () => {
  const db = stubDb([{ id: 'p1', name: 'Bach', birth_date: '1685-03-31', birth_time: '12:00', time_unknown: 1, loc_lat: 50.97, loc_lon: 10.32, loc_timezone: 1, ai_access: 1, deleted_at: null }]);
  const r = await rpcPersonal('tools/call', { name: 'compute_chart', arguments: { birth: 'Bach', systems: ['human_design', 'sidereal'] } }, db);
  assert.ok(!r.isError, r.content[0].text.slice(0, 200));
  const out = JSON.parse(r.content[0].text);
  assert.equal(out.sidereal.vimshottariDasha.current, null);
  assert.deepEqual(out.sidereal.vimshottariDasha.upcoming, [], 'periods from the 1700s are not "upcoming"');
});

test('place reports carry the unknown-birth-time caution', async () => {
  const out = await callTool('get_astrocartography', { birth: { birthDate: '1990-06-15', utcOffset: -6 }, locations: [{ lat: 38.7, lon: -9.1 }] });
  assert.match(out.locations[0].caution, /Birth time unknown/);
  const cc = await callTool('compute_chart', { birth: { birthDate: '1990-06-15', utcOffset: -6 }, location: { lat: 38.7, lon: -9.1 } });
  assert.match(cc.location.caution, /Birth time unknown/);
});

test('get_transits: a malformed or out-of-range date is an error, not today or a rollover', async () => {
  for (const date of ['2024-13-45', '9999-12-31', '2024-02-30', 'tomorrow']) {
    const r = await rpc('tools/call', { name: 'get_transits', arguments: { birth: SAM, date } });
    assert.ok(r.isError, date);
    assert.match(r.content[0].text, /not a valid transit date/);
  }
  assert.ok(!(await rpc('tools/call', { name: 'get_transits', arguments: { birth: SAM } })).isError, 'no date → today');
});
