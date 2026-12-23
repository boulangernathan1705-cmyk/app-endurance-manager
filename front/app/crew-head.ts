// The top of a crew, the same on a closed start and on an opened one (Nathan 2026-12-22): its name, « Ton équipage »,
// its car, then « ✓ Inscrit dans LMU » once it is entered in the game (« Inscrit » alone is the pilot's own entry). Styles: styles/components/crew.css.
import type {Crew, RaceEvent} from '../types.ts';
import {esc, logo, carLabel, communityTag} from './core.ts';
import {gameForEvent, gameEnteredLabel, lmp2Car} from '../../shared/catalog.ts';

export function crewHead(event: RaceEvent, crew: Crew, {mine = false, badges = '', noCar = '', closed = false} = {}) {
  const entered = gameEnteredLabel(gameForEvent(event));
  // On a closed start, the category is enough where it has a single car (LMP2).
  const car = closed && lmp2Car(crew.category) ? '' : crew.car || '';
  const facts = `${car || noCar ? `<span class="crew-car"${car ? '' : ' data-tip="Le responsable choisit la voiture dans « Gérer »."'}>${carLabel(car, noCar)}</span>` : ''}${crew.gameEntered ? `<span class="crew-entered">✓<span class="crew-entered-text"> ${entered}</span></span>` : ''}`;
  const about = `${mine ? '<span class="planning-tag is-mine">Ton équipage</span>' : ''}${badges}${facts ? `<span class="crew-facts">${facts}</span>` : ''}`;
  return `<span class="crew-head"><span class="crew-name">${event.mixedCommunities ? communityTag(crew) : ''}${logo(crew.category)}<strong>${esc(crew.name)}</strong></span>${about ? `<span class="crew-about">${about}</span>` : ''}</span>`;
}
