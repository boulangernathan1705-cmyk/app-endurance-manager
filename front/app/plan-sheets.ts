// The windows of the « Planning » page: « ＋ » on a day, « Publier », and what the forms of its events share.
import type {Departure, RaceEvent, Registration, Row} from '../types.ts';
import {formSheet} from './event-form-shell.ts';
import {parisToday} from './event-departure-fields.ts';
import {
  app,
  state,
  activeGame,
  esc,
  api,
  can,
  foreignSite,
  load,
  notifyRender,
  otherGameEndurances,
  otherGameEvent,
  showError
} from './core.ts';
import {isSolo, eventFlag} from './solo.ts';
import {timeAt} from '../dates.ts';
import {timeInput} from './solo-form-fields.ts';
import {draftById, loadPlanning} from './plan-data.ts';
import {raceCard} from './plan-preview.ts';
import {
  dateOf,
  dayMonth,
  firstStart,
  longDay,
  mondayOf,
  month,
  openPlanning,
  parisDate,
  plural,
  renderPlanning,
  reveal,
  shiftMonth,
  togglePlanFilter,
  upcoming
} from './plan-page.ts';
import {addDays, parisStart} from '../../shared/start-times.ts';
import {simForEvent} from '../../shared/catalog.ts';
import {isStream, streamJoin} from '../../shared/stream.ts';

const SIM_SHORT: Record<string, string> = {lmu: 'LMU', iracing: 'iRacing'};
const row = (kind: string, title: string, text: string) =>
  `<button type="button" class="plan-row" data-plan-kind="${kind}"><span><strong>${title}</strong><small>${text}</small></span><i aria-hidden="true">›</i></button>`;
const type = (kind: string, label: string, data = '') =>
  `<button type="button" class="plan-type" data-plan-kind="${kind}" ${data}>${esc(label)}</button>`;
// A window about one day; `kind` tells what to draw again when the other simulator's races arrive.
const daySheet = (date: string, title: string, kind: string, content: string) => {
  formSheet(null, title, 'planning').innerHTML =
    `<div class="form-panel event-creation plan-sheet" data-plan-day="${kind}" data-plan-date="${date}">${content}</div>`;
  notifyRender();
};
function redrawDay() {
  const {planDay, planDate} = app.querySelector('[data-plan-day]')?.dataset || {};
  if (planDay === 'new') renderPlanNew(planDate);
  else if (planDay) renderDayRaces(planDay, planDate);
}
// « ＋ »: one creates for the community, or takes part in a race that exists already (Nathan 2026-12-22: never both under
// the same name). The simulator is said at once.
export function renderPlanNew(date: string) {
  const types = state.soloRaces && state.eventTdz ? state.eventTypes : [];
  const races = (sim: string) => {
    const count = endurancesOf(date, sim).length,
      solo = sim === 'lmu' && state.soloRaces;
    return count || solo
      ? row(
          `races-${sim}`,
          SIM_SHORT[sim],
          [count && plural(count, 'endurance'), solo && 'Daily, Hebdo, championnats'].filter(Boolean).join(' · ')
        )
      : '';
  };
  const rows = races('lmu') + races('iracing');
  daySheet(
    date,
    longDay(date),
    'new',
    `<p class="form-label">Créer pour ta communauté</p>
    <div class="plan-types">${types.map(name => type('event', name, `data-type="${esc(name)}"`)).join('')}${type('lmu', 'Endurance LMU')}${type('iracing', 'Endurance iRacing')}</div>
    ${state.soloRaces && !types.length ? `<div class="plan-rows">${row('event', 'Événement communautaire', 'Une soirée de course, une inscription par pilote')}</div>` : ''}
    ${rows ? `<p class="form-label">Participer à une course du jour</p><div class="plan-rows">${rows}</div>` : ''}
    ${state.soloRaces ? `<p class="form-label">Sans course</p><div class="plan-rows">${row('stream', 'Stream libre', 'Anniversaire, Téléthon, discussion…')}</div>` : ''}`
  );
}
// The endurances of a day in one simulator, each once with the starts that can still be entered.
function endurancesOf(date: string, sim: string) {
  // Under its own name: the month drawn behind the window waits for the same list.
  const races = [...new Map([...state.events, ...otherGameEndurances('planning-day', redrawDay)].map(event => [event.id, event])).values()];
  return races
    .filter(event => (event.otherGame || activeGame) === sim && !isSolo(event) && !event.schedulePending && !foreignSite(event))
    .map(event => ({
      ...event,
      departures: (event.departures || [])
        .filter(start => !start.tbd && start.startsAt > Date.now() && parisDate(start.startsAt) === date)
        .sort((a, b) => a.startsAt - b.startsAt)
    }))
    .filter(event => event.departures.length)
    .sort((a, b) => a.departures[0].startsAt - b.departures[0].startsAt);
}
// The community's own first, then the rare ones, then the championships that come back every week.
const RACE_GROUPS: [string, (event: RaceEvent) => boolean][] = [
  ['De ta communauté', (event: RaceEvent) => !event.official],
  ['Événements spéciaux', (event: RaceEvent) => event.official && event.eventType === 'special'],
  ['Championnats', (event: RaceEvent) => event.official && event.eventType !== 'special']
];
// The races of one simulator that day: the calendar's card, and its starts to choose from. His entry opens, the stream ticked.
function renderDayRaces(sim: string, date: string): unknown {
  const races = endurancesOf(date, sim),
    solo = sim === 'lmu' && state.soloRaces;
  if (solo && !races.length) return startKind('lmu-solo', date);
  const entered = (start: Row) => (start.availability || []).some((reg: Registration) => reg.mine && reg.status !== 'unavailable');
  const start = (event: RaceEvent) => (departure: Departure) =>
    `<button type="button" class="plan-chip" data-plan-stream="${esc(event.id)}:${esc(departure.id)}" aria-label="${esc(`${event.name}, départ ${departure.hideClock ? 'à définir' : timeAt(departure.startsAt)}`)}">${departure.hideClock ? 'Horaire à définir' : timeAt(departure.startsAt)}${entered(departure) ? ' <b>inscrit</b>' : ''}</button>`;
  const card = (event: RaceEvent) =>
    `<div class="plan-race"><div class="plan-preview event-agenda tdz-agenda" inert>${raceCard(event)}</div><div class="plan-chips" role="group" aria-label="Départs"><small>Départ</small>${event.departures.map(start(event)).join('')}</div></div>`;
  const groups = RACE_GROUPS.map(([title, of]) => [title, races.filter(of)] as const).filter(([, list]) => list.length);
  daySheet(
    date,
    `${SIM_SHORT[sim]} · ${longDay(date)}`,
    sim,
    `${solo ? `<div class="plan-rows">${row('lmu-solo', 'Daily, Hebdo ou championnat solo', 'Ta commu s’inscrit pour rouler avec toi')}</div>` : ''}
    ${races.length ? `<p class="creation-help">Endurance : choisis ton départ. Ton inscription s’ouvre, stream déjà coché.</p>` : ''}
    ${groups.map(([title, list]) => `<p class="form-label">${title}</p>${list.map(card).join('')}`).join('')}
    <button type="button" class="link-button plan-more" data-plan-new="${date}">‹ Retour</button>`
  );
}
// His entry, over the planning; the other simulator's races are entered from its own space, on the same planning.
async function streamEndurance(eventId: string, departureId: string) {
  const event = otherGameEvent(eventId);
  if (event) {
    location.href = `/${event.otherGame}/#planning=stream:${eventId}:${departureId}`;
    return;
  }
  return (await import('./plan-entry.ts')).openPlanEntry(eventId, departureId);
}
async function startKind(kind: string, date: string, type = ''): Promise<unknown> {
  if (kind.startsWith('races-')) return renderDayRaces(kind.slice(6), date);
  if (kind === 'lmu' || kind === 'iracing') {
    if (kind !== activeGame) {
      location.href = `/${kind}/#planning=endurance:${date}`;
      return;
    }
    state.listFormat = 'endurance';
    return (await import('./event-form.ts')).renderEventForm(null, {date});
  }
  if (kind === 'lmu-solo') return (await import('./plan-solo-form.ts')).renderPlanSolo(null, date);
  if (kind === 'stream') return (await import('./stream-form.ts')).renderStreamForm(null, {date});
  return (await import('./plan-event-form.ts')).renderPlanEvent(null, {date, type});
}
export async function editDraft(id: string) {
  const event = draftById(id);
  if (!event) throw Error('Cet event n’est plus dans le planning.');
  if (event.otherGame) {
    location.href = `/${event.otherGame}/#planning=${id}`;
    return;
  }
  if (event.format !== 'solo') return (await import('./event-form.ts')).renderEventForm(event);
  return editSoloEvent(event);
}
// An event of the calendar (solo format), prepared or published: the page that made it.
export async function editSoloEvent(event: RaceEvent, options: {date?: string; focusPassword?: boolean} = {}) {
  if (simForEvent(event) === 'acrally') return (await import('./rally-form.ts')).renderRallyEventForm(event);
  if (streamJoin(event)) return (await import('./plan-solo-form.ts')).renderPlanSolo(event);
  if (isStream(event)) return (await import('./stream-form.ts')).renderStreamForm(event);
  return (await import('./plan-event-form.ts')).renderPlanEvent(event, options);
}
// Opened by its address: #planning, or from the other simulator's space #planning=<prepared event>, =endurance:<date> or
// =stream:<endurance>:<start>.
export async function openPlanningRoute(target = '') {
  await openPlanning();
  const [kind, date, start] = target.split(':');
  if (kind === 'stream' && start) return streamEndurance(date, start);
  if (kind === 'endurance' && /^\d{4}-\d{2}-\d{2}$/.test(date || '')) return startKind(activeGame, date);
  if (target && draftById(target)) return editDraft(target);
}

// « Publier »: what (each event, or a whole week at once), and when. Only the chosen events ever change.
const weekKey = (event: RaceEvent) => dateOf(mondayOf(parisDate(firstStart(event))));
function publishWeeks() {
  const weeks = new Map();
  for (const event of upcoming()) {
    const key = weekKey(event);
    if (!weeks.has(key)) weeks.set(key, []);
    weeks.get(key).push(event);
  }
  return [...weeks].sort(([a], [b]) => a.localeCompare(b));
}
const stateLine = (event: RaceEvent) => {
  const {missing, publishAt, streamer, mine} = event.draft;
  return [
    missing || (publishAt ? `Programmé ${planMoment(publishAt)}` : 'Prêt'),
    !missing && state.planning.changes?.get(event.id),
    !mine && streamer.name
  ]
    .filter(Boolean)
    .join(' · ');
};
const planMoment = (at: number) => `${dayMonth(parisDate(at))} à ${timeAt(at)}`;
// Ce qui était coché, relu quand un autre organisateur est passé avant.
interface PublishChoice {
  ids: Set<string>;
  when: string;
  date: string;
  time: string;
}
export function renderPlanPublish(chosen: PublishChoice | null = null) {
  // Already chosen: what is ready this month and has no date yet, or what was ticked before the planning was read again.
  const preset = new Set(
    upcoming()
      .filter(
        (event: RaceEvent) =>
          !event.draft.missing &&
          (chosen ? chosen.ids.has(event.id) : !event.draft.publishAt && parisDate(firstStart(event)).startsWith(month()))
      )
      .map((event: RaceEvent) => event.id)
  );
  const first = Math.min(
      ...upcoming()
        .filter((event: RaceEvent) => preset.has(event.id))
        .map(firstStart)
    ),
    tomorrow = addDays(parisToday(), 1);
  // The coming Sunday at 18h, or tomorrow when something starts before.
  const next = dateOf(mondayOf(parisToday()) + 6),
    sunday = next < tomorrow ? addDays(next, 7) : next,
    date = parisStart(sunday, '18:00') < first ? sunday : tomorrow;
  const tick = (event: RaceEvent) => {
    const start = firstStart(event),
      {missing} = event.draft;
    return `<label class="plan-row plan-tick"><input type="checkbox" name="planEvent" value="${esc(event.id)}" ${preset.has(event.id) ? 'checked' : ''} ${missing ? 'disabled' : ''}><span><strong>${eventFlag(event)}${esc(event.name)}</strong><small>${esc(`${longDay(parisDate(start))} · ${timeAt(start)}`)}</small><small${missing || state.planning.changes?.get(event.id) ? ' class="is-warn"' : ''}>${esc(stateLine(event))}</small></span></label>`;
  };
  const week = ([monday, events]: any[]) =>
    `<fieldset class="plan-publish-week"><legend><label class="plan-week-tick"><input type="checkbox" data-plan-week ${events.some((event: RaceEvent) => !event.draft.missing) ? '' : 'disabled'}><strong>Du ${esc(dayMonth(monday))} au ${esc(dayMonth(addDays(monday, 6)))}</strong></label></legend>${events.map(tick).join('')}</fieldset>`;
  const when = (value: unknown, label: string) =>
    `<label class="sim-option"><input type="radio" name="planWhen" value="${value}" ${value === (chosen?.when || 'now') ? 'checked' : ''}><span>${label}</span></label>`;
  formSheet(null, 'Publier le planning', 'planning').innerHTML =
    `<form class="form-panel event-creation plan-sheet" data-kind="plan-publish" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    ${publishWeeks().map(week).join('')}
    <fieldset class="sim-options"><legend class="form-label">Quand ?</legend><div class="sim-option-row">${when('now', 'Maintenant')}${when('later', 'Plus tard')}</div></fieldset>
    <div class="solo-form-row" data-plan-later><label class="form-label">Jour<input name="planDate" type="date" min="${parisToday()}" value="${chosen?.date || date}" data-date-picker></label>${timeInput('planTime', 'Heure (Paris)', chosen?.time || '18:00')}</div>
    <div class="creation-actions registration-step-nav"><button type="button" class="secondary-button registration-back" data-plan-unplan hidden>Ne plus programmer</button><button type="submit" class="primary-button registration-next" data-plan-send></button></div></form>`;
  syncPublish(app.querySelector('form[data-kind="plan-publish"]'));
  notifyRender();
}
const ticked = (form: HTMLFormElement) =>
  [...form.querySelectorAll('[name="planEvent"]:checked')].map(input => draftById(input.value)).filter(Boolean);
function syncPublish(form: HTMLFormElement, changed: any = null) {
  // A week ticks its events; its box follows them.
  if (changed?.matches('[data-plan-week]'))
    changed
      .closest('fieldset')
      .querySelectorAll('[name="planEvent"]:enabled')
      .forEach((input: any) => {
        input.checked = changed.checked;
      });
  for (const box of form.querySelectorAll('[data-plan-week]')) {
    const events = [...box.closest('fieldset').querySelectorAll('[name="planEvent"]:enabled')],
      on = events.filter(input => input.checked).length;
    box.checked = Boolean(on) && on === events.length;
    box.indeterminate = on > 0 && on < events.length;
  }
  const later = form.elements.planWhen.value === 'later',
    chosen = ticked(form),
    send = form.querySelector('[data-plan-send]');
  form.querySelector('[data-plan-later]').hidden = !later;
  send.textContent = `${later ? 'Programmer' : 'Publier'}${chosen.length ? ` ${plural(chosen.length, 'event')}` : ''}`;
  form.querySelector('[data-plan-unplan]').hidden = !chosen.some(event => event.draft.publishAt);
}
// What is missing is said under the title, not in a window.
export function planError(form: HTMLFormElement, message: string) {
  const box = form.querySelector('[data-plan-error]');
  box.textContent = message;
  box.hidden = !message;
  if (message) box.scrollIntoView({block: 'center'});
}
// Checks a form of the planning: opens the folded line of the first wrong field and names it.
export function checkPlan(form: HTMLFormElement) {
  planError(form, '');
  const wrong = [...form.querySelectorAll('input,select')].find(field => !field.checkValidity());
  if (!wrong) return true;
  for (let box = wrong.closest('details'); box; box = box.parentElement.closest('details')) box.open = true;
  const label =
    wrong.closest('.form-label')?.querySelector('span')?.textContent ||
    wrong.closest('.form-label')?.firstChild?.textContent?.trim() ||
    wrong.closest('fieldset')?.querySelector('legend')?.textContent ||
    '';
  planError(form, wrong.validity.customError ? wrong.validationMessage : `À corriger : ${label || 'un champ'}.`);
  return false;
}
const versions = (events: RaceEvent[]) => events.map((event: RaceEvent) => ({id: event.id, version: event.draft.version}));
async function sendPublish(form: HTMLFormElement, events: RaceEvent[], at: number | 'now' | null, message: string) {
  try {
    await api('/api/planning/publish', 'POST', {events: versions(events), at});
  } catch (error) {
    // Another organiser was there first: the planning is read again, with the same choices.
    if (error.status === 409) {
      const {planWhen, planDate, planTime} = form.elements,
        chosen = {
          ids: new Set(events.map((event: RaceEvent) => event.id)),
          when: planWhen.value,
          date: planDate.value,
          time: planTime.value
        };
      await loadPlanning();
      renderPlanPublish(chosen);
      form = app.querySelector('form[data-kind="plan-publish"]');
    }
    return planError(form, error.message);
  }
  if (at === 'now') {
    await load();
    for (const {id} of events) reveal(state.events.find(event => event.id === id));
  }
  await openPlanning({message});
}
export async function submitPublish(form: HTMLFormElement) {
  const events = ticked(form),
    later = form.elements.planWhen.value === 'later',
    at = later ? parisStart(form.elements.planDate.value, form.elements.planTime.value) : 'now';
  if (!events.length) return planError(form, 'Choisis au moins un event.');
  if (later && !(Number(at) > Date.now())) return planError(form, 'Choisis un moment à venir.');
  const late = later ? events.filter(event => firstStart(event) <= Number(at)) : [];
  if (late.length) return planError(form, `Commence avant la publication : ${late.map(event => event.name).join(', ')}.`);
  return sendPublish(
    form,
    events,
    at,
    later
      ? `${plural(events.length, 'event')} programmé${events.length > 1 ? 's' : ''} pour le ${planMoment(Number(at))}.`
      : `${plural(events.length, 'event')} en ligne.`
  );
}
// Taking away what someone else prepared is asked twice, on the button itself.
function removePlanned(button: HTMLElement) {
  const {id, draft} = state.editingEvent;
  if (!draft.createdByMe && !button.dataset.sure) {
    button.dataset.sure = '1';
    button.textContent = `Retirer l’event de ${draft.creator || 'quelqu’un d’autre'} ?`;
    button.classList.add('is-sure');
    return;
  }
  return api(`/api/planning/${id}`, 'DELETE', {version: draft.version}).then(() => openPlanning());
}

if (typeof document !== 'undefined') {
  const run = (task: () => unknown) => Promise.resolve().then(task).catch(showError);
  document.addEventListener('click', event => {
    const target = event.target!.closest?.(
      '[data-plan-new],[data-plan-stream],[data-plan-edit],[data-plan-kind],[data-plan-publish],[data-plan-unplan],[data-plan-remove],[data-action="plan-filter"],[data-plan-channel],[data-plan-past],[data-action="plan-month"]'
    );
    if (!target || !app.contains(target) || !can('create_race')) return;
    const {planNew, planStream, planEdit, planKind, type} = target.dataset;
    if (planNew) renderPlanNew(planNew);
    else if (planStream)
      run(() => {
        const [eventId, departureId] = planStream.split(':');
        return streamEndurance(eventId, departureId);
      });
    else if (planEdit) run(() => editDraft(planEdit));
    else if (planKind) run(() => startKind(planKind, target.closest('[data-plan-date]').dataset.planDate, type));
    else if ('planPublish' in target.dataset) renderPlanPublish();
    else if ('planUnplan' in target.dataset)
      run(() => {
        const form = target.form;
        return sendPublish(
          form,
          ticked(form).filter(item => item.draft.publishAt),
          null,
          'Programmation annulée.'
        );
      });
    else if ('planRemove' in target.dataset) run(() => removePlanned(target));
    else if (target.dataset.action === 'plan-filter') {
      togglePlanFilter(target.dataset.filter);
      renderPlanning();
    } else if ('planPast' in target.dataset) {
      state.planning.showPast = !state.planning.showPast;
      renderPlanning();
    } else if ('planChannel' in target.dataset) run(async () => (await import('./plan-streamer.ts')).renderChannel());
    else {
      state.planning.month = shiftMonth(month(), Number(target.dataset.by));
      renderPlanning();
    }
  });
  document.addEventListener('change', event => {
    const form = event.target!.closest?.('form[data-kind="plan-publish"]');
    if (form) {
      planError(form, '');
      syncPublish(form, event.target);
    }
  });
}
// Step-by-step form (endurance): the same way out for a prepared event.
export const removeDraft = (event: RaceEvent | null) =>
  event?.draft ? '<button type="button" class="link-button plan-remove" data-plan-remove>Retirer du planning</button>' : '';
// The end of a form of the planning: « Retirer » for a prepared event, then the button that saves.
export const planActions = (event: RaceEvent | null) =>
  `<div class="creation-actions registration-step-nav">${event?.draft ? '<button type="button" class="secondary-button registration-back" data-plan-remove>Retirer</button>' : ''}<button type="submit" class="primary-button registration-next">${event ? 'Enregistrer' : 'Ajouter au planning'}</button></div>`;
