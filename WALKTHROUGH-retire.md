# Walkthrough: this site is being retired, bring your people

Judge: is the banner clear and calm, and is moving people over easy? Pictures: `walkthrough/retire/` (desktop and phone).

Run both sites, each after `npm run build` and its local D1 migrations:
- here: `npx wrangler dev --local --port 8791 --local-upstream 127.0.0.1:8791`
- open-birth-chart: `npx wrangler dev --local --port 8792 --local-upstream 127.0.0.1:8792`

The button goes to the real openbirthchart.com; locally, change that address to `http://127.0.0.1:8792` and keep the
rest. `tests/retire-e2e.mjs` does this and saves the pictures. Use made-up people.

1. `1-banner`: the chart page. "Open Human Design now says it's being retired, and where it continues."
2. `2-bring`: press Bring your people. "It lists who is saved here. One button takes them over; a file does the same."
3. `3-obc-preview`: Open Birth Chart opens. "You see everyone first. Nothing is saved until you import."
4. `4-obc-people`: press Import. "There they are. Do it twice and nobody is doubled."
