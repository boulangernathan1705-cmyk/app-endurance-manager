import {confirmedRound} from '../../shared/solo-entry.ts';
import type {Crew, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {reviewCommunityLinks} from './event-review.ts';
import {commitStaticHtml, invalidateStaticHtml} from './static-render.ts';
import {mountReviewPage, syncEventReviews} from './event-review.ts';
import {eventHash} from '../event-links.ts';
import {memoHrefForEvent} from '../../shared/memo-links.ts';
import {helpContext} from '../context-help.ts';
import {calendarType} from './season-calendar.ts';
import {isGrindfest} from '../../shared/grindfest.ts';
import {streamerColumns, gridfestPasswordPanel} from './grindfest.ts';
import {simForEvent, isTraining, trainingSpan} from '../../shared/catalog.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';
import {dateBlock, timeLabel, weekdayLabel} from '../dates.ts';
import {enduranceHeader, enduranceSim, endurancePanoramaClass} from '../endurance-card.ts';
import {
  app,
  state,
  tdzEvent,
  activeGame,
  esc,
  button,
  canManage,
  can,
  canEditRace,
  officialBadge,
  communityTag,
  siteBadge,
  foreignSite,
  siteEventHref,
  circuitLabel,
  eventTypeBadge,
  schedulePendingBadge,
  pilotCount,
  notifyRender,
  pickableSlots
} from './core.ts';
import {circuitDrawing} from './solo-look.ts';
import {filterStorageKey, filterSelection, readFilterState, writeFilterState} from '../filter-state.ts';
import {eventCommunities, filterEventCommunities, hasMixedCommunities} from '../community-filters.ts';
import {ownRegistration, renderRegistrationWorkspace, optionalRounds, hasChoice} from './registration.ts';
import {isStream, joinableStream, raceNextDay, streamDetails, streamSpan, streamPlatform} from '../../shared/stream.ts';
import {
  isSolo,
  isOfficialSolo,
  joinHero,
  soloHero,
  soloHeroClass,
  joinedTitle,
  joinHeaderClass,
  headerStream,
  joinNote,
  streamBlock,
  streamPanel,
  eventAccessLogo,
  accessBadge,
  soloCardMeta,
  firstRaceLine,
  soloEventDetails,
  soloPasswordBlock,
  canSeePassword,
  soloHeaderChips,
  soloCounts,
  roundPage,
  roundTiles,
  roundCompactChips,
  roundPilots,
  soloEntryList,
  eventCircuitName,
  roundFlag,
  soloCardTrack,
  soloEntryBlock,
  safeGuideLink
} from './solo.ts';
import {renderHome, raceDateBlock} from './home-view.ts';
import {pilotName} from './pilot-card.ts';
import {planningDays, renderPlanning, startCrews, syncPlanning, type CrewAction} from './planning.ts';
import {raceInfoChips} from './race-info.ts';
import {categoryEntryOn, categoryEntryBar, categoryEntryGate, categoryEntryBoard} from './category-entry.ts';
import {overlappingEntries} from './overlap.ts';

function canCreateCrewOnDeparture(departure: Departure, event: RaceEvent) {
  if (!state.user || isSolo(event) || event?.officialScheduleStatus || departure.startsAt <= Date.now()) return false;
  // Creating crews is the « Équipages » permission (server/access.ts); a pilot without it joins one.
  if (can('crews')) return true;
  // Official race: a crew may be created for any community where the player manages the crews.
  return Boolean(event?.official && (state.communities || []).some(item => item.manageCrews));
}

// The crew button of a start (Nathan 2026-11-01): the organisers form the crews on the « Équipages » page; a pilot
// entered without a crew asks for one (« Demander un équipage »), the organisers check it there.
function crewButton(event: RaceEvent, departure: Departure): CrewAction | null {
  if (!state.user || isSolo(event) || event.officialScheduleStatus || departure.startsAt <= Date.now()) return null;
  if (canCreateCrewOnDeparture(departure, event))
    return {kind: 'builder', label: 'Créer un équipage', attrs: `data-crew-builder-open data-departure="${departure.id}"`};
  if (categoryEntryOn(event)) return null;
  const assigned = new Set((departure.crews || []).flatMap((crew: Crew) => crew.registrationIds || []).map(String));
  const free = (departure.availability || []).some(
    (reg: Registration) => reg.mine && !reg.foreign && reg.status !== 'unavailable' && !assigned.has(String(reg.id))
  );
  if (!free) return null;
  const sent = (state.crewRequests || []).some(item => item.mine && item.departureId === departure.id);
  return {
    kind: 'request',
    label: sent ? 'Demande envoyée ✓' : 'Demander un équipage',
    attrs: `data-action="crew-request" data-departure="${departure.id}"`
  };
}

// Where the pilot stands on this start, shown in its title line: their crew, or their categories.
function myDepartureBadge(departure: Departure) {
  const regs = (departure.availability || []).filter((reg: Registration) => reg.mine && reg.status !== 'unavailable');
  if (!regs.length) return '';
  for (const reg of regs) {
    const crew = (departure.crews || []).find((item: Row) => (item.registrationIds || []).includes(reg.id));
    if (crew) return `<span class="departure-mine-badge is-crew">✓ Équipage ${esc(crew.name)} · ${esc(reg.category)}</span>`;
  }
  return `<span class="departure-mine-badge">✓ Inscrit · ${esc(regs.map((reg: Registration) => reg.category).join(' / '))}</span>`;
}

// Quick actions of a start in the planning, as small squares with an icon and a +: « Inscription » (me, me in
// another category, another pilot: one menu, or the only choice straight away) and « Créer un équipage ».
const QUICK_ICON = (path: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${path}"/></svg>`;
// A pilot (entry) or a group of three (crew), each with a small « + » drawn in the same line.
const ICON_REGISTER = QUICK_ICON('M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M6 21v-2a4 4 0 0 1 4-4h4M16 19h6M19 16v6');
const ICON_CREW = QUICK_ICON(
  'M10 13a2 2 0 1 0 4 0a2 2 0 0 0-4 0M8 21v-1a2 2 0 0 1 2-2h3M15 5a2 2 0 1 0 4 0a2 2 0 0 0-4 0M17 10h2a2 2 0 0 1 2 2v1M5 5a2 2 0 1 0 4 0a2 2 0 0 0-4 0M3 13v-1a2 2 0 0 1 2-2h2M16 19h6M19 16v6'
);
const ICON_MORE = QUICK_ICON('M5 12h.01M12 12h.01M19 12h.01');
// A pilot with a small cross: « Je serai absent ».
const ICON_ABSENT = QUICK_ICON('M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M6 21v-2a4 4 0 0 1 4-4h3M17 16l4 4M21 16l-4 4');
// A pilot with a small minus: « Me désinscrire ».
const ICON_UNREGISTER = QUICK_ICON('M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M6 21v-2a4 4 0 0 1 4-4h4M16 19h6');
// « Absent » is for the whole race: one button above the starts, never one per start (Nathan 2026-12-23). An event has
// a single start, so its button stays next to « M'inscrire ».
function absenceButton(event: RaceEvent, text = 'Absent') {
  if (!state.user) return '';
  const entered = (event.departures || []).some((departure: Departure) =>
    (departure.availability || []).some((reg: Registration) => reg.mine && reg.status !== 'unavailable')
  );
  // Once absent, one line above the starts says it for the whole event (absenceStatus).
  if (entered || isAbsent(event) || !(event.departures || []).some((departure: Departure) => !(Number(departure.startsAt) <= Date.now())))
    return '';
  const tip = 'Je serai absent';
  return `<button type="button" class="planning-quick-button is-labelled is-absence" data-action="event-absence" data-id="${event.id}" data-tip="${tip}" aria-label="${tip}"><span class="planning-quick-icon">${ICON_ABSENT}</span><span class="planning-quick-label">${esc(text)}</span></button>`;
}
const isAbsent = (event: RaceEvent) => (event.absences || []).some((item: Row) => item.mine);
// The pilot said he will miss the event: his status once, above the starts, on every screen. Entering a start replaces it.
function absenceStatus(event: RaceEvent) {
  if (
    !state.user ||
    !isAbsent(event) ||
    categoryEntryOn(event) ||
    !(event.departures || []).some((departure: Departure) => !(Number(departure.startsAt) <= Date.now()))
  )
    return '';
  return `<section class="absence-status"><span class="planning-quick-icon">${ICON_ABSENT}</span><p><strong>Tu es noté absent</strong><small>${isSolo(event) ? 'T’inscrire remplace ton absence.' : 'Pour toute la course. T’inscrire à un départ remplace ton absence.'}</small></p>${button('event-absence-cancel', 'Retirer mon absence', `data-id="${event.id}"`, 'secondary-button')}</section>`;
}
// The pilot's own entry, always unfolded: one click enters him (or opens his entry). The other choices
// (another category, another pilot) sit in a small « … » menu, the crew in its own square.
function quickActions(event: RaceEvent, departure: Departure) {
  if (departure.startsAt <= Date.now() || !state.user) return '';
  const solo = isSolo(event),
    own = ownRegistration(departure),
    mine = (departure.availability || []).filter((reg: Registration) => reg.mine && reg.status !== 'unavailable');
  let main = null,
    leave = null;
  const more = [];
  if (solo) {
    const blocked = soloEntryBlock(event);
    if (own && !hasChoice(event) && !optionalRounds(event) && !isGrindfest(event))
      main = {action: 'delete-registration', label: 'Me désinscrire', extra: `data-id="${own.id}"`, leave: true};
    // Entry in rounds: « Mon inscription » to change it, and « Me désinscrire » in red right next to it.
    else if (own) {
      main = {action: 'my-registration', label: 'Mon inscription', extra: ''};
      leave = {action: 'delete-registration', label: 'Me désinscrire', extra: `data-id="${own.id}"`};
    } else if (!blocked) main = {action: 'my-registration', label: 'M’inscrire', extra: ''};
    if (!main && blocked && (!can('manage_registrations') || roundPage(event)))
      return `<span class="planning-quick">${safeGuideLink(event) || `<span class="solo-blocked">${esc(blocked)}</span>`}</span>`;
  } else {
    // Entered: « Me désinscrire » in red, as on the events; the entry is changed from the « … » menu.
    // In several categories too: both buttons are about all of them (Nathan 2026-12-22).
    if (mine.length) {
      main = {action: 'delete-registration', label: 'Me désinscrire', extra: `data-id="${mine[0].id}"`, leave: true};
      more.push({action: 'my-registration', label: 'Modifier mon inscription', extra: ''});
    }
    // « Inscription par catégorie »: entering is done once, above the starts.
    else if (can('endurance') && !categoryEntryOn(event)) main = {action: 'my-registration', label: 'M’inscrire', extra: ''};
  }
  if (can('manage_registrations') && !(solo && roundPage(event)))
    more.push({action: 'new-registration', label: 'Inscrire un autre pilote', extra: 'data-mode="pilot"'});
  // Nobody on the start: it has no cards, so « + Créer un équipage » is here.
  const crew = !(departure.crews || []).length && !pilotCount(departure.availability || []) ? crewButton(event, departure) : null;
  if (crew?.kind === 'builder') more.push({action: '', label: crew.label, extra: crew.attrs});
  const square = (icon: string, tip: string, attrs: string, label = '', extra = '', always = true) =>
    `<button type="button" class="planning-quick-button${label && always ? ' is-labelled' : ''}${extra}" ${attrs} data-tip="${esc(tip)}" aria-label="${esc(tip)}"><span class="planning-quick-icon">${icon}</span>${label ? `<span class="planning-quick-label">${esc(label)}</span>` : ''}</button>`;
  // Waiting start once the real times are known: no new entry here, the pilot (or the crew's manager) picks a time.
  if (!solo && pickableSlots(event, departure).length) {
    const inCrew = new Set((departure.crews || []).flatMap((crew: Crew) => crew.registrationIds || []));
    const alone = mine.find((reg: Registration) => !inCrew.has(reg.id)),
      pick = alone || (departure.crews || []).some((crew: Crew) => crew.canManage);
    const choose = pick
      ? square(
          ICON_REGISTER,
          'Choisir l’horaire',
          `data-action="choose-start" data-departure="${departure.id}" data-id="${alone?.id || ''}"`,
          'Choisir l’horaire',
          ' is-primary'
        )
      : '';
    const out = mine.length
      ? square(
          ICON_UNREGISTER,
          'Me désinscrire',
          `data-action="delete-registration" data-departure="${departure.id}" data-id="${mine[0].id}"`,
          '',
          ' is-leave'
        )
      : '';
    return choose || out ? `<span class="planning-quick">${choose}${out}</span>` : '';
  }
  const register = main
    ? square(
        main.leave ? ICON_UNREGISTER : ICON_REGISTER,
        main.label,
        `data-action="${main.action}" data-departure="${departure.id}" ${main.extra}`,
        main.label,
        ` is-primary${main.leave ? ' is-leave' : ''}`
      )
    : '';
  const unregister = leave
    ? square(
        ICON_UNREGISTER,
        leave.label,
        `data-action="${leave.action}" data-departure="${departure.id}" ${leave.extra}`,
        leave.label,
        ' is-leave'
      )
    : '';
  const menu = !more.length
    ? ''
    : more.length === 1 && !main && more[0].action
      ? square(
          ICON_REGISTER,
          more[0].label,
          `data-action="${more[0].action}" data-departure="${departure.id}" ${more[0].extra}`,
          'Inscrire'
        )
      : `<span class="planning-quick-menu-wrap">${square(ICON_MORE, 'Autres inscriptions', 'data-action="quick-menu" aria-haspopup="menu" aria-expanded="false"')}<span class="planning-quick-menu" role="menu" hidden>${more.map(item => `<button type="button" role="menuitem" class="planning-quick-item" ${item.action ? `data-action="${item.action}" data-departure="${departure.id}" ` : ''}${item.extra}>${esc(item.label)}</button>`).join('')}</span></span>`;
  const absence = solo ? absenceButton(event) : '';
  return register || absence || menu ? `<span class="planning-quick">${register}${unregister}${absence}${menu}</span>` : '';
}

function roundEntries(event: RaceEvent, departure: Departure, index: number) {
  const capacity = event.rounds[index]?.capacity || null;
  return soloEntryList(
    event,
    departure,
    (departure.availability || []).filter((reg: Registration) => reg.status !== 'unavailable' && !reg.roundChoices?.[index]?.skip),
    {
      round: index,
      capacity: capacity || Number(event.capacity) || null,
      waitOf: reg => reg.waitlistPosition || reg.roundWaitlist?.[index]
    }
  );
}
function grindfestRounds(event: RaceEvent, departure: Departure) {
  const rounds = event.rounds || [],
    locked = departure.startsAt <= Date.now(),
    mine = ownRegistration(departure),
    pilots = roundPilots(event, 0, departure);
  const editor =
    !locked && state.registrationOpen.has(departure.id)
      ? `<section class="fold-section fold-registration">${renderRegistrationWorkspace(event, departure)}</section>`
      : '';
  const program =
    rounds.length > 1
      ? `<div class="grindfest-rounds">${rounds.map((round: Row, index: number) => `<section class="grindfest-round"><h3>Manche ${index + 1} · ${roundFlag(event, round.circuit)}${esc(eventCircuitName(event, round.circuit))}</h3>${roundTiles(round)}</section>`).join('')}</div>`
      : '';
  return `<div class="solo-round-starts is-gridfest" id="departure-${departure.id}"><details class="planning-start solo-round-start is-single has-quick${mine ? ' is-mine' : ''}" open><summary><span class="planning-start-head solo-round-head"><span class="solo-subtitle">Pilotes <span class="count-pill">${pilots} / ${event.capacity}</span></span>${mine ? '<span class="planning-tag is-mine">Tu es inscrit</span>' : ''}</span>${quickActions(event, departure)}</summary><div class="departure-fold planning-body"><div class="departure-fold-body">${editor}${streamerColumns(event, departure)}</div></div></details>${program}${gridfestPasswordPanel(event)}</div>`;
}
function shortRoundCircuit(name: string) {
  const short = name
    .replace(/^Circuit (de |des |de la )?/i, '')
    .replace(/^Autodromo (Nazionale |Enzo e Dino Ferrari )?/i, '')
    .replace(/\s*\([^)]*\)\s*/g, '')
    .trim();
  return short || name;
}
function roundCards(event: RaceEvent, departure: Departure) {
  if (!isSolo(event)) return '';
  if (isGrindfest(event)) return grindfestRounds(event, departure);
  if ((event.rounds || []).length < 2 && (event.departures || []).length > 1) return '';
  const locked = departure.startsAt <= Date.now(),
    editing = state.registrationOpen.has(departure.id);
  const editor =
    !locked && editing ? `<section class="fold-section fold-registration">${renderRegistrationWorkspace(event, departure)}</section>` : '';
  // A rally, an official race streamed by the community: one frame, its details stay in the header.
  if (!roundPage(event)) {
    const pilots = roundPilots(event, 0, departure),
      own = ownRegistration(departure),
      mine = own && confirmedRound(own, 0),
      capacity = Number(event.capacity) || null;
    return `<div class="solo-round-starts" id="departure-${departure.id}"><details class="planning-start solo-round-start is-single has-quick${mine ? ' is-mine' : ''}" open><summary><span class="planning-start-head solo-round-head"><span class="solo-subtitle">Pilotes <span class="count-pill">${pilots}${capacity ? ` / ${capacity}` : ''}</span></span>${mine ? '<span class="planning-tag is-mine">Tu es inscrit</span>' : own?.waitlistPosition ? '<span class="week-chip is-warn">Liste d’attente</span>' : ''}</span>${quickActions(event, departure)}</summary><div class="departure-fold planning-body"><div class="departure-fold-body">${editor}${firstRaceLine(departure)}${soloEntryList(
      event,
      departure,
      (departure.availability || []).filter((reg: Registration) => reg.status !== 'unavailable'),
      {capacity, waitOf: reg => reg.waitlistPosition}
    )}${joinNote(event)}</div></div></details></div>`;
  }
  const rounds: Row[] = event.rounds?.length
    ? event.rounds
    : [{circuit: event.circuit, durationMinutes: event.durationMinutes, categories: event.categories}];
  const many = rounds.length > 1;
  const saved = state.soloRoundTab?.[event.id] ?? 0;
  const activeIndex = Math.min(Math.max(0, saved), rounds.length - 1);
  const mine = ownRegistration(departure);
  const tabs = many
    ? `<div class="planning-tabs solo-round-tabs" role="tablist" aria-label="Manches de l’événement">${rounds
        .map((round, index) => {
          const pilots = roundPilots(event, index, departure);
          const inRound = Boolean(mine && confirmedRound(mine, index));
          const active = index === activeIndex;
          return `<button type="button" role="tab" class="planning-tab${active ? ' is-active' : ''}" data-action="solo-round-tab" data-event="${esc(event.id)}" data-round="${index}" aria-selected="${active}"><small>Manche ${index + 1}</small><strong>${esc(shortRoundCircuit(eventCircuitName(event, round.circuit)))}</strong><small>${pilots} pilote${pilots > 1 ? 's' : ''}</small>${inRound ? '<i class="planning-tab-mine" aria-label="inscrit"></i>' : ''}</button>`;
        })
        .join('')}</div>`
    : '';
  return `<div class="solo-round-starts is-rounds${many ? ' has-round-tabs' : ''}" id="departure-${departure.id}">${entryBlock(event, departure, rounds)}${editor}${firstRaceLine(departure)}${tabs}<div class="solo-round-cards">${rounds.map((round, index) => roundCard(event, departure, round, index, many, index === activeIndex)).join('')}</div></div>`;
}

// The entry in ONE block at the top (« M'inscrire », « Absent »), then a card per round: its circuit, its format and its
// pilots (Nathan 2026-12-23). A pilot may leave a round out: he is not in its list.
const roundList = (indexes: number[]) =>
  indexes.length === 1
    ? `à la manche ${indexes[0] + 1}`
    : `aux manches ${indexes
        .slice(0, -1)
        .map((i: number) => i + 1)
        .join(', ')} et ${indexes.at(-1)! + 1}`;
const ICON_LOCK = QUICK_ICON('M6 11h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2ZM8 11V7a4 4 0 0 1 8 0v4');
function entryBlock(event: RaceEvent, departure: Departure, rounds: Row[]) {
  const own = ownRegistration(departure),
    mine = own && own.status !== 'unavailable' ? own : null,
    many = rounds.length > 1;
  // Once the event has started, entering is over: the block stays only to tell the pilot where they raced.
  if (departure.startsAt <= Date.now() && !mine) return '';
  const {confirmed, capacity} = soloCounts(event, departure);
  const pilots = capacity
    ? `${confirmed} / ${capacity} places prises`
    : confirmed
      ? `${confirmed} pilote${confirmed > 1 ? 's' : ''}`
      : 'Inscriptions ouvertes';
  const selected = rounds.map((_, i) => i).filter(i => mine && !mine.roundChoices?.[i]?.skip);
  const done = selected.filter(i => mine && confirmedRound(mine, i));
  const pending = selected.filter(i => mine && (mine.waitlistPosition || mine.roundWaitlist?.[i]));
  const waiting = pending.map(i => `Manche ${i + 1} · n° ${mine?.waitlistPosition || mine?.roundWaitlist?.[i]}`).join(' / ');
  const waitingOnly = !!mine && !done.length;
  const where = !many || !done.length ? '' : done.length === rounds.length ? ` aux ${rounds.length} manches` : ` ${roundList(done)}`;
  const title = !mine
    ? pilots
    : !selected.length
      ? 'Aucune manche choisie'
      : waitingOnly
        ? mine.waitlistPosition
          ? `En liste d’attente (n° ${mine.waitlistPosition})`
          : 'En liste d’attente'
        : `✓ Inscrit${where}`;
  const note = !mine
    ? many && optionalRounds(event)
      ? 'Une ou plusieurs manches'
      : ''
    : waiting && !mine.waitlistPosition
      ? waitingOnly
        ? waiting
        : `En attente · ${waiting}`
      : pilots;
  const showPass = Boolean(done.length && canSeePassword(event) && event.details?.password);
  const passRow = showPass
    ? `<div class="solo-entry-password"><span class="solo-entry-password-label">${ICON_LOCK}<span>Mot de passe serveur</span></span><code class="solo-entry-password-value" data-password-state="hidden">••••••••</code><span class="solo-entry-password-actions"><button type="button" class="secondary-button solo-password-btn" data-action="solo-password-toggle" aria-pressed="false">Afficher</button><button type="button" class="secondary-button solo-password-btn" data-action="solo-password-copy">Copier</button></span></div>`
    : '';
  return `<section class="solo-entry-block${waitingOnly ? ' is-waiting' : mine ? ' is-mine' : ''}${showPass ? ' has-password' : ''}"><span class="solo-entry-copy"><strong>${esc(title)}</strong>${note ? `<small>${esc(note)}</small>` : ''}</span>${quickActions(event, departure)}${passRow}</section>`;
}
function roundCard(event: RaceEvent, departure: Departure, round: Row, index: number, many: boolean, active = true) {
  if (!many) return `<section class="solo-round-card">${roundEntries(event, departure, index)}</section>`;
  const training = isTraining(event) ? trainingSpan(departure.startsAt, round.durationMinutes) : '';
  return `<section class="solo-round-card${active ? ' is-round-active' : ''}"><div class="solo-round-card-head"><p class="solo-round-card-title" role="heading" aria-level="2"><small>Manche ${index + 1}</small><strong>${roundFlag(event, round.circuit)}${esc(eventCircuitName(event, round.circuit))}</strong></p>${roundCompactChips(round, training)}</div>${roundEntries(event, departure, index)}</section>`;
}

// Buttons of a start (enter, enter another pilot, create a crew) and what an opened start shows.
function departureActions(event: RaceEvent, departure: Departure) {
  if (departure.startsAt <= Date.now() || event.officialScheduleStatus) return '';
  const own = ownRegistration(departure);
  const mine = (departure.availability || []).filter((reg: Registration) => reg.mine && reg.status !== 'unavailable');
  const leave =
    mine.length === 1
      ? button(
          'delete-registration',
          'Me désinscrire',
          `data-departure="${departure.id}" data-id="${mine[0].id}"`,
          'secondary-button is-leave'
        )
      : '';
  return `<span class="ux-summary-registration-actions">${own || (can('endurance') && !categoryEntryOn(event)) ? button('my-registration', own ? 'Modifier mon inscription' : 'S’inscrire', `data-departure="${departure.id}"`, 'primary-button ux-summary-registration-toggle') : ''}${leave}${can('manage_registrations') ? button('new-registration', 'Inscrire un autre pilote', `data-departure="${departure.id}" data-mode="pilot"`, 'link-button ux-summary-registration-other') : ''}</span>`;
}
// The entry window of a start, empty until the pilot opens it.
function entrySection(event: RaceEvent, departure: Departure) {
  const open = departure.startsAt > Date.now() && state.registrationOpen.has(departure.id);
  return `<section class="fold-section fold-registration" ${open ? '' : 'hidden'}>${open ? renderRegistrationWorkspace(event, departure) : ''}</section>`;
}

export function renderDeparturePanel(event: RaceEvent, departure: Departure, index: number, open = false, {isPast = false} = {}) {
  const locked = departure.startsAt <= Date.now(),
    crews = departure.crews || [],
    available = pilotCount(departure.availability);
  const mine = myDepartureBadge(departure);
  return `<details class="departure-fold${isPast ? ' is-past' : ''}${mine ? ' is-mine' : ''}" id="departure-${departure.id}" ${open ? 'open' : ''}><summary><span class="fold-index">${String(index + 1).padStart(2, '0')}</span><span class="fold-date">${dateBlock(departure.startsAt, {compact: true})}<span class="fold-date-text"><strong class="ux-departure-title">Départ ${esc(timeLabel(departure.time))}</strong>${locked ? '<span class="ux-departure-date">Départ passé</span>' : ''}${mine}</span></span><span class="fold-meta">${available} pilote${available > 1 ? 's' : ''} · ${crews.length} équipage${crews.length > 1 ? 's' : ''}</span>${departureActions(event, departure)}</summary><div class="departure-fold-body">${entrySection(event, departure)}${startCrews(event, departure, crewButton(event, departure))}</div></details>`;
}

function renderPastDepartures(event: RaceEvent, items: Row[]) {
  if (!items.length) return '';
  return `<details class="past-departures-fold"><summary><span>Départs passés</span><small>${items.length} départ${items.length > 1 ? 's' : ''}</small></summary><div class="past-departures-list">${items.map(({departure, index}) => renderDeparturePanel(event, departure, index, false, {isPast: true})).join('')}</div></details>`;
}

// Official race: the player may show the pilots and crews of some of his communities only (chips above the
// starts, kept in the browser for every race). Nothing chosen, or none of them on this race: all of them.
const planningKey = () =>
  filterStorageKey('planning', {
    game: simForEvent(state.events.find(event => event.id === state.currentEventId)) || activeGame,
    communityId: state.community?.id,
    userId: state.user?.id
  });
function planningCommunities(present: any) {
  const key = planningKey();
  state.planningCommunitiesBy ??= {};
  const saved = state.planningCommunitiesBy[key] ?? readFilterState(key, state.community?.id ? [state.community.id] : []);
  state.planningCommunitiesBy[key] = filterSelection(saved, [...present.keys()]);
  return state.planningCommunitiesBy[key];
}
export function togglePlanningCommunity(id: string) {
  const event = state.events.find(item => item.id === state.currentEventId);
  if (!event?.official) return;
  const present = eventCommunities(event, state.communities, state.community),
    list = planningCommunities(present);
  if (id && !present.has(id)) return;
  const chosen = !id ? [] : list.includes(id) ? list.filter((item: string) => item !== id) : [...list, id];
  state.planningCommunitiesBy[planningKey()] = chosen;
  writeFilterState(planningKey(), chosen);
}
export function communityView(event: RaceEvent) {
  const present = eventCommunities(event, state.communities, state.community);
  const chosen = event.official ? planningCommunities(present) : [];
  const shown = filterEventCommunities(event, chosen, state.community?.id);
  return {shown: {...shown, mixedCommunities: hasMixedCommunities(shown, state.community?.id)}, present, chosen};
}
function communityFilter(present: any, chosen: string[]) {
  if (present.size < 2) return '';
  const chip = (id: string, label: string, active: boolean, tip: string) =>
    button(
      'planning-community',
      label,
      `data-community="${esc(id)}" aria-pressed="${active}"${tip ? ` data-tip="${esc(tip)}"` : ''}`,
      `race-filter-chip${active ? ' active' : ''}`
    );
  const items = [...present.values()].sort((a, b) => String(a.community.name).localeCompare(String(b.community.name), 'fr'));
  return `<div class="race-community-filter" role="group" aria-label="Communautés affichées"><span class="race-filter-title">Communautés</span><div class="race-filter-chips">${chip('', 'Toutes', !chosen.length, 'Les pilotes et équipages de toutes tes communautés')}${items.map(({community, pilots}) => chip(community.id, `${community.logoUrl ? `${communityTag({community})}<span>${esc(community.shortName || community.name)}</span>` : communityTag({community})}<small>${pilots.size}</small>`, chosen.includes(community.id), `${community.name} : ${pilots.size} pilote${pilots.size > 1 ? 's' : ''}`)).join('')}</div></div>`;
}

// Pilots who said they will miss the event, at the bottom of its page. On an endurance the
// pilots entered as "Indisponible" on a start count too.
function absencesSection(event: RaceEvent, open: boolean) {
  const names = new Map();
  for (const item of event.absences || []) names.set(item.name.toLowerCase(), item);
  for (const departure of event.departures || [])
    for (const reg of departure.availability || [])
      if (reg.status === 'unavailable' && !names.has(String(reg.name).toLowerCase())) names.set(String(reg.name).toLowerCase(), reg);
  const list = [...names.values()];
  // « Je serai absent » sits next to « M'inscrire » on each start; here, only the list.
  if (!list.length) return '';
  return `<section class="event-absences" aria-label="Pilotes absents"><h2 class="ux-course-crews-title">Absents <strong>${list.length}</strong></h2><ul>${list.map(item => `<li class="planning-free-pilot${item.mine ? ' is-mine' : ''}">${pilotName(item)}</li>`).join('')}</ul></section>`;
}
// EVENT TDZ: the event type where an endurance shows its circuit (its logo will take this place).
// EVENT TDZ: the time of the event, large, under its name (« 21h »).
function soloHeaderTime(event: RaceEvent, next: any) {
  const departure = next || (event.departures || []).at(-1);
  if (!departure) return '';
  // A race streamed from the evening before starts on another day than the date shown: said with its time.
  const {streamTime, raceTime} = streamDetails(event),
    time = isStream(event) ? raceTime : departure.time,
    nextDay = isStream(event) && raceNextDay(streamTime, raceTime);
  return `${time ? `<span class="race-header-time">Départ · ${esc(timeLabel(time))}${nextDay ? ` (${esc(weekdayLabel(Number(departure.startsAt) + 864e5))})` : ''}</span>` : ''}${headerStream(event)}`;
}
const streamWho = (event: RaceEvent) => {
  const {streamerName} = streamDetails(event);
  return streamerName ? `Avec ${streamerName}` : '';
};
function eventTypePanel(event: RaceEvent) {
  if (isStream(event)) return `<span class="event-type-panel has-access-logo">${streamPanel(event)}</span>`;
  if (isGrindfest(event))
    return `<span class="event-type-panel has-gridfest-logo"><img class="gridfest-header-logo" src="/images/event-access/gridfest-horizontal.png" alt="Gridfest" width="640" height="360"></span>`;
  if (isOfficialSolo(event)) return circuitDrawing(event.circuit);
  const logo = eventAccessLogo(event, {header: true});
  if (logo) return `<span class="event-type-panel has-access-logo">${logo}</span>`;
  const type = event.details?.type;
  return type ? `<span class="event-type-panel" data-type="${esc(type)}"><span>${esc(type)}</span></span>` : '';
}
// A « stream » event, or a race a crew streamed (« Je streame ce départ »): its stream can be rated.
export function renderEvent(message = '') {
  state.page = 'event';
  state.planEntry = null;
  state.eventSection = 'race';
  const full = state.events.find(item => item.id === state.currentEventId);
  if (!full) {
    renderHome('Cet événement n’est plus disponible.');
    return;
  }
  // A direct review link is a discussion-only view. Keep the ordinary race
  // detail (and its artwork) unchanged when the pilot opens the race itself.
  if (state.eventLinkFocus?.view === 'reviews') {
    app.eventViewData = {eventId: full.id, events: state.events, message};
    const started =
      !full.schedulePending &&
      !full.officialScheduleStatus &&
      (full.departures || []).some(d => !d.tbd && Number(d.startsAt) > 0 && d.startsAt <= Date.now());
    const hasReview = state.eventReviews,
      hasStream = false;
    invalidateStaticHtml(app);
    commitStaticHtml(
      app,
      `<div class="page-head review-page-head review-sim-${esc(simForEvent(full))}"><div><p class="home-next-label">Commentaires et avis</p><h1 class="page-title review-race-name">${esc(full.name)}</h1><p class="review-event-meta">${esc({lmu: 'Le Mans Ultimate', iracing: 'iRacing', acrally: 'Assetto Corsa Rally', ams2: 'Automobilista 2', stream: 'Stream'}[simForEvent(full)] || 'Événement')}${isStream(full) ? '' : isGrindfest(full) ? ' · Gridfest' : isSolo(full) ? ' · Événement solo' : ' · Endurance'}</p><p class="review-event-meta review-event-context">${esc(full.circuit ? circuitLabel(full.circuit, simForEvent(full)) : '')}${(full.departures || []).some(d => !d.tbd && Number(d.startsAt) > 0) ? esc((full.circuit ? ' · ' : '') + new Intl.DateTimeFormat('fr-FR', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris'}).format(new Date(Math.min(...full.departures.filter(d => !d.tbd && Number(d.startsAt) > 0).map(d => Number(d.startsAt)))))) : ''}</p></div><div class="review-page-actions">${button('open', isStream(full) ? 'Voir le stream' : 'Voir la course', `data-id="${esc(full.id)}"`, 'secondary-button')}</div></div><p class="review-event-meta">Discussion privée · ${esc(state.community?.name || 'Communauté actuelle')}</p>${full.official ? reviewCommunityLinks() : ''}<section id="event-reviews" class="event-review-panel" aria-label="Commentaires et avis"><p role="status">${hasReview || hasStream ? 'Chargement des avis…' : 'Les avis ne sont pas disponibles pour cet événement.'}</p></section>`,
      JSON.stringify([state.access, state.user?.id, state.community?.id, full.id, 'reviews'])
    );
    const focus = state.reviewFocusRequested === true;
    state.reviewFocusRequested = false;
    if (hasReview || hasStream) void mountReviewPage(app, full.id, {focus});
    notifyRender();
    return;
  }
  // The race as shown: on an official race, the pilots and crews of the chosen communities only.
  const {shown: event, present, chosen} = communityView(full);
  const now = Date.now();
  const ordered = (event.departures || [])
    .map((departure, index) => ({departure, index}))
    .sort((a, b) => Number(a.departure.startsAt) - Number(b.departure.startsAt));
  const future = ordered.filter(item => Number.isFinite(Number(item.departure.startsAt)) && Number(item.departure.startsAt) > now),
    past = ordered.filter(item => Number.isFinite(Number(item.departure.startsAt)) && Number(item.departure.startsAt) <= now),
    undated = ordered.filter(item => !Number.isFinite(Number(item.departure.startsAt)));
  const next = future[0]?.departure || null;
  // Race actions live in the header, same hierarchy as crews: sharing as a link, editing as a
  // secondary button, deletion as a discreet red link (it still asks for confirmation).
  const trash =
    '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>';
  const manageActions = `${roundPage(event) && next && can('manage_registrations') ? button('new-registration', 'Inscrire un autre pilote', `data-departure="${next.id}" data-mode="pilot"`, 'secondary-button') : ''}${canEditRace(event) ? button('edit-event', 'Modifier l’événement', `data-id="${event.id}"`, 'secondary-button') : ''}${state.manager && !event.official && !isSolo(event) ? button('make-official', 'Rendre officielle', `data-id="${event.id}"`, 'link-button') : ''}${canEditRace(event) ? button('delete-event', `${trash}<span>Supprimer l’événement</span>`, `data-id="${event.id}"`, 'danger-link') : ''}`;
  const shareAction = button('share-event', 'Partager', `data-id="${event.id}"`, 'link-button');
  const memo = state.combos ? memoHrefForEvent(event) : '';
  const memoLink = memo ? `<a class="secondary-button race-memo-link" href="${esc(memo)}">Fiche mémo</a>` : '';
  // On a narrow header, the memo and the link are in the « ⋯ » menu too: nothing lies over the date or the badges.
  const eventActions = `<span class="race-header-actions"><details class="race-actions-menu${manageActions ? '' : ' is-narrow-only'}"><summary aria-label="Actions de la course">⋯</summary><div class="race-actions-popover"><span class="race-actions-narrow">${memoLink}${shareAction}</span>${manageActions}</div></details></span>`;
  const visible = [...future, ...undated];
  const upcoming = visible
    .map(({departure, index}) =>
      renderDeparturePanel(event, departure, index, departure.id === state.selectedDepartureId || state.registrationOpen.has(departure.id))
    )
    .join('');
  // A race over several days shows its starts as a planning, one column per day.
  const days = planningDays(event);
  // The planning shows the crews and pilots of every start: no category summary above it, and the race
  // actions sit on its heading line.
  // A stream: when, the streamer's crew and the links; no start to enter.
  const joined = joinableStream(event),
    freeStream = isStream(event) && !joined;
  const starts = freeStream
    ? streamBlock(event)
    : days.length
      ? renderPlanning(event, days, departure => entrySection(event, departure), {
          crew: departure => crewButton(event, departure),
          quick: departure => quickActions(event, departure),
          cards: departure => roundCards(event, departure),
          // One date, already in the header.
          dayHead: !(isSolo(event) && days.length === 1),
          absence: isSolo(event) ? '' : absenceButton(event, 'Absent pour cette course')
        })
      : `<section class="departure-accordion" aria-label="Départs de la course">${upcoming}${renderPastDepartures(event, past)}</section>`;
  // Endurances: the badges sit under the date, the race settings (icons) under the circuit.
  const game = enduranceSim(event, event.otherGame || activeGame);
  const badges = `<span class="race-badges">${officialBadge(event)}${isSolo(event) ? accessBadge(event) : event.official ? '' : eventTypeBadge(event.eventType, game)}${schedulePendingBadge(event)}</span>`;
  app.eventViewData = {eventId: event.id, events: state.events, message};
  // Already entered elsewhere at the same time (another of his communities included): told, never blocked.
  const overlap = state.user
    ? overlappingEntries(full, state.events)
        .slice(0, 3)
        .map(item => `« ${esc(item.event.name)} »${item.event.site && !item.event.official ? ` (${esc(item.event.site.shortName)})` : ''}`)
        .join(', ')
    : '';
  const overlapNote = overlap ? `<p class="registration-overlap" role="note">⚠ Même horaire que ${overlap}, où tu es inscrit.</p>` : '';
  const gate = categoryEntryGate(full);
  const solo = isSolo(event),
    sim = game;
  // Gridfest keeps its own header.
  const soloPage = solo && !joined && !isGrindfest(event);
  const raceDate = raceDateBlock(event, !next && !undated.length);
  const panorama = joined ? joinHeaderClass(event) : soloPage ? soloHeroClass(event) : solo ? '' : endurancePanoramaClass(event, sim);
  const detailContent = `<div class="race-card-top endurance-detail-content"><div class="race-head"><div class="endurance-detail-meta">${raceDate}${badges}</div><h1 class="event-title event-name" translate="no">${esc(event.name)}</h1><span class="race-meta"><span>${trackFlag(event.circuit)}${esc(circuitLabel(event.circuit, game))}</span></span>${raceInfoChips(event)}</div></div>`;
  const singleRound = roundPage(event) && (event.rounds || []).length < 2;
  const singleRoundData: Row | null = singleRound
    ? event.rounds?.[0] || {circuit: event.circuit, durationMinutes: event.durationMinutes, categories: event.categories}
    : null;
  const singleTraining =
    singleRoundData && isTraining(event)
      ? trainingSpan((next || (event.departures || []).at(-1))?.startsAt, singleRoundData.durationMinutes)
      : '';
  const meta = freeStream ? esc(streamWho(event)) : soloCardTrack(event);
  const joinContent = () =>
    `<div class="race-card-top endurance-detail-content"><div class="race-head"><div class="endurance-detail-meta">${raceDate}${freeStream ? headerStream(event) : soloHeaderTime(event, next)}${joined ? '' : officialBadge(event)}${schedulePendingBadge(event)}</div><h1 class="event-title event-name" translate="no">${esc(joinedTitle(event))}</h1>${meta ? `<span class="race-meta"><span>${meta}</span></span>` : ''}${singleRoundData ? roundCompactChips(singleRoundData, singleTraining) : soloHeaderChips(event, {icons: true})}</div></div>`;
  const header = joined
    ? joinHero(event, joinContent())
    : soloPage
      ? `${soloHero(event, joinContent())}${soloEventDetails(event) ? `<div class="race-header-footer">${soloEventDetails(event)}</div>` : ''}`
      : solo
        ? `<div class="race-card-top"><div class="race-side">${raceDate}${badges}</div><div class="race-head"><h1 class="event-title event-name" translate="no">${esc(event.name)}</h1><span class="race-meta"><strong class="solo-header-circuit">${soloCardTrack(event)}</strong>${soloHeaderTime(event, next)}</span></div>${eventTypePanel(event)}</div>${soloEventDetails(event) ? `<div class="race-header-footer">${soloEventDetails(event)}</div>` : ''}`
        : `<div class="endurance-detail-hero">${enduranceHeader(event, sim)}${circuitDrawing(event.circuit)}${panorama ? detailContent : ''}</div>${panorama ? '' : detailContent}`;
  const started =
    !event.schedulePending &&
    !event.officialScheduleStatus &&
    (event.departures || []).some(d => !d.tbd && Number(d.startsAt) > 0 && d.startsAt <= now);
  const hasReview = state.eventReviews,
    hasStream = false;
  const linkedStreams = !solo
    ? state.events.filter(
        item =>
          isStream(item) &&
          item.streamCrew?.eventId === full.id &&
          (!chosen.length || chosen.includes(item.site?.id || state.community?.id || ''))
      )
    : [];
  const linkedStreamsNote = linkedStreams.length
    ? `<section class="linked-streams-bar" aria-label="Streams annoncés">${linkedStreams
        .map(item => {
          const info = streamDetails(item),
            span = streamSpan(info.streamTime, info.streamEnd),
            who = info.streamerName || item.name,
            open = foreignSite(item)
              ? `<a class="secondary-button" href="${esc(siteEventHref(item, activeGame))}">Ouvrir</a>`
              : button('open', 'Ouvrir', `data-id="${esc(item.id)}"`, 'secondary-button'),
            watch = info.streamUrl
              ? `<a class="link-button" href="${esc(info.streamUrl)}" target="_blank" rel="noopener noreferrer">▶ ${esc(streamPlatform(info.streamUrl))}</a>`
              : '';
          return `<div class="linked-stream-item"><span>📺 ${siteBadge(item)}<strong>${esc(who)}</strong>${span ? ` · ${esc(span)}` : ''}${item.name && item.name !== who ? ` · ${esc(item.name)}` : ''}</span><span class="linked-stream-actions">${watch}${open}</span></div>`;
        })
        .join('')}</section>`
    : '';
  const needsName =
    state.askLmuName &&
    state.user &&
    !solo &&
    !gate &&
    sim === 'lmu' &&
    simForEvent(full) === 'lmu' &&
    !document.documentElement.classList.contains('is-viewing-as') &&
    full.departures.some(d => (d.tbd || Number(d.startsAt) > now) && d.availability?.some(r => r.mine && r.status !== 'unavailable'));
  const lmuNameBar = needsName
    ? '<div class="absence-status lmu-name-bar"><p><strong>Nom dans LMU</strong><small>Facultatif : aide les responsables à t’inscrire dans le jeu.</small></p><button type="button" class="secondary-button" data-lmu-entry>Renseigner</button></div>'
    : '';
  const markup = `${panorama ? '<div class="race-hero">' : ''}<div class="event-header event-header-compact race-header event-type-${event.eventType || 'private'}${joined || soloPage ? panorama : solo ? ` is-solo-${event.access || 'open'} sim-${simForEvent(event)}` : ` is-endurance-detail endurance-sim-${sim}${panorama}`}${isGrindfest(event) ? ' is-gridfest' : ''}"${solo ? ` data-race-kind="${calendarType(event)}"` : ''} data-event-id="${event.id}">${header}</div><div id="crew-builder-root"></div>${message ? `<p class="creation-success" role="status">${esc(message)}</p>` : ''}<div class="race-controls">${communityFilter(present, chosen)}<span class="race-controls-actions">${helpContext(isGrindfest(event) ? 'gridfest' : simForEvent(event) === 'acrally' ? 'rally' : isSolo(event) ? 'solo' : 'race')}${memoLink}${shareAction}${eventActions}</span></div>${panorama ? '</div>' : ''}${lmuNameBar}${overlapNote}${linkedStreamsNote}${gate || `${categoryEntryBar(full)}${categoryEntryBoard(event)}${soloPasswordBlock(full)}${freeStream ? '' : absenceStatus(event)}${starts}${freeStream ? '' : absencesSection(event, !!(next || undated.length))}`}${hasReview || hasStream ? `<section class="review-event-bar" data-review-bar hidden aria-label="Commentaires et avis"></section>` : ''}`;
  // User-driven actions and mounted forms keep their full render lifecycle. Reviews have independent data.
  const interactive =
    state.busy ||
    message ||
    state.registrationOpen.size ||
    state.pendingCrewJoin ||
    app.querySelector('[data-crew-builder-panel]') ||
    [...app.querySelectorAll('form')].some(form => !form.closest('[hidden],details:not([open]),[data-review-bar]'));
  if (interactive) invalidateStaticHtml(app);
  commitStaticHtml(
    app,
    markup,
    JSON.stringify([state.access, state.user?.id, state.community?.id, state.permissions, state.manager, event.id]),
    {regions: '.event-header,.race-controls,.review-event-bar,.departure-accordion > .departure-fold,.past-departures-fold'}
  );
  if (hasReview || hasStream) void syncEventReviews(app, event.id);
  if (days.length) syncPlanning(app);
  notifyRender();
}

if (typeof document !== 'undefined')
  document.addEventListener('endurance:lmu-saved', () => {
    state.askLmuName = false;
  });

// The rounds are open by default; the ones the player closes stay closed when the page is drawn again.
if (typeof document !== 'undefined')
  document.addEventListener(
    'toggle',
    event => {
      const key = event.target?.dataset?.roundKey;
      if (!key) return;
      state.closedRounds ??= new Set();
      if (event.target.open) state.closedRounds.delete(key);
      else state.closedRounds.add(key);
    },
    true
  );
// A single round's frame never folds.
if (typeof document !== 'undefined')
  document.addEventListener('click', event => {
    const summary = event.target!.closest?.('.solo-round-start.is-single > summary');
    if (summary && !event.target!.closest('button,a,input,select')) event.preventDefault();
  });
