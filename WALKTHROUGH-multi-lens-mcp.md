# Walkthrough — multi-lens MCP and the Open Beta AI guide (T-598)

What's judged: the AI connector now answers in five chart systems and respects saved lens
preferences. The guide endpoint answers from a chart the server computed itself and never
holds a model key. No app UI changes in this branch (Wave 2 / T-600 wires the Guide UI).

## Run it

```bash
npm ci --ignore-scripts && npm run build
npx wrangler d1 migrations apply open-human-design --local     # adds 0005_preferences
echo "BETTER_AUTH_SECRET=$(openssl rand -hex 24)" > .dev.vars
npx wrangler dev --port 8797 --var AI_GUIDE_MODE:mock > /tmp/wr.log &
node tests/guide-e2e.mjs http://127.0.0.1:8797 /tmp/wr.log mock   # 26 checks
```

## Steps

1. **Consent page** (`walkthrough/multi-lens/01-consent.png`). "Before you connect your AI, the
   page says what it can do, including 1,000 charts a month free. That number comes from the
   same constant the meter enforces, so they can't disagree again."
2. **One chart, every lens** (`02-woven-sidereal.json`, from `compute_chart` with
   `systems: ["woven", "sidereal"]`). "Each planet is shown in Human Design, the tropical and
   sidereal zodiacs, and the Gene Keys. The sidereal lens adds the Moon's nakshatra and the
   current dasha."
3. **Panel still shows** (`03-panel.png`). "When Human Design is in the answer, the bodygraph
   still appears in the chat panel. For astrology-only answers the panel shows a one-line note."
4. **Preferences follow you.** In the e2e run, a signed-in user saves `self: [sidereal,
   gene_keys]`. Their AI then calls `compute_chart` with no systems and gets exactly those.
5. **The guide.** `curl -s localhost:8797/api/guide -H 'content-type: application/json' -d
   '{"birth":{"birthDate":"1990-06-15","birthTime":"14:30","timezone":-6,"lat":40,"lon":-105.3},
   "lenses":["human_design","sidereal"],"messages":[{"role":"user","content":"What stands out?"}]}'`
   "In mock mode the guide answers from the computed chart. Live, the same request goes to the
   shared gateway. A server with no gateway configured says so plainly instead of answering."
