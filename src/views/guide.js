/**
 * Ask Your Chart (Open Beta) — a calm, book-like conversation about the
 * person on screen, through the lenses they pick. The Worker computes the
 * chart from birth data and asks the AI (POST /api/guide); answers come back
 * as plain text and are escaped here before they are laid out.
 *
 * Next to it, always: connect your own Claude or ChatGPT through MCP, free.
 */

import { esc } from '../lib/format.js';
import { getCurrentChart } from './chart.js';
import { listPeople, getPerson, birthFromPerson } from '../lib/people.js';
import { createPlaceSearch } from '../lib/placesearch.js';
import { getPreferences, LENS_IDS, LENS_LABELS, isLens } from '../lib/preferences.js';
import { guideRequest, starterPrompts, formatAnswer, guideError, cut, MAX_QUESTION_CHARS } from '../lib/guide.js';

const API = import.meta.env.VITE_OHD_API_BASE; // undefined = static build, no server
const hasServer = API !== undefined;

let openConnect = () => {};
let state = null; // { key, messages, lenses, compareId, place, busy, note }
let placeSearch = null;

const personKey = (birth) => birth.id || `${birth.birthDate} ${birth.birthTime} ${birth.location?.lat ?? ''} ${birth.location?.lon ?? ''}`;

/** Lenses a conversation starts with: the one on screen first, then the Self preference. */
function seedLenses(lens) {
  const self = getPreferences().contextLenses.self;
  const list = [...new Set([...(isLens(lens) ? [lens] : []), ...self])];
  return list.length ? list : ['human_design'];
}

/** Called before showing the view: `lens` pre-selects the lens the person was looking at. */
export function openGuide({ lens = null } = {}) {
  const current = getCurrentChart();
  if (!current) return;
  const key = personKey(current.birth);
  if (!state || state.key !== key) state = freshState(key, lens);
  else if (lens && !state.messages.length) state.lenses = seedLenses(lens);
}

function freshState(key, lens = null) {
  return { key, id: Symbol('conversation'), messages: [], lenses: seedLenses(lens), compareId: '', place: null, busy: false, note: null };
}

export function setupGuideView({ onConnect } = {}) {
  openConnect = onConnect || openConnect;
  const view = document.getElementById('guide-view');
  view.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-guide-lens]');
    if (chip) return toggleLens(chip.dataset.guideLens);
    const starter = e.target.closest('[data-starter]');
    if (starter) return ask(starter.dataset.starter);
    if (e.target.closest('[data-guide-connect]')) {
      e.stopPropagation(); // the header popover closes on outside clicks; this one opens it
      return openConnect();
    }
    if (e.target.closest('[data-guide-new]') && !state.busy) {
      state = freshState(state.key);
      return renderGuideView();
    }
  });
  view.addEventListener('change', (e) => {
    if (e.target.id === 'guide-compare') {
      state.compareId = e.target.value;
      renderGuideView({ keepForm: true });
    }
  });
  view.addEventListener('submit', (e) => {
    if (e.target.id !== 'guide-form') return;
    e.preventDefault();
    const box = document.getElementById('guide-question');
    const q = box.value.trim();
    if (q) ask(q);
  });
  view.addEventListener('keydown', (e) => {
    // Enter sends, Shift+Enter is a new line (as in most chat boxes).
    if (e.target.id === 'guide-question' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      document.getElementById('guide-form').requestSubmit();
    }
  });
}

function toggleLens(id) {
  if (!isLens(id) || state.busy) return;
  const on = state.lenses.includes(id);
  if (on && state.lenses.length === 1) return; // at least one lens
  state.lenses = on ? state.lenses.filter(l => l !== id) : LENS_IDS.filter(l => l === id || state.lenses.includes(l));
  renderGuideView({ keepForm: true });
  document.querySelector(`[data-guide-lens="${id}"]`)?.focus();
}

function comparePerson(current) {
  if (!state.compareId) return null;
  const p = getPerson(state.compareId);
  if (!p || p.id === current.birth.id) return null;
  return birthFromPerson(p);
}

async function ask(question) {
  const current = getCurrentChart();
  if (!current || state.busy || !hasServer) return;
  const q = cut(question, MAX_QUESTION_CHARS);
  state.messages.push({ role: 'user', content: q });
  state.busy = true;
  state.note = null;
  renderGuideView();
  const body = guideRequest({
    birth: current.birth,
    compareBirth: comparePerson(current),
    lenses: state.lenses,
    houseSystem: getPreferences().houseSystem,
    place: state.lenses.includes('astrocartography') ? state.place : null,
    messages: state.messages
  });
  const conversation = state.id;
  let status = 0, data = null;
  try {
    const res = await fetch(`${API || ''}/api/guide`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout?.(45000) // the Worker gives the gateway 30 s
    });
    status = res.status;
    data = await res.json().catch(() => null);
  } catch (err) {
    status = err?.name === 'TimeoutError' ? -1 : 0;
  }
  if (!state || state.id !== conversation) return; // a new person or conversation since we asked
  state.busy = false;
  if (status === 200 && data?.ok && typeof data.answer === 'string') {
    state.messages.push({
      role: 'assistant', content: data.answer,
      mode: data.mode, disclaimer: typeof data.disclaimer === 'string' ? data.disclaimer : null,
      remaining: data.remaining || null
    });
  } else {
    state.messages.pop(); // not answered: the question goes back in the box
    state.note = { ...guideError(status, data), question: q };
  }
  renderGuideView();
  const thread = document.getElementById('guide-thread');
  thread?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  if (state.note) document.getElementById('guide-question')?.focus();
}

export function renderGuideView({ keepForm = false } = {}) {
  const current = getCurrentChart();
  const view = document.getElementById('guide-view');
  if (!current || !view) return;
  openGuide();
  const { birth, chart } = current;
  const draft = keepForm ? document.getElementById('guide-question')?.value : null;
  const others = listPeople().filter(p => p.id !== birth.id);
  if (state.compareId && !others.some(p => p.id === state.compareId)) state.compareId = '';
  const compare = comparePerson(current);
  const wantsPlace = state.lenses.includes('astrocartography');
  const starters = starterPrompts(current, state.lenses, { compareName: compare?.name || null, placeName: wantsPlace ? state.place?.name : null });
  const lastAnswer = [...state.messages].reverse().find(m => m.role === 'assistant');
  const who = birth.name || 'This chart';

  view.innerHTML = `
    <div class="view-container guide">
      <header class="guide-head">
        <h2 class="view-title">Ask your chart <span class="beta-pill">Open Beta</span></h2>
        <p class="view-subtitle">Plain answers from your own placements. The app works out the chart; the AI only explains it.</p>
      </header>

      <div class="guide-context" aria-label="What the guide reads">
        <p class="gc-person"><strong>${esc(who)}</strong> · ${esc(chart.type.name)} ${esc(chart.profile.numbers)} · ${esc(chart.authority.name)}${birth.timeUnknown ? ' · <em>time unknown</em>' : ''}</p>
        <div class="gc-row">
          <span class="gc-label" id="guide-lenses-label">Lenses</span>
          <div class="lp-chips" role="group" aria-labelledby="guide-lenses-label">
            ${LENS_IDS.map(id => {
              const on = state.lenses.includes(id);
              return `<button type="button" class="lp-chip ${on ? 'on' : ''}" data-guide-lens="${id}" aria-pressed="${on}"${on && state.lenses.length === 1 ? ' aria-disabled="true" title="Keep at least one lens"' : ''}>${esc(LENS_LABELS[id])}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="gc-row gc-extra">
          ${others.length ? `<label class="gc-field">Compare with
            <select id="guide-compare">
              <option value="">No one</option>
              ${others.map(p => `<option value="${esc(p.id)}" ${p.id === state.compareId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select></label>` : ''}
          <div class="gc-field gc-place" ${wantsPlace ? '' : 'hidden'}><span>Place</span><div id="guide-place"></div></div>
        </div>
      </div>

      <div id="guide-thread" class="guide-thread" aria-live="polite">
        ${state.messages.length ? state.messages.map(m => m.role === 'user'
          ? `<div class="gm gm-q"><span class="gm-label">You asked</span><p>${esc(m.content)}</p></div>`
          : `<article class="gm gm-a">${formatAnswer(m.content)}
              <p class="gm-foot">${m.mode === 'mock' ? '<span class="gm-preview">Preview mode — live AI connects on launch.</span> ' : ''}${m.disclaimer ? esc(m.disclaimer) : ''}</p>
            </article>`).join('') : `
          <div class="guide-starters">
            <p class="gs-label">Start with one of these, or ask your own</p>
            ${starters.map(q => `<button type="button" class="gs-q" data-starter="${esc(q)}">${esc(q)}</button>`).join('')}
          </div>`}
        ${state.busy ? '<p class="gm gm-wait">Reading your chart…</p>' : ''}
      </div>

      ${state.note ? `<div class="guide-note" role="status"><p>${esc(state.note.message)}</p>
        ${state.note.mcp ? '<p><button type="button" class="link-button" data-guide-connect>Connect your own AI for free instead →</button></p>' : ''}</div>` : ''}

      ${hasServer ? `
      <form id="guide-form" class="guide-form">
        <label class="visually-hidden" for="guide-question">Your question</label>
        <textarea id="guide-question" rows="2" maxlength="${MAX_QUESTION_CHARS}" placeholder="Ask about ${esc(who === 'This chart' ? 'this chart' : `${who}'s chart`)}…" ${state.busy ? 'disabled' : ''}></textarea>
        <div class="gf-actions">
          ${state.messages.length && !state.busy ? '<button type="button" class="link-button" data-guide-new>New conversation</button>' : '<span></span>'}
          <button type="submit" class="btn-primary" ${state.busy ? 'disabled' : ''}>Ask</button>
        </div>
        ${lastAnswer?.remaining?.hour != null ? `<p class="gf-left">${esc(String(lastAnswer.remaining.hour))} questions left this hour</p>` : ''}
      </form>` : `
      <div class="guide-note"><p>Ask your chart runs on openhumandesign.com. This copy of the app has no server, so connect your own AI instead.</p></div>`}

      <aside class="guide-mcp">
        <p class="gmcp-title">Already use Claude or ChatGPT?</p>
        <p>Connect your charts through MCP for free, and ask in the AI you already know.</p>
        <button type="button" class="link-button" data-guide-connect>How to connect →</button>
      </aside>
    </div>`;

  const box = document.getElementById('guide-question');
  if (box) box.value = draft ?? state.note?.question ?? '';
  placeSearch?.destroy?.();
  placeSearch = null;
  if (wantsPlace) {
    placeSearch = createPlaceSearch(document.getElementById('guide-place'), {
      placeholder: state.place?.name || 'A city to ask about',
      manualOffset: false,
      onPick: (p) => {
        state.place = { lat: p.latitude, lon: p.longitude, name: p.label };
        renderGuideView({ keepForm: true });
      }
    });
  }
}
