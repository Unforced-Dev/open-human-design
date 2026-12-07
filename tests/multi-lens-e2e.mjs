/**
 * Multi-lens — browser test. Drives the real build the way a person would:
 * every lens on the chart screen (Human Design, Woven, Gene Keys, Tropical,
 * Sidereal, Astrocartography with a real city report), the multi-lens
 * Connection and the Lens preferences, at desktop (1280×800), tablet
 * (800×1280) and phone (390×844), light and dark.
 *
 * Fails on any console error, uncaught page error, sideways overflow, an
 * item that doesn't open the detail panel, or an injected name that runs.
 * Saves screenshots to $TMPDIR/ohd-multi-lens/ (SHOT_DIR to change, SHOTS=0 to
 * skip); pick the few the walkthrough needs from there, so the repo stays lean.
 *
 *   npm run build && npx vite preview --port 4173   # in one terminal
 *   node tests/multi-lens-e2e.mjs                   # in another (E2E_URL to point elsewhere)
 *
 * Needs the network once per size/theme: the city search calls Open-Meteo.
 */

import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const BASE = (process.env.E2E_URL || 'http://localhost:4173').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';
// PLAIN=1: ordinary name and place (for walkthrough screenshots).
const PLAIN = process.env.PLAIN === '1';
const SHOT_DIR = process.env.SHOT_DIR || `${tmpdir()}/ohd-multi-lens${PLAIN ? '/plain' : ''}`;
const SHOTS = process.env.SHOTS !== '0';
const CITY = process.env.CITY || 'Lisbon';

const SIZES = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'tablet', width: 800, height: 1280 },
  { name: 'phone', width: 390, height: 844 }
].filter(s => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name));
const THEMES = (process.env.THEMES || 'light,dark').split(',');

// A hostile name and place: if either is ever interpolated unescaped, the
// onerror handler sets window.__xss.
const EVIL_NAME = PLAIN ? 'Ada' : '<img src=x onerror="window.__xss=1">Ada';
const EVIL_PLACE = PLAIN ? 'Denver, Colorado' : 'Denver<svg onload="window.__xss=2">';
const chartUrl = (extra = '') => `${BASE}/?${new URLSearchParams({
  d: '1990-06-15', t: '14:30', tz: '-6', n: EVIL_NAME, place: EVIL_PLACE,
  lat: '39.7392', lon: '-104.9847', iana: 'America/Denver'
})}${extra}`;

if (SHOTS) mkdirSync(SHOT_DIR, { recursive: true });

let failures = 0;
const log = [];
async function check(name, fn) {
  try { await fn(); console.log(`✔ ${name}`); } catch (err) { failures++; console.error(`✖ ${name}\n  ${err.message || err}`); }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

/** Sideways overflow: the page itself, or any visible element poking past the viewport. */
function overflow() {
  const vw = document.documentElement.clientWidth;
  const out = [];
  const doc = document.documentElement.scrollWidth - vw;
  if (doc > 1) out.push(`page scrolls sideways by ${doc}px`);
  for (const el of document.querySelectorAll('#chart-view *, #connection-view *, #detail-panel *, #lens-prefs *')) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    if (el.closest('.hidden, [hidden]')) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.right > vw + 1 || r.left < -1) {
      // Content clipped by an ancestor that scrolls or hides overflow is fine.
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

async function newPage(size, theme, { prefs = null } = {}) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  await context.addInitScript(([t, p]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    localStorage.setItem('bodygraph-theme', t);
    if (p) localStorage.setItem('ohd-lens-prefs-v1', p);
  }, [theme, prefs ? JSON.stringify(prefs) : null]);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', err => page.errors.push(`page error: ${err.message}`));
  page.on('console', msg => { if (msg.type() === 'error') page.errors.push(`console: ${msg.text()}`); });
  return page;
}

async function noErrors(page, where) {
  const xss = await page.evaluate(() => window.__xss || document.querySelector('img[src="x"], svg[onload]') ? 'yes' : '');
  expect(!xss, `${where}: injected markup ran or rendered`);
  expect(!page.errors.length, `${where}: ${page.errors.join(' | ')}`);
  const over = await page.evaluate(overflow);
  expect(!over.length, `${where}: ${over.join('; ')}`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
}

/** Open an item and check the shared detail panel shows it; then close it. */
async function opensDetail(page, selector, where, { force = false } = {}) {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded();
  await el.click({ force }); // force: crossing lines overlap on a phone; whichever is on top opens
  await page.waitForSelector('#detail-panel.open', { timeout: 4000 });
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running')); // slide-in done
  const title = (await page.textContent('#detail-panel #dp-title')).trim();
  expect(title.length > 1, `${where}: empty detail title`);
  return title;
}
async function closeDetail(page) {
  await page.click('#detail-panel .dp-close');
  await page.waitForSelector('#detail-panel', { state: 'hidden' });
}

async function lens(page, id) {
  await page.click(`#lens-bar [data-lens-tab="${id}"]`);
  if (id === 'human_design') await page.waitForSelector('#chart-view .chart-layout .bodygraph-svg', { state: 'visible' });
  else await page.waitForSelector(`#lens-view[data-lens="${id}"] .lens-title`);
  await page.evaluate(() => document.getElementById('lens-bar').scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -70));
}

for (const size of SIZES) {
  for (const theme of THEMES) {
    const tag = `${size.name}-${theme}`;
    const page = await newPage(size, theme);
    await page.goto(chartUrl());
    await page.waitForSelector('#chart-view:not(.hidden) .bodygraph-svg');

    await check(`${tag}: an older link (no lens) opens on Human Design`, async () => {
      const active = await page.getAttribute('#lens-bar .lens-tab.active', 'data-lens-tab');
      expect(active === 'human_design', `active lens ${active}`);
      expect(await page.isVisible('#chart-view .chart-layout'), 'bodygraph hidden');
      expect(await page.isHidden('#lens-view'), 'lens view showing');
      const name = (await page.textContent('#type-banner .type-name')).trim();
      expect((PLAIN || name.includes('<img')) && name.endsWith('Ada'), `name not shown as text: ${name}`);
      await noErrors(page, 'Human Design');
      await shot(page, `${tag}-1-human-design`);
    });

    await check(`${tag}: Woven weaves the planets and opens a combined reading`, async () => {
      await lens(page, 'woven');
      expect(await page.locator('.woven-card').count() === 4, 'not four synthesis cards');
      const rows = await page.locator('button.wv-row').count();
      expect(rows >= 13, `${rows} rows`);
      expect(!/lens=/.test(page.url()) || /lens=woven/.test(page.url()), `URL ${page.url()}`);
      // Columns follow the Self lenses (Human Design + Gene Keys by default);
      // the chips edit that preference.
      expect(await page.locator('.wv-row .wv-tropical').count() === 0, 'Tropical shown though not in Self');
      await page.click('[data-wv-col="sidereal"]');
      await page.click('[data-wv-col="tropical"]');
      expect(await page.locator('.wv-row .wv-sidereal').count() >= 13, 'sidereal column missing');
      const self = await page.evaluate(() => JSON.parse(localStorage.getItem('ohd-lens-prefs-v1')).contextLenses.self);
      expect(self.join() === 'human_design,gene_keys,sidereal,tropical', `Self now ${self}`);
      await noErrors(page, 'Woven');
      await shot(page, `${tag}-2-woven`);
      const title = await opensDetail(page, 'button.wv-row', 'Woven row');
      expect(/Sun/.test(title), `first row opened "${title}"`);
      const body = await page.textContent('#detail-panel .dp-body');
      expect(/Tropical/.test(body) && /Sidereal/.test(body) && /Human Design/.test(body) && /Gene Key/.test(body), 'combined reading lacks a lens');
      await noErrors(page, 'Woven detail');
      await shot(page, `${tag}-3-woven-detail`);
      await closeDetail(page);
    });

    await check(`${tag}: Gene Keys shows the Golden Path, spheres open with hexagram and gate`, async () => {
      await lens(page, 'gene_keys');
      expect(await page.locator('.gk-seq').count() === 3, 'not three sequences');
      expect(await page.locator('.gk-sphere').count() === 11, 'not eleven spheres');
      await noErrors(page, 'Gene Keys');
      await shot(page, `${tag}-4-gene-keys`);
      await opensDetail(page, '.gk-sphere', 'sphere');
      const body = await page.textContent('#detail-panel .dp-body');
      expect(/Hexagram/.test(body) && /Gate/.test(body), 'sphere detail lacks hexagram or gate');
      await closeDetail(page);
    });

    await check(`${tag}: Tropical draws the wheel; planets, aspects and houses work`, async () => {
      await lens(page, 'tropical');
      expect(await page.locator('.natal-wheel .wh-planet').count() === 12, 'wheel planets');
      expect(await page.locator('.natal-wheel .wh-aspect').count() > 3, 'no aspect lines');
      expect(await page.locator('.natal-wheel .wh-axis').count() >= 2, 'no AC/MC axes');
      expect(await page.locator('.lens-row .lr-house').count() >= 12, 'no house column');
      await noErrors(page, 'Tropical');
      await shot(page, `${tag}-5-tropical`);
      await opensDetail(page, '.natal-wheel .wh-planet', 'wheel planet');
      await closeDetail(page);
      await opensDetail(page, '.aspect-row', 'aspect');
      await closeDetail(page);
    });

    await check(`${tag}: Sidereal shows the Moon nakshatra and a dasha timeline with "now"`, async () => {
      await lens(page, 'sidereal');
      expect(await page.locator('.dasha-seg').count() >= 8, 'dasha segments');
      expect(await page.locator('.dasha-seg.now').count() === 1, 'current dasha not marked');
      expect(/Mahadasha/.test(await page.textContent('.dasha-now')), 'no current dasha sentence');
      await noErrors(page, 'Sidereal');
      await shot(page, `${tag}-6-sidereal`);
      await opensDetail(page, '.dasha-seg.now', 'dasha');
      expect(/Running now/.test(await page.textContent('#detail-panel .dp-body')), 'dasha detail missing "Running now"');
      await closeDetail(page);
      await opensDetail(page, '.moon-card', 'moon nakshatra');
      await closeDetail(page);
    });

    await check(`${tag}: Astrocartography maps lines and reports on a real city`, async () => {
      await lens(page, 'astrocartography');
      const lines = await page.locator('.acg-map .acg-g').count();
      expect(lines === 16, `${lines} lines with the default four planets`);
      await page.click('[data-acg-planet="mars"]');
      expect(await page.locator('.acg-map .acg-g').count() === 20, 'planet chip did not add Mars');
      await page.click('[data-acg-angle="IC"]');
      expect(await page.locator('.acg-map .acg-g').count() === 15, 'angle chip did not hide IC');
      // Birth place first (hostile name must render as text)…
      await page.click('#acg-birthplace');
      await page.waitForSelector('.acg-report');
      expect((await page.textContent('.acg-report-head strong')).includes(PLAIN ? 'Denver' : '<svg'), 'birth place name not shown as text');
      // …then a real city through the place search (Open-Meteo).
      await page.fill('#acg-search .ps-input', CITY);
      await page.waitForSelector('#acg-search .ps-result', { timeout: 15000 });
      await page.click('#acg-search .ps-result');
      await page.waitForFunction((c) => document.querySelector('.acg-report-head strong')?.textContent.includes(c), CITY);
      expect(await page.locator('.acg-map .acg-marker').count() === 1, 'no marker');
      const summary = (await page.textContent('.acg-summary')).trim();
      expect(summary.length > 10, 'empty city summary');
      await noErrors(page, 'Astrocartography');
      await page.evaluate(() => document.querySelector('.acg-explore').scrollIntoView({ block: 'center' }));
      await shot(page, `${tag}-7-astrocartography`);
      await opensDetail(page, '.acg-report', 'place report');
      expect((await page.textContent('#detail-panel #dp-title')).includes(CITY), 'report title');
      await closeDetail(page);
      await page.evaluate(() => document.getElementById('acg-map').scrollIntoView({ block: 'center' }));
      const lineTitle = await opensDetail(page, '.acg-map .acg-g', 'map line', { force: true });
      expect(/(MC|IC|ASC|DSC)$/.test(lineTitle), `map tap opened "${lineTitle}"`);
      await closeDetail(page);
      await page.click('[data-acg-planet="mars"]'); // restore defaults for the next run
      await page.click('[data-acg-angle="IC"]');
    });

    await check(`${tag}: Lens preferences open, save and close`, async () => {
      await lens(page, 'tropical');
      await page.click('#lens-bar .lens-prefs-btn');
      await page.waitForSelector('#lens-prefs:not([hidden])');
      await page.click('#lens-prefs [data-house="placidus"]');
      await page.click('#lens-prefs [data-ctx="timing"][data-ctx-lens="sidereal"]');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ohd-lens-prefs-v1')));
      expect(saved.houseSystem === 'placidus', `houseSystem ${saved.houseSystem}`);
      expect(saved.contextLenses.timing.includes('sidereal'), 'timing context not saved');
      expect(!Number.isNaN(Date.parse(saved.updatedAt)), 'no updatedAt');
      await noErrors(page, 'Preferences');
      await shot(page, `${tag}-8-preferences`);
      await page.keyboard.press('Escape');
      expect(await page.isHidden('#lens-prefs'), 'Escape did not close');
      // The Tropical view follows the house system right away.
      expect(await page.locator('#lens-view [data-house="placidus"].active').count() === 1, 'Tropical selector not synced');
      await page.click('#lens-view [data-house="whole-sign"]');
      const back = await page.evaluate(() => JSON.parse(localStorage.getItem('ohd-lens-prefs-v1')).houseSystem);
      expect(back === 'whole-sign', 'Tropical selector did not save');
    });

    await check(`${tag}: Connection compares across Human Design, Synastry and Gene Keys`, async () => {
      await page.click('.nav-link[data-view="connection"]');
      await page.waitForSelector('#connection-view:not(.hidden)');
      await page.fill('#conn-name', PLAIN ? 'Bo' : 'Bo <b>bold</b>');
      await page.fill('#conn-date', '1988-02-03');
      await page.fill('#conn-time', '09:00');
      await page.click('#conn-place .ps-toggle');
      await page.fill('#conn-place .ps-manual', '1');
      await page.click('#conn-calculate');
      await page.waitForSelector('.conn-lens-bar');
      expect(await page.locator('.conn-lens-bar .active').textContent() === 'Human Design', 'HD not the default');
      await page.waitForSelector('#conn-composite .bodygraph-svg');
      await page.click('[data-conn-lens="synastry"]');
      await page.waitForSelector('#conn-lens-body .aspect-row');
      expect(!(await page.locator('#connection-content b').count()), 'Person B name rendered as markup');
      await noErrors(page, 'Synastry');
      await page.evaluate(() => document.querySelector('.conn-lens-bar').scrollIntoView({ block: 'start' }));
      await page.evaluate(() => window.scrollBy(0, -70));
      await shot(page, `${tag}-9-connection-synastry`);
      await opensDetail(page, '#conn-lens-body .aspect-row', 'synastry aspect');
      await closeDetail(page);
      await page.click('[data-conn-lens="gene_keys"]');
      await page.waitForSelector('#conn-lens-body .foundation-item');
      await noErrors(page, 'Gene Keys connection');
      await shot(page, `${tag}-10-connection-gene-keys`);
      await opensDetail(page, '#conn-lens-body .foundation-item', 'Gene Keys alignment');
      await closeDetail(page);
      await page.click('[data-conn-lens="human_design"]');
      await page.waitForSelector('#conn-composite .bodygraph-svg');
      await page.click('.nav-link[data-view="chart"]');
    });

    await page.context().close();
  }
}

// --- Links, defaults and no birth time (desktop, light) ----------------------
{
  const size = SIZES[0] || { name: 'desktop', width: 1280, height: 800 };
  await check('a link with &lens=sidereal opens straight on Sidereal', async () => {
    const page = await newPage(size, 'light');
    await page.goto(chartUrl('&lens=sidereal'));
    await page.waitForSelector('#lens-view[data-lens="sidereal"] .lens-title');
    expect(await page.isHidden('#chart-view .chart-layout'), 'bodygraph showing');
    await noErrors(page, 'sidereal link');
    await page.context().close();
  });

  await check('a link naming a non-view (view=toString) still opens the chart', async () => {
    const page = await newPage(size, 'light');
    await page.goto(chartUrl('&view=toString'));
    await page.waitForSelector('#chart-view:not(.hidden) .bodygraph-svg');
    await noErrors(page, 'view=toString');
    await page.context().close();
  });

  await check('an unknown lens in a link falls back to Human Design', async () => {
    const page = await newPage(size, 'light');
    await page.goto(chartUrl('&lens=tarot'));
    await page.waitForSelector('#chart-view .chart-layout .bodygraph-svg');
    expect(await page.getAttribute('#lens-bar .lens-tab.active', 'data-lens-tab') === 'human_design', 'not HD');
    await page.context().close();
  });

  await check('a saved default lens opens new charts, but older links still open Human Design', async () => {
    const page = await newPage(size, 'light', { prefs: { defaultLens: 'woven' } });
    await page.goto(chartUrl());
    await page.waitForSelector('#chart-view .chart-layout .bodygraph-svg');
    expect(await page.getAttribute('#lens-bar .lens-tab.active', 'data-lens-tab') === 'human_design', 'link did not open HD');
    await page.goto(BASE + '/');
    await page.waitForSelector('#chart-view:not(.hidden), #birth-entry:not(.hidden)');
    if (await page.isVisible('#chart-view')) await page.selectOption('#people-switcher', '__new');
    if (await page.isHidden('#manual-tz-wrap')) await page.click('#manual-tz-toggle');
    await page.fill('#birth-name', 'Cy');
    await page.fill('#birth-date', '1975-11-02');
    await page.fill('#birth-time', '06:10');
    await page.fill('#manual-tz', '0');
    await page.click('#birth-form button[type=submit]');
    await page.waitForSelector('#lens-view[data-lens="woven"] .lens-title');
    expect(/lens=woven/.test(page.url()), `URL keeps the lens: ${page.url()}`);
    await page.reload();
    await page.waitForSelector('#lens-view[data-lens="woven"] .lens-title');
    await noErrors(page, 'default lens');
    await page.context().close();
  });

  await check('no birth time: lenses say what is approximate, the map asks for the time', async () => {
    const page = await newPage(size, 'light');
    await page.goto(`${BASE}/?d=1990-06-15&t=12:00&tz=-6&tu=1&n=Dee`);
    await page.waitForSelector('#chart-view .bodygraph-svg');
    await lens(page, 'tropical');
    expect(await page.locator('#lens-view .lens-note').count() === 1, 'no time note on Tropical');
    expect(await page.locator('.natal-wheel .wh-axis').count() === 0, 'axes drawn without a time');
    await lens(page, 'astrocartography');
    expect(await page.locator('.acg-locked').count() === 1, 'map shown without a time');
    expect(/exact birth time/.test(await page.textContent('#lens-view')), 'no explanation');
    await noErrors(page, 'no time');
    if (SHOTS) await shot(page, 'desktop-light-11-astrocartography-no-time');
    await page.context().close();
  });
}

await browser.close();
if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nAll multi-lens checks passed');
