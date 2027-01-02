// Crews and crew requests: « Demander un équipage », create, join, edit, delete (called by server/worker.ts).
import type {Actor, ApiCall, Community, Env, Form, Row} from './types.ts';
import {LEGACY_CAR_ALIASES, fail, now, id, json, personal, registrationSelect, body, text} from './core.ts';
import {catalogForGame, gameForEvent, lmp2Car} from '../shared/catalog.ts';
import {requirePermission, crewOrganisers} from './access.ts';
import {postCrewRequestCard, decideCrewRequestCard, deleteCrewRequestCard} from './crew-request-discord.ts';
import {notify, crewPilots, COMPOSE_GRACE_SECONDS} from './notifications.ts';
import {closeDeletedCrewDiscord} from './crew-discord.ts';
import {eventById, actingCommunity, departureById, slotFor, can} from './api-shared.ts';
import {makeCrewEntryUndo, readCrewEntryUndo} from './crew-entry-undo.ts';

const entryStates = async (env: Env, ids: string[]) =>
  (
    (await env.DB.prepare('SELECT * FROM crews WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all()).results || []
  ).map(row => ({id: row.id, version: row.version, gameEntered: Boolean(row.game_entered), gameReview: Boolean(row.game_review)}));

const composeData = (crewId: string, car: string, composing: boolean) => ({
  crewId,
  ...(car ? {car} : {}),
  ...(composing ? {readyAt: now() + COMPOSE_GRACE_SECONDS} : {})
});
const pendingCrewAddedUsers = async (env: Env, crewId: string, at: number): Promise<string[]> =>
  (
    (
      await env.DB.prepare(
        `SELECT DISTINCT user_id FROM notifications
        WHERE kind='crew_added' AND read_at IS NULL AND json_extract(data,'$.crewId')=? AND COALESCE(json_extract(data,'$.readyAt'),0)>?`
      )
        .bind(crewId, at)
        .all()
        .catch(() => null)
    )?.results || []
  ).map((row: Row) => String(row.user_id));
export const deletePendingCrewAdded = async (env: Env, crewId: string, at: number, userId?: string | null) => {
  const result = await (
    userId
      ? env.DB.prepare(
          `DELETE FROM notifications
          WHERE kind='crew_added' AND read_at IS NULL AND user_id=? AND json_extract(data,'$.crewId')=? AND COALESCE(json_extract(data,'$.readyAt'),0)>?`
        ).bind(userId, crewId, at)
      : env.DB.prepare(
          `DELETE FROM notifications
          WHERE kind='crew_added' AND read_at IS NULL AND json_extract(data,'$.crewId')=? AND COALESCE(json_extract(data,'$.readyAt'),0)>?`
        ).bind(crewId, at)
  )
    .run()
    .catch(() => null);
  return Number(result?.meta?.changes || 0);
};
// Car of a crew: none (in LMP2: its only car), or one of the catalog's cars of its category (older names accepted and renamed).
function crewCar(input: Form, event: Row) {
  if (input.car == null || input.car === '') return lmp2Car(input.category);
  const car = LEGACY_CAR_ALIASES.get(input.car) || text(input.car, 100, 'Voiture');
  if (!catalogForGame(gameForEvent(event)).cars[input.category]?.includes(car))
    fail(400, 'Choisis une voiture proposée pour cette catégorie.');
  return car;
}
export function categoryCrewManaged(event: Row, community: Community, at = Date.now()) {
  return (
    community?.modules?.categoryEntry === true &&
    (event.format || 'endurance') !== 'solo' &&
    JSON.parse(event.departures || '[]').filter((d: Row) => !d.tbd && Number(d.startsAt) > at).length > 1
  );
}
export function canManageCrew(crew: Row, actor: Actor) {
  return can(actor, 'crews') || Boolean(actor.user && crew?.owner_user_id === actor.user!.id);
}
// `community`: the site's community. An entry of another of the player's communities (on an official race) is shown
// with its community, and is changed on that community's site only.
// `perms`: the player's permissions in each of his other communities; `official`: ids of the official races, whose
// entries all show their community (logo or short name).
// Placed in a crew, the pilot leaves his other categories on that start, and his other starts of the race on the same
// day where he has no crew (Nathan 2026-11-09: a pilot stayed entered on the other start of the day); with
// « Inscription par catégorie », all his other starts. Run in a batch right after the crew_members insert.
const leaveOtherStarts = `DELETE FROM registrations WHERE changes()=1 AND id!=? AND event_id=? AND participant_id=? AND community_id=? AND (departure_id=?
  OR (departure_id IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM crew_members cm WHERE cm.registration_id=registrations.id)))`;
const parisDay = (timestamp: number) =>
  new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'}).format(
    new Date(Number(timestamp))
  );
function startsToLeave(event: Row, departure: Row, community: Community) {
  const all = community?.modules?.categoryEntry === true;
  return JSON.stringify(
    JSON.parse(event.departures || '[]')
      .filter((item: Row) => item.id !== departure.id && (all || parisDay(item.startsAt) === parisDay(departure.startsAt)))
      .map((item: Row) => item.id)
  );
}

// « Demander un équipage »: a pilot's request is answered as soon as he is placed in a crew, whatever the way
// (« Créer cet équipage », pilots ticked on the « Équipages » page, « Ajouter à… »): he is told and the Discord card
// turns green. Returns true when a request was answered.
async function acceptCrewRequests(env: Env, community: Community, registrationId: string, crewId: string, actor: Actor) {
  // Never blocks placing the pilot (a database without migration 0091 has no request to answer).
  const rows =
    (
      await env.DB.prepare(
        `SELECT * FROM crew_requests WHERE community_id=? AND status='pending' AND json_extract(registration_ids,'$[0]')=?`
      )
        .bind(community.id, registrationId)
        .all()
        .catch(() => null)
    )?.results || [];
  let answered = false;
  for (const row of rows) {
    const done = await env.DB.prepare(
      `UPDATE crew_requests SET status='accepted',decided_by=?,decided_at=? WHERE id=? AND status='pending'`
    )
      .bind(actor.user!.id, now(), row.id)
      .run();
    if (!done.meta.changes) continue;
    answered = true;
    const [event, crew] = await Promise.all([
      env.DB.prepare('SELECT * FROM events WHERE id=?').bind(row.event_id).first(),
      env.DB.prepare('SELECT name FROM crews WHERE id=?').bind(crewId).first()
    ]);
    if (event)
      await notify(env, [{user_id: row.user_id, community_id: community.id}], 'crew_request_accepted', event, {
        departure: JSON.parse(event.departures).find((item: Row) => item.id === row.departure_id) || null,
        skip: [actor.user!.id],
        crewName: crew?.name || row.name,
        by: actor.user!.name
      });
    await decideCrewRequestCard(env, community, row, {status: 'accepted', by: actor.user!.name, crewId});
  }
  return answered;
}

export async function listCrewRequests(env: Env, actor: Actor, community: Community) {
  if (!actor.user) return [];
  const organiser = can(actor, 'crews');
  const rows =
    (
      await env.DB.prepare(
        `SELECT q.*, COALESCE(NULLIF(m.nickname,''),u.name) AS requester, e.name AS event_name, e.circuit AS event_circuit, e.sim AS event_sim, e.departures AS event_departures
    FROM crew_requests q JOIN events e ON e.id=q.event_id JOIN users u ON u.id=q.user_id
    LEFT JOIN memberships m ON m.community_id=q.community_id AND m.user_id=q.user_id
    WHERE q.community_id=? AND q.status='pending' AND (?=1 OR q.user_id=?)
      AND EXISTS (SELECT 1 FROM registrations r WHERE r.id=json_extract(q.registration_ids,'$[0]') AND r.status!='unavailable'
        AND NOT EXISTS (SELECT 1 FROM crew_members cm WHERE cm.registration_id=r.id))
    ORDER BY q.created_at`
      )
        .bind(community.id, organiser ? 1 : 0, actor.user!.id)
        .all()
    ).results || [];
  // Still useful: its start is to come and its pilot is still entered without a crew.
  const open = rows.filter(
    (row: Row) => Number(JSON.parse(row.event_departures || '[]').find((item: Row) => item.id === row.departure_id)?.startsAt) > Date.now()
  );
  return open.map((row: Row) => ({
    id: row.id,
    eventId: row.event_id,
    departureId: row.departure_id,
    eventName: row.event_name,
    game: gameForEvent({circuit: row.event_circuit, sim: row.event_sim}),
    name: row.name,
    category: row.category,
    car: row.car || '',
    registrationIds: JSON.parse(row.registration_ids || '[]'),
    requester: row.requester,
    mine: row.user_id === actor.user!.id,
    createdAt: row.created_at
  }));
}

// Answers the request when it is about a crew or a crew request, else null.
export async function crewsApi({path, method, request, env, actor, community}: ApiCall) {
  // « Demander un équipage » (migration 0091): a pilot without « Équipages » proposes a crew on his start; the
  // organisers see the requests on the « Équipages » page, create the crew or refuse it.
  const requestCreate = path.match(/^\/api\/events\/([a-f0-9-]{36})\/departures\/([a-f0-9-]{36})\/crew-requests$/);
  const requestRoute = path.match(/^\/api\/crew-requests\/([a-f0-9-]{36})\/(accept|refuse|cancel)$/);
  if (path === '/api/crew-requests' && method === 'GET') return json({requests: await listCrewRequests(env, actor, community)});
  if (requestCreate && method === 'POST') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord pour demander un équipage.');
    const input = await body(request);
    const event = await eventById(env, requestCreate[1], community);
    if (event.official_schedule_status) fail(409, 'Les demandes sont suspendues pour cette course iRacing.');
    if ((event.format || 'endurance') === 'solo') fail(409, 'Les événements n’ont pas d’équipage.');
    const departure = departureById(event, requestCreate[2]);
    if (categoryCrewManaged(event, community) && !can(actor, 'crews'))
      fail(403, 'Les responsables composent les équipages de cette course.');
    if (departure.startsAt <= Date.now()) fail(409, 'Ce départ est passé.');
    if (!JSON.parse(event.categories).includes(input.category)) fail(400, 'Choisis une catégorie de cet événement.');
    const name = text(input.name, 60, 'Nom de l’équipage'),
      car = crewCar(input, event);
    const regs =
      (
        await env.DB.prepare(
          registrationSelect +
            ` WHERE r.event_id=? AND r.departure_id=? AND r.community_id=? AND r.status!='unavailable'
      AND NOT EXISTS (SELECT 1 FROM crew_members cm WHERE cm.registration_id=r.id)`
        )
          .bind(event.id, departure.id, community.id)
          .all()
      ).results || [];
    const own = regs.find((reg: Row) => personal(reg, actor) && reg.category === input.category);
    if (!own) fail(409, 'Inscris-toi d’abord sur ce départ dans cette catégorie, sans équipage.');
    const wanted = Array.isArray(input.registrationIds) ? input.registrationIds.slice(0, 12) : [];
    const mates = wanted
      .map(item => regs.find((reg: Row) => reg.id === item && reg.category === input.category && reg.id !== own.id))
      .filter(reg => reg !== undefined);
    if (mates.length !== wanted.filter(item => item !== own.id).length)
      fail(409, 'Un coéquipier choisi n’est plus libre dans cette catégorie. Actualise la page.');
    const requestId = id();
    // A new request replaces the pilot's last one on this start: its Discord card goes too.
    const replaced = await env.DB.prepare(`SELECT * FROM crew_requests WHERE user_id=? AND departure_id=? AND status='pending'`)
      .bind(actor.user!.id, departure.id)
      .first();
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM crew_requests WHERE user_id=? AND departure_id=? AND status='pending'`).bind(
        actor.user!.id,
        departure.id
      ),
      env.DB.prepare(
        `INSERT INTO crew_requests(id,community_id,event_id,departure_id,user_id,name,category,car,registration_ids,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        requestId,
        community.id,
        event.id,
        departure.id,
        actor.user!.id,
        name,
        input.category,
        car || null,
        JSON.stringify([own.id, ...mates.map(reg => reg.id)]),
        now()
      )
    ]);
    await notify(env, await crewOrganisers(env, community), 'crew_request', event, {
      departure,
      skip: [actor.user!.id],
      pilot: own.participant_name || own.name,
      crewName: name,
      departureId: departure.id
    });
    await deleteCrewRequestCard(env, replaced);
    await postCrewRequestCard(env, community, requestId);
    return json({id: requestId}, 201);
  }
  if (requestRoute && method === 'POST') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
    const input = await body(request);
    const row = await env.DB.prepare(`SELECT * FROM crew_requests WHERE id=? AND community_id=?`)
      .bind(requestRoute[1], community.id)
      .first();
    const action = requestRoute[2];
    // Already accepted when its pilot joined the crew (acceptCrewRequests): the Discord card shows the full crew.
    if (row?.status === 'accepted' && action === 'accept' && can(actor, 'crews')) {
      let verifiedCrewId = '';
      if (input.crewId) {
        const verifiedCrew = /^[a-f0-9-]{36}$/.test(input.crewId)
          ? await env.DB.prepare('SELECT id FROM crews WHERE id=? AND event_id=? AND community_id=?')
              .bind(input.crewId, row.event_id, community.id)
              .first()
          : null;
        if (!verifiedCrew) fail(404, 'Équipage introuvable.');
        verifiedCrewId = input.crewId;
      }
      await decideCrewRequestCard(env, community, row, {status: 'accepted', by: actor.user!.name, crewId: verifiedCrewId});
      return json({ok: true});
    }
    if (row?.status !== 'pending') fail(404, 'Cette demande a déjà été traitée. Actualise la page.');
    if (action === 'cancel') {
      if (row.user_id !== actor.user!.id) fail(403, 'Seul le pilote qui l’a faite annule sa demande.');
      await env.DB.prepare('DELETE FROM crew_requests WHERE id=?').bind(row.id).run();
      await deleteCrewRequestCard(env, row);
      return json({ok: true});
    }
    requirePermission(actor, 'crews', 'Seuls les organisateurs traitent les demandes d’équipage.');
    const event = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(row.event_id).first();
    let crewName = row.name;
    if (action === 'accept') {
      const crew = /^[a-f0-9-]{36}$/.test(input.crewId || '')
        ? await env.DB.prepare('SELECT name FROM crews WHERE id=? AND event_id=? AND community_id=?')
            .bind(input.crewId, row.event_id, community.id)
            .first()
        : null;
      if (!crew) fail(409, 'Crée d’abord l’équipage de cette demande.');
      crewName = crew.name;
    }
    await env.DB.prepare(`UPDATE crew_requests SET status=?,decided_by=?,decided_at=? WHERE id=? AND status='pending'`)
      .bind(action === 'accept' ? 'accepted' : 'refused', actor.user!.id, now(), row.id)
      .run();
    if (event)
      await notify(
        env,
        [{user_id: row.user_id, community_id: community.id}],
        action === 'accept' ? 'crew_request_accepted' : 'crew_request_refused',
        event,
        {
          departure: JSON.parse(event.departures).find((item: Row) => item.id === row.departure_id) || null,
          skip: [actor.user!.id],
          crewName,
          by: actor.user!.name
        }
      );
    await decideCrewRequestCard(env, community, row, {
      status: action === 'accept' ? 'accepted' : 'refused',
      by: actor.user!.name,
      crewId: input.crewId
    });
    return json({ok: true});
  }
  const crewCreate = path.match(/^\/api\/events\/([a-f0-9-]{36})\/departures\/([a-f0-9-]{36})\/crews$/);
  const crewRoute = path.match(/^\/api\/crews\/([a-f0-9-]{36})(?:\/members(?:\/([a-f0-9-]{36}))?)?$/);
  if ((crewCreate && method === 'POST') || (crewRoute && ['POST', 'PATCH', 'DELETE'].includes(method))) {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord pour gérer un équipage.');
    const input = await body(request);
    // A crew of the site's community, or of another of the player's communities on an official race (a new one:
    // the community chosen at its first step). Its community's rights apply.
    const crew = crewRoute
      ? await env.DB.prepare(
          `SELECT * FROM crews c WHERE id=? AND (community_id=? OR EXISTS (SELECT 1 FROM events oe WHERE oe.id=c.event_id AND oe.community_id='official'))`
        )
          .bind(crewRoute[1], community.id)
          .first()
      : null;
    if (crewRoute && !crew) fail(404, 'Équipage introuvable.');
    const event = await eventById(env, crew?.event_id || crewCreate![1], community);
    if (crewCreate && event.official_schedule_status) fail(409, 'Les inscriptions sont suspendues pour cette course iRacing.');
    const {community: here, actor: who} = await actingCommunity(env, actor, community, crew ? crew.community_id : input.communityId, event);
    if ((event.format || 'endurance') === 'solo') fail(409, 'Les événements n’ont pas d’équipage.');
    const departure = departureById(event, crew?.departure_id || crewCreate![2]);
    if (departure.startsAt <= Date.now()) fail(409, 'Ce départ est passé. Les équipages sont verrouillés.');
    if (crew && input.version !== crew.version) fail(409, 'Cet équipage a changé. Actualise avant de réessayer.');
    const membership = crewRoute && path.includes('/members');
    if (membership && crew) {
      if (method === 'POST' && !crewRoute[2]) {
        const manager = canManageCrew(crew, who);
        if ((crew.game_entered || crew.game_review) && (input.selfJoin === true || !manager))
          fail(409, 'Cet équipage est déjà inscrit dans le jeu.');
        if (input.selfJoin === true && !manager && categoryCrewManaged(event, here))
          fail(403, 'Les responsables composent les équipages de cette course.');
        if (!/^[a-f0-9-]{36}$/.test(input.registrationId || '')) fail(400, 'Sélectionne un pilote inscrit.');
        const selected = await env.DB.prepare(registrationSelect + ' WHERE r.id=? AND r.community_id=?')
          .bind(input.registrationId, here.id)
          .first();
        if (!selected || selected.event_id !== crew.event_id || selected.departure_id !== crew.departure_id)
          fail(409, 'Ce pilote n’est pas inscrit sur ce départ. Actualise la page.');
        if (selected.category !== crew.category || selected.status === 'unavailable')
          fail(409, 'Cette inscription ne correspond pas à la catégorie de l’équipage.');
        const selfJoin = input.selfJoin === true && personal(selected, actor);
        if (!manager && !selfJoin) fail(403, 'Tu peux uniquement rejoindre un équipage avec ta propre inscription.');
        if (!manager) requirePermission(who, 'endurance', 'Tu n’as pas l’autorisation de rejoindre un équipage dans cette communauté.');
        // Joining never makes a pilot the crew's manager: the organisers (« Équipages ») manage crews (2026-11-01).
        const crewUpdate = env.DB.prepare('UPDATE crews SET version=version+1 WHERE id=? AND version=?').bind(crew.id, input.version);
        const results = await env.DB.batch([
          crewUpdate,
          env.DB.prepare('INSERT INTO crew_members(registration_id,crew_id) SELECT ?,? WHERE changes()=1').bind(
            input.registrationId,
            crew.id
          ),
          env.DB.prepare(leaveOtherStarts).bind(
            selected.id,
            selected.event_id,
            selected.participant_id,
            here.id,
            selected.departure_id,
            startsToLeave(event, departure, here)
          )
        ]);
        if (!results[0].meta.changes) fail(409, 'Cet équipage a changé. Actualise la page.');
        const pilot = selected.participant_name || selected.name;
        await notify(env, await crewPilots(env, crew.id), 'crew_join', event, {
          departure,
          skip: [actor.user!.id, selected.participant_user_id],
          pilot,
          crewName: crew.name
        });
        const answered = await acceptCrewRequests(env, here, selected.id, crew.id, actor);
        if (!selfJoin && !answered && selected.participant_user_id)
          await notify(env, [{user_id: selected.participant_user_id, community_id: here.id}], 'crew_added', event, {
            departure,
            skip: [actor.user!.id],
            crewName: crew.name,
            by: actor.user!.name,
            ...composeData(crew.id, crew.car || '', input.composing === true)
          });
        return json({ok: true, removedRegistrations: results[2].meta.changes, entryStates: await entryStates(env, [crew.id])});
      }
      // Transfer within the same start, category and community. Both versions must match.
      if (method === 'PATCH' && crewRoute[2] && input.targetCrewId) {
        if (!canManageCrew(crew, who)) fail(403, 'Tu ne peux pas gérer cet équipage.');
        const target = await env.DB.prepare(
          'SELECT * FROM crews WHERE id=? AND community_id=? AND event_id=? AND departure_id=? AND category=?'
        )
          .bind(input.targetCrewId, here.id, crew.event_id, crew.departure_id, crew.category)
          .first();
        if (!target || target.id === crew.id) fail(400, 'Choisis un autre équipage compatible.');
        if (!canManageCrew(target, who)) fail(403, 'Tu ne peux pas gérer cet équipage de destination.');
        if (target.version !== input.targetVersion) fail(409, 'L’équipage de destination a changé. Actualise la page.');
        const selected = await env.DB.prepare(registrationSelect + ' WHERE r.id=? AND r.community_id=?')
          .bind(crewRoute[2], here.id)
          .first();
        if (
          !selected ||
          selected.event_id !== crew.event_id ||
          selected.departure_id !== crew.departure_id ||
          selected.category !== crew.category ||
          selected.status === 'unavailable'
        )
          fail(409, 'Ce pilote n’est plus disponible.');
        const member = await env.DB.prepare('SELECT registration_id FROM crew_members WHERE crew_id=? AND registration_id=?')
          .bind(crew.id, selected.id)
          .first();
        if (!member) fail(409, 'Ce pilote ne fait plus partie de cet équipage.');
        const sourceOwner = crew.owner_user_id === selected.participant_user_id && Boolean(crew.owner_user_id);
        const results = await env.DB.batch([
          env.DB.prepare(
            'UPDATE crew_members SET crew_id=? WHERE registration_id=? AND crew_id=? AND EXISTS(SELECT 1 FROM crews WHERE id=? AND version=?) AND EXISTS(SELECT 1 FROM crews WHERE id=? AND version=?)'
          ).bind(target.id, selected.id, crew.id, crew.id, input.version, target.id, input.targetVersion),
          env.DB.prepare(
            `UPDATE crews SET version=version+1,owner_user_id=CASE WHEN ?=1 THEN (
            SELECT p.user_id FROM crew_members cm JOIN registrations r ON r.id=cm.registration_id JOIN participants p ON p.id=r.participant_id
            WHERE cm.crew_id=crews.id AND p.user_id IS NOT NULL ORDER BY r.created_at,r.id LIMIT 1
          ) ELSE owner_user_id END WHERE id=? AND version=? AND changes()=1`
          ).bind(sourceOwner ? 1 : 0, crew.id, input.version),
          env.DB.prepare('UPDATE crews SET version=version+1 WHERE id=? AND version=? AND changes()=1').bind(target.id, input.targetVersion)
        ]);
        if (!results[0].meta.changes) fail(409, 'Un équipage a changé. Actualise la page.');
        const pilot = selected.participant_name || selected.name;
        await notify(env, await crewPilots(env, crew.id), 'crew_leave', event, {
          departure,
          skip: [actor.user!.id, selected.participant_user_id],
          pilot,
          crewName: crew.name
        });
        await notify(env, await crewPilots(env, target.id), 'crew_join', event, {
          departure,
          skip: [actor.user!.id, selected.participant_user_id],
          pilot,
          crewName: target.name
        });
        if (selected.participant_user_id) {
          await deletePendingCrewAdded(env, crew.id, now(), selected.participant_user_id);
          await notify(env, [{user_id: selected.participant_user_id, community_id: here.id}], 'crew_added', event, {
            departure,
            skip: [actor.user!.id],
            crewName: target.name,
            by: actor.user!.name,
            ...composeData(target.id, target.car || '', input.composing === true)
          });
        }
        return json({ok: true, entryStates: await entryStates(env, [crew.id, target.id])});
      }
      if (method === 'DELETE' && crewRoute[2]) {
        const selected = await env.DB.prepare(registrationSelect + ' WHERE r.id=? AND r.community_id=?')
          .bind(crewRoute[2], here.id)
          .first();
        if (!selected) fail(404, 'Inscription introuvable.');
        const member = await env.DB.prepare('SELECT registration_id FROM crew_members WHERE crew_id=? AND registration_id=?')
          .bind(crew.id, selected.id)
          .first();
        if (!member) fail(409, 'Ce pilote ne fait plus partie de cet équipage. Actualise la page.');
        const selfLeave = personal(selected, actor);
        if (!canManageCrew(crew, who) && !selfLeave) fail(403, 'Tu peux uniquement quitter toi-même un équipage.');
        let nextOwner = crew.owner_user_id;
        if (crew.owner_user_id && selected.participant_user_id === crew.owner_user_id) {
          const replacement = await env.DB.prepare(
            `SELECT p.user_id
            FROM crew_members cm
            JOIN registrations r ON r.id=cm.registration_id
            JOIN participants p ON p.id=r.participant_id
            WHERE cm.crew_id=? AND cm.registration_id!=? AND p.user_id IS NOT NULL
            ORDER BY r.created_at,r.id LIMIT 1`
          )
            .bind(crew.id, selected.id)
            .first();
          nextOwner = replacement?.user_id || null;
        }
        const crewUpdate = Object.prototype.hasOwnProperty.call(crew, 'owner_user_id')
          ? env.DB.prepare('UPDATE crews SET version=version+1,game_entered=?,game_review=?,owner_user_id=? WHERE id=? AND version=?').bind(
              selfLeave ? 0 : crew.game_entered,
              selfLeave ? 0 : crew.game_review,
              nextOwner,
              crew.id,
              input.version
            )
          : env.DB.prepare('UPDATE crews SET version=version+1 WHERE id=? AND version=?').bind(crew.id, input.version);
        const results = await env.DB.batch([
          crewUpdate,
          env.DB.prepare('DELETE FROM crew_members WHERE crew_id=? AND registration_id=? AND changes()=1').bind(crew.id, selected.id)
        ]);
        if (!results[0].meta.changes) fail(409, 'Cet équipage a changé. Actualise la page.');
        const droppedPending = selected.participant_user_id
          ? await deletePendingCrewAdded(env, crew.id, now(), selected.participant_user_id)
          : 0;
        await notify(env, await crewPilots(env, crew.id), 'crew_leave', event, {
          departure,
          skip: [actor.user!.id, selected.participant_user_id],
          pilot: selected.participant_name || selected.name,
          crewName: crew.name
        });
        if (!selfLeave && selected.participant_user_id && !droppedPending)
          await notify(env, [{user_id: selected.participant_user_id, community_id: here.id}], 'crew_removed', event, {
            departure,
            skip: [actor.user!.id],
            crewName: crew.name,
            by: actor.user!.name
          });
        return json({ok: true, entryStates: await entryStates(env, [crew.id])});
      }
      fail(404, 'Action introuvable.');
    }
    if (crew) {
      if (!canManageCrew(crew, who)) fail(403, 'Seul le responsable de cet équipage ou un pilote qui gère les équipages peut le modifier.');
      if (method === 'DELETE') {
        const told = await crewPilots(env, crew.id);
        const result = await env.DB.prepare('DELETE FROM crews WHERE id=? AND version=?').bind(crew.id, input.version).run();
        if (!result.meta.changes) fail(409, 'Cet équipage a changé. Actualise avant de réessayer.');
        const at = now();
        const pendingUsers = await pendingCrewAddedUsers(env, crew.id, at);
        if (pendingUsers.length) await deletePendingCrewAdded(env, crew.id, at);
        await closeDeletedCrewDiscord(env, crew.id).catch(error =>
          console.error('Deleted crew Discord cleanup failed', error instanceof Error ? error.message : 'unknown')
        );
        await notify(env, told, 'crew_deleted', event, {
          departure,
          skip: [actor.user!.id, ...pendingUsers],
          crewName: crew.name,
          by: actor.user!.name
        });
        return json({ok: true});
      }
      if (method !== 'PATCH') fail(404, 'Action introuvable.');
      // Common "Horaire à définir" start: once the official slots are known, the crew picks its start and
      // moves there with its pilots.
      if (input.departureId !== undefined) {
        const target = departure.tbd
          ? slotFor(event, departure, input.departureId)
          : JSON.parse(event.departures || '[]').find((d: Row) => d.id === input.departureId && !d.tbd && d.id !== departure.id);
        if (!target || target.startsAt <= Date.now() || event.official_schedule_status)
          fail(409, 'Choisis un autre départ à venir de cette course.');
        if (!departure.tbd) {
          // A dated move uses the actual target registration, never assumes that old hours apply.
          const source =
            (
              await env.DB.prepare(
                registrationSelect + ' JOIN crew_members cm ON cm.registration_id=r.id WHERE cm.crew_id=? AND r.community_id=?'
              )
                .bind(crew.id, here.id)
                .all()
            ).results || [];
          const targetRows =
            (
              await env.DB.prepare(registrationSelect + ' WHERE r.event_id=? AND r.departure_id=? AND r.community_id=?')
                .bind(event.id, target.id, here.id)
                .all()
            ).results || [];
          const mappings = [],
            unavailable = [],
            unknown = [];
          for (const reg of source) {
            const same = targetRows.filter((row: Row) => row.participant_id === reg.participant_id);
            const match = same.find((row: Row) => row.category === crew.category);
            const name = reg.participant_name || reg.name;
            if (match?.status === 'unavailable' || (!match && same.some((row: Row) => row.status === 'unavailable')))
              unavailable.push(name);
            else if (!match || !match.status) unknown.push(name);
            else
              mappings.push({
                from: reg.id,
                fromVersion: reg.version,
                to: match.id,
                toVersion: match.version,
                participant: reg.participant_id
              });
          }
          if (unavailable.length || unknown.length)
            fail(
              409,
              [
                unavailable.length ? 'Indisponibles : ' + unavailable.join(', ') : '',
                unknown.length ? 'Disponibilités non renseignées dans cette catégorie : ' + unknown.join(', ') : '',
                'Fais confirmer les disponibilités avant de déplacer l’équipage.'
              ]
                .filter(Boolean)
                .join(' · ')
            );
          const snapshot = JSON.stringify(mappings),
            fromIds = JSON.stringify(mappings.map(row => row.from)),
            toIds = JSON.stringify(mappings.map(row => row.to));
          const guard = env.DB.prepare(
            `UPDATE crews SET version=version+1 WHERE id=? AND version=? AND departure_id=?
            AND EXISTS(SELECT 1 FROM events WHERE id=? AND version=?)
            AND (SELECT COUNT(*) FROM crew_members WHERE crew_id=?)=?
            AND NOT EXISTS(SELECT 1 FROM json_each(?) j
              LEFT JOIN registrations a ON a.id=json_extract(j.value,'$.from')
              LEFT JOIN registrations b ON b.id=json_extract(j.value,'$.to')
              WHERE a.id IS NULL OR b.id IS NULL OR a.version!=json_extract(j.value,'$.fromVersion') OR b.version!=json_extract(j.value,'$.toVersion')
              OR NOT EXISTS(SELECT 1 FROM crew_members WHERE crew_id=? AND registration_id=a.id)
              OR b.community_id!=? OR b.event_id!=? OR b.departure_id!=? OR b.category!=? OR b.status='unavailable' OR b.participant_id!=a.participant_id
              OR EXISTS(SELECT 1 FROM crew_members cm JOIN registrations other ON other.id=cm.registration_id WHERE other.event_id=b.event_id AND other.departure_id=b.departure_id AND other.participant_id=b.participant_id))`
          ).bind(
            crew.id,
            input.version,
            departure.id,
            event.id,
            event.version,
            crew.id,
            mappings.length,
            snapshot,
            crew.id,
            here.id,
            event.id,
            target.id,
            crew.category
          );
          const statements = [guard];
          if (mappings.length) {
            statements.push(env.DB.prepare('DELETE FROM crew_members WHERE crew_id=? AND changes()=1').bind(crew.id));
            statements.push(
              env.DB.prepare('UPDATE crews SET departure_id=? WHERE id=? AND version=? AND changes()=?').bind(
                target.id,
                crew.id,
                input.version + 1,
                mappings.length
              )
            );
            statements.push(
              env.DB.prepare('DELETE FROM registrations WHERE id IN (SELECT value FROM json_each(?)) AND changes()=1').bind(fromIds)
            );
            statements.push(
              env.DB.prepare('INSERT INTO crew_members(registration_id,crew_id) SELECT value,? FROM json_each(?) WHERE changes()=?').bind(
                crew.id,
                toIds,
                mappings.length
              )
            );
          } else
            statements.push(
              env.DB.prepare('UPDATE crews SET departure_id=? WHERE id=? AND version=? AND changes()=1').bind(
                target.id,
                crew.id,
                input.version + 1
              )
            );
          const results = await env.DB.batch(statements);
          if (!results[0].meta.changes)
            fail(409, 'L’équipage ou une inscription a changé, ou un pilote est déjà affecté sur le départ choisi. Actualise la page.');
          await notify(env, await crewPilots(env, crew.id), 'crew_start', event, {
            departure: target,
            skip: [actor.user!.id],
            crewName: crew.name,
            by: actor.user!.name
          });
          return json({ok: true, departureId: target.id, entryStates: await entryStates(env, [crew.id])});
        }
        // One atomic batch: the crew assignment guards forbid moving an assigned entry, so the members leave
        // the crew, their entries and the crew move, then they join it again. Every step checks the crew
        // version, so a crew changed in the meantime is left untouched.
        const members = (
          (await env.DB.prepare('SELECT registration_id FROM crew_members WHERE crew_id=?').bind(crew.id).all()).results || []
        ).map((row: Row) => row.registration_id);
        const current = 'EXISTS(SELECT 1 FROM crews WHERE id=? AND version=?)';
        const results = await env.DB.batch([
          env.DB.prepare(`DELETE FROM crew_members WHERE crew_id=? AND ${current}`).bind(crew.id, crew.id, input.version),
          ...members.map((registrationId: string) =>
            env.DB.prepare(`UPDATE registrations SET departure_id=?,version=version+1 WHERE id=? AND ${current}`).bind(
              target.id,
              registrationId,
              crew.id,
              input.version
            )
          ),
          env.DB.prepare('UPDATE crews SET departure_id=?,game_entered=0,version=version+1 WHERE id=? AND version=?').bind(
            target.id,
            crew.id,
            input.version
          ),
          ...members.map((registrationId: string) =>
            env.DB.prepare(
              'INSERT INTO crew_members(registration_id,crew_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM crews WHERE id=? AND version=? AND departure_id=?)'
            ).bind(registrationId, crew.id, crew.id, input.version + 1, target.id)
          )
        ]);
        if (!results[1 + members.length].meta.changes) fail(409, 'Cet équipage a changé. Actualise avant de réessayer.');
        await notify(env, await crewPilots(env, crew.id), 'crew_start', event, {
          departure: target,
          skip: [actor.user!.id],
          crewName: crew.name,
          by: actor.user!.name
        });
        return json({ok: true, departureId: target.id, entryStates: await entryStates(env, [crew.id])});
      }
      if (typeof input.gameEntered === 'boolean' && input.name === undefined && input.category === undefined && input.car === undefined) {
        if (!can(who, 'crews'))
          fail(403, 'Seuls les gestionnaires d’équipages de cette communauté peuvent confirmer ou retirer l’inscription dans le jeu.');
        if (input.gameEntered && event.official_schedule_status) fail(409, 'Les inscriptions sont suspendues.');
        // A signed receipt, valid only for the exact version and roster, restores an earlier confirmation.
        const undo = input.undoToken === undefined ? null : await readCrewEntryUndo(env, input.undoToken);
        if (
          input.undoToken !== undefined &&
          (!undo ||
            undo.actorId !== actor.user!.id ||
            undo.communityId !== here.id ||
            undo.crewId !== crew.id ||
            undo.version !== input.version ||
            undo.entered !== Boolean(crew.game_entered) ||
            undo.review !== Boolean(crew.game_review) ||
            undo.previousEntered !== input.gameEntered)
        )
          fail(409, 'Cette annulation n’est plus disponible. Vérifie la composition de cet équipage.');
        const roster = (
          (await env.DB.prepare('SELECT registration_id FROM crew_members WHERE crew_id=? ORDER BY registration_id').bind(crew.id).all())
            .results || []
        ).map(row => String(row.registration_id));
        if (undo && JSON.stringify(undo.roster) !== JSON.stringify(roster)) fail(409, 'La composition a changé. Vérifie cet équipage.');
        const entered = input.gameEntered,
          review = Boolean(undo?.previousReview) && !entered;
        const previousEntered = Boolean(crew.game_entered),
          previousReview = Boolean(crew.game_review);
        // Protect against cascading registration deletions as well as an explicit version conflict.
        const result = await env.DB.prepare(
          `UPDATE crews SET game_entered=?,game_review=?,version=version+1 WHERE id=? AND version=?
          AND game_entered=? AND game_review=?
          AND (?=0 OR (SELECT COUNT(*) FROM crew_members WHERE crew_id=crews.id)>=?)
          AND (SELECT COUNT(*) FROM crew_members WHERE crew_id=crews.id)=?
          AND NOT EXISTS(SELECT 1 FROM crew_members cm WHERE cm.crew_id=crews.id AND cm.registration_id NOT IN (SELECT value FROM json_each(?)))`
        )
          .bind(
            entered ? 1 : 0,
            review ? 1 : 0,
            crew.id,
            input.version,
            previousEntered ? 1 : 0,
            previousReview ? 1 : 0,
            entered ? 1 : 0,
            undo || input.singlePilotConfirmed === true ? 1 : 2,
            roster.length,
            JSON.stringify(roster)
          )
          .run();
        if (!result.meta.changes)
          fail(409, 'Vérifie la composition de cet équipage. Pour un seul pilote, une confirmation supplémentaire est nécessaire.');
        if (entered && !undo)
          await env.DB.prepare(
            `UPDATE notifications SET data=json_remove(data,'$.readyAt')
            WHERE kind='crew_added' AND read_at IS NULL AND json_extract(data,'$.crewId')=? AND COALESCE(json_extract(data,'$.readyAt'),0)>?`
          )
            .bind(crew.id, now())
            .run()
            .catch(() => null);
        if (entered && !previousEntered && !undo)
          await notify(env, await crewPilots(env, crew.id), 'crew_entered', event, {
            departure,
            skip: [actor.user!.id],
            crewName: crew.name,
            by: actor.user!.name
          });
        const version = Number(input.version) + 1;
        const undoToken =
          !undo && (previousEntered !== entered || previousReview !== review)
            ? await makeCrewEntryUndo(env, {
                actorId: actor.user!.id,
                communityId: here.id,
                crewId: crew.id,
                version,
                entered,
                review,
                previousEntered,
                previousReview,
                roster
              }).catch(() => null)
            : null;
        return json({ok: true, gameEntered: entered, gameReview: review, version, undoToken});
      }
      const name = text(input.name, 60, 'Nom de l’équipage');
      if (!JSON.parse(event.categories).includes(input.category)) fail(400, 'Choisis une catégorie de cet événement.');
      const car = crewCar(input, event);
      const result = await env.DB.prepare('UPDATE crews SET name=?,category=?,car=?,version=version+1 WHERE id=? AND version=?')
        .bind(name, input.category, car, crew.id, input.version)
        .run();
      if (!result.meta.changes) fail(409, 'Cet équipage a changé. Actualise avant de réessayer.');
      const at = now();
      const carChanged = (crew.car || lmp2Car(crew.category)) !== (car || '');
      const pendingUsers = carChanged ? await pendingCrewAddedUsers(env, crew.id, at) : [];
      if (name !== crew.name && !carChanged)
        await env.DB.prepare(
          `UPDATE notifications SET data=json_set(data,'$.crewName',?)
          WHERE kind='crew_added' AND read_at IS NULL AND json_extract(data,'$.crewId')=? AND COALESCE(json_extract(data,'$.readyAt'),0)>?`
        )
          .bind(name, crew.id, at)
          .run()
          .catch(() => null);
      // A new car: the crew's pilots are told (not a change of name or category alone).
      if (carChanged) {
        if (pendingUsers.length)
          await (
            car
              ? env.DB.prepare(
                  `UPDATE notifications SET data=json_set(data,'$.crewName',?,'$.car',?)
                WHERE kind='crew_added' AND read_at IS NULL AND json_extract(data,'$.crewId')=? AND COALESCE(json_extract(data,'$.readyAt'),0)>?`
                ).bind(name, car, crew.id, at)
              : env.DB.prepare(
                  `UPDATE notifications SET data=json_remove(json_set(data,'$.crewName',?),'$.car')
                WHERE kind='crew_added' AND read_at IS NULL AND json_extract(data,'$.crewId')=? AND COALESCE(json_extract(data,'$.readyAt'),0)>?`
                ).bind(name, crew.id, at)
          )
            .run()
            .catch(() => null);
        await notify(env, await crewPilots(env, crew.id), 'crew_car', event, {
          departure,
          skip: [actor.user!.id, ...pendingUsers],
          crewName: name,
          car: car || '',
          by: actor.user!.name
        });
      }
      return json({id: crew.id, entryStates: await entryStates(env, [crew.id])});
    }
    const name = text(input.name, 60, 'Nom de l’équipage');
    if (!JSON.parse(event.categories).includes(input.category)) fail(400, 'Choisis une catégorie de cet événement.');
    const car = crewCar(input, event);
    const crewId = id();
    // « Équipages »: a crew is created by whoever has that permission. Entered on this start and category, they
    // lead it and join it; otherwise (or as an administrator) the crew starts empty, to be composed.
    requirePermission(who, 'crews', 'Tu n’as pas l’autorisation de créer un équipage dans cette communauté.');
    // Splitting a crew from the board: a single guarded D1 batch. No empty crew survives a failed transfer.
    if (input.transferFrom !== undefined) {
      const transfer = input.transferFrom;
      if (
        !transfer ||
        typeof transfer !== 'object' ||
        !/^[a-f0-9-]{36}$/.test(transfer.crewId || '') ||
        !/^[a-f0-9-]{36}$/.test(transfer.registrationId || '') ||
        !Number.isInteger(transfer.version) ||
        input.requestId !== undefined ||
        (Array.isArray(input.registrationIds) && input.registrationIds.length)
      )
        fail(400, 'Transfert invalide.');
      const source = await env.DB.prepare(
        'SELECT * FROM crews WHERE id=? AND event_id=? AND departure_id=? AND category=? AND community_id=?'
      )
        .bind(transfer.crewId, event.id, departure.id, input.category, here.id)
        .first();
      if (!source || source.version !== transfer.version) fail(409, 'L’équipage d’origine a changé. Aucun équipage créé.');
      if (!canManageCrew(source, who)) fail(403, 'Tu ne peux pas gérer cet équipage.');
      const selected = await env.DB.prepare(
        registrationSelect + ' WHERE r.id=? AND r.event_id=? AND r.departure_id=? AND r.community_id=? AND r.category=? AND r.status!=?'
      )
        .bind(transfer.registrationId, event.id, departure.id, here.id, input.category, 'unavailable')
        .first();
      if (!selected) fail(409, 'Ce pilote n’est plus disponible.');
      const sourceOwner = Boolean(source.owner_user_id && source.owner_user_id === selected.participant_user_id);
      const results = await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO crews(id,event_id,departure_id,name,category,car,created_at,community_id)
          SELECT ?,?,?,?,?,?,?,? FROM events WHERE id=? AND version=?
          AND EXISTS(SELECT 1 FROM crews c JOIN crew_members cm ON cm.crew_id=c.id JOIN registrations r ON r.id=cm.registration_id
            WHERE c.id=? AND c.version=? AND cm.registration_id=? AND r.version=? AND r.status!='unavailable')`
        ).bind(
          crewId,
          event.id,
          departure.id,
          name,
          input.category,
          car,
          now(),
          here.id,
          event.id,
          event.version,
          source.id,
          transfer.version,
          selected.id,
          selected.version
        ),
        env.DB.prepare('UPDATE crew_members SET crew_id=? WHERE registration_id=? AND crew_id=? AND changes()=1').bind(
          crewId,
          selected.id,
          source.id
        ),
        env.DB.prepare(
          `UPDATE crews SET version=version+1,owner_user_id=CASE WHEN ?=1 THEN (
            SELECT p.user_id FROM crew_members cm JOIN registrations r ON r.id=cm.registration_id JOIN participants p ON p.id=r.participant_id
            WHERE cm.crew_id=crews.id AND p.user_id IS NOT NULL ORDER BY r.created_at,r.id LIMIT 1
          ) ELSE owner_user_id END WHERE id=? AND version=? AND changes()=1`
        ).bind(sourceOwner ? 1 : 0, source.id, transfer.version)
      ]);
      if (!results[0].meta.changes) fail(409, 'L’équipage d’origine a changé. Aucun équipage créé.');
      await notify(env, await crewPilots(env, source.id), 'crew_leave', event, {
        departure,
        skip: [actor.user!.id, selected.participant_user_id],
        pilot: selected.participant_name || selected.name,
        crewName: source.name
      });
      if (selected.participant_user_id) {
        await deletePendingCrewAdded(env, source.id, now(), selected.participant_user_id);
        await notify(env, [{user_id: selected.participant_user_id, community_id: here.id}], 'crew_added', event, {
          departure,
          skip: [actor.user!.id],
          crewName: name,
          by: actor.user!.name,
          ...composeData(crewId, car || '', input.composing === true)
        });
      }
      return json({id: crewId, joined: false, entryStates: await entryStates(env, [source.id, crewId])}, 201);
    }
    // New clients submit the entire selection. D1 batches are transactional: no empty orphan crew on failure.
    if (input.requestId !== undefined && !Array.isArray(input.registrationIds)) fail(400, 'Sélection de pilotes invalide.');
    if (Array.isArray(input.registrationIds)) {
      const wanted = [...new Set(input.registrationIds)];
      if (wanted.length > 24 || wanted.some(value => typeof value !== 'string' || !/^[a-f0-9-]{36}$/.test(value)))
        fail(400, 'Sélection de pilotes invalide.');
      const rows =
        (
          await env.DB.prepare(
            registrationSelect + ' WHERE r.event_id=? AND r.departure_id=? AND r.community_id=? AND r.category=? AND r.status!=?'
          )
            .bind(event.id, departure.id, here.id, input.category, 'unavailable')
            .all()
        ).results || [];
      const selected = wanted.map(value => rows.find((reg: Row) => reg.id === value)!);
      if (selected.some(reg => !reg) || new Set(selected.map(reg => reg.participant_id)).size !== selected.length)
        fail(409, 'Un pilote sélectionné n’est plus disponible dans cette catégorie.');
      let requestGuard = '',
        requestParams: unknown[] = [];
      if (input.requestId !== undefined) {
        if (!/^[a-f0-9-]{36}$/.test(input.requestId || '')) fail(400, 'Demande invalide.');
        const asked = await env.DB.prepare(
          "SELECT * FROM crew_requests WHERE id=? AND community_id=? AND event_id=? AND departure_id=? AND status='pending'"
        )
          .bind(input.requestId, here.id, event.id, departure.id)
          .first();
        if (!asked || asked.name !== name || asked.category !== input.category || (asked.car || '') !== (car || ''))
          fail(409, 'La demande a changé. Actualise avant de créer cet équipage.');
        const requested: string[] = JSON.parse(asked.registration_ids);
        if (
          !wanted.includes(requested[0]) ||
          wanted.some(value => !requested.includes(value)) ||
          (wanted.length !== requested.length && input.requestPartialConfirmed !== true)
        )
          fail(409, 'Vérifie et confirme les pilotes encore disponibles dans cette demande.');
        // Reject a changed request or an omitted pilot who is now free, as part of the guarded insert.
        requestGuard = ` AND EXISTS(SELECT 1 FROM crew_requests q WHERE q.id=? AND q.status='pending' AND q.registration_ids=?
          AND q.name=? AND q.category=? AND COALESCE(q.car,'')=?
          AND NOT EXISTS(SELECT 1 FROM json_each(q.registration_ids) j JOIN registrations r ON r.id=j.value
            WHERE r.event_id=? AND r.departure_id=? AND r.community_id=? AND r.category=? AND r.status!='unavailable'
              AND NOT EXISTS(SELECT 1 FROM crew_members cm JOIN registrations other ON other.id=cm.registration_id
                WHERE other.event_id=r.event_id AND other.departure_id=r.departure_id AND other.participant_id=r.participant_id)
              AND r.id NOT IN (SELECT value FROM json_each(?))))`;
        requestParams = [
          asked.id,
          asked.registration_ids,
          name,
          input.category,
          car || '',
          event.id,
          departure.id,
          here.id,
          input.category,
          JSON.stringify(wanted)
        ];
      }
      const snapshot = JSON.stringify(selected.map(reg => ({id: reg.id, version: reg.version})));
      const owner = input.join !== false && selected.some(reg => personal(reg, actor)) ? actor.user!.id : null;
      const statements = [
        env.DB.prepare(
          `INSERT INTO crews(id,event_id,departure_id,name,category,car,owner_user_id,created_at,community_id)
        SELECT ?,?,?,?,?,?,?,?,? FROM events WHERE id=? AND version=?
        AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN registrations r ON r.id=json_extract(j.value,'$.id')
          WHERE r.id IS NULL OR r.version!=json_extract(j.value,'$.version') OR r.event_id!=? OR r.departure_id!=? OR r.community_id!=? OR r.category!=? OR r.status='unavailable'
          OR EXISTS(SELECT 1 FROM crew_members cm JOIN registrations other ON other.id=cm.registration_id WHERE other.event_id=r.event_id AND other.departure_id=r.departure_id AND other.participant_id=r.participant_id))${requestGuard}`
        ).bind(
          crewId,
          event.id,
          departure.id,
          name,
          input.category,
          car,
          owner,
          now(),
          here.id,
          event.id,
          event.version,
          snapshot,
          event.id,
          departure.id,
          here.id,
          input.category,
          ...requestParams
        )
      ];
      if (wanted.length) {
        statements.push(
          env.DB.prepare('INSERT INTO crew_members(registration_id,crew_id) SELECT value,? FROM json_each(?) WHERE changes()=1').bind(
            crewId,
            JSON.stringify(wanted)
          )
        );
        statements.push(
          env.DB.prepare(
            `DELETE FROM registrations WHERE changes()=? AND event_id=? AND community_id=?
          AND participant_id IN (SELECT r.participant_id FROM registrations r JOIN crew_members cm ON cm.registration_id=r.id WHERE cm.crew_id=?)
          AND (departure_id=? OR departure_id IN (SELECT value FROM json_each(?))) AND NOT EXISTS(SELECT 1 FROM crew_members cm WHERE cm.registration_id=registrations.id)`
          ).bind(wanted.length, event.id, here.id, crewId, departure.id, startsToLeave(event, departure, here))
        );
      }
      const results = await env.DB.batch(statements);
      if (!results[0].meta.changes) fail(409, 'Un pilote ou l’événement a changé. Actualise avant de réessayer.');
      for (const reg of selected) {
        const answered = await acceptCrewRequests(env, here, reg.id, crewId, actor);
        if (!answered && reg.participant_user_id)
          await notify(env, [{user_id: reg.participant_user_id, community_id: here.id}], 'crew_added', event, {
            departure,
            skip: [actor.user!.id],
            crewName: name,
            by: actor.user!.name,
            ...composeData(crewId, car || '', input.composing === true)
          });
      }
      return json({id: crewId, joined: Boolean(owner), removedRegistrations: results[2]?.meta.changes || 0}, 201);
    }
    // An organiser composing a crew for others (« Équipages » page, input.join false) is not put in it.
    const ownRows =
      can(who, 'manage_registrations') || input.join === false
        ? []
        : (
            await env.DB.prepare(
              registrationSelect + ' WHERE r.event_id=? AND r.departure_id=? AND r.category=? AND r.status!=? AND r.community_id=?'
            )
              .bind(event.id, departure.id, input.category, 'unavailable', here.id)
              .all()
          ).results;
    const selected = ownRows.find((reg: Row) => personal(reg, actor));
    if (!selected) {
      const result = await env.DB.prepare(
        'INSERT INTO crews(id,event_id,departure_id,name,category,car,created_at,community_id) SELECT ?,?,?,?,?,?,?,? FROM events WHERE id=? AND version=?'
      )
        .bind(crewId, event.id, departure.id, name, input.category, car, now(), here.id, event.id, event.version)
        .run();
      if (!result.meta.changes) fail(409, 'Impossible de créer cet équipage. Actualise avant de réessayer.');
      return json({id: crewId, joined: false}, 201);
    }
    const results = await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO crews(id,event_id,departure_id,name,category,car,owner_user_id,created_at,community_id) SELECT ?,?,?,?,?,?,?,?,? FROM events WHERE id=? AND version=?'
      ).bind(crewId, event.id, departure.id, name, input.category, car, actor.user!.id, now(), here.id, event.id, event.version),
      env.DB.prepare('INSERT INTO crew_members(registration_id,crew_id) SELECT ?,? WHERE changes()=1').bind(selected.id, crewId),
      env.DB.prepare(leaveOtherStarts).bind(
        selected.id,
        selected.event_id,
        selected.participant_id,
        here.id,
        selected.departure_id,
        startsToLeave(event, departure, here)
      )
    ]);
    if (!results[0].meta.changes) fail(409, 'Impossible de créer cet équipage. Actualise avant de réessayer.');
    await acceptCrewRequests(env, here, selected.id, crewId, actor);
    return json({id: crewId, joined: true, removedRegistrations: results[2].meta.changes}, 201);
  }
  return null;
}
