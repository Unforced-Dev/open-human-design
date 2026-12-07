/**
 * Lens preferences — one small JSON document per account.
 *
 *   GET /api/preferences (session) → { preferences: Preferences | null }
 *   PUT /api/preferences (session) { ...Preferences } or { preferences }
 *     → { ok: true, preferences }  (server-stamped updatedAt)
 *
 *   Preferences = {
 *     defaultLens:   'human_design' | 'woven' | 'gene_keys' | 'tropical' | 'sidereal' | 'astrocartography',
 *     houseSystem:   'whole-sign' | 'placidus',
 *     contextLenses: { self?, timing?, relationships?, places?: Lens[] },
 *     updatedAt:     ISO string (set by the server)
 *   }
 *
 * PUT merges by field: a field left out keeps its saved value (so a house-
 * system toggle can't wipe the context lenses); a field sent replaces the
 * saved one whole. Unknown fields are dropped, not stored. The MCP connector reads the same
 * row (compute_chart without systems → contextLenses.self, see
 * selfLensesFrom) and exposes it through get_preferences.
 */

import { PREF_LENSES, HOUSE_SYSTEMS } from './lenses.js';

export const MAX_PREFS_BYTES = 4096;

/** The four contexts the app and the connector share (src/lib/preferences.js). */
export const CONTEXTS = ['self', 'timing', 'relationships', 'places'];
/** Older or looser names, read as their context. The canonical name wins when both are sent. */
export const CONTEXT_ALIASES = {
  me: 'self', natal: 'self', chart: 'self',
  transits: 'timing', timeline: 'timing',
  connection: 'relationships', compare: 'relationships', synastry: 'relationships', team: 'relationships',
  place: 'places', location: 'places', travel: 'places'
};
const contextOf = (k) => (CONTEXTS.includes(k) ? k : CONTEXT_ALIASES[k] || null);

/**
 * Validate and normalise a preferences document.
 * @returns {{ ok: true, value } | { ok: false, error: string }}
 */
export function validatePreferences(input, { lenient = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'preferences must be a JSON object' };
  const lensList = PREF_LENSES.join(', ');

  const defaultLens = input.defaultLens ?? 'human_design';
  if (!PREF_LENSES.includes(defaultLens)) return { ok: false, error: `defaultLens must be one of: ${lensList}` };

  const houseSystem = input.houseSystem ?? 'whole-sign';
  if (!HOUSE_SYSTEMS.includes(houseSystem)) return { ok: false, error: `houseSystem must be one of: ${HOUSE_SYSTEMS.join(', ')}` };

  const ctxIn = input.contextLenses ?? {};
  if (!ctxIn || typeof ctxIn !== 'object' || Array.isArray(ctxIn)) return { ok: false, error: 'contextLenses must be an object of context → list of lenses' };
  // Canonical names first, so `relationships` beats a legacy `connection` sent alongside it.
  const keys = Object.keys(ctxIn).sort((a, b) => Number(!CONTEXTS.includes(a)) - Number(!CONTEXTS.includes(b)));
  const contextLenses = {};
  for (const k of keys) {
    const ctx = contextOf(k);
    if (!ctx && lenient) continue; // a row saved under older, looser rules keeps its other fields
    if (!ctx) return { ok: false, error: `contextLenses: "${k.slice(0, 30)}" is not a context. Use any of: ${CONTEXTS.join(', ')}` };
    if (ctx in contextLenses) continue;
    const list = ctxIn[k];
    if (lenient) {
      if (!Array.isArray(list)) continue;
      const kept = [...new Set(list.filter(l => PREF_LENSES.includes(l)))];
      if (kept.length) contextLenses[ctx] = kept;
      continue;
    }
    if (!Array.isArray(list) || list.length > PREF_LENSES.length) return { ok: false, error: `contextLenses.${k} must be a list of up to ${PREF_LENSES.length} lenses` };
    const lenses = [];
    for (const l of list) {
      if (!PREF_LENSES.includes(l)) return { ok: false, error: `contextLenses.${k}: "${String(l).slice(0, 30)}" is not a lens. Use any of: ${lensList}` };
      if (!lenses.includes(l)) lenses.push(l);
    }
    contextLenses[ctx] = lenses;
  }
  return { ok: true, value: { defaultLens, houseSystem, contextLenses } };
}

/** Lenses compute_chart uses for the person themselves when none are named. */
export function selfLensesFrom(prefs) {
  const self = prefs?.contextLenses?.self;
  if (Array.isArray(self) && self.length) return self;
  if (prefs?.defaultLens) return [prefs.defaultLens];
  return ['human_design'];
}

export async function readPreferences(db, userId) {
  const row = await db.prepare('SELECT prefs_json, updated_at FROM user_preferences WHERE user_id = ?1').bind(userId).first();
  if (!row) return null;
  let stored;
  try { stored = JSON.parse(row.prefs_json); } catch { return null; }
  const v = validatePreferences(stored, { lenient: true });
  return v.ok ? { ...v.value, updatedAt: row.updated_at } : null;
}

export async function handlePreferences(env, session, request) {
  const userId = session.user.id;
  if (request.method === 'GET') {
    return Response.json({ preferences: await readPreferences(env.DB, userId) });
  }

  // PUT
  if (Number(request.headers.get('content-length') || 0) > MAX_PREFS_BYTES) {
    return Response.json({ ok: false, error: `preferences are capped at ${MAX_PREFS_BYTES} bytes` }, { status: 413 });
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_PREFS_BYTES) {
    return Response.json({ ok: false, error: `preferences are capped at ${MAX_PREFS_BYTES} bytes` }, { status: 413 });
  }
  let body;
  try { body = JSON.parse(text); } catch { body = null; }
  const doc = body && typeof body === 'object' && !Array.isArray(body) && body.preferences && typeof body.preferences === 'object'
    ? body.preferences
    : body;
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return Response.json({ ok: false, error: 'preferences must be a JSON object' }, { status: 400 });
  const saved = await readPreferences(env.DB, userId);
  const merged = { ...(saved || {}) };
  for (const k of ['defaultLens', 'houseSystem', 'contextLenses']) if (k in doc) merged[k] = doc[k];
  const v = validatePreferences(merged);
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 400 });

  const now = new Date().toISOString();
  await env.DB.prepare(`
    INSERT INTO user_preferences (user_id, prefs_json, updated_at) VALUES (?1, ?2, ?3)
    ON CONFLICT (user_id) DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = excluded.updated_at
  `).bind(userId, JSON.stringify(v.value), now).run();
  return Response.json({ ok: true, preferences: { ...v.value, updatedAt: now } });
}
