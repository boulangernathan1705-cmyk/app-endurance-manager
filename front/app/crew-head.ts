// The top of a crew, the same on its card and in its window (Nathan 2026-12-22): its name, « Ton équipage »,
// its car, then « ✓ Inscrit dans LMU » once it is entered in the game (« Inscrit » alone is the pilot's own entry). Styles: styles/components/crew.css.
// `open`: on a card, the attributes of the name, which is then the button that opens the window.
import type {Crew, RaceEvent} from '../types.ts';
import {esc, logo, carLabel, communityTag} from './core.ts';
import {gameForEvent, gameEnteredLabel, lmp2Car} from '../../shared/catalog.ts';

export function crewHead(event: RaceEvent, crew: Crew, {mine = false, badges = '', noCar = '', open = '', showEntry = true} = {}) {
  const entered = gameEnteredLabel(gameForEvent(event));
  // On the card of a start, the logo of the car, its model on hover (Nathan 2026-12-23). The category is enough where
  // it has a single car (LMP2).
  const car = open && lmp2Car(crew.category) ? '' : crew.car || '';
  const facts = `${car || noCar ? `<span class="crew-car" data-tip="${car ? esc(car) : 'Le responsable choisit la voiture dans « Gérer ».'}">${carLabel(car, noCar)}</span>` : ''}${!showEntry ? '' : crew.gameEntered ? `<span class="crew-entered">✓<span class="crew-entered-text"> ${entered}</span></span>` : ''}`;
  const reviewTag =
    showEntry && !crew.gameEntered && crew.gameReview ? '<span class="planning-tag crew-check is-warn">À revérifier</span>' : '';
  const about = `${mine ? '<span class="planning-tag is-mine">Ton équipage</span>' : ''}${reviewTag}${badges}${facts ? `<span class="crew-facts">${facts}</span>` : ''}`;
  return `<span class="crew-head"><span class="crew-name">${event.mixedCommunities ? communityTag(crew) : ''}${logo(crew.category)}${open ? `<button type="button" class="crew-open" ${open}><strong translate="no">${esc(crew.name)}</strong></button>` : `<strong translate="no">${esc(crew.name)}</strong>`}</span>${about ? `<span class="crew-about">${about}</span>` : ''}</span>`;
}
