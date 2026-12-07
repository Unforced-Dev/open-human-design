/**
 * Ask Your Chart (Open Beta), the browser half: the request the view sends
 * must pass the Worker's own validator, answers are escaped before they are
 * laid out, starter questions come from the person's real chart, and every
 * failure has a calm message (pointing at MCP when the guide can't answer).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeChart } from '../src/lib/chartdata.js';
import { guideRequest, windowMessages, starterPrompts, formatAnswer, guideError, MAX_TURNS } from '../src/lib/guide.js';
import { validateGuideRequest, MAX_TURNS as SERVER_TURNS } from '../worker/guide.js';

const SAM = { name: 'Sam', birthDate: '1990-06-15', birthTime: '14:30', timeUnknown: false, timezone: -6, location: { lat: 39.74, lon: -104.98, name: 'Denver' } };
const ALEX = { name: 'Alex', birthDate: '1985-03-20', birthTime: '12:00', timeUnknown: true, timezone: 1, location: null };

test('the request the view builds passes the Worker validator, unchanged in meaning', () => {
  assert.equal(MAX_TURNS, SERVER_TURNS);
  const body = guideRequest({
    birth: SAM, compareBirth: ALEX, lenses: ['human_design', 'tropical', 'astrocartography'], houseSystem: 'placidus',
    place: { lat: 38.72, lon: -9.14, name: 'Lisbon' }, messages: [{ role: 'user', content: 'What is my type?' }]
  });
  const v = validateGuideRequest(JSON.parse(JSON.stringify(body)));
  assert.ok(v.ok, v.error);
  assert.deepEqual(v.value.birth, { birthDate: '1990-06-15', birthTime: '14:30', birthHour: 14.5, timeUnknown: false, utcOffset: -6, lat: 39.74, lon: -104.98, name: 'Sam' });
  assert.equal(v.value.compareBirth.timeUnknown, true);
  assert.equal(v.value.compareBirth.lat, null);
  assert.equal(v.value.houseSystem, 'placidus');
  assert.deepEqual(v.value.location, { lat: 38.72, lon: -9.14, name: 'Lisbon' });
});

test('a long conversation sends the last turns that fit, starting with a question', () => {
  const msgs = [];
  for (let i = 0; i < 8; i++) msgs.push({ role: 'user', content: `q${i}` }, { role: 'assistant', content: `a${i}` });
  msgs.push({ role: 'user', content: 'q8' });
  const w = windowMessages(msgs);
  assert.ok(w.length <= MAX_TURNS);
  assert.equal(w[0].role, 'user');
  assert.equal(w.at(-1).content, 'q8');
  const v = validateGuideRequest(guideRequest({ birth: SAM, lenses: ['human_design'], houseSystem: 'whole-sign', messages: msgs }));
  assert.ok(v.ok, v.error);
});

test('answers are escaped, then laid out as paragraphs and lists', () => {
  const html = formatAnswer('Hi <img src=x onerror=alert(1)> **there**\n\n- one <b>\n- two\n\n1. first\n2. second\n\n### Heading\n\n<script>alert(1)</script>');
  assert.ok(!/<img|<script|<b>/i.test(html), html);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('<strong>there</strong>'));
  assert.ok(html.includes('<ul><li>one &lt;b&gt;</li><li>two</li></ul>'));
  assert.ok(html.includes('<ol><li>first</li><li>second</li></ol>'));
  assert.ok(html.includes('<p class="ga-head">Heading</p>'));
  assert.equal(formatAnswer('a\nb'), '<p>a<br>b</p>');
  assert.equal(formatAnswer('**<i>x</i>**'), '<p><strong>&lt;i&gt;x&lt;/i&gt;</strong></p>');
});

test('four starter questions, grounded in the real chart and the lenses on', () => {
  const current = computeChart(SAM);
  const now = new Date('2026-12-06T12:00:00Z');
  const hd = starterPrompts(current, ['human_design', 'gene_keys'], { now });
  assert.equal(hd.length, 4);
  assert.ok(hd[0].includes(current.chart.type.name) && hd[0].includes(current.chart.authority.name));
  assert.ok(hd.some(q => q.includes(current.geneKeys.lifeWork.shadow)), hd.join(' | '));

  const weave = starterPrompts(current, ['human_design', 'tropical', 'sidereal'], { now, compareName: 'Alex' });
  assert.equal(weave.length, 4);
  assert.ok(weave.some(q => /Gemini Sun/.test(q)), weave.join(' | '));
  assert.ok(weave.some(q => /dasha until \d{4}/.test(q)), weave.join(' | '));
  assert.ok(weave.some(q => q.includes('Alex')));
  assert.equal(new Set(weave).size, 4);

  const place = starterPrompts(current, ['astrocartography'], { now, placeName: 'Lisbon' });
  assert.equal(place.length, 4);
  assert.ok(place.some(q => q.includes('Lisbon')));
});

test('every failure gets a calm message; limits and outages point to MCP', () => {
  const resting = guideError(429, { error: 'resting', message: 'The guide is resting until tomorrow.' });
  assert.deepEqual(resting, { message: 'The guide is resting until tomorrow.', mcp: true });
  const limited = guideError(429, { error: 'rate_limited', message: 'A lot of questions at once.', retry_after_s: 41.2 });
  assert.equal(limited.message, 'A lot of questions at once. You can ask again in about 42 seconds.');
  assert.ok(limited.mcp);
  assert.match(guideError(429, { error: 'rate_limited', retry_after_s: 1800 }).message, /about 30 minutes/);
  assert.ok(guideError(503, { error: 'not_configured', message: "The Open Beta AI guide isn't connected on this server yet." }).mcp);
  assert.equal(guideError(400, { message: 'messages[0] is too long' }).mcp, false);
  assert.match(guideError(0, null).message, /Couldn't reach the guide/);
  assert.deepEqual(guideError(-1, null), { message: 'The guide took too long to answer. Try again in a minute.', mcp: true });
  assert.match(guideError(502, null).message, /couldn't answer/);
});

test('a long earlier answer is cut to what the Worker takes back, so follow-ups still go through', () => {
  const msgs = [{ role: 'user', content: 'q1' }, { role: 'assistant', content: 'x'.repeat(9000), mode: 'live' }, { role: 'user', content: 'q2' }];
  const body = guideRequest({ birth: SAM, lenses: ['human_design'], houseSystem: 'whole-sign', messages: msgs });
  assert.deepEqual(Object.keys(body.messages[1]), ['role', 'content']);
  const v = validateGuideRequest(body);
  assert.ok(v.ok, v.error);
});

test('a long non-Latin conversation stays under the byte cap and never splits an emoji', () => {
  const msgs = [];
  for (let i = 0; i < 5; i++) msgs.push({ role: 'user', content: 'あ'.repeat(1500) }, { role: 'assistant', content: `${'и'.repeat(3998)}😀😀` });
  msgs.push({ role: 'user', content: 'Последний вопрос?' });
  const body = guideRequest({ birth: SAM, lenses: ['human_design'], houseSystem: 'whole-sign', messages: msgs });
  assert.ok(new TextEncoder().encode(JSON.stringify(body)).length <= 32 * 1024);
  assert.equal(body.messages[0].role, 'user');
  assert.equal(body.messages.at(-1).content, 'Последний вопрос?');
  for (const m of body.messages) assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(m.content), 'lone high surrogate');
  assert.ok(validateGuideRequest(JSON.parse(JSON.stringify(body))).ok);
});
