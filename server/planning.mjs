// The planning of the streamer (Nathan 2026-12-21): events prepared weeks ahead, « Pas publié », seen only by
// those who create the races of the community. Published together, at once or at a chosen time. A draft holds the body of
// POST /api/events; only its circuit may still be missing, and it is then never published.
import {HttpError, body, fail, id, json} from './core.mjs';
import {requirePermission} from './access.mjs';
import {communityById} from './community.mjs';
import {OFFICIAL} from './api-shared.mjs';
import {checkNewEvent, insertEvent, tellManagersOfficialLookalike} from './event-create.mjs';
import {notify} from './notifications.mjs';
import {eventCatalog, normalizeTdzDetails, simForEvent} from '../shared/catalog.mjs';
import {isGrindfest} from '../shared/grindfest.mjs';

const DAY = 86400000;
const MAX_DRAFTS = 200;
const KEEP_DAYS = 30;
const all = async (env, sql, ...params) => (await env.DB.prepare(sql).bind(...params).all()).results || [];

const missingCircuit = round => typeof round?.circuit !== 'string' || !round.circuit.trim();
// What a draft becomes on the site. A round without its circuit is checked with any circuit of its simulator, then
// shown without: everything else has to be right from the start.
export function readDraft(env, community, input, options) {
  const starts = Array.isArray(input?.departures) ? input.departures.map(({date, time, tbd} = {}) => ({date, time, ...(typeof tbd === 'boolean' ? {tbd} : {})})) : input?.departures;
  const raw = {...input, departures:starts};
  const solo = raw.format === 'solo' && raw.sim !== 'stream' && Array.isArray(raw.rounds) && raw.sim !== 'acrally';
  const holes = solo ? raw.rounds.map(missingCircuit) : [];
  if (!holes.some(Boolean)) return {...checkNewEvent(env, community, raw, options), raw, missing:''};
  const catalog = eventCatalog(raw.sim), any = catalog ? catalog.circuits.find(circuit => !circuit.random).id : 'À choisir';
  const checked = checkNewEvent(env, community, {...raw, rounds:raw.rounds.map((round, index) => holes[index] ? {...round, circuit:any} : round)}, options);
  // A training keeps one round only: the hole may be on a round it does not have.
  checked.data.rounds.forEach((round, index) => { if (holes[index]) round.circuit = ''; });
  const missing = checked.data.rounds.some(round => !round.circuit) ? 'Circuit à choisir' : '';
  return {...checked, data:{...checked.data, circuit:checked.data.rounds[0].circuit}, raw, missing};
}
const lastStart = departures => Math.max(...departures.map(departure => departure.startsAt));

function shownDraft(env, community, row, userId) {
  const input = JSON.parse(row.data);
  let event, missing;
  try { ({data:event, missing} = readDraft(env, community, input, {manager:true})); }
  // The catalog or the modules changed since: still shown, to be corrected.
  catch (error) { event = {name:String(input.name || ''), format:input.format, sim:input.sim || null, details:{}, rounds:[], categories:[], circuit:'', durationMinutes:60,
    departures:[{id:row.id, date:input.departures?.[0]?.date, time:input.departures?.[0]?.time, startsAt:row.starts_at}]}; missing = error instanceof HttpError ? error.message : 'À corriger'; }
  return {id:row.id, version:row.version, publishAt:row.publish_at, missing, official:input.official === true, mine:row.created_by === userId, event};
}

// « Déjà rempli comme ton dernier SAFE LMU »: the last event of each type on each simulator, without what belongs to
// one evening only (password, note).
async function models(env, community, userId) {
  const rows = await all(env, `SELECT name,sim,format,circuit,access,rounds,departures,details,created_by FROM events
    WHERE community_id=? AND format='solo' AND created_by NOT LIKE 'system:%' ORDER BY created_at DESC LIMIT 80`, community.id);
  const found = new Map();
  for (const row of rows) {
    const {password, note, streamers, join, description, ...details} = normalizeTdzDetails(JSON.parse(row.details || '{}')), sim = simForEvent(row);
    const key = `${details.type || ''}|${sim}`;
    // A stream without a race carries its streamer's name and logo: only one's own is a model.
    if (join || isGrindfest({details}) || found.has(key) || (sim === 'stream' && row.created_by !== userId)) continue;
    found.set(key, {type:details.type || '', sim, name:row.name, access:row.access, time:JSON.parse(row.departures)[0]?.time || '', rounds:JSON.parse(row.rounds || '[]'), details});
  }
  return [...found.values()];
}

const pendingDiscord = (env, eventId, owner, at) => owner === OFFICIAL
  ? [env.DB.prepare(`INSERT INTO discord_pending(community_id,event_id,queued_at) SELECT community_id,?,? FROM community_recap_settings WHERE enabled=1
      ON CONFLICT(community_id) DO UPDATE SET event_id=excluded.event_id`).bind(eventId, at),
    env.DB.prepare(`INSERT INTO discord_pending_races(community_id,event_id,queued_at) SELECT community_id,?,? FROM community_recap_settings WHERE enabled=1
      ON CONFLICT(community_id,event_id) DO UPDATE SET queued_at=excluded.queued_at`).bind(eventId, at)]
  : [env.DB.prepare(`INSERT INTO discord_pending(community_id,event_id,queued_at) VALUES(?,?,?)
      ON CONFLICT(community_id) DO UPDATE SET event_id=excluded.event_id`).bind(owner, eventId, at),
    env.DB.prepare(`INSERT INTO discord_pending_races(community_id,event_id,queued_at) VALUES(?,?,?)
      ON CONFLICT(community_id,event_id) DO UPDATE SET queued_at=excluded.queued_at`).bind(owner, eventId, at)];

// Why this draft cannot go online, or null.
function blocked(env, community, row, at) {
  try {
    const {missing, data} = readDraft(env, community, JSON.parse(row.data), {manager:true});
    if (missing) return `« ${data.name} » : ${missing.toLowerCase()}.`;
    if (lastStart(data.departures) <= at) return `« ${data.name} » est déjà passé.`;
    return null;
  } catch (error) { if (error instanceof HttpError) return error.message; throw error; }
}
// All at once: the events appear and their drafts go in one transaction. Nobody is told twice: a draft published
// meanwhile (another tab, the scheduled task) adds nothing.
export async function publishDrafts(env, community, rows, at = Date.now()) {
  const statements = [], ready = [];
  for (const row of rows) {
    const {data, owner} = readDraft(env, community, JSON.parse(row.data), {manager:true});
    statements.push(await insertEvent(env, {eventId:row.id, data, owner, userId:row.created_by, draftVersion:row.version}),
      env.DB.prepare('DELETE FROM event_drafts WHERE id=? AND version=?').bind(row.id, row.version), ...pendingDiscord(env, row.id, owner, at));
    ready.push({row, owner});
  }
  if (!statements.length) return [];
  await env.DB.batch(statements);
  for (const {row, owner} of ready) if (owner !== OFFICIAL) await tellManagersOfficialLookalike(env, community, row.id, row.created_by).catch(() => {});
  return ready.map(({row}) => row.id);
}

// The drafts whose time has come (scheduled task, and each reading of the planning). One that can no longer go online
// is back to « Pas publié »; its creator is told the day before the event.
export async function publishDue(env, at = Date.now(), community = null) {
  const rows = await all(env, `SELECT * FROM event_drafts WHERE publish_at IS NOT NULL AND publish_at<=?${community ? ' AND community_id=?' : ''} ORDER BY community_id,publish_at LIMIT 100`,
    at, ...(community ? [community.id] : []));
  let published = 0;
  for (const communityId of new Set(rows.map(row => row.community_id))) {
    const owner = community || await communityById(env, communityId), mine = rows.filter(row => row.community_id === communityId);
    const ready = mine.filter(row => owner && !blocked(env, owner, row, at)), held = mine.filter(row => !ready.includes(row));
    if (held.length) await env.DB.batch(held.map(row => env.DB.prepare('UPDATE event_drafts SET publish_at=NULL,version=version+1 WHERE id=? AND version=?').bind(row.id, row.version)));
    published += (await publishDrafts(env, owner, ready, at)).length;
  }
  return published;
}

// The day before an event still « Pas publié » (or planned to go online too late), its creator gets it in the bell.
export async function remindUnpublished(env, at = Date.now()) {
  const rows = await all(env, `SELECT * FROM event_drafts WHERE reminded_at IS NULL AND starts_at>? AND starts_at<=? AND (publish_at IS NULL OR publish_at>=starts_at) ORDER BY starts_at LIMIT 20`, at, at + DAY);
  for (const row of rows) {
    const input = JSON.parse(row.data);
    await env.DB.prepare('UPDATE event_drafts SET reminded_at=? WHERE id=?').bind(at, row.id).run();
    await notify(env, [{user_id:row.created_by, community_id:row.community_id}], 'planning_unpublished',
      {id:row.id, name:input.name, circuit:input.circuit || input.rounds?.[0]?.circuit || '', community_id:row.community_id}, {departure:{startsAt:row.starts_at}});
  }
  return rows.length;
}
// Drafts never published, a month after their event.
export const purgeDrafts = (env, at = Date.now()) => env.DB.prepare('DELETE FROM event_drafts WHERE last_start<?').bind(at - KEEP_DAYS * DAY).run();

export async function planningApi({path, method, request, env, actor, community}) {
  if (path !== '/api/planning' && !path.startsWith('/api/planning/')) return null;
  requirePermission(actor, 'create_race', 'Le planning est réservé à ceux qui créent les courses de cette communauté.');
  const at = Date.now(), input = method === 'GET' ? null : await body(request, 96000);
  // An official race goes to every community: only the platform managers see it prepared, change it or publish it.
  const allowed = actor.manager ? '' : " AND json_type(data,'$.official') IS NOT 'true'";

  if (path === '/api/planning' && method === 'GET') {
    // The scheduled task publishes to the minute in production; the development site has none.
    const published = await publishDue(env, at, community);
    const rows = await all(env, `SELECT * FROM event_drafts WHERE community_id=?${allowed} ORDER BY starts_at,created_at LIMIT ${MAX_DRAFTS}`, community.id);
    return json({drafts:rows.map(row => shownDraft(env, community, row, actor.user.id)), models:await models(env, community, actor.user.id), published});
  }
  if (path === '/api/planning/publish' && method === 'POST') {
    const ids = Array.isArray(input.ids) ? [...new Set(input.ids.map(String))] : [];
    if (!ids.length || ids.length > MAX_DRAFTS) fail(400, 'Choisis ce que tu veux publier.');
    const rows = await all(env, `SELECT * FROM event_drafts WHERE community_id=? AND id IN (SELECT value FROM json_each(?))${allowed} ORDER BY starts_at`, community.id, JSON.stringify(ids));
    if (rows.length !== ids.length) fail(409, 'Le planning a changé. Actualise avant de réessayer.');
    // `at`: null takes the date off, a time (ms) sets it, « now » publishes.
    if (input.at !== null) {
      const problem = rows.map(row => blocked(env, community, row, input.at === 'now' ? at : Number(input.at))).find(Boolean);
      if (problem) fail(400, problem);
    }
    if (input.at === 'now') return json({published:(await publishDrafts(env, community, rows, at)).length});
    const when = input.at === null ? null : Number(input.at);
    if (when !== null && (!Number.isInteger(when) || when <= at || when > at + 400 * DAY)) fail(400, 'Choisis un moment à venir.');
    await env.DB.batch(rows.map(row => env.DB.prepare('UPDATE event_drafts SET publish_at=?,version=version+1,updated_at=? WHERE id=? AND version=?').bind(when, at, row.id, row.version)));
    return json({ok:true});
  }
  if (path === '/api/planning' && method === 'POST') {
    const {data, raw} = readDraft(env, community, input.event, {manager:actor.manager});
    if (lastStart(data.departures) <= at) fail(400, 'Choisis un jour et une heure à venir.');
    const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM event_drafts WHERE community_id=?').bind(community.id).first())?.n || 0;
    if (count >= MAX_DRAFTS) fail(400, `Le planning garde au plus ${MAX_DRAFTS} events pas publiés.`);
    const draftId = id();
    await env.DB.prepare('INSERT INTO event_drafts(id,community_id,created_by,data,starts_at,last_start,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
      .bind(draftId, community.id, actor.user.id, JSON.stringify(raw), data.departures[0].startsAt, lastStart(data.departures), at, at).run();
    return json({id:draftId}, 201);
  }
  const one = path.match(/^\/api\/planning\/([a-f0-9-]{36})$/);
  if (!one || !['PATCH', 'DELETE'].includes(method)) fail(404, 'Action introuvable.');
  const row = await env.DB.prepare(`SELECT * FROM event_drafts WHERE id=? AND community_id=?${allowed}`).bind(one[1], community.id).first();
  if (!row) fail(404, 'Cet event n’est plus dans le planning.');
  if (input.version !== row.version) fail(409, 'Cet event a changé. Actualise avant de réessayer.');
  let result;
  if (method === 'DELETE') result = await env.DB.prepare('DELETE FROM event_drafts WHERE id=? AND version=?').bind(row.id, row.version).run();
  else {
    const {data, raw} = readDraft(env, community, input.event, {manager:actor.manager});
    if (lastStart(data.departures) <= at) fail(400, 'Choisis un jour et une heure à venir.');
    result = await env.DB.prepare('UPDATE event_drafts SET data=?,starts_at=?,last_start=?,reminded_at=CASE WHEN starts_at=? THEN reminded_at ELSE NULL END,version=version+1,updated_at=? WHERE id=? AND version=?')
      .bind(JSON.stringify(raw), data.departures[0].startsAt, lastStart(data.departures), data.departures[0].startsAt, at, row.id, row.version).run();
  }
  if (!result.meta.changes) fail(409, 'Cet event a changé. Actualise avant de réessayer.');
  return json({id:row.id});
}
