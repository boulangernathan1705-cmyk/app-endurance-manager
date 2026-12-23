// The planning of the streamer (Nathan 2026-12-21): events prepared weeks ahead, « Pas publié », seen only by
// those who create the races of the community. Published together, at once or at a chosen time. A draft holds the body of
// POST /api/events; only its circuit may still be missing, and it is then never published.
import type {ApiCall, Community, Env, Form, Row} from './types.ts';
import {HttpError, body, fail, id, json, text} from './core.ts';
import {requirePermission} from './access.ts';
import {communityById} from './community.ts';
import {OFFICIAL} from './api-shared.ts';
import {DRAFTS_STAND, checkNewEvent, insertPrepared, tellManagersOfficialLookalike} from './event-create.ts';
import {notify} from './notifications.ts';
import {eventCatalog, normalizeTdzDetails, simForEvent} from '../shared/catalog.ts';
import {isGrindfest} from '../shared/grindfest.ts';
import {isStream, isStreamLogo, streamJoin, streamMinutes, streamUrl} from '../shared/stream.ts';

const DAY = 86400000;
const MAX_DRAFTS = 200;
const KEEP_DAYS = 30;
const all = async (env: Env, sql: string, ...params: any[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...params)
      .all()
  ).results || [];

const missingCircuit = (round: Row) => typeof round?.circuit !== 'string' || !round.circuit.trim();
// What a draft becomes on the site. A round without its circuit is checked with any circuit of its simulator, then
// shown without: everything else has to be right from the start.
export function readDraft(env: Env, community: Community, input: Form, options: {manager?: boolean}) {
  const starts = Array.isArray(input?.departures)
    ? input.departures.map(({date, time, tbd}: Row = {}) => ({date, time, ...(typeof tbd === 'boolean' ? {tbd} : {})}))
    : input?.departures;
  const raw: Row = {...input, departures: starts};
  const solo = raw.format === 'solo' && raw.sim !== 'stream' && Array.isArray(raw.rounds) && raw.sim !== 'acrally';
  const holes = solo ? raw.rounds.map(missingCircuit) : [];
  if (!holes.some(Boolean)) {
    const checked = checkNewEvent(env, community, raw, options);
    return {...checked, raw, missing: ''};
  }
  const catalog = eventCatalog(raw.sim),
    any = catalog ? catalog.circuits.find(circuit => !circuit.random)!.id : 'À choisir';
  const checked = checkNewEvent(
    env,
    community,
    {...raw, rounds: raw.rounds.map((round: Row, index: number) => (holes[index] ? {...round, circuit: any} : round))},
    options
  );
  // A training keeps one round only: the hole may be on a round it does not have.
  checked.data.rounds.forEach((round, index) => {
    if (holes[index]) round.circuit = '';
  });
  const {rounds} = checked.data,
    missing = rounds
      .map((round, index) => (round.circuit ? '' : `Circuit${rounds.length > 1 ? ` de la course ${index + 1}` : ''} à choisir`))
      .filter(Boolean)
      .join(' · ');
  return {...checked, data: {...checked.data, circuit: checked.data.rounds[0].circuit}, raw, missing};
}
const lastStart = (departures: Row[]) => Math.max(...departures.map((departure: Row) => departure.startsAt));

const firstStart = (departures: Row[]) => Math.min(...departures.map((departure: Row) => departure.startsAt));
const streamerOf = (row: Row) => row.streamer_id || row.created_by;

function shownDraft(env: Env, community: Community, row: Row, userId: string, names: Map<string, string>) {
  const input = JSON.parse(row.data),
    streamer = streamerOf(row);
  let event, missing;
  try {
    ({data: event, missing} = readDraft(env, community, input, {manager: true}));
  } catch (error) {
    // The catalog or the modules changed since: still shown, to be corrected.
    event = {
      name: String(input.name || ''),
      format: input.format,
      sim: input.sim || null,
      details: {},
      rounds: [],
      categories: [],
      circuit: '',
      durationMinutes: 60,
      departures: [{id: row.id, date: input.departures?.[0]?.date, time: input.departures?.[0]?.time, startsAt: row.starts_at}]
    };
    missing = error instanceof HttpError ? error.message : 'À corriger';
  }
  // `mine`: he streams it; `createdByMe`: he prepared it, for himself or for another streamer.
  return {
    id: row.id,
    version: row.version,
    publishAt: row.publish_at,
    missing,
    official: input.official === true,
    mine: streamer === userId,
    createdByMe: row.created_by === userId,
    creator: names.get(row.created_by) || '',
    streamer: {id: streamer, name: names.get(streamer) || ''},
    event
  };
}

// The streamers of the community: those who saved their channel there and are still members of its Discord server.
const PROFILE = `SELECT p.*, COALESCE(NULLIF(m.nickname,''),u.name) AS member_name FROM streamer_profiles p JOIN users u ON u.id=p.user_id
  JOIN memberships m ON m.user_id=p.user_id AND m.community_id=p.community_id AND m.status='member' WHERE p.community_id=?`;
const shownProfile = (row: Row, userId: string) => ({
  id: row.user_id,
  name: row.name || row.member_name,
  streamUrl: row.stream_url,
  streamUrl2: row.stream_url_2,
  logoUrl: row.logo_url,
  streamTime: row.stream_start,
  streamEnd: row.stream_end,
  mine: row.user_id === userId
});
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
function readProfile(input: Form) {
  const link = (value: unknown) => {
    if (!value) return '';
    const url = streamUrl(value);
    if (!url) fail(400, 'Lien du stream : une chaîne Twitch, YouTube ou Kick.');
    return url;
  };
  const hour = (value: any) => {
    if (!value) return '';
    if (!HOUR.test(value)) fail(400, 'Heures du stream invalides.');
    return value;
  };
  if (input?.logoUrl && !isStreamLogo(input.logoUrl)) fail(400, 'Logo invalide : importe une image PNG, JPEG ou WebP.');
  return {
    name: input?.name ? text(input.name, 60, 'Nom du streamer') : '',
    streamUrl: link(input?.streamUrl),
    streamUrl2: link(input?.streamUrl2),
    logoUrl: input?.logoUrl || '',
    streamTime: hour(input?.streamTime),
    streamEnd: hour(input?.streamEnd)
  };
}
const saveProfile = (env: Env, community: Community, userId: string, profile: Row, at: number, keep = false) =>
  env.DB.prepare(
    `INSERT INTO streamer_profiles(community_id,user_id,name,stream_url,stream_url_2,logo_url,stream_start,stream_end,updated_at)
  VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(community_id,user_id) DO ${
    keep
      ? 'NOTHING'
      : `UPDATE SET name=excluded.name,stream_url=excluded.stream_url,stream_url_2=excluded.stream_url_2,
  logo_url=excluded.logo_url,stream_start=excluded.stream_start,stream_end=excluded.stream_end,updated_at=excluded.updated_at`
  }`
  )
    .bind(
      community.id,
      userId,
      profile.name,
      profile.streamUrl,
      profile.streamUrl2,
      profile.logoUrl,
      profile.streamTime,
      profile.streamEnd,
      at
    )
    .run();
// Who streams the event: oneself, or a streamer of this community.
async function streamerFor(
  env: Env,
  community: Community,
  wanted: unknown,
  userId: string,
  current: string | null = null
): Promise<string> {
  if (wanted == null || wanted === current) return current || userId;
  if (wanted === userId) return userId;
  if (!(await env.DB.prepare(`${PROFILE} AND p.user_id=?`).bind(community.id, String(wanted)).first()))
    fail(400, 'Ce streamer n’est pas dans cette communauté.');
  return String(wanted);
}
// The same Daily, weekly or championship race announced twice by one streamer, prepared or already online.
async function refuseTwice(env: Env, community: Community, data: Row, streamer: string, except = '') {
  const join = streamJoin(data);
  if (!join) return;
  const span = (event: Row) => {
    const start = firstStart(event.departures);
    return [start, start + (streamMinutes(event) || 60) * 60000];
  };
  const [from, to] = span(data),
    near = [from - DAY, to + DAY];
  const rows = [
    ...(await all(
      env,
      `SELECT data AS body,COALESCE(streamer_id,created_by) AS streamer FROM event_drafts WHERE community_id=? AND id<>? AND starts_at BETWEEN ? AND ?`,
      community.id,
      except,
      ...near
    )),
    ...(await all(
      env,
      `SELECT json_object('sim',sim,'details',json(details),'departures',json(departures)) AS body,created_by AS streamer FROM events WHERE community_id=? AND sim='stream' AND last_start BETWEEN ? AND ?`,
      community.id,
      ...near
    ))
  ];
  for (const row of rows) {
    if (row.streamer !== streamer) continue;
    let other = JSON.parse(row.body);
    if (!isStream(other) || streamJoin(other)?.label !== join.label) continue;
    try {
      if (!Number.isFinite(other.departures?.[0]?.startsAt)) other = readDraft(env, community, other, {manager: true}).data;
    } catch {
      continue;
    }
    const [start, end] = span(other);
    if (start < to && from < end) fail(409, `« ${join.label} » est déjà annoncé à cette heure-là.`);
  }
}

// « Déjà rempli comme ton dernier SAFE LMU »: the last event of each type on each simulator, without what belongs to
// one evening only (password, note). Someone else's event gives its format, never his hours or his channel.
async function models(env: Env, community: Community, userId: string) {
  const rows = await all(
    env,
    `SELECT name,sim,format,circuit,access,rounds,departures,details,created_by FROM events
    WHERE community_id=? AND format='solo' AND created_by NOT LIKE 'system:%' ORDER BY created_at DESC LIMIT 80`,
    community.id
  );
  const found = new Map();
  for (const row of rows) {
    const {
        password,
        note,
        streamers,
        join,
        description,
        streamerName,
        streamUrl: channel,
        ...details
      } = normalizeTdzDetails(JSON.parse(row.details || '{}')),
      sim = simForEvent(row);
    const key = `${details.type || ''}|${sim}`;
    // A stream without a race carries its streamer's name and logo: only one's own is a model.
    if (join || isGrindfest({details}) || found.has(key) || (sim === 'stream' && row.created_by !== userId)) continue;
    const mine = row.created_by === userId;
    if (!mine) {
      delete details.streamTime;
      delete details.streamEnd;
    } else if (sim === 'stream') Object.assign(details, {streamerName, streamUrl: channel});
    // Places belong to Gridfest and AC Rally: a new event of the community has none.
    const rounds = JSON.parse(row.rounds || '[]').map(({capacity, ...round}: Row) => (sim === 'acrally' ? {...round, capacity} : round));
    found.set(key, {
      type: details.type || '',
      sim,
      name: row.name,
      access: row.access,
      time: JSON.parse(row.departures)[0]?.time || '',
      rounds,
      details,
      mine
    });
  }
  return [...found.values()];
}

// The communities whose calendar and poster must follow the events just published.
const pendingDiscord = (env: Env, eventIds: string[], owner: string, at: number) => {
  const published = 'FROM json_each(?) j JOIN events e ON e.id=j.value',
    ids = JSON.stringify(eventIds);
  const [column, from, bound] =
    owner === OFFICIAL
      ? ['c.community_id', `${published} CROSS JOIN community_recap_settings c WHERE c.enabled=1`, []]
      : ['?', `${published} WHERE 1`, [owner]];
  return [
    env.DB.prepare(
      `INSERT INTO discord_pending(community_id,event_id,queued_at) SELECT ${column},e.id,? ${from}
      ON CONFLICT(community_id) DO UPDATE SET event_id=excluded.event_id`
    ).bind(...bound, at, ids),
    env.DB.prepare(
      `INSERT INTO discord_pending_races(community_id,event_id,queued_at) SELECT ${column},e.id,? ${from}
      ON CONFLICT(community_id,event_id) DO UPDATE SET queued_at=excluded.queued_at`
    ).bind(...bound, at, ids)
  ];
};

// Why this draft cannot go online, at once or at the time `when`, or ''. Planned, it must be there before its first
// start; published at once, it needs a start still to come.
function blocked(env: Env, community: Community, row: Row, at: number, when: number | null = null) {
  try {
    const {missing, data} = readDraft(env, community, JSON.parse(row.data), {manager: true});
    if (missing) return missing;
    if (lastStart(data.departures) <= at) return 'Déjà passé';
    if (when !== null && firstStart(data.departures) <= when) return 'Commence avant la publication';
    return '';
  } catch (error) {
    if (error instanceof HttpError) return error.message;
    throw error;
  }
}
// All at once: the events appear and their drafts go in one transaction, only if none of them changed since it was read
// (another organiser, another tab, the scheduled task). Returns the events now online: all, or none.
export async function publishDrafts(env: Env, community: Community, rows: Row[], at = Date.now()) {
  if (!rows.length) return [];
  const drafts = rows.map((row: Row) => ({id: row.id, version: row.version})),
    events = [],
    owners = new Map(),
    endurances = [];
  for (const row of rows) {
    const {data, owner} = readDraft(env, community, JSON.parse(row.data), {manager: true});
    // The event belongs to the one who streams it: his reviews, his crew on the poster.
    events.push({eventId: row.id, data, owner, userId: streamerOf(row)});
    owners.set(owner, [...(owners.get(owner) || []), row.id]);
    if (owner !== OFFICIAL && data.format !== 'solo') endurances.push(row);
  }
  // One transaction, whatever the number: every insert asks for the whole selection to still stand.
  const statements = [
    ...(await insertPrepared(env, events, drafts)),
    env.DB.prepare('DELETE FROM event_drafts WHERE id IN (SELECT e.id FROM json_each(?) j JOIN events e ON e.id=j.value)').bind(
      JSON.stringify(rows.map((row: Row) => row.id))
    )
  ];
  for (const [owner, ids] of owners) statements.push(...pendingDiscord(env, ids, owner, at));
  const results = await env.DB.batch(statements);
  if (!results[0].meta.changes) return [];
  for (const row of endurances) await tellManagersOfficialLookalike(env, community, row.id, row.created_by).catch(() => {});
  return rows.map((row: Row) => row.id);
}

// Planned but it could not go online: back to « Pas publié », and those who prepared it are told why at once.
async function hold(env: Env, row: Row, reason: string) {
  const {meta} = await env.DB.prepare('UPDATE event_drafts SET publish_at=NULL,version=version+1 WHERE id=? AND version=?')
    .bind(row.id, row.version)
    .run();
  if (meta.changes) await tellUnpublished(env, row, reason);
}
function tellUnpublished(env: Env, row: Row, reason = '') {
  const input = JSON.parse(row.data);
  return notify(
    env,
    [...new Set([row.created_by, streamerOf(row)])].map(user_id => ({user_id, community_id: row.community_id})),
    'planning_unpublished',
    {id: row.id, name: input.name, circuit: input.circuit || input.rounds?.[0]?.circuit || '', community_id: row.community_id},
    {departure: {startsAt: row.starts_at}, ...(reason ? {reason} : {})}
  );
}
// The drafts whose time has come (scheduled task, and each reading of the planning). A community or an event in trouble
// never keeps the others from going online.
export async function publishDue(env: Env, at = Date.now(), community: Community | null = null) {
  const rows = await all(
    env,
    `SELECT * FROM event_drafts WHERE publish_at IS NOT NULL AND publish_at<=?${community ? ' AND community_id=?' : ''} ORDER BY publish_at,starts_at LIMIT 40`,
    at,
    ...(community ? [community.id] : [])
  );
  let published = 0;
  for (const communityId of new Set(rows.map((row: Row) => row.community_id)))
    try {
      const owner = community || (await communityById(env, communityId));
      if (!owner) continue;
      const ready = [];
      for (const row of rows.filter((item: Row) => item.community_id === communityId)) {
        const reason = blocked(env, owner, row, at);
        if (reason) await hold(env, row, reason);
        else ready.push(row);
      }
      try {
        published += (await publishDrafts(env, owner, ready, at)).length;
      } catch {
        for (const row of ready)
          try {
            published += (await publishDrafts(env, owner, [row], at)).length;
          } catch (error) {
            console.error('Planning publication failed', row.id, error instanceof Error ? error.message : 'unknown');
            await hold(env, row, 'Publication impossible, réessaie');
          }
      }
    } catch (error) {
      console.error('Planning publication failed', communityId, error instanceof Error ? error.message : 'unknown');
    }
  return published;
}

// The day before an event still « Pas publié » (or planned to go online too late), its creator and its streamer get it in the bell.
export async function remindUnpublished(env: Env, at = Date.now()) {
  const rows = await all(
    env,
    `SELECT * FROM event_drafts WHERE reminded_at IS NULL AND starts_at>? AND starts_at<=? AND (publish_at IS NULL OR publish_at>=starts_at) ORDER BY starts_at LIMIT 20`,
    at,
    at + DAY
  );
  for (const row of rows) {
    const {meta} = await env.DB.prepare('UPDATE event_drafts SET reminded_at=? WHERE id=? AND reminded_at IS NULL').bind(at, row.id).run();
    if (meta.changes) await tellUnpublished(env, row);
  }
  return rows.length;
}
// Drafts never published, a month after their event.
export const purgeDrafts = (env: Env, at = Date.now()) =>
  env.DB.prepare('DELETE FROM event_drafts WHERE last_start<?')
    .bind(at - KEEP_DAYS * DAY)
    .run();

// Someone else saved it meanwhile: says who.
async function changed(env: Env, community: Community, draftId: string) {
  const row = await env.DB.prepare(
    `SELECT COALESCE(NULLIF(m.nickname,''),u.name) AS name FROM event_drafts d JOIN users u ON u.id=d.updated_by
    LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=d.community_id WHERE d.id=? AND d.community_id=?`
  )
    .bind(draftId, community.id)
    .first();
  fail(
    409,
    row?.name
      ? `Cet event vient d’être modifié par ${row.name}. Rouvre-le avant de réessayer.`
      : 'Cet event a changé. Actualise avant de réessayer.'
  );
}

export async function planningApi({path, method, request, env, actor, community}: ApiCall) {
  if (path !== '/api/planning' && !path.startsWith('/api/planning/')) return null;
  requirePermission(actor, 'create_race', 'Le planning est réservé à ceux qui créent les courses de cette communauté.');
  const at = Date.now(),
    input: Form = method === 'GET' ? {} : await body(request, 96000),
    me = actor.user!.id;
  // An official race goes to every community: only the platform managers see it prepared, change it or publish it.
  const allowed = actor.manager ? '' : " AND json_type(data,'$.official') IS NOT 'true'";

  if (path === '/api/planning' && method === 'GET') {
    // The scheduled task publishes to the minute in production; the development site has none.
    const published = await publishDue(env, at, community);
    const [rows, profiles, people, known] = await Promise.all([
      all(env, `SELECT * FROM event_drafts WHERE community_id=?${allowed} ORDER BY starts_at,created_at LIMIT ${MAX_DRAFTS}`, community.id),
      all(env, `${PROFILE} ORDER BY lower(member_name)`, community.id),
      all(
        env,
        `SELECT u.id,COALESCE(NULLIF(m.nickname,''),u.name) AS name FROM users u LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=?
        WHERE u.id IN (SELECT created_by FROM event_drafts WHERE community_id=? UNION SELECT streamer_id FROM event_drafts WHERE community_id=?)`,
        community.id,
        community.id,
        community.id
      ),
      models(env, community, me)
    ]);
    const names = new Map(people.map((row: Row) => [row.id, row.name]));
    return json({
      drafts: rows.map((row: Row) => shownDraft(env, community, row, me, names)),
      models: known,
      streamers: profiles.map((row: Row) => shownProfile(row, me)),
      published
    });
  }
  // His channel in this community: his own only.
  if (path === '/api/planning/streamer' && method === 'PUT') {
    await saveProfile(env, community, me, readProfile(input), at);
    return json({ok: true});
  }
  if (path === '/api/planning/publish' && method === 'POST') {
    // [{id, version}]: what the organiser saw is what goes online. `ids` alone: a page opened before this version.
    const wanted = new Map(
      (Array.isArray(input.events) ? input.events : Array.isArray(input.ids) ? input.ids.map(draftId => ({id: draftId})) : []).map(item => [
        String(item?.id),
        item?.version
      ])
    );
    if (!wanted.size || wanted.size > MAX_DRAFTS) fail(400, 'Choisis ce que tu veux publier.');
    const rows = await all(
      env,
      `SELECT * FROM event_drafts WHERE community_id=? AND id IN (SELECT value FROM json_each(?))${allowed} ORDER BY starts_at`,
      community.id,
      JSON.stringify([...wanted.keys()])
    );
    const moved = () => fail(409, 'Le planning a changé. Actualise avant de réessayer.');
    if (rows.length !== wanted.size || rows.some((row: Row) => (wanted.get(row.id) ?? row.version) !== row.version)) moved();
    // `at`: null takes the date off, a time (ms) sets it, « now » publishes. Nothing but the chosen events ever changes.
    const when = input.at === 'now' || input.at === null ? null : Number(input.at);
    if (when !== null && (!Number.isInteger(when) || when <= at)) fail(400, 'Choisis un moment à venir.');
    if (input.at !== null) {
      const problems = rows
        .map((row: Row) => ({id: row.id, name: JSON.parse(row.data).name, reason: blocked(env, community, row, at, when)}))
        .filter((item: Row) => item.reason);
      if (problems.length)
        return json(
          {
            error: problems
              .map((item: Row) => `« ${item.name} » : ${item.reason.replace(/^./, (letter: string) => letter.toLowerCase())}`)
              .join('\n'),
            problems
          },
          400
        );
    }
    if (input.at === 'now') {
      const published = await publishDrafts(env, community, rows, at);
      if (!published.length) moved();
      return json({published: published.length});
    }
    const drafts = JSON.stringify(rows.map((row: Row) => ({id: row.id, version: row.version})));
    const {meta} = await env.DB.prepare(
      `UPDATE event_drafts SET publish_at=?,version=version+1,updated_at=?,updated_by=? WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND ${DRAFTS_STAND}`
    )
      .bind(when, at, me, drafts, drafts, rows.length)
      .run();
    if (!meta.changes) moved();
    return json({ok: true});
  }
  if (path === '/api/planning' && method === 'POST') {
    // The page gives the identifier: sent twice (a lost answer), it is prepared once.
    const draftId = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.id || '') ? input.id : id();
    if (
      input.id &&
      (await env.DB.prepare(
        'SELECT 1 FROM event_drafts WHERE id=? AND community_id=? AND created_by=? UNION SELECT 1 FROM events WHERE id=? AND community_id=?'
      )
        .bind(draftId, community.id, me, draftId, community.id)
        .first())
    )
      return json({id: draftId});
    const {data, raw} = readDraft(env, community, input.event, {manager: actor.manager}),
      streamer = await streamerFor(env, community, input.streamerId, me);
    if (lastStart(data.departures) <= at) fail(400, 'Choisis un jour et une heure à venir.');
    await refuseTwice(env, community, data, streamer);
    const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM event_drafts WHERE community_id=?').bind(community.id).first())?.n || 0;
    if (count >= MAX_DRAFTS) fail(400, `Le planning garde au plus ${MAX_DRAFTS} events pas publiés.`);
    await env.DB.prepare(
      'INSERT INTO event_drafts(id,community_id,created_by,streamer_id,updated_by,data,starts_at,last_start,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
    )
      .bind(
        draftId,
        community.id,
        me,
        streamer === me ? null : streamer,
        me,
        JSON.stringify(raw),
        data.departures[0].startsAt,
        lastStart(data.departures),
        at,
        at
      )
      .run();
    // His first stream here: his channel is remembered for the next ones.
    if (streamer === me && isStream(data))
      await saveProfile(
        env,
        community,
        me,
        {
          name: data.details.streamerName || '',
          streamUrl: data.details.streamUrl || '',
          streamUrl2: '',
          logoUrl: data.details.logoUrl || '',
          streamTime: '',
          streamEnd: ''
        },
        at,
        true
      );
    return json({id: draftId}, 201);
  }
  const one = path.match(/^\/api\/planning\/([a-f0-9-]{36})$/);
  if (!one || !['PATCH', 'DELETE'].includes(method)) fail(404, 'Action introuvable.');
  const row = await env.DB.prepare(`SELECT * FROM event_drafts WHERE id=? AND community_id=?${allowed}`).bind(one[1], community.id).first();
  if (!row)
    fail(
      404,
      (await env.DB.prepare('SELECT 1 FROM events WHERE id=? AND community_id=?').bind(one[1], community.id).first())
        ? 'Cet event vient d’être publié : modifie-le depuis sa page.'
        : 'Cet event n’est plus dans le planning.'
    );
  if (input.version !== row.version) await changed(env, community, row.id);
  let result,
    unplanned = false;
  if (method === 'DELETE')
    result = await env.DB.prepare('DELETE FROM event_drafts WHERE id=? AND version=?').bind(row.id, row.version).run();
  else {
    const {data, raw} = readDraft(env, community, input.event, {manager: actor.manager}),
      streamer = await streamerFor(env, community, input.streamerId, me, streamerOf(row));
    if (lastStart(data.departures) <= at) fail(400, 'Choisis un jour et une heure à venir.');
    await refuseTwice(env, community, data, streamer, row.id);
    // Moved before the time it was to go online: that time no longer makes sense, and the page says so.
    unplanned = row.publish_at !== null && firstStart(data.departures) <= row.publish_at;
    result = await env.DB.prepare(
      'UPDATE event_drafts SET data=?,starts_at=?,last_start=?,publish_at=?,streamer_id=?,updated_by=?,reminded_at=CASE WHEN starts_at=? THEN reminded_at ELSE NULL END,version=version+1,updated_at=? WHERE id=? AND version=?'
    )
      .bind(
        JSON.stringify(raw),
        data.departures[0].startsAt,
        lastStart(data.departures),
        unplanned ? null : row.publish_at,
        streamer === row.created_by ? null : streamer,
        me,
        data.departures[0].startsAt,
        at,
        row.id,
        row.version
      )
      .run();
  }
  if (!result.meta.changes) await changed(env, community, row.id);
  return json({id: row.id, ...(unplanned ? {unplanned} : {})});
}
