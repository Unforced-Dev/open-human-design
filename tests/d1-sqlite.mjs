/**
 * A real SQLite database behind the slice of the D1 API the Worker uses
 * (prepare → bind → first / all / run), with every migration applied — so
 * tests run our real SQL (upserts, RETURNING, foreign keys) instead of stubs.
 */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

export function createD1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  }
  const statement = (sql, params) => ({
    bind: (...p) => statement(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { db.prepare(sql).run(...params); return { success: true }; }
  });
  return {
    prepare: (sql) => statement(sql, []),
    sqlite: db,
    addUser(id, plan = null) {
      const now = new Date().toISOString();
      db.prepare('INSERT INTO "user" (id, name, email, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)').run(id, id, `${id}@example.test`, now, now);
      if (plan) db.prepare('INSERT INTO entitlements (user_id, plan, updated_at) VALUES (?, ?, ?)').run(id, plan, now);
    },
    units(userId) {
      return db.prepare('SELECT COALESCE(SUM(units), 0) AS u FROM usage WHERE user_id = ?').get(userId).u;
    }
  };
}
