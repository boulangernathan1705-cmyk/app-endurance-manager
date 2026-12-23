// Creating an event, at once (POST /api/events) or when the planning publishes it (server/planning.ts): same checks,
// same row.
import type {Community, Env, Form, Row} from './types.ts';
import {administrators, fail, now, validateEvent} from './core.ts';
import {communityUrl, soloRacesEnabled} from './community.ts';
import {isDevelopment} from './dev-environment.ts';
import {OFFICIAL} from './api-shared.ts';
import {notify} from './notifications.ts';
import {officialMatch} from './official-match.ts';
import {dropEmptyCommonStart} from './event-departures.ts';
import {grindfestEnabled, isGrindfest} from '../shared/grindfest.ts';
import {tdzOnly} from '../shared/catalog.ts';
import {STREAM_SIM} from '../shared/stream.ts';

// « EVENT SOLO » (every community but the TDZ): no type, no SAFE access.
export const plainSoloInput = (env: Env, community: Community, input: Form) => {
  if (input?.format !== 'solo' || tdzOnly(community, isDevelopment(env))) return input;
  const details = input.details && typeof input.details === 'object' ? {...input.details} : {};
  delete details.type;
  return {...input, access: 'open', details};
};

// The event as it will be saved, or the reason it cannot be.
export function checkNewEvent(env: Env, community: Community, raw: Form, {manager = false} = {}) {
  const input = plainSoloInput(env, community, raw);
  if (input.format === 'solo' && !soloRacesEnabled(env, community)) fail(400, 'Les événements ne sont pas activés sur ce site.');
  const data = validateEvent(input);
  if (isGrindfest(data) && (!grindfestEnabled(community, isDevelopment(env)) || input.official === true))
    fail(403, 'Gridfest est réservé aux TDZ et doit être activé dans les modules.');
  // « Course officielle (toutes les communautés) »: the platform managers only.
  if (input.official === true && !manager) fail(403, 'Seuls les gestionnaires de la plateforme créent des courses officielles.');
  if (input.official === true && data.sim === STREAM_SIM) fail(400, 'Un stream reste dans sa communauté.');
  return {data, owner: input.official === true ? OFFICIAL : community.id};
}

const COLUMNS = [
  'id',
  'name',
  'duration_hours',
  'duration_minutes',
  'event_type',
  'circuit',
  'schedule_pending',
  'driver_change_required',
  'format',
  'access',
  'capacity',
  'rounds',
  'categories',
  'departures',
  'created_by',
  'created_at',
  'community_id',
  'sim',
  'details'
];
interface NewEvent {
  eventId: string;
  data: ReturnType<typeof validateEvent>;
  owner: string;
  userId: string;
}
async function eventRow(env: Env, {eventId, data, owner, userId}: NewEvent) {
  await dropEmptyCommonStart(env, null, data);
  return [
    eventId,
    data.name,
    data.durationHours,
    data.durationMinutes,
    data.eventType,
    data.circuit,
    data.schedulePending ? 1 : 0,
    data.driverChangeRequired == null ? null : data.driverChangeRequired ? 1 : 0,
    data.format,
    data.access,
    data.capacity,
    JSON.stringify(data.rounds),
    JSON.stringify(data.categories),
    JSON.stringify(data.departures),
    userId,
    now(),
    owner,
    data.sim,
    JSON.stringify(data.details)
  ].map(value => value ?? null);
}
export const insertEvent = async (env: Env, event: NewEvent) =>
  env.DB.prepare(`INSERT INTO events(${COLUMNS.join(',')}) VALUES(${COLUMNS.map(() => '?').join(',')})`).bind(
    ...(await eventRow(env, event))
  );
// The prepared events [{id, version}] still stand as they were read: changed or published meanwhile, nothing is written.
export const DRAFTS_STAND = `(SELECT COUNT(*) FROM json_each(?) j JOIN event_drafts d ON d.id=json_extract(j.value,'$.id') AND d.version=json_extract(j.value,'$.version'))=?`;
// Statements for one transaction, all or none: 20 events each, as one parameter has a size limit.
export async function insertPrepared(env: Env, events: NewEvent[], drafts: Row[]) {
  const rows: unknown[][] = [];
  for (const event of events) rows.push(await eventRow(env, event));
  const sql = `INSERT INTO events(${COLUMNS.join(',')}) SELECT ${COLUMNS.map((_, index) => `json_extract(value,'$[${index}]')`).join(',')} FROM json_each(?) WHERE ${DRAFTS_STAND}`;
  return Array.from({length: Math.ceil(rows.length / 20)}, (_, index) =>
    env.DB.prepare(sql).bind(JSON.stringify(rows.slice(index * 20, index * 20 + 20)), JSON.stringify(drafts), drafts.length)
  );
}

// A community made a race that looks like an official one: the platform managers get it in their bell, on any address.
export async function tellManagersOfficialLookalike(env: Env, community: Community, eventId: string, by: string | undefined) {
  const row = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first();
  const match = await officialMatch(env, row);
  if (!match || !row) return;
  const managers = administrators(env).map(user_id => ({user_id, community_id: community.id}));
  await notify(env, managers, 'official_lookalike', row, {
    skip: [by],
    official: match.name,
    by: community.shortName || community.name,
    site: {url: communityUrl(env, community), shortName: community.shortName || community.name}
  });
}
