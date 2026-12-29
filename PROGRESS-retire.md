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

## Fix pass, 12-29 (review by Codex)
- N1, `d765277`: the dialog reads the account's whole list instead of trusting a sync, and saves nothing. Accounts
  with more than 50 people now go over whole.
- N2, `a7277fd`: no link or file until the account has answered (each request gives up after 15 s). A failed sign-in check counts as "not
  checked", not as signed out (`b86b72e`, and the commit after it).
- N3, `0191767`: one empty saved entry hid everyone and the next save replaced them all. It is removed at start.
- Found on the way, same commit: sync dropped UTC offsets typed by hand, and pushed one account's people into the
  next account signed in here.
- Checks: `tests/retire-account-e2e.mjs` (real Worker, real sign-in links, two accounts in one browser).
- Not fixed, older: an edit made while a sync is running can be undone by its answer (`src/lib/sync.js`).
- `e2e:layout` now and then catches the side panel mid-slide (gate-detail, 1280px); so does `main`.

## Fix round 2, 12-29 (review by Neon, four findings)
- N1: a saved person without a date no longer beats a dated one (`src/lib/migrate.js`).
- N2: someone deleted in the account since their last edit here is left out of the link and file (`src/lib/sync.js`,
  `src/lib/migrate.js`).
- N3: "Sign in" in the dialog always opens a working form, also when the session ended in another tab (`src/main.js`).
- N4: the sign-in tests check the address, the email file and the link before using them
  (`tests/helpers/local-worker.mjs`, shared by all three).
- That review had 6 of the 14 changed files withheld, and doesn't name them.

## Order
1. Deploy Open Birth Chart. 2. Then merge and deploy this one: merging to main publishes the GitHub Pages mirror by
itself, and until Open Birth Chart is out the link only opens its People page.
3. The redirect of openhumandesign.com comes last: after it, nobody can reach what this site saved in their browser.
