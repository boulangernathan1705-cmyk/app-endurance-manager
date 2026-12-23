// Optional TDZ home: common view and filters, scoped to community and account.
import type {Departure, RaceEvent, Registration, Row} from '../types.ts';
import {state, button, esc} from './core.ts';
import {filterStorageKey, readFilterState, writeFilterState} from '../filter-state.ts';
import {weekStart, parisDay} from '../week-days.ts';
import {simForEvent, GAME_CATALOGS, EVENT_TYPE_IDS} from '../../shared/catalog.ts';
import {raceMatches, raceFilterView, emptyRaceFilters, type RaceFilters} from '../race-filters.ts';
import {isStream} from '../../shared/stream.ts';
import {departureCalendarStreams} from '../calendar-streams.ts';
import {parisMonth, seasonMonths} from '../../shared/season.ts';
export const fusedTdzHome = () => state.access === 'member';
const key = () => filterStorageKey('tdz-home', {communityId: state.community?.id, userId: state.user?.id});
const advancedKey = () => filterStorageKey('unified-home-advanced', {communityId: state.community?.id, userId: state.user?.id});
// Les groupes de filtres : [valeur, nom affiché]. Leur nom est celui du filtre qu'ils règlent.
type FilterGroup = 'communities' | 'types' | 'categories';
const advancedGroups = (): Record<FilterGroup, string[][]> => ({
  communities: (state.communities || []).length > 1 ? (state.communities || []).map((c: Row) => [c.id, c.shortName || c.name]) : [],
  types: [
    ['official', 'Officielles'],
    ...EVENT_TYPE_IDS.map(t => [t, t === 'special' ? 'Spéciales' : t === 'private' ? 'Privées' : t === 'lmu' ? 'Championnat' : t])
  ],
  categories: [...new Set(Object.values(GAME_CATALOGS).flatMap(c => Object.keys(c.categories || {})))].map(c => [c, c])
});
const advancedSituation = [
  ['registered', 'Inscrit'],
  ['crew', 'Avec équipage'],
  ['no-crew', 'Sans équipage'],
  ['free', 'Pas inscrit']
];
export function homeAdvanced() {
  const scope = advancedKey(),
    groups = advancedGroups();
  if (state.homeAdvancedScope !== scope) {
    state.homeAdvancedScope = scope;
    state.homeAdvancedPrefs = readFilterState(scope);
    state.homeAdvancedOpen = false;
  }
  const raw = state.homeAdvancedPrefs || {},
    out = emptyRaceFilters();
  for (const [group, values] of Object.entries(groups) as [FilterGroup, string[][]][])
    out[group] = Array.isArray(raw[group]) ? [...new Set(raw[group].filter((v: string) => values.some(([id]) => id === v)))] : [];
  out.situation = advancedSituation.some(([id]) => id === raw.situation) ? raw.situation : '';
  return out;
}
export function toggleHomeAdvanced(group: FilterGroup | 'situation', value: string) {
  const f = homeAdvanced();
  if (group === 'situation') {
    if (!advancedSituation.some(([id]) => id === value)) return;
    f.situation = f.situation === value ? '' : value;
  } else {
    if (!advancedGroups()[group]?.some(([id]) => id === value)) return;
    f[group] = f[group].includes(value) ? f[group].filter(v => v !== value) : [...f[group], value];
  }
  state.homeAdvancedPrefs = f;
  writeFilterState(advancedKey(), f);
}
export function resetHomeAdvanced() {
  state.homeAdvancedPrefs = {...emptyRaceFilters(), communities: homeAdvanced().communities};
  writeFilterState(advancedKey(), state.homeAdvancedPrefs);
}
export function clearAllHomeFilters() {
  state.homeAdvancedPrefs = emptyRaceFilters();
  writeFilterState(advancedKey(), state.homeAdvancedPrefs);
  setHomeFilters([]);
}
export function hasActiveHomeFilters() {
  const f = homeAdvanced();
  return homeFilters().size > 0 || advancedCount(f) > 0 || f.communities.length > 0;
}
const advancedAvailable = () => {
  const types = [...homeFilters()].filter(k => k !== 'mine');
  return !types.length || types.some(k => k === 'lmu' || k === 'iracing');
};
// The community chips sit in the filter bar, outside the panel (communityChips): not counted in « Filtres (n) ».
const advancedCount = (f: RaceFilters) => f.categories.length + f.types.length + (f.situation ? 1 : 0);
export function homeAdvancedPanel() {
  if (!advancedAvailable() || !state.homeAdvancedOpen) return '';
  const f = homeAdvanced();
  const chip = (group: FilterGroup | 'situation', id: string, label: string) =>
    button(
      'home-advanced-filter',
      esc(label),
      'data-group="' +
        esc(group) +
        '" data-value="' +
        esc(id) +
        '" aria-pressed="' +
        (group === 'situation' ? f.situation === id : f[group].includes(id)) +
        '"',
      'race-filter-chip'
    );
  const group = (key: FilterGroup | 'situation', label: string, values: string[][]) =>
    values.length
      ? '<div class="race-filter-group"><span class="race-filter-title">' +
        label +
        '</span><div class="race-filter-chips">' +
        values.map(([id, name]) => chip(key, id, name)).join('') +
        '</div></div>'
      : '';
  const groups = advancedGroups();
  return (
    '<section class="race-filter-panel" aria-label="Filtres des endurances">' +
    group('types', 'Type', groups.types) +
    group('categories', 'Catégorie', groups.categories) +
    group('situation', 'Ma situation', advancedSituation) +
    button('home-advanced-reset', 'Effacer les filtres', '', 'link-button') +
    '</section>'
  );
}
// Temporary side-by-side comparison: never expose the prototype on a production host.
export function monthPreviewAvailable(hostname = globalThis.location?.hostname) {
  return ['dev.endurance-manager.app', 'dev2.endurance-manager.app', 'localhost', '127.0.0.1'].includes(hostname);
}
export function monthPreviewActive() {
  return homeView() === 'month' && monthPreviewAvailable() && Boolean(state.calendarMonthPreview);
}
const views = ['week', 'month', 'list'],
  kinds = ['lmu', 'iracing', 'event', 'stream', 'mine'];
export function homePrefs() {
  const scope = key();
  if (state.tdzHomeScope !== scope) {
    const saved = readFilterState(scope);
    state.tdzHomeScope = scope;
    state.tdzHomePrefs = {
      view: views.includes(saved.view) ? saved.view : 'week',
      filters: Array.isArray(saved.filters) ? (saved.filters.includes('all') ? ['all'] : saved.filters.filter(k => kinds.includes(k))) : []
    };
    state.weekOffset = 0;
    state.calendarMonthPreview = false;
  }
  return state.tdzHomePrefs;
}
function save() {
  writeFilterState(key(), homePrefs());
}
export function homeView() {
  return homePrefs().view;
}
// Opening the home is different from browsing it: keep preferences, reset the calendar position.
export function resetHomeDate() {
  if (fusedTdzHome()) homePrefs();
  state.weekOffset = 0;
  if (!fusedTdzHome()) return;
  state.calendarShift = 0;
  state.calendarMonth = parisMonth();
  state.calendarDay = null;
  state.calendarStep = 0;
}
const weekMonth = () => parisMonth(Date.now() + (Number(state.weekOffset) || 0) * 7 * 86400000);
export function setHomeView(view: string) {
  const preview = view === 'month-v4';
  if (preview && !monthPreviewAvailable()) return;
  if (preview) view = 'month';
  if (!views.includes(view)) return;
  const prior = homeView();
  state.calendarMonthPreview = preview;
  if (view === 'month' && prior !== 'month') {
    const month = weekMonth(),
      setting = state.eventTdz ? state.tdzSeason : null;
    const current = seasonMonths(setting, parisMonth()),
      target = seasonMonths(setting, month);
    const index = (value: string) => {
      const [year, m] = value.split('-').map(Number);
      return year * 12 + m;
    };
    const shift = (index(target[0]) - index(current[0])) / current.length;
    state.calendarShift = shift;
    state.calendarMonth = month;
    state.calendarDay = null;
  }
  if (prior === 'month' && view !== 'month') {
    // Only an explicitly selected day or a different month changes the week. Returning from
    // the same month without picking a day must not jump back to the month's first week.
    const month = state.calendarMonth;
    if (state.calendarDay?.startsWith(month)) {
      const date = Date.parse(state.calendarDay + 'T12:00:00Z');
      if (Number.isFinite(date)) state.weekOffset = (weekStart(date) - weekStart()) / 7;
    } else if (month && month !== weekMonth()) {
      const date = month === parisMonth() ? Date.now() : Date.parse(month + '-01T12:00:00Z');
      if (Number.isFinite(date)) state.weekOffset = (weekStart(date) - weekStart()) / 7;
    }
  }
  homePrefs().view = view;
  save();
}
// After creating an event, reveal its actual date without expanding the seven-day list.
const isCommunitySolo = (event: RaceEvent) => event?.format === 'solo' && !event?.official;
export function revealCreatedEvent(event: RaceEvent) {
  if (!event || !fusedTdzHome()) return;
  const start = (event.departures || [])
    .filter((d: Departure) => !d.tbd && d.startsAt != null && Number.isFinite(Number(d.startsAt)))
    .sort((a: Row, b: Row) => Number(a.startsAt) - Number(b.startsAt))[0];
  const kind = isCommunitySolo(event) ? 'event' : event.otherGame || simForEvent(event);
  const filters = homeFilters();
  if (filters.size && (!filters.has(kind) || filters.has('mine'))) setHomeFilters([kind]);
  if (!isCommunitySolo(event) && advancedCount(homeAdvanced())) resetHomeAdvanced();
  const date = start ? Number(start.startsAt) : Date.now(),
    wanted = homeView();
  if (wanted === 'month') setHomeView('week');
  state.weekOffset = (weekStart(date) - weekStart()) / 7;
  if (wanted === 'month') {
    setHomeView('month');
    const month = parisMonth(date),
      setting = state.eventTdz ? state.tdzSeason : null,
      current = seasonMonths(setting, parisMonth()),
      target = seasonMonths(setting, month);
    const index = (value: string) => {
      const [year, m] = value.split('-').map(Number);
      return year * 12 + m;
    };
    state.calendarShift = (index(target[0]) - index(current[0])) / current.length;
    state.calendarMonth = month;
    state.calendarDay = start?.date || null;
  }
}
export function homeViewSwitch() {
  const active = monthPreviewActive() ? 'month-v4' : homeView();
  const tabs = [
    ['week', 'Semaine'],
    ['month', 'Mois'],
    ['list', 'Liste']
  ];
  return (
    '<div class="cal-view" role="group" aria-label="Affichage">' +
    tabs
      .map(([k, label]) =>
        button('tdz-home-view', label, 'data-view="' + k + '" aria-pressed="' + (active === k) + '"', 'event-filter-button')
      )
      .join('') +
    '</div>'
  );
}
// Keep the compact main toolbar entirely unchanged: the experimental toggle
// has its own row by the month, not a fourth tab fighting with month navigation.
export function monthPreviewSwitch() {
  if (!monthPreviewAvailable() || homeView() !== 'month') return '';
  const active = monthPreviewActive();
  return (
    '<div class="cal-preview-switch">' +
    button(
      'tdz-home-view',
      'Mois V4',
      'data-view="' + (active ? 'month' : 'month-v4') + '" aria-pressed="' + active + '"',
      'event-filter-button'
    ) +
    '</div>'
  );
}
export function selectHomeFilter(k: string) {
  const p = homePrefs(),
    chosen = new Set(p.filters);
  if (k === 'all') {
    chosen.clear();
    chosen.add('all');
  } else if (kinds.includes(k)) {
    chosen.delete('all');
    if (k === 'mine') {
      const effective = homeFilters();
      if (!chosen.size) for (const id of effective) chosen.add(id);
    }
    if (chosen.has(k)) chosen.delete(k);
    else chosen.add(k);
    if (!chosen.size) chosen.add('all');
  }
  p.filters = [...chosen];
  save();
}
// No selection: the TDZ programme. Explicit 'Tout': all types. A selected simulator replaces the implicit default.
// A pilot of several communities sees everything by default (his calendar), never only the events of one of them.
export function homeFilters() {
  const filters: string[] = homePrefs().filters.filter((k: string) => state.soloVisible || !['event', 'stream'].includes(k));
  return new Set<string>(
    filters.includes('all')
      ? []
      : filters.length
        ? filters
        : state.eventTdz && state.soloRaces && !(state.communities || []).length
          ? ['event']
          : []
  );
}
export function setHomeFilters(filters: string[]) {
  homePrefs().filters = filters.length ? [...filters] : ['all'];
  save();
}
// The kinds a calendar is filtered by, named and coloured once: the home's bar and the planning's (plan-page.ts).
export function kindFilters(): string[][] {
  const eventLabel = state.eventTdz
    ? 'Events TDZ'
    : state.soloLabel === 'EVENT SOLO'
      ? 'Events solo'
      : esc(state.soloLabel || 'Événements');
  return [
    ['all', 'Tout'],
    ['mine', 'Mes courses'],
    ['lmu', 'Endurance LMU'],
    ['iracing', 'Endurance iRacing'],
    ['event', eventLabel],
    ['stream', 'Streams']
  ].filter(([k]) => state.soloVisible || !['event', 'stream'].includes(k));
}
export const kindChip = (action: string, [k, label]: string[], on: boolean) =>
  button(
    action,
    (k === 'all' ? '' : '<i aria-hidden="true"></i>') + label,
    'data-filter="' + k + '" aria-pressed="' + on + '"',
    'event-filter-button week-filter is-' + k
  );
export function homeFilterBar() {
  const chosen = homeFilters(),
    count = advancedCount(homeAdvanced());
  return (
    '<div class="event-filter week-filters" role="group" aria-label="Filtrer les événements">' +
    kindFilters()
      .map(kind => kindChip('week-filter', kind, kind[0] === 'all' ? !chosen.size : chosen.has(kind[0])))
      .join('') +
    communityChips() +
    (advancedAvailable()
      ? button(
          'home-advanced-toggle',
          'Filtres' + (count ? ' (' + count + ')' : ''),
          'aria-expanded="' + Boolean(state.homeAdvancedOpen) + '"',
          'event-filter-button race-filter-toggle'
        )
      : '') +
    '</div>'
  );
}
// Vision pilote: one chip per community of the pilot (his calendar mixes them); none pressed = all of them.
// They sit in the filter bar, after a separator, so the top of the calendar keeps a single row (Nathan 2026-12-15).
// Official races stay whatever the chips.
export function communityChips() {
  const list = (state.communities || []).filter((item: Row) => item.id);
  if (list.length < 2) return '';
  const chosen = homeAdvanced().communities;
  return (
    '<span class="filter-sep" aria-hidden="true"></span>' +
    list
      .map((item: Row) =>
        button(
          'home-advanced-filter',
          '<i aria-hidden="true" style="--chip:' + esc(item.accent || 'var(--em-muted)') + '"></i>' + esc(item.shortName || item.name),
          'data-group="communities" data-value="' +
            esc(item.id) +
            '" aria-pressed="' +
            chosen.includes(item.id) +
            '" title="' +
            esc(item.name || item.shortName) +
            '"',
          'event-filter-button community-chip'
        )
      )
      .join('')
  );
}
const monthDay = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', day: 'numeric', month: 'long'});
const shortDay = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', day: 'numeric', month: 'short'});
// Phone: « 14–20 déc. » on the same line as the week name (the long range stays for computers).
export function shortWeekRange(monday: number) {
  const from = new Date(monday * 86400000),
    to = new Date((monday + 6) * 86400000);
  return (from.getUTCMonth() === to.getUTCMonth() ? String(from.getUTCDate()) : shortDay.format(from)) + '–' + shortDay.format(to);
}
export function homeWeekNav() {
  const offset = Number(state.weekOffset) || 0,
    monday = weekStart(Date.now(), offset),
    date = (n: number) => monthDay.format(new Date(n * 86400000)).replace(/^1 /, '1er ');
  const label =
    offset === 0
      ? 'Cette semaine'
      : offset === 1
        ? 'La semaine prochaine'
        : offset === -1
          ? 'La semaine dernière'
          : 'Semaine du ' + date(monday);
  const compact = offset === 0 ? 'Cette sem.' : offset === 1 ? 'Sem. suiv.' : offset === -1 ? 'Sem. préc.' : 'Semaine';
  return (
    '<div class="week-nav" role="group" aria-label="Changer de semaine">' +
    button('week', '‹', 'data-offset="-1" aria-label="Semaine précédente"', 'secondary-button week-step') +
    '<span class="week-label" title="' +
    esc(label) +
    '"><span class="week-label-full">' +
    esc(label) +
    '</span><span class="week-label-compact" aria-hidden="true">' +
    esc(compact) +
    '</span><small>du ' +
    esc(date(monday)) +
    ' au ' +
    esc(date(monday + 6)) +
    '</small><small class="week-range-short">' +
    esc(shortWeekRange(monday)) +
    '</small></span>' +
    button('week', '›', 'data-offset="1" aria-label="Semaine suivante"', 'secondary-button week-step') +
    (offset
      ? button(
          'week',
          'Revenir à cette semaine',
          'data-offset="0" aria-label="Revenir à cette semaine" title="Revenir à cette semaine"',
          'link-button week-back'
        )
      : '') +
    '</div>'
  );
}
export function weekContains(departure: Departure, monday: number) {
  const at = Number(departure.startsAt);
  if (departure.startsAt == null || !Number.isFinite(at) || departure.tbd) return false;
  const day = parisDay(at);
  return day >= monday && day < monday + 7;
}

// Shared filtering by departure: a registration or stream on another day must not leak into the selected week.
export function homeMatches(event: RaceEvent, departure: Partial<Departure>, chosen: Set<string> = homeFilters()) {
  const types = [...chosen].filter(k => k !== 'mine');
  const communitySolo = isCommunitySolo(event),
    game = event.otherGame || simForEvent(event);
  const regs = (departure.availability || []).filter((reg: Registration) => reg.status !== 'unavailable');
  const mine = regs.some((reg: Registration) => reg.mine),
    streamed = departureCalendarStreams(departure as Departure).length > 0;
  if (
    types.length &&
    !types.includes(communitySolo ? 'event' : game) &&
    !(types.includes('event') && streamed) &&
    !(types.includes('stream') && (isStream(event) || streamed || Boolean(event.details?.streamTime || event.details?.streamEnd)))
  )
    return false;
  if (chosen.has('mine') && !mine) return false;
  return true;
}
export function filterHomeEvents(events: RaceEvent[]) {
  const advanced = homeAdvanced(),
    useAdvanced = advancedAvailable() && advancedCount(advanced) > 0,
    communityId = state.community?.id || '';
  const chosenCommunities = advanced.communities;
  return events.flatMap((event: RaceEvent) => {
    if (chosenCommunities.length && !event.official && !chosenCommunities.includes(event.site?.id || communityId)) return [];
    const original = event.departures || [];
    const use = useAdvanced && !isCommunitySolo(event);
    const view = (use || chosenCommunities.length) && !isCommunitySolo(event) ? raceFilterView(event, advanced, {communityId}) : event;
    const departures = (view.departures || []).filter(
      (d: Departure) => homeMatches(event, d) && (!use || raceMatches({...view, departures: [d]}, advanced, {communityId, archived: true}))
    );
    return departures.length ||
      (!original.length && homeMatches(event, {}) && (!use || raceMatches(view, advanced, {communityId, archived: true})))
      ? [{...view, departures}]
      : [];
  });
}

// Streams first, then community events, then plain endurances; chronology inside each group.
export function homePriority(event: RaceEvent) {
  if (
    isStream(event) ||
    event.details?.streamTime ||
    event.details?.streamEnd ||
    (event.departures || []).some((d: Departure) => departureCalendarStreams(d).length)
  )
    return 0;
  return isCommunitySolo(event) ? 1 : 2;
}

// Group starts by Paris day, without changing the full event.
export function agendaDays(events: RaceEvent[], monday: number) {
  const days = Array.from({length: 7}, (_, i) => ({day: monday + i, events: [] as RaceEvent[]}));
  for (const event of events) {
    if (event.schedulePending) continue;
    const grouped = new Map<number, Departure[]>();
    for (const departure of event.departures || []) {
      if (!weekContains(departure, monday)) continue;
      const day = parisDay(Number(departure.startsAt));
      if (!grouped.has(day)) grouped.set(day, []);
      grouped.get(day)!.push(departure);
    }
    for (const [day, departures] of grouped) {
      departures.sort((a: Row, b: Row) => Number(a.startsAt) - Number(b.startsAt));
      days[day - monday].events.push({...event, departures});
    }
  }
  for (const day of days)
    day.events.sort(
      (a, b) => Number(a.departures[0].startsAt) - Number(b.departures[0].startsAt) || String(a.name).localeCompare(String(b.name), 'fr')
    );
  return days.filter(day => day.events.length);
}
