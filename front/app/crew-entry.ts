import type {Crew} from '../types.ts';
import {gameEnteredLabel} from '../../shared/catalog.ts';
import {esc} from '../../shared/html.ts';

// One small button beside the crew name, the same on its card and in its window.
// Owning a crew allows editing it, not attesting to its entry in the simulator.
export const entryPending = new Map<string, 'saving' | 'unknown'>();
export function clearUnknownEntries() {
  for (const [id, status] of entryPending) if (status === 'unknown') entryPending.delete(id);
}
export function crewEntry(crew: Crew, game: string, count: number, attributes: string) {
  const pending = entryPending.get(crew.id);
  if (pending && crew.canConfirmEntry && crew.canManage && attributes) {
    const text = pending === 'saving' ? 'Enregistrement…' : 'À actualiser';
    return `<button type="button" class="crew-entry-button" aria-label="${text} · ${esc(crew.name)}" ${pending === 'saving' ? 'aria-busy="true"' : ''} disabled>${text}</button>`;
  }
  const sim = game === 'iracing' ? 'iRacing' : 'LMU';
  const checked = Boolean(crew.gameEntered);
  const review = !checked && crew.gameReview;
  const label = gameEnteredLabel(game);
  if (!crew.canConfirmEntry || !crew.canManage || !attributes || (!checked && !count)) {
    if (!count && !checked && !review) return '';
    const status = checked ? '✓ ' + label : review ? 'À revérifier dans ' + sim : 'Inscription ' + sim + ' en attente';
    return `<span class="crew-entry-status${checked ? ' is-ok' : review ? ' is-review' : ''}">${status}</span>`;
  }
  // The button says what to do in the game (Nathan 2027-01-01); once done, one click takes it back.
  const text = checked ? '✓ Inscrit' : `${review ? 'Vérifier' : 'Inscrire'} dans ${sim}`;
  const title = checked
    ? label + ' : un clic pour le retirer'
    : 'À toucher une fois l’équipage ' + (review ? 'vérifié' : 'inscrit') + ' dans le jeu';
  return `<button type="button" class="crew-entry-button${checked ? ' is-ok' : review ? ' is-review' : ''}" aria-label="${text} · ${esc(crew.name)}" title="${title}" ${attributes}>${text}</button>`;
}
