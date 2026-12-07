/**
 * Lens preferences: validation, the /api/preferences handler against a real
 * SQLite database with the real migrations, and the 4 KB cap. The session
 * gate itself lives in worker/index.js and is exercised by tests/guide-e2e.mjs
 * against wrangler dev.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePreferences, handlePreferences, readPreferences, selfLensesFrom, MAX_PREFS_BYTES } from '../worker/preferences.js';
import { createD1 } from './d1-sqlite.mjs';

const session = (id) => ({ user: { id } });
const put = (body) => new Request('http://localhost/api/preferences', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body)
});
const get = () => new Request('http://localhost/api/preferences');

test('validatePreferences accepts the six lenses and both house systems, fills defaults', () => {
  const v = validatePreferences({ defaultLens: 'woven', houseSystem: 'placidus', contextLenses: { self: ['human_design', 'sidereal', 'sidereal'], connection: ['tropical'] } });
  assert.deepEqual(v, { ok: true, value: { defaultLens: 'woven', houseSystem: 'placidus', contextLenses: { self: ['human_design', 'sidereal'], relationships: ['tropical'] } } });
  assert.deepEqual(validatePreferences({}).value, { defaultLens: 'human_design', houseSystem: 'whole-sign', contextLenses: {} });
});

test('validatePreferences reads legacy context names as the four shared contexts; the canonical name wins', () => {
  const v = validatePreferences({ contextLenses: { transits: ['tropical'], team: ['gene_keys'], location: ['astrocartography'], me: ['woven'] } });
  assert.deepEqual(v.value.contextLenses, { timing: ['tropical'], relationships: ['gene_keys'], places: ['astrocartography'], self: ['woven'] });
  const both = validatePreferences({ contextLenses: { connection: ['tropical'], relationships: ['sidereal'] } });
  assert.deepEqual(both.value.contextLenses, { relationships: ['sidereal'] });
  assert.match(validatePreferences({ contextLenses: { work: ['woven'] } }).error, /self, timing, relationships, places/);
});

test('validatePreferences rejects unknown lenses, house systems and malformed contexts', () => {
  const bad = [
    { defaultLens: 'astrology' },          // an MCP alias, not a saved lens name
    { defaultLens: 'numerology' },
    { houseSystem: 'koch' },
    { contextLenses: { self: ['vedic'] } },
    { contextLenses: { self: 'human_design' } },
    { contextLenses: ['self'] },
    { contextLenses: { 'Self Lens': ['woven'] } },
    { contextLenses: { '<script>': ['woven'] } },
    { contextLenses: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`c${'x'.repeat(i)}`, ['woven']])) },
    null, [], 'woven'
  ];
  for (const b of bad) assert.equal(validatePreferences(b).ok, false, JSON.stringify(b));
});

test('PUT then GET round-trips; updatedAt is stamped by the server; unknown fields are dropped', async () => {
  const db = createD1();
  db.addUser('u1');
  const env = { DB: db };
  assert.deepEqual(await (await handlePreferences(env, session('u1'), get())).json(), { preferences: null });

  const before = new Date().toISOString();
  const r = await handlePreferences(env, session('u1'), put({
    defaultLens: 'gene_keys', houseSystem: 'whole-sign', contextLenses: { self: ['gene_keys', 'tropical'] },
    updatedAt: '1999-01-01T00:00:00.000Z', evil: '<img src=x onerror=alert(1)>'
  }));
  assert.equal(r.status, 200);
  const saved = await r.json();
  assert.equal(saved.ok, true);
  assert.ok(saved.preferences.updatedAt >= before, 'server clock, not the client value');
  assert.equal(saved.preferences.evil, undefined);

  const back = await (await handlePreferences(env, session('u1'), get())).json();
  assert.deepEqual(back.preferences, saved.preferences);

  // Another account sees nothing; the wrapped { preferences } form also works.
  db.addUser('u2');
  assert.equal((await (await handlePreferences(env, session('u2'), get())).json()).preferences, null);
  const wrapped = await handlePreferences(env, session('u2'), put({ preferences: { defaultLens: 'sidereal' } }));
  assert.equal((await wrapped.json()).preferences.defaultLens, 'sidereal');
  assert.equal((await readPreferences(db, 'u1')).defaultLens, 'gene_keys');
});

test('invalid PUT is a 400 with the reason and stores nothing', async () => {
  const db = createD1();
  db.addUser('u1');
  const r = await handlePreferences({ DB: db }, session('u1'), put({ defaultLens: 'tarot' }));
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /defaultLens must be one of: human_design, woven/);
  assert.equal(await readPreferences(db, 'u1'), null);
  const junk = await handlePreferences({ DB: db }, session('u1'), put('{not json'));
  assert.equal(junk.status, 400);
});

test('preferences over 4 KB are refused (413)', async () => {
  const db = createD1();
  db.addUser('u1');
  const big = JSON.stringify({ defaultLens: 'woven', pad: 'x'.repeat(MAX_PREFS_BYTES) });
  const r = await handlePreferences({ DB: db }, session('u1'), put(big));
  assert.equal(r.status, 413);
  assert.equal(await readPreferences(db, 'u1'), null);
});

test('selfLensesFrom: self context, else default lens, else Human Design', () => {
  assert.deepEqual(selfLensesFrom({ defaultLens: 'woven', contextLenses: { self: ['sidereal', 'gene_keys'] } }), ['sidereal', 'gene_keys']);
  assert.deepEqual(selfLensesFrom({ defaultLens: 'tropical', contextLenses: { self: [] } }), ['tropical']);
  assert.deepEqual(selfLensesFrom(null), ['human_design']);
});

test('PUT merges by field: a house-system toggle keeps the saved lenses', async () => {
  const db = createD1();
  db.addUser('u1');
  const env = { DB: db };
  await handlePreferences(env, session('u1'), put({ defaultLens: 'woven', contextLenses: { self: ['woven', 'sidereal'] } }));
  const r = await (await handlePreferences(env, session('u1'), put({ houseSystem: 'placidus' }))).json();
  assert.deepEqual([r.preferences.defaultLens, r.preferences.houseSystem, r.preferences.contextLenses], ['woven', 'placidus', { self: ['woven', 'sidereal'] }]);
  // A field that is sent replaces the saved one whole.
  const cleared = await (await handlePreferences(env, session('u1'), put({ contextLenses: {} }))).json();
  assert.deepEqual(cleared.preferences.contextLenses, {});
  assert.equal(cleared.preferences.defaultLens, 'woven');
});

test('a row saved under the old, looser rules still reads: unknown contexts are dropped, the rest kept', async () => {
  const db = createD1();
  db.addUser('u-old');
  await db.prepare('INSERT INTO user_preferences (user_id, prefs_json, updated_at) VALUES (?1, ?2, ?3)')
    .bind('u-old', JSON.stringify({ defaultLens: 'sidereal', houseSystem: 'placidus', contextLenses: { self: ['woven', 'retired_lens'], work: ['tropical'], connection: ['gene_keys'] } }), '2026-11-01T00:00:00.000Z').run();
  const p = await readPreferences(db, 'u-old');
  assert.deepEqual(p, { defaultLens: 'sidereal', houseSystem: 'placidus', contextLenses: { self: ['woven'], relationships: ['gene_keys'] }, updatedAt: '2026-11-01T00:00:00.000Z' });
  // Incoming PUTs stay strict.
  assert.equal(validatePreferences({ contextLenses: { work: ['tropical'] } }).ok, false);
});
