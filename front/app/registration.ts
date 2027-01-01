import type {Crew, Departure, RaceEvent, Registration, Round, Row} from '../types.ts';
import {helpContext} from '../context-help.ts';
import {isGrindfest, streamersOf} from '../../shared/grindfest.ts';
import {streamerChoice} from './grindfest.ts';
import {isSolo, ANY_CATEGORY, soloCounts, eventCircuitName, roundFlag} from './solo.ts';
import {raceHourLabel, raceEndLabel, raceDayGroups, LONG_RACE_HOURS} from '../timeline.ts';
import {shortDateLabel, timeAt, timeLabel, weekdayLabel} from '../dates.ts';
import {simForEvent} from '../../shared/catalog.ts';
import {carModelName} from '../../shared/car-brands.ts';
import {preferredRegistrationDefaults} from '../../shared/pilot-profile.ts';
import {durationLabel, eventMinutes, driverChangeRequired} from '../../shared/duration.ts';
import {
  CARS,
  lmp2Car,
  carLabel,
  isAdmin,
  state,
  esc,
  pilotNameTip,
  button,
  carPreferenceChoices,
  registrationCarLabel,
  renderAvailabilityTimeline,
  notifyRender,
  logo,
  categories,
  communityTag,
  entryCommunities,
  communityChoice,
  entryCommunityId,
  ensureParticipants,
  openedByLink
} from './core.ts';
import {timeInput} from './solo-form-fields.ts';
import {streamIcon} from './stream-mark.ts';
import {entryStreamEndWrong, streamSpan, streamUrl} from '../../shared/stream.ts';
import {raceFinishAt} from '../../shared/duration.ts';
import {absenceText, hoursAxis, hoursBar, hoursText} from './crews-page.ts';
import {addPreferred, preferredPilotField} from './registration-preferences.ts';

// The player's own entries (on an official race, possibly made with another of his communities).
export function ownRegistrations(departure: Departure) {
  return departure.availability.filter((reg: Registration) => reg.mine);
}
export function ownRegistration(departure: Departure) {
  return ownRegistrations(departure)[0];
}
export function registrationDraft(reg: Row) {
  return {
    name: reg.name,
    gameName: reg.gameName || '',
    streamerId: reg.streamerId || '',
    category: reg.category,
    cars: reg.cars || [],
    carAny: !!reg.carAny,
    status: reg.status,
    preferredPilot: reg.preferredPilot || '',
    comment: reg.comment || '',
    stream: reg.streamTime ? {start: reg.streamTime, end: reg.streamEnd || ''} : null,
    soloDriver: !!reg.soloDriver,
    id: reg.id,
    version: reg.version,
    participantId: reg.participantId,
    participantUserId: reg.participantUserId || null,
    discordLinked: !!reg.discordLinked,
    mine: reg.mine,
    forOther: !reg.mine,
    manualOther: !reg.mine && !reg.participantUserId && !reg.discordLinked,
    communityId: reg.community?.id || ''
  };
}
// Official race: the player first chooses the community he enters with (one of his, when he has several).
// Something to choose: several categories in a round. Nothing to choose: one click enters the pilot, no form.
const roundHasChoice = (round: Partial<Round>) => (round.categories?.length || 0) > 1;
export const hasChoice = (event: RaceEvent) => soloRounds(event).some(roundHasChoice);
// Several rounds: the pilot may leave some of them out (Nathan 2026-12-23). A Gridfest or a rally is done whole.
export const optionalRounds = (event: RaceEvent) =>
  isSolo(event) && !isGrindfest(event) && simForEvent(event) !== 'acrally' && soloRounds(event).length > 1;
export function canEnterInOneClick(event: RaceEvent, departure: Departure) {
  return Boolean(
    isSolo(event) &&
    !isGrindfest(event) &&
    state.user?.name &&
    !hasChoice(event) &&
    !optionalRounds(event) &&
    !ownRegistrations(departure).length &&
    !(event.official && entryCommunities(event).length > 1 && !entryCommunityId(event))
  );
}
export async function enterInOneClick(event: RaceEvent, departure: Departure, api: any) {
  return api(`/api/races/${event.id}/departures/${departure.id}/registrations`, 'POST', {
    name: state.user!.name.slice(0, 32),
    choices: soloRounds(event).map(round => ({category: round.categories?.[0] || ANY_CATEGORY, cars: [], carAny: true})),
    forOther: false,
    ...entryCommunity({communityId: entryCommunityId(event)})
  });
}
export function needsCommunityChoice(event: RaceEvent, departure: Departure, stateDraft: Row) {
  return Boolean(
    event.official &&
    state.user &&
    !stateDraft.id &&
    !stateDraft.forOther &&
    !stateDraft.communityId &&
    entryCommunities().length > 1 &&
    !ownRegistrations(departure).length
  );
}
// Nothing is chosen for him unless he asked for it (« Toujours avec celle-ci »). Opened from a link of a community's
// Discord (the race's address), that community is ticked and he confirms it.
function renderCommunityStep(departure: Departure, stateDraft: Row) {
  const suggested = entryCommunities().find(item => item.id === stateDraft.suggestedCommunityId);
  const help =
    suggested && !stateDraft.changing
      ? `Tu viens du Discord ${suggested.shortName || suggested.name} : confirme ou change.`
      : 'Course officielle : chaque pilote y court avec l’une de ses communautés, et rejoint les équipages de celle-ci.';
  return `<form class="form-section registration-form registration-stepper" data-kind="registration" data-departure="${departure.id}" data-step="0"${suggested ? ` data-selected-community="${esc(suggested.id)}"` : ''}>
${communityChoice(entryCommunities(), {action: 'registration-community', attrs: `data-departure="${departure.id}"`, selected: suggested?.id || '', help, remember: true})}
<div class="registration-step-nav">${button('registration-community-confirm', 'Continuer', `data-departure="${departure.id}"${suggested ? '' : ' disabled'}`, 'primary-button registration-next')}</div>
</form>`;
}
// Community of the entry, above its first step (changeable until it is saved).
function communityLine(event: RaceEvent, departure: Departure, stateDraft: Row) {
  if (!event.official || !stateDraft.communityId) return '';
  const community = (state.communities || []).find(item => item.id === stateDraft.communityId);
  if (!community) return '';
  const change =
    !stateDraft.id && !state.pendingCrewJoin && entryCommunities().length > 1
      ? button('registration-community', 'Changer', `data-departure="${departure.id}" data-community=""`, 'link-button')
      : '';
  return `<p class="registration-community-line"><span>Communauté</span>${communityTag({community})}<strong>${esc(community.name)}</strong>${change}</p>`;
}
export function draftFor(departure: Departure) {
  if (!state.drafts[departure.id]) {
    const mine = ownRegistration(departure);
    state.drafts[departure.id] = mine
      ? registrationDraft(mine)
      : {
          name: state.user?.name?.slice(0, 32) || state.pilotName,
          category: '',
          cars: [],
          carAny: false,
          status: '',
          preferredPilot: '',
          soloDriver: false,
          id: null,
          version: null,
          forOther: false
        };
    // One community, or one he always enters with: it is set. Otherwise he chooses (the address's one ticked when he came
    // from its Discord link).
    const event = state.events.find(item => item.id === state.currentEventId),
      known = !mine && event ? entryCommunityId(event) : '';
    if (known) state.drafts[departure.id].communityId = known;
    else if (
      !mine &&
      state.user &&
      openedByLink(state.currentEventId) &&
      entryCommunities().some(community => community.id === state.community?.id)
    )
      state.drafts[departure.id].suggestedCommunityId = state.community!.id;
  }
  return state.drafts[departure.id];
}

// One entry for all his categories (Nathan 2026-12-22): the draft holds the categories chosen, the cars wanted in each
// (none: « Peu importe la voiture ») and the entries already saved on this start. Hours, teammates and comment are asked once.
export function pilotEntries(departure: Departure, reg: Row | undefined) {
  if (!reg) return [];
  return departure.availability.filter(
    (item: Registration) =>
      item.id === reg.id ||
      (reg.participantId &&
        item.participantId === reg.participantId &&
        (item.community?.id || '') === (reg.community?.id || reg.communityId || ''))
  );
}
export const isAssigned = (departure: Departure, regs: Row[]) =>
  (departure.crews || []).some((crew: Crew) => (crew.registrationIds || []).some((id: string) => regs.some(reg => reg.id === id)));
export function prepareEntries(departure: Departure, draft: Row, event?: RaceEvent) {
  if (draft.categories) return draft;
  const saved = pilotEntries(departure, draft.id ? draft : undefined),
    active = saved.filter(reg => reg.category);
  draft.entries = saved.map(({id, version, category}) => ({id, version, category}));
  draft.categories = [...new Set([...active.map(reg => reg.category), ...(draft.category ? [draft.category] : [])])];
  draft.carsBy = Object.fromEntries(active.map(reg => [reg.category, reg.carAny ? [] : [...(reg.cars || [])]]));
  if (draft.category && !draft.carsBy[draft.category]) draft.carsBy[draft.category] = draft.carAny ? [] : [...(draft.cars || [])];
  // Written on one of his categories: kept for all of them.
  for (const reg of active) {
    draft.preferredPilot ||= reg.preferredPilot || '';
    draft.comment ||= reg.comment || '';
    if (reg.streamTime) draft.stream ||= {start: reg.streamTime, end: reg.streamEnd || ''};
  }
  // In a crew: its category is the only one until he leaves it. Joining a crew: that crew's category.
  draft.locked = Boolean(draft.locked) || isAssigned(departure, saved);
  // Pre-fill preferred categories & cars from pilot profile ONLY on a brand-new self-registration.
  if (!draft.id && !draft.forOther && !draft.locked && !saved.length && !draft.profilePrefilled) {
    const race = event || state.events.find(item => item.id === state.currentEventId);
    if (race && !isSolo(race) && state.pilotProfile) {
      const pref = preferredRegistrationDefaults(state.pilotProfile, race);
      if (pref.categories.length) {
        draft.categories = [...pref.categories];
        for (const [category, cars] of Object.entries(pref.carsBy)) draft.carsBy[category] = [...cars];
        draft.profilePrefilled = pref;
      }
    }
  }
  // There all along unless he says otherwise.
  if (!draft.status || draft.status === 'unavailable') draft.status = 'whole';
  syncEntryDraft(draft);
  return draft;
}
// The first category stands for the entry where only one is read (stream card of « Planning », crew join).
const carsOf = (draft: Row, category: string): string[] => {
  const only = lmp2Car(category);
  return only ? [only] : draft.carsBy[category] || [];
};
function syncEntryDraft(draft: Row) {
  draft.category = draft.categories[0] || '';
  draft.cars = carsOf(draft, draft.category);
  draft.carAny = !draft.cars.length;
}
export function toggleEntryCategory(event: RaceEvent, draft: Row, category: string) {
  if (draft.locked) return;
  const chosen = new Set<string>(draft.categories);
  if (category === '*') {
    const all = event.categories.every((item: string) => chosen.has(item));
    chosen.clear();
    if (!all) event.categories.forEach((item: string) => chosen.add(item));
  } else if (!chosen.delete(category)) chosen.add(category);
  draft.categories = event.categories.filter((item: string) => chosen.has(item));
  syncEntryDraft(draft);
}
export function toggleEntryCar(draft: Row, category: string, car: string) {
  const cars = draft.carsBy[category] || [];
  draft.carsBy[category] = !car ? [] : cars.includes(car) ? cars.filter((item: string) => item !== car) : [...cars, car];
  syncEntryDraft(draft);
}
// Under the categories: the cars of each one, all in view (Nathan 2026-12-22), « Peu importe » until he picks some.
// None in LMP2, a single car.
export function entryCars(departure: Departure, draft: Row) {
  const choices = draft.categories.filter((category: string) => !lmp2Car(category) && (CARS[category] || []).length);
  if (!choices.length) return '';
  return `<div class="entry-cars">${choices
    .map((category: string) => {
      const cars = carsOf(draft, category);
      const chip = (car: string, label: string, on: boolean) =>
        button(
          'entry-car',
          label,
          `data-departure="${departure.id}" data-category="${esc(category)}" data-value="${esc(car)}" aria-pressed="${on}"${car ? ` aria-label="${esc(car)}"` : ''}`,
          `race-filter-chip${on ? ' active' : ''}`
        );
      return `<div class="entry-cars-line">${logo(category)}<div class="entry-car-list" role="group" aria-label="Voitures en ${esc(category)}">${chip('', 'Peu importe', !cars.length)}${CARS[category].map((car: string) => chip(car, carLabel(car, ''), cars.includes(car))).join('')}</div></div>`;
    })
    .join('')}</div>`;
}

// A pilot's card: his hours as a thin bar under the hours of the race, as in the crews.
export function renderRegistration(
  reg: Registration & {groupCategories?: string[]},
  departure: Departure,
  event: RaceEvent,
  showCarPreference = true
) {
  const locked = departure.startsAt <= Date.now();
  const origin = reg.addedByName
    ? ` <span class="registration-origin-info" title="Inscription ajoutée par ${esc(reg.addedByName)}" aria-label="Inscription ajoutée par ${esc(reg.addedByName)}">ⓘ</span>`
    : '';
  const timeline =
    reg.status === 'unavailable'
      ? ''
      : `<div class="pilot-hours">${hoursAxis(event, departure)}${hoursBar(event, departure, reg)}<small>${esc(hoursText(event, departure, reg))}</small></div>`;
  // One card per pilot: his entries in several categories on this start show together.
  const cats = reg.groupCategories || (reg.category ? [reg.category] : []);
  return `<div class="pilot-row${reg.mine ? ' ux-current-pilot' : ''}"><div class="pilot-main"><span class="pilot-name" translate="no" ${pilotNameTip(reg)}>${event.mixedCommunities ? communityTag(reg) : ''}${esc(reg.name)}${origin}</span>${reg.soloDriver ? '<span class="solo-driver-badge" data-tip="Fait la course seul, sans équipier.">SOLO</span>' : ''}<span class="pilot-category-logo${cats.length > 1 ? ' is-several' : ''}" title="${esc(cats.join(' ou ') || 'Catégorie')}" aria-label="${esc(cats.join(' ou ') || 'Catégorie')}">${cats.length ? cats.map((category: string) => logo(category)).join('') : '—'}</span>${showCarPreference ? `<span class="pilot-car">${esc(registrationCarLabel(reg))}</span>` : ''}${reg.status === 'unavailable' ? '<span class="registration-status">Indisponible</span>' : ''}${reg.preferredPilot ? `<span class="pilot-preference">Souhaite rouler avec : <strong>${esc(reg.preferredPilot)}</strong></span>` : ''}${reg.comment ? `<span class="pilot-preference pilot-comment">« ${esc(reg.comment)} »</span>` : ''}${reg.streamTime ? `<span class="pilot-preference">📺 Stream ${esc(streamSpan(reg.streamTime, reg.streamEnd))}</span>` : ''}</div>${timeline}${reg.canEdit && !locked ? button('edit-registration', 'Modifier', `data-id="${reg.id}" data-departure="${departure.id}"`, 'edit-button ux-pilot-edit') : ''}</div>`;
}

function identityFields(
  stateDraft: Row,
  departure: Departure,
  manualOther: boolean,
  linkedOther: boolean,
  guestSelf: boolean,
  withPreferred = true
) {
  const fields = [];
  if (!stateDraft.id && stateDraft.forOther && state.user) {
    const options = state.participants.filter(participant => participant.id !== state.user?.id);
    const manualSelected = manualOther && !linkedOther;
    fields.push(
      `<label class="registration-identity-field"><span class="form-label">Pilote</span><select name="participant" data-departure="${departure.id}" required><option value="" disabled ${!linkedOther && !manualSelected ? 'selected' : ''}>Choisir un pilote</option>${options.map(participant => `<option value="${esc(participant.id)}" ${stateDraft.participantUserId === participant.id ? 'selected' : ''}>${esc(participant.name)}</option>`).join('')}<option value="__manual__" ${manualSelected ? 'selected' : ''}>Autre pilote</option></select></label>`
    );
  } else if (stateDraft.forOther && linkedOther)
    fields.push(
      `<div class="registration-identity-field registration-identity-readonly"><span class="form-label">Pilote</span><strong>${esc(stateDraft.name || 'Pilote Discord')}</strong></div>`
    );
  if (manualOther || guestSelf)
    fields.push(
      `<label class="registration-identity-field"><span class="form-label">${manualOther ? 'Pseudo de l’autre pilote' : 'Pseudo pilote'}</span><input name="pilotName" data-departure="${departure.id}" value="${esc(stateDraft.name)}" maxlength="32" required autocomplete="nickname"></label>`
    );
  if (withPreferred) fields.push(preferredPilotField(stateDraft, departure));
  if (!fields.length) return '';
  return `<div class="registration-identity-grid ${stateDraft.forOther ? 'is-other' : 'is-self'}">${fields.join('')}</div>`;
}

function registrationContext(event: RaceEvent, departure: Departure, stateDraft: Row) {
  const selected = departure.availability.find((reg: Registration) => reg.id === stateDraft.id);
  const same = departure.availability.filter(
    (reg: Registration) => stateDraft.participantId && reg.participantId === stateDraft.participantId
  );
  const assigned = (departure.crews || []).some((crew: Crew) =>
    crew.registrationIds.some((id: string) => same.some((reg: Registration) => reg.id === id))
  );
  const source = selected || same[0] || (!stateDraft.forOther ? ownRegistrations(departure)[0] : null);
  return {selected, same, assigned, source};
}

export function renderRegistrationForm(event: RaceEvent, departure: Departure, stateDraft = draftFor(departure)) {
  if (state.user && state.access === 'member' && !state.participantsLoaded) {
    void ensureParticipants()
      .then(() => {
        if (state.registrationOpen.has(departure.id)) rerenderRegistrationSection(event, departure);
      })
      .catch(() => {});
  }
  const duration = event.durationHours || 6;
  const {selected, same, assigned, source} = registrationContext(event, departure, stateDraft);
  const contextName = stateDraft.name || source?.name || (!stateDraft.forOther ? state.user?.name : '') || '';
  const otherMode = stateDraft.forOther;
  const linkedOther = stateDraft.forOther && !!(stateDraft.participantUserId || stateDraft.discordLinked);
  const manualOther = stateDraft.forOther && !linkedOther && !!stateDraft.manualOther;
  const guestSelf = !stateDraft.forOther && !state.user;
  const title = registrationTitle(event, departure, stateDraft);
  const banner = otherMode
    ? `<div class="registration-context-banner other"><span>${stateDraft.id ? 'INSCRIPTION GÉRÉE' : 'AUTRE PILOTE'}</span>${contextName ? `<strong>${esc(contextName)}</strong>` : ''}</div>`
    : contextName || state.user?.name
      ? `<div class="registration-context-banner self"><span>PILOTE</span><strong>${esc(contextName || state.user!.name)}</strong></div>`
      : '';
  return `<form class="form-section registration-form" data-kind="registration" data-departure="${departure.id}"><h3 class="form-title">${title}</h3>${banner}${identityFields(stateDraft, departure, manualOther, linkedOther, guestSelf)}<div class="registration-choices"><span class="form-label">Heures de présence (${durationLabel(eventMinutes(event))})</span><p class="availability-hint">Clique sur les créneaux où tu es disponible.</p>${renderAvailabilityTimeline({departure, duration, status: stateDraft.status, interactive: true, label: 'Heures de présence'})}<div class="special-availability">${button('availability', 'TOUTE LA COURSE', `data-departure="${departure.id}" data-value="whole" aria-pressed="${stateDraft.status === 'whole'}"`, `special-button whole ${stateDraft.status === 'whole' ? 'active' : ''}`)}</div></div>${stateDraft.status === 'unavailable' ? '' : `<div class="category-area"><span class="form-label">Catégorie</span><div class="categories">${event.categories.map((category: string) => button('category', `${logo(category)}<span>${esc(category)}</span>`, `data-departure="${departure.id}" data-value="${esc(category)}" ${(assigned && stateDraft.id && category !== stateDraft.category) || same.some((reg: Registration) => reg.id !== stateDraft.id && reg.category === category) ? 'disabled' : ''} aria-pressed="${stateDraft.category === category}"`, `category-button ${categories[category]?.css || ''} ${stateDraft.category === category ? 'active' : ''}`)).join('')}</div>${stateDraft.category ? carPreferenceChoices(stateDraft.category, stateDraft.cars, stateDraft.carAny) : ''}</div>`}<div class="save-row"><button type="submit" class="save-button">${stateDraft.id ? 'ENREGISTRER' : stateDraft.forOther ? 'INSCRIRE LE PILOTE' : 'S’INSCRIRE'}</button>${stateDraft.id ? button('delete-registration', stateDraft.forOther ? 'Supprimer l’inscription' : 'Me désinscrire', `data-id="${stateDraft.id}" data-departure="${departure.id}"`, 'danger-button') : ''}</div></form>`;
}

// Step-by-step version of the same form, used in the registration panel of a departure:
// 1 identity + category and its cars (Nathan 2026-12-21: the cars of the category show under it), 2 hours and the rest. Every field stays in the form (hidden steps
// are only hidden), so submitRegistration reads it exactly like the one-page form.
// Opened from the « Planning » page (plan-entry.mjs): the streamer's own window, the card on top, his stream with his hours.
const fromPlanning = (departure: Departure) => state.page === 'form' && state.planEntry?.departureId === departure.id;
export const REGISTRATION_STEPS = ['Catégories et voitures', 'Tes heures'];
export function registrationStep(stateDraft: Row, last = 2) {
  const step = Number(stateDraft.step) || (stateDraft.id ? last : 1);
  return Math.min(last, Math.max(1, step));
}
// "Je la fais tout seul": allowed everywhere; a warning when the race requires a driver change
// (always on LMU, iRacing races over 4 h unless the organizer decided otherwise).
function soloDriverNotice(event: RaceEvent, stateDraft: Row) {
  if (!stateDraft.soloDriver) return '';
  return driverChangeRequired(event)
    ? '<p class="solo-driver-warning" role="alert"><span aria-hidden="true">⚠</span> Attention : changement de pilote obligatoire sur cette course. Si tu la fais en solo, ta course ne comptera pas au classement.</p>'
    : '<p class="solo-driver-note">Tu rouleras seul toute la course, sans équipier.</p>';
}
// Why a 6 h race takes 6 h 30: the 30 min before the green flag (shared/duration.ts).
function finishNote(event: RaceEvent, departure: Departure) {
  if (departure.tbd || departure.hideClock || !Number(departure.startsAt)) return '';
  return `<p class="entry-finish">Fin vers ${esc(timeAt(raceFinishAt(departure.startsAt, eventMinutes(event))))}, essais et qualifs compris.</p>`;
}
function hoursSummary(event: RaceEvent, departure: Departure, status: string) {
  if (!status) return 'Absent toute la course';
  return absenceText(event, departure, {status} as Registration) || `Toute la course (${durationLabel(eventMinutes(event))})`;
}
// Solo race: draft.choices holds one {category,cars,carAny,skip} per round, all of them ticked to start with.
export function soloRounds(event: RaceEvent) {
  const rounds: Partial<Round>[] = event.rounds?.length
    ? event.rounds
    : [{circuit: event.circuit, durationMinutes: 0, categories: event.categories}];
  const list = rounds.map(round => ({
    ...round,
    categories: round.randomCategory ? [] : round.categories?.length ? round.categories : event.categories
  }));
  // No category offered (AMS2, ACE, or none ticked): a simple entry, unless there are several rounds (the pilot
  // picks the ones he does).
  return list.length < 2 && list.every(round => !round.categories?.length) ? [] : list;
}
function initSoloDraft(event: RaceEvent, departure: Departure, stateDraft: Row) {
  const rounds = soloRounds(event);
  stateDraft.solo = rounds.length;
  stateDraft.soloEvent = true;
  stateDraft.status = 'whole';
  stateDraft.gridfest = isGrindfest(event);
  if (!Array.isArray(stateDraft.choices) || stateDraft.choices.length !== rounds.length) {
    const mine = stateDraft.id ? (departure.availability || []).find((reg: Registration) => reg.id === stateDraft.id) : null;
    const saved = mine?.roundChoices?.length
      ? mine.roundChoices
      : mine
        ? [{category: mine.category, cars: mine.cars || [], carAny: mine.carAny}]
        : [];
    // A round with a single category has it chosen already.
    stateDraft.choices = rounds.map((round: Row, index: number) => {
      const kept = saved[index];
      if (kept && !kept.skip && round.categories.length) return {...kept, cars: [...(kept.cars || [])]};
      const category = !round.categories.length ? ANY_CATEGORY : round.categories.length === 1 ? round.categories[0] : '';
      return {category, cars: [], carAny: true, skip: !!kept?.skip && !stateDraft.gridfest};
    });
  }
  return rounds;
}
function soloChoiceLabel(choice: Row, round: Row) {
  if (round && !round.categories.length) return round.randomCategory ? 'Catégorie aléatoire' : '—';
  if (!choice?.category) return '—';
  if (choice.category === ANY_CATEGORY) return 'Peu importe';
  return `${logo(choice.category)} ${esc(choice.category)}`;
}
// The categories of a round, as buttons (« Peu importe » last).
function roundCategoryButtons(departure: Departure, choice: Row, round: Row, index: number) {
  return [...round.categories, ANY_CATEGORY]
    .map(category => {
      const any = category === ANY_CATEGORY,
        active = choice.category === category;
      const label = any
        ? `<span class="solo-any-logo" aria-hidden="true">✱</span><span class="registration-category-copy"><strong>Peu importe</strong></span>`
        : `${logo(category)}<span class="registration-category-copy"><strong>${esc(category)}</strong></span>`;
      return button(
        'solo-category',
        label,
        `data-departure="${departure.id}" data-round="${index}" data-value="${esc(category)}" aria-pressed="${active}"`,
        `category-button ${any ? '' : categories[category]?.css || ''} ${active ? 'active' : ''}`
      );
    })
    .join('');
}
// What is missing before entering a solo event, and the round it is about (none: the whole entry).
export function soloEntryGap(draft: Row): {message: string; round?: number} | null {
  if (!draft.soloEvent || draft.gridfest) return null;
  if (draft.forOther && !draft.id && !draft.participantUserId && !draft.manualOther) return {message: 'Choisis un pilote.'};
  const choices: Row[] = draft.choices || [];
  if (choices.length && choices.every(choice => choice.skip)) return {message: 'Choisis au moins une manche.'};
  const round = choices.findIndex(choice => !choice.skip && !choice.category);
  return round < 0 ? null : {message: 'Choisis une catégorie.', round};
}
// Entering a solo event on one screen (Nathan 2026-12-23): every round is ticked, its category under it, one button.
function renderSoloEntry(event: RaceEvent, departure: Departure, stateDraft: Row) {
  const rounds = initSoloDraft(event, departure, stateDraft),
    optional = optionalRounds(event);
  const linkedOther = stateDraft.forOther && !!(stateDraft.participantUserId || stateDraft.discordLinked),
    manualOther = stateDraft.forOther && !linkedOther && !!stateDraft.manualOther;
  const roundBox = (round: Row, index: number) => {
    const choice = stateDraft.choices[index],
      many = rounds.length > 1,
      circuit = esc(eventCircuitName(event, round.circuit));
    const title = `<span class="registration-round-title"><strong>${many ? `Manche ${index + 1} · ` : ''}${roundFlag(event, round.circuit)}${circuit}</strong>${round.durationMinutes ? `<small>${durationLabel(round.durationMinutes)}</small>` : ''}</span>`;
    const head = optional
      ? `<label class="registration-round-head">${title}<span class="registration-round-state">${choice.skip ? 'Je ne la fais pas' : 'Je la fais'}</span><span class="entry-switch"><input type="checkbox" role="switch" name="soloRound" data-departure="${departure.id}" data-round="${index}" aria-label="Manche ${index + 1} · ${circuit}" ${choice.skip ? '' : 'checked'}><i aria-hidden="true"></i></span></label>`
      : `<div class="registration-round-head">${title}</div>`;
    const body = choice.skip
      ? ''
      : roundHasChoice(round)
        ? `<div class="categories registration-category-list is-compact" role="group" aria-label="Catégorie">${roundCategoryButtons(departure, choice, round, index)}</div>`
        : `<p class="solo-single-category">${soloChoiceLabel(choice, round)}</p>`;
    return `<section class="registration-round${choice.skip ? ' is-off' : ''}" data-round-box="${index}">${head}${body}</section>`;
  };
  const {confirmed, waiting, capacity} = soloCounts(event, departure);
  const waitNotice =
    !stateDraft.id && capacity && confirmed >= capacity
      ? `<p class="solo-wait-notice">La course est complète : ${stateDraft.forOther ? 'ce pilote sera' : 'tu seras'} en liste d’attente (${waiting + 1}${waiting === 0 ? 'er' : 'e'}). En cas de désistement, la place revient automatiquement au premier en attente.</p>`
      : '';
  const remove = stateDraft.id
    ? `<div class="registration-danger-zone">${button('delete-registration', stateDraft.forOther ? 'Supprimer l’inscription' : 'Me désinscrire', `data-id="${stateDraft.id}" data-departure="${departure.id}"`, 'danger-button')}</div>`
    : '';
  return `<form class="form-section registration-form registration-stepper is-one-screen" data-kind="registration" data-departure="${departure.id}" data-step="1" data-last-step="1">
${communityLine(event, departure, stateDraft)}${identityFields(stateDraft, departure, manualOther, linkedOther, false, false)}${rounds.map(roundBox).join('')}${waitNotice}${remove}
<div class="registration-step-nav"><button type="submit" class="save-button registration-next">${stateDraft.id ? 'Enregistrer' : stateDraft.forOther ? 'Inscrire le pilote' : 'M’inscrire'}</button></div>
</form>`;
}
if (typeof document !== 'undefined')
  document.addEventListener('change', event => {
    const box = event.target;
    if (box?.name !== 'soloRound' || !box.dataset?.departure) return;
    const race = state.events.find(item => item.id === state.currentEventId),
      departure = race?.departures.find(item => item.id === box.dataset.departure),
      choice = state.drafts[box.dataset.departure]?.choices?.[Number(box.dataset.round)];
    if (!race || !departure || !choice) return;
    choice.skip = !box.checked;
    rerenderRegistrationSection(race, departure, `[name="soloRound"][data-round="${box.dataset.round}"]`);
  });
// A Gridfest keeps its steps: the pilot and his streamer first, a step per round, then the summary.
function renderGridfestStepper(event: RaceEvent, departure: Departure, stateDraft: Row) {
  const rounds = initSoloDraft(event, departure, stateDraft);
  stateDraft.choices.forEach((choice: Row) => {
    if (!choice.category) choice.category = ANY_CATEGORY;
  });
  const shown = rounds.map((_, index: number) => index);
  stateDraft.solo = shown.length;
  stateDraft.shownRounds = shown;
  // It always starts with pilot + streamer, even when the round has no category to choose.
  const total = Math.max(shown.length, 1) + 1;
  const first = !String(stateDraft.gameName || '').trim() || !stateDraft.streamerId ? 1 : stateDraft.id ? total : 1;
  const step = Math.min(Math.max(Number(stateDraft.step) || first, 1), total);
  const linkedOther = stateDraft.forOther && !!(stateDraft.participantUserId || stateDraft.discordLinked);
  const manualOther = stateDraft.forOther && !linkedOther && !!stateDraft.manualOther;
  const gameLabel = event.sim === 'lmu' ? 'Nom sur LMU' : 'Nom en jeu';
  const identity =
    identityFields(stateDraft, departure, manualOther, linkedOther, false, false) +
    `<div class="registration-identity-grid"><label class="registration-identity-field"><span class="form-label">${gameLabel} <small>(obligatoire)</small></span><input name="gridfestGameName" data-departure="${departure.id}" value="${esc(stateDraft.gameName || '')}" maxlength="64" required autocomplete="off" placeholder="Nom exact affiché dans le jeu"></label></div>${streamerChoice(event, departure, stateDraft)}<p class="registration-step-help">Une seule inscription pour ${(event.rounds || []).length > 1 ? 'toutes les manches' : 'la manche'}, avec le même streamer.</p>`;
  const stepName = (n: number) => (n === total ? 'Récapitulatif' : rounds.length > 1 ? `Manche ${shown[n - 1] + 1}` : 'Catégorie');
  const pane = (n: number, content: string) =>
    `<section class="registration-step" data-step="${n}" ${n === step ? '' : 'hidden'}>${content}</section>`;
  const roundPane = (index: number, position: number) => {
    const round = rounds[index],
      n = position + 1;
    const choice = stateDraft.choices[index];
    // A single category is already chosen: no question, straight to the cars.
    const single = round.categories.length === 1;
    const buttons = single ? '' : roundCategoryButtons(departure, choice, round, index);
    const heading =
      rounds.length > 1
        ? `<p class="solo-round-heading">Manche ${index + 1} · ${roundFlag(event, round.circuit)}${esc(eventCircuitName(event, round.circuit!))}${round.durationMinutes ? ` · ${round.durationMinutes} min` : ''}</p>`
        : '';
    // Random circuit and category: nothing to choose for this round.
    if (!round.categories.length)
      return pane(
        n,
        `${n === 1 ? communityLine(event, departure, stateDraft) + identity : ''}${heading}${round.randomCategory ? '<p class="registration-step-help">Circuit et catégorie aléatoires : rien à choisir pour cette manche.</p>' : ''}`
      );
    return pane(
      n,
      `${n === 1 ? communityLine(event, departure, stateDraft) + identity : ''}${heading}${single ? `<p class="solo-single-category">${logo(round.categories[0])}<strong>${esc(round.categories[0])}</strong></p>` : `<div class="category-area"><span class="form-label">Dans quelle catégorie ${stateDraft.forOther ? 'ce pilote veut-il' : 'veux-tu'} rouler ?</span><div class="categories registration-category-list">${buttons}</div></div>`}`
    );
  };
  const summaryRow = (n: number, label: string, value: unknown) =>
    `<button type="button" class="registration-summary-row" data-action="registration-step" data-departure="${departure.id}" data-step="${n}" data-edit="true"><span>${label}</span><strong>${value}</strong><em>Modifier</em></button>`;
  const pilot = stateDraft.name || (!stateDraft.forOther ? state.user?.name : '') || '';
  const streamer = streamersOf(event).find(item => item.id === stateDraft.streamerId);
  const gridSummary =
    summaryRow(1, gameLabel, esc(stateDraft.gameName || 'À compléter')) + summaryRow(1, 'Streamer', esc(streamer?.name || 'À choisir'));
  const summary = `<div class="registration-summary">${pilot ? `<div class="registration-summary-row is-static"><span>Pilote</span><strong>${esc(pilot)}</strong></div>` : ''}${gridSummary}${rounds
    .map((round, index) => {
      const label = rounds.length > 1 ? `Manche ${index + 1}` : 'Catégorie',
        value = soloChoiceLabel(stateDraft.choices[index], round);
      return summaryRow(index + 1, label, value);
    })
    .join(
      ''
    )}</div>${stateDraft.id ? `<div class="registration-danger-zone">${button('delete-registration', stateDraft.forOther ? 'Supprimer l’inscription' : 'Me désinscrire', `data-id="${stateDraft.id}" data-departure="${departure.id}"`, 'danger-button')}</div>` : ''}`;
  const next =
    step < total
      ? button(
          'registration-step',
          stateDraft.returnToSummary ? 'Revenir au récapitulatif' : 'Continuer',
          `data-departure="${departure.id}" data-step="${stateDraft.returnToSummary ? total : step + 1}"`,
          'primary-button registration-next'
        )
      : `<button type="submit" class="save-button registration-next">${stateDraft.id ? 'Enregistrer' : stateDraft.forOther ? 'Inscrire le pilote' : 'M’inscrire'}</button>`;
  return `<form class="form-section registration-form registration-stepper" data-kind="registration" data-departure="${departure.id}" data-step="${step}" data-last-step="${total}">
<div class="registration-progress" aria-hidden="true">${Array.from({length: total}, (_, index) => `<span class="${index < step ? 'done' : ''}"></span>`).join('')}</div>
<p class="registration-step-label">Étape ${step} sur ${total} · ${step === 1 ? 'Pilote et streamer' : stepName(step)}</p>
${shown.map(roundPane).join('')}
${!shown.length ? pane(1, communityLine(event, departure, stateDraft) + identity) : ''}
${pane(total, summary)}
<div class="registration-step-nav">${step > 1 ? button('registration-step', 'Retour', `data-departure="${departure.id}" data-step="${step - 1}"`, 'secondary-button registration-back') : ''}${next}</div>
</form>`;
}
// A new entry of one's own on a race with several starts: the same entry can be added to other starts.
export function otherStartsFor(event: RaceEvent, departure: Departure, stateDraft: Row) {
  if (stateDraft.id || stateDraft.forOther || stateDraft.locked || !stateDraft.category) return [];
  return (event.departures || [])
    .filter(
      (item: Row) =>
        item.id !== departure.id &&
        !item.tbd &&
        Number(item.startsAt) > Date.now() &&
        !(item.availability || []).some((reg: Registration) => reg.mine)
    )
    .sort((a: Row, b: Row) => Number(a.startsAt) - Number(b.startsAt));
}
const startLabel = (item: Row) =>
  `${weekdayLabel(item.startsAt)} ${String(item.time || '')
    .replace(/^0?(\d+):00$/, '$1h')
    .replace(':', 'h')}`;
// Two steps (Nathan 2026-12-24, no summary any more: it only repeated them): category and cars, then the hours with the
// other starts of the race under them.
export function lastRegistrationStep() {
  return 2;
}
// Rarely filled in: folded, unless there is something in it or the pilot opened it.
function moreFields(departure: Departure, stateDraft: Row) {
  const open = stateDraft.moreOpen ?? Boolean((stateDraft.preferredPilot && !stateDraft.soloDriver) || stateDraft.comment);
  return `<details class="registration-more" data-departure="${departure.id}"${open ? ' open' : ''}><summary>${stateDraft.soloDriver ? 'Commentaire' : 'Coéquipiers souhaités, commentaire'}</summary>${preferredPilotField(stateDraft, departure)}</details>`;
}
function otherStartsField(event: RaceEvent, departure: Departure, stateDraft: Row) {
  const starts = otherStartsFor(event, departure, stateDraft);
  if (!starts.length) return '';
  const chosen = new Set(stateDraft.copyDepartures || []);
  return `<fieldset class="registration-other-starts"><legend class="form-label">Ajouter d’autres horaires ?</legend><p class="registration-step-help">Mêmes catégories, mêmes voitures et même présence.</p><div class="registration-other-starts-list">${starts.map((item: Row) => `<label class="registration-other-start"><input type="checkbox" name="copyDeparture" value="${item.id}" data-departure="${departure.id}" ${chosen.has(item.id) ? 'checked' : ''}><span>${esc(startLabel(item))}</span></label>`).join('')}</div></fieldset>`;
}
// « Je streame ce départ » (Nathan 2026-11-02): an admin entering himself says he streams this start, from the start to
// the finish by default; the morning poster then pings @everyone, and the week shows 📺 with the community's link.
const paris = (at: number) =>
  new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).format(at);
// The community's streamer (« Nom du streamer » in Admin › Discord) too, admin or not.
export const canStream = (event: RaceEvent, stateDraft: Row) =>
  Boolean(state.user && (isAdmin() || state.mayStream) && !stateDraft.forOther && !isSolo(event));
export function defaultStream(event: RaceEvent, departure: Departure) {
  const start = Number(departure.startsAt);
  return Number.isFinite(start) ? {start: paris(start), end: paris(raceFinishAt(start, eventMinutes(event)))} : {start: '21:00', end: ''};
}
function streamField(event: RaceEvent, departure: Departure, stateDraft: Row) {
  if (!canStream(event, stateDraft)) return '';
  const on = Boolean(stateDraft.stream),
    times = stateDraft.stream || defaultStream(event, departure),
    url = streamUrl(state.communityStreamUrl);
  return `<div class="registration-stream" data-registration-stream data-departure="${departure.id}"><label class="registration-other-start"><input type="checkbox" name="registrationStream" data-departure="${departure.id}" ${on ? 'checked' : ''}><span>${streamIcon(url || '')}Je streame ce départ</span></label>
    <div data-registration-stream-times ${on ? '' : 'hidden'}><div class="solo-form-row">${timeInput('registrationStreamStart', 'Début du stream', times.start)}${timeInput('registrationStreamEnd', 'Fin du stream', times.end)}</div>
    <p class="registration-step-help stream-choice-link">${url ? `Lien : <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url.replace(/^https:\/\/(www\.)?/, ''))}</a>` : 'Aucun lien de stream réglé : ajoute-le dans Administration › Discord.'}</p></div></div>`;
}
export function checkEntryStream(event: RaceEvent, draft: Row) {
  if (draft.stream && entryStreamEndWrong(draft.stream.start, draft.stream.end, eventMinutes(event)))
    throw Error('La fin du stream doit être après son début.');
}
const clockValue = (box: HTMLElement, name: string) => {
  const clock = box.querySelector(`[name="${name}"]`)?.closest('[data-clock]');
  return clock ? `${clock.querySelector('[data-clock-hour]').value}:${clock.querySelector('[data-clock-minute]').value}` : '';
};
function syncStreamDraft(box: HTMLElement) {
  const draft = state.drafts[box.dataset.departure];
  if (!draft) return;
  const on = box.querySelector('[name="registrationStream"]').checked;
  box.querySelector('[data-registration-stream-times]').hidden = !on;
  draft.stream = on ? {start: clockValue(box, 'registrationStreamStart'), end: clockValue(box, 'registrationStreamEnd')} : null;
}
if (typeof document !== 'undefined')
  document.addEventListener('change', event => {
    const box = event.target!.closest?.('[data-registration-stream]');
    if (box) syncStreamDraft(box);
  });
export function renderSteppedRegistration(event: RaceEvent, departure: Departure, stateDraft = draftFor(departure)) {
  if (needsCommunityChoice(event, departure, stateDraft)) return renderCommunityStep(departure, stateDraft);
  if (isGrindfest(event)) return renderGridfestStepper(event, departure, stateDraft);
  if (isSolo(event)) return renderSoloEntry(event, departure, stateDraft);
  const last = lastRegistrationStep();
  const duration = event.durationHours || 6,
    step = registrationStep(stateDraft, last);
  const planning = fromPlanning(departure) && canStream(event, stateDraft),
    other = Boolean(stateDraft.forOther),
    steps = [REGISTRATION_STEPS[0], planning ? 'Stream et présence' : other ? 'Ses heures' : REGISTRATION_STEPS[1]];
  prepareEntries(departure, stateDraft, event);
  const prefill =
    !stateDraft.id && !stateDraft.forOther && stateDraft.profilePrefilled?.categories?.length ? stateDraft.profilePrefilled : null;
  const prefillSummary = prefill
    ? (prefill.categories as string[])
        .map(category => {
          const car = prefill.carsBy?.[category]?.[0];
          return car ? `${category} · ${carModelName(car)}` : category;
        })
        .join(', ')
    : '';
  const prefillNotice = prefillSummary
    ? `<p class="registration-profile-prefill" role="status">Pré-coché depuis ton profil (<strong>${esc(prefillSummary)}</strong>) · modifiable en un clic</p>`
    : '';
  const linkedOther = other && !!(stateDraft.participantUserId || stateDraft.discordLinked);
  const manualOther = other && !linkedOther && !!stateDraft.manualOther,
    guestSelf = !other && !state.user;
  const pane = (n: number, content: string) =>
    `<section class="registration-step" data-step="${n}" ${n === step ? '' : 'hidden'}>${content}</section>`;
  const chosen: string[] = stateDraft.categories,
    all = event.categories.every((category: string) => chosen.includes(category));
  const categoryButtons = event.categories
    .map((category: string) => {
      const active = chosen.includes(category),
        count = departure.availability.filter((reg: Registration) => reg.category === category && reg.status !== 'unavailable').length;
      return button(
        'category',
        `${logo(category)}<span class="registration-category-copy"><strong>${esc(category)}</strong><small>${count} inscrit${count > 1 ? 's' : ''}</small></span>`,
        `data-departure="${departure.id}" data-value="${esc(category)}" ${stateDraft.locked ? 'disabled' : ''} aria-pressed="${active}"`,
        `category-button ${categories[category]?.css || ''} ${active ? 'active' : ''}`
      );
    })
    .join('');
  const several = event.categories.length > 1 && !stateDraft.locked;
  const identity = identityFields(stateDraft, departure, manualOther, linkedOther, guestSelf, false);
  // « Continuer » on every step (Nathan 2026-12-21): a choice never moves on by itself, the pilot checks it first.
  const next =
    step < last
      ? button(
          'registration-step',
          'Continuer',
          `data-departure="${departure.id}" data-step="${step + 1}"`,
          'primary-button registration-next'
        )
      : `<button type="submit" class="save-button registration-next">${stateDraft.id ? 'Enregistrer' : other ? 'Inscrire le pilote' : 'M’inscrire'}</button>`;
  // Present all along, he touches the hours he will be away (Nathan 2026-12-22).
  const away = stateDraft.status !== 'whole',
    hours = hoursSummary(event, departure, stateDraft.status),
    solo = stateDraft.soloDriver ? '<span class="solo-driver-tag">en solo</span>' : '';
  const hint = other
    ? 'Ce pilote est noté présent toute la course. Touche les heures où il sera absent.'
    : 'Tu es noté présent toute la course. Touche les heures où tu seras absent.';
  const entered = (event.departures || []).some((item: Departure) => ownRegistrations(item).length);
  const allAway = stateDraft.status
    ? ''
    : `<p class="entry-all-away">${other ? 'Il ne sera pas là du tout ?' : 'Tu ne seras pas là du tout ?'} ${stateDraft.id ? button('delete-registration', other ? 'Supprimer l’inscription' : 'Me désinscrire', `data-id="${stateDraft.id}" data-departure="${departure.id}"`, 'link-button') : !other && !entered && state.user ? button('event-absence', 'Me noter absent', `data-id="${event.id}"`, 'link-button') : ''}</p>`;
  return `<form class="form-section registration-form registration-stepper is-race-entry" data-kind="registration" data-departure="${departure.id}" data-step="${step}" data-last-step="${last}">
<div class="registration-progress" aria-hidden="true">${steps.map((_, index) => `<span class="${index < step ? 'done' : ''}"></span>`).join('')}</div>
<p class="registration-step-label">Étape ${step} sur ${last} · ${step === 1 && identity ? 'Pilote et catégories' : steps[step - 1]}</p>
${communityLine(event, departure, stateDraft)}
${pane(1, `${identity}${prefillNotice}<div class="category-area"><div class="entry-categories-head"><span class="form-label">Dans quelles catégories ${other ? 'ce pilote veut-il' : 'veux-tu'} rouler ?</span>${several ? button('category', 'Toutes', `data-departure="${departure.id}" data-value="*" aria-pressed="${all}"`, `race-filter-chip${all ? ' active' : ''}`) : ''}</div><div class="categories registration-category-list is-compact">${categoryButtons}</div></div>${stateDraft.locked && stateDraft.id ? `<p class="registration-step-help">${other ? 'Ce pilote est' : 'Tu es'} dans un équipage : sa catégorie ne change pas.</p>` : ''}${entryCars(departure, stateDraft)}`)}
${pane(2, `${planning ? streamField(event, departure, stateDraft) : ''}<div class="registration-choices"><span class="form-label">${other ? 'Ses heures' : 'Tes heures'} (${durationLabel(eventMinutes(event))})</span><p class="availability-hint">${hint}</p>${renderAvailabilityTimeline({departure, duration, status: stateDraft.status, interactive: true, absence: true, finishAt: raceFinishAt(departure.startsAt, eventMinutes(event)), label: 'Heures de présence'})}${finishNote(event, departure)}<p class="entry-hours${away ? ' is-away' : ''}"><strong>${esc(hours)}</strong>${solo}${away ? button('availability', 'Présent toute la course', `data-departure="${departure.id}" data-value="whole"`, 'link-button') : ''}</p>${allAway}<div class="special-availability">${button('solo-driver', 'Je la fais tout seul', `data-departure="${departure.id}" aria-pressed="${!!stateDraft.soloDriver}"`, `special-button solo-driver ${stateDraft.soloDriver ? 'active' : ''}`)}</div>${soloDriverNotice(event, stateDraft)}</div>${planning ? '' : streamField(event, departure, stateDraft)}${otherStartsField(event, departure, stateDraft)}${moreFields(departure, stateDraft)}${stateDraft.id ? `<div class="registration-danger-zone">${button('delete-registration', other ? 'Supprimer l’inscription' : 'Me désinscrire', `data-id="${stateDraft.id}" data-departure="${departure.id}"`, 'danger-button')}</div>` : ''}`)}
<div class="registration-step-nav">${step > 1 ? button('registration-step', 'Retour', `data-departure="${departure.id}" data-step="${step - 1}"`, 'secondary-button registration-back') : ''}${next}</div>
</form>`;
}

function registrationTitle(event: RaceEvent, departure: Departure, stateDraft: Row) {
  const {source} = registrationContext(event, departure, stateDraft);
  const contextName = stateDraft.name || source?.name || (!stateDraft.forOther ? state.user?.name : '') || '';
  if (stateDraft.forOther) return stateDraft.id ? `Modifier l’inscription · ${esc(contextName || 'Pilote')}` : 'Inscrire un autre pilote';
  return stateDraft.id ? 'Modifier ton inscription' : 'Ton inscription';
}

export function renderRegistrationWorkspace(event: RaceEvent, departure: Departure) {
  const stateDraft = draftFor(departure);
  const planning = fromPlanning(departure);
  const last = lastRegistrationStep(),
    step = registrationStep(stateDraft, last);
  const helpTopic = isGrindfest(event) ? 'gridfest' : event.sim === 'acrally' ? 'rally' : isSolo(event) ? 'solo' : 'entry';
  const when = `${esc(event.name)} · ${esc(shortDateLabel(departure.startsAt))} · ${esc(timeLabel(departure.time))}`;
  return `<div class="registration-sheet" role="dialog" aria-modal="true" aria-labelledby="registration-title-${departure.id}"><div class="registration-workspace-head"><div class="registration-workspace-title"><h2 id="registration-title-${departure.id}" tabindex="-1">${registrationTitle(event, departure, stateDraft)}</h2><p>${when}</p></div><span class="registration-workspace-actions">${helpContext(helpTopic)}${button('close-registration', 'Fermer', `data-departure="${departure.id}" aria-label="Fermer l’inscription"`, 'secondary-button registration-close-button')}</span></div>${planning ? '<div class="plan-preview event-agenda tdz-agenda" data-plan-preview inert></div>' : ''}${renderSteppedRegistration(event, departure, stateDraft)}</div>`;
}

export function rerenderRegistrationSection(event: RaceEvent, departure: Departure, focusSelector = '', fallback = () => {}) {
  const section = document.getElementById('departure-' + departure.id)?.querySelector('.fold-registration');
  if (!section) {
    fallback();
    return;
  }
  const x = window.scrollX,
    y = window.scrollY;
  const timelineOffsets = [...section.querySelectorAll('.presence-timeline')].map(timeline => timeline.scrollLeft);
  section.innerHTML = renderRegistrationWorkspace(event, departure);
  const restoreTimelineOffsets = () =>
    section.querySelectorAll('.presence-timeline').forEach((timeline: HTMLElement, index: number) => {
      const offset = timelineOffsets[index];
      if (Number.isFinite(offset)) timeline.scrollLeft = offset;
    });
  restoreTimelineOffsets();
  if (focusSelector) section.querySelector(focusSelector)?.focus({preventScroll: true});
  restoreTimelineOffsets();
  window.scrollTo(x, y);
  notifyRender();
  requestAnimationFrame(restoreTimelineOffsets);
}

if (typeof document !== 'undefined')
  document.addEventListener(
    'toggle',
    event => {
      const box = event.target as HTMLDetailsElement,
        draft = box.matches?.('.registration-more') && state.drafts[box.dataset.departure!];
      if (draft && box.isConnected) draft.moreOpen = box.open;
    },
    true
  );
if (typeof document !== 'undefined')
  document.addEventListener(
    'change',
    event => {
      const field = event.target;
      if (field?.name === 'copyDeparture' && field.dataset?.departure) {
        const draft = state.drafts[field.dataset.departure];
        if (draft) draft.copyDepartures = [...field.form.querySelectorAll('[name="copyDeparture"]:checked')].map(input => input.value);
        return;
      }
      if (field?.name !== 'participant' || !field.dataset?.departure) return;
      const draft = state.drafts[field.dataset.departure];
      if (draft) draft.manualOther = field.value === '__manual__';
    },
    true
  );

// A new own entry made with another of the player's communities (official race).
const entryCommunity = (draft: Row) =>
  !draft.id && !draft.forOther && draft.communityId && draft.communityId !== state.community?.id ? {communityId: draft.communityId} : {};
export async function submitRegistration(form: HTMLFormElement, api: any) {
  const departureId = form.dataset.departure;
  const event = state.events.find(item => item.id === state.currentEventId)!;
  const departure = event.departures.find(item => item.id === departureId)!;
  const draft = draftFor(departure);
  if (draft.forOther && !draft.id && !draft.participantUserId && !draft.manualOther) throw Error('Choisis un pilote.');
  draft.name = form.elements.pilotName?.value.trim() || draft.name || (!draft.forOther ? state.user?.name?.slice(0, 32) : '');
  if (!draft.name) throw Error(draft.forOther ? 'Indique le pseudo du pilote.' : 'Ton compte Discord ne contient pas de nom utilisable.');
  if (draft.soloEvent) {
    // Solo race: one category / car choice per round.
    if (isGrindfest(event)) {
      draft.gameName = form.elements.gridfestGameName?.value.trim() || '';
      if (!draft.gameName) throw Error('Indique ton nom exact dans le jeu.');
      draft.streamerId = form.elements.registrationStreamer?.value || draft.streamerId;
      const rounds = soloRounds(event);
      draft.choices = rounds.map((round: Row, index: number) => ({
        category:
          form.elements[`grindfestCategory${index}`]?.value ||
          draft.choices[index]?.category ||
          (round.categories.length === 1 ? round.categories[0] : ANY_CATEGORY),
        cars: [],
        carAny: true
      }));
    }
    const gap = soloEntryGap(draft);
    if (gap) throw Error(gap.message);
    if (isGrindfest(event) && !draft.streamerId) throw Error('Choisis le streamer que tu représentes.');
    const payload = {
      name: draft.name,
      ...(isGrindfest(event) ? {gameName: draft.gameName} : {}),
      streamerId: draft.streamerId,
      choices: draft.choices.map((choice: Row) => (choice.skip ? {skip: true} : {category: choice.category, cars: [], carAny: true})),
      version: draft.version,
      participantId: draft.participantId,
      participantUserId: draft.participantUserId,
      forOther: !!draft.forOther,
      ...entryCommunity(draft)
    };
    const result = await api(
      draft.id ? `/api/registrations/${draft.id}` : `/api/races/${event.id}/departures/${departure.id}/registrations`,
      draft.id ? 'PATCH' : 'POST',
      payload
    );
    if (!draft.forOther) rememberName(draft.name);
    delete state.drafts[departureId];
    state.registrationOpen.delete(departureId);
    return result;
  }
  if (draft.categories) return submitEntries(form, api, event, departure, draft);
  if (!draft.status) throw Error('Choisis ta disponibilité.');
  if (draft.status !== 'unavailable' && !draft.category) throw Error('Choisis ta catégorie.');
  const only = lmp2Car(draft.category);
  draft.cars = only ? [only] : [...form.querySelectorAll('[name="carPreference"]:checked')].map(input => input.value);
  draft.carAny = !!form.elements.carAny?.checked;
  if (draft.status !== 'unavailable' && !draft.carAny && !draft.cars.length)
    throw Error('Choisis au moins une voiture, ou coche « Peu importe la voiture ».');
  const entry = form.elements.preferredPilotEntry;
  if (entry?.value.trim() && !addPreferred(entry)) throw Error('Coéquipiers souhaités : liste trop longue.');
  const payload: Row = {
    name: draft.name,
    status: draft.status,
    category: draft.category,
    cars: draft.cars,
    carAny: draft.carAny,
    preferredPilot: draft.soloDriver ? '' : draft.preferredPilot || '',
    comment: (draft.comment || '').trim(),
    soloDriver: !!draft.soloDriver,
    version: draft.version,
    participantId: draft.participantId,
    participantUserId: draft.participantUserId,
    forOther: !!draft.forOther,
    ...entryCommunity(draft)
  };
  const result = await api(
    draft.id ? `/api/registrations/${draft.id}` : `/api/races/${event.id}/departures/${departure.id}/registrations`,
    draft.id ? 'PATCH' : 'POST',
    payload
  );
  if (!draft.forOther) rememberName(draft.name);
  delete state.drafts[departureId];
  state.registrationOpen.delete(departureId);
  return result;
}
function rememberName(name: string) {
  state.pilotName = name;
  try {
    localStorage.setItem('em_pilot_name', name);
  } catch {}
}
// The step-by-step form: every category, on this start and the others ticked, saved at once (server/entries.ts): all of it or nothing.
async function submitEntries(form: HTMLFormElement, api: any, event: RaceEvent, departure: Departure, draft: Row) {
  if (!draft.categories.length) throw Error('Choisis au moins une catégorie.');
  if (!draft.status) throw Error('Choisis au moins une heure de présence.');
  const entry = form.elements.preferredPilotEntry;
  if (entry?.value.trim() && !addPreferred(entry)) throw Error('Coéquipiers souhaités : liste trop longue.');
  const streamed = canStream(event, draft);
  if (streamed) {
    const box = form.querySelector('[data-registration-stream]');
    if (box) syncStreamDraft(box);
    checkEntryStream(event, draft);
  }
  const base = {
    status: draft.status,
    preferredPilot: draft.soloDriver ? '' : draft.preferredPilot || '',
    comment: (draft.comment || '').trim(),
    soloDriver: !!draft.soloDriver
  };
  const one = (category: string) => {
    const cars = carsOf(draft, category);
    return {...base, category, cars, carAny: !cars.length};
  };
  // The stream is said once, on the first category of this start; the other starts ticked are entered without it.
  const items: Row[] = draft.categories.map((category: string, index: number) => {
    const saved = draft.entries.find((item: Row) => item.category === category);
    return {
      ...one(category),
      departureId: departure.id,
      ...(saved ? {id: saved.id, version: saved.version} : {}),
      ...(streamed ? {stream: index ? null : draft.stream || null} : {})
    };
  });
  const copies = new Set([...form.querySelectorAll('[name="copyDeparture"]:checked')].map(input => input.value));
  const others = otherStartsFor(event, departure, draft).filter((item: Row) => copies.has(item.id));
  for (const other of others) for (const category of draft.categories) items.push({...one(category), departureId: other.id});
  const remove = draft.entries
    .filter((item: Row) => !draft.categories.includes(item.category))
    .map(({id, version}: Row) => ({id, version}));
  const result = await api(`/api/races/${event.id}/entries`, 'PUT', {
    name: draft.name,
    items,
    remove,
    participantId: draft.participantId,
    participantUserId: draft.participantUserId,
    forOther: !!draft.forOther,
    ...entryCommunity(draft)
  });
  if (!draft.forOther) rememberName(draft.name);
  delete state.drafts[departure.id];
  state.registrationOpen.delete(departure.id);
  return {id: result.ids[0], ...(others.length ? {notice: `Inscription enregistrée sur ${others.length + 1} départs.`} : {})};
}
