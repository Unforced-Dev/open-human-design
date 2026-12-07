/**
 * Lens preferences — which lens opens first, which lenses each context
 * weaves, and the house system for Tropical charts.
 *
 * Stored on the device under `ohd-lens-prefs-v1` (shape shared with the
 * backend branch, T-598, which syncs it through /api/preferences):
 *
 *   {
 *     defaultLens: 'human_design',
 *     houseSystem: 'whole-sign' | 'placidus',
 *     contextLenses: { self: [...], timing: [...], relationships: [...], places: [...] },
 *     updatedAt: ISO string
 *   }
 *
 * Sync (src/lib/sync.js, signed-in only) calls savePreferences(remote,
 * { source: 'remote', updatedAt }) for what it pulls, and listens with
 * onPreferencesChange((prefs, { source }) => …) to push local changes
 * (source 'local'). The UI never needs to know whether sync exists.
 */

export const PREFS_KEY = 'ohd-lens-prefs-v1';

export const LENS_IDS = ['human_design', 'woven', 'gene_keys', 'tropical', 'sidereal', 'astrocartography'];

export const LENS_LABELS = {
  human_design: 'Human Design',
  woven: 'Woven',
  gene_keys: 'Gene Keys',
  tropical: 'Tropical',
  sidereal: 'Sidereal',
  astrocartography: 'Astrocartography'
};

export const HOUSE_SYSTEMS = ['whole-sign', 'placidus'];
export const HOUSE_LABELS = { 'whole-sign': 'Whole Sign', placidus: 'Placidus' };

export const CONTEXTS = ['self', 'timing', 'relationships', 'places'];
export const CONTEXT_LABELS = { self: 'Self', timing: 'Timing', relationships: 'Relationships', places: 'Places' };
/** Older context names (same table as worker/preferences.js); the canonical name wins. */
export const CONTEXT_ALIASES = {
  me: 'self', natal: 'self', chart: 'self',
  transits: 'timing', timeline: 'timing',
  connection: 'relationships', compare: 'relationships', synastry: 'relationships', team: 'relationships',
  place: 'places', location: 'places', travel: 'places'
};

export const DEFAULT_PREFERENCES = Object.freeze({
  defaultLens: 'human_design',
  houseSystem: 'whole-sign',
  contextLenses: Object.freeze({
    self: Object.freeze(['human_design', 'gene_keys']),
    timing: Object.freeze(['human_design', 'tropical']),
    relationships: Object.freeze(['human_design', 'tropical']),
    places: Object.freeze(['astrocartography'])
  }),
  updatedAt: null
});

export const isLens = (v) => LENS_IDS.includes(v);

function cleanList(list, fallback) {
  if (!Array.isArray(list)) return [...fallback];
  const out = [...new Set(list.filter(isLens))];
  return out.length ? out : [...fallback];
}

/** Any stored or remote value → a valid preferences object (never throws). */
export function normalizePreferences(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const ctx = src.contextLenses && typeof src.contextLenses === 'object' ? src.contextLenses : {};
  const contextLenses = {};
  for (const c of CONTEXTS) {
    const alias = Object.keys(CONTEXT_ALIASES).find(a => CONTEXT_ALIASES[a] === c && Array.isArray(ctx[a]));
    contextLenses[c] = cleanList(Array.isArray(ctx[c]) ? ctx[c] : alias ? ctx[alias] : undefined, DEFAULT_PREFERENCES.contextLenses[c]);
  }
  const ts = typeof src.updatedAt === 'string' && !Number.isNaN(Date.parse(src.updatedAt)) ? src.updatedAt : null;
  return {
    defaultLens: isLens(src.defaultLens) ? src.defaultLens : DEFAULT_PREFERENCES.defaultLens,
    houseSystem: HOUSE_SYSTEMS.includes(src.houseSystem) ? src.houseSystem : DEFAULT_PREFERENCES.houseSystem,
    contextLenses,
    updatedAt: ts
  };
}

function storage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

let cache = null;
const listeners = new Set();

/** The current preferences (defaults when nothing is stored or storage is blocked). */
export function getPreferences() {
  if (!cache) {
    let raw = null;
    try { raw = JSON.parse(storage()?.getItem(PREFS_KEY) || 'null'); } catch { raw = null; }
    cache = normalizePreferences(raw);
  }
  return structuredClone(cache);
}

/**
 * Merge a partial change, validate, persist, notify. `contextLenses` merges
 * per context ({ self: [...] } leaves the other contexts alone).
 * Returns the saved preferences.
 */
export function savePreferences(partial = {}, { source = 'local', updatedAt = null, quiet = false } = {}) {
  const base = getPreferences();
  const merged = {
    ...base,
    ...partial,
    contextLenses: { ...base.contextLenses, ...(partial.contextLenses || {}) }
  };
  const next = normalizePreferences(merged);
  next.updatedAt = updatedAt && !Number.isNaN(Date.parse(updatedAt)) ? updatedAt : new Date().toISOString();
  cache = next;
  try { storage()?.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* private mode: keep in memory */ }
  if (quiet) return structuredClone(next); // bookkeeping only (sync adopting the server's timestamp)
  for (const cb of listeners) {
    try { cb(structuredClone(next), { source }); } catch (err) { console.warn('preferences listener failed', err); }
  }
  return structuredClone(next);
}

/** Subscribe to changes; returns an unsubscribe function. */
export function onPreferencesChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Forget the in-memory copy (tests; or after another tab wrote storage). */
export function reloadPreferences() { cache = null; }

/** The first lens of `context` that `allowed` supports, else `fallback`. */
export function lensForContext(context, allowed, fallback) {
  const list = getPreferences().contextLenses[context] || [];
  return list.find(l => allowed.includes(l)) || fallback;
}
