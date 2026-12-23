import type {Crew, Departure, EventFocus, RaceEvent, Registration, Row} from '../types.ts';
import {commitStaticHtml, invalidateStaticHtml} from './static-render.ts';
import {memoHref} from '../../shared/memo-links.ts';
import {enduranceHeader, enduranceSim} from '../endurance-card.ts';
import {contextHelpMarker as helpContext, carLabel, activeGame} from './core.ts';
import {eventHref} from '../event-links.ts';
import {crewReady, availableMinutes} from '../crews-overview.ts';
import {eventMinutes, raceFinishAt, durationLabel} from '../../shared/duration.ts';
import {categoryEntryOn} from './category-entry.ts';
import {simForEvent, catalogForGame, gameEnteredLabel} from '../../shared/catalog.ts';
import {renderHome} from './home-view.ts';
import {isSolo, eventAccessLogo, accessBadge, soloCardMeta, ANY_CATEGORY} from './solo.ts';
import {dateBlock, timeLabel} from '../dates.ts';

import {
  app,
  state,
  esc,
  eventTypeBadge,
  badge,
  circuitLabel,
  notifyRender,
  logo,
  categories,
  circuitVisual,
  otherGameEndurances,
  siteBadge,
  foreignSite,
  siteEventHref
} from './core.ts';
import {crewAvailability, pilotLines, groupByPilot} from './crews.ts';

// Same date block as the race cards, for this entry's own start.
const departureDateBlock = (departure: Departure) => dateBlock(departure.startsAt);

const href = (event: RaceEvent, focus = {}) => {
  const game = event.otherGame || (!isSolo(event) ? enduranceSim(event) : activeGame);
  return esc(foreignSite(event) ? siteEventHref(event, game, focus) : eventHref(game, event.id, focus));
};
const live = (event: RaceEvent, departure: Departure) =>
  !departure.tbd &&
  Number(departure.startsAt) <= Date.now() &&
  Number(departure.endsAt || raceFinishAt(departure.startsAt, eventMinutes(event))) > Date.now();
const link = (event: RaceEvent, focus: EventFocus, label: string, primary = false) =>
  `<a class="${primary ? 'primary-button' : 'secondary-button'}" href="${href(event, focus)}">${label}</a>`;
const manageLink = (event: RaceEvent, departure: Departure, reg: Registration) =>
  reg.canEdit && Number(departure.startsAt) > Date.now()
    ? link(event, {departureId: departure.id, registrationId: reg.id}, reg.mine ? 'Mon inscription' : 'Modifier l’inscription')
    : '';
const myHours = (event: RaceEvent, departure: Departure, reg: Registration) =>
  `<details class="my-entry-availability" id="entry-hours-${esc(reg.id)}"><summary>Disponibilités détaillées</summary><section class="crew-pilot-lines">${pilotLines(event, departure, [reg])}</section></details>`;
// Solo race entry: same header as an endurance entry, then the participants and the waiting list.
function soloCard({event, departure, reg}: Row, grouped = false) {
  const category =
    reg.category === ANY_CATEGORY ? '<span class="event-category-badge">Peu importe</span>' : reg.category ? badge(reg.category) : '';
  const situation = reg.waitlistPosition
    ? `<span class="departure-mine-badge is-waiting">Liste d’attente · ${reg.waitlistPosition}${reg.waitlistPosition === 1 ? 'er' : 'e'}</span>`
    : '<span class="departure-mine-badge is-crew">✓ Inscrit</span>';
  const body = `<div class="my-entry-personal-actions">${manageLink(event, departure, reg)}${link(event, {departureId: departure.id}, reg.waitlistPosition ? 'Voir ma position' : 'Voir l’événement', true)}</div>`;
  if (grouped) return slotCard(departure, reg, `${category}${situation}`, body);
  return `<article class="native-my-entry-card race-card my-entry-race is-solo is-solo-${event.access || 'open'} sim-${simForEvent(event)}" id="entry-${reg.id}">
    <div class="native-my-entry-header">
      
      <span class="race-card-top"><span class="endurance-card-aside">${departureDateBlock(departure)}${enduranceHeader(event)}</span><span class="race-head">
        ${reg.managed ? `<strong class="ux-managed-entry-name" translate="no">${esc(reg.name)}</strong>` : ''}
        <h2 class="event-name" translate="no">${siteBadge(event)}${esc(event.name)}</h2>
        <span class="race-meta">${soloCardMeta(event)}</span>
        <span class="race-badges">${accessBadge(event)}${category}<span class="race-start">${esc(departureLabel(departure))}</span>${situation}</span>
      </span>${eventAccessLogo(event) || circuitVisual(event.circuit, true)}</span>
      <a class="primary-button native-my-entry-open-event" href="${href(event, {departureId: departure.id})}">Voir l’événement</a>
    </div>
    <div class="native-my-entry-body">${body}</div>
  </article>`;
}

function card({event, departure, reg}: Row, grouped = false) {
  if (isSolo(event)) return soloCard({event, departure, reg}, grouped);
  const game = enduranceSim(event);
  const crew = (departure.crews || []).find((item: Row) =>
    (item.registrationIds || []).some((id: string) => String(id) === String(reg.id))
  );
  const members = crew
    ? (crew.registrationIds || [])
        .map((id: string) => departure.availability.find((pilot: Row) => String(pilot.id) === String(id)))
        .filter(Boolean)
    : [];
  const duration = eventMinutes(event),
    covered = crew
      ? Array.from({length: Math.ceil(duration / 60)}, (_, i) =>
          members.some(
            (member: Row) =>
              member.status === 'whole' ||
              String(member.status || '')
                .split(',')
                .includes('h' + (i + 1))
          )
            ? Math.min(60, duration - i * 60)
            : 0
        ).reduce((a, b) => a + b, 0)
      : 0;
  const ready = crew && crewReady(event, {...departure, availability: members.map((member: Row) => ({...member, foreign: false}))}, crew);
  const categoryMode = reg.mine && categoryEntryOn(event);
  const active = live(event, departure);
  const requested = (state.crewRequests || []).some(
    request => request.departureId === departure.id && (request.registrationIds || []).includes(reg.id)
  );
  const status = crew ? (ready ? 'Équipage prêt' : 'Équipage à compléter') : 'En attente d’équipage';
  const next = crew
    ? link(event, {departureId: departure.id, crewId: crew.id}, reg.mine ? 'Mon équipage' : 'Voir l’équipage', true)
    : categoryMode
      ? link(event, {departureId: departure.id, view: 'availability'}, 'Mes disponibilités', true)
      : link(event, {departureId: departure.id, view: 'crews'}, requested ? 'Voir ma demande' : 'Voir les équipages', true);
  const actions = `<div class="my-entry-personal-actions">${next}${!categoryMode || crew ? manageLink(event, departure, reg) : ''}${crew && state.combos && !foreignSite(event) && memoHref(event, crew.car, crew.id) ? `<a class="secondary-button" href="${esc(memoHref(event, crew.car, crew.id))}">Fiche mémo</a>` : ''}</div>`;
  const ownCrewBody = crew
    ? `<article class="ux-my-own-crew ${catalogForGame(game).categories[crew.category]?.css || ''}">
    <div class="ux-my-own-crew-head"><div class="ux-my-own-crew-identity">${logo(crew.category, game)}<div><strong translate="no">${esc(crew.name)}</strong><span>${carLabel(crew.car, 'Voiture à définir')}</span></div></div>${crew.gameEntered ? `<span class="ux-my-crew-state">✓ ${gameEnteredLabel(game)}</span>` : ''}</div>
    <p class="my-entry-members">${esc(members.map((member: Row) => member.name).join(' · ')) || 'Aucun pilote'}</p><p class="my-entry-coverage ${covered === duration ? 'is-ok' : 'is-warn'}">${covered === duration ? 'Course couverte' : durationLabel(duration - covered) + ' non couvertes'}</p>
    <details class="my-entry-availability" id="entry-hours-${esc(reg.id)}"><summary>Disponibilités de l’équipage</summary>${crewAvailability(event, departure, members)}</details>${actions}
  </article>`
    : `<article class="ux-my-awaiting-crew"><div class="ux-my-awaiting-copy"><strong>En attente d’affectation</strong><span>${categoryMode ? 'Le responsable compose les équipages.' : requested ? 'Demande de création envoyée.' : 'Cette inscription n’est pas encore rattachée à un équipage.'}</span></div><p class="my-entry-coverage">${esc(durationLabel(availableMinutes(event, reg)))} disponibles</p>${myHours(event, departure, reg)}${actions}</article>`;
  const situation = `<span class="departure-mine-badge ${ready ? 'is-crew' : 'is-waiting'}">${esc(status)}</span>${active ? '<span class="departure-mine-badge is-crew">En cours</span>' : ''}`;
  const body = ownCrewBody;
  if (grouped)
    return slotCard(
      departure,
      reg,
      `${(reg.groupCategories || [reg.category]).map((category: string) => badge(category, game)).join('')}${situation}`,
      body,
      true
    );
  return `<article class="native-my-entry-card race-card my-entry-race is-endurance endurance-sim-${enduranceSim(event)} event-type-${event.eventType || 'private'}" id="entry-${reg.id}">
    <div class="native-my-entry-header">
      
      <span class="race-card-top"><span class="endurance-card-aside">${departureDateBlock(departure)}${enduranceHeader(event)}</span><span class="race-head">
        ${reg.managed ? `<strong class="ux-managed-entry-name" translate="no">${esc(reg.name)}</strong>` : ''}
        <h2 class="event-name" translate="no">${siteBadge(event)}${esc(event.name)}</h2>
        <span class="race-meta">${esc(circuitLabel(event.circuit, enduranceSim(event)))}</span>
        <span class="race-badges">${eventTypeBadge(event.eventType, game)}${(reg.groupCategories || [reg.category]).map((category: string) => badge(category, game)).join('')}<span class="race-start">${esc(departureLabel(departure))}</span>${situation}</span>
      </span>${circuitVisual(event.circuit, true)}</span>
      <a class="primary-button native-my-entry-open-event" href="${href(event, {departureId: departure.id})}">Voir la course</a>
    </div>
    <div class="native-my-entry-body my-entry-focus">${body}</div>
  </article>`;
}

// Keep each start's crew and entry status together inside a single race card.
function departureLabel(departure: Departure) {
  return departure.hideClock || departure.tbd ? 'Créneau à choisir' : `Départ ${timeLabel(departure.time)}`;
}

function slotCard(departure: Departure, reg: Registration, badges: string, body: string, columns = false) {
  return `<section class="my-entry-slot" id="entry-${reg.id}" data-entry-departure="${departure.id}">
    <h3 class="my-entry-slot-heading"><span>${esc(new Date(departure.startsAt).toLocaleDateString('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short'}))} · ${esc(departureLabel(departure))}</span><span class="race-badges">${badges}</span></h3>
    <div class="native-my-entry-body${columns ? ' my-entry-focus' : ''}">${body}</div>
  </section>`;
}

function raceCards(list: any[]) {
  const groups = new Map();
  for (const item of list) {
    const pilot = item.reg.mine ? 'mine' : item.reg.participantId || item.reg.participantUserId || String(item.reg.name).toLowerCase();
    const key = `${item.event.id}|${pilot}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()]
    .map(items => {
      if (items.length === 1) return card(items[0]);
      const {event, departure, reg} = items[0],
        solo = isSolo(event);
      const starts = [...new Map<string, Departure>(items.map((item: Row) => [item.departure.id, item.departure])).values()];
      return `<article class="native-my-entry-card race-card my-entry-race my-entry-grouped ${solo ? `is-solo is-solo-${event.access || 'open'} sim-${simForEvent(event)}` : `is-endurance endurance-sim-${enduranceSim(event)} event-type-${event.eventType || 'private'}`}" data-entry-event="${event.id}">
      <div class="native-my-entry-header">
        <span class="race-card-top">${solo ? departureDateBlock(departure) : `<span class="endurance-card-aside">${departureDateBlock(departure)}${enduranceHeader(event)}</span>`}<span class="race-head">
          ${reg.managed ? `<strong class="ux-managed-entry-name" translate="no">${esc(reg.name)}</strong>` : ''}
          <h2 class="event-name" translate="no">${siteBadge(event)}${esc(event.name)}</h2>
          <span class="race-meta">${solo ? soloCardMeta(event) : esc(circuitLabel(event.circuit, enduranceSim(event)))}</span>
          <span class="race-badges">${solo ? accessBadge(event) : eventTypeBadge(event.eventType, enduranceSim(event))}${[
            ...new Set<string>(items.flatMap((item: Row) => item.reg.groupCategories || [item.reg.category]))
          ]
            .filter(Boolean)
            .map(category => badge(category, enduranceSim(event)))
            .join(
              ''
            )}<span class="race-start">${starts.length} créneau${starts.length > 1 ? 'x' : ''}</span>${starts.map(start => `<span class="race-start">${esc(new Date(start.startsAt).toLocaleDateString('fr-FR', {timeZone: 'Europe/Paris', day: 'numeric', month: 'short'}))} · ${esc(departureLabel(start))}</span>`).join('')}</span>
        </span>${solo ? eventAccessLogo(event) || circuitVisual(event.circuit, true) : circuitVisual(event.circuit, true)}</span>
        <a class="primary-button native-my-entry-open-event" href="${href(event)}">Voir ${solo ? 'l’événement' : 'la course'}</a>
      </div>
      <div class="my-entry-slots">${items.map((item: Row) => card(item, true)).join('')}</div>
    </article>`;
    })
    .join('');
}

export function renderMyEntries() {
  if (state.access !== 'member') {
    renderHome();
    return;
  }
  state.page = 'my-entries';
  // Past races live in the Archivés list; this page is about what is coming up.
  const now = Date.now();
  const all = [
    ...new Map(
      [
        ...state.events,
        ...otherGameEndurances('my-entries', () => {
          if (state.page === 'my-entries') renderMyEntries();
        })
      ].map(event => [event.id, event])
    ).values()
  ];
  const entries = all
    .flatMap(event =>
      (event.departures || [])
        .filter(departure => Number(departure.startsAt) > now || live(event, departure))
        .flatMap(departure =>
          (departure.availability || [])
            .filter(reg => (reg.mine || reg.managed) && reg.status !== 'unavailable')
            .map(reg => ({event, departure, reg}))
        )
    )
    .sort(
      (a, b) =>
        Number(live(b.event, b.departure)) - Number(live(a.event, a.departure)) ||
        Number(a.departure.startsAt) - Number(b.departure.startsAt)
    );
  // A pilot entered in several categories on a start, still without a crew: one card with all of them.
  const inCrew = ({departure, reg}: Row) =>
    (departure.crews || []).some((crew: Crew) => (crew.registrationIds || []).some((id: string) => String(id) === String(reg.id)));
  const groups = new Map();
  for (const item of entries) {
    const key =
      isSolo(item.event) || inCrew(item)
        ? item.reg.id
        : `${item.departure.id}|${item.reg.participantId || String(item.reg.name).toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const cards = [...groups.values()].map(list =>
    list.length === 1
      ? list[0]
      : {
          ...list[0],
          reg: groupByPilot(
            list.map((item: Row) => item.reg),
            list[0].event
          )[0]
        }
  );
  // One title when the pilot only has his own entries; the two groups are named only when he also manages others'.
  const managed = cards.some(item => item.reg.managed && !item.reg.mine);
  const section = (title: string, list: any[]) => `<section class="native-my-entries-group">
    ${managed ? `<div class="native-my-entries-group-heading"><h2>${title}</h2><span>${list.length} inscription${list.length > 1 ? 's' : ''}</span></div>` : ''}
    ${list.length ? `<div class="native-my-entry-list">${raceCards(list)}</div>` : '<p class="empty">Aucune inscription.</p>'}
  </section>`;
  const folds = new Map([...app.querySelectorAll('.my-entry-availability[id],#my-managed-entries')].map(fold => [fold.id, fold.open]));
  if (state.busy || app.querySelector('form,[data-crew-builder-panel]')) invalidateStaticHtml(app);
  commitStaticHtml(
    app,
    `<div class="native-my-entries-heading"><h1 class="page-title">MES INSCRIPTIONS</h1>${helpContext('entries')}</div>
    ${section(
      'Mes inscriptions personnelles',
      cards.filter(item => item.reg.mine)
    )}
    ${
      managed
        ? `<details class="my-managed-entries" id="my-managed-entries"><summary>Inscriptions que je gère</summary>${section(
            'Inscriptions que je gère',
            cards.filter(item => item.reg.managed && !item.reg.mine)
          )}</details>`
        : ''
    }`,
    JSON.stringify([state.access, state.user?.id, state.community?.id, state.permissions, state.manager]),
    {regions: '.native-my-entry-list > .native-my-entry-card'}
  );
  for (const fold of app.querySelectorAll('.my-entry-availability[id],#my-managed-entries'))
    if (folds.has(fold.id)) fold.open = folds.get(fold.id);
  notifyRender();
}
