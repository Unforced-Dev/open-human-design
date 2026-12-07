# BRIEF T-598: Open Human Design — multi-lens MCP & Open Beta AI Chart Guide backend

## Outcome
Upgrade the Cloudflare Worker backend of `Unforced-Dev/open-human-design` on branch `multi-lens-mcp-and-guide` so that:
1. The hosted OAuth MCP server (`/mcp`) exposes all 5 chart systems (**Human Design, Gene Keys, Tropical Astrology, Sidereal/Vedic Astrology, Astrocartography**) plus cross-lens weaving and user lens preferences, and fixes the October audit MCP sharp edges.
2. Authenticated users can sync their lens preferences across devices and into MCP via `/api/preferences` (D1 migration `0005_preferences.sql`).
3. A new **Open Beta In-App AI Chart Guide** endpoint (`POST /api/guide`) + static grounding reference (`/api/guide-context.txt`) lets visitors ask questions about their multi-system chart right inside the app, powered strictly through the shared **`haiku-gateway`** server-to-server contract (never holding an Anthropic key directly!) with a clean local mock mode for testing.

Aaron approved building out the multi-lens MCP and starting an open beta of the in-app AI guide piloted via our capped Claude gateway (2026-12-06, #open-human-design).

## Context
- Repo: `Unforced-Dev/open-human-design` (at `origin/main`, `0.3.0`, `natalengine@^1.6.1`).
- Note: `node_modules` may need `npm ci` in the fresh worktree before running `npm test`.
- Existing Worker architecture:
  - `worker/index.js`: OAuthProvider (`@cloudflare/workers-oauth-provider`) wrapping `/mcp`, plus `/api/auth/*` (better-auth), `/api/sync`, `/og/card.png`, `/chart.svg`, `/authorize`, `/auth/verify`, security headers (`worker/security.js`).
  - `worker/mcp.js`: Currently implements `compute_chart` (`systems: ['human_design', 'gene_keys', 'astrology']`), `compare_charts`, `get_transits`, `analyze_team`, `get_descriptions`, plus OAuth personal tools `list_people`, `save_person`, `delete_person`.
  - `worker/oauth-ui.js`: Consent screen (currently says "50 calls a month free" while `worker/mcp.js` has `FREE_UNITS_PER_MONTH = 1000` — unify this into one exported constant!).
  - `migrations/0001_better_auth.sql` through `0004_rate_limit.sql`.
  - Existing tests: `tests/mcp.test.js`, `tests/security.test.js`, `tests/security-probe.mjs`, `tests/mcp-connect-e2e.mjs`.

### Exact shared contracts (MUST match `T-597` frontend and `T-599` `haiku-gateway`)
1. **User Lens Preferences (`migrations/0005_preferences.sql` & `/api/preferences`):**
   - Table `user_preferences`:
     ```sql
     CREATE TABLE IF NOT EXISTS "user_preferences" (
       "user_id"    TEXT PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
       "prefs_json" TEXT NOT NULL,
       "updated_at" TEXT NOT NULL
     );
     ```
   - `GET /api/preferences` (session required) → `{ preferences: { defaultLens, houseSystem, contextLenses, updatedAt } | null }`.
   - `PUT /api/preferences` (session required) → validates allowed lens names (`human_design`, `woven`, `gene_keys`, `tropical`, `sidereal`, `astrocartography`), `houseSystem` (`whole-sign` | `placidus`), size cap (≤ 4 KB), stores server-stamped `updated_at`, returns `{ ok: true, preferences }`.
   - When an OAuth MCP user calls `compute_chart` without explicitly passing `systems`, read their saved `user_preferences` (if any) and include their preferred self lenses (falling back to `['human_design']` if none saved).

2. **Multi-Lens Hosted MCP (`worker/mcp.js`):**
   - Upgrade `compute_chart`:
     - `systems` enum: `['human_design', 'gene_keys', 'tropical', 'astrology', 'sidereal', 'vedic', 'astrocartography', 'woven']`. (`astrology` aliases `tropical`; `vedic` aliases `sidereal`.)
     - Return compact, token-efficient JSON for each requested system (including `sidereal`: Lahiri ayanamsa, Rashis, Moon Nakshatra & Pada, current Vimshottari Dasha + upcoming Dashas; `astrocartography`: summary of planetary MC/IC/ASC/DSC lines + optional `location` report if `location: { lat, lon, name? }` is passed; `woven`: cross-lens planetary alignment map).
     - Keep the inline visual bodygraph panel working when `human_design` is included.
   - Add **`get_astrocartography`** tool (public + personal):
     - Inputs: `birth` (or saved person name/id), optional `locations: [{ name?, lat, lon }]` (up to 5 places), optional `orb` (default 2).
     - Computes `calculateAstroCartography` + `getLocationReport` for each requested location, returning structured active lines, parans, and summaries.
   - Upgrade **`compare_charts`**:
     - Accept optional `systems: ['human_design', 'astrology', 'gene_keys']` (default `['human_design']`), delegating to `natalengine`'s `compareAstrology` and `compareGeneKeys` when requested.
   - Add **`get_preferences`** (personal OAuth tool, scope `charts:read`) returning the user's saved lens preferences so their AI knows which systems they prefer in each context.
   - **Audit fixes in `worker/mcp.js` & `worker/oauth-ui.js`:**
     - Strict birth date/time validation (reject impossible calendar dates like `2026-02-30` or malformed times like `"2:30pm"` with a clear, helpful `isError: true` message explaining expected `YYYY-MM-DD` and 24-hour `HH:MM` format instead of silently computing noon/rollover).
     - Meter quota units ONLY on valid computations (do NOT burn a user's monthly quota unit when input validation fails!).
     - Explicitly define every property in `analyze_team`'s `members` item schema.
     - Export one shared `FREE_UNITS_PER_MONTH` constant used by both `worker/mcp.js` and `worker/oauth-ui.js` so consent copy and enforcement can never drift again.

3. **Open Beta AI Chart Guide (`worker/guide.js`, `POST /api/guide`, `GET /api/guide-context.txt`):**
   - **Exact `haiku-gateway` server-to-server contract (matches `T-599`):**
     - Endpoint: `POST ${env.AI_GATEWAY_URL}/v1/chat`
     - Headers: `Authorization: Bearer ${env.AI_GATEWAY_KEY}`, `Content-Type: application/json` (NO `Origin` header — server-to-server!)
     - Request body:
       ```json
       {
         "app": "openhd",
         "client": "<opaque stable id: user:<id> or anon:<sha256(ip+ua)> >",
         "tier": "anon" | "beta" | "supporter",
         "messages": [
           { "role": "user", "content": "<[CHART CONTEXT]\\n...\\n\\n[QUESTION]\\n...>" },
           ...
         ]
       }
       ```
     - Expected gateway success response: `{ ok: true, answer: string, cached?: boolean, usage?: {...}, remaining?: { hour, day } }`.
     - Expected gateway 429 response: `{ ok: false, error: "resting" | "rate_limited", message: string, retry_after_s?: number }`.
   - **Route `GET /api/guide-context.txt`:**
     - Returns clean plain-text grounding reference (`text/plain; charset=utf-8`, `Cache-Control: public, max-age=3600`, under ~12 KB) covering cross-system translation principles (Human Design types/strategies/authorities/centers, Gene Keys Shadow→Gift→Siddhi spectrum, Tropical & Sidereal/Vedic frameworks, Astrocartography MC/IC/ASC/DSC meanings, honest epistemic framing — never invent placements not present in `[CHART CONTEXT]`, never give medical/legal/financial advice, remind users that AI can be wrong).
   - **Route `POST /api/guide`:**
     - Same origin/CORS rules as `/api/*` (`worker/index.js`), rate-limited cleanly.
     - Request JSON:
       ```json
       {
         "birth": { "birthDate": "YYYY-MM-DD", "birthTime": "HH:MM", "timeUnknown": false, "timezone": -7, "lat": 40.0, "lon": -105.2, "name": "Optional" },
         "compareBirth": { "...optional second person..." },
         "lenses": ["human_design", "gene_keys", "tropical", "sidereal", "astrocartography"],
         "houseSystem": "whole-sign",
         "location": { "name": "Optional city", "lat": 40.0, "lon": -105.2 },
         "messages": [ { "role": "user" | "assistant", "content": "..." } ]
       }
       ```
     - Strict input validation: validate `birth` (and optional `compareBirth`), cap `messages` at 10 turns, cap each user turn at 1,500 chars and assistant turns at 4,000 chars, reject empty messages or invalid roles.
     - **Deterministic chart context builder (`buildGuideChartContext`):** computes the exact placements on the Worker with `natalengine` across the requested `lenses` (plus comparison & location report if supplied) and formats a compact, structured `[CHART CONTEXT]` block (< 6,000 chars) prepended to the first user message sent to `haiku-gateway`. Never trust client-supplied chart interpretations — always compute from birth data server-side!
     - **Tier resolution:** if signed-in session exists → check `entitlements.plan === 'supporter'` → `'supporter'`, else `'beta'` (Open Beta!). If anonymous → `'anon'`.
     - **Local / preview mock mode:** if `env.AI_GUIDE_MODE === 'mock'` OR `!env.AI_GATEWAY_URL || !env.AI_GATEWAY_KEY`, return a deterministic, genuinely helpful mock response summarizing the real computed chart context (marked `mode: "mock"`) when `env.AI_GUIDE_MODE === 'mock'`, or return a clean `503 { ok: false, error: "not_configured", message: "The Open Beta AI guide isn't connected on this server yet. You can still connect your own Claude or ChatGPT via MCP." }` in production when unconfigured! (Explicitly separate `mock` mode from unconfigured prod so prod never silently serves mock text!)
     - Return `{ ok: true, answer, mode: "live" | "mock", tier, lenses, remaining?, disclaimer: "AI can be wrong — check placements against your chart." }`.

## Boundaries
- Touches: `worker/`, `migrations/`, `tests/mcp*.js`, `tests/security*.js`, `tests/guide*.test.js`, `tests/preferences*.test.js`.
- Do NOT modify frontend files under `src/` or `index.html` (sibling worker `T-597` owns `src/` and `index.html`).
- Work ONLY on a new branch `multi-lens-mcp-and-guide` in your worktree. Do not push to `main`.
- Deploy authority: Nothing is deployed or goes live. No Cloudflare deploy, no D1 remote migrations, no secrets created or printed, no push to `main`.
- Security: preserve all PR #14 hardening (S256 PKCE, scope enforcement on every personal MCP tool, CSP/HSTS headers, `cf-connecting-ip` rate limits, zero Anthropic keys in this repo).
- Docker is shared production: do not touch Docker. Do not restart the Hermes gateway, `parachute-hub`, or the Buzz relay.
- Do not write to Buzz or the Parachute vault, and never print or commit secrets.
- Round cap: cap review/fix rounds on the same surface at 3.

## Recovery
Keep `PROGRESS.md` in the worktree (done, next, open questions) and commit after each logical unit of work. On restart, read `PROGRESS.md` and `git log` before resuming.

## Acceptance
- `npm ci` (if needed) and all unit tests pass (`npm test`), including existing `tests/mcp.test.js` and `tests/security.test.js` with zero regressions.
- Add thorough tests covering:
  1. Multi-lens `compute_chart` (`human_design`, `gene_keys`, `tropical`/`astrology`, `sidereal`/`vedic`, `astrocartography`, `woven`),
  2. `get_astrocartography` with and without location reports,
  3. Multi-lens `compare_charts`,
  4. MCP validation errors (impossible date `2026-02-30`, `"2:30pm"`) returning `isError: true` WITHOUT incrementing usage quota,
  5. Shared `FREE_UNITS_PER_MONTH` constant matching consent screen text,
  6. `/api/preferences` auth + validation + round-trip + MCP fallback to saved preferences,
  7. `/api/guide` + `/api/guide-context.txt`: deterministic chart context computation, server-to-server `haiku-gateway` request shape (verified with mocked `fetch`), tier mapping (`anon`/`beta`/`supporter`), 429 `resting`/`rate_limited` passthrough, mock mode vs unconfigured 503, input validation & prompt-injection/XSS safety.
- Include a brief **Ripples** section noting what Wave 2 (`T-600`) needs to wire the frontend Guide UI, upgrade to `natalengine` 1.7.0 houses/transits, and provision secrets before a future Cloudflare deploy.

## Return
End with the standard AGENTS.md report in plain words:
- **status:** completed / blocked / failed
- **summary:** what changed across MCP, preferences, and `/api/guide`
- **artifacts:** branch name, commits, files changed
- **checks:** exact commands run and pass/fail counts
- **ripples & open:** integration & deploy checklist for Wave 2, any caveats, and next action with owner.
