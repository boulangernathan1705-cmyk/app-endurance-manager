import {hasPlace} from '../shared/solo-entry.ts';
import type {Registration} from '../shared/types.ts';
import type {Actor, Community, Env, Row} from './types.ts';
import {assignStreamerWaitlist, grindfestEnabled, isGrindfest, streamersOf} from '../shared/grindfest.ts';
import {lmp2Car, normalizeTdzDetails, simForEvent} from '../shared/catalog.ts';
import {LEGACY_CAR_ALIASES, owned, personal} from './core.ts';
import {appearanceOf, communityFromRow, soloRacesEnabled} from './community.ts';
import {readerPermissions} from './access.ts';
import {OFFICIAL, can, canManageRegistration, isRegistrationManager} from './api-shared.ts';
import {canManageCrew, categoryCrewManaged} from './api-crews.ts';
import {isDevelopment} from './dev-environment.ts';
import {iracingSoloEnabled, iracingSoloSql} from './iracing-visibility.ts';
import {publicIdentity} from './discord-display-identity.ts';
import {streamCrews} from './stream-crew.ts';
import {firstRaceEntries} from './first-race.ts';

// Keep the read decision and the serializer's visibility rule identical.
function canSeeRegistrationCreator(reg: Row, actor: Actor) {
  const participantUserId = reg.participant_user_id || reg.user_id || '';
  const creatorId = reg.owner_user_id || '';
  return Boolean(
    creatorId &&
    creatorId !== participantUserId &&
    actor.user &&
    (actor.user.id === creatorId || actor.user.id === participantUserId || isRegistrationManager(actor))
  );
}

function actorForCommunity(
  reg: Row,
  actor: Actor,
  community: Community | null,
  perms: Map<string, NonNullable<Actor['permissions']>>
): Actor {
  const foreign = Boolean(community && reg.community_id && reg.community_id !== community.id);
  if (!foreign) return actor;
  return perms.has(reg.community_id)
    ? {...actor, permissions: perms.get(reg.community_id)}
    : {...actor, permissions: new Set(), manager: false};
}

function publicRegistration(
  reg: Row,
  actor: Actor,
  community: Community | null = null,
  names = new Map(),
  perms = new Map(),
  official = new Set(),
  pilotNames = new Map(),
  streamUrls: Map<string, string> | null = null
) {
  let cars = [];
  try {
    cars = JSON.parse(reg.car_preferences || '[]');
  } catch {}
  if (!Array.isArray(cars) || !cars.length) cars = reg.car ? [reg.car] : [];
  cars = cars.map(car => LEGACY_CAR_ALIASES.get(car) || car);
  const onlyCar = lmp2Car(reg.category);
  if (onlyCar) cars = [onlyCar];
  const participantUserId = reg.participant_user_id || reg.user_id || '';
  const foreign = Boolean(community && reg.community_id && reg.community_id !== community.id);
  const creatorId = reg.owner_user_id || '';
  // Only names from communities accessible to the reader are available here.
  // Prefer the site being read, then the entry's community, then a stable common community.
  const knownNames = pilotNames.get(participantUserId) || [];
  const primary =
    knownNames.find((item: Row) => item.communityId === community?.id) ||
    knownNames.find((item: Row) => item.communityId === reg.community_id) ||
    knownNames[0];
  const displayName = primary?.name || reg.participant_global_name || reg.participant_name || reg.name;
  // Photo and role colour: those of the community he enters with.
  const identity = knownNames.find((item: Row) => item.communityId === reg.community_id) || primary;
  const otherNames = knownNames
    .filter((item: Row) => item.name !== displayName)
    .map(({communityId, communityName, name}: Row) => ({communityId, communityName, name}));
  const canSeeCreator = canSeeRegistrationCreator(reg, actorForCommunity(reg, actor, community, perms));
  const showStream = Boolean(
    reg.stream_time &&
    ((!foreign && (!community || reg.community_id === community.id)) ||
      (foreign && streamUrls instanceof Map && streamUrls.has(reg.community_id)))
  );
  const foreignStreamUrl = foreign && streamUrls instanceof Map ? streamUrls.get(reg.community_id) || '' : '';
  const canEdit = foreign
    ? perms.has(reg.community_id) && canManageRegistration(reg, {...actor, permissions: perms.get(reg.community_id)})
    : canManageRegistration(reg, actor);
  return {
    id: reg.id,
    participantId: reg.participant_id,
    name: displayName,
    ...(otherNames.length ? {otherNames} : {}),
    ...(identity ? publicIdentity(identity) : {}),
    category: reg.category,
    car: cars[0] || reg.car || '',
    cars,
    carAny: Boolean(reg.car_any) && !onlyCar,
    roundChoices: JSON.parse(reg.round_choices || '[]'),
    streamerId: reg.streamer_id || null,
    ...(reg.streamer_id ? {gameName: reg.game_name || ''} : {}),
    status: reg.status,
    preferredPilot: reg.preferred_pilot || '',
    comment: reg.comment || '',
    // A stream is told on its community's site, and in the pilot's shared calendar for his other communities (with their own link).
    ...(showStream
      ? {streamTime: reg.stream_time, streamEnd: reg.stream_end || '', ...(foreignStreamUrl ? {streamUrl: foreignStreamUrl} : {})}
      : {}),
    soloDriver: Boolean(reg.solo_driver),
    version: reg.version,
    discordLinked: Boolean(reg.participant_user_id),
    mine: personal(reg, actor),
    managed: canEdit && owned(reg, actor) && !personal(reg, actor),
    canEdit,
    ...(foreign ? {foreign: true} : {}),
    ...(official.has(reg.event_id) ? {community: names.get(reg.community_id) || null} : {}),
    addedByName: canSeeCreator ? reg.creator_name || '' : ''
  };
}
// Archived = every start is in the past (same rule as front/schedule.ts). "upcoming" keeps a
// one-day margin so a race that just started stays visible, and undated races stay upcoming.
// last_start (the latest departure's start, the far future when undated; kept by triggers, migrations 0057-0058)
// is indexed: only the races asked for are read.
function eventScopeFilter(scope: string, nowMs = Date.now()) {
  const cutoff = Math.floor(nowMs);
  if (scope === 'upcoming') return `e.last_start>${cutoff - 86400000}`;
  if (scope === 'archived') return `e.last_start<=${cutoff}`;
  return '';
}
// The races of the list alone, without their entries.
async function eventRows(env: Env, game: string, scope: string, community: Community, at: number): Promise<Row[]> {
  // Bound in order: the site's community (filters), then the site's community and the player (mine). The races of the community and the official races (iRacing's ones
  // where the community shows the iRacing calendar); on an official race, the entries and crews of every
  // community the player is a member of, never of the others.
  const officialRaces =
    community.modules?.iracingImport === true
      ? "e.community_id='official'"
      : "(e.community_id='official' AND e.circuit NOT LIKE 'iracing-%')";
  const filters = [
    `(e.community_id=? OR ${officialRaces})`,
    iracingSoloSql(env, community, 'e.'),
    game === 'iracing'
      ? "(e.format='solo' OR e.circuit LIKE 'iracing-%')"
      : game === 'lmu'
        ? "(e.format='solo' OR e.circuit NOT LIKE 'iracing-%')"
        : '',
    eventScopeFilter(scope, at),
    soloRacesEnabled(env, community) ? '' : "COALESCE(e.format,'endurance')!='solo'",
    grindfestEnabled(community, isDevelopment(env)) ? '' : "COALESCE(json_extract(e.details,'$.type'),'') NOT IN ('Gridfest','Grindfest')"
  ].filter(Boolean);
  const where = filters.length ? ` WHERE ${filters.join(' AND ')}` : '';
  return (await env.DB.prepare(`SELECT e.* FROM events e${where} ORDER BY e.created_at DESC, e.id DESC`).bind(community.id).all()).results;
}
export async function listEvents(
  env: Env,
  actor: Actor,
  game = '',
  scope = '',
  community: Community,
  at = Date.now(),
  granted: Map<string, Row> | null = null,
  streamUrls: Map<string, string> | null = null
) {
  return describeEvents(env, actor, community, await eventRows(env, game, scope, community, at), at, granted, streamUrls);
}
// The entries, crews and names of these races, as this reader may see them.
async function describeEvents(
  env: Env,
  actor: Actor,
  community: Community,
  rows: Row[],
  at: number,
  granted: Map<string, Row> | null,
  streamUrls: Map<string, string> | null
) {
  const player = actor.user?.id || '';
  if (!rows.length) return [];
  // Discord membership alone must not expose another community's crews after site access is withdrawn.
  // granted: the pilot's permissions per community, already read for his calendar (membershipsPermissions).
  const otherPermissions = new Map(),
    readable = new Map<string, Pick<Community, 'id' | 'slug' | 'name'>>([[community.id, community]]);
  if (player)
    for (const [communityId, item] of granted || (await readerPermissions(env, actor))) {
      otherPermissions.set(communityId, item.permissions);
      if (communityId !== community.id) readable.set(communityId, item.community);
    }
  const accessible = JSON.stringify([...otherPermissions.keys()]);
  const mine = (column: string) => `${column} IN (SELECT ? UNION SELECT value FROM json_each(?))`;
  // The entries, crews and names of these races only, by race id (the events index, not the history), all at once:
  // one wait for the database instead of one per query. By packs of 90 races (D1 takes at most 100 bound values).
  const packs: string[][] = [];
  for (let start = 0; start < rows.length; start += 90) packs.push(rows.slice(start, start + 90).map((row: Row) => row.id));
  const inPack = (ids: string[]) => ids.map(() => '?').join(',');
  const byPacks = (sql: (ids: string) => string, extra: unknown[]) =>
    Promise.all(
      packs.map(ids =>
        env.DB.prepare(sql(inPack(ids)))
          .bind(...ids, ...extra)
          .all()
      )
    ).then(parts => parts.flatMap(part => part.results || []));
  // Names are read once per pilot below, never once per entry or absence: D1 counts every row it reads.
  const [registrations, crews, absenceRows] = await Promise.all([
    byPacks(
      (ids: string) =>
        `SELECT r.*,p.user_id AS participant_user_id,p.guest_hash AS participant_guest_hash,p.created_by AS participant_created_by,p.name AS participant_name
        FROM registrations r JOIN participants p ON p.id=r.participant_id
        WHERE r.event_id IN (${ids}) AND ${mine('r.community_id')} ORDER BY COALESCE(r.streamer_order,r.created_at),r.rowid`,
      [community.id, accessible]
    ),
    byPacks(
      (ids: string) =>
        `SELECT c.*,(SELECT json_group_array(cm.registration_id) FROM crew_members cm WHERE cm.crew_id=c.id) AS member_ids
        FROM crews c WHERE c.event_id IN (${ids}) AND ${mine('c.community_id')} ORDER BY c.created_at,c.id`,
      [community.id, accessible]
    ),
    // « Je serai absent »: the pilots of the site's community who said they will miss the event.
    byPacks(
      (ids: string) =>
        `SELECT a.event_id,a.user_id FROM event_absences a WHERE a.event_id IN (${ids}) AND a.community_id=? ORDER BY a.created_at`,
      [community.id]
    )
  ]);
  // On official races, every entry and crew shows its community (Discord logo or short name, colour); in the
  // player's other communities, the rights of his Discord roles there apply.
  const official = new Set(rows.filter((row: Row) => row.community_id === OFFICIAL).map((row: Row) => row.id));
  const names = new Map(),
    perms = new Map(),
    communitySettings = new Map([[community.id, community]]);
  const eventsById = new Map(rows.map((row: Row) => [row.id, row]));
  if (official.size) {
    const shown = new Set([
      ...registrations.filter(reg => official.has(reg.event_id)).map(reg => reg.community_id),
      ...crews.filter(crew => official.has(crew.event_id)).map(crew => crew.community_id)
    ]);
    const shownRows = shown.size
      ? (
          await env.DB.prepare(`SELECT * FROM communities WHERE ${mine('id')} AND id IN (SELECT value FROM json_each(?))`)
            .bind(community.id, accessible, JSON.stringify([...shown]))
            .all()
        ).results || []
      : [];
    for (const row of shownRows) {
      const item = communityFromRow(row),
        look = appearanceOf(item);
      communitySettings.set(row.id, item);
      names.set(row.id, {id: row.id, name: item.name, shortName: item.shortName, accent: look.accent, logoUrl: look.logoUrl});
      if (row.id === community.id || !actor.user) continue;
      if (otherPermissions.has(row.id)) perms.set(row.id, otherPermissions.get(row.id));
    }
  }
  // Batch the pilots' identities, never one Discord/API/database request per inscription.
  // The access filter also prevents leaking nicknames from another community.
  const pilotNames = new Map<string, Row[]>();
  // The creators of an entry only when this reader may see one: self registrations need no name lookup.
  const pilotIds = [
    ...new Set(
      [
        ...registrations.map(reg => reg.participant_user_id),
        ...registrations
          .filter(reg => canSeeRegistrationCreator(reg, actorForCommunity(reg, actor, community, perms)))
          .map(reg => reg.owner_user_id),
        ...absenceRows.map(item => item.user_id)
      ].filter(Boolean)
    )
  ];
  const byPilots = async (ids: string[], sql: (ids: string) => string, extra: unknown[] = []) => {
    const parts: Promise<Row[]>[] = [];
    for (let offset = 0; offset < ids.length; offset += 90) {
      const pack = ids.slice(offset, offset + 90);
      parts.push(
        env.DB.prepare(sql(inPack(pack)))
          .bind(...pack, ...extra)
          .all()
          .then(part => part.results || [])
      );
    }
    return (await Promise.all(parts)).flat();
  };
  const identities = await byPilots(
    pilotIds,
    (ids: string) =>
      `SELECT m.user_id, m.community_id AS communityId, COALESCE(NULLIF(m.nickname,''),u.name) AS name, m.discord_avatar, m.discord_role_color
      FROM memberships m JOIN users u ON u.id=m.user_id
      WHERE m.user_id IN (${ids}) AND m.status='member' AND ${mine('m.community_id')}`,
    [community.id, accessible]
  );
  const slugOf = (identity: Row) => readable.get(identity.communityId)?.slug || '';
  identities.sort((a, b) => (slugOf(a) < slugOf(b) ? -1 : slugOf(a) > slugOf(b) ? 1 : a.communityId < b.communityId ? -1 : 1));
  for (const identity of identities) {
    identity.communityName = readable.get(identity.communityId)?.name || '';
    if (!pilotNames.has(identity.user_id)) pilotNames.set(identity.user_id, []);
    pilotNames.get(identity.user_id)!.push(identity);
  }
  // Someone who left these Discord servers, or is not a member of the community asked for, keeps his Discord name.
  const nameIn = (userId: string, communityId: string) =>
    pilotNames.get(userId)?.find(identity => identity.communityId === communityId)?.name || globalNames.get(userId) || '';
  const lacksName = (userId: string, communityId: string) =>
    Boolean(userId) && !pilotNames.get(userId)?.some(identity => identity.communityId === communityId);
  const unnamed = new Set<string>([
    ...registrations.map(reg => reg.participant_user_id).filter(userId => userId && !pilotNames.has(userId)),
    ...registrations
      .filter(
        reg =>
          canSeeRegistrationCreator(reg, actorForCommunity(reg, actor, community, perms)) && lacksName(reg.owner_user_id, reg.community_id)
      )
      .map(reg => reg.owner_user_id),
    ...absenceRows.filter(item => lacksName(item.user_id, community.id)).map(item => item.user_id)
  ]);
  const globalNames = new Map<string, string>(
    (await byPilots([...unnamed], (ids: string) => `SELECT id,name FROM users WHERE id IN (${ids})`)).map(row => [row.id, row.name])
  );
  for (const reg of registrations) {
    reg.participant_global_name = globalNames.get(reg.participant_user_id) || '';
    if (canSeeRegistrationCreator(reg, actorForCommunity(reg, actor, community, perms)))
      reg.creator_name = nameIn(reg.owner_user_id, reg.community_id);
  }
  const absences = new Map();
  for (const item of absenceRows) {
    const name = nameIn(item.user_id, community.id);
    if (!name) continue; // the account no longer exists
    if (!absences.has(item.event_id)) absences.set(item.event_id, []);
    const identity = pilotNames.get(item.user_id)?.find((row: Row) => row.communityId === community.id);
    absences.get(item.event_id).push({name, mine: item.user_id === player, ...(identity ? publicIdentity(identity) : {})});
  }
  // Everybody may welcome a newcomer on an event; on an endurance, only those who make the crews are told.
  const firstCandidates =
    can(actor, 'crews') || can(actor, 'admin')
      ? registrations
      : registrations.filter(reg => eventsById.get(reg.event_id)?.format === 'solo');
  const firsts = firstCandidates.length ? await firstRaceEntries(env, firstCandidates, eventsById, community.id, at) : new Set<string>();
  const showsFirst = (reg: Row) =>
    firsts.has(String(reg.id)) && (eventsById.get(reg.event_id)?.format === 'solo' || can(actor, 'crews') || can(actor, 'admin'));
  // M1 (Nathan 2027-01-01): LMU driver names are strictly restricted to crew organisers on LMU races.
  const canSeeLmuName = (reg: Row) => {
    const ev = eventsById.get(reg.event_id);
    return Boolean(
      ev && ev.format !== 'solo' && simForEvent(ev) === 'lmu' && can(actorForCommunity(reg, actor, community, perms), 'crews')
    );
  };
  const lmuPilotIds = [
    ...new Set(registrations.filter(reg => reg.participant_user_id && canSeeLmuName(reg)).map(reg => reg.participant_user_id))
  ];
  const lmuNames = new Map<string, string>(
    lmuPilotIds.length
      ? (
          await byPilots(
            lmuPilotIds,
            (ids: string) => `SELECT id, lmu_name FROM users WHERE id IN (${ids}) AND lmu_name IS NOT NULL AND lmu_name != ''`
          ).catch(() => [])
        ).map(row => [String(row.id), String(row.lmu_name)])
      : []
  );
  const grouped = new Map();
  for (const reg of registrations) {
    const key = `${reg.event_id}:${reg.departure_id}`;
    if (!grouped.has(key)) grouped.set(key, []);
    const lmuName = canSeeLmuName(reg) ? lmuNames.get(String(reg.participant_user_id || '')) || '' : '';
    grouped.get(key).push({
      ...publicRegistration(reg, actor, community, names, perms, official, pilotNames, streamUrls),
      ...(showsFirst(reg) ? {firstRace: true} : {}),
      ...(lmuName ? {lmuName} : {})
    });
  }
  const crewsByDeparture = new Map();
  for (const crew of crews) {
    const key = `${crew.event_id}:${crew.departure_id}`;
    if (!crewsByDeparture.has(key)) crewsByDeparture.set(key, []);
    crewsByDeparture.get(key).push({
      id: crew.id,
      name: crew.name,
      category: crew.category,
      car: crew.car || lmp2Car(crew.category),
      gameEntered: Boolean(crew.game_entered),
      canConfirmEntry: can(actorForCommunity(crew, actor, community, perms), 'crews'),
      ...(crew.game_review ? {gameReview: true} : {}),
      selfJoinAllowed:
        !crew.game_review &&
        (!categoryCrewManaged(eventsById.get(crew.event_id)!, communitySettings.get(crew.community_id)!, at) ||
          (crew.community_id === community.id
            ? canManageCrew(crew, actor)
            : perms.has(crew.community_id) && canManageCrew(crew, {...actor, permissions: perms.get(crew.community_id)}))),
      version: crew.version,
      registrationIds: JSON.parse(crew.member_ids || '[]'),
      canManage:
        crew.community_id === community.id
          ? canManageCrew(crew, actor)
          : perms.has(crew.community_id) && canManageCrew(crew, {...actor, permissions: perms.get(crew.community_id)}),
      ownedByMe: Boolean(actor.user && crew.owner_user_id === actor.user.id),
      hasOwner: Boolean(crew.owner_user_id),
      ...(crew.community_id !== community.id ? {foreign: true} : {}),
      ...(official.has(crew.event_id) ? {community: names.get(crew.community_id) || null} : {})
    });
  }
  const crewsOfStreams = await streamCrews(env, community.id, rows);
  return rows
    .map((row: Row) => {
      const format = row.format || 'endurance',
        capacity = row.capacity == null ? null : Number(row.capacity);
      const durationHours = Number(row.duration_hours) || 3,
        durationMinutes = Number(row.duration_minutes) || durationHours * 60;
      return {
        id: row.id,
        name: row.name,
        official: row.community_id === OFFICIAL,
        format,
        ...(format === 'solo' ? {sim: simForEvent(row)} : {}),
        details: normalizeTdzDetails(JSON.parse(row.details || '{}')),
        access: row.access || 'open',
        capacity,
        rounds: JSON.parse(row.rounds || '[]'),
        circuit: row.circuit || '',
        durationHours,
        durationMinutes,
        driverChangeRequired: row.driver_change_required == null ? null : Boolean(row.driver_change_required),
        eventType: row.event_type || 'private',
        schedulePending: Boolean(row.schedule_pending),
        ...(row.official_schedule_status ? {officialScheduleStatus: row.official_schedule_status} : {}),
        createdByMe: Boolean(actor.user && row.created_by === actor.user.id),
        categories: JSON.parse(row.categories),
        version: row.version,
        ...(crewsOfStreams.has(row.id) ? {streamCrew: crewsOfStreams.get(row.id)} : {}),
        absences: absences.get(row.id) || [],
        departures: JSON.parse(row.departures).map((d: Row) => {
          const availability = grouped.get(`${row.id}:${d.id}`) || [];
          // Solo race: entries keep their order of arrival; beyond the number of places they are on the
          // waiting list, and the first one waiting moves up by itself when someone withdraws.
          if (isGrindfest(row)) assignStreamerWaitlist(availability, streamersOf(row));
          else if (format === 'solo' && capacity)
            availability.forEach((reg: Row, index: number) => {
              reg.waitlistPosition = index >= capacity ? index - capacity + 1 : null;
            });
          // Rounds with their own places: the same, round by round (a pilot skipping a round takes no place in it).
          const rounds = format === 'solo' ? JSON.parse(row.rounds || '[]') : [];
          if (!isGrindfest(row) && rounds.length > 1 && rounds.some((round: Row) => round.capacity)) {
            const counts = rounds.map(() => 0);
            availability.forEach((reg: Row) => {
              reg.roundWaitlist = rounds.map((round: Row, index: number) => {
                if (reg.roundChoices?.[index]?.skip) return null;
                counts[index]++;
                return round.capacity && counts[index] > round.capacity ? counts[index] - round.capacity : null;
              });
            });
          }
          // endsAt: the real finish (2 h 30 ends 30 min into the third presence slot).
          return {...d, endsAt: d.startsAt + durationMinutes * 60000, availability, crews: crewsByDeparture.get(`${row.id}:${d.id}`) || []};
        })
      };
    })
    .map((event: Row) => hidePassword(event, actor));
}
// Event lists expose the password only to entered pilots; editors fetch it explicitly.
function hidePassword(event: Row, actor: Actor) {
  if (!event.details?.password) return event;
  const entered =
    !isGrindfest(event) &&
    event.departures.some((departure: Row) => departure.availability.some((reg: Registration) => reg.mine && hasPlace(reg, event.rounds)));
  if (entered) return event;
  const {password, ...details} = event.details;
  return {...event, details};
}

// Vision pilote: one calendar on every address, made of the races of every community where the pilot has « Accès »
// (each read with his permissions there, never more), plus the official races once. Each race of a community carries
// its site (badge, address); an official race keeps the copy of the open address. Nothing is read for the communities
// he does not belong to. granted: membershipsPermissions of the pilot.
function eventVisibleInCommunity(env: Env, community: Community, row: Row) {
  const isOfficial = row.community_id === 'official';
  const isIracingCircuit = String(row.circuit || '').startsWith('iracing-');
  if (row.community_id !== community.id && !(isOfficial && (community.modules?.iracingImport === true || !isIracingCircuit))) return false;
  if (!iracingSoloEnabled(env, community) && isOfficial && row.format === 'solo' && row.created_by === 'system:iracing') return false;
  if (!soloRacesEnabled(env, community) && (row.format || 'endurance') === 'solo') return false;
  if (!grindfestEnabled(community, isDevelopment(env))) {
    let type = '';
    try {
      type = String(JSON.parse(row.details || '{}')?.type || '');
    } catch {}
    if (type === 'Gridfest' || type === 'Grindfest') return false;
  }
  return true;
}

export async function listPilotCalendar(
  env: Env,
  actor: Actor,
  game: string,
  scope: string,
  community: Community,
  at: number,
  granted: Map<string, Row> | null,
  siteOf: (community: Community) => Row,
  streamUrls: Map<string, string> | null = null
) {
  const others = [...granted!.values()].filter(item => item.community.id !== community.id);
  const readers = [
    {community, actor},
    ...others.map(item => ({community: item.community as Community, actor: {...actor, permissions: item.permissions} as Actor}))
  ];
  // Read events for all granted communities and official races once instead of N queries.
  const communityIds = readers.map(reader => reader.community.id);
  const filters = [
    `(e.community_id IN (SELECT value FROM json_each(?)) OR e.community_id='official')`,
    game === 'iracing'
      ? "(e.format='solo' OR e.circuit LIKE 'iracing-%')"
      : game === 'lmu'
        ? "(e.format='solo' OR e.circuit NOT LIKE 'iracing-%')"
        : '',
    eventScopeFilter(scope, at)
  ].filter(Boolean);
  const allRows = (
    await env.DB.prepare(`SELECT e.* FROM events e WHERE ${filters.join(' AND ')} ORDER BY e.created_at DESC, e.id DESC`)
      .bind(JSON.stringify(communityIds))
      .all()
  ).results as Row[];
  // An official race is in every community's list: only its first copy is kept, so its entries are read once.
  const seen = new Set<string>();
  const kept = readers.map(reader =>
    allRows.filter(row => !seen.has(row.id) && eventVisibleInCommunity(env, reader.community, row) && Boolean(seen.add(row.id)))
  );
  const lists = await Promise.all(
    readers.map((reader, index) =>
      kept[index].length ? describeEvents(env, reader.actor, reader.community, kept[index], at, granted, streamUrls) : Promise.resolve([])
    )
  );
  const events: Row[] = [];
  lists.forEach((list, index) => {
    const site = siteOf(readers[index].community);
    for (const event of list) events.push(event.official ? event : {...event, site});
  });
  return events;
}
