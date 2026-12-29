/**
 * The retirement banner's "Bring your people": who is saved here, a direct link that carries them to
 * Open Birth Chart, and a file as the other way.
 */

import { listPeople } from './people.js';
import { esc } from './format.js';
import { OBC_ORIGIN, buildExport, buildHandoffUrl, exportFilename, mergePeople } from './migrate.js';

function downloadJson(data, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const personMeta = (p) => [p.birthDate, p.timeUnknown ? 'time unknown' : p.birthTime, p.location?.name].filter(Boolean).join(' · ');

export function setupRetireBanner({ syncAvailable, isSignedIn, readAccountPeople, openSync }) {
  const trigger = document.getElementById('retire-bring-people');
  let redraw = null; // set while the dialog is open

  function open() {
    if (redraw) return;
    const overlay = document.createElement('div');
    overlay.id = 'retire-modal-overlay';
    overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal retire-modal" role="dialog" aria-modal="true" aria-labelledby="retire-modal-title"></div>';
    document.body.appendChild(overlay);
    const app = document.getElementById('app');
    app.inert = true; // the page behind can't be tabbed into
    const dialog = overlay.firstElementChild;

    const close = () => {
      redraw = null;
      overlay.remove();
      app.inert = false;
      document.removeEventListener('keydown', onKey);
      trigger.focus();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    let drawn = null;
    let account = null; // unless signed out: 'checking', then 'checked', 'failed' or 'signed-out'
    let accountPeople = [];
    const checkAccount = async () => {
      account = 'checking';
      redraw?.();
      const found = await readAccountPeople();
      account = found === 'signed-out' ? found : found ? 'checked' : 'failed';
      accountPeople = Array.isArray(found) ? found : [];
      redraw?.();
    };
    redraw = () => {
      const signedIn = syncAvailable ? isSignedIn() : false; // null: not known yet
      if (signedIn && !account) { checkAccount(); return; }
      const checking = signedIn === null || account === 'checking'; // the list may still grow: nothing to take yet
      const people = mergePeople(listPeople(), accountPeople);
      const state = JSON.stringify([buildExport(people, new Date(0)), signedIn, account]);
      if (state === drawn) return; // a sync that changed nothing must not move the focus
      drawn = state;

      const noun = people.length === 1 ? 'person' : 'people';
      const link = buildHandoffUrl(people);
      const accountNote = syncAvailable && (signedIn === false || account === 'signed-out')
        ? 'Saved people to an account? <button type="button" id="retire-open-sync" class="link-button">Sign in</button> first to bring them too.'
        : account === 'failed'
          ? 'Couldn’t finish checking your account, so some of its people may be missing here. <button type="button" id="retire-retry" class="link-button">Try again</button>'
          : checking ? 'Checking your account…' : '';
      const accountLine = accountNote && `<p class="retire-modal-note" role="status">${accountNote}</p>`;
      dialog.innerHTML = `
        <div class="retire-modal-head">
          <h2 class="modal-title" id="retire-modal-title">Bring your people to Open Birth Chart</h2>
          <button type="button" class="retire-modal-close" aria-label="Close">×</button>
        </div>
        ${people.length ? `
          <p class="retire-modal-count">${people.length} ${noun} ${account === 'checked' ? 'saved in this browser or your account' : 'saved in this browser'}</p>
          <ul class="retire-people-list" tabindex="0" aria-label="Saved people">${people.map(p => `
            <li><span class="retire-person-name">${esc(p.name)}</span><span class="retire-person-meta">${esc(personMeta(p))}</span></li>`).join('')}
          </ul>
          ${accountLine}
          <p class="retire-modal-note">${link
            ? 'You’ll see them there before anything is saved. The link carries their birth details to your browser only, not to a server, so don’t share it.'
            : `That’s too many for a link. Download the file, then choose Import on the <a href="${OBC_ORIGIN}/people" target="_blank" rel="noopener">People page</a> there.`}</p>
          <div class="retire-modal-actions">
            ${link && checking ? '<button type="button" id="retire-handoff" class="btn-primary" disabled>Take them to Open Birth Chart →</button>'
              : link ? `<a id="retire-handoff" class="btn-primary retire-btn-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Take them to Open Birth Chart →</a>` : ''}
            <button type="button" id="retire-download" class="${link ? 'btn-secondary' : 'btn-primary'}"${checking ? ' disabled' : ''}>Download as a file</button>
          </div>
          <p id="retire-status" class="retire-status" role="status"></p>`
        : checking ? accountLine : `
          <p class="retire-modal-note">Nobody is saved in this browser${account === 'checked' ? ' or your account' : ''}.</p>
          ${accountLine}
          <div class="retire-modal-actions">
            <a class="btn-primary retire-btn-link" href="${OBC_ORIGIN}" target="_blank" rel="noopener">Go to Open Birth Chart →</a>
          </div>`}`;

      dialog.querySelector('.retire-modal-close').addEventListener('click', close);
      dialog.querySelector('#retire-open-sync')?.addEventListener('click', (e) => {
        e.stopPropagation(); // the sync popover closes on any click that reaches the document
        close();
        openSync();
      });
      dialog.querySelector('#retire-retry')?.addEventListener('click', checkAccount);
      dialog.querySelector('#retire-download')?.addEventListener('click', () => {
        const filename = exportFilename();
        downloadJson(buildExport(people), filename);
        dialog.querySelector('#retire-status').textContent = `Saved ${filename}. Import it on the People page at openbirthchart.com.`;
      });
      dialog.querySelector(checking ? '.retire-modal-close' : '.retire-btn-link, #retire-download').focus();
    };
    redraw();
  }

  trigger.addEventListener('click', open);

  // "Bring your people" on the server-rendered pages leads here.
  const params = new URLSearchParams(window.location.search);
  if (params.has('export')) {
    params.delete('export');
    history.replaceState(null, '', `${window.location.pathname}${params.size ? '?' + params : ''}`);
    open();
  }

  return { refresh: () => redraw?.() };
}
