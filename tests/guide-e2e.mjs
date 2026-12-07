#!/usr/bin/env node
/**
 * End-to-end check of the T-598 backend against a LOCAL `wrangler dev`:
 * a real better-auth session, a real OAuth (S256) grant, real local D1, and
 * a stand-in haiku-gateway on 127.0.0.1 that records what the Worker sends.
 *
 *   npm run build
 *   npx wrangler d1 migrations apply open-human-design --local
 *   # .dev.vars needs any BETTER_AUTH_SECRET
 *   # mock:          npx wrangler dev --port 8797 --var AI_GUIDE_MODE:mock > /tmp/wr.log
 *   # live:          npx wrangler dev --port 8797 --var AI_GATEWAY_URL:http://127.0.0.1:8798 --var AI_GATEWAY_KEY:local-test-key > /tmp/wr.log
 *   # unconfigured:  npx wrangler dev --port 8797 > /tmp/wr.log
 *   node tests/guide-e2e.mjs http://127.0.0.1:8797 /tmp/wr.log mock|live|unconfigured
 *
 * Exit code = number of failed checks.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const B = process.argv[2] || 'http://127.0.0.1:8797';
const WLOG = process.argv[3];
const MODE = process.argv[4] || 'mock';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(B + '/')) { console.error('local targets only'); process.exit(2); }
if (!WLOG) { console.error('usage: guide-e2e.mjs BASE WRANGLER_LOG mock|live|unconfigured'); process.exit(2); }

// `wrangler d1 execute` (used below to set a plan and read usage) makes
// wrangler dev drop idle keep-alive sockets; a request sent on one never
// reaches the Worker, so it is safe to send once more.
const fetch = async (...args) => {
  try { return await globalThis.fetch(...args); } catch (e) {
    if (e.cause?.code !== 'UND_ERR_SOCKET') throw e;
    await new Promise(r => setTimeout(r, 300));
    return globalThis.fetch(...args);
  }
};

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const b64u = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const d1 = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'open-human-design', '--local', '--json', '--command', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

// --- stand-in gateway ----------------------------------------------------------
const seen = [];
const gw = createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const parsed = JSON.parse(body || '{}');
    seen.push({ method: req.method, url: req.url, headers: req.headers, body: parsed });
    res.setHeader('content-type', 'application/json');
    if (parsed.messages?.at(-1)?.content?.endsWith('[QUESTION]\nrest please')) {
      res.statusCode = 429;
      return res.end(JSON.stringify({ ok: false, error: 'resting', message: 'The guide is resting until tomorrow.', retry_after_s: 3600 }));
    }
    res.end(JSON.stringify({ ok: true, answer: `Live answer for tier ${parsed.tier}.`, remaining: { hour: 4, day: 19 } }));
  });
});
await new Promise(r => gw.listen(8798, '127.0.0.1', r));

// --- helpers -------------------------------------------------------------------
async function signIn(email) {
  const before = readFileSync(WLOG, 'utf8').length;
  const send = () => fetch(`${B}/api/auth/sign-in/magic-link`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, callbackURL: '/' }) });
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
  const cookie = v.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const s = await (await fetch(`${B}/api/auth/get-session`, { headers: { cookie } })).json();
  return { cookie, userId: s.user.id };
}

async function oauthToken(cookie) {
  const reg = await (await fetch(`${B}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'guide-e2e', redirect_uris: ['http://127.0.0.1:9/cb'], token_endpoint_auth_method: 'none' }) })).json();
  const verifier = b64u(randomBytes(32));
  const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'http://127.0.0.1:9/cb', scope: 'charts:read charts:write', state: 's',
    code_challenge: b64u(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' });
  const consent = await fetch(`${B}/authorize?${q}`, { headers: { cookie } });
  const html = await consent.text();
  const click = await fetch(`${B}/authorize`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: B, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ qs: `?${q}` }) });
  const code = new URL(click.headers.get('location')).searchParams.get('code');
  const tok = await (await fetch(`${B}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: reg.client_id, redirect_uri: 'http://127.0.0.1:9/cb', code, code_verifier: verifier }) })).json();
  return { token: tok.access_token, consentHtml: html };
}

async function mcp(token, name, args) {
  const r = await fetch(`${B}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const j = await r.json();
  const text = j.result?.content?.[0]?.text || '';
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { isError: !!j.result?.isError, text, data, result: j.result };
}

const BIRTH = { birthDate: '1990-06-15', birthTime: '14:30', timeUnknown: false, timezone: -6, lat: 40, lon: -105.3, name: 'Sam' };
const guide = (body, headers = {}) => fetch(`${B}/api/guide`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B, ...headers }, body: JSON.stringify(body) });
const ask = (content = 'What stands out?') => ({ birth: BIRTH, lenses: ['human_design', 'sidereal'], messages: [{ role: 'user', content }] });

// --- 1. grounding reference ----------------------------------------------------------
{
  const r = await fetch(`${B}/api/guide-context.txt`);
  const t = await r.text();
  check('guide-context.txt is text/plain, cached, < 12 KB, carries security headers',
    r.status === 200 && r.headers.get('content-type') === 'text/plain; charset=utf-8' && r.headers.get('cache-control') === 'public, max-age=3600'
      && t.length < 12 * 1024 && !!r.headers.get('content-security-policy') && !!r.headers.get('strict-transport-security'),
    { status: r.status, bytes: t.length });
}

// --- 2. /api/guide, anonymous ------------------------------------------------------
{
  const r = await guide(ask());
  const j = await r.json();
  if (MODE === 'unconfigured') {
    check('unconfigured server: 503 not_configured, never mock text', r.status === 503 && j.error === 'not_configured' && /isn't connected/.test(j.message), j);
  } else if (MODE === 'mock') {
    check('mock mode: computed answer, tier anon', r.status === 200 && j.mode === 'mock' && j.tier === 'anon' && /Manifestor/.test(j.answer) && /Purva Bhadrapada/.test(j.answer), { status: r.status, mode: j.mode, tier: j.tier });
  } else {
    const call = seen.at(-1);
    check('live mode: answer from the gateway, tier anon', r.status === 200 && j.mode === 'live' && j.answer === 'Live answer for tier anon.' && j.remaining?.day === 19, j);
    check('gateway got POST /v1/chat with Bearer key, JSON, and no Origin',
      call?.method === 'POST' && call.url === '/v1/chat' && call.headers.authorization === 'Bearer local-test-key' && /^application\/json/.test(call.headers['content-type']) && !call.headers.origin,
      { url: call?.url, origin: call?.headers.origin ?? null });
    check('gateway body: app openhd, anon client hash, tier anon, chart context first',
      call.body.app === 'openhd' && /^anon:[0-9a-f]{32}$/.test(call.body.client) && call.body.tier === 'anon'
        && call.body.messages[0].content.startsWith('[CHART CONTEXT]\n') && call.body.messages[0].content.includes('Type: Manifestor')
        && call.body.messages[0].content.includes('Purva Bhadrapada') && call.body.messages[0].content.endsWith('[QUESTION]\nWhat stands out?'),
      { client: call.body.client, ctxChars: call.body.messages[0].content.length });
    const rest = await guide(ask('rest please'));
    const rj = await rest.json();
    check('gateway 429 "resting" passes through with Retry-After', rest.status === 429 && rj.error === 'resting' && rest.headers.get('retry-after') === '3600', rj);
  }
  const bad = await guide({ ...ask(), birth: { ...BIRTH, birthDate: '2026-02-30' } });
  check('impossible date → 400 invalid_request', bad.status === 400 && (await bad.json()).error === 'invalid_request');
  const foreign = await guide(ask(), { origin: 'https://evil.example' });
  check('foreign Origin → 403', foreign.status === 403);
  const form = await fetch(`${B}/api/guide`, { method: 'POST', headers: { 'content-type': 'text/plain', origin: B }, body: JSON.stringify(ask()) });
  check('non-JSON content type → 415', form.status === 415);
}

// --- 3. preferences ----------------------------------------------------------------------
{
  const anonGet = await fetch(`${B}/api/preferences`);
  const anonPut = await fetch(`${B}/api/preferences`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: '{}' });
  check('preferences need a session (GET and PUT → 401)', anonGet.status === 401 && anonPut.status === 401, { get: anonGet.status, put: anonPut.status });

  const me = await signIn(`guide-e2e-${Date.now()}@example.test`);
  const put = (body, extra = {}) => fetch(`${B}/api/preferences`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B, cookie: me.cookie, ...extra }, body: JSON.stringify(body) });
  const empty = await (await fetch(`${B}/api/preferences`, { headers: { cookie: me.cookie } })).json();
  check('a new account has no preferences', empty.preferences === null, empty);
  const prefs = { defaultLens: 'woven', houseSystem: 'placidus', contextLenses: { self: ['sidereal', 'gene_keys'], connection: ['tropical'] } };
  const saved = await (await put(prefs)).json();
  const back = await (await fetch(`${B}/api/preferences`, { headers: { cookie: me.cookie } })).json();
  check('PUT → GET round-trip with a server-stamped updatedAt', saved.ok && JSON.stringify(back.preferences) === JSON.stringify(saved.preferences) && !!back.preferences.updatedAt, back);
  const invalid = await put({ defaultLens: 'tarot' });
  check('invalid lens → 400', invalid.status === 400);
  const huge = await put({ defaultLens: 'woven', pad: 'x'.repeat(5000) });
  check('over 4 KB → 413', huge.status === 413);
  const csrf = await put(prefs, { origin: 'https://evil.example' });
  check('PUT from a foreign Origin → 403', csrf.status === 403);

  // --- 4. tiers with a real session -----------------------------------------------------
  if (MODE !== 'unconfigured') {
    const beta = await (await guide(ask(), { cookie: me.cookie })).json();
    check('signed in → tier beta', beta.tier === 'beta', { tier: beta.tier, mode: beta.mode });
    if (MODE === 'live') check('gateway client is user:<id> for a session', seen.at(-1).body.client === `user:${me.userId}` && seen.at(-1).body.tier === 'beta', seen.at(-1).body.client);
    d1(`INSERT INTO entitlements (user_id, plan, updated_at) VALUES ('${me.userId.replace(/'/g, '')}', 'supporter', '2026-12-06') ON CONFLICT(user_id) DO UPDATE SET plan = 'supporter'`);
    const sup = await (await guide(ask(), { cookie: me.cookie })).json();
    check('supporter plan → tier supporter', sup.tier === 'supporter', { tier: sup.tier });
    d1(`DELETE FROM entitlements WHERE user_id = '${me.userId.replace(/'/g, '')}'`);
  }

  // --- 5. MCP as that user ---------------------------------------------------------------
  const { token, consentHtml } = await oauthToken(me.cookie);
  check('consent page states the monthly allowance from the shared constant', /1,000 a month free/.test(consentHtml));
  check('OAuth S256 grant issued a token', !!token);
  const month = new Date().toISOString().slice(0, 7);
  const units = () => d1(`SELECT COALESCE(SUM(units),0) AS u FROM usage WHERE user_id = '${me.userId.replace(/'/g, '')}' AND month = '${month}'`)[0].u;
  const u0 = units();
  const noSystems = await mcp(token, 'compute_chart', { birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6, lat: 40, lon: -105.3 } });
  check('compute_chart without systems uses the saved self lenses', !noSystems.isError && JSON.stringify(noSystems.data?.lenses) === JSON.stringify({ used: ['sidereal', 'gene_keys'], from: 'saved preferences' }), noSystems.data?.lenses);
  check('house-system preference reaches the tropical lens', (await mcp(token, 'compute_chart', { birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6, lat: 40, lon: -105.3 }, systems: ['tropical'] })).data?.tropical?.houses?.system === 'placidus');
  const gp = await mcp(token, 'get_preferences', {});
  check('get_preferences returns them', gp.data?.preferences?.defaultLens === 'woven', gp.data);
  const u1 = units();
  const bad1 = await mcp(token, 'compute_chart', { birth: { birthDate: '2026-02-30', utcOffset: 0 } });
  const bad2 = await mcp(token, 'compute_chart', { birth: { birthDate: '1990-06-15', birthTime: '2:30pm', utcOffset: 0 } });
  check('bad date / 12-hour time → isError with the format', bad1.isError && bad2.isError && /YYYY-MM-DD/.test(bad1.text) && /24-hour HH:MM/.test(bad2.text));
  check('those errors cost no quota; the two good charts cost two', units() === u1 && u1 - u0 === 2, { before: u0, afterGood: u1, afterBad: units() });
  const acg = await mcp(token, 'get_astrocartography', { birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 }, locations: [{ name: 'On the line', lat: 45, lon: -127 }], orb: 1 });
  check('get_astrocartography reports the Sun MC line at a place on it', !acg.isError && acg.data.locations[0].activeLines.some(l => l.line === 'Sun MC'), acg.data?.locations?.[0]?.summary);
  const cmp = await mcp(token, 'compare_charts', { personA: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 }, personB: { birthDate: '1985-03-20', birthTime: '08:00', utcOffset: 1 }, systems: ['human_design', 'astrology', 'gene_keys'] });
  check('compare_charts with astrology + gene keys', !cmp.isError && !!cmp.data.compositeType && !!cmp.data.astrology?.score && !!cmp.data.geneKeys?.summary);
  const hdPanel = await mcp(token, 'compute_chart', { birth: { birthDate: '1990-06-15', birthTime: '14:30', utcOffset: -6 }, systems: ['human_design'] });
  check('Human Design still renders the inline bodygraph panel', hdPanel.result?.structuredContent?.svg?.startsWith('<svg') && hdPanel.result?._meta?.ui?.resourceUri === 'ui://open-human-design/chart');
}

gw.close();
console.log(`\n${failed ? `${failed} FAILED` : 'all passed'} (${MODE})`);
process.exit(failed);
