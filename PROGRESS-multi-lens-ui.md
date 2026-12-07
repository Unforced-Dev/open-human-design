# PROGRESS — multi-lens UI (T-597, branch multi-lens-ui)

Brief: BRIEF-T-597-multi-lens-ui.md (not committed).

## Done
- Lens bar + Lenses popover on the chart screen; five lens views in src/views/lenses/.
- lib/preferences.js (`ohd-lens-prefs-v1`, contract shape, onPreferencesChange sync seam).
- lib/lenses.js (per-chart cached astrology / vedic / astrocartography, Woven rows, houses adapter).
- lib/lens-details.js (detail kinds for lenses and Connection lenses), lib/worldmap.js (Natural Earth 110m).
- `&lens=` on share links; links without it open Human Design.
- Connection: Human Design · Astrology Synastry · Gene Keys.
- main.js: registerView() registry (the slot for Wave 2's guide view).
- Tests: preferences, lenses, lens-xss, share additions; multi-lens-e2e.mjs; layout.mjs lens states.
- Two review rounds, findings fixed (commits 30f81c9, and the one after).

## Next
- Nothing left in the brief. Not pushed, no PR (brief: work on the branch only).

## Open questions
- Timing and Places context lenses are stored but nothing reads them yet (popover says "Kept for…").
- Placidus shows a note and Whole Sign until natalengine 1.7 sends houses.
- README / docs/RESEARCH.md not updated (outside the brief's touch list).
