// The streamer enters a race of the day without leaving the planning (Nathan 2026-12-22): his own window over the
// month, « Je streame ce départ » already ticked, the race's card on top as the calendar will show it. Saved or closed,
// he is back on that day of the planning. The form itself is the one of the race page (registration.mjs).
import {app, state, entryCommunities, ensureParticipants, notifyRender} from './core.ts';
import {canStream, defaultStream, draftFor, renderRegistrationWorkspace} from './registration.ts';
import {parisDate, showPlanningDay} from './plan-page.ts';
import {raceCard} from './plan-preview.ts';

export async function openPlanEntry(eventId: string, departureId: string) {
  const event = state.events.find(item => item.id === eventId),
    departure = event?.departures?.find(item => item.id === departureId);
  if (!event || !departure || departure.startsAt <= Date.now()) throw Error('Cette endurance n’est plus disponible.');
  await ensureParticipants().catch(() => []);
  const date = parisDate(departure.startsAt);
  showPlanningDay(date);
  state.page = 'form';
  state.currentEventId = event.id;
  state.selectedDepartureId = departure.id;
  state.pendingCrewJoin = null;
  state.planEntry = {departureId: departure.id, date};
  // Always his own entry: a form left open for another pilot is dropped, as « M'inscrire » does.
  delete state.drafts[departure.id];
  const draft = draftFor(departure);
  if (canStream(event, draft)) draft.stream ||= defaultStream(event, departure);
  state.registrationOpen.add(departure.id);
  const host = document.createElement('div');
  host.id = `departure-${departure.id}`;
  host.innerHTML = `<section class="fold-section fold-registration">${renderRegistrationWorkspace(event, departure)}</section>`;
  app.append(host);
  notifyRender();
  requestAnimationFrame(() => {
    if (!host.contains(document.activeElement)) host.querySelector('h2[tabindex]')?.focus({preventScroll: true});
  });
}
// The race that day, with what he is filling in.
function drawCard() {
  const box = state.planEntry && app.querySelector('.fold-registration [data-plan-preview]');
  if (!box) return;
  const {departureId, date} = state.planEntry,
    event = state.events.find(item => item.id === state.currentEventId),
    draft = state.drafts[departureId];
  if (!event || !draft) return;
  const mine: any = {
    id: draft.id || 'preview',
    mine: true,
    name: draft.name,
    status: draft.status || 'whole',
    category: draft.category,
    cars: draft.cars || [],
    carAny: draft.carAny,
    streamTime: draft.stream?.start || '',
    streamEnd: draft.stream?.end || '',
    community: entryCommunities().find(item => item.id === draft.communityId)
  };
  const departures = event.departures
    .filter(start => start.startsAt && parisDate(start.startsAt) === date)
    .map(start =>
      start.id === departureId ? {...start, availability: [...(start.availability || []).filter(reg => reg.id !== draft.id), mine]} : start
    );
  box.innerHTML = raceCard({...event, departures});
}
document.addEventListener('endurance:render', drawCard);
// After the form's own listeners have kept what was just chosen.
document.addEventListener('change', () => setTimeout(drawCard));
