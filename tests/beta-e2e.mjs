#!/usr/bin/env node
/**
 * Multi-lens beta — browser test against a LOCAL `wrangler dev` serving the
 * built app, the real /api/guide (mock mode) and /api/preferences on local D1.
 * Drives what T-600 added, the way a person would:
 *
 *   - Tropical: Whole Sign and Placidus houses from natalengine 1.7 really differ
 *   - Transits: the Astrology lens (outer ring, aspects, detail panel)
 *   - Ask your chart: starters, a real (mock) answer, escaping, disclaimer,
 *     preview note, the MCP card, the burst limit (429) and, with a second
 *     unconfigured Worker, the 503
 *   - Lens preferences sync: a signed-in change is PUT to the account, and a
 *     fresh device picks the account's preferences up; anonymous makes no calls
 *
 * at desktop (1280×800), tablet (800×1280) and phone (390×844), light and dark,
 * failing on any console error, page error or sideways overflow.
 *
 *   npm run build
 *   npx wrangler d1 migrations apply open-human-design --local
 *   npx wrangler dev --port 8797 --var AI_GUIDE_MODE:mock > $TMPDIR/wr.log      # .dev.vars: BETTER_AUTH_SECRET
 *   npx wrangler dev --port 8796 > $TMPDIR/wr-off.log                         # optional: unconfigured guide
 *   node tests/beta-e2e.mjs http://127.0.0.1:8797 $TMPDIR/wr.log [http://127.0.0.1:8796]
 *
 * Screenshots of every size and theme go to SHOT_DIR (default $TMPDIR/ohd-beta-shots;
 * SHOTS=0 skips them); copy the few the walkthrough needs into walkthrough/multi-lens-beta.
 */
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const B = (process.argv[2] || 'http://127.0.0.1:8797').replace(/\/$/, '');
const WLOG = process.argv[3];
const OFF = process.argv[4]?.replace(/\/$/, '') || null;
for (const u of [B, OFF].filter(Boolean)) if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u + '/')) { console.error('local targets only'); process.exit(2); }
if (!WLOG) { console.error('usage: beta-e2e.mjs BASE WRANGLER_LOG [UNCONFIGURED_BASE]'); process.exit(2); }
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';
const SHOT_DIR = process.env.SHOT_DIR || `${tmpdir()}/ohd-beta-shots`;
const SHOTS = process.env.SHOTS !== '0';
if (SHOTS) mkdirSync(SHOT_DIR, { recursive: true });

const SIZES = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'tablet', width: 800, height: 1280 },
  { name: 'phone', width: 390, height: 844 }
].filter(s => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name));
const THEMES = (process.env.THEMES || 'light,dark').split(',');

const ADA = {
  id: 'p-ada', name: 'Ada', birthDate: '1990-06-15', birthTime: '14:30', timeUnknown: false,
  location: { lat: 39.7392, lon: -104.9847, timezone: -6, iana: 'America/Denver', name: 'Denver, Colorado' },
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z'
};
const BO = {
  id: 'p-bo', name: 'Bo', birthDate: '1988-02-03', birthTime: '09:00', timeUnknown: false,
  location: { lat: 51.5072, lon: -0.1276, timezone: 0, iana: 'Europe/London', name: 'London' },
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z'
};

let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`✔ ${name}`); } catch (err) { failures++; console.error(`✖ ${name}\n  ${err.message || err}`); }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function overflow() {
  const vw = document.documentElement.clientWidth;
  const out = [];
  const doc = document.documentElement.scrollWidth - vw;
  if (doc > 1) out.push(`page scrolls sideways by ${doc}px`);
  for (const el of document.querySelectorAll('header *, #chart-view *, #transits-view *, #guide-view *, #detail-panel *')) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    if (el.closest('.hidden, [hidden]')) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.right > vw + 1 || r.left < -1) {
      let p = el.parentElement, clipped = false;
      while (p && p !== document.body) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'hidden' || o === 'auto' || o === 'scroll' || o === 'clip') { clipped = true; break; }
        p = p.parentElement;
      }
      if (!clipped) out.push(`${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(' ')[0]} spans ${Math.round(r.left)}–${Math.round(r.right)} of ${vw}`);
    }
  }
  return [...new Set(out)].slice(0, 6);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });

async function newPage(size, theme, { base = B, cookie = null, people = [ADA, BO], last = ADA.id } = {}) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  if (cookie) {
    const url = new URL(base);
    await context.addCookies(cookie.split('; ').map(c => {
      const i = c.indexOf('=');
      return { name: c.slice(0, i), value: c.slice(i + 1), domain: url.hostname, path: '/', httpOnly: true, sameSite: 'Lax' };
    }));
  }
  await context.addInitScript(([t, ppl, lastId]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('bodygraph-theme', t);
    localStorage.setItem('natalengine_profiles', JSON.stringify(ppl));
    if (lastId) localStorage.setItem('ohd-last-person-id', lastId);
  }, [theme, people, last]);
  const page = await context.newPage();
  page.errors = [];
  page.prefCalls = [];
  page.on('pageerror', err => page.errors.push(`page error: ${err.message}`));
  page.on('console', msg => {
    // A deliberate 429/503 from /api/guide is logged by the browser as a failed resource; that is the test.
    if (msg.type() === 'error' && !(page.expectGuideError && /status of (429|503)/.test(msg.text()))) page.errors.push(`console: ${msg.text()}`);
  });
  page.on('request', r => { if (r.url().includes('/api/preferences')) page.prefCalls.push(`${r.method()} ${r.url()}`); });
  await page.goto(`${base}/`);
  await page.waitForSelector('#chart-view:not(.hidden) .bodygraph-svg');
  return page;
}

async function noErrors(page, where) {
  expect(!(await page.evaluate(() => window.__xss)), `${where}: injected markup ran`);
  expect(!page.errors.length, `${where}: ${page.errors.join(' | ')}`);
  const over = await page.evaluate(overflow);
  expect(!over.length, `${where}: ${over.join('; ')}`);
}
async function shot(page, tag, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOT_DIR}/${tag}-${name}.png` });
}
async function opensDetail(page, selector, where) {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded();
  await el.click();
  await page.waitForSelector('#detail-panel.open', { timeout: 4000 });
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'));
  const title = (await page.textContent('#detail-panel #dp-title')).trim();
  expect(title.length > 1, `${where}: empty detail title`);
  return title;
}
async function closeDetail(page) {
  await page.click('#detail-panel .dp-close');
  await page.waitForSelector('#detail-panel', { state: 'hidden' });
}
async function view(page, name) {
  await page.click(`.nav-link[data-view="${name}"]`);
  await page.waitForSelector(`#${name}-view:not(.hidden)`);
}
async function lens(page, id) {
  await view(page, 'chart');
  await page.click(`#lens-bar [data-lens-tab="${id}"]`);
  await page.waitForSelector(`#lens-view[data-lens="${id}"] .lens-title`);
}
/** Ask one question in the Ask view; resolves to 'answer' or 'note'. */
async function askQuestion(page, q) {
  const before = await page.locator('#guide-thread .gm-a').count();
  await page.fill('#guide-question', q);
  await page.click('#guide-form button[type="submit"]');
  await page.waitForFunction((n) => document.querySelectorAll('#guide-thread .gm-a').length > n || document.querySelector('.guide-note'), before, { timeout: 15000 });
  return (await page.locator('#guide-thread .gm-a').count()) > before ? 'answer' : 'note';
}

// --- magic-link sign-in through the local Worker (mail lands in the wrangler log) ---
async function signIn(email) {
  const before = readFileSync(WLOG, 'utf8').length;
  const send = () => fetch(`${B}/api/auth/sign-in/magic-link`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ email, callbackURL: '/' }) });
  let r = await send();
  if (r.status === 429) { console.log('(sign-in rate limit from an earlier run: waiting 61 s)'); await sleep(61_000); r = await send(); }
  if (r.status !== 200) throw new Error(`magic link ${r.status}`);
  let mail;
  for (let i = 0; i < 40 && !mail; i++) {
    await sleep(150);
    const m = readFileSync(WLOG, 'utf8').slice(before).match(/Text: (\S+\.txt)/);
    if (m) mail = readFileSync(m[1], 'utf8');
  }
  const token = mail.match(/token=([A-Za-z0-9_-]+)/)[1];
  const v = await fetch(`${B}/api/auth/magic-link/verify?token=${token}&callbackURL=%2F`, { redirect: 'manual' });
  return v.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}

let asked = 0; // questions sent this minute (the Worker brakes the 7th per minute per client)

for (const size of SIZES) {
  for (const theme of THEMES) {
    const tag = `${size.name}-${theme}`;
    const page = await newPage(size, theme);

    await check(`${tag}: Tropical — Whole Sign and Placidus houses are real and differ`, async () => {
      await lens(page, 'tropical');
      const houses = async (sys) => {
        await page.click(`#lens-view [data-house="${sys}"]`);
        await page.waitForSelector(`#lens-view [data-house="${sys}"].active`);
        expect((await page.textContent('#lens-view .lens-foot')).includes(sys === 'placidus' ? 'Placidus' : 'Whole Sign'), `${sys}: footer does not name the system`);
        return page.locator('#lens-view .lr-house').allTextContents();
      };
      const ws = await houses('whole-sign');
      const pl = await houses('placidus');
      expect(ws.length >= 12 && pl.length === ws.length, `${ws.length}/${pl.length} house cells`);
      expect(ws.join() !== pl.join(), `same houses in both systems: ${ws.join()}`);
      expect(!(await page.textContent('#lens-view')).includes('next engine update'), 'the 1.6 fallback note is still there');
      expect(await page.locator('.natal-wheel .wh-cusp').count() === 12, 'no 12 cusp lines');
      await noErrors(page, 'Tropical');
      await page.evaluate(() => document.getElementById('lens-bar').scrollIntoView({ block: 'start' }));
      await shot(page, tag, '05-tropical-placidus');
      const title = await opensDetail(page, '#lens-view .lens-row[data-detail^="tplanet:mars"]', 'Mars');
      expect(/Mars/.test(title) && /house/.test(await page.textContent('#detail-panel .dp-body')), 'planet detail lacks its house');
      await closeDetail(page);
    });

    await check(`${tag}: Woven rows carry houses and Earth`, async () => {
      await lens(page, 'woven');
      if (!(await page.locator('.wv-row .wv-tropical').count())) await page.click('[data-wv-col="tropical"]');
      const earth = await page.textContent('.wv-row[data-detail="woven:earth"]');
      expect(/Earth/.test(earth) && /house \d+/.test(earth), `Earth row: ${earth}`);
      await noErrors(page, 'Woven');
      await page.evaluate(() => document.getElementById('lens-bar').scrollIntoView({ block: 'start' }));
      await shot(page, tag, '02-woven');
    });

    await check(`${tag}: Transits — the Astrology lens rings the natal wheel and opens aspects`, async () => {
      await view(page, 'transits');
      await page.click('[data-transit-lens="tropical"]');
      await page.waitForSelector('#transit-astro:not([hidden]) .natal-wheel.has-transits');
      expect(await page.isHidden('#transits-view .transit-layout'), 'Human Design graph still showing');
      expect(await page.locator('.natal-wheel .wh-transit').count() === 12, 'not 12 transiting planets on the ring');
      const rows = await page.locator('#transit-astro [data-detail^="ttaspect:"]').count();
      expect(rows > 0, 'no transit aspects listed');
      const first = await page.textContent('#transit-astro [data-detail^="ttaspect:"] .lr-val');
      expect(/orb/.test(first) || /°/.test(first), `aspect row: ${first}`);
      expect(/applying|separating/.test(first), `no applying/separating: ${first}`);
      await noErrors(page, 'Astrology transits');
      await shot(page, tag, '08-transits-astrology');
      await opensDetail(page, '#transit-astro [data-detail^="ttaspect:"]', 'transit aspect');
      const body = await page.textContent('#detail-panel .dp-body');
      expect(/Applying|Separating/.test(body), 'aspect detail lacks applying/separating');
      await noErrors(page, 'transit aspect detail');
      await shot(page, tag, '09-transits-detail');
      // Onward to where that planet is now.
      await page.click('#detail-panel [data-detail^="tsky:"]');
      await page.waitForFunction(() => /In the sky now/.test(document.querySelector('#detail-panel .detail-label')?.textContent || ''));
      await closeDetail(page);
      await page.click('[data-transit-lens="human_design"]');
      await page.waitForSelector('#transits-view .transit-layout:not([hidden]) .bodygraph-svg');
    });

    await check(`${tag}: Ask your chart — starters, a real answer, escaped, with disclaimer and MCP`, async () => {
      // From the chart header, on the Sidereal lens: Ask opens with Sidereal on.
      await lens(page, 'sidereal');
      await page.click('#ask-chart');
      await page.waitForSelector('#guide-view:not(.hidden) .guide-starters');
      expect(await page.locator('[data-guide-lens="sidereal"].on').count() === 1, 'Sidereal not pre-selected');
      expect(await page.locator('.gs-q').count() === 4, 'not four starters');
      expect(/Open Beta/.test(await page.textContent('.beta-pill')), 'no Open Beta pill');
      expect(/Claude or ChatGPT/.test(await page.textContent('.guide-mcp')), 'no MCP companion card');
      const starters = await page.locator('.gs-q').allTextContents();
      expect(starters.some(s => /Manifestor/.test(s)), `starters not from the chart: ${starters.join(' | ')}`);
      await page.selectOption('#guide-compare', BO.id);
      expect((await page.locator('.gs-q').allTextContents()).some(s => s.includes('Bo')), 'Compare did not shape a starter');
      await noErrors(page, 'Ask (empty)');
      await shot(page, tag, '11-ask-start');
      // A hostile question must stay text.
      const q = '<img src=x onerror="window.__xss=1">What does my Saturn ask?';
      asked++;
      expect(await askQuestion(page, q) === 'answer', 'no answer');
      expect((await page.textContent('.gm-q p')).includes('<img'), 'question not shown as text');
      expect(!(await page.locator('#guide-thread img').count()), 'question rendered as markup');
      const answer = await page.textContent('.gm-a');
      expect(/Human Design: you're a Manifestor/.test(answer), `answer: ${answer.slice(0, 120)}`);
      expect(/Sidereal: Moon in/.test(answer), 'the Sidereal lens did not reach the answer');
      expect(/AI can be wrong/.test(await page.textContent('.gm-foot')), 'no disclaimer');
      expect(/Preview mode/.test(await page.textContent('.gm-foot')), 'no preview-mode note');
      await noErrors(page, 'Ask (answered)');
      await shot(page, tag, '12-ask-answer');
    });
    await page.context().close();
  }
}

await check('Ask your chart — the burst brake answers with a calm 429 that points to MCP', async () => {
  const page = await newPage(SIZES[0], 'light');
  page.expectGuideError = true;
  await view(page, 'guide');
  let outcome = 'answer';
  for (let i = 0; i < 9 && outcome === 'answer'; i++) outcome = await askQuestion(page, `Question ${i + 1}?`);
  expect(outcome === 'note', 'no 429 after nine quick questions');
  const note = await page.textContent('.guide-note');
  expect(/ask again in about \d+ (seconds|minutes)/.test(note), `note: ${note}`);
  expect(await page.locator('.guide-note [data-guide-connect]').count() === 1, 'no MCP link on the 429');
  expect((await page.inputValue('#guide-question')).startsWith('Question'), 'the unanswered question was lost');
  await page.click('.guide-note [data-guide-connect]');
  await page.waitForSelector('#sync-popover:not(.hidden)');
  await noErrors(page, '429');
  await shot(page, 'desktop-light', '13-ask-rate-limited');
  await page.context().close();
});

if (OFF) {
  await check('Ask your chart — an unconfigured server is a calm 503 with the MCP way forward', async () => {
    const page = await newPage(SIZES[2], 'light', { base: OFF });
    page.expectGuideError = true;
    await view(page, 'guide');
    expect(await askQuestion(page, 'What is my type?') === 'note', 'no note on 503');
    expect(/isn't connected/.test(await page.textContent('.guide-note')), 'not the not-configured message');
    expect(await page.locator('.guide-note [data-guide-connect]').count() === 1, 'no MCP link on the 503');
    await noErrors(page, '503');
    await page.context().close();
  });
}

await check('Lens preferences: anonymous stays local (no /api/preferences calls)', async () => {
  const page = await newPage(SIZES[0], 'light');
  await lens(page, 'tropical');
  await page.click('#lens-view [data-house="placidus"]');
  await sleep(1500);
  expect(!page.prefCalls.length, `calls: ${page.prefCalls.join(', ')}`);
  await page.context().close();
});

await check('Lens preferences: signed-in changes reach the account; a fresh device picks them up', async () => {
  const cookie = await signIn(`beta-e2e-${Date.now()}@example.test`);
  const remote = async () => (await (await fetch(`${B}/api/preferences`, { headers: { cookie } })).json()).preferences;
  expect((await remote()) === null, 'new account already has preferences');

  const page = await newPage(SIZES[0], 'light', { cookie });
  await page.waitForFunction(() => /Synced/.test(document.getElementById('sync-button')?.textContent || ''));
  await lens(page, 'tropical');
  const put = page.waitForResponse(r => r.url().endsWith('/api/preferences') && r.request().method() === 'PUT');
  await page.click('#lens-view [data-house="placidus"]');
  expect((await put).status() === 200, 'PUT failed');
  const saved = await remote();
  expect(saved?.houseSystem === 'placidus', `account has ${JSON.stringify(saved)}`);
  expect(JSON.stringify(saved.contextLenses).includes('relationships'), 'contexts not in the shared names');
  await page.context().close();

  // Another device changes them…
  const r = await fetch(`${B}/api/preferences`, { method: 'PUT', headers: { cookie, origin: B, 'content-type': 'application/json' }, body: JSON.stringify({ defaultLens: 'sidereal', houseSystem: 'whole-sign', contextLenses: { timing: ['tropical'] } }) });
  expect(r.status === 200, `PUT ${r.status}`);
  // …and a fresh browser, signed in, opens on them.
  const fresh = await newPage(SIZES[0], 'dark', { cookie });
  await fresh.waitForFunction(() => {
    const p = JSON.parse(localStorage.getItem('ohd-lens-prefs-v1') || 'null');
    return p?.defaultLens === 'sidereal' && p.houseSystem === 'whole-sign';
  }, null, { timeout: 8000 });
  // The Timing preference now opens Transits on Astrology.
  await view(fresh, 'transits');
  await fresh.waitForSelector('#transit-astro:not([hidden]) .natal-wheel');
  await noErrors(fresh, 'synced preferences');
  await fresh.context().close();
});

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll beta checks passed');
process.exit(failures ? 1 : 0);
