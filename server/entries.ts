import type {Actor, Community, Env, Form, Row} from './types.ts';
import {
  HttpError,
  fail,
  hash,
  id,
  now,
  registrationParticipant,
  registrationSelect,
  communityName,
  token,
  validateRegistration
} from './core.ts';
import {OFFICIAL, actingCommunity, can, canManageRegistration, departureById, requireShown} from './api-shared.ts';
import {requirePermission} from './access.ts';
import {botRecapSettings} from './recap-discord.ts';
import {parseLayout} from './discord-layout.ts';
import {entryStreamEndWrong} from '../shared/stream.ts';
import {eventMinutes} from '../shared/duration.ts';
import {deletePendingCrewAdded} from './api-crews.ts';
import {crewPilots, departurePilots, notify} from './notifications.ts';

// « Je streame ce départ »: {stream:{start:'20:00', end:'23:00'}} or {stream:null}.
export function registrationStream(input: Form, event: Row) {
  const raw = input?.stream,
    clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!raw) return {time: '', end: ''};
  if (!clock.test(raw.start || '') || (raw.end && !clock.test(raw.end))) fail(400, 'Heures du stream invalides.');
  if (entryStreamEndWrong(raw.start, raw.end, eventMinutes(event))) fail(400, 'La fin du stream doit être après son début.');
  return {time: raw.start, end: raw.end || ''};
}
// Who can say it: an admin, or the community's streamer (his name here = « Nom du streamer » of Admin › Discord).
export function isStreamer(name: string, settings: Row | null) {
  const streamer = String(parseLayout(settings?.layout)?.streamName || '')
    .trim()
    .toLowerCase();
  return (
    Boolean(streamer) &&
    String(name || '')
      .trim()
      .toLowerCase() === streamer
  );
}
export async function mayStream(env: Env, who: Actor, community: Community, actor: Actor) {
  if (can(who, 'admin')) return true;
  if (!actor.user) return false;
  const settings = await botRecapSettings(env, community).catch(() => null);
  return isStreamer((await communityName(env, actor.user.id, community.id)) || actor.user.name, settings);
}

const MAX_CHANGES = 200;
const objects = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : []);

// PUT /api/races/:id/entries (Nathan 2026-12-22): everything ONE pilot changes on an endurance, his categories and his
// starts, in one transaction (all of it is saved, or nothing) and one notification to each of the other pilots.
//   items:  [{id?, version?, departureId, category, status, cars, carAny, preferredPilot, comment, soloDriver, stream?}]
//   remove: [{id, version}]
export async function saveEntries({
  env,
  actor,
  community,
  event,
  input
}: {
  env: Env;
  actor: Actor;
  community: Community;
  event: Row;
  input: Form;
}) {
  if ((event.format || 'endurance') === 'solo') fail(400, 'Cette inscription est réservée aux endurances.');
  const items = objects(input.items),
    remove = objects(input.remove);
  if (!items.length && !remove.length) fail(400, 'Rien à enregistrer.');
  if (items.length + remove.length > MAX_CHANGES) fail(400, 'Trop de changements à la fois.');
  const wanted = [...items.filter(item => item.id), ...remove],
    added = items.filter(item => !item.id);
  if (new Set(wanted.map(item => item.id)).size !== wanted.length) fail(400, 'Une inscription est envoyée deux fois.');
  const saved: Row[] = wanted.length
    ? (
        await env.DB.prepare(registrationSelect + ' WHERE r.event_id=? AND r.id IN (SELECT value FROM json_each(?))')
          .bind(event.id, JSON.stringify(wanted.map(item => item.id)))
          .all()
      ).results
    : [];
  const byId = new Map(saved.map(reg => [reg.id, reg])),
    first = saved[0];
  // The community of the entry: the one of his entries, else the one he chose (official race), else the site's.
  if (
    !first &&
    input.communityId &&
    input.communityId !== community.id &&
    (input.forOther === true || input.participantUserId || input.participantId)
  )
    fail(400, 'Un autre pilote s’inscrit dans la communauté du site.');
  const {community: here, actor: who} = await actingCommunity(env, actor, community, first ? first.community_id : input.communityId, event);
  for (const item of wanted) {
    const reg = byId.get(item.id);
    if (!reg) fail(404, 'Inscription introuvable. Actualise la page.');
    if (reg.community_id !== here.id || reg.participant_id !== first.participant_id) fail(400, 'Un seul pilote à la fois.');
    if (!canManageRegistration(reg, who)) fail(403, 'Tu n’as pas l’autorisation de modifier cette inscription.');
    if (item.version !== reg.version) fail(409, 'Cette inscription a changé. Actualise la page.');
    if (item.category !== undefined && item.category !== reg.category) fail(400, 'Une inscription garde sa catégorie.');
    if (departureById(event, reg.departure_id).startsAt <= Date.now())
      fail(409, 'Ce départ est passé. Les inscriptions sont verrouillées.');
  }
  if (added.length && !first) requireShown(event, here);
  if (added.length && event.official_schedule_status) fail(409, 'Les inscriptions sont suspendues pour cette course iRacing.');
  const realTimes = JSON.parse(event.departures).some((d: Row) => !d.tbd && d.startsAt > Date.now());
  for (const item of added) {
    const departure = departureById(event, item.departureId);
    if (departure.startsAt <= Date.now()) fail(409, 'Ce départ est passé. Les inscriptions sont fermées.');
    if (departure.tbd && realTimes) fail(409, 'Les horaires sont connus : choisis l’un d’eux.');
  }
  const forOther = first
    ? first.participant_user_id !== actor.user?.id || !actor.user
    : input.forOther === true || Boolean(input.participantUserId);
  if (added.length) {
    if (forOther)
      requirePermission(who, 'manage_registrations', 'Tu n’as pas l’autorisation d’inscrire un autre pilote dans cette communauté.');
    else requirePermission(who, 'endurance', 'Tu n’as pas l’autorisation de t’inscrire aux endurances de cette communauté.');
  }
  // A pilot linked to Discord keeps the name he has there.
  let name = first?.participant_user_id
    ? (await communityName(env, first.participant_user_id, here.id)) || first.participant_name
    : input.name || first?.participant_name;
  const entries = items.map(item => ({
    item,
    reg: item.id ? byId.get(item.id) : null,
    data: validateRegistration({...item, name}, event) as Row
  }));
  const participant = first
    ? {id: first.participant_id, user_id: first.participant_user_id, guest_hash: first.participant_guest_hash}
    : (await registrationParticipant(env, who, input, entries[0].data, here))!;
  name = first ? entries[0]?.data.name || first.participant_name : input.participantId ? participant.name : entries[0].data.name;
  const nameKey = String(name).normalize('NFKC').toLocaleLowerCase('fr-FR'),
    userId = participant.user_id || null;
  // Official race: a Discord account enters a start once, whatever the community.
  if (
    added.length &&
    userId &&
    event.community_id === OFFICIAL &&
    (await env.DB.prepare(
      'SELECT 1 FROM registrations WHERE event_id=? AND user_id=? AND community_id<>? AND departure_id IN (SELECT value FROM json_each(?)) LIMIT 1'
    )
      .bind(event.id, userId, here.id, JSON.stringify(added.map(item => item.departureId)))
      .first())
  )
    fail(
      409,
      forOther
        ? 'Ce pilote est déjà inscrit à ce départ avec une autre de ses communautés.'
        : 'Tu es déjà inscrit à ce départ avec une autre de tes communautés : modifie ton inscription depuis son site.'
    );
  const streams = !forOther && items.some(item => item.stream !== undefined) && (await mayStream(env, who, here, actor));
  // Read before the change: the starts he is already on (the others were told the first time) and the crews he leaves.
  const before = new Set(
    (
      await env.DB.prepare(
        "SELECT DISTINCT departure_id FROM registrations WHERE event_id=? AND participant_id=? AND status!='unavailable'"
      )
        .bind(event.id, participant.id)
        .all()
    ).results.map((row: Row) => row.departure_id)
  );
  const leftCrews: Row[] = remove.length
    ? (
        await env.DB.prepare(
          'SELECT DISTINCT c.id,c.name,c.departure_id FROM crew_members cm JOIN crews c ON c.id=cm.crew_id WHERE cm.registration_id IN (SELECT value FROM json_each(?))'
        )
          .bind(JSON.stringify(remove.map(item => item.id)))
          .all()
      ).results
    : [];

  const ids: string[] = [],
    at = now(),
    guestHash = userId ? null : participant.guest_hash || (await hash(token()));
  // One transaction. Its first statement fails, and nothing is written, when the race or an entry changed meanwhile.
  const statements = [
    env.DB.prepare(
      `SELECT CASE WHEN (SELECT version FROM events WHERE id=?) IS NOT ? OR (SELECT COUNT(*) FROM json_each(?) j JOIN registrations r
    ON r.id=json_extract(j.value,'$.id') AND r.version=json_extract(j.value,'$.version'))<>? THEN json('entries_changed') END`
    ).bind(event.id, event.version, JSON.stringify(wanted.map(({id, version}) => ({id, version}))), wanted.length)
  ];
  if (remove.length)
    statements.push(
      env.DB.prepare('DELETE FROM registrations WHERE id IN (SELECT value FROM json_each(?))').bind(
        JSON.stringify(remove.map(item => item.id))
      )
    );
  for (const {item, reg, data} of entries) {
    const entryId = reg?.id || id();
    ids.push(entryId);
    if (reg)
      statements.push(
        env.DB.prepare(
          'UPDATE registrations SET name=?,name_key=?,car=?,car_preferences=?,car_any=?,status=?,preferred_pilot=?,comment=?,solo_driver=?,version=version+1 WHERE id=?'
        ).bind(
          name,
          nameKey,
          data.car,
          JSON.stringify(data.cars),
          data.carAny ? 1 : 0,
          data.status,
          data.preferredPilot,
          data.comment || '',
          data.soloDriver ? 1 : 0,
          entryId
        )
      );
    else
      statements.push(
        env.DB.prepare(
          `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,guest_hash,name,name_key,category,car,car_preferences,car_any,status,preferred_pilot,comment,created_at,participant_id,solo_driver,community_id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          entryId,
          event.id,
          item.departureId,
          userId,
          actor.user?.id || null,
          guestHash,
          name,
          nameKey,
          data.category,
          data.car,
          JSON.stringify(data.cars),
          data.carAny ? 1 : 0,
          data.status,
          data.preferredPilot,
          data.comment || '',
          at,
          participant.id,
          data.soloDriver ? 1 : 0,
          here.id
        )
      );
    if (streams && item.stream !== undefined) {
      const stream = registrationStream(item, event);
      statements.push(
        env.DB.prepare('UPDATE registrations SET stream_time=?,stream_end=? WHERE id=?').bind(stream.time, stream.end, entryId)
      );
    }
  }
  if (entries.length) statements.push(env.DB.prepare('UPDATE participants SET name=? WHERE id=?').bind(name, participant.id));
  if (userId && entries.some(({data}) => data.status !== 'unavailable'))
    statements.push(
      env.DB.prepare('DELETE FROM event_absences WHERE event_id=? AND user_id=? AND community_id=?').bind(event.id, userId, here.id)
    );
  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (error instanceof HttpError || !/malformed JSON/i.test(String((error as Error)?.message))) throw error;
    fail(409, 'Les données ont changé. Actualise avant de réessayer.');
  }

  // Each of the other pilots is told once, whatever the number of categories and starts.
  const told = new Set<string>([actor.user?.id, userId].filter(Boolean) as string[]);
  const fresh = entries.filter(({reg, data}) => !reg && data.status !== 'unavailable');
  for (const departureId of new Set(fresh.map(({item}) => item.departureId))) {
    if (before.has(departureId)) continue;
    const pilots = (await departurePilots(env, event.id, departureId, here.id)).filter(pilot => !told.has(pilot.user_id));
    pilots.forEach(pilot => told.add(pilot.user_id));
    const category = fresh
      .filter(({item}) => item.departureId === departureId)
      .map(({data}) => data.category)
      .join(', ');
    if (pilots.length) await notify(env, pilots, 'entry', event, {departure: departureById(event, departureId), pilot: name, category});
  }
  const own = userId ? [{user_id: userId, community_id: here.id}] : [];
  if (own.length && forOther && fresh.length)
    await notify(env, own, 'entered_by', event, {
      departure: departureById(event, fresh[0].item.departureId),
      by: actor.user!.name,
      category: [...new Set(fresh.map(({data}) => data.category))].join(', ')
    });
  // He leaves a crew, or someone else takes him off.
  for (const crew of leftCrews) {
    if (userId) await deletePendingCrewAdded(env, String(crew.id), now(), userId);
    await notify(env, await crewPilots(env, crew.id), 'withdrawn', event, {
      departure: departureById(event, crew.departure_id),
      skip: [actor.user?.id, userId],
      pilot: name,
      crewName: crew.name
    });
  }
  if (own.length && forOther && remove.length && !items.length)
    await notify(env, own, 'removed_by', event, {
      departure: departureById(event, byId.get(remove[0].id)!.departure_id),
      by: actor.user?.name || '',
      category: [...new Set(remove.map(item => byId.get(item.id)!.category))].join(', ')
    });
  return {ok: true, ids};
}
