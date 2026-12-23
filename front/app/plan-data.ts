// The planning's events « Pas publié » (server/planning.ts), shaped as the calendar's events, and where every
// creation form sends what it holds.
import type {Departure, RaceEvent, Row} from '../types.ts';
import {activeGame, api, load, state} from './core.ts';
import {gameForEvent} from '../../shared/catalog.ts';

const shape = ({id, event, ...draft}: Row) => {
  const game = event.format === 'endurance' ? gameForEvent(event) : activeGame;
  return {
    ...event,
    id,
    official: draft.official,
    draft,
    ...(game && game !== activeGame ? {otherGame: game} : {}),
    departures: (event.departures || []).map((departure: Departure) => ({...departure, availability: [], crews: []}))
  };
};
export async function loadPlanning() {
  const {drafts, models, streamers = [], published} = await api('/api/planning');
  state.planning = {...state.planning, drafts: drafts.map(shape), models, streamers};
  // Their time had come: they are now among the races.
  if (published) await load({background: true});
}
export const drafts = () => state.planning?.drafts || [];
export const draftById = (id: string) => drafts().find((event: RaceEvent) => event.id === id);
// « Déjà rempli comme ton dernier SAFE LMU »: the last one prepared, else the last one published, one's own first. From
// someone else's only the format is taken: never his hours, his link nor his logo.
export function lastLike(type: string, sim: string) {
  const prepared = drafts()
    .filter(
      (event: Row) =>
        event.format === 'solo' &&
        event.sim === sim &&
        (sim !== 'stream' || event.draft.mine) &&
        (event.details?.type || '') === type &&
        !event.details?.join &&
        event.rounds?.length
    )
    .sort((a: Row, b: Row) => b.draft.mine - a.draft.mine || b.departures[0].startsAt - a.departures[0].startsAt)[0];
  const model = (state.planning?.models || []).find((item: Row) => item.type === type && item.sim === sim) || null;
  if (!prepared || (!prepared.draft.mine && model?.mine)) return model;
  const {password, note, description, streamUrl, streamerName, ...details} = prepared.details || {},
    {mine} = prepared.draft;
  if (!mine) {
    delete details.streamTime;
    delete details.streamEnd;
  }
  return {
    type,
    sim,
    name: prepared.name,
    access: prepared.access,
    time: prepared.departures[0].time,
    rounds: prepared.rounds.map(({capacity, ...round}: Row) => round),
    details,
    mine
  };
}

// The identifier an addition is sent with: the same one when the same event is sent again after a lost answer.
let sending = {body: '', id: ''};
// A published race changes at once; everything else goes to the planning, « Pas publié ».
export async function saveEvent(data: Row, edited: string | (() => string), streamerId?: string) {
  const editing = state.editingEvent;
  if (editing && !editing.draft) {
    const result = await api(`/api/races/${editing.id}`, 'PATCH', {...data, version: editing.version});
    state.currentEventId = editing.id;
    state.page = 'event';
    await (await import('./refresh.ts')).refreshAfterSave(edited, result.id);
    return;
  }
  const event = {event: data, ...(streamerId ? {streamerId} : {})};
  let unplanned = false;
  if (editing) ({unplanned = false} = await api(`/api/planning/${editing.id}`, 'PATCH', {...event, version: editing.draft.version}));
  else {
    const body = JSON.stringify(event);
    if (sending.body !== body) sending = {body, id: crypto.randomUUID()};
    await api('/api/planning', 'POST', {...event, id: sending.id});
    sending = {body: '', id: ''};
  }
  state.editingEvent = null;
  const {openPlanning} = await import('./plan-page.ts');
  await openPlanning({
    date: data.departures[0].date,
    message: unplanned ? 'Publication annulée : l’event commence avant la date prévue. Choisis-en une autre.' : ''
  });
}
