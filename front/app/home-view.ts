import {hasPlace} from '../../shared/solo-entry.ts';
import type {Departure, RaceEvent, Registration, Row} from '../types.ts';
import {afterRaceBox, afterRaceCard, loadAfterRace} from './after-race.ts';
import {commitStaticHtml, invalidateStaticHtml} from './static-render.ts';
import {eventCategoryCounts} from '../event-category-counts.ts';
import {mainNavigation} from '../main-navigation.ts';
import {soloEventCounts} from '../solo-card-counts.ts';
import {
  fusedTdzHome,
  homeView,
  homeViewSwitch,
  monthPreviewActive,
  monthPreviewSwitch,
  homeFilterBar,
  homeWeekNav,
  agendaDays,
  filterHomeEvents,
  homePriority,
  homeAdvancedPanel,
  hasActiveHomeFilters
} from './tdz-home-state.ts';
import {weekStart, parisDay, undatedEvents} from '../week-days.ts';
import {parisMonth} from '../../shared/season.ts';
import {eventSchedule} from '../schedule.ts';
import {
  enduranceArtwork,
  enduranceCardDuration,
  enduranceCardIdentity,
  enduranceSim,
  endurancePreviewClass,
  enduranceStartIcon,
  eventBackdrop
} from '../endurance-card.ts';
import {raceFilterKey, mySituation, emptyRaceFilters, normalizeRaceFilters, filteredCalendarEvents} from '../race-filters.ts';
import {readFilterState, writeFilterState, setFilterDate} from '../filter-state.ts';
import {communityLinks} from '../community-look.ts';
import {onDraft, withDraft} from '../look-preview.ts';
import {readLinks} from '../../shared/community-links.ts';
import {helpContext} from '../context-help.ts';
import {simForEvent, SIMS} from '../../shared/catalog.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';
import {
  app,
  nav,
  state,
  activeGame,
  esc,
  button,
  can,
  circuitLabel,
  EVENT_TYPES,
  CATEGORIES,
  eventTypeBadge,
  officialBadge,
  schedulePendingBadge,
  eventBadge,
  logo,
  dateLabel,
  countdown,
  groupEvents,
  notifyRender,
  notifyNav,
  otherGameEndurances
} from './core.ts';
import {raceRangeBlock} from './planning.ts';
import {calendarType, seasonCalendar, calendarMonths} from './season-calendar.ts';
import {loadArchive, siteBadge, tdzEvent} from './core.ts';
import {crewsTodoCount} from './crews-page.ts';
import {dateBlock, dayLabel, timeLabel} from '../dates.ts';
import {isGrindfest, streamersOf} from '../../shared/grindfest.ts';
import {streamerLogo} from './grindfest.ts';
import {isStream, streamDetails, streamPlatform} from '../../shared/stream.ts';
import {streamedStarts, mergedStream} from './solo.ts';
import {calendarEventsWithStreams} from '../calendar-streams.ts';
import {
  otherEndurances,
  renderWeek,
  configureTdzViews,
  weekStarts,
  block,
  kindOf,
  pendingCalendarCard,
  fitCalendarCards,
  soonOf,
  homeSideBox,
  weekQuietBanner
} from './week-view.ts';
import {
  isSolo,
  isOfficialSolo,
  streamPanel,
  eventAccessLogo,
  accessBadge,
  soloCardTrack,
  soloCardInfo,
  streamTimes,
  soloFill,
  ANY_CATEGORY
} from './solo.ts';

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'});
function datedDepartures(event: RaceEvent) {
  return (event.departures || [])
    .filter((d: Row) => Number.isFinite(Number(d.startsAt)))
    .sort((a: Row, b: Row) => Number(a.startsAt) - Number(b.startsAt));
}
// Date block of a race card: the day of the next start (the last one for archived races); times are listed below.
export function raceDateBlock(event: RaceEvent, archived: boolean) {
  // A race over several days: the span of its days ("ven. → dim. 16–18 oct.").
  const range = raceRangeBlock(event);
  if (range) return range;
  const dated = datedDepartures(event),
    upcoming = dated.filter((d: Row) => Number(d.startsAt) > Date.now());
  const shown = archived || !upcoming.length ? dated.at(-1) : upcoming[0];
  return dateBlock(shown?.startsAt);
}
// Start times grouped by day ("sam. 26 · 05h 12h 16h"), all shown alike.
export function raceStarts(event: RaceEvent, archived: boolean, allStarts = false) {
  const dated = datedDepartures(event),
    now = Date.now();
  const shown = archived || allStarts ? dated : dated.filter((d: Row) => Number(d.startsAt) > now);
  if (!shown.length) return '';
  const days = new Map();
  for (const departure of shown) {
    const key = dayKeyFormatter.format(new Date(Number(departure.startsAt)));
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(departure);
  }
  const entries = [...days.values()],
    visible = entries.slice(0, 3),
    hidden = entries.length - visible.length;
  const time = (departure: Departure) =>
    `<span class="race-start">${isSolo(event) ? '' : enduranceStartIcon}${esc(timeLabel(departure.time))}</span>`;
  return `<span class="race-starts">${visible.map(list => `<span class="race-day"><em>${esc(dayLabel(list[0].startsAt))}</em>${list.map(time).join('')}</span>`).join('')}${hidden > 0 ? `<span class="race-day race-more">+ ${hidden} jour${hidden > 1 ? 's' : ''}</span>` : ''}</span>`;
}
// Where the current pilot stands on a race: their next start with a registration, and their crew if any.

function situationBadge(event: RaceEvent, archived: boolean) {
  const mine = mySituation(event, {includePast: archived});
  if (!mine) return '';
  const when = (event.departures || []).length > 1 ? ` · ${esc(timeLabel(mine.departure.time))}` : '';
  if (isSolo(event)) {
    const categoryName = mine.reg.category === ANY_CATEGORY ? 'Peu importe' : mine.reg.category;
    if (!mine.reg.waitlistPosition && !hasPlace(mine.reg, event.rounds))
      return '<span class="event-situation is-waiting">Liste d’attente</span>';
    return mine.reg.waitlistPosition
      ? `<span class="event-situation is-waiting">Liste d’attente · ${mine.reg.waitlistPosition}${mine.reg.waitlistPosition === 1 ? 'er' : 'e'}</span>`
      : `<span class="event-situation is-crew">✓ Inscrit${categoryName ? ` · ${esc(categoryName)}` : ''}</span>`;
  }
  return mine.crew
    ? `<span class="event-situation is-crew">✓ Équipage ${esc(mine.crew.name)} · ${esc(mine.reg.category)}${when}</span>`
    : `<span class="event-situation is-registered">Inscrit · ${esc((mine.categories || [mine.reg.category]).join(' / '))}${when} · sans équipage</span>`;
}
function hasRegisteredPilot(departure: Departure) {
  return (departure?.availability || []).some((reg: Registration) => reg.status !== 'unavailable');
}
function registeredRaceStatus(event: RaceEvent, now = Date.now()) {
  const departures = [...(event.departures || [])]
    .filter(d => Number.isFinite(Number(d.startsAt)) && hasRegisteredPilot(d))
    .sort((a, b) => Number(a.startsAt) - Number(b.startsAt));
  return {next: departures.find(d => Number(d.startsAt) > now) || null};
}
function renderScope() {
  return JSON.stringify([state.access, state.user?.id, state.community?.id, state.lmuWeeklySolo === true]);
}
function syncNavSection(page: any) {
  for (const item of nav.querySelectorAll('.nav-section-button')) {
    const action = item.dataset.action;
    const current =
      action === 'week'
        ? ['week', 'event', 'home'].includes(page) || (page === 'form' && Boolean(state.currentEventId))
        : action === 'planning'
          ? page === 'planning' || (page === 'form' && !state.currentEventId)
          : action === 'crews-page'
            ? page === 'crews'
            : action === page;
    const value = current ? 'page' : 'false';
    if (item.getAttribute('aria-current') !== value) item.setAttribute('aria-current', value);
  }
}
export function renderNav() {
  commitStaticHtml(
    nav,
    '<div class="nav-sections" role="group" aria-label="Sections">' +
      mainNavigation(state, activeGame)
        .map(({href, label, css, action}) =>
          action === 'crews-page'
            ? crewsTab()
            : action
              ? button(action, esc(label), '', 'nav-section-button ' + css)
              : `<a class="nav-section-button ${css}" href="${href}">${esc(label)}</a>`
        )
        .join('') +
      '</div>',
    renderScope()
  );
  syncNavSection(state.page);
  notifyNav();
}
document.addEventListener('endurance:render', event => syncNavSection(event.detail?.page));
// « Équipages » for the organisers, with the number of pilots waiting for a crew and of requests.
function crewsTab() {
  if (state.access !== 'member' || !can('crews')) return '';
  const count = crewsTodoCount();
  return button(
    'crews-page',
    `Équipages${count ? `<span class="nav-count" aria-label="${count} à traiter">${count}</span>` : ''}`,
    '',
    'nav-section-button nav-crews-button'
  );
}
document.addEventListener('endurance:crews-count', () => {
  const tab = nav.querySelector('.nav-crews-button');
  if (tab) {
    invalidateStaticHtml(nav);
    tab.outerHTML = crewsTab();
  }
  syncNavSection(state.page);
});
// Solo event card: one bottom line with the start (« 21h »), the places and where the pilot stands.
function soloCardFoot(event: RaceEvent, archived: boolean, situation: string, agenda = false) {
  const dated = datedDepartures(event),
    shown = archived ? dated.at(-1) : dated.find(d => Number(d.startsAt) > Date.now()) || dated.at(-1);
  const start = shown
    ? `<span class="solo-card-start"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>${esc(timeLabel(shown.time))}</span>`
    : '';
  // A stream: its times are above, nobody enters.
  if (isStream(event)) return situation ? `<span class="solo-card-foot"><span class="race-situation">${situation}</span></span>` : '';
  return `<span class="solo-card-foot">${agenda && dated.length > 1 ? raceStarts(event, archived, true) : start + (event.official && (event.departures || []).length > 1 ? raceStarts(event, archived) : '')}${soloFill(event, shown, (event.departures || []).length > 1 ? soloEventCounts(event, {archived}) : undefined)}${situation ? `<span class="race-situation">${situation}</span>` : ''}</span>`;
}
// EVENT TDZ card: no circuit map; the panel is kept for the logo of the event type (OPEN, SAFE, BOULOULES…),
// using the simulator-specific OPEN/SAFE artwork.
function soloCircuit(event: RaceEvent) {
  // Gridfest: its own wordmark and the streamers' logos.
  if (isGrindfest(event))
    return `<span class="race-card-circuit race-card-type-logo gridfest-card-panel" aria-hidden="true"><img class="gridfest-card-logo" src="/images/event-access/gridfest-stacked.png" alt="Gridfest" width="308" height="320"></span>`;
  if (isStream(event))
    return `<span class="race-card-circuit race-card-type-logo is-stream" aria-hidden="true">${streamPanel(event)}</span>`;
  return `<span class="race-card-circuit race-card-type-logo" data-type="${esc(event.details?.type || '')}" aria-hidden="true">${eventAccessLogo(event)}</span>`;
}
// The same native card is used in the calendar and the stream form's live preview.
export function streamEventCard(event: RaceEvent, {preview = false, archived = false} = {}) {
  const details = streamDetails(event),
    title = esc(event.name || 'Le titre de ton stream');
  const open = preview
    ? `<span class="event-name" translate="no">${title}</span>`
    : `<button type="button" class="event-name stream-card-title" data-action="open" data-id="${esc(event.id)}" translate="no">${title}</button>`;
  const watch = details.streamUrl
    ? `<a class="primary-button stream-button" href="${esc(details.streamUrl)}" target="_blank" rel="noopener noreferrer">Regarder sur ${esc(streamPlatform(details.streamUrl))} →</a>`
    : '';
  return `<article class="event-card event-card-harmonized race-card event-type-private is-solo is-solo-open sim-stream stream-event-card tdz-event-artwork${archived ? ' archived' : ''}" data-race-kind="stream"><div class="event-card-body race-card-body"><div class="race-card-content"><div class="race-card-top">${raceDateBlock(event, archived)}<div class="race-head">${open}${details.streamerName ? `<span class="race-meta">Avec <span translate="no">${esc(details.streamerName)}</span></span>` : ''}${accessBadge(event)}</div></div>${details.description ? `<p class="stream-description">${esc(details.description)}</p>` : ''}<div class="stream-card-times">${esc(streamTimes(event))}</div>${soloCardInfo(event)}${archived || watch ? `<div class="stream-card-actions">${archived ? '<small>Stream passé</small>' : ''}${watch}</div>` : ''}</div><div class="race-card-circuit race-card-type-logo is-stream">${streamPanel(event)}</div></div></article>`;
}
function eventCard(item: Row, options?: {agenda?: boolean}) {
  return afterRaceCard(item.event, eventCardMarkup(item, options));
}
function eventCardMarkup({event, next, running, archived, end}: Row, {agenda = false} = {}) {
  if (isStream(event)) return streamEventCard(event, {archived});
  const registered = registeredRaceStatus(event);
  const displayNext = registered.next;
  const untilNext = displayNext ? displayNext.startsAt - Date.now() : Infinity,
    statusClass = archived && !running ? 'finished' : displayNext && untilNext <= 3600000 ? 'soon' : 'upcoming';
  const status = archived
    ? running
      ? 'En cours'
      : `Terminé · ${esc(dateLabel({startsAt: end}))}`
    : displayNext
      ? `Prochain départ avec pilotes : ${esc(dateLabel(displayNext))} à ${esc(timeLabel(displayNext.time))} · <span data-countdown="${displayNext.startsAt}">${countdown(displayNext.startsAt)}</span>`
      : next
        ? 'Aucun départ à venir avec pilote inscrit'
        : 'Dates à confirmer';
  const situation = `${schedulePendingBadge(event)}${situationBadge(event, archived)}`;
  const solo = isSolo(event) && !isOfficialSolo(event);
  const tdzArtwork = agenda && tdzEvent(event) && solo && !isGrindfest(event) ? ' tdz-event-artwork' : '';
  const rawBackdrop = tdzArtwork ? eventBackdrop(event) : null;
  const tdzBackdrop = rawBackdrop?.panorama ? rawBackdrop : null;
  const calendarDate = raceDateBlock(event, archived);
  const game = enduranceSim(event);
  const categoryCounts = solo ? null : eventCategoryCounts(event);
  const enduranceDate = solo ? '' : `<span class="race-endurance-date">${calendarDate}${enduranceCardIdentity(event)}</span>`;
  const classification = solo
    ? officialBadge(event) + accessBadge(event)
    : `<span class="race-endurance-meta"><span class="race-endurance-types">${officialBadge(event) || eventTypeBadge(event.eventType, game)}</span>${enduranceCardDuration(event)}</span>`;
  // A real two-column layout for the agenda. Nested display:contents grid items
  // spanning several rows can be measured taller than their button in iOS WebKit.
  if (agenda && !solo)
    return `<button class="event-card event-card-harmonized race-card event-type-${event.eventType || 'private'} is-endurance endurance-sim-${game}${endurancePreviewClass(event)} agenda-endurance ${archived ? 'archived' : ''}" data-action="open" data-id="${event.id}"><span class="event-card-body race-card-body"><span class="race-card-top">${enduranceArtwork(event)}</span><span class="race-card-content"><span class="race-head">${enduranceDate}<span class="event-name" translate="no">${siteBadge(event)}${event.streamedBy ? `📺 Stream ${esc(String(event.streamedBy.streamTime || '').replace(':', 'h'))} · ` : ''}${esc(event.name)}</span><span class="race-meta" translate="no">${trackFlag(event.circuit)}${esc(circuitLabel(event.circuit, game))}</span>${classification}</span>${raceStarts(event, archived, true)}${situation ? `<span class="race-situation">${situation}</span>` : ''}<span class="race-fill"><span class="event-category-badges">${(event.categories || []).map((category: string) => eventBadge(category, categoryCounts!.get(category), game)).join('')}</span></span><span class="event-card-status"><span class="event-countdown ${statusClass}" ${displayNext && !archived ? `data-status-time="${displayNext.startsAt}"` : ''}>${status}</span></span></span></span></button>`;
  return `<button class="event-card event-card-harmonized race-card event-type-${event.eventType || 'private'}${solo ? ` is-solo is-solo-${event.access || 'open'} sim-${simForEvent(event)}` : ` is-endurance endurance-sim-${enduranceSim(event)}${endurancePreviewClass(event)}`}${isGrindfest(event) ? ' is-gridfest' : ''}${tdzArtwork}${tdzBackdrop ? ' has-tdz-preview' : ''} ${archived ? 'archived' : ''}"${tdzBackdrop ? ` style="--tdz-preview-pano:url('${esc(tdzBackdrop.panorama)}')"` : ''}${solo ? ` data-race-kind="${calendarType(event)}"` : ''} data-action="open" data-id="${event.id}"><span class="event-card-body race-card-body"><span class="race-card-content"><span class="race-card-top">${solo ? calendarDate : enduranceArtwork(event)}<span class="race-head">${enduranceDate}<span class="event-name" translate="no">${siteBadge(event)}${event.streamedBy ? `📺 Stream ${esc(String(event.streamedBy.streamTime || '').replace(':', 'h'))} · ` : ''}${esc(event.name)}</span><span class="race-meta" translate="no">${solo ? soloCardTrack(event) : trackFlag(event.circuit) + esc(circuitLabel(event.circuit, game))}</span>${classification}</span></span>${
    isGrindfest(event)
      ? `<span class="gridfest-avatars" aria-hidden="true">${streamersOf(event)
          .map(streamer => streamerLogo(streamer))
          .join('')}</span>`
      : ''
  }${solo ? `${soloCardInfo(event)}${soloCardFoot(event, archived, situation, agenda)}</span>${soloCircuit(event)}` : `${raceStarts(event, archived, agenda)}${situation ? `<span class="race-situation">${situation}</span>` : ''}<span class="race-fill"><span class="event-category-badges">${(event.categories || []).map((category: string) => eventBadge(category, categoryCounts!.get(category), game)).join('')}</span></span></span>`}<span class="event-card-status"><span class="event-countdown ${statusClass}" ${displayNext && !archived ? `data-status-time="${displayNext.startsAt}"` : ''}>${status}</span></span></span></button>`;
}
// Filters of the race list (communities, type, category, dates, situation), kept in the browser.
const emptyFilters = emptyRaceFilters;
// The events calendar keeps its own filters (simulator, event type), apart from the endurances'.
const filterKey = () => raceFilterKey(activeGame, state.listFormat, {communityId: state.community?.id, userId: state.user?.id});
const inTdzHome = () => fusedTdzHome() && state.page === 'week';
export function raceFilters() {
  state.raceFiltersBy ??= {};
  const key = filterKey();
  state.raceFiltersBy[key] = normalizeRaceFilters(state.raceFiltersBy[key] ?? readFilterState(key), {
    game: activeGame,
    format: state.listFormat,
    communityIds: (state.communities || []).map(item => item.id).filter(Boolean),
    kindIds: [
      ...new Set([
        ...(state.eventTypes || []),
        ...state.events
          .filter(event => event.format === 'solo')
          .map(event => event.details?.type || '')
          .filter(Boolean)
      ])
    ]
  });
  return state.raceFiltersBy[key];
}
export function saveRaceFilters() {
  writeFilterState(filterKey(), raceFilters());
}
export function resetRaceFilters() {
  state.raceFiltersBy ??= {};
  state.raceFiltersBy[filterKey()] = emptyFilters();
  saveRaceFilters();
}
// A filter group toggles its values (several may be chosen); the situation is a single choice.
export function toggleRaceFilter(group: string, value: unknown) {
  const filters = raceFilters();
  if (group === 'situation') filters.situation = filters.situation === value ? '' : value;
  else if (Array.isArray(filters[group]))
    filters[group] = filters[group].includes(value) ? filters[group].filter(item => item !== value) : [...filters[group], value];
  saveRaceFilters();
}
const activeFilterCount = (filters: Row) =>
  filters.communities.length +
  filters.types.length +
  filters.categories.length +
  filters.sims.length +
  filters.kinds.length +
  (filters.from || filters.to ? 1 : 0) +
  (filters.situation ? 1 : 0);
// Communities offered: the player's ones (only when he has several).
const filterCommunities = () => (state.communities || []).filter(item => item.id);

function filterChip(group: string, value: string, label: string, active: boolean, extra = '') {
  return button(
    'race-filter',
    label,
    `data-group="${group}" data-value="${esc(value)}" aria-pressed="${active}" ${extra}`,
    `race-filter-chip${active ? ' active' : ''}`
  );
}
function filterPanel(events: RaceEvent[], filters: Row) {
  const communities = filterCommunities();
  // LMU: its six categories, always; iRacing (many classes): the ones its races use, in the catalog's order.
  const used = new Set(events.flatMap((event: RaceEvent) => event.categories || []));
  const categoriesShown = [
    ...new Set([...CATEGORIES.filter(category => activeGame === 'lmu' || used.has(category)), ...used, ...filters.categories])
  ].filter(category => category !== ANY_CATEGORY);
  const group = (title: string, content: string) =>
    `<div class="race-filter-group"><span class="race-filter-title">${title}</span><div class="race-filter-chips">${content}</div></div>`;
  const mark = (item: Row) => (item.logoUrl ? `<img src="${esc(item.logoUrl)}" alt="">` : '');
  const parts = [];
  const dates = group(
    'Dates',
    `<label class="race-filter-date"><span>Du</span><input type="date" data-race-filter-date="from" value="${esc(filters.from)}"></label><label class="race-filter-date"><span>Au</span><input type="date" data-race-filter-date="to" value="${esc(filters.to)}"></label>`
  );
  if (state.listFormat === 'solo') {
    // Events calendar: simulator, event type of the community, dates, entered or not.
    const kinds = [...new Set([...state.eventTypes, ...events.map((event: RaceEvent) => event.details?.type || '').filter(Boolean)])];
    parts.push(
      group(
        'Simu',
        SIMS.map(sim =>
          filterChip('sims', sim.id, `<span class="event-sim-badge sim-${sim.id}">${esc(sim.short)}</span>`, filters.sims.includes(sim.id))
        ).join('')
      )
    );
    if (kinds.length)
      parts.push(group('Type', kinds.map(kind => filterChip('kinds', kind, esc(kind), filters.kinds.includes(kind))).join('')));
    parts.push(dates);
    parts.push(
      group(
        'Ma situation',
        [
          ['registered', 'Inscrit'],
          ['free', 'Pas inscrit'],
          ['absent', 'Absent']
        ]
          .map(([value, label]) => filterChip('situation', value, label, filters.situation === value))
          .join('')
      )
    );
    return `<section class="race-filter-panel" aria-label="Filtres des événements">${parts.join('')}${activeFilterCount(filters) ? `<div class="race-filter-foot">${button('race-filter-reset', 'Effacer les filtres', '', 'link-button')}</div>` : ''}</section>`;
  }
  if (communities.length > 1)
    parts.push(
      group(
        'Communautés',
        communities
          .map(item =>
            filterChip(
              'communities',
              item.id,
              `${mark(item)}<span>${esc(item.shortName || item.name)}</span>`,
              filters.communities.includes(item.id),
              `data-tip="${esc(item.name)} : courses avec des inscrits ou des équipages de cette communauté ; les courses privées sont celles de cet espace."`
            )
          )
          .join('')
      )
    );
  parts.push(
    group(
      'Type',
      [['official', 'Officielles'], ...Object.entries(EVENT_TYPES).map(([key, item]) => [key, item.label])]
        .map(([value, label]) => filterChip('types', value, esc(label), filters.types.includes(value)))
        .join('')
    )
  );
  if (categoriesShown.length)
    parts.push(
      group(
        'Catégorie',
        categoriesShown
          .map(category =>
            filterChip('categories', category, `${logo(category)}<span>${esc(category)}</span>`, filters.categories.includes(category))
          )
          .join('')
      )
    );
  parts.push(dates);
  parts.push(
    group(
      'Ma situation',
      [
        ['registered', 'Inscrit'],
        ['crew', 'Avec équipage'],
        ['no-crew', 'Sans équipage'],
        ['free', 'Pas inscrit']
      ]
        .map(([value, label]) => filterChip('situation', value, label, filters.situation === value))
        .join('')
    )
  );
  return `<section class="race-filter-panel" aria-label="Filtres des courses">${parts.join('')}${activeFilterCount(filters) ? `<div class="race-filter-foot">${button('race-filter-reset', 'Effacer les filtres', '', 'link-button')}</div>` : ''}</section>`;
}
if (typeof document !== 'undefined')
  document.addEventListener('change', event => {
    const field = event.target;
    if (!field?.dataset?.raceFilterDate || inTdzHome()) return;
    setFilterDate(raceFilters(), field.dataset.raceFilterDate, field.value);
    saveRaceFilters();
    renderHome();
  });

// Not a member of the community (or not signed in): no data, only how to get in.
// Welcome screen for visitors (not signed in, or not members of the community): what the site does, and the
// Discord sign-in. The main address presents the platform; a community site presents the community.
const DISCORD_MARK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.5 5.3A16.3 16.3 0 0 0 15.4 4l-.5 1.1a14.6 14.6 0 0 0-5.8 0L8.6 4a16.1 16.1 0 0 0-4.1 1.3C1.9 9.2 1.2 13 1.6 16.8A16.8 16.8 0 0 0 6.7 19l1.2-1.7c-.7-.3-1.4-.7-2-1.2l.5-.4c3.8 1.8 7.8 1.8 11.6 0l.5.4c-.6.5-1.3.9-2 1.2l1.2 1.7a16.7 16.7 0 0 0 5.1-2.2c.5-4.4-.9-8.2-3.3-11.5ZM8.5 14.7c-1.2 0-2.1-1.1-2.1-2.4 0-1.4.9-2.4 2.1-2.4s2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Zm7 0c-1.2 0-2.1-1.1-2.1-2.4 0-1.4.9-2.4 2.1-2.4s2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Z"/></svg>`;
const WELCOME_FEATURES = [
  [
    'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
    'Disponibilités heure par heure',
    'Chaque pilote indique ses relais possibles ; les trous du plateau se voient d’un coup d’œil.'
  ],
  [
    'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm13 9v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
    'Création d’équipage',
    'Crée ton équipage en quelques clics : catégorie, voiture, coéquipiers, puis les relais de chacun.'
  ],
  [
    'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    'Calendrier LMU et iRacing',
    'Les endurances officielles iRacing arrivent toutes seules, avec leurs horaires dès qu’ils sont publiés.'
  ],
  [
    'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z',
    'Pensé pour Discord',
    'Connexion en un clic avec ton compte Discord, et récap des courses de la semaine sur le serveur.'
  ]
];
export function communityGate() {
  const name = esc(state.community?.name || 'cette communauté');
  const login = `<a class="welcome-discord" href="/api/auth/discord?return=${encodeURIComponent(location.pathname + location.hash)}">${DISCORD_MARK}<span>Se connecter avec Discord</span></a>`;
  const invite = state.community?.discordInviteUrl
    ? `<a class="secondary-button welcome-invite" href="${esc(state.community.discordInviteUrl)}" rel="noopener"><span>Rejoindre le serveur Discord</span></a>`
    : '';
  const partner = state.platformDiscordUrl
    ? `<a class="secondary-button" href="${esc(state.platformDiscordUrl)}" rel="noopener">Trouver une communauté partenaire</a>`
    : '';
  const trust =
    '<p class="welcome-trust"><span aria-hidden="true">🔒</span> Connexion via Discord : aucun mot de passe, seuls ton pseudo et ton avatar sont utilisés. <a href="/privacy.html#connexion">En savoir plus</a></p>';
  const look = state.community?.appearance || {},
    tagline = state.access === 'anonymous' && !state.openSite ? look.tagline : '';
  let kicker, title, lead, actions;
  if (state.openSite) {
    kicker = 'Simracing · Endurance';
    title = 'Vos endurances en équipe, enfin simples à organiser';
    lead =
      'Inscriptions, disponibilités, création d’équipage et relais : tout le plateau au même endroit, pour Le Mans Ultimate et iRacing.';
    actions = `<div class="welcome-actions">${login}<a class="secondary-button" href="/demande-communaute.html">Demander un espace pour ta communauté</a></div>${trust}`;
  } else if (state.access === 'anonymous') {
    kicker = tagline ? '' : name;
    const section = location.pathname.split('/')[1];
    title = tagline
      ? name
      : section === 'events'
        ? esc(state.soloLabel) || 'Événements'
        : section === 'iracing'
          ? 'Endurances iRacing'
          : section === 'lmu'
            ? 'Endurances Le Mans Ultimate'
            : 'Bienvenue dans ta communauté';
    lead = tagline ? esc(tagline) : 'Connecte-toi avec Discord pour voir les courses et t’inscrire.';
    const links = readLinks(look.links),
      known = links.some(link => link.url === state.community?.discordInviteUrl);
    actions = `<div class="welcome-actions">${login}${known ? '' : invite}${communityLinks(links, 'secondary-button welcome-invite')}</div>${trust}`;
  } else if (state.access === 'not-member') {
    kicker = name;
    title = `Rejoins ${name} pour rouler avec eux`;
    lead = `Tu n’es pas encore membre du serveur Discord de ${name}. Rejoins-le, puis demande à un administrateur un rôle autorisé à accéder à Endurance Manager.`;
    actions = `<div class="welcome-actions">${invite}${partner}</div>`;
  } else if (state.access === 'forbidden') {
    kicker = name;
    title = 'Accès réservé';
    lead =
      'Ton compte Discord est connecté, mais aucun de tes rôles ne t’autorise à accéder à Endurance Manager. Demande l’accès à un administrateur du Discord.';
    actions = '';
  } else {
    kicker = name;
    title = 'Accès momentanément indisponible';
    lead = `L’accès à ${name} ne peut pas être vérifié pour le moment. Réessaie dans quelques minutes.`;
    actions = '';
  }
  if (state.grindfest && !state.openSite && state.access === 'not-member' && location.pathname.startsWith('/events/')) {
    title = `Rejoins ${name} pour le Gridfest`;
    lead = `Rejoins le serveur Discord de ${name} pour participer.`;
    actions = `<div class="welcome-actions">${invite}${button('refresh', 'Vérifier mon accès', '', 'secondary-button')}</div><p class="welcome-trust">Déjà rejoint ? Attends une minute puis vérifie ton accès.</p>`;
  }
  // Signed in but without access here: the communities he can enter, one click each.
  const elsewhere = ['not-member', 'forbidden'].includes(state.access) ? state.elsewhere || [] : [];
  if (elsewhere.length)
    actions += `<div class="welcome-elsewhere"><p>Tes communautés</p><div class="welcome-actions">${elsewhere.map(item => `<a class="secondary-button" href="${esc(item.url)}">${item.logoUrl ? `<img src="${esc(item.logoUrl)}" alt="" width="20" height="20">` : ''}<span>${esc(item.name)} →</span></a>`).join('')}</div></div>`;
  const features = WELCOME_FEATURES.map(
    ([icon, heading, text]) =>
      `<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg><strong>${heading}</strong><span>${text}</span></li>`
  ).join('');
  return `<section class="community-gate welcome${state.access === 'anonymous' ? ' is-visitor' : ''}" aria-labelledby="community-gate-title">
    <div class="welcome-hero">${state.access === 'anonymous' && !state.openSite && look.logoUrl ? `<img class="welcome-logo" src="${esc(look.logoUrl)}" alt="" width="76" height="76">` : ''}${kicker ? `<p class="welcome-kicker">${kicker}</p>` : ''}<h1 id="community-gate-title">${title}</h1><p class="welcome-lead">${lead}</p>${actions}</div>
    ${tagline ? '' : `<ul class="welcome-features">${features}</ul>`}</section>`;
}
const filterButton = (filtered: boolean) =>
  button(
    'race-filter-toggle',
    `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 5h18l-7 8v6l-4 2v-8z"/></svg><span>Filtres</span>${filtered ? `<em>${filtered}</em>` : ''}`,
    `aria-expanded="${!!state.raceFilterOpen}" data-tip="Simu, type, dates, ta situation"`,
    `event-filter-button race-filter-toggle${filtered ? ' has-filters' : ''}`
  );
// EVENT TDZ: the season's calendar (season-calendar.mjs). Past events of the season come from the archive, loaded once.
// Month or list (Nathan 2026-11-07): EVENT TDZ opens on its month, the endurances on their list; the choice is kept.
const viewKey = (solo: boolean) => `calendar-view:${solo ? 'solo' : 'endurance'}`;
export function calendarView(solo: boolean) {
  state.calendarViews ??= {};
  if (state.calendarViews[viewKey(solo)] === undefined) {
    let saved = '';
    try {
      saved = localStorage.getItem(viewKey(solo)) || '';
    } catch {}
    state.calendarViews[viewKey(solo)] = saved === 'month' || saved === 'list' ? saved : '';
  }
  return state.calendarViews[viewKey(solo)] || (solo && state.eventTdz && state.tdzSeason ? 'month' : 'list');
}
export function setCalendarView(solo: boolean, view: string) {
  state.calendarViews ??= {};
  state.calendarViews[viewKey(solo)] = view;
  state.calendarDay = null;
  try {
    localStorage.setItem(viewKey(solo), view);
  } catch {}
}
const viewSwitch = (solo: boolean) => {
  const view = calendarView(solo);
  return `<div class="cal-view" role="group" aria-label="Affichage">${[
    ['list', 'Liste'],
    ['month', 'Mois']
  ]
    .map(([key, label]) => button('cal-view', label, `data-view="${key}" aria-pressed="${view === key}"`, 'event-filter-button'))
    .join('')}</div>`;
};
// The events' list and month also show the endurance starts the community streams (« Je streame ce départ »), as
// streams; a stream announced during one of them is that start's (Nathan, 2026-11-08). The other endurances stay in
// Endurance. upcoming: only the starts not over yet (the list); otherwise all of them (the month).
function withStreamedEndurances(events: RaceEvent[], {upcoming = false} = {}) {
  const starts = streamedStarts([
    ...state.events,
    ...otherEndurances(() => {
      if (state.page === 'home') renderHome();
    })
  ]);
  const now = Date.now(),
    shown = upcoming ? starts.filter(start => Number(start.endsAt || start.startsAt) > now) : starts;
  return [
    ...events.filter((event: RaceEvent) => !mergedStream(event, starts)),
    ...shown.map(({event, departure, reg}) => ({...event, departures: [departure], streamedBy: reg}))
  ];
}
// The month view (season-calendar.mjs). Past events of the season come from the archive, loaded once.
function monthCardRenderers() {
  const now = Date.now();
  return {
    renderEntry: (item: Row) =>
      afterRaceCard(
        item.event,
        block({...item, kind: kindOf(item.event), pending: item.starts.every((start: Row) => start.departure.hideClock === true)}, now, {
          rich: true,
          selectedDeparture: true
        }),
        {departures: item.departures, now}
      ),
    renderPending: (event: RaceEvent) => pendingCalendarCard(event, now, {rich: true})
  };
}
function renderSeasonCalendar(formatEvents: RaceEvent[], raceFilter: any, filtered: boolean, message: string, solo: boolean) {
  if (!state.archiveLoaded && !state.archiveLoading) {
    state.archiveLoading = true;
    loadArchive()
      .then(() => {
        state.archiveLoading = false;
        if (state.page === 'home') renderHome();
      })
      .catch(() => {
        state.archiveLoading = false;
      });
  }
  const options = {communityId: state.community?.id};
  const events = [
    ...filteredCalendarEvents(formatEvents, raceFilter, {...options, archived: false}),
    ...filteredCalendarEvents(formatEvents, raceFilter, {...options, archived: true})
  ];
  const mine = state.calendarMine === true,
    season = solo && state.eventTdz ? state.tdzSeason : null;
  let shown = events,
    kinds = '';
  if (solo) {
    // The events' calendar also shows the endurance starts the community streams (« Je streame ce départ »), in violet;
    // a stream announced during one of them is that start's (Nathan, 2026-11-08). The other endurances stay in Endurance.
    shown = withStreamedEndurances(events);
    const kind = ['event', 'stream'].includes(state.calendarKind) ? state.calendarKind : 'all';
    if (kind === 'event') shown = shown.filter(event => isSolo(event) && !isStream(event));
    if (kind === 'stream') shown = shown.filter(event => isStream(event) || event.streamedBy);
    kinds = [
      ['all', 'Tout'],
      ['event', 'Events'],
      ['stream', '📺 Streams']
    ]
      .map(([key, label]) => button('cal-kind', label, `data-kind="${key}" aria-pressed="${!mine && kind === key}"`, 'event-filter-button'))
      .join('');
  }
  const filters = `<div class="event-filter" role="group" aria-label="Filtrer les événements">${kinds}${button('cal-mine', 'Mes courses', `aria-pressed="${mine}"`, 'event-filter-button')}${filterButton(filtered)}</div>`;
  const calendar = seasonCalendar(shown, {
    ...monthCardRenderers(),
    mineOnly: mine,
    canEdit: Boolean(season) && can('create_race'),
    setting: season
  });
  commitStaticHtml(
    app,
    `<div class="page-head cal-head"><h1 class="page-title">${solo ? esc(state.soloLabel).toUpperCase() : 'ENDURANCE'}</h1>${viewSwitch(solo)}${filters}${calendar.head}${helpContext('calendar')}</div>${state.raceFilterOpen ? filterPanel(formatEvents, raceFilter) : ''}${message ? `<p class="creation-success" role="status">${esc(message)}</p>` : ''}${calendar.body}${afterRaceBox()}`,
    renderScope()
  );
  notifyRender();
  loadAfterRace(() => {
    if (state.page === 'home') renderHome();
  });
}
// The preview of « Apparence » follows the sentence, the links and the names being written.
onDraft(() => {
  if (!state.community) return;
  state.community = withDraft(state.community);
  renderHome();
});
export function renderHome(message = '') {
  if (fusedTdzHome()) {
    state.page = 'week';
    state.editingEvent = null;
    state.drafts = {};
    state.registrationOpen.clear();
    renderWeek(message);
    return;
  }
  if (state.access !== 'member') {
    state.page = 'home';
    commitStaticHtml(app, communityGate(), renderScope());
    notifyRender();
    return;
  }
  state.page = 'home';
  state.currentEventId = null;
  state.editingEvent = null;
  state.drafts = {};
  state.registrationOpen.clear();
  const solo = state.listFormat === 'solo';
  const formatEvents = state.events.filter(event => (event.format === 'solo') === solo);
  const raceFilter = raceFilters(),
    filtered = activeFilterCount(raceFilter);
  const filteredList = filteredCalendarEvents(formatEvents, raceFilter, {
    communityId: state.community?.id,
    archived: state.eventFilter === 'archived'
  });
  const listEvents = solo && state.eventFilter !== 'archived' ? withStreamedEndurances(filteredList, {upcoming: true}) : filteredList;
  if (calendarView(solo) === 'month') {
    renderSeasonCalendar(formatEvents, raceFilter, filtered, message, solo);
    return;
  }
  const hasMine = listEvents.some(event => mySituation(event));
  if (state.eventFilter === 'mine' && !hasMine) state.eventFilter = 'upcoming';
  const mineOnly = state.eventFilter === 'mine';
  const groups = groupEvents(
    mineOnly ? listEvents.filter(event => mySituation(event)) : listEvents,
    mineOnly ? 'upcoming' : state.eventFilter
  );
  const filters = `<div class="event-filter" role="group" aria-label="Filtrer les événements">${button('event-filter', 'À venir', `data-filter="upcoming" aria-pressed="${state.eventFilter === 'upcoming'}"`, 'event-filter-button')}${hasMine ? button('event-filter', 'Mes courses', `data-filter="mine" aria-pressed="${state.eventFilter === 'mine'}"`, 'event-filter-button') : ''}${button('event-filter', 'Archivés', `data-filter="archived" aria-pressed="${state.eventFilter === 'archived'}"`, 'event-filter-button')}${button('race-filter-toggle', `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 5h18l-7 8v6l-4 2v-8z"/></svg><span>Filtres</span>${filtered ? `<em>${filtered}</em>` : ''}`, `aria-expanded="${!!state.raceFilterOpen}" data-tip="${solo ? 'Simu, type, dates, ta situation' : 'Communautés, type, catégorie, dates, ta situation'}"`, `event-filter-button race-filter-toggle${filtered ? ' has-filters' : ''}`)}</div>`;
  commitStaticHtml(
    app,
    `<div class="page-head"><h1 class="page-title">${solo ? esc(state.soloLabel).toUpperCase() : 'ENDURANCE'}</h1>${viewSwitch(solo)}${filters}${helpContext('calendar')}</div>${state.raceFilterOpen ? filterPanel(formatEvents, raceFilter) : ''}${message ? `<p class="creation-success" role="status">${esc(message)}</p>` : ''}${afterRaceBox()}${groups.length ? `<div class="event-agenda">${groups.map(group => `<section class="event-period" aria-labelledby="period-${group.key}"><h2 class="event-period-heading" id="period-${group.key}"><span>${esc(group.label)}</span><small>${group.items.length} événement${group.items.length > 1 ? 's' : ''}</small></h2><div class="event-list">${group.items.map(eventCard).join('')}</div></section>`).join('')}</div>` : `<div class="empty">${filtered ? `${solo ? 'Aucun événement ne correspond aux filtres.' : 'Aucune course ne correspond aux filtres.'} ${button('race-filter-reset', 'Effacer les filtres', '', 'link-button')}` : state.eventFilter === 'upcoming' ? 'Aucun événement à venir.' : 'Aucun événement archivé.'}</div>`}`,
    renderScope(),
    {regions: '.event-period'}
  );
  notifyRender();
  loadAfterRace(() => {
    if (state.page === 'home') renderHome();
  });
}

export {simChosen, openSimChooser} from '../sim-chooser.ts';

export {mySituation} from '../race-filters.ts';

// Unified month and list reuse the existing TDZ calendar and native event cards.
export function renderTdzCalendar(message = '') {
  state.page = 'week';
  state.currentEventId = null;
  const seasonSetting = state.eventTdz ? state.tdzSeason : null;
  const visibleMonths = homeView() === 'month' ? calendarMonths(seasonSetting) : [];
  // What is still loading draws the calendar again: the message just shown stays.
  const rerender = () => {
    if (state.page === 'week' && fusedTdzHome() && homeView() !== 'week') renderTdzCalendar(message);
  };
  const needsArchive =
    homeView() === 'month'
      ? !state.calendarMonth || state.calendarMonth <= parisMonth() || visibleMonths.some(m => m <= parisMonth())
      : weekStart(Date.now(), Number(state.weekOffset) || 0) * 86400000 < Date.now() - 86400000;
  if (needsArchive && !state.archiveLoaded && !state.archiveLoading) {
    state.archiveLoading = true;
    loadArchive()
      .then(() => {
        state.archiveLoading = false;
        rerender();
      })
      .catch(() => {
        state.archiveLoading = false;
      });
  }
  const races = [
    ...new Map(
      [
        ...state.events,
        ...otherEndurances(rerender),
        ...(needsArchive ? otherGameEndurances('tdz-home-archive', rerender, 'archived') : [])
      ].map(event => [event.id, event])
    ).values()
  ];
  const visible = filterHomeEvents(calendarEventsWithStreams(races));
  const head = '<h1 class="page-title">CALENDRIER</h1>' + homeViewSwitch();
  const notice = message ? '<p class="creation-success" role="status">' + esc(message) + '</p>' : '';
  const bar = homeFilterBar(),
    advanced = homeAdvancedPanel();
  if (homeView() === 'month') {
    const calendar = seasonCalendar(visible, {
      ...monthCardRenderers(),
      setting: seasonSetting,
      canEdit: state.eventTdz && Boolean(state.tdzSeason) && can('create_race'),
      compactHeader: true,
      preview: monthPreviewActive()
    });
    commitStaticHtml(
      app,
      '<div class="page-head home-head cal-head">' +
        head +
        calendar.head +
        helpContext('calendar') +
        '</div>' +
        bar +
        advanced +
        notice +
        monthPreviewSwitch() +
        calendar.body +
        afterRaceBox(),
      renderScope(),
      {regions: '.cal-day,.cal-side,.cal-tabs', shell: '.cal-grid', rebuildOnShellChange: true}
    );
  } else {
    const all = calendarEventsWithStreams(races);
    const monday = weekStart(Date.now(), Number(state.weekOffset) || 0);
    const days = weekStarts(visible, monday).filter(day => day.items.length),
      now = Date.now(),
      today = parisDay(now);
    const weekday = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', weekday: 'long'});
    const date = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', day: 'numeric', month: 'long'});
    const formatDay = (label: Date) => date.format(label).replace(/^1 /, '1er ');
    const list = days
      .map(({day, items}) => {
        const label = new Date(day * 86400000);
        items.sort(
          (a, b) =>
            (state.soloVisible
              ? homePriority({...a.event, departures: a.starts.map(s => s.departure)}) -
                homePriority({...b.event, departures: b.starts.map(s => s.departure)})
              : 0) || a.startsAt - b.startsAt
        );
        const soon = day === today ? soonOf(items, now) : '';
        const count = items.length > 1 ? `<small class="tdz-agenda-count">${items.length} courses</small>` : '';
        return (
          '<section class="tdz-agenda-day' +
          (day === today ? ' is-today' : '') +
          (day < today ? ' is-past' : '') +
          '" aria-labelledby="tdz-day-' +
          day +
          '" data-day="' +
          label.toISOString().slice(0, 10) +
          '"><h2 class="tdz-agenda-date" id="tdz-day-' +
          day +
          '"><span>' +
          esc(weekday.format(label)) +
          '</span><small>' +
          esc(formatDay(label)) +
          '</small>' +
          count +
          (day === today ? '<small class="tdz-agenda-today">Aujourd’hui' + (soon ? ' · ' + esc(soon) : '') + '</small>' : '') +
          '</h2><div class="event-list tdz-agenda-cards">' +
          items
            .map(item =>
              afterRaceCard(item.event, block(item, now, {rich: true}), {departures: item.starts.map(start => start.departure), now})
            )
            .join('') +
          '</div></section>'
        );
      })
      .join('');
    const pending = undatedEvents(visible, {from: monday, to: monday + 6, current: !Number(state.weekOffset)});
    const pendingList = pending.map(event => pendingCalendarCard(event, now, {rich: true})).join('');
    const box = homeSideBox(all, now);
    const body = list ? list : '';
    const empty = list || pendingList ? '' : weekQuietBanner(hasActiveHomeFilters());
    commitStaticHtml(
      app,
      '<div class="page-head home-head">' +
        head +
        homeWeekNav() +
        helpContext('calendar') +
        '</div>' +
        notice +
        '<div class="home-layout home-layout-list' +
        (box ? '' : ' is-full') +
        '">' +
        bar +
        advanced +
        '<section class="home-week home-list-pane" aria-label="Liste de la semaine">' +
        '<div class="event-agenda tdz-agenda">' +
        body +
        (pendingList
          ? '<section class="tdz-agenda-day tdz-agenda-pending"><h2 class="tdz-agenda-date">Dates à confirmer</h2><div class="event-list tdz-agenda-cards">' +
            pendingList +
            '</div></section>'
          : '') +
        '</div>' +
        empty +
        '</section>' +
        box +
        '</div>',
      renderScope(),
      {regions: '.tdz-agenda-day,.home-side > *'}
    );
  }
  notifyRender();
  fitCalendarCards();
  loadAfterRace(rerender);
}

configureTdzViews({renderCalendar: renderTdzCalendar});
