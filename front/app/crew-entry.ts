import type {Crew} from '../types.ts';
import {gameEnteredLabel} from '../../shared/catalog.ts';
import {esc} from '../../shared/html.ts';

// One control directly under the crew name, regardless of the screen.
// Owning a crew allows editing it, not attesting to its entry in the simulator.
export function crewEntry(crew: Crew, game: string, count: number, attributes: string) {
  const sim = game === 'iracing' ? 'iRacing' : 'LMU';
  const checked = Boolean(crew.gameEntered);
  const review = !checked && crew.gameReview;
  const label = gameEnteredLabel(game);
  if (!crew.canConfirmEntry || !crew.canManage || !attributes || (!checked && !count)) {
    if (!count && !checked && !review) return '';
    const status = checked ? '✓ ' + label : review ? 'À revérifier dans ' + sim : 'Inscription ' + sim + ' en attente';
    return `<span class="crew-entry-status${checked ? ' is-ok' : review ? ' is-review' : ''}">${status}</span>`;
  }
  const hint = review ? 'À revérifier' : !checked && count === 1 ? '1 pilote' : '';
  const action = checked ? 'Retirer la confirmation' : 'Confirmer après inscription dans le jeu';
  return `<button type="button" class="crew-entry-toggle${review ? ' is-review' : ''}" role="checkbox" aria-checked="${checked}" aria-label="${label} · ${esc(crew.name)}${hint ? ' · ' + hint : ''}" title="${action}" ${attributes}>
    <span class="crew-entry-box" aria-hidden="true">${checked ? '✓' : ''}</span><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}
  </button>`;
}
