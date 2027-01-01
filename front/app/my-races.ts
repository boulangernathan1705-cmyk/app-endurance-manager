import {hasPlace} from '../../shared/solo-entry.ts';
// « Mes courses » (Nathan 2026-12-23): the pilot's starts to come, on top of the calendar. One start: the box says all about
// it. Several: one line per start, unfolded on request; touching a line opens a small window to see, change or withdraw.
import type {Crew, Departure, EventFocus, RaceEvent, Registration, Row} from '../types.ts';
import {state, esc, button, badge, activeGame, coversHour, siteBadge, foreignSite, siteEventHref} from './core.ts';
import {isSolo, ANY_CATEGORY, eventFlag} from './solo.ts';
import {categoryEntryOn} from './category-entry.ts';
import {showWindow} from './start-window.ts';
import {crewReady} from '../crews-overview.ts';
import {eventHref} from '../event-links.ts';
import {memoHref} from '../../shared/memo-links.ts';
import {gameEnteredLabel, gameForEvent, simForEvent, RACE_WEATHERS} from '../../shared/catalog.ts';
import {eventMinutes, raceFinishAt} from '../../shared/duration.ts';

// The boxes around the calendar (Nathan 2026-12-23): same head (title, « Tout voir » on the right) and three lines at most.
export const SIDE_LINES = 3;
export const sideHead = (title: string, link = '') => `<div class="side-box-head"><h2>${title}</h2>${link}</div>`;
export const sideMore = (count: number) => `${count > SIDE_LINES ? `Voir les ${count}` : 'Tout voir'}<span aria-hidden="true"> ›</span>`;

interface MyStart {
  event: RaceEvent;
  departure: Departure;
  startsAt: number;
  regs: Registration[];
  crew: Crew | null;
}

const clock = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'});
export const hour = (timestamp: number) =>
  clock
    .format(timestamp)
    .replace(':', 'h')
    .replace(/h00$/, 'h')
    .replace(/^0(?=\d)/, '');
const dateShort = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short'});
export const when = (timestamp: number) => dateShort.format(timestamp).replace(/\./g, '').replace(/ 1 /, ' 1er ');
// The hour of a start, not announced yet when its time is still to be set.
const startHour = ({departure, startsAt}: MyStart) => (departure.hideClock ? 'à définir' : hour(startsAt));

export const SIM_NAME: Record<string, string> = {lmu: 'LMU', iracing: 'iRacing'};
export const simOf = (event: RaceEvent) => event.otherGame || (event.format === 'solo' ? simForEvent(event) : activeGame);

// The hours a pilot drives: « toute la course » or « 15h–18h ».
export function hoursOf(departure: Departure, reg: Registration, event: RaceEvent) {
  if (reg.status === 'whole') return 'toute la course';
  const hours = Math.ceil(eventMinutes(event) / 60),
    ranges: {start: number; end: number}[] = [];
  for (let index = 0; index < hours; index++) {
    if (!coversHour(reg, index)) continue;
    const last = ranges.at(-1);
    if (last && last.end === index) last.end = index + 1;
    else ranges.push({start: index, end: index + 1});
  }
  const at = (offset: number) => hour(Number(departure.startsAt) + offset * 3600000);
  return ranges.map(range => `${at(range.start)}–${at(range.end)}`).join(', ');
}
// The forecast in a word: « Pluie » when a slot says rain, else the race's single forecast (details).
function weatherOf(event: RaceEvent) {
  const info = event.details || {},
    slots = (info.weatherSlots || []).filter(Boolean);
  if (slots.some((sky: string) => /Rain|Drizzle|Storm/.test(sky))) return 'Pluie';
  if (slots.length) return 'Sec';
  return RACE_WEATHERS[info.weather || ''] || '';
}

// My start, with my crew: null when I am not entered there.
function myStart(event: RaceEvent, departure: Departure): MyStart | null {
  const regs = (departure.availability || []).filter(reg => reg.mine && reg.status !== 'unavailable');
  if (!regs.length) return null;
  const ids = new Set(regs.map(reg => String(reg.id)));
  const crew = (departure.crews || []).find(item => (item.registrationIds || []).some(id => ids.has(String(id)))) || null;
  return {event, departure, startsAt: Number(departure.startsAt), regs, crew};
}
// My starts still running or to come, the soonest first.
export function myStarts(events: RaceEvent[], now: number) {
  const starts: MyStart[] = [];
  for (const event of events) {
    if (event.archived) continue;
    for (const departure of event.departures || []) {
      const mine = myStart(event, departure);
      if (!mine || !Number.isFinite(mine.startsAt)) continue;
      const minutes = Math.max(eventMinutes(event), 0),
        endsAt = isSolo(event) ? mine.startsAt + minutes * 60000 : raceFinishAt(mine.startsAt, minutes);
      if (endsAt >= now || mine.startsAt >= now) starts.push(mine);
    }
  }
  return starts.sort((a, b) => a.startsAt - b.startsAt);
}

const raceHref = ({event}: MyStart, focus: EventFocus) => {
  const game = event.otherGame || gameForEvent(event);
  return esc(foreignSite(event) ? siteEventHref(event, game, focus) : eventHref(game, event.id, focus));
};
const memoLink = ({event, crew}: MyStart, cls: string, label: string) => {
  const href = state.combos && !foreignSite(event) && memoHref(event, crew?.car, crew?.id);
  return href ? `<a class="${cls}" href="${esc(href)}">${label}</a>` : '';
};
const driverOf = ({regs, crew}: MyStart) => regs.find(reg => crew?.registrationIds?.some(id => String(id) === String(reg.id))) || regs[0];
const rowsOf = (rows: [string, string | undefined][]) => {
  const list = rows.filter(([, value]) => value);
  return list.length
    ? `<dl class="home-next-rows">${list.map(([key, value]) => `<div><dt>${key}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`
    : '';
};
const hoursRow = (start: MyStart) => (isSolo(start.event) ? '' : hoursOf(start.departure, driverOf(start), start.event));

const alone = ({event, crew}: MyStart) => !isSolo(event) && !crew;
function statusChip(start: MyStart, now: number) {
  const {event, departure, startsAt, crew} = start,
    chip = (kind: string, label: string) => `<span class="week-chip is-${kind}">${label}</span>`;
  if (isSolo(event) && !hasPlace(driverOf(start), event.rounds)) return chip('warn', 'Liste d’attente');
  if (startsAt <= now && !departure.hideClock) return chip('live', '● En cours');
  if (isSolo(event)) return chip('ok', 'Inscrit');
  if (!crew) return chip('warn', 'Sans équipage');
  const own = {...departure, availability: (departure.availability || []).map(reg => ({...reg, foreign: undefined}))};
  const sim = gameForEvent(event) === 'iracing' ? 'iRacing' : 'LMU';
  if (crew.gameReview) return chip('warn', `À revérifier · ${sim}`);
  if (crew.gameEntered) return chip('ok', gameEnteredLabel(gameForEvent(event)));
  return crewReady(event, own, crew) ? chip('warn', 'Équipage prêt') : chip('warn', 'À compléter');
}
function line(start: MyStart, now: number) {
  const {event, departure, startsAt, crew} = start,
    detail = [crew?.name, crew ? hoursRow(start) : ''].filter(Boolean).join(' · ');
  return `<li>${button(
    'my-race',
    `<span class="my-race-when"><span>${esc(when(startsAt))}</span><b>${esc(startHour(start))}</b></span><span class="my-race-name"><strong translate="no">${siteBadge(event)}${eventFlag(event)}${esc(event.name)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span>${statusChip(start, now)}`,
    `data-id="${esc(event.id)}" data-departure="${esc(departure.id)}"`,
    'my-race'
  )}</li>`;
}
// Folded, a phone shows the next start (its button says what is left) and a computer the first three, like the other boxes.
// Not signed up anywhere: no box, the week takes the whole width (Nathan 2026-11-01).
export function myRacesBox(all: RaceEvent[], now: number) {
  const starts = myStarts(all, now),
    open = state.myRacesOpen === true,
    rest = starts.slice(1),
    lonely = rest.filter(alone).length;
  if (!starts.length) return '';
  const title = rest.length ? 'Mes courses' : starts[0].startsAt <= now ? 'En course' : 'Ta prochaine course';
  const toggle = (label: string, css: string) => button('my-races-toggle', label, `aria-expanded="${open}"`, css);
  const wide = starts.length > SIDE_LINES ? toggle(open ? 'Réduire' : `Voir les ${starts.length}`, 'side-box-link') : '';
  const phone = rest.length
    ? toggle(
        `${open ? '<span>Réduire</span>' : `<span><span>${rest.length} autre${rest.length > 1 ? 's' : ''}</span>${lonely ? ` · <em>${lonely} sans équipage</em>` : ''}</span>`}<b aria-hidden="true">${open ? '⌃' : '⌄'}</b>`,
        'my-races-toggle'
      )
    : '';
  return `<aside class="side-box my-races${open ? ' is-open' : ''}${rest.length ? '' : ' is-single'}" aria-label="${title}">${sideHead(title, wide)}
    <ul>${starts.map(start => line(start, now)).join('')}</ul>${phone}</aside>`;
}

// The window of one of my starts: the essentials, then what I can still do.
export function openMyRace(event: RaceEvent | undefined, departureId: string) {
  const departure = event?.departures?.find(item => item.id === departureId),
    start = event && departure && myStart(event, departure);
  if (!event || !departure || !start) return;
  const {crew, regs, startsAt} = start,
    reg = driverOf(start),
    editable = reg.canEdit && startsAt > Date.now();
  const mates = crew
    ? (departure.availability || []).filter(item => !item.mine && crew.registrationIds?.some(id => String(id) === String(item.id)))
    : [];
  const categories = crew ? [] : [...new Set(regs.map(item => item.category))].filter(category => category && category !== ANY_CATEGORY);
  const edit = categoryEntryOn(event)
    ? raceHref(start, {departureId, view: 'availability'})
    : raceHref(start, {departureId, registrationId: reg.id});
  // A race of another community is changed on its own site.
  const withdraw =
    editable && !foreignSite(event)
      ? button(
          'delete-registration',
          'Me désinscrire',
          `data-event="${esc(event.id)}" data-departure="${esc(departureId)}" data-id="${esc(reg.id)}"`,
          'danger-link'
        )
      : '';
  const more = memoLink(start, 'link-button', 'Fiche mémo') + withdraw;
  showWindow(
    `<div class="start-window-head"><strong class="my-race-title" translate="no">${siteBadge(event)}${eventFlag(event)}${esc(event.name)}</strong>${statusChip(start, Date.now())}${categories.map(category => badge(category, simOf(event))).join('')}</div>
    ${rowsOf([
      ['Départ', `${when(startsAt)} · ${startHour(start)}`],
      ['Équipage', crew?.name],
      ['Avec', mates.map((item: Row) => item.name).join(', ')],
      ['Tes heures', hoursRow(start)],
      ['Voiture', crew?.car],
      [
        `Inscription ${gameForEvent(event) === 'iracing' ? 'iRacing' : 'LMU'}`,
        !isSolo(event) && crew
          ? crew.gameEntered
            ? 'Confirmée'
            : crew.gameReview
              ? 'À revérifier par le responsable'
              : 'En attente du responsable'
          : undefined
      ],
      ['Météo', isSolo(event) ? '' : weatherOf(event)]
    ])}
    <div class="start-window-actions"><a class="primary-button" href="${raceHref(start, {departureId, crewId: crew?.id})}">Voir la course</a>${editable ? `<a class="secondary-button" href="${edit}">Modifier</a>` : ''}</div>
    ${more ? `<div class="start-window-more">${more}</div>` : ''}`,
    event.name
  );
}
