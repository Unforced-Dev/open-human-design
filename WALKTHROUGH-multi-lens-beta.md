# Walkthrough — multi-lens beta (T-600)

What's judged: one build with six lenses on the chart, real Whole Sign and Placidus houses
(natalengine 1.7.0), an Astrology lens on Transits, and **Ask your chart (Open Beta)** next to
a free "connect your own AI" path. Look at whether it reads as one calm system, and whether
the Ask page is something you'd put in front of people.

Video (118 s, narrated by uni-voice): `walkthrough/multi-lens-beta/ohd-multi-lens-beta.mp4`
(not committed: 5.3 MB). Screenshots below are from the real build on `wrangler dev`.

## Run it

```bash
npm install --ignore-scripts && npm run build
npx wrangler d1 migrations apply open-human-design --local     # 0005_preferences
echo "BETTER_AUTH_SECRET=$(openssl rand -hex 24)" > .dev.vars
npx wrangler dev --port 8797 --var AI_GUIDE_MODE:mock > $TMPDIR/wr.log &
# open http://127.0.0.1:8797/?d=1990-06-15&t=14:30&tz=-6&n=Ada&place=Denver&lat=39.7392&lon=-104.9847
node tests/beta-e2e.mjs http://127.0.0.1:8797 $TMPDIR/wr.log      # 28 browser checks
E2E_URL=http://127.0.0.1:8797 node tests/multi-lens-e2e.mjs      # 53 browser checks
```

## Steps

1. **Woven** (`03-woven.png`). "Each planet across the lenses. Rows now carry their house, and
   Earth sits opposite the Sun, in the opposite house."
2. **Tropical with Placidus** (`05-tropical.png`). "The wheel's houses come from the engine now.
   Switch Whole Sign and Placidus and the house column changes. Near the poles Placidus can't
   be drawn, and the page says so."
3. **Transits, Astrology lens** (`08-transits.png`, `09-transit-detail.png`,
   `phone-dark-transits.png`). "Today's sky is a teal ring around the birth chart, with the
   tightest aspects beside it. Each opens the panel: orb, building or easing, the house it
   crosses." The Timing preference picks which lens the tab opens in.
4. **Ask your chart** (`11-ask-start.png`, `12-ask-answer.png`, `dark-ask-answer.png`). "Four
   starter questions from your real chart. The app works out the chart; the AI only explains
   it. Answers are escaped plain text, the disclaimer sits under each, and preview mode says
   so." Reached from the **Ask** nav item or **Ask about this chart →** in the chart header,
   which opens on the lens you were looking at.
5. **On a phone** (`14-phone.png`). "The same calm page in your hand."
6. **Connect your own AI** (`mcp-consent.png`, `mcp-panel.png`, from T-598). "The card under
   Ask opens the Sync and connect panel; the connector answers in all six lenses, houses and
   astrology transits included."

## Narration (as voiced)

The script is `scenes.json` in the render folder; each line was said once by uni-voice and the
picture held for its length (stills, 0.25 s paper-coloured fades, no music). Loudness −16 LUFS.
Nobody has listened to it yet: the voice check (Whisper) isn't installed on this box.
