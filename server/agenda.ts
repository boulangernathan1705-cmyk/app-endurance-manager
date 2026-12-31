// « Synchroniser mon agenda » (Nathan 2026-12-24): the races of a pilot, read by the calendar of his phone or computer at an
// address of his own (iCalendar, RFC 5545). One way only, from the site to his calendar, and nobody else's name in it.
import type {Env, Row} from './types.ts';
import {fail, hash, json, now, origin, rateLimit, token} from './core.ts';
import {membershipsPermissions} from './access.ts';
import {CIRCUITS} from '../shared/catalog.ts';
import {eventMinutes, raceFinishAt} from '../shared/duration.ts';
import {racePath} from '../shared/race-link.ts';
import {addDays, parisDayKey} from '../shared/start-times.ts';

// Past races stay this long in the calendar; a removed address answers « nothing left » this long.
const PAST_DAYS = 60;
const REMOVED_DAYS = 90;
const DAY = 86400;
const FEED = /^\/api\/agenda\/([a-f0-9]{64})\.ics$/;

const escaped = (value: unknown) =>
  String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([;,])/g, '\\$1');
// 75 bytes at most per line, the next ones start with a space; a character is never cut.
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  let folded = '',
    size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      folded += '\r\n ';
      size = 1;
    }
    folded += char;
    size += bytes;
  }
  return folded;
}
const stamp = (milliseconds: number) =>
  new Date(milliseconds)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

export interface AgendaRace {
  event: Row & {id: string};
  departure: Row;
  crew?: string;
  car?: string;
}
function raceLines({event, departure, crew, car}: AgendaRace, site: string, at: number): string[] {
  const startsAt = Number(departure.startsAt),
    minutes = eventMinutes({durationMinutes: event.duration_minutes, durationHours: event.duration_hours} as Row),
    endsAt = event.format === 'solo' ? startsAt + minutes * 60000 : raceFinishAt(startsAt, minutes);
  const waiting = Boolean(event.schedule_pending) || departure.tbd === true || event.official_schedule_status === 'postponed';
  const day = parisDayKey(startsAt),
    compact = (date: string) => date.replaceAll('-', '');
  const circuit = CIRCUITS.find(item => item.id === event.circuit);
  const url = site + racePath(event);
  const about = [
    waiting ? 'Horaire à confirmer' : '',
    crew ? `Équipage : ${crew}` : '',
    car ? `Voiture : ${car}` : '',
    `Voir la course : ${url}`
  ];
  return [
    'BEGIN:VEVENT',
    `UID:${event.id}-${departure.id}@endurance-manager.app`,
    `DTSTAMP:${stamp(at)}`,
    // An hour still to come: the whole day, never a false hour.
    ...(waiting
      ? [`DTSTART;VALUE=DATE:${compact(day)}`, `DTEND;VALUE=DATE:${compact(addDays(day, 1))}`]
      : [`DTSTART:${stamp(startsAt)}`, `DTEND:${stamp(endsAt)}`]),
    `SUMMARY:${escaped(event.name)}`,
    ...(circuit && !circuit.random && !circuit.id.endsWith('-tbd') ? [`LOCATION:${escaped(circuit.name)}`] : []),
    `DESCRIPTION:${escaped(about.filter(Boolean).join('\n'))}`,
    `URL:${url}`,
    ...(event.official_schedule_status === 'cancelled' ? ['STATUS:CANCELLED'] : []),
    'END:VEVENT'
  ];
}
export function agendaText(races: AgendaRace[], site: string, at: number): string {
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Endurance Manager//Mes courses//FR',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Endurance Manager',
      'X-WR-TIMEZONE:Europe/Paris',
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
      'X-PUBLISHED-TTL:PT1H',
      ...races.flatMap(race => raceLines(race, site, at)),
      'END:VCALENDAR'
    ]
      .map(foldLine)
      .join('\r\n') + '\r\n'
  );
}

// His entries in the communities that still let him in, « Absent » aside; a race entered twice is written once.
async function racesOf(env: Env, userId: string, at: number): Promise<AgendaRace[]> {
  const communities = [...(await membershipsPermissions(env, userId)).keys()];
  if (!communities.length) return [];
  const rows = ((
    await env.DB.prepare(
      `SELECT e.id,e.name,e.sim,e.circuit,e.format,e.departures,e.duration_minutes,e.duration_hours,e.schedule_pending,
        e.official_schedule_status,r.departure_id,c.name AS crew_name,c.car AS crew_car
      FROM participants p JOIN registrations r ON r.participant_id=p.id JOIN events e ON e.id=r.event_id
        LEFT JOIN crew_members cm ON cm.registration_id=r.id LEFT JOIN crews c ON c.id=cm.crew_id
      WHERE p.user_id=? AND r.status<>'unavailable' AND e.last_start>? AND r.community_id IN (SELECT value FROM json_each(?))
      ORDER BY e.last_start,e.id LIMIT 500`
    )
      .bind(userId, at - PAST_DAYS * DAY * 1000, JSON.stringify(communities))
      .all()
  ).results || []) as (Row & {id: string})[];
  const races = new Map<string, AgendaRace>();
  for (const row of rows) {
    const departure = JSON.parse(row.departures || '[]').find((item: Row) => item.id === row.departure_id);
    if (!Number.isFinite(Number(departure?.startsAt)) || !departure?.startsAt) continue;
    const key = `${row.id}:${departure.id}`;
    if (races.has(key) && !row.crew_name) continue;
    races.set(key, {event: row, departure, crew: row.crew_name, car: row.crew_car});
  }
  return [...races.values()];
}

// Read by Google, Apple… : no session, the address itself is the key.
export async function agendaFeed(path: string, method: string, env: Env, request?: Request): Promise<Response | null> {
  const key = FEED.exec(path)?.[1];
  if (!key || !['GET', 'HEAD'].includes(method)) return null;
  if (request) await rateLimit(request, env, 'agenda', 60);
  const keyHash = await hash(key);
  const link = await env.DB.prepare(
    'SELECT token,user_id,read_at,removed_at,token_hash FROM agenda_links WHERE token_hash=? OR token=? LIMIT 1'
  )
    .bind(keyHash, key)
    .first();
  if (!link) fail(404, 'Agenda introuvable.');
  const time = now();
  if (!link.token_hash) await env.DB.prepare('UPDATE agenda_links SET token_hash=? WHERE token=?').bind(keyHash, link.token).run();
  if (!link.removed_at && Number(link.read_at || 0) < time - DAY)
    await env.DB.prepare('UPDATE agenda_links SET read_at=? WHERE token=?').bind(time, link.token).run();
  const site = origin(env);
  const races = link.removed_at ? [] : await racesOf(env, link.user_id, time * 1000);
  // ETag built without the volatile DTSTAMP so Apple/Google Calendar get 304 when no race changed.
  const tag = `W/"a-${(await hash(agendaText(races, site, 0))).slice(0, 16)}"`;
  if (request?.headers.get('If-None-Match') === tag)
    return new Response(null, {status: 304, headers: {ETag: tag, 'Cache-Control': 'private, no-store'}});
  return new Response(agendaText(races, site, time * 1000), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="endurance-manager.ics"',
      ETag: tag,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

// The pilot's own window: his address (made the first time), and « Supprimer la synchro ».
export async function agendaApi(path: string, method: string, env: Env, userId?: string): Promise<Response | null> {
  if (path !== '/api/me/agenda' || !['POST', 'DELETE'].includes(method)) return null;
  if (!userId) fail(401, 'Connecte-toi avec Discord.');
  if (method === 'DELETE') {
    await env.DB.prepare('UPDATE agenda_links SET removed_at=? WHERE user_id=? AND removed_at IS NULL').bind(now(), userId).run();
    return json({ok: true});
  }
  const fresh = token();
  await env.DB.prepare('INSERT OR IGNORE INTO agenda_links(token,token_hash,user_id,created_at) VALUES(?,?,?,?)')
    .bind(fresh, await hash(fresh), userId, now())
    .run();
  const link = await env.DB.prepare('SELECT token,read_at FROM agenda_links WHERE user_id=? AND removed_at IS NULL').bind(userId).first();
  return json({url: `${origin(env)}/api/agenda/${link!.token}.ics`, active: Boolean(link!.read_at)});
}

export const purgeAgendaLinks = (env: Env) =>
  env.DB.prepare('DELETE FROM agenda_links WHERE removed_at<?')
    .bind(now() - REMOVED_DAYS * DAY)
    .run();
