import {openSite} from '../app-site.ts';
import type {Crew, Departure, RaceEvent, Registration, Route, Row} from '../types.ts';
import {renderTimeAttack} from './time-attack-preview.ts';
import {renderLmuWeeklySolo} from './lmu-weekly-solo.ts';
import {parisMonth} from '../../shared/season.ts';
import {fusedTdzHome, setHomeView, resetHomeDate, toggleHomeAdvanced, resetHomeAdvanced, clearAllHomeFilters} from './tdz-home-state.ts';
import {renderTdzCalendar} from './home-view.ts';
import {entryCommunities, chooseEntryCommunity, ensureParticipants, ensureTimeAttackFresh, foreignSite, siteEventHref} from './core.ts';
import {app, state, api, load, loadArchive, showError, countdown, CARS, inCommunity, can, activeGame} from './core.ts';
import {renderNav, renderHome, setCalendarView, toggleRaceFilter, resetRaceFilters, simChosen, openSimChooser} from './home-view.ts';
import {communityView, renderEvent, togglePlanningCommunity} from './event-view.ts';
import {canSeePassword} from './solo.ts';
import {showPlanningDay, scrollPlanning, goToDeparture, setPlanningSpan, toggleQuickMenu} from './planning.ts';
import {openMyRace, when, hour} from './my-races.ts';
import {renderReviewsPage} from './after-race.ts';
import {renderWeek, toggleWeekFilter, otherGameEvent} from './week-view.ts';
import {renderCrewsPage} from './crews-page.ts';
import {say} from './crews-board.ts';
import {openCrewRequest, cancelCrewRequest} from './crew-request.ts';
import {readRaceInfo} from './race-info.ts';

// Organiser forms are loaded on demand so regular pilots do not download them on calendar load.
let eventFormMod: Promise<typeof import('./event-form.ts')> | null = null,
  soloFormMod: Promise<typeof import('./plan-event-form.ts')> | null = null;
let streamFormMod: Promise<typeof import('./stream-form.ts')> | null = null,
  rallyFormMod: Promise<typeof import('./rally-form.ts')> | null = null;
const loadEventForm = () =>
  eventFormMod ||
  (eventFormMod = import('./event-form.ts').catch(error => {
    eventFormMod = null;
    throw error;
  }));
const loadSoloForm = () =>
  soloFormMod ||
  (soloFormMod = import('./plan-event-form.ts').catch(error => {
    soloFormMod = null;
    throw error;
  }));
const loadStreamForm = () =>
  streamFormMod ||
  (streamFormMod = import('./stream-form.ts').catch(error => {
    streamFormMod = null;
    throw error;
  }));
const loadPlanPage = () => import('./plan-page.ts');
const loadRallyForm = () =>
  rallyFormMod ||
  (rallyFormMod = import('./rally-form.ts').catch(error => {
    rallyFormMod = null;
    throw error;
  }));
const renderEventFormLazy = async (...args: Parameters<typeof import('./event-form.ts').renderEventForm>) =>
  (await loadEventForm()).renderEventForm(...args);
import {refresh, refreshAfterSave} from './refresh.ts';
import {saveEvent} from './plan-data.ts';
import {confirmMakeOfficial} from './make-official.ts';
import {confirmDialog} from './confirm-dialog.ts';
import {
  draftFor,
  registrationDraft,
  ownRegistrations,
  rerenderRegistrationSection,
  submitRegistration,
  registrationStep,
  soloEntryGap,
  lastRegistrationStep,
  pilotEntries,
  prepareEntries,
  toggleEntryCategory,
  toggleEntryCar,
  canEnterInOneClick,
  enterInOneClick,
  checkEntryStream
} from './registration.ts';
import {toggleCrewEntered, pickSlot, allowEntryChange, entryChangeMessage, changeCrewEntry, undoEntryMessage} from './crews.ts';
import type {CrewEntryChange} from './crews.ts';
import {entryPending} from './crew-entry.ts';
import {openStartWindow} from './start-window.ts';
import {
  openCategoryEntry,
  categoryEntryAction,
  saveCategoryEntry,
  withdrawCategoryEntry,
  categoryEntryBoardFilter,
  categoryEntryOn,
  confirmEntryCommunity
} from './category-entry.ts';
import {installRouter, routeFromLocation, applyRoute} from './router.ts';
import {eventHref} from '../event-links.ts';
import {installAutoRefresh} from './auto-refresh.ts';
import {introduceCommunitiesOnce} from '../community-intro.ts';
import {scrollBehavior} from '../motion.ts';

// After an entry: the place on the waiting list when the event (or the round) is full.
function enteredMessage(eventId: string, departureId: string, round: number | null, done: string) {
  const reg = state.events
    .find(item => item.id === eventId)
    ?.departures.find(item => item.id === departureId)
    ?.availability?.find(item => item.mine && item.status !== 'unavailable');
  const position = round == null ? reg?.waitlistPosition : reg?.roundWaitlist?.[round] || reg?.waitlistPosition;
  return position ? `C’est complet : tu es en liste d’attente (${position}${position === 1 ? 'er' : 'e'}).` : done;
}

// The registration panel opens over the race: move keyboard and screen-reader focus into it.
function revealRegistration(departureId: string) {
  // The first entry: how communities work, explained once.
  introduceCommunitiesOnce(state.communities || [], state.user?.communityIntroSeen === true);
  requestAnimationFrame(() =>
    document
      .getElementById(`departure-${departureId}`)
      ?.querySelector('.fold-registration:not([hidden]) h2[tabindex]')
      ?.focus({preventScroll: true})
  );
}

// Moving forward in the step-by-step registration checks the current step first.
function validateRegistrationStep(event: RaceEvent, draft: Row, step: number) {
  if (draft.soloEvent) {
    // Solo race: steps 1..rounds are the rounds (category + car), then the summary.
    if (step === 1 && draft.forOther && !draft.id && !draft.participantUserId && !draft.manualOther) throw Error('Choisis un pilote.');
    if (step === 1 && draft.manualOther && !String(draft.name || '').trim()) throw Error('Indique le pseudo du pilote.');
    if (step === 1 && draft.gridfest) {
      if (!String(draft.gameName || '').trim()) throw Error('Indique ton nom exact dans le jeu.');
      if (!draft.streamerId) throw Error('Choisis le streamer que tu représentes.');
    }
    const round = draft.shownRounds?.[step - 1] ?? step - 1,
      choice = draft.choices?.[round];
    if (!choice) return;
    const where = (draft.shownRounds || []).length > 1 ? ` pour la manche ${round + 1}` : '';
    if (!choice.category) throw Error(`Choisis une catégorie${where}.`);
    return;
  }
  if (step === 1) {
    if (draft.forOther && !draft.id && !draft.participantUserId && !draft.manualOther) throw Error('Choisis un pilote.');
    if ((draft.manualOther || (!draft.forOther && !state.user)) && !String(draft.name || '').trim())
      throw Error(draft.forOther ? 'Indique le pseudo du pilote.' : 'Indique ton pseudo pilote.');
    if (!draft.categories?.length) throw Error('Choisis au moins une catégorie.');
  }
  if (step === 2) checkEntryStream(event, draft);
  if (step === 2 && !draft.status) throw Error('Choisis au moins une heure de présence.');
}
function stepNote(message: string) {
  const note = document.createElement('p');
  note.className = 'registration-step-error';
  note.setAttribute('role', 'alert');
  note.textContent = message;
  requestAnimationFrame(() => note.scrollIntoView?.({block: 'nearest'}));
  return note;
}
// Solo entry, one screen: what is missing is said where it is missing.
function showSoloEntryGap(form: HTMLFormElement) {
  form.querySelector('.registration-step-error')?.remove();
  const gap = soloEntryGap(state.drafts[form.dataset.departure!] || {});
  if (!gap) return false;
  const head = gap.round == null ? null : form.querySelector(`[data-round-box="${gap.round}"] .registration-round-head`);
  if (head) head.after(stepNote(gap.message));
  else form.prepend(stepNote(gap.message));
  return true;
}
// Race entry: what its last step misses is said under its title too, like the steps before (audit 2026-11-09).
function showRaceEntryGap(form: HTMLFormElement) {
  const draft = state.drafts[form.dataset.departure!],
    event = state.events.find(item => item.id === state.currentEventId),
    label = form.matches('.is-race-entry') && form.querySelector('.registration-step-label');
  if (!draft || !event || !label) return false;
  form.querySelector('.registration-step-error')?.remove();
  try {
    for (let step = 1; step <= lastRegistrationStep(); step++) validateRegistrationStep(event, draft, step);
  } catch (error) {
    label.after(stepNote(error.message));
    return true;
  }
  return false;
}
function goToRegistrationStep(event: RaceEvent, departure: Departure, target: any) {
  const draft = draftFor(departure),
    last = lastRegistrationStep(),
    current = registrationStep(draft, last),
    wanted = Number(target.dataset.step);
  const solo = draft.solo,
    soloCurrent = solo ? Math.min(Math.max(Number(draft.step) || (draft.id ? solo + 1 : 1), 1), solo + 1) : current;
  // Something missing in the step: said under its title, not in a window over the page (audit 2026-11-09).
  const sheet = document.getElementById(`departure-${departure.id}`)?.querySelector('.registration-stepper');
  sheet?.querySelector('.registration-step-error')?.remove();
  try {
    if (wanted > soloCurrent)
      for (let step = soloCurrent; step < Math.min(wanted, solo ? solo + 1 : last); step++) validateRegistrationStep(event, draft, step);
  } catch (error) {
    const label = sheet?.querySelector('.registration-step-label');
    if (!label) throw error;
    label.after(stepNote(error.message));
    return;
  }
  if (target.dataset.edit) draft.returnToSummary = true;
  else if (wanted === (solo ? solo + 1 : last) || wanted < soloCurrent) draft.returnToSummary = false;
  draft.step = wanted;
  rerenderRegistrationSection(event, departure, '', renderEvent);
  const section = document.getElementById(`departure-${departure.id}`)?.querySelector('.fold-registration');
  section?.querySelector('.registration-sheet')?.scrollTo?.(0, 0);
  section?.querySelector('h2[tabindex]')?.focus({preventScroll: true});
}

async function submitEvent(form: HTMLFormElement) {
  const {formDurationMinutes} = await loadEventForm();
  const data = {
    name: form.elements.eventName.value.trim(),
    durationMinutes: formDurationMinutes(form),
    ...(form.elements.eventDriverChange ? {driverChangeRequired: form.elements.eventDriverChange.checked} : {}),
    eventType: form.elements.eventType.value,
    circuit: form.elements.eventCircuit.value,
    schedulePending: form.elements.eventSchedulePending.checked,
    details: readRaceInfo(form),
    categories: [...form.querySelectorAll('[name="eventCategory"]:checked')].map(input => input.value),
    departures: [...form.querySelectorAll('.departure-field')].map(row => ({
      id: row.dataset.id || undefined,
      date: row.querySelector('[name="date"]').value,
      time: row.querySelector('[name="time"]').value,
      tbd: row.dataset.tbd === 'true'
    })),
    ...(state.editingEvent?.draft?.official || form.elements.eventOfficial?.checked ? {official: true} : {})
  };
  if (!data.categories.length) throw Error('Sélectionne au moins une catégorie.');
  if (!data.circuit) throw Error('Sélectionne le circuit de la course.');
  await saveEvent(data, 'Événement modifié.');
}

function beginCrewJoin(event: RaceEvent, departure: Departure, crew: Crew) {
  if (!state.user) throw Error('Connecte-toi avec Discord pour rejoindre un équipage.');
  const assigned = new Set((departure.crews || []).flatMap((item: Row) => item.registrationIds || []));
  // A crew never mixes communities: the entry joining it is of the crew's community.
  const source = ownRegistrations(departure).find(
    (reg: Registration) => reg.status !== 'unavailable' && !assigned.has(reg.id) && (reg.community?.id || '') === (crew.community?.id || '')
  );
  state.pendingCrewJoin = {eventId: event.id, departureId: departure.id, crewId: crew.id};
  state.selectedDepartureId = departure.id;
  state.drafts[departure.id] = source
    ? {...registrationDraft(source), step: 1}
    : {
        name: state.user.name?.slice(0, 32) || state.pilotName,
        status: '',
        preferredPilot: '',
        forOther: false,
        participantUserId: null,
        participantId: null,
        category: '',
        cars: [],
        carAny: false,
        id: null,
        version: null,
        mode: 'pilot',
        communityId: crew.community?.id || ''
      };
  // The crew's category only: joining it withdraws the others.
  const draft = prepareEntries(departure, state.drafts[departure.id]);
  draft.categories = [crew.category];
  draft.category = crew.category;
  draft.locked = true;
  state.registrationOpen.add(departure.id);
  renderEvent();
  document.getElementById(`departure-${departure.id}`)?.scrollIntoView({block: 'start', behavior: scrollBehavior()});
  introduceCommunitiesOnce(state.communities || [], state.user?.communityIntroSeen === true);
}

async function finishPendingCrewJoin(departureId: string, registrationId: string) {
  const pending = state.pendingCrewJoin;
  if (!pending || pending.departureId !== departureId || !registrationId) return false;
  try {
    await load();
    const event = state.events.find(item => item.id === pending.eventId);
    const departure = event?.departures.find(item => item.id === pending.departureId);
    const crew = departure?.crews.find(item => item.id === pending.crewId);
    if (!crew) throw Error('Cet équipage n’existe plus.');
    await api(`/api/crews/${crew.id}/members`, 'POST', {registrationId, version: crew.version, selfJoin: true});

    state.pendingCrewJoin = null;
    await refreshAfterSave(`Inscription enregistrée · équipage « ${crew.name} » rejoint.`);
    return true;
  } catch (error) {
    state.pendingCrewJoin = null;
    await refresh();
    throw Error(`Ton inscription est bien enregistrée, mais tu n’as pas pu rejoindre l’équipage : ${error.message}`);
  }
}

// A race shown on the calendar, of the other simulator too.
const calendarRace = (id: string) => state.events.find(item => item.id === id) || otherGameEvent(id) || undefined;

async function perform(action: string, target: any) {
  if (['home', 'week', 'time-attack', 'tdz-home-view', 'close-form'].includes(action)) await ensureTimeAttackFresh();
  // Chaque bouton d'une course est affiché sur la page de cette course.
  const event = state.events.find(item => item.id === state.currentEventId)!;
  switch (action) {
    case 'dismiss-error': {
      const overlay = document.querySelector('[data-ux-error-modal]');
      overlay?.remove();
      if (overlay?.returnFocus?.isConnected) overlay.returnFocus.focus();
      break;
    }
    case 'time-attack':
      if (state.timeAttackPreview) renderTimeAttack();
      break;
    case 'lmu-solo':
      if (
        state.access === 'member' &&
        activeGame === 'lmu' &&
        (state.lmuWeeklySolo === true || (state.manager === true && state.lmuSoloAvailable === true))
      )
        await renderLmuWeeklySolo({reset: true});
      break;
    case 'home':
      if (target.dataset.list === 'solo' && fusedTdzHome()) {
        resetHomeDate();
        renderWeek();
        break;
      }
      if (target.dataset.list === 'endurance' && state.soloRaces && !simChosen()) {
        openSimChooser();
        break;
      }
      if (target.dataset.list) state.listFormat = target.dataset.list;
      renderHome();
      break;
    case 'planning-community':
      togglePlanningCommunity(target.dataset.community || '');
      renderEvent();
      break;
    // EVENT TDZ calendar (season-calendar.mjs): a month of the season, another season, a day on the phone, my entries.
    case 'tdz-home-view':
      if (fusedTdzHome()) {
        setHomeView(target.dataset.view);
        renderWeek();
      }
      break;
    case 'cal-month':
      state.calendarMonth = target.dataset.month;
      state.calendarDay = null;
      if (fusedTdzHome() && state.page === 'week') renderTdzCalendar();
      else renderHome();
      break;
    case 'cal-season':
      state.calendarShift = (state.calendarShift || 0) + Number(target.dataset.shift || 0);
      state.calendarMonth = null;
      state.calendarDay = null;
      if (fusedTdzHome() && state.page === 'week') renderTdzCalendar();
      else renderHome();
      break;
    case 'cal-day': {
      state.calendarDay = target.dataset.day;
      if (fusedTdzHome() && state.page === 'week') renderTdzCalendar();
      else renderHome();
      const side = app.querySelector('.cal-side');
      if (side && getComputedStyle(side).gridColumnStart !== '8') {
        side.querySelector('h3')?.focus({preventScroll: true});
        side.scrollIntoView({block: 'nearest', behavior: scrollBehavior()});
      } else {
        app.querySelector('.cal-num[aria-pressed="true"]')?.focus({preventScroll: true});
      }
      break;
    }
    case 'cal-today':
      state.calendarShift = 0;
      state.calendarMonth = parisMonth();
      state.calendarDay = null;
      state.calendarStep = 0;
      if (fusedTdzHome() && state.page === 'week') renderTdzCalendar();
      else renderHome();
      break;
    case 'cal-step':
      state.calendarStep = Number(target.dataset.step) || 0;
      state.calendarDay = null;
      if (fusedTdzHome() && state.page === 'week') renderTdzCalendar();
      else renderHome();
      break;
    case 'cal-view':
      setCalendarView(state.listFormat === 'solo', target.dataset.view);
      renderHome();
      break;
    case 'cal-mine':
      state.calendarMine = !state.calendarMine;
      renderHome();
      break;
    case 'cal-kind':
      state.calendarKind = target.dataset.kind;
      state.calendarMine = false;
      renderHome();
      break;
    case 'cal-season-edit':
      state.calendarSeasonOpen = !state.calendarSeasonOpen;
      if (fusedTdzHome() && state.page === 'week') renderTdzCalendar();
      else renderHome();
      if (state.calendarSeasonOpen) app.querySelector('.cal-season-panel')?.scrollIntoView({block: 'nearest', behavior: scrollBehavior()});
      break;
    case 'home-advanced-toggle':
      state.homeAdvancedOpen = !state.homeAdvancedOpen;
      renderWeek();
      break;
    case 'home-advanced-filter':
      toggleHomeAdvanced(target.dataset.group, target.dataset.value);
      renderWeek();
      break;
    case 'home-advanced-reset':
      resetHomeAdvanced();
      renderWeek();
      break;
    case 'race-filter-toggle':
      if (fusedTdzHome() && state.page === 'week') break;
      state.raceFilterOpen = !state.raceFilterOpen;
      renderHome();
      break;
    case 'race-filter':
      if (fusedTdzHome() && state.page === 'week') break;
      toggleRaceFilter(target.dataset.group, target.dataset.value);
      renderHome();
      break;
    case 'race-filter-reset':
      if (fusedTdzHome() && state.page === 'week') break;
      resetRaceFilters();
      renderHome();
      break;
    case 'event-filter':
      state.eventFilter = target.dataset.filter || 'upcoming';
      if (state.eventFilter === 'archived') await loadArchive();
      renderHome();
      break;
    case 'refresh':
      await refresh();
      break;
    case 'open': {
      const targetEvent = state.events.find(event => event.id === target.dataset.id) || otherGameEvent(target.dataset.id);
      if (targetEvent && foreignSite(targetEvent)) {
        openSite(siteEventHref(targetEvent, targetEvent.otherGame || activeGame, {departureId: target.dataset.departure}));
        break;
      }
      if (!state.events.some(event => event.id === target.dataset.id) && targetEvent?.otherGame) {
        location.href = eventHref(targetEvent.otherGame, target.dataset.id, {departureId: target.dataset.departure});
        break;
      }
      state.currentEventId = target.dataset.id;
      state.selectedDepartureId = target.dataset.departure || null;
      state.eventLinkFocus = {departureId: target.dataset.departure};
      state.openDepartures.clear();
      state.planningDay = null;
      state.planningWindow = null;
      state.eventSection = 'race';
      state.drafts = {};
      state.pendingCrewJoin = null;
      state.registrationOpen.clear();
      renderEvent();
      break;
    }
    case 'event-section':
      state.eventSection = 'race';
      renderEvent();
      break;
    // The real hours are known: the pilot alone, or the crew he manages, picks one in its window.
    case 'choose-start': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        id = target.dataset.id || departure.crews.find(crew => crew.canManage)?.id;
      if (id) openStartWindow(communityView(event).shown, departure.id, id);
      break;
    }
    case 'my-registration': {
      state.pendingCrewJoin = null;
      state.selectedDepartureId = target.dataset.departure;
      const oneClick = event?.departures.find(item => item.id === target.dataset.departure);
      if (oneClick && canEnterInOneClick(event, oneClick)) {
        await enterInOneClick(event, oneClick, api);
        await refreshAfterSave(() => enteredMessage(event.id, oneClick.id, null, 'Tu es inscrit.'));
        break;
      }
      delete state.drafts[target.dataset.departure];
      await ensureParticipants().catch(() => []);
      state.registrationOpen.add(target.dataset.departure);
      renderEvent();
      revealRegistration(target.dataset.departure);
      break;
    }
    case 'event-absence':
      await api(`/api/events/${target.dataset.id}/absence`, 'PUT');
      state.registrationOpen.clear();
      await refreshAfterSave('C’est noté : tu seras absent.');
      break;
    case 'event-absence-cancel':
      await api(`/api/events/${target.dataset.id}/absence`, 'DELETE');
      await refreshAfterSave('Tu n’es plus noté absent.');
      break;
    case 'make-official': {
      if (!event || !state.manager) break;
      const made = await confirmMakeOfficial(event);
      if (!made) return;
      if (made.mergedInto) state.currentEventId = made.mergedInto;
      await refreshAfterSave(made.mergedInto ? 'Course fusionnée avec l’officielle.' : 'Course rendue officielle.');
      break;
    }
    case 'registration-community': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        draft = draftFor(departure),
        communityId = target.dataset.community || '';
      if (!communityId) {
        Object.assign(draft, {communityId: '', suggestedCommunityId: draft.communityId, changing: true});
        state.registrationOpen.add(departure.id);
        rerenderRegistrationSection(event, departure, '', renderEvent);
        break;
      }
      const form = target.closest('form');
      if (!form) break;
      form.dataset.selectedCommunity = communityId;
      form.querySelectorAll('[data-action="registration-community"]').forEach((choice: Row) => {
        const selected = choice.dataset.community === communityId;
        choice.classList.toggle('active', selected);
        choice.setAttribute('aria-pressed', String(selected));
      });
      form.elements.entryAlways.checked = communityId === state.user?.entryCommunityId;
      form.querySelector('[data-action="registration-community-confirm"]').disabled = false;
      break;
    }
    case 'registration-community-confirm': {
      const form = target.closest('form'),
        communityId = form?.dataset.selectedCommunity;
      if (!entryCommunities().some(item => item.id === communityId)) throw Error('Choisis une communauté.');
      const departure = event.departures.find(item => item.id === target.dataset.departure)!;
      await chooseEntryCommunity(event, communityId, form.elements.entryAlways.checked);
      draftFor(departure).communityId = communityId;
      // His entry follows the settings of the community he chose (« Inscription par catégorie »).
      if (categoryEntryOn(event)) {
        state.registrationOpen.delete(departure.id);
        renderEvent();
        openCategoryEntry(event);
        break;
      }
      state.registrationOpen.add(departure.id);
      rerenderRegistrationSection(event, departure, '', renderEvent);
      break;
    }
    case 'registration-step': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!;
      goToRegistrationStep(event, departure, target);
      break;
    }
    case 'event-step':
      (await loadEventForm()).goToEventStep(target.closest('form'), target.dataset.step);
      break;
    case 'close-registration':
      if (state.pendingCrewJoin?.departureId === target.dataset.departure) state.pendingCrewJoin = null;
      state.registrationOpen.delete(target.dataset.departure);
      if (state.page === 'form' && state.planEntry) {
        opener = null;
        (await loadPlanPage()).showPlanningDay(state.planEntry.date);
      } else renderEvent();
      break;
    case 'new-registration': {
      target.closest('details.race-actions-menu')?.removeAttribute('open');
      state.pendingCrewJoin = null;
      state.selectedDepartureId = target.dataset.departure;
      const departure = event.departures.find(item => item.id === target.dataset.departure)!;
      await ensureParticipants().catch(() => []);
      state.drafts[departure.id] = {
        name: '',
        status: '',
        preferredPilot: '',
        forOther: !!state.user,
        participantUserId: null,
        category: '',
        cars: [],
        carAny: false,
        id: null,
        version: null,
        mode: 'pilot'
      };
      state.registrationOpen.add(departure.id);
      renderEvent();
      revealRegistration(departure.id);
      break;
    }
    case 'edit-registration': {
      state.pendingCrewJoin = null;
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        reg = departure.availability.find(item => item.id === target.dataset.id);
      if (!reg?.canEdit) throw Error('Tu n’as pas l’autorisation de modifier cette inscription.');
      await ensureParticipants().catch(() => []);
      state.selectedDepartureId = departure.id;
      state.drafts[departure.id] = registrationDraft(reg);
      state.registrationOpen.add(departure.id);
      state.eventSection = 'race';
      renderEvent();
      revealRegistration(departure.id);
      break;
    }
    case 'solo-driver': {
      // "Je la fais tout seul": the whole race, without a team-mate.
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        draft = draftFor(departure);
      state.registrationOpen.add(departure.id);
      draft.soloDriver = !draft.soloDriver;
      if (draft.soloDriver) draft.status = 'whole';
      rerenderRegistrationSection(event, departure, '[data-action="solo-driver"]', renderEvent);
      break;
    }
    case 'availability': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        draft = draftFor(departure),
        value = target.dataset.value;
      state.registrationOpen.add(departure.id);
      draft.soloDriver = false;
      if (value === 'whole') draft.status = 'whole';
      else {
        const duration = event.durationHours || 6,
          parts = new Set(
            draft.status === 'whole'
              ? Array.from({length: duration}, (_, i) => `h${i + 1}`)
              : String(draft.status || '')
                  .split(',')
                  .filter(part => /^h\d+$/.test(part))
          );
        parts.has(value) ? parts.delete(value) : parts.add(value);
        draft.status = parts.size === duration ? 'whole' : [...parts].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).join(',');
      }
      rerenderRegistrationSection(event, departure, `[data-action="availability"][data-value="${value}"]`, renderEvent);
      break;
    }
    case 'solo-category': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        draft = draftFor(departure),
        choice = draft.choices?.[Number(target.dataset.round)];
      if (!choice) break;
      choice.category = target.dataset.value;
      choice.cars = [];
      choice.carAny = true;
      rerenderRegistrationSection(
        event,
        departure,
        `[data-action="solo-category"][data-round="${target.dataset.round}"][data-value="${CSS.escape(target.dataset.value)}"]`,
        renderEvent
      );
      break;
    }
    case 'category': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        value = target.dataset.value;
      toggleEntryCategory(event, prepareEntries(departure, draftFor(departure)), value);
      rerenderRegistrationSection(event, departure, `[data-action="category"][data-value="${CSS.escape(value)}"]`, renderEvent);
      break;
    }
    case 'entry-car': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!,
        {category, value} = target.dataset;
      toggleEntryCar(prepareEntries(departure, draftFor(departure)), category, value);
      rerenderRegistrationSection(
        event,
        departure,
        `[data-action="entry-car"][data-category="${CSS.escape(category)}"][data-value="${CSS.escape(value)}"]`,
        renderEvent
      );
      break;
    }
    case 'delete-registration': {
      state.pendingCrewJoin = null;
      // From « Mes courses », the race is not open: the button names it.
      const fromCalendar = Boolean(target.dataset.event),
        race = fromCalendar ? calendarRace(target.dataset.event) : event;
      const departure = race?.departures.find(item => item.id === target.dataset.departure),
        reg = departure?.availability.find(item => item.id === target.dataset.id);
      if (!race || !departure || !reg) throw Error('Inscription introuvable.');
      const start = fromCalendar
        ? ` · ${when(Number(departure.startsAt))}${departure.hideClock ? '' : ` · ${hour(Number(departure.startsAt))}`}`
        : '';
      const entries = race.format === 'solo' ? [reg] : pilotEntries(departure, reg),
        names = entries.length > 1 ? ` (${entries.map(item => item.category).join(', ')})` : '';
      if (
        !(await confirmDialog(
          reg.mine ? 'Te désinscrire ?' : `Désinscrire ${reg.name} ?`,
          `${race.name}${names}${start}${inCommunity()}`,
          reg.mine ? 'Me désinscrire' : 'Désinscrire'
        ))
      )
        return;
      if (entries.length > 1) await api(`/api/races/${race.id}/entries`, 'PUT', {remove: entries.map(({id, version}) => ({id, version}))});
      else await api(`/api/registrations/${reg.id}`, 'DELETE', {version: reg.version});
      delete state.drafts[departure.id];
      state.registrationOpen.delete(departure.id);
      await refreshAfterSave(reg.mine ? 'Tu n’es plus inscrit.' : 'Inscription supprimée.');
      break;
    }
    case 'category-entry-open':
      openCategoryEntry(event);
      break;
    case 'category-entry-board':
      categoryEntryBoardFilter(event, target);
      renderEvent();
      break;
    case 'category-entry-peek':
      categoryEntryAction(event, action, target);
      renderEvent();
      break;
    case 'category-entry-close':
    case 'category-entry-step':
    case 'category-entry-community':
    case 'category-entry-category':
    case 'category-entry-start':
    case 'category-entry-whole':
    case 'category-entry-hour':
    case 'category-entry-car':
      categoryEntryAction(event, action, target);
      break;
    case 'category-entry-community-confirm':
      await confirmEntryCommunity(event);
      if (!categoryEntryOn(event)) renderEvent();
      break;
    case 'category-entry-save':
      await saveCategoryEntry(event);
      await refreshAfterSave('Inscription enregistrée.');
      break;
    case 'category-entry-withdraw':
      if (await withdrawCategoryEntry(event)) await refreshAfterSave('Inscription retirée de tous les départs.');
      break;
    case 'crew-entered': {
      const departure = event?.departures.find(item => item.id === target.dataset.departure),
        crew = departure?.crews.find(item => item.id === target.dataset.id);
      if (!crew?.canConfirmEntry || !crew.canManage || crew.version !== Number(target.dataset.version))
        throw Error('Vérifie tes droits et actualise cet équipage.');
      if (entryPending.has(crew.id)) break;
      state.selectedDepartureId = departure!.id;
      if (!crew.gameEntered && !(await allowEntryChange(crew))) break;
      if (entryPending.has(crew.id)) break;
      const previous = Boolean(crew.gameEntered);
      entryPending.set(crew.id, 'saving');
      let result: CrewEntryChange;
      try {
        result = await toggleCrewEntered(crew);
      } catch (error) {
        entryPending.delete(crew.id);
        throw error;
      }
      try {
        await refreshAfterSave('');
        entryPending.delete(crew.id);
      } catch (error) {
        entryPending.set(crew.id, 'unknown');
        throw error;
      }
      const token = result.undoToken;
      say(
        crew.name + ' · ' + entryChangeMessage(result.gameEntered),
        token
          ? () => {
              if (entryPending.has(crew.id)) return;
              entryPending.set(crew.id, 'saving');
              void (async () => {
                let changed: CrewEntryChange;
                try {
                  changed = await changeCrewEntry({...crew, version: result.version}, previous, token);
                } catch (error) {
                  entryPending.delete(crew.id);
                  throw error;
                }
                try {
                  await refreshAfterSave('');
                  entryPending.delete(crew.id);
                } catch (error) {
                  entryPending.set(crew.id, 'unknown');
                  throw error;
                }
                say(undoEntryMessage(changed));
              })().catch(async error => {
                showError(error);
                await refresh().catch(showError);
              });
            }
          : null
      );
      break;
    }
    case 'start-window':
      openStartWindow(communityView(event).shown, target.dataset.departure, target.dataset.id);
      break;
    // A finished start: its cards are folded under its title line.
    case 'start-fold': {
      const id = target.dataset.departure;
      if (!state.openDepartures.delete(id)) state.openDepartures.add(id);
      renderEvent();
      document.querySelector(`[data-action="start-fold"][data-departure="${CSS.escape(id)}"]`)?.focus({preventScroll: true});
      break;
    }
    case 'join-crew': {
      const departure = event?.departures.find(item => item.id === target.dataset.departure);
      const crew = departure?.crews.find(item => item.id === target.dataset.id);
      const reg = departure?.availability.find(item => item.id === target.dataset.registration);
      if (!crew || crew.gameEntered || crew.selfJoinAllowed === false)
        throw Error('Cet équipage ne peut plus être rejoint librement. Actualise la page.');
      state.selectedDepartureId = departure!.id;
      if (!reg) {
        await ensureParticipants().catch(() => []);
        beginCrewJoin(event, departure!, crew);
        break;
      }
      const result = await api(`/api/crews/${crew.id}/members`, 'POST', {registrationId: reg.id, version: crew.version, selfJoin: true});
      await refreshAfterSave(`Tu as rejoint « ${crew.name} ».`);
      break;
    }
    case 'leave-crew': {
      const departure = event?.departures.find(item => item.id === target.dataset.departure);
      const crew = departure?.crews.find(item => item.id === target.dataset.id);
      const reg = departure?.availability.find(item => item.id === target.dataset.registration);
      if (!crew || !reg) throw Error('Équipage ou inscription introuvable. Actualise la page.');
      if (!(await confirmDialog(`Quitter « ${crew.name} » ?`, `Ton inscription à la course sera conservée.${inCommunity()}`, 'Quitter')))
        return;
      await api(`/api/crews/${crew.id}/members/${reg.id}`, 'DELETE', {version: crew.version});
      await refreshAfterSave(`Tu as quitté « ${crew.name} ».`);
      break;
    }
    case 'add-crew-pilot':
    case 'remove-crew-pilot':
    case 'delete-crew': {
      const departure = event.departures.find(item => item.id === target.dataset.departure)!;
      const crew = departure.crews.find(item => item.id === target.dataset.id);
      if (!crew) throw Error('Équipage introuvable.');
      state.selectedDepartureId = departure.id;
      if (action === 'delete-crew') {
        if (
          !(await confirmDialog(
            `Supprimer « ${crew.name} » ?`,
            `Les inscriptions des pilotes seront conservées.${inCommunity()}`,
            'Supprimer'
          ))
        )
          return;
        await api(`/api/crews/${crew.id}`, 'DELETE', {version: crew.version});
      } else if (action === 'add-crew-pilot') {
        const registrationId = target.dataset.registration;
        if (!registrationId) throw Error('Choisis un pilote.');
        const result = await api(`/api/crews/${crew.id}/members`, 'POST', {registrationId, version: crew.version});
        await refreshAfterSave(`Pilote affecté. ${result.removedRegistrations || 0} autre(s) inscription(s) retirée(s) pour ce départ.`);
        return;
      } else {
        if (!(await confirmDialog('Retirer ce pilote de l’équipage ?', `Son inscription sera conservée.${inCommunity()}`, 'Retirer')))
          return;
        await api(`/api/crews/${crew.id}/members/${target.dataset.registration}`, 'DELETE', {version: crew.version});
      }
      await refreshAfterSave('Équipages mis à jour.');
      break;
    }
    case 'planning':
      if (can('create_race')) await (await loadPlanPage()).openPlanning();
      break;
    case 'edit-event': {
      const {details} = await api(`/api/events/${event.id}/edit-details`);
      await renderEventFormLazy({...event, details}, {focusPassword: target.hasAttribute('data-focus-password')});
      break;
    }
    case 'close-form': {
      const edited = state.events.find(item => item.id === target.dataset.id);
      if (edited) {
        state.currentEventId = edited.id;
        renderEvent();
      } else (await loadPlanPage()).renderPlanning();
      break;
    }
    case 'add-departure': {
      const {departureFields, updateRemoveButtons} = await loadEventForm();
      if (app.querySelectorAll('.departure-field').length >= 30) throw Error('Maximum 30 départs par événement.');
      {
        const rows = document.querySelectorAll('#departureFields .departure-field'),
          last = rows[rows.length - 1];
        /* A new start copies the previous start's date and time: several starts often share a day. */ document
          .getElementById('departureFields')
          .insertAdjacentHTML(
            'beforeend',
            departureFields(last ? {date: last.querySelector('[name="date"]').value, time: last.querySelector('[name="time"]').value} : {})
          );
        /* Real times added next to the common start: they are no longer "à confirmer". */ const pending =
          target.closest('form')?.elements.eventSchedulePending;
        if (pending?.checked && document.querySelector('#departureFields [data-tbd="true"]')) pending.checked = false;
      }
      updateRemoveButtons();
      break;
    }
    case 'bulk-departures': {
      const {bulkPreview, departureFields, updateRemoveButtons} = await loadEventForm();
      const form = target.closest('form'),
        starts = bulkPreview(form),
        list = document.getElementById('departureFields');
      if (!starts.length) throw Error('Coche au moins un jour et une heure de départ.');
      // Empty starts (no date yet) are replaced; the others are kept.
      for (const row of list.querySelectorAll('.departure-field:not([data-tbd="true"])'))
        if (!row.querySelector('[name="date"]').value) row.remove();
      const existing = new Set(
        [...list.querySelectorAll('.departure-field')].map(
          row => `${row.querySelector('[name="date"]').value} ${row.querySelector('[name="time"]').value}`
        )
      );
      const added = starts.filter((start: Row) => !existing.has(`${start.date} ${start.time}`));
      if (list.querySelectorAll('.departure-field').length + added.length > 30)
        throw Error('Maximum 30 départs par événement : réduis le nombre de jours ou d’heures.');
      list.insertAdjacentHTML('beforeend', added.map(departureFields).join(''));
      form.querySelector('[data-bulk-departures]').open = false;
      updateRemoveButtons();
      break;
    }
    case 'planning-day':
      showPlanningDay(target);
      break;
    case 'solo-round-tab': {
      const eventId = String(target.dataset.event || '');
      const round = Number(target.dataset.round);
      if (!eventId || !Number.isInteger(round) || round < 0) break;
      state.soloRoundTab = {...state.soloRoundTab, [eventId]: round};
      const root = target.closest('.solo-round-starts');
      if (root) {
        root.querySelectorAll('[data-action="solo-round-tab"]').forEach((btn: Element) => {
          const active = Number((btn as HTMLElement).dataset.round) === round;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-selected', String(active));
        });
        root.querySelectorAll('.solo-round-cards > .solo-round-card').forEach((card: Element, index: number) => {
          card.classList.toggle('is-round-active', index === round);
        });
      }
      break;
    }
    case 'solo-password-toggle': {
      if (!event || !canSeePassword(event) || !event.details?.password) break;
      const box = target.closest('.solo-entry-password');
      const valueEl = box?.querySelector('.solo-entry-password-value');
      if (!valueEl) break;
      const hidden = valueEl.getAttribute('data-password-state') !== 'visible';
      valueEl.textContent = hidden ? String(event.details.password) : '••••••••';
      valueEl.setAttribute('data-password-state', hidden ? 'visible' : 'hidden');
      target.textContent = hidden ? 'Masquer' : 'Afficher';
      target.setAttribute('aria-pressed', String(hidden));
      break;
    }
    case 'solo-password-copy': {
      if (!event || !canSeePassword(event) || !event.details?.password) break;
      const password = String(event.details.password);
      navigator.clipboard?.writeText(password).catch(() => {});
      target.textContent = 'Copié ✓';
      globalThis.setTimeout(() => {
        if (target.isConnected) target.textContent = 'Copier';
      }, 1800);
      break;
    }
    case 'planning-scroll':
      scrollPlanning(target);
      break;
    case 'planning-span':
      setPlanningSpan(target);
      break;
    case 'quick-menu':
      toggleQuickMenu(target);
      break;
    case 'goto-departure':
      goToDeparture(target.dataset.departure);
      break;
    case 'bulk-week':
      (await loadEventForm()).shiftBulkWeek(target.closest('[data-bulk-departures]'), Number(target.dataset.shift));
      break;
    case 'remove-departure':
      if (app.querySelectorAll('.departure-field').length > 1) target.closest('.departure-field').remove();
      (await loadEventForm()).updateRemoveButtons();
      break;
    case 'delete-event':
      if (
        !(await confirmDialog(
          `Supprimer « ${event.name} » ?`,
          `Toutes ses inscriptions seront supprimées définitivement.${inCommunity()}`,
          'Supprimer'
        ))
      )
        return;
      await api(`/api/races/${event.id}`, 'DELETE', {version: event.version});
      state.page = 'home';
      await refreshAfterSave('Événement supprimé.');
      break;
    // « Mes courses », on top of the calendar.
    case 'my-races-toggle':
      state.myRacesOpen = !state.myRacesOpen;
      renderWeek();
      [...document.querySelectorAll<HTMLElement>('.my-races [data-action="my-races-toggle"]')]
        .find(item => item.offsetParent)
        ?.focus({preventScroll: true});
      break;
    case 'my-race':
      openMyRace(calendarRace(target.dataset.id), target.dataset.departure);
      break;
    // « Semaine »: from the bar, this week; its arrows move a week back or forward.
    case 'week':
      if (target.dataset.offset === undefined) {
        resetHomeDate();
        renderWeek();
        break;
      }
      state.weekOffset = target.dataset.offset === '0' ? 0 : (Number(state.weekOffset) || 0) + Number(target.dataset.offset);
      renderWeek();
      break;
    case 'week-filter':
      toggleWeekFilter(target.dataset.filter || 'all');
      renderWeek();
      break;
    case 'week-reset-filters':
      if (fusedTdzHome()) clearAllHomeFilters();
      else toggleWeekFilter('all');
      renderWeek();
      break;
    // « Équipages » (organisers): the page, on a start when the race page's « Former les équipages » leads there.
    case 'crews-page':
      await load();
      renderNav();
      if (target.dataset.departure && target.dataset.game && target.dataset.game !== activeGame) {
        location.href = `/${target.dataset.game}/#equipages=${target.dataset.departure}`;
        break;
      }
      renderCrewsPage(target.dataset.departure || '');
      break;
    // « Demander un équipage » (pilots).
    case 'crew-request':
      openCrewRequest(event, target.dataset.departure);
      break;
    case 'crew-request-cancel':
      if (await cancelCrewRequest(target.dataset.id)) await refreshAfterSave('Demande annulée.');
      break;
    case 'share-week':
      await (await import('./share-window.ts')).openShareWeek();
      break;
    case 'share-event': {
      const race = state.events.find(item => item.id === target.dataset.id);
      if (!race) break;
      await (await import('./share-window.ts')).openShare(race);
      break;
    }
  }
}

document.addEventListener('input', event => {
  const field = event.target!;
  if (field.dataset.departure && state.drafts[field.dataset.departure]) {
    if (field.name === 'pilotName') state.drafts[field.dataset.departure].name = field.value;
  }
});
document.addEventListener('change', async event => {
  const field = event.target!;
  if (field.matches?.('[data-event-crew-pilot]')) {
    if (!field.value || state.busy) return;
    const event = state.events.find(item => item.id === state.currentEventId),
      departure = event?.departures.find(item => item.id === field.dataset.departure);
    const target = departure?.crews.find(item => item.id === field.value),
      registrationId = (field as unknown as HTMLSelectElement).selectedOptions[0].dataset.registration;
    const reg = departure?.availability.find(item => item.id === registrationId);
    if (!reg || !target?.canManage) {
      field.value = '';
      showError(Error('Affectation indisponible. Actualise la page.'));
      return;
    }
    if (
      !(await confirmDialog(
        `Affecter ${reg.name} à « ${target.name} » ?`,
        'Ses autres inscriptions concurrentes pourront être retirées.',
        'Affecter',
        {danger: false}
      ))
    ) {
      field.value = '';
      return;
    }
    state.busy = true;
    field.disabled = true;
    try {
      await api(`/api/crews/${target.id}/members`, 'POST', {registrationId, version: target.version});
      state.selectedDepartureId = departure!.id;
      await refreshAfterSave('Équipages mis à jour.');
    } catch (error) {
      showError(error);
    } finally {
      state.busy = false;
      if (field.isConnected) {
        field.value = '';
        field.disabled = false;
      }
    }
    return;
  }
  if (field.matches?.('[data-slot-picker]')) {
    try {
      if (await pickSlot(field)) await refreshAfterSave('Départ choisi.');
    } catch (error) {
      showError(error);
    }
    return;
  }
  if (field.name === 'participant') {
    const draft = state.drafts[field.dataset.departure],
      participant = state.participants.find(item => item.id === field.value);
    if (draft) {
      draft.participantUserId = participant?.id || null;
      draft.participantId = participant?.participantId || null;
      draft.name = participant?.name || '';
      draft.category = '';
      draft.cars = [];
      draft.carAny = false;
      state.registrationOpen.add(field.dataset.departure);
      renderEvent();
    }
    return;
  }
  const departureId = field.form?.dataset.departure;
  if (departureId && state.drafts[departureId] && (field.name === 'carPreference' || field.name === 'carAny')) {
    const draft = state.drafts[departureId];
    draft.cars = [...field.form.querySelectorAll('[name="carPreference"]:checked')].map(input => input.value);
    draft.carAny = !!field.form.elements.carAny?.checked;
    if (draft.carAny) draft.cars = [];
    for (const input of field.form.querySelectorAll('[name="carPreference"]')) {
      input.disabled = draft.carAny;
      if (draft.carAny) input.checked = false;
    }
  }
});
document.addEventListener('endurance:refresh', () => {
  refresh().catch(showError);
});
// Registration panel: Enter moves to the next step, Escape or a click beside the panel closes it.
document.addEventListener(
  'submit',
  event => {
    const form = event.target!;
    if (
      form.matches?.('[data-kind="registration"].registration-stepper,[data-kind="event"].event-stepper') &&
      form.dataset.step !== (form.dataset.lastStep || '4')
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      form.querySelector('.registration-next')?.click();
    }
  },
  true
);
document.addEventListener('click', event => {
  if (event.target!.matches?.('.fold-registration')) event.target!.querySelector('.registration-close-button')?.click();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || document.querySelector('[data-ux-error-modal]')) return;
  document.querySelector('.fold-registration:not([hidden]) .registration-close-button, .form-sheet [data-action="close-form"]')?.click();
});
// Keyboard on a button of a start's heading (inside <summary>): the button acts, the start does not fold or unfold.
const inSummary = (target: any) => target?.matches?.('summary button, summary [role="button"]');
document.addEventListener(
  'keydown',
  event => {
    if ((event.key === ' ' || event.key === 'Enter') && inSummary(event.target)) {
      event.preventDefault();
      if (!event.repeat) (event.target as HTMLElement).click();
    }
  },
  true
);
document.addEventListener(
  'keyup',
  event => {
    if (event.key === ' ' && inSummary(event.target)) event.preventDefault();
  },
  true
);
// Closing a window (registration, form, error) gives the focus back to the button that opened it, once the page is
// drawn again: a keyboard user goes on where they were instead of starting from the top of the page.
const CLOSERS = new Set(['close-registration', 'close-form', 'dismiss-error']);
let opener: string | null = null;
const locate = (target: any) =>
  ['action', 'departure', 'id', 'round', 'mode']
    .map(key => (target.dataset[key] !== undefined ? `[data-${key}="${CSS.escape(target.dataset[key])}"]` : ''))
    .join('');
function restoreFocus() {
  const selector = opener;
  opener = null;
  if (!selector) return;
  requestAnimationFrame(() => {
    const back = document.querySelector(selector);
    if (back && !back.closest('[hidden]')) back.focus({preventScroll: false});
  });
}
document.addEventListener('click', async event => {
  const target = event.target!.closest?.('[data-action]');
  if (!target || target.disabled) return;
  if (target.dataset.action === 'edit-crew') return;
  event.preventDefault();
  if (state.busy && target.dataset.action !== 'dismiss-error') return;
  const action = target.dataset.action;
  if (!CLOSERS.has(action) && !target.closest('[role="dialog"],[role="alertdialog"],.form-sheet')) opener = locate(target);
  state.busy = true;
  target.disabled = true;
  try {
    await perform(action, target);
    if (CLOSERS.has(action)) restoreFocus();
  } catch (error) {
    showError(error);
  } finally {
    state.busy = false;
    if (target.isConnected) target.disabled = false;
    if (document.getElementById('departureFields')) void loadEventForm().then(mod => mod.updateRemoveButtons());
  }
});
// The organisers' season (EVENT TDZ calendar): its first month and length.
document.addEventListener('submit', async event => {
  const form = event.target as HTMLFormElement;
  if (!form.matches?.('[data-season-form]')) return;
  event.preventDefault();
  if (state.busy) return;
  state.busy = true;
  try {
    state.tdzSeason = await api('/api/community/season', 'PUT', {
      start: form.elements.seasonStart.value,
      months: Number(form.elements.seasonMonths.value),
      version: state.tdzSeason?.version || 0
    });
    state.calendarSeasonOpen = false;
    state.calendarShift = 0;
    state.calendarMonth = null;
    if (fusedTdzHome() && state.page === 'week') renderTdzCalendar('Saison enregistrée.');
    else renderHome('Saison enregistrée.');
  } catch (error) {
    showError(error);
  } finally {
    state.busy = false;
  }
});
document.addEventListener('submit', async event => {
  const form = event.target as HTMLFormElement;
  if (!form.dataset.kind) return;
  event.preventDefault();
  if (state.busy) return;
  state.busy = true;
  const submit = form.querySelector('[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    if (form.dataset.kind === 'event') await submitEvent(form);
    else if (form.dataset.kind === 'rally-event') await (await loadRallyForm()).submitRallyEvent(form);
    else if (form.dataset.kind === 'stream-event') await (await loadStreamForm()).submitStreamEvent(form);
    else if (form.dataset.kind === 'plan-solo') await (await import('./plan-solo-form.ts')).submitPlanSolo(form);
    else if (form.dataset.kind === 'plan-publish') await (await import('./plan-sheets.ts')).submitPublish(form);
    else if (form.dataset.kind === 'plan-channel') await (await import('./plan-streamer.ts')).submitChannel(form);
    else if (form.dataset.kind === 'solo-event') await (await loadSoloForm()).submitPlanEvent(form);
    else if (form.dataset.kind === 'registration') {
      if (showSoloEntryGap(form) || showRaceEntryGap(form)) return;
      const departureId = form.dataset.departure;
      const result = await submitRegistration(form, api);
      if (!(await finishPendingCrewJoin(departureId, result.id))) await refreshAfterSave(result.notice || 'Inscription enregistrée.');
    }
  } catch (error) {
    showError(error);
  } finally {
    state.busy = false;
    if (submit?.isConnected) submit.disabled = false;
  }
});
document.addEventListener(
  'error',
  event => {
    const image = event.target;
    if (image instanceof HTMLImageElement && image.matches('.circuit-visual img')) image.remove();
  },
  true
);
const updateCountdowns = () =>
  document.querySelectorAll('[data-countdown]').forEach(element => {
    element.textContent = countdown(Number((element as HTMLElement).dataset.countdown));
  });
setInterval(() => {
  if (!document.hidden) updateCountdowns();
}, 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateCountdowns();
});

async function focusEventTarget(event: RaceEvent, departure: Departure, route: Route) {
  if (
    route.view === 'availability' &&
    state.user &&
    (event.departures || []).some((d: Row) => (d.availability || []).some((reg: Registration) => reg.mine && reg.status !== 'unavailable'))
  ) {
    const button = document.querySelector('[data-action="category-entry-open"]');
    if (button) {
      openCategoryEntry(event);
      return;
    }
  }
  if (departure && route.registrationId && Number(departure.startsAt) > Date.now()) {
    const reg = (departure.availability || []).find((item: Row) => item.id === route.registrationId);
    if (reg?.canEdit) {
      await perform('edit-registration', {dataset: {departure: departure.id, id: reg.id}});
      return;
    }
  }
  if (!departure) return;
  requestAnimationFrame(() => {
    const start = document.getElementById('departure-' + departure.id);
    if (!start) return;
    for (let fold = start.closest('details'); fold; fold = fold.parentElement?.closest('details')) fold.open = true;
    goToDeparture(departure.id);
    const crew = route.crewId ? start.querySelector('[data-crew-id="' + CSS.escape(route.crewId) + '"]') : null;
    crew?.classList.add('is-found');
    (crew || start).scrollIntoView({
      block: 'center',
      behavior: scrollBehavior()
    });
  });
}

async function start() {
  try {
    const authError = new URLSearchParams(location.search).get('auth');
    if (authError) {
      history.replaceState(null, '', location.pathname);
      state.flash = 'La connexion Discord n’a pas abouti. Tu peux réessayer.';
    }
    await load({home: ['home', 'week'].includes(routeFromLocation().page)});
    renderNav();
    installRouter({
      renderReviewsPage,
      renderHome,
      renderEvent,
      renderWeek,
      renderCrewsPage,
      renderTimeAttack,
      renderLmuWeeklySolo,
      renderEventForm: renderEventFormLazy,
      focusEventTarget
    });
    await applyRoute(routeFromLocation(), state.flash);
    installAutoRefresh(refresh);
  } catch (error) {
    app.innerHTML = '<h1 class="page-title">ENDURANCE MANAGER</h1>';
    showError(error);
  }
}
start();
