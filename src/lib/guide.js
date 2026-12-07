/**
 * Ask Your Chart (Open Beta) — the pure half of src/views/guide.js:
 * starter questions from the person's real chart, the POST /api/guide body,
 * the sliding message window, and turning an answer into safe HTML.
 *
 * No DOM, so node tests can check the escaping and the prompts.
 */

import { esc } from './format.js';
import { lensData, wovenSynthesis } from './lenses.js';

/** Turns per request (worker/guide.js MAX_TURNS): the last ones, starting with a question. */
export const MAX_TURNS = 10;
export const MAX_QUESTION_CHARS = 1500;
/** Longest earlier answer the Worker takes back (worker/guide.js MAX_ASSISTANT_CHARS). */
export const MAX_ASSISTANT_CHARS = 4000;
/** The Worker refuses bodies over 32 KB (worker/guide.js MAX_BODY_BYTES); stay under with room. */
export const MAX_BODY_BYTES = 30 * 1024;

/** Cut to at most `n` UTF-16 units without splitting a surrogate pair. */
export function cut(text, n) {
  let end = n;
  const c = text.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

/** App birth (src/lib/chartdata.js shape) → the guide's birth input. */
export function guideBirth(birth) {
  const placed = birth.location?.lat != null && birth.location?.lon != null;
  return {
    name: birth.name || undefined,
    birthDate: birth.birthDate,
    birthTime: birth.timeUnknown ? null : birth.birthTime,
    timeUnknown: !!birth.timeUnknown,
    timezone: birth.timezone ?? 0,
    lat: placed ? birth.location.lat : null,
    lon: placed ? birth.location.lon : null
  };
}

/** The last turns that fit one request, starting with a question. */
export function windowMessages(messages, max = MAX_TURNS) {
  let out = messages.slice(-max);
  while (out.length && out[0].role !== 'user') out = out.slice(1);
  // Only role and text go back; a long earlier answer is cut to what the Worker accepts.
  return out.map(m => ({
    role: m.role,
    content: m.role === 'assistant' && m.content.length > MAX_ASSISTANT_CHARS ? `${cut(m.content, MAX_ASSISTANT_CHARS - 1)}…` : m.content
  }));
}

/** The POST /api/guide body. The Worker computes the chart; we only send birth data. */
export function guideRequest({ birth, compareBirth = null, lenses, houseSystem, place = null, messages }) {
  const body = {
    birth: guideBirth(birth),
    ...(compareBirth ? { compareBirth: guideBirth(compareBirth) } : {}),
    lenses,
    houseSystem,
    ...(place ? { location: { lat: place.lat, lon: place.lon, name: place.name || undefined } } : {}),
    messages: windowMessages(messages)
  };
  // Long non-Latin conversations can pass the byte cap first: drop the oldest exchanges.
  const bytes = () => new TextEncoder().encode(JSON.stringify(body)).length;
  while (bytes() > MAX_BODY_BYTES && body.messages.length > 1) {
    let next = body.messages.slice(1);
    while (next.length > 1 && next[0].role !== 'user') next = next.slice(1);
    body.messages = next;
  }
  return body;
}

const yearOf = (iso) => new Date(iso).getUTCFullYear();

/**
 * Four starter questions built from the person's own chart and the lenses
 * on for this conversation. Plain, specific, never more than four.
 */
export function starterPrompts(current, lenses, { compareName = null, placeName = null, now = new Date() } = {}) {
  const on = new Set(lenses);
  const { chart, geneKeys } = current;
  const type = chart.type.name, authority = chart.authority.name, profile = chart.profile.numbers;
  const lw = geneKeys?.lifeWork;
  const data = lensData(current);
  let syn = null;
  const synthesis = () => (syn ||= wovenSynthesis(data, now));
  const out = [];
  const add = (q) => { if (q && !out.includes(q) && out.length < 4) out.push(q); };

  // 1. Deciding, in their own design.
  if (on.has('human_design') || on.has('woven')) add(`I'm a ${type} with ${authority}. How do I make a big decision well?`);
  else if (on.has('gene_keys') && lw) add(`What is the gift hidden in my Life's Work, Gene Key ${lw.keyLine}?`);
  else if (on.has('tropical')) add(`What do my Sun, Moon and Rising say together?`);
  else if (on.has('sidereal')) add(`What does my Moon nakshatra say about how I settle?`);

  // 2. A weave across lenses.
  const sun = (on.has('tropical') || on.has('woven')) ? synthesis().tropical.sun?.sign : null;
  if ((on.has('human_design') || on.has('woven')) && sun) add(`How does my ${sun} Sun sit with being a ${profile} ${type}?`);
  else if (on.has('gene_keys') && lw) add(`How do I move from ${lw.shadow} to ${lw.gift} in my Life's Work?`);
  else if (on.has('sidereal') && on.has('human_design')) add(`Where do my Vedic Moon and my ${authority} agree?`);

  // 3. Timing.
  const dasha = on.has('sidereal') && data.timeKnown ? synthesis().sidereal.dasha : null;
  if (dasha) add(`I'm in a ${dasha.lord} dasha until ${yearOf(dasha.endDate)}. What is it asking of me?`);
  else if (on.has('tropical')) add(`What is today's sky stirring up in my chart?`);

  // 4. Someone, or somewhere.
  if (compareName) add(`Where do ${compareName} and I meet most easily, and where do we rub?`);
  else if (placeName) add(`What would living in ${placeName} bring out in me?`);
  else if (on.has('astrocartography')) add(`Which places in the world support me most?`);

  // Fill with steady questions that fit any chart.
  add(`Which parts of me are open, and where do I take in other people's energy?`);
  add(`What's one small, practical way to live my design this week?`);
  add(`What does my ${profile} profile ask of me in work and friendship?`);
  add(`I'm a ${type} with ${authority}. How do I make a big decision well?`);
  return out;
}

/**
 * An answer (plain text from the model, or the preview summary) → HTML.
 * Everything is escaped first; then blank lines make paragraphs, "- " and
 * "1. " lines make lists, **bold** becomes <strong>, and "#" headings become
 * a quiet small heading. Nothing the model writes can become markup.
 */
export function formatAnswer(text) {
  const blocks = String(text || '').replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/);
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  return blocks.map(block => {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) return '';
    if (lines.every(l => /^[-*•]\s+/.test(l))) {
      return `<ul>${lines.map(l => `<li>${inline(l.replace(/^[-*•]\s+/, ''))}</li>`).join('')}</ul>`;
    }
    if (lines.every(l => /^\d+[.)]\s+/.test(l))) {
      return `<ol>${lines.map(l => `<li>${inline(l.replace(/^\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`;
    }
    if (lines.length === 1 && /^#{1,4}\s+/.test(lines[0])) {
      return `<p class="ga-head">${inline(lines[0].replace(/^#{1,4}\s+/, ''))}</p>`;
    }
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}

/**
 * A failed reply → { message, mcp } where mcp says whether to point at the
 * free MCP connection as the way to keep going now.
 */
export function guideError(status, body) {
  const server = typeof body?.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 300) : null;
  if (status === 429) {
    const secs = Number.isFinite(body?.retry_after_s) ? Math.max(1, Math.ceil(body.retry_after_s)) : null;
    if (body?.error === 'resting') {
      return { message: server || 'The guide is resting for now. Try again later.', mcp: true };
    }
    // With a known wait, say just that (the server's own line already says "in a moment").
    if (secs == null) return { message: server || 'A lot of questions at once. Try again in a moment.', mcp: true };
    const wait = secs < 90 ? `about ${secs} seconds` : `about ${Math.round(secs / 60)} minutes`;
    return { message: `A lot of questions at once. You can ask again in ${wait}.`, mcp: true };
  }
  if (status === 503) return { message: server || "The guide isn't connected on this server yet.", mcp: true };
  if (status === 400 || status === 413) return { message: server || 'That question could not be sent. Try a shorter one.', mcp: false };
  if (status === -1) return { message: 'The guide took too long to answer. Try again in a minute.', mcp: true };
  if (status === 0) return { message: "Couldn't reach the guide. Check your connection and try again.", mcp: false };
  return { message: server || "The guide couldn't answer just now. Try again in a minute.", mcp: false };
}
