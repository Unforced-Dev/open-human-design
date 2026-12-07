import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  PREFS_KEY, DEFAULT_PREFERENCES, LENS_IDS, getPreferences, savePreferences,
  onPreferencesChange, reloadPreferences, normalizePreferences, lensForContext
} from '../src/lib/preferences.js';

// A real-enough localStorage: a Map behind the Storage methods the module uses.
function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    raw: m
  };
}

beforeEach(() => {
  globalThis.localStorage = memoryStorage();
  reloadPreferences();
});

test('defaults match the shared contract with the backend branch', () => {
  const p = getPreferences();
  assert.equal(p.defaultLens, 'human_design');
  assert.equal(p.houseSystem, 'whole-sign');
  assert.deepEqual(p.contextLenses, {
    self: ['human_design', 'gene_keys'],
    timing: ['human_design', 'tropical'],
    relationships: ['human_design', 'tropical'],
    places: ['astrocartography']
  });
  assert.deepEqual(LENS_IDS, ['human_design', 'woven', 'gene_keys', 'tropical', 'sidereal', 'astrocartography']);
  assert.equal(PREFS_KEY, 'ohd-lens-prefs-v1');
});

test('saving persists under ohd-lens-prefs-v1 with an ISO updatedAt, and survives a reload', () => {
  savePreferences({ defaultLens: 'woven', houseSystem: 'placidus' });
  const stored = JSON.parse(globalThis.localStorage.getItem(PREFS_KEY));
  assert.equal(stored.defaultLens, 'woven');
  assert.equal(stored.houseSystem, 'placidus');
  assert.ok(!Number.isNaN(Date.parse(stored.updatedAt)));
  assert.deepEqual(Object.keys(stored).sort(), ['contextLenses', 'defaultLens', 'houseSystem', 'updatedAt']);
  reloadPreferences(); // as a new page load would
  assert.equal(getPreferences().defaultLens, 'woven');
  assert.equal(getPreferences().houseSystem, 'placidus');
});

test('a context change merges: the other contexts keep their lenses', () => {
  savePreferences({ contextLenses: { self: ['woven', 'sidereal'] } });
  const p = getPreferences();
  assert.deepEqual(p.contextLenses.self, ['woven', 'sidereal']);
  assert.deepEqual(p.contextLenses.places, ['astrocartography']);
  assert.deepEqual(p.contextLenses.timing, DEFAULT_PREFERENCES.contextLenses.timing);
});

test('invalid values are dropped, not stored', () => {
  savePreferences({
    defaultLens: 'tarot',
    houseSystem: 'koch',
    contextLenses: { self: ['gene_keys', 'tarot', 'gene_keys', 7], timing: [], places: 'astrocartography' }
  });
  const p = getPreferences();
  assert.equal(p.defaultLens, 'human_design');
  assert.equal(p.houseSystem, 'whole-sign');
  assert.deepEqual(p.contextLenses.self, ['gene_keys']);          // unknown and duplicate gone
  assert.deepEqual(p.contextLenses.timing, ['human_design', 'tropical']); // empty → default
  assert.deepEqual(p.contextLenses.places, ['astrocartography']); // not a list → default
});

test('corrupt or foreign storage falls back to defaults without throwing', () => {
  globalThis.localStorage.setItem(PREFS_KEY, '{not json');
  reloadPreferences();
  assert.equal(getPreferences().defaultLens, 'human_design');
  assert.deepEqual(normalizePreferences(null).contextLenses.places, ['astrocartography']);
  assert.equal(normalizePreferences({ updatedAt: 'yesterday' }).updatedAt, null);
});

test('blocked storage (private mode) still works in memory', () => {
  globalThis.localStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceeded'); }
  };
  reloadPreferences();
  const saved = savePreferences({ defaultLens: 'sidereal' });
  assert.equal(saved.defaultLens, 'sidereal');
  assert.equal(getPreferences().defaultLens, 'sidereal');
});

test('listeners hear local and remote changes with their source; unsubscribe stops them', () => {
  const heard = [];
  const off = onPreferencesChange((p, meta) => heard.push([p.defaultLens, meta.source, p.updatedAt]));
  savePreferences({ defaultLens: 'tropical' });
  // A sync layer applying the server copy keeps the server's timestamp.
  savePreferences({ defaultLens: 'gene_keys' }, { source: 'remote', updatedAt: '2026-12-06T00:00:00.000Z' });
  off();
  savePreferences({ defaultLens: 'woven' });
  assert.equal(heard.length, 2);
  assert.equal(heard[0][1], 'local');
  assert.deepEqual(heard[1], ['gene_keys', 'remote', '2026-12-06T00:00:00.000Z']);
});

test('callers get copies: mutating a result does not change the stored preferences', () => {
  const p = getPreferences();
  p.contextLenses.self.push('sidereal');
  p.defaultLens = 'woven';
  assert.deepEqual(getPreferences().contextLenses.self, ['human_design', 'gene_keys']);
  assert.equal(getPreferences().defaultLens, 'human_design');
});

test('lensForContext picks the first preferred lens a surface supports', () => {
  assert.equal(lensForContext('relationships', ['tropical', 'gene_keys'], 'x'), 'tropical');
  savePreferences({ contextLenses: { relationships: ['woven', 'gene_keys'] } });
  assert.equal(lensForContext('relationships', ['human_design', 'tropical', 'gene_keys'], 'x'), 'gene_keys');
  assert.equal(lensForContext('places', ['human_design'], 'fallback'), 'fallback');
});
