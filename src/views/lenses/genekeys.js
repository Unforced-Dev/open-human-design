/**
 * Gene Keys — the Golden Path: Activation, Venus and Pearl sequences, each
 * sphere with its key, line and Shadow → Gift → Siddhi. Spheres open the
 * detail panel with the full key, its I Ching hexagram and its gate.
 */

import { esc } from '../../lib/format.js';
import { dt } from '../../lib/details.js';
import { GK_SEQUENCES, SPHERE_SOURCE } from '../../lib/lens-details.js';
import { planetName } from '../../lib/lenses.js';
import { lensHead, timeNote } from './common.js';

export function renderGeneKeys(container, data) {
  const gks = data.current.geneKeys;
  let n = 0;
  container.innerHTML = `
    ${lensHead('Gene Keys', 'Your Golden Path: three sequences of spheres, each a key to contemplate from its shadow to its gift.')}
    ${timeNote(data, 'The Moon-based spheres may be off.')}
    <ol class="gk-path">
      ${GK_SEQUENCES.map(seq => `
        <li class="gk-seq gk-seq-${seq.id}">
          <div class="gk-seq-head">
            <h3 class="gk-seq-title">${esc(seq.label)} Sequence</h3>
            <p class="gk-seq-note">${esc(seq.note)}</p>
          </div>
          <div class="gk-spheres">
            ${Object.entries(gks[seq.key] || {}).map(([id, sp]) => {
              n += 1;
              const src = SPHERE_SOURCE[id];
              return `
              <button type="button" class="gk-sphere" ${dt('sphere', `${seq.id}.${id}`)}>
                <span class="gk-sphere-top"><span class="gk-num" aria-hidden="true">${n}</span><span class="gk-sphere-name">${esc(sp.sphere)}</span><span class="gk-keyline">${esc(sp.keyLine)}</span></span>
                <span class="gk-sphere-key">${esc(sp.name)}</span>
                <span class="gk-steps">
                  <span class="gk-shadow">${esc(sp.shadow)}</span><span class="gk-arrow" aria-hidden="true">→</span>
                  <span class="gk-gift">${esc(sp.gift)}</span><span class="gk-arrow" aria-hidden="true">→</span>
                  <span class="gk-siddhi">${esc(sp.siddhi)}</span>
                </span>
                ${src ? `<span class="gk-src">${src[0] === 'design' ? 'Design' : 'Personality'} ${esc(planetName(src[1]))}</span>` : ''}
              </button>`;
            }).join('')}
          </div>
        </li>`).join('')}
    </ol>
    <p class="lens-foot">Gene Keys reads the same 64 gates as Human Design, each as a spectrum: the Shadow is the reactive pattern, the Gift what it becomes with attention, the Siddhi its rare highest expression.</p>`;
}
