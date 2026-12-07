# PROGRESS — T-598 multi-lens MCP + Open Beta AI guide (branch multi-lens-mcp-and-guide)

Brief: BRIEF-T-598-mcp-and-guide.md. Frontend is T-597 (src/, index.html); gateway is T-599.

## Done
- worker/lenses.js: lens names + aliases, strict birth checks, tropical / sidereal /
  astrocartography / woven serializers, connection serializers.
- worker/mcp.js: compute_chart in 6 lenses (+ location), get_astrocartography,
  compare_charts systems, get_preferences, analyze_team schema spelled out, strict
  date/time, quota charged only on success. worker/limits.js shared with the consent page.
- worker/preferences.js + migrations/0005_preferences.sql + /api/preferences.
- worker/guide.js + /api/guide + /api/guide-context.txt (mock / live / unconfigured).
- Tests: tests/{mcp,guide,preferences}.test.js on real SQLite (tests/d1-sqlite.mjs);
  tests/guide-e2e.mjs against wrangler dev in all three modes; security-probe still 0 open.
- Docs: PLATFORM.md (tools, quota, guide section), README, CLAUDE.md, GROWTH.md.

- Review: round 1 /code-review high (10 findings), rounds 2–3 fresh Claude reviewers (mts
  rereview refused to start in this sandbox); all findings fixed. Round cap reached.
- WALKTHROUGH-multi-lens.md + walkthrough/multi-lens/.

## Next
- Wave 2 (T-600): wire the Guide UI and preferences in the app, natalengine 1.7 houses,
  secrets before any deploy. Not deployed, not pushed to main.

## Open questions
- contextLenses keys are free-form (`self`, `connection`, `team`, …): confirm with T-597.
- The gateway must load /api/guide-context.txt as the openhd system prompt (T-599).
