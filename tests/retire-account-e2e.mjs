#!/usr/bin/env node
/**
 * "Bring your people" for someone signed in: nobody in the account is left behind without a word.
 * Real Worker, local D1, real sign-in links, made-up people. Only the slow and failed answers are staged.
 *
 *   npm run build && npx wrangler d1 migrations apply open-human-design --local
 *   npx wrangler dev --local --port 8791 --local-upstream 127.0.0.1:8791 > /tmp/wr.log
 *   node tests/retire-account-e2e.mjs http://127.0.0.1:8791 /tmp/wr.log     (at most once a minute: sign-in emails are limited)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { localOrigin, readMail, signInLink } from './helpers/local-worker.mjs';

const [address, WLOG] = process.argv.slice(2);
if (!address || !WLOG) throw new Error('usage: retire-account-e2e.mjs LOCAL_BASE WRANGLER_LOG');
const BASE = localOrigin(address);
const A = `a-${Date.now()}@example.test`;
const B = `b-${Date.now()}@example.test`;

let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`✔ ${name}`); }
  catch (err) { failures++; console.error(`✖ ${name}\n  ${err.message || err}`); }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', headless: true });
const device = async () => {
  const page = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
  page.setDefaultTimeout(10000);
  return page;
};

async function signIn(page, email) {
  await page.goto(BASE);
  await page.click('#sync-button');
  await page.goto(await requestLink(page, email));
  await page.click('a:has-text("Sign in")');
  await synced(page);
}
async function requestLink(page, email) {
  const from = readFileSync(WLOG, 'utf8').length;
  await page.fill('#sync-email', email);
  await page.click('#sync-form button');
  let mail;
  for (let i = 0; i < 50 && !mail; i++) {
    await page.waitForTimeout(200);
    mail = readMail(WLOG, from);
  }
  assert.ok(mail, 'no sign-in email came');
  return signInLink(mail, BASE);
}
const synced = async (page) => {
  await page.waitForFunction(() => /Synced/.test(document.querySelector('#sync-button')?.textContent));
  await page.waitForLoadState('networkidle');
};
async function savePerson(page, name, date) {
  if (await page.isHidden('#birth-form')) await page.selectOption('#people-switcher', '__new');
  if (await page.isHidden('#manual-tz-wrap')) await page.click('#manual-tz-toggle');
  await page.fill('#birth-name', name);
  await page.fill('#birth-date', date);
  await page.fill('#birth-time', '10:00');
  await page.fill('#manual-tz', '5.5');
  await page.click('#birth-form button[type=submit]');
  await page.waitForSelector('#chart-view:not(.hidden) .bodygraph-svg');
  await page.waitForTimeout(2500); // the push waits 2 s
  await page.waitForLoadState('networkidle');
}
const names = (page) => page.locator('.retire-person-name').allInnerTexts();
const settled = (page) => page.waitForFunction(() => {
  const text = document.querySelector('.retire-modal')?.innerText;
  return text && !/Checking your account/.test(text);
});
async function downloaded(page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#retire-download')]);
  return JSON.parse(readFileSync(await file.path(), 'utf8')).people;
}
const linked = async (page) => JSON.parse(decodeURIComponent((await page.getAttribute('a#retire-handoff', 'href')).split('#import=')[1])).people;

// B's people were saved on another device, before A ever synced in the shared browser.
const other = await device();
await signIn(other, B);
await savePerson(other, 'Bea Example', '1990-01-02');
await other.goto('about:blank'); // or its own syncs keep her looking new

const shared = await device();
await signIn(shared, A);
await savePerson(shared, 'Abe Example', '1991-03-04');
await shared.click('#sync-button');
await shared.click('#sign-out');
await shared.waitForFunction(() => document.querySelector('#sync-button')?.textContent === 'Sync');
await signIn(shared, B);

await check('another account signed in here before: this account\'s older people come too, with their UTC offset', async () => {
  await shared.goto(`${BASE}/?export=1`);
  await settled(shared);
  assert.deepEqual((await names(shared)).sort(), ['Abe Example', 'Bea Example']);
  for (const people of [await downloaded(shared), await linked(shared)]) {
    assert.deepEqual(people.map(p => [p.name, p.date, p.utcOffset]).sort(), [['Abe Example', '1991-03-04', 5.5], ['Bea Example', '1990-01-02', 5.5]]);
  }
});

await check('looking does not put one account\'s people into the other', async () => {
  const { changes } = await (await shared.context().request.post(`${BASE}/api/sync`, { headers: { origin: BASE }, data: { since: '', changes: [] } })).json();
  assert.deepEqual(changes.map(c => c.name), ['Bea Example']);
});

await check('neither the link nor the file can be taken until the account has answered', async () => {
  let answer;
  const held = new Promise((resolve) => { answer = resolve; });
  await shared.route('**/api/sync', async (route) => { await held; await route.continue(); });
  await shared.goto(`${BASE}/?export=1`);
  await shared.waitForSelector('.retire-person-name');
  await shared.waitForTimeout(500);
  assert.match(await shared.innerText('.retire-modal'), /Checking your account/);
  assert.equal(await shared.locator('.retire-modal a[href*="#import="]').count(), 0, 'no link yet');
  assert.ok(await shared.isDisabled('#retire-handoff'), 'link button is off');
  assert.ok(await shared.isDisabled('#retire-download'), 'file button is off');
  answer();
  await shared.waitForSelector('a#retire-handoff');
  assert.ok(await shared.isEnabled('#retire-download'));
  assert.deepEqual((await names(shared)).sort(), ['Abe Example', 'Bea Example']);
  await shared.unroute('**/api/sync');
});

await check('nor before we know whether anyone is signed in', async () => {
  let answer;
  const held = new Promise((resolve) => { answer = resolve; });
  await shared.route('**/api/auth/get-session', async (route) => { await held; await route.continue(); });
  await shared.goto(`${BASE}/?export=1`);
  await shared.waitForSelector('.retire-person-name');
  assert.ok(await shared.isDisabled('#retire-download'));
  answer();
  await shared.waitForSelector('a#retire-handoff');
  await shared.unroute('**/api/auth/get-session');
});

await check('when the account can\'t be read it says so, lets them go on, and Try again brings everyone', async () => {
  await shared.route('**/api/sync', (route) => route.fulfill({ status: 500, body: '{}' }));
  await shared.goto(`${BASE}/?export=1`);
  await shared.waitForSelector('#retire-retry');
  assert.match(await shared.innerText('.retire-modal'), /may be missing/);
  assert.ok(await shared.isEnabled('#retire-download'));
  await shared.unroute('**/api/sync');
  await shared.click('#retire-retry');
  await shared.waitForFunction(() => /Bea Example/.test(document.querySelector('.retire-modal').innerText));
  assert.equal(await shared.locator('#retire-retry').count(), 0);
});

await check('a failed sign-in check is not taken for signed out', async () => {
  await shared.route('**/api/auth/get-session', (route) => route.fulfill({ status: 500, body: '{}' }));
  await shared.route('**/api/sync', (route) => route.abort());
  await shared.goto(`${BASE}/?export=1`);
  await shared.waitForSelector('#retire-retry');
  assert.match(await shared.innerText('.retire-modal'), /may be missing/);
  await shared.unroute('**/api/sync');
  await shared.click('#retire-retry');
  await shared.waitForSelector('a#retire-handoff');
  assert.deepEqual((await linked(shared)).map(p => p.name).sort(), ['Abe Example', 'Bea Example']);
  await shared.unroute('**/api/auth/get-session');
});

await check('signed out, with a failed sign-in check: offers Sign in, not a retry that can never work', async () => {
  const page = await device();
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto(`${BASE}/?export=1`);
  await settled(page);
  assert.equal(await page.locator('#retire-retry').count(), 0);
  await page.click('#retire-open-sync');
  assert.ok(await page.isVisible('#sync-email'));
});

let eli; // signed in, with one person
await check('people saved before signing in reach the account even when the first sync fails', async () => {
  const page = await device();
  await page.goto(BASE);
  eli = page;
  await savePerson(page, 'Eli Example', '1994-09-10');
  await page.route('**/api/sync', (route) => route.abort());
  await signIn(page, `e-${Date.now()}@example.test`);
  await page.unroute('**/api/sync');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(800);
  const { changes } = await (await page.context().request.post(`${BASE}/api/sync`, { headers: { origin: BASE }, data: { since: '', changes: [] } })).json();
  assert.deepEqual(changes.map(c => c.name), ['Eli Example']);
});

await check('someone deleted on another device is not taken along, though this browser still has them', async () => {
  const api = `${BASE}/api/sync`;
  const { changes: [{ id }] } = await (await eli.context().request.post(api, { headers: { origin: BASE }, data: { since: '', changes: [] } })).json();
  const at = new Date().toISOString();
  await eli.route('**/api/auth/get-session', (route) => route.fulfill({ status: 500, body: '{}' })); // so no sync here
  await eli.context().request.post(api, { headers: { origin: BASE }, data: { since: at, changes: [{ id, deletedAt: at, updatedAt: at }] } });
  await eli.goto(`${BASE}/?export=1`);
  await settled(eli);
  assert.match(await eli.evaluate(() => localStorage.getItem('natalengine_profiles')), /Eli Example/);
  assert.match(await eli.innerText('.retire-modal'), /Nobody is saved in this browser or your account/);
  await eli.unroute('**/api/auth/get-session');
});

await check('signed out in another tab: Sign in opens a form that works, not "Signed in as"; then this tab knows', async () => {
  await eli.unroute('**/api/auth/get-session');
  await eli.goto(BASE);
  await synced(eli);
  await eli.context().request.post(`${BASE}/api/auth/sign-out`, { headers: { origin: BASE }, data: {} });
  await eli.click('#retire-bring-people');
  await eli.click('#retire-open-sync');
  assert.doesNotMatch(await eli.innerText('#sync-popover'), /Signed in as/);
  assert.equal(await eli.innerText('#sync-button'), 'Sync');
  const link = await requestLink(eli, `f-${Date.now()}@example.test`);
  assert.match(await eli.innerText('#sync-status'), /Check your email/);
  const tab = await eli.context().newPage(); // where the email's link opens
  await tab.goto(link);
  await tab.click('a:has-text("Sign in")');
  await synced(tab);
  await eli.click('#retire-bring-people');
  await settled(eli);
  assert.match(await eli.innerText('.retire-modal'), /or your account/);
  assert.equal(await eli.locator('#retire-open-sync').count(), 0);
});

await check('an account with more people than this browser can hold (50) goes over whole', async () => {
  const changes = Array.from({ length: 60 }, (_, i) => ({
    id: `many-${i}`, name: `Many ${i}`, birthDate: '1980-05-06', birthTime: '08:00', updatedAt: new Date().toISOString()
  }));
  await other.context().request.post(`${BASE}/api/sync`, { headers: { origin: BASE }, data: { since: '', changes } });
  await other.goto(`${BASE}/?export=1`);
  await settled(other);
  assert.equal((await downloaded(other)).length, 61);
  // The rest stay in the account; the sync itself still finishes, or it would send everyone again each time.
  await other.evaluate(() => localStorage.removeItem('ohd-sync-cursor'));
  await other.goto(`${BASE}/?export=1`);
  await settled(other);
  await other.waitForLoadState('networkidle');
  assert.ok(await other.evaluate(() => localStorage.getItem('ohd-sync-cursor')), 'the sync finished');
  assert.equal(await other.locator('#retire-retry').count(), 0);
});

await check('an empty entry among the saved people hides nobody, and the next save loses nobody', async () => {
  const page = await device();
  await page.goto(BASE);
  await savePerson(page, 'Cy Example', '1992-05-06');
  await page.evaluate(() => {
    const key = 'natalengine_profiles';
    localStorage.setItem(key, JSON.stringify([null, ...JSON.parse(localStorage.getItem(key))]));
  });
  await page.goto(`${BASE}/?export=1`);
  await settled(page);
  assert.deepEqual(await names(page), ['Cy Example']);
  assert.deepEqual((await downloaded(page)).map(p => p.name), ['Cy Example']);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getElementById('app').inert), false);
  await savePerson(page, 'Di Example', '1993-07-08');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('natalengine_profiles')).map(p => p.name)), ['Cy Example', 'Di Example']);
});

await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
