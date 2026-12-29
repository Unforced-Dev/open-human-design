# Retirement banner and "Bring your people" (T-1553)

Two branches named `mts/t-1553-djf03sjb`: here, and in Unforced-Dev/open-birth-chart.

## Done
- Banner on every page: the app, the server-rendered pages (`worker/seo.js`, new edge-cache key) and the AI
  sign-in/consent pages (`worker/oauth-ui.js`). The phone timeline takes the whole screen, so it hides the banner
  along with the header.
- "Bring your people" (`src/lib/retire.js`, `src/lib/migrate.js`): a link with the people after `#`, or a file. Both
  are Open Birth Chart's own import format, so today's openbirthchart.com already reads the file.
- Open Birth Chart: `/people#import=…` opens its import preview with those people; duplicates are left out.
- Checks: `tests/migrate.test.js`, and `tests/retire-e2e.mjs` across both sites (`OBC_URL=…`).

## Order
1. Deploy Open Birth Chart. 2. Then merge and deploy this one: merging to main publishes the GitHub Pages mirror by
itself, and until Open Birth Chart is out the link only opens its People page.
3. The redirect of openhumandesign.com comes last: after it, nobody can reach what this site saved in their browser.
