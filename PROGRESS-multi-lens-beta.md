# PROGRESS — multi-lens beta (T-600, branch multi-lens-beta)

Brief: BRIEF-T-600-integrate-and-video.md (not committed). Folds in the notes of T-597
(multi-lens-ui, ffc8c32) and T-598 (multi-lens-mcp-and-guide, 89f1e7e).

## Done
- Merged both branches; prefs tests split into tests/ui-preferences.test.js and
  tests/worker-preferences.test.js. walkthrough/multi-lens/ (11 MB) removed; screenshots
  now live in walkthrough/multi-lens-beta/ and e2e runs write theirs to $TMPDIR.
- natalengine 1.7.0 from `github:Unforced-Dev/natalengine#multi-system-170`.
  **Swap package.json to `"natalengine": "^1.7.0"` once it is published to npm.**
  Install with `npm install --ignore-scripts` (sharp fails on arm64).
- App: real Whole Sign / Placidus houses (Tropical, Woven incl. Earth, planet detail);
  polar fallback said plainly; the 1.6 "Placidus arrives later" note is gone.
- App: Transits tab gets Human Design · Astrology (calculateAstrologyTransits): outer ring
  on the natal wheel, aspects with orb / applying / natal house, ttaspect and tsky details.
- Worker: compute_chart houses (+ houseSystem arg), woven from calculateFullProfile (Earth,
  Design gate, house), get_transits systems ['human_design','tropical'], guide context with
  today's transits and reference text v2; context cap 7,500 chars.
- Preferences: contexts self / timing / relationships / places on both sides; old names
  (connection, team, transits, …) mapped. Signed-in sync via /api/preferences in
  src/lib/sync.js; anonymous makes no calls.
- Ask your chart (Open Beta): src/views/guide.js + src/lib/guide.js, nav item, chart-header
  link, MCP companion card, 429/503 handling, preview-mode note.
- Tablet header: wraps up to 720 px, tighter 721–900 px (six nav items).
- Tests: 218 unit; tests/beta-e2e.mjs 28 and multi-lens-e2e 53 browser checks on wrangler
  dev; guide-e2e (mock) all pass; security-probe 0 open.
- Video: walkthrough/multi-lens-beta/ohd-multi-lens-beta.mp4 (untracked, 5.3 MB).

## Next (owners)
- Aaron: review the video and the branch; give the nod.
- Before deploy (Aaron / Uni): publish natalengine 1.7.0 and swap the ref; remote D1
  migration 0005; deploy haiku-gateway with app `openhd` and `APP_KEY_OPENHD`; set
  `AI_GATEWAY_URL` / `AI_GATEWAY_KEY` secrets on the Worker.

## Open questions
- The Places context is stored but nothing reads it yet (Ask's place picker is per question).
- Transit aspects don't draw lines on the wheel (list + panel only).
- No music under the video; the voice was not checked with Whisper (not installed here).
