-- Lens preferences per account (default lens, lenses per context, house
-- system), synced across devices and read by the MCP connector when an AI
-- calls compute_chart without naming systems. One JSON row per user,
-- validated and capped at 4 KB by worker/preferences.js. Additive.

CREATE TABLE IF NOT EXISTS "user_preferences" (
  "user_id"    TEXT PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "prefs_json" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL
);
