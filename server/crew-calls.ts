// « Chercher un pilote » (Nathan 2026-12-24): an organiser asks, for a crew with hours nobody drives, and the bot writes it
// in the race's thread (opened before its week if need be) or in the channel chosen by the admins (layout.calls), without a
// ping. One call per crew. The message follows the crew, turns green once every hour is covered, and goes with the crew,
// or at the start. Never on the dev site (its communities share the production's Discord servers).
import type {Actor, Community, Env, Row} from './types.ts';
import {fail, hash, id as newId, json, now} from './core.ts';
import {can} from './api-shared.ts';
import {allCommunities, communityUrl} from './community.ts';
import {isDevelopment} from './dev-environment.ts';
import {parseLayout} from './discord-layout.ts';
import {clockLabel, startTimeLabel} from './discord-weekly-format.ts';
import {botRecapSettings, discordRequest, hasRaceThread} from './recap-discord.ts';
import {catalogForGame, gameForEvent} from '../shared/catalog.ts';
import {flagEmoji} from '../shared/circuit-flags.ts';
import {eventMinutes, raceFinishAt} from '../shared/duration.ts';
import {racePath} from '../shared/race-link.ts';

export const CALL_COLORS = {open: 0xe7b653, full: 0x23a55a};
const POSTING_SECONDS = 60;
const ID = /^\d{15,22}$/;
const parse = <Item>(value: unknown): Item[] => {
  try {
    const list = JSON.parse(String(value));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const safe = (value: unknown) =>
  String(value || '')
    .replace(/[@<>*_~`|\\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// Where the calls go: 'thread' (chosen unless said otherwise), a channel's id, or '' when they are off.
export function callsPlace(settings: Row | null): string {
  if (!settings || settings.enabled === 0) return '';
  const calls = String(parseLayout(settings.layout)?.calls || 'thread');
  return calls === 'off' ? '' : calls;
}

// The hours of the race nobody of the crew drives: « 19h00–21h30 ». The last hour ends at the real finish, as on the site.
export function openHours(event: Row, startsAt: number, statuses: string[]): string[] {
  const minutes = eventMinutes({durationMinutes: event.duration_minutes, durationHours: event.duration_hours} as Row),
    total = Math.max(1, Math.ceil(minutes / 60));
  const driven = (index: number) => statuses.some(status => status === 'whole' || status.split(',').includes(`h${index + 1}`));
  const holes: {start: number; end: number}[] = [];
  for (let index = 0; index < total; index++) {
    if (driven(index)) continue;
    const last = holes.at(-1);
    if (last?.end === index) last.end = index + 1;
    else holes.push({start: index, end: index + 1});
  }
  const at = (index: number) => clockLabel(index >= total ? raceFinishAt(startsAt, minutes) : startsAt + index * 3600000);
  return holes.map(hole => `${at(hole.start)}–${at(hole.end)}`);
}

interface CrewCall {
  crew: Row;
  event: Row & {id: string};
  startsAt: number;
  pilots: {id: string; name: string}[];
  holes: string[];
  url: string;
}
// The crew as it is now, or null once it is of no use: crew or race deleted, start passed or without its hour.
async function crewCall(env: Env, community: Community, crewId: string, timestamp = Date.now()): Promise<CrewCall | null> {
  const crew = await env.DB.prepare('SELECT * FROM crews WHERE id=? AND community_id=?').bind(crewId, community.id).first();
  const event =
    crew && ((await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(crew.event_id).first()) as (Row & {id: string}) | null);
  const departure = event && parse<Row>(event.departures).find(item => item.id === crew.departure_id);
  if (!departure || departure.tbd || event.schedule_pending || event.official_schedule_status) return null;
  const startsAt = Number(departure.startsAt);
  if (!(startsAt > timestamp)) return null;
  const members =
    (
      await env.DB.prepare(
        `SELECT r.id,r.status,COALESCE(NULLIF(m.nickname,''),p.name,r.name) AS name FROM crew_members cm
          JOIN registrations r ON r.id=cm.registration_id JOIN participants p ON p.id=r.participant_id
          LEFT JOIN memberships m ON m.user_id=p.user_id AND m.community_id=? AND m.status='member'
        WHERE cm.crew_id=? ORDER BY cm.rowid`
      )
        .bind(community.id, crew.id)
        .all()
    ).results || [];
  return {
    crew,
    event,
    startsAt,
    pilots: members.map(item => ({id: String(item.id), name: safe(item.name)})),
    holes: openHours(
      event,
      startsAt,
      members.map(item => String(item.status || ''))
    ),
    url: communityUrl(env, community) + racePath(event)
  };
}
// What is written: a title and short lines. `before`: the pilots already there when the call was made.
export function callText({crew, event, startsAt, pilots, holes}: Omit<CrewCall, 'url'>, before: string[] = []) {
  const game = gameForEvent({circuit: event.circuit, sim: event.sim}),
    circuit = catalogForGame(game).circuits?.find(item => item.id === event.circuit)?.name;
  const race = `**${safe(event.name) || 'Endurance'}** · ${[game === 'iracing' ? '🏁 iRacing' : '🏎️ LMU', circuit && `${flagEmoji(event.circuit)} ${safe(circuit)}`.trim()].filter(Boolean).join(' · ')}`,
    when = `🟢 ${startTimeLabel(startsAt)}`,
    name = safe(crew.name).slice(0, 80);
  if (!holes.length) {
    const came = pilots.filter(pilot => !before.includes(pilot.id)).map(pilot => pilot.name);
    return {
      full: true,
      title: `✅ ${name} est complet`,
      lines: [race, when, came.length ? `Merci à **${came.join(', ')}**` : 'Toutes les heures sont couvertes']
    };
  }
  return {
    full: false,
    title: `🙋 ${name} cherche un pilote`,
    lines: [
      race,
      when,
      `🕔 À couvrir : **${holes.join(', ')}**`,
      `🚗 ${[safe(crew.car) || 'Voiture à choisir', String(crew.car || '').includes(crew.category) ? '' : safe(crew.category)].filter(Boolean).join(' · ')}`,
      ...(pilots.length ? [`👥 ${pilots.map(pilot => pilot.name).join(', ')}`] : [])
    ]
  };
}
function messageOf(call: CrewCall, before: string[]) {
  const {full, title, lines} = callText(call, before);
  return {
    content: '',
    embeds: [
      {
        color: full ? CALL_COLORS.full : CALL_COLORS.open,
        title,
        url: call.url,
        description: [...lines, ...(full ? [] : ['', `**[Je peux rouler](${call.url})**`])].join('\n').slice(0, 4096)
      }
    ],
    allowed_mentions: {parse: []}
  };
}

// The channel to write in now, or null while the race's thread is not open yet.
async function channelNow(env: Env, community: Community, place: string, eventId: string): Promise<string | null> {
  if (place !== 'thread') return place;
  const row = await env.DB.prepare(
    'SELECT channel_id FROM discord_recap_publications WHERE community_id=? AND event_id=? AND channel_id IS NOT NULL AND closed_at IS NULL'
  )
    .bind(community.id, eventId)
    .first();
  return row?.channel_id || null;
}
const gone = (error: Row) => {
  if (error?.status !== 404) throw error;
  return null;
};
const removeMessage = (env: Env, row: Row) =>
  row.message_id
    ? discordRequest(env, 'DELETE', `/channels/${row.channel_id}/messages/${row.message_id}`, null, {left: 1}).catch(gone)
    : Promise.resolve(null);
const forget = (env: Env, row: Row) => env.DB.prepare('DELETE FROM crew_calls WHERE id=?').bind(row.id).run();

// One call brought up to date: posted, edited, turned green or removed. Returns whether its message is on Discord.
async function follow(env: Env, community: Community, place: string, row: Row, timestamp = Date.now()): Promise<boolean> {
  const call = await crewCall(env, community, row.crew_id, timestamp);
  if (!call) {
    await removeMessage(env, row);
    await forget(env, row);
    return false;
  }
  const message = messageOf(call, parse<string>(row.members)),
    digest = await hash(JSON.stringify(message)),
    closed = call.holes.length ? null : now();
  if (row.message_id) {
    if (digest === row.content_hash) return true;
    const path = `/channels/${row.channel_id}/messages/${row.message_id}`;
    // Deleted by hand on Discord: the search is over, never posted again behind the admins' back.
    if (!(await discordRequest(env, 'PATCH', path, message, {left: 1}).catch(gone))) {
      await forget(env, row);
      return false;
    }
    await env.DB.prepare('UPDATE crew_calls SET content_hash=?,closed_at=? WHERE id=?').bind(digest, closed, row.id).run();
    return true;
  }
  // Complete before the thread was open: nothing left to ask.
  if (closed || !place) {
    await forget(env, row);
    return false;
  }
  const channel = await channelNow(env, community, place, call.event.id);
  if (!channel) return false;
  const time = now();
  const mine = await env.DB.prepare('UPDATE crew_calls SET posting_at=? WHERE id=? AND message_id IS NULL AND posting_at<?')
    .bind(time, row.id, time - POSTING_SECONDS)
    .run();
  if (!mine.meta.changes) return false;
  const nonce = String(row.id).replace(/-/g, '').slice(0, 25);
  const sent = await discordRequest(env, 'POST', `/channels/${channel}/messages`, {...message, nonce, enforce_nonce: true}, {left: 1});
  await env.DB.prepare('UPDATE crew_calls SET channel_id=?,message_id=?,content_hash=? WHERE id=?')
    .bind(channel, sent.id, digest, row.id)
    .run();
  // In a channel of its own, the pilots answer in a thread under the message. Without the right to open one, they answer below.
  if (place !== 'thread')
    await discordRequest(
      env,
      'POST',
      `/channels/${channel}/messages/${sent.id}/threads`,
      {name: `${safe(call.crew.name)} · ${safe(call.event.name)}`.slice(0, 100), auto_archive_duration: 4320},
      {left: 1}
    ).catch(() => null);
  return true;
}
// After a change on the site (worker-with-migrations.ts, flushDiscord), and every 15 minutes for the starts passed.
export async function followCrewCalls(env: Env, community: Community, limit = 5) {
  if (isDevelopment(env) || !env.DISCORD_BOT_TOKEN) return 0;
  const rows =
    (
      await env.DB.prepare('SELECT * FROM crew_calls WHERE community_id=? AND closed_at IS NULL ORDER BY created_at LIMIT ?')
        .bind(community.id, limit)
        .all()
    ).results || [];
  if (!rows.length) return 0;
  const place = callsPlace(await botRecapSettings(env, community));
  for (const row of rows)
    await follow(env, community, place, row).catch(error =>
      console.error('Crew call failed', error instanceof Error ? error.message : 'unknown')
    );
  return rows.length;
}
export async function followAllCrewCalls(env: Env) {
  if (isDevelopment(env) || !env.DISCORD_BOT_TOKEN) return;
  const rows = (await env.DB.prepare('SELECT DISTINCT community_id FROM crew_calls WHERE closed_at IS NULL').all()).results || [];
  if (!rows.length) return;
  for (const community of await allCommunities(env))
    if (rows.some(row => row.community_id === community.id)) await followCrewCalls(env, community);
}

// The race is looked at by the bot's next pass, which opens its thread (openRaces, server/recap-discord.ts) then posts.
const askPass = (env: Env, community: Community, eventId: string, at = Date.now()) =>
  env.DB.batch([
    env.DB.prepare(
      'INSERT INTO discord_pending(community_id,event_id,queued_at) VALUES(?,?,?) ON CONFLICT(community_id) DO UPDATE SET event_id=excluded.event_id'
    ).bind(community.id, eventId, at),
    env.DB.prepare(
      'INSERT INTO discord_pending_races(community_id,event_id,queued_at) VALUES(?,?,?) ON CONFLICT(community_id,event_id) DO UPDATE SET queued_at=excluded.queued_at'
    ).bind(community.id, eventId, at)
  ]);

const ROUTE = /^\/api\/crews\/([a-f0-9-]{36})\/call$/;
export async function crewCallsApi(path: string, method: string, env: Env, actor: Actor, community: Community): Promise<Response | null> {
  const crewId = ROUTE.exec(path)?.[1],
    list = path === '/api/crew-calls' && method === 'GET';
  if (!list && (!crewId || !['GET', 'POST', 'DELETE'].includes(method))) return null;
  if (!actor.user || !can(actor, 'crews')) fail(403, 'Seuls les responsables des équipages cherchent un pilote.');
  const settings = await botRecapSettings(env, community),
    place = callsPlace(settings);
  if (list) {
    const rows =
      (await env.DB.prepare('SELECT crew_id FROM crew_calls WHERE community_id=? AND closed_at IS NULL').bind(community.id).all())
        .results || [];
    return json({on: Boolean(place), crews: rows.map(row => row.crew_id)});
  }
  const open = await env.DB.prepare('SELECT * FROM crew_calls WHERE crew_id=? AND community_id=? AND closed_at IS NULL')
    .bind(crewId, community.id)
    .first();
  if (method === 'DELETE') {
    if (open) {
      if (!isDevelopment(env)) await removeMessage(env, open);
      await forget(env, open);
    }
    return json({ok: true});
  }
  if (!place) fail(409, 'La recherche de pilotes est éteinte. Allume-la dans Administration › Discord.');
  const call = await crewCall(env, community, crewId!);
  if (!call) fail(409, 'Ce départ est passé, ou son horaire n’est pas encore connu.');
  if (!call.holes.length) fail(409, 'Toutes les heures de cet équipage sont déjà couvertes.');
  if (place === 'thread' && !hasRaceThread(settings!, call.event))
    fail(409, 'Le bot n’ouvre pas de fil pour cette course. Choisis un salon dans Administration › Discord.');
  const ready = await channelNow(env, community, place, call.event.id);
  if (method === 'GET') {
    const {title, lines} = callText(call);
    // The name of the chosen channel, when Discord answers.
    const channel =
      ID.test(place) && !isDevelopment(env)
        ? await discordRequest(env, 'GET', `/channels/${place}`, null, {left: 1}).catch(() => null)
        : null;
    return json({
      title,
      lines,
      active: Boolean(open),
      place: place === 'thread' ? 'thread' : 'channel',
      name: channel?.name || '',
      ready: Boolean(ready)
    });
  }
  if (isDevelopment(env)) fail(409, 'Site de test : rien n’est envoyé sur Discord.');
  if (!env.DISCORD_BOT_TOKEN) fail(503, 'Le bot Discord n’est pas disponible.');
  if (open) fail(409, 'Une recherche est déjà en cours pour cet équipage.');
  const row = {id: newId(), crew_id: crewId, members: JSON.stringify(call.pilots.map(pilot => pilot.id))};
  const inserted = await env.DB.prepare(
    'INSERT OR IGNORE INTO crew_calls(id,community_id,event_id,crew_id,members,created_at) VALUES(?,?,?,?,?,?)'
  )
    .bind(row.id, community.id, call.event.id, crewId, row.members, now())
    .run();
  if (!inserted.meta.changes) fail(409, 'Une recherche est déjà en cours pour cet équipage.');
  if (!ready) {
    await askPass(env, community, call.event.id);
    return json({ok: true, posted: false}, 201);
  }
  try {
    return json({ok: true, posted: await follow(env, community, place, row)}, 201);
  } catch (error) {
    // The organiser is there: he is told, nothing is tried again without him.
    await forget(env, row);
    console.error('Crew call refused', error instanceof Error ? error.message : 'unknown');
    return fail(
      502,
      [403, 404].includes(error.status)
        ? 'Le bot ne peut pas écrire à cet endroit. Vérifie ses droits dans Administration › Discord.'
        : 'Discord ne répond pas. Réessaie dans un instant.'
    );
  }
}
