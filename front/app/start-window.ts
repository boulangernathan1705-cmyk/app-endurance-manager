// The window of a card on a start (Nathan 2026-12-23): touching a crew, or a pilot without a crew, shows all about it and
// what the viewer can do. The start itself has a single view, it never opens.
import type {Crew, Departure, RaceEvent, Registration} from '../types.ts';
import {esc, button, sortedCrews, communityTag} from './core.ts';
import {crewColors} from './crew-colors.ts';
import {crewHead} from './crew-head.ts';
import {absenceText, pilotAbsence, uncoveredText} from './crews-page.ts';
import {pilotName, pilotCars, pilotNote, byPilot} from './pilot-card.ts';
import {crewPlace, joinButton, slotPicker, startHasBegun, originInfo, SOLO_BADGE} from './crews.ts';
import {gameForEvent, gameEnteredLabel, lmp2Car} from '../../shared/catalog.ts';
import {clickedOutsideDialog} from '../confirm-dialog.ts';
import {trapFocus} from '../focus-trap.ts';

const actionsRow = (main: string, more = '') =>
  `${main ? `<div class="start-window-actions">${main}</div>` : ''}${more ? `<div class="start-window-more">${more}</div>` : ''}`;

export function crewWindow(event: RaceEvent, departure: Departure, crew: Crew) {
  const {regs, own, free, entry} = crewPlace(event, departure, crew),
    entered = gameEnteredLabel(gameForEvent(event)),
    missing = regs.length ? uncoveredText(event, departure, regs) : '',
    attrs = `data-id="${crew.id}" data-departure="${departure.id}" data-version="${crew.version}"`;
  const badge = crew.ownedByMe
    ? '<span class="crew-owner-badge" data-tip="Tu as créé cet équipage : tu gères ses pilotes, sa voiture et son inscription dans le jeu.">Responsable</span>'
    : '';
  const pilots = regs
    .map(reg => {
      const absence = absenceText(event, departure, reg);
      return `<div class="start-window-pilot">${pilotName(reg, {tag: event.mixedCommunities && !crew.community, link: true})}${originInfo(reg)}${absence ? `<span class="pilot-absence">${esc(absence)}</span>` : ''}</div>`;
    })
    .join('');
  // Once a start has begun, its crews are frozen by the server.
  const open = !startHasBegun(departure) && !event.officialScheduleStatus,
    manage = open && crew.canManage;
  const promoteEntered = manage && !crew.gameEntered && regs.length >= 2;
  const main = [
    free ? joinButton(departure, crew, entry) : '',
    open && own
      ? button(
          'leave-crew',
          'Quitter',
          `${attrs} data-registration="${own.id}" aria-label="Quitter l’équipage ${esc(crew.name)}"`,
          'secondary-button'
        )
      : '',
    promoteEntered ? button('crew-entered', `Marquer « ${entered} »`, attrs, 'primary-button') : '',
    manage ? button('edit-crew', 'Gérer', `${attrs} aria-label="Gérer l’équipage ${esc(crew.name)}"`, 'secondary-button') : ''
  ].join('');
  // « Inscrit dans LMU »: said, or taken back.
  const more = manage
    ? [
        slotPicker(event, departure, {
          kind: 'crew',
          id: crew.id,
          version: crew.version,
          label: departure.tbd ? 'Choisir notre départ' : 'Changer de départ'
        }),
        crew.gameEntered
          ? button('crew-entered', `Retirer « ${entered} »`, attrs, 'link-button')
          : regs.length === 1
            ? `<details class="entry-exception"><summary>Autres actions</summary>${button('crew-entered', `Marquer « ${entered} » à un pilote`, attrs, 'link-button')}</details>`
            : '',
        button('delete-crew', 'Supprimer l’équipage', attrs, 'danger-link')
      ].join('')
    : '';
  // Three readiness checks before the start (Nathan 2026-12-24): car, coverage and game entry.
  const carOk = Boolean(crew.car || lmp2Car(crew.category));
  const coverOk = Boolean(regs.length && !missing);
  const checklist = open
    ? `<div class="crew-readiness" aria-label="Préparation de l’équipage"><span class="crew-check ${carOk ? 'is-ok' : 'is-warn'}">${carOk ? '✓' : '○'} Voiture</span><span class="crew-check ${coverOk ? 'is-ok' : 'is-warn'}">${coverOk ? '✓' : '○'} Couverture</span><span class="crew-check ${crew.gameEntered ? 'is-ok' : 'is-warn'}">${crew.gameEntered ? '✓' : '○'} ${esc(crew.gameReview ? 'À revérifier' : entered)}</span></div>`
    : '';
  return `<div class="start-window-head">${crewHead(event, crew, {mine: Boolean(own), badges: badge, noCar: 'Voiture à choisir'})}</div>
    ${checklist}
    <div class="start-window-pilots">${pilots || '<span class="planning-no-pilot">Aucun pilote</span>'}</div>
    ${missing ? `<p class="crew-missing">${esc(missing)}</p>` : ''}
    ${actionsRow(main, more)}`;
}

// The crews a pilot without a crew can be put in, in one of his categories; communities never mix.
function assignControl(event: RaceEvent, departure: Departure, regs: Registration[]) {
  const targets = sortedCrews(event, departure).flatMap(crew => {
    const reg =
      crew.canManage && regs.find(item => item.category === crew.category && (item.community?.id || '') === (crew.community?.id || ''));
    return reg ? [`<option value="${crew.id}" data-registration="${reg.id}">${esc(crew.name)} · ${esc(crew.category)}</option>`] : [];
  });
  return targets.length
    ? `<label class="slot-picker"><span>Affecter à un équipage</span><select data-event-crew-pilot data-departure="${departure.id}"><option value="">Choisir…</option>${targets.join('')}</select></label>`
    : '';
}
export function pilotWindow(event: RaceEvent, departure: Departure, regs: Registration[]) {
  const [reg] = regs,
    absence = pilotAbsence(event, departure, regs),
    editable = startHasBegun(departure) ? undefined : regs.find(item => item.canEdit);
  const profileLink =
    reg.discordLinked && reg.participantId
      ? `<a class="secondary-button" href="/#profil=${encodeURIComponent(reg.participantId)}" data-action="open-pilot" data-pilot="${esc(reg.participantId)}">Voir le profil</a>`
      : '';
  const edit = editable
    ? button('edit-registration', 'Modifier l’inscription', `data-id="${editable.id}" data-departure="${departure.id}"`, 'secondary-button')
    : '';
  const remove = editable
    ? button(
        'delete-registration',
        editable.mine ? 'Me désinscrire' : 'Supprimer l’inscription',
        `data-id="${editable.id}" data-departure="${departure.id}"`,
        'danger-link'
      )
    : '';
  const more = startHasBegun(departure)
    ? ''
    : `${event.officialScheduleStatus ? '' : assignControl(event, departure, regs)}${editable ? slotPicker(event, departure, {kind: 'registration', id: editable.id, version: editable.version, label: 'Choisir le départ'}) : ''}${remove}`;
  return `<div class="start-window-head">${event.mixedCommunities ? communityTag(reg) : ''}${pilotName(reg, {link: true})}${reg.mine ? '<span class="planning-tag is-mine">Toi</span>' : ''}${regs.some(item => item.soloDriver) ? SOLO_BADGE : ''}${originInfo(reg)}</div>
    ${pilotCars(regs)}
    ${absence ? `<p class="pilot-absence">${esc(absence)}</p>` : ''}
    ${pilotNote(regs)}
    ${actionsRow(`${profileLink}${edit}`, more)}`;
}

// A window over the page. Any choice made in it closes it first: what follows (another window, a message) is never under it.
export function showWindow(html: string, label: string, cls = '') {
  const dialog = document.createElement('dialog');
  dialog.className = `start-window${cls ? ` ${cls}` : ''}`;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', label);
  dialog.innerHTML = `<button type="button" class="start-window-close" aria-label="Fermer">×</button>${html}`;
  const releaseFocus = trapFocus(dialog);
  document.body.append(dialog);
  const listeners = new AbortController();
  dialog.addEventListener('close', () => {
    listeners.abort();
    dialog.remove();
    releaseFocus();
  });
  dialog.addEventListener('click', click => {
    if (clickedOutsideDialog(dialog, click) || (click.target instanceof Element && click.target.closest('button,a'))) dialog.close();
  });
  dialog.addEventListener('change', () => dialog.close());
  // Another page (back button, link of a notification): the window goes with the race.
  const close = () => dialog.close();
  addEventListener('popstate', close, {signal: listeners.signal});
  addEventListener('hashchange', close, {signal: listeners.signal});
  dialog.showModal();
}
// Opens the window of a crew or of a pilot (the id of one of his entries).
export function openStartWindow(event: RaceEvent, departureId: string, id: string) {
  const departure = event.departures.find(item => item.id === departureId);
  if (!departure) return;
  const crew = departure.crews.find(item => item.id === id),
    regs = crew
      ? null
      : byPilot(departure.availability.filter(reg => reg.status !== 'unavailable')).find(list => list.some(reg => reg.id === id));
  if (!crew && !regs) return;
  showWindow(
    crew ? crewWindow(event, departure, crew) : pilotWindow(event, departure, regs!),
    crew ? `Équipage ${crew.name}` : regs![0].name,
    crew ? crewColors(event)(crew) : ''
  );
}
