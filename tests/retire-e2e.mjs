/**
 * The retirement banner and "Bring your people", in a real browser, with made-up people.
 *
 *   npm run dev                                   # or E2E_URL=<any running copy>
 *   OBC_URL=http://localhost:8788 npm run e2e:retire
 *
 * With OBC_URL set to a local Open Birth Chart, the journey goes on there: open the link, preview, import,
 * see the people, then bring them again by file and find no doubles. SHOT_DIR=… saves screenshots.
 */

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { OBC_ORIGIN } from '../src/lib/migrate.js';

const BASE = process.env.E2E_URL || 'http://localhost:5174';
const OBC = process.env.OBC_URL || '';
const SHOTS = process.env.SHOT_DIR || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PEOPLE = [
  { name: 'Maya Example', date: '1988-04-12', time: '09:15', tz: -6 },
  { name: 'Devon Example', date: '1993-11-23', time: null, tz: 5.5 },
  { name: 'Samira Example', date: '1979-08-03', time: '22:40', tz: 1 }
];
// One person saved with a place: the place search needs the network, so this one is put in storage as the app stores it.
const PLACED = {
  id: 'p-placed', name: 'Noor Example', birthDate: '1990-06-15', birthTime: '14:30', timeUnknown: false,
  location: { lat: 40.015, lon: -105.2705, timezone: -6, iana: 'America/Denver', name: 'Boulder, Colorado, United States' }
};
const NAMES = [...PEOPLE.map(p => p.name), PLACED.name].sort();

let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`✔ ${name}`); }
  catch (err) { failures++; console.error(`✖ ${name}\n  ${err.message || err}`); }
}

async function save(page, p) {
  if (await page.isHidden('#manual-tz-wrap')) await page.click('#manual-tz-toggle');
  await page.fill('#birth-name', p.name);
  await page.fill('#birth-date', p.date);
  await page.setChecked('#time-unknown', !p.time);
  if (p.time) await page.fill('#birth-time', p.time);
  await page.fill('#manual-tz', String(p.tz));
  await page.click('#birth-form button[type=submit]');
  await page.waitForSelector('#chart-view:not(.hidden) .bodygraph-svg');
}

const noOverflow = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'page scrolls sideways');

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', headless: true });

for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  const watch = (p) => {
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  };
  watch(page);
  const shot = (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}-${size}.png` });
  let link;
  let file;

  await check(`${size}: the banner is there from the first page, and says so when nobody is saved`, async () => {
    await page.goto(BASE);
    assert.match(await page.innerText('#retire-banner'), /This site is being retired/);
    assert.equal(await page.getAttribute('#retire-banner a', 'href'), OBC_ORIGIN);
    await page.click('#retire-bring-people');
    assert.match(await page.innerText('.retire-modal'), /Nobody is saved in this browser/);
    if (await page.locator('#retire-open-sync').count()) {
      await page.click('#retire-open-sync');
      assert.ok(await page.isVisible('#sync-email'), 'Sign in opens the sign-in form');
      await page.click('.retire-banner-text', { position: { x: 2, y: 2 } });
      await page.click('#retire-bring-people');
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.retire-modal').count(), 0);
  });

  await check(`${size}: save people here; the banner stays on every view`, async () => {
    for (const [i, p] of PEOPLE.entries()) {
      if (i) await page.selectOption('#people-switcher', '__new');
      await save(page, p);
    }
    await page.evaluate((p) => localStorage.setItem('natalengine_profiles', JSON.stringify([...JSON.parse(localStorage.getItem('natalengine_profiles')), p])), PLACED);
    // On a phone the timeline takes the whole screen, header and banner included.
    for (const view of ['transits', 'connection', 'team', 'chart', ...(size === 'desktop' ? ['timeline'] : [])]) {
      await page.click(`.nav-link[data-view="${view}"]`);
      assert.ok(await page.isVisible('#retire-banner'), view);
      await noOverflow(page);
    }
    await page.click('.nav-link[data-view="chart"]');
    await shot(page, '1-banner');
  });

  await check(`${size}: /?export=1 opens the dialog with everyone, a link and a file`, async () => {
    await page.goto(`${BASE}/?export=1`);
    await page.waitForSelector('.retire-modal');
    assert.equal(new URL(page.url()).searchParams.has('export'), false);
    assert.deepEqual((await page.locator('.retire-person-name').allInnerTexts()).sort(), NAMES);
    link = await page.getAttribute('#retire-handoff', 'href');
    assert.ok(link.startsWith(`${OBC_ORIGIN}/people#import=`));
    await shot(page, '2-bring');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#retire-download')]);
    file = `${await download.path()}`;
    assert.match(download.suggestedFilename(), /^open-human-design-people-[\d-]+\.json$/);
    await noOverflow(page);
  });

  if (OBC) await check(`${size}: Open Birth Chart previews them, imports them, and a second time finds no one new`, async () => {
    const obc = await ctx.newPage();
    watch(obc);
    const sent = [];
    obc.on('request', r => sent.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() || ''}`));
    const cards = () => obc.locator('.person-card strong').allInnerTexts();
    const modal = '[data-modal="import-people"]';

    await obc.goto(link.replace(OBC_ORIGIN, OBC));
    await obc.waitForSelector(modal);
    assert.equal(new URL(obc.url()).hash, '', 'birth details stay out of the address');
    assert.match(await obc.innerText('[data-role="import-summary"]'), /^4 ready$/);
    assert.deepEqual(await cards(), [], 'nothing is saved before Import');
    await noOverflow(obc);
    await shot(obc, '3-obc-preview');
    await obc.click('[data-action="import-confirm"]');
    await obc.waitForSelector('.person-card');
    assert.deepEqual((await cards()).sort(), NAMES);
    await shot(obc, '4-obc-people');

    const saved = await obc.evaluate(() => JSON.parse(localStorage.getItem('obc_people_v1')));
    const of = (name) => saved.find(p => p.name === name);
    assert.deepEqual(of('Devon Example').time, { certainty: 'unknown' });
    assert.equal(of('Devon Example').utcOffset, 5.5);
    assert.deepEqual(of('Maya Example').time, { certainty: 'exact', time: '09:15' });
    const noor = of('Noor Example');
    assert.deepEqual([noor.lat, noor.iana, noor.place], [40.015, 'America/Denver', PLACED.location.name]);
    assert.ok(saved.every(p => !p.aiAccess && !p.isSelf));
    assert.deepEqual(sent.filter(s => /Example|1988-04-12/.test(decodeURIComponent(s))), [], 'no request carries them');

    await obc.click('[data-action="import-people"]');
    await obc.setInputFiles('[data-field="import-file"]', file);
    await obc.waitForSelector('[data-warning="duplicate"]');
    assert.match(await obc.innerText('[data-role="import-summary"]'), /^0 ready · 4 duplicates$/);
    assert.ok(await obc.isDisabled('[data-action="import-confirm"]'));
    await obc.keyboard.press('Escape');

    await obc.reload();
    await obc.waitForSelector('.person-card');
    assert.equal(await obc.locator(modal).count(), 0, 'a reload does not ask again');
    assert.equal((await cards()).length, 4);
    await obc.locator('.person-card', { hasText: 'Maya Example' }).getByText('View Chart').click();
    await obc.waitForSelector('main svg');
  });

  await check(`${size}: no script errors or blocked content`, async () => assert.deepEqual(errors, []));
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} FAILED` : `\nAll passed${OBC ? '' : ' (this site only: set OBC_URL for the whole journey)'}`);
process.exit(failures ? 1 : 0);
