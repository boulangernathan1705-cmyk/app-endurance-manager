import type {Crew, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {state, esc, button, api, pickableSlots, communityTag} from './core.ts';
import {shortDateLabel, timeLabel as clockLabel} from '../dates.ts';
import {byPilot} from './pilot-card.ts';
import {confirmDialog} from './confirm-dialog.ts';

export const SOLO_BADGE = '<span class="solo-driver-badge" data-tip="Fait la course seul, sans équipier.">SOLO</span>';
export const originInfo = (reg: Registration) =>
  reg.addedByName
    ? `<span class="registration-origin-info" data-tip="Inscription ajoutée par ${esc(reg.addedByName)}" aria-label="Inscription ajoutée par ${esc(reg.addedByName)}">ⓘ</span>`
    : '';

// Once a start has begun, crews are frozen by the server: they stay visible without any action.
export const startHasBegun = (departure: Departure) => Number(departure.startsAt) <= Date.now();
const categoryMode = (event: RaceEvent) =>
  state.categoryEntry === true &&
  event?.format !== 'solo' &&
  (event?.departures || []).filter((d: Row) => !d.tbd && Number(d.startsAt) > Date.now()).length > 1;
// "Choisir notre départ": select of the official slots, for a crew (or a pilot without crew) of the common start.
export function slotPicker(event: RaceEvent, departure: Departure, {kind, id, version, label}: Row) {
  const slots =
    kind === 'crew' && !departure.tbd
      ? (event.departures || []).filter((d: Row) => d.id !== departure.id && !d.tbd && Number(d.startsAt) > Date.now())
      : pickableSlots(event, departure);
  if (!slots.length) return '';
  return `<label class="slot-picker"><span>${esc(label)}</span><select data-slot-picker data-kind="${kind}" data-id="${id}" data-version="${version}" data-departure="${departure.id}"><option value="">Choisir…</option>${slots.map(slot => `<option value="${slot.id}">${esc(shortDateLabel(slot.startsAt))} · ${esc(clockLabel(slot.time))}</option>`).join('')}</select></label>`;
}
// Where the viewer stands towards a crew: he is in it, he can join it with an entry he already has, or by entering.
export function crewPlace(event: RaceEvent, departure: Departure, crew: Crew) {
  const present = (departure.availability || []).filter((reg: Registration) => reg.status !== 'unavailable'),
    crews = departure.crews || [];
  const assigned = new Set(crews.flatMap(item => item.registrationIds || []));
  const regs = (crew.registrationIds || []).map(id => departure.availability.find(reg => reg.id === id)).filter(reg => reg !== undefined);
  const sameCommunity = (reg: Registration) => (reg.community?.id || '') === (crew.community?.id || '');
  const mine = present.filter((reg: Registration) => reg.mine),
    own = regs.find((reg: Registration) => reg.mine) || null,
    elsewhere = mine.some(reg => sameCommunity(reg) && assigned.has(reg.id) && !regs.includes(reg));
  // Official race: entered with another community, the player never joins this crew (no mixed crews).
  const otherCommunity = Boolean(event.official) && mine.length > 0 && !mine.some(sameCommunity);
  const free = Boolean(
    state.user &&
    !startHasBegun(departure) &&
    !event.officialScheduleStatus &&
    !own &&
    !elsewhere &&
    !otherCommunity &&
    !crew.gameEntered &&
    !crew.gameReview &&
    // « Inscription par catégorie »: the TM places the pilots, they don't join by themselves.
    (crew.selfJoinAllowed ?? (!categoryMode(event) || crew.canManage))
  );
  const entry = free
    ? mine.find((reg: Registration) => !assigned.has(reg.id) && reg.category === crew.category && sameCommunity(reg)) || null
    : null;
  return {regs, own, free, entry};
}
export const joinButton = (departure: Departure, crew: Crew, entry: Registration | null) =>
  button(
    'join-crew',
    'Rejoindre',
    `data-id="${crew.id}" data-departure="${departure.id}" data-registration="${entry?.id || ''}" data-version="${crew.version}" aria-label="Rejoindre l’équipage ${esc(crew.name)}"`,
    'secondary-button crew-join-button'
  );

// A pilot entered in several categories on a start shows once, with all of them (his widest hours first).
export function groupByPilot(list: Row[], event: RaceEvent) {
  return byPilot(list as Registration[]).map((regs): Row => {
    if (regs.length === 1) return regs[0];
    const main = regs.find((reg: Registration) => reg.status === 'whole') || regs[0];
    const cars = [...new Set(regs.flatMap((reg: Registration) => (reg.carAny ? [] : reg.cars || [])))];
    return {
      ...main,
      groupCategories: event.categories.filter((category: string) => regs.some((reg: Registration) => reg.category === category)),
      cars,
      carAny: !cars.length
    };
  });
}

// Moves a crew (or a pilot without crew) from the common start to the chosen official slot.
export async function pickSlot(select: any) {
  if (!select.value) return false;
  const path = select.dataset.kind === 'crew' ? `/api/crews/${select.dataset.id}` : `/api/registrations/${select.dataset.id}/departure`;
  if (
    select.dataset.kind === 'crew' &&
    !(await confirmDialog(
      'Déplacer cet équipage ?',
      'Tous ses pilotes seront déplacés et leurs disponibilités vérifiées sur le nouveau départ.',
      'Déplacer',
      {danger: false}
    ))
  ) {
    select.value = '';
    return false;
  }
  await api(path, 'PATCH', {departureId: select.value, version: Number(select.dataset.version)});
  if (select.dataset.kind === 'crew') {
    state.selectedDepartureId = select.value;
    state.eventLinkFocus = {departureId: select.value, crewId: select.dataset.id};
    state.planningDay = null;
    state.planningWindow = null;
  }
  return true;
}
// « Inscrit dans LMU » on or off (one click: it can be taken back).
export const entryChangeMessage = (entered: boolean) => (entered ? 'Inscription confirmée dans EM.' : 'Inscription retirée.');
export async function allowEntryChange(crew: Crew) {
  if (crew.registrationIds.length !== 1) return crew.registrationIds.length >= 2;
  return confirmDialog(
    'Un seul pilote dans cet équipage',
    `As-tu bien inscrit « ${crew.name} » dans le jeu avec un seul pilote ? Cette confirmation préviendra le pilote.`,
    'Confirmer à un pilote',
    {danger: false}
  );
}
export interface CrewEntryChange {
  gameEntered: boolean;
  gameReview: boolean;
  version: number;
  undoToken?: string | null;
}
export async function changeCrewEntry(crew: Crew, entered: boolean, undoToken?: string): Promise<CrewEntryChange> {
  return api(`/api/crews/${crew.id}`, 'PATCH', {
    gameEntered: entered,
    version: crew.version,
    ...(undoToken ? {undoToken} : entered && crew.registrationIds.length === 1 ? {singlePilotConfirmed: true} : {})
  });
}
export async function toggleCrewEntered(crew: Crew): Promise<CrewEntryChange> {
  return changeCrewEntry(crew, !crew.gameEntered);
}
export const undoEntryMessage = (result: CrewEntryChange) =>
  result.gameReview ? 'Inscription à vérifier.' : entryChangeMessage(result.gameEntered);
