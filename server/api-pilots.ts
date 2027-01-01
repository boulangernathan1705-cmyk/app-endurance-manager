import type {Actor, Community, Env, Row} from './types.ts';
import {body, fail, json, now} from './core.ts';
import {isViewing, readerPermissions, type Permission} from './access.ts';
import {OFFICIAL, eventVisible} from './api-shared.ts';
import {appearanceOf} from './community.ts';
import {publicIdentity} from './discord-display-identity.ts';
import {simForEvent} from '../shared/catalog.ts';
import {racePath} from '../shared/race-link.ts';
import {normalizePilotProfileInput, safeParsePilotProfileRow, type PilotProfilePrefs} from '../shared/pilot-profile.ts';

const PILOT_ROUTE = /^\/api\/pilots\/(me|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
const MAX_UPCOMING_RACES = 3;

interface CommunityGrant {
  community: Community;
  permissions: Set<Permission>;
  row?: Row | null;
}

interface CommunityBadgeDto {
  id: string;
  name: string;
  shortName: string;
  logoUrl: string | null;
  accent: string | null;
}

interface UpcomingRaceDto {
  eventId: string;
  name: string;
  sim: string;
  format: string;
  circuit: string;
  startsAt: number;
  time: string;
  durationMinutes: number;
  categories: string[];
  crewName: string;
  official: boolean;
  community: CommunityBadgeDto | null;
  path: string;
}

interface DepartureJson {
  id?: string;
  startsAt?: number | string;
  time?: string;
  tbd?: boolean;
}

function toCommunityBadge(item: Community): CommunityBadgeDto {
  const look = appearanceOf(item);
  return {
    id: item.id,
    name: item.name,
    shortName: item.shortName || item.name,
    logoUrl: look.logoUrl,
    accent: look.accent
  };
}

function parseDepartures(raw: unknown): DepartureJson[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DepartureJson[]) : [];
  } catch {
    return [];
  }
}

export async function readOwnPilotProfilePrefs(env: Env, userId: string): Promise<PilotProfilePrefs | null> {
  if (!userId) return null;
  const row = (await env.DB.prepare('SELECT simulators, preferred_categories, preferred_cars FROM pilot_profiles WHERE user_id=?')
    .bind(userId)
    .first()
    .catch(() => null)) as Record<string, unknown> | null;
  if (!row) return null;
  const parsed = safeParsePilotProfileRow(row);
  return {
    simulators: parsed.simulators,
    preferredCategories: parsed.preferredCategories,
    preferredCars: parsed.preferredCars
  };
}

async function upcomingSharedRaces(
  env: Env,
  targetUserId: string,
  viewerGrants: Map<string, CommunityGrant>,
  currentCommunity: Community,
  nowMs: number
): Promise<UpcomingRaceDto[]> {
  const viewerCommunityIds = [...viewerGrants.keys()];
  if (!viewerCommunityIds.length) return [];
  const idsJson = JSON.stringify(viewerCommunityIds);
  const rows = ((
    await env.DB.prepare(
      `SELECT r.event_id, r.departure_id, r.community_id AS reg_community_id, r.category,
                e.id, e.name, e.community_id AS event_community_id, e.format, e.sim, e.access, e.circuit,
                e.duration_hours, e.duration_minutes, e.departures, e.details,
                c.name AS crew_name
         FROM registrations r
         JOIN participants p ON p.id = r.participant_id
         JOIN events e ON e.id = r.event_id
         LEFT JOIN crew_members cm ON cm.registration_id = r.id
         LEFT JOIN crews c ON c.id = cm.crew_id
         WHERE p.user_id = ?
           AND r.status != 'unavailable'
           AND e.last_start > ?
           AND (
             (e.community_id = ? AND r.community_id IN (SELECT value FROM json_each(?)))
             OR (e.community_id != ? AND e.community_id IN (SELECT value FROM json_each(?)))
           )
         ORDER BY e.id, r.created_at`
    )
      .bind(targetUserId, Math.floor(nowMs), OFFICIAL, idsJson, OFFICIAL, idsJson)
      .all()
  ).results || []) as Row[];

  const grouped = new Map<
    string,
    {
      row: Row;
      startsAt: number;
      time: string;
      departureId: string;
      categories: Set<string>;
      crewName: string;
      badge: CommunityBadgeDto | null;
    }
  >();

  for (const row of rows) {
    const isOfficial = row.event_community_id === OFFICIAL;
    const scopeId = isOfficial ? String(row.reg_community_id) : String(row.event_community_id);
    const grant = viewerGrants.get(scopeId);
    if (!grant) continue;
    // Check community modules & visibility (solo / iracing solo / grindfest).
    if (!eventVisible(env, row, grant.community)) continue;
    // SAFE solo events require solo_safe permission in that community.
    if (row.format === 'solo' && row.access === 'safe' && !grant.permissions.has('solo_safe')) continue;

    const dep = parseDepartures(row.departures).find(item => String(item.id || '') === String(row.departure_id));
    if (!dep) continue;
    const startsAt = Number(dep.startsAt);
    if (!Number.isFinite(startsAt) || startsAt <= nowMs) continue;

    const existing = grouped.get(String(row.event_id));
    const category = typeof row.category === 'string' ? row.category : '';
    const crewName = typeof row.crew_name === 'string' ? row.crew_name : '';

    if (!existing) {
      grouped.set(String(row.event_id), {
        row,
        startsAt,
        time: typeof dep.time === 'string' ? dep.time : '',
        departureId: String(row.departure_id),
        categories: new Set(category ? [category] : []),
        crewName,
        badge: isOfficial || scopeId !== currentCommunity.id ? toCommunityBadge(grant.community) : null
      });
    } else if (startsAt < existing.startsAt) {
      existing.startsAt = startsAt;
      existing.time = typeof dep.time === 'string' ? dep.time : '';
      existing.departureId = String(row.departure_id);
      existing.categories = new Set(category ? [category] : []);
      existing.crewName = crewName;
    } else if (existing.departureId === String(row.departure_id)) {
      if (category) existing.categories.add(category);
      if (!existing.crewName && crewName) existing.crewName = crewName;
    }
  }

  return [...grouped.values()]
    .sort((a, b) => a.startsAt - b.startsAt || String(a.row.name).localeCompare(String(b.row.name), 'fr'))
    .slice(0, MAX_UPCOMING_RACES)
    .map(item => {
      const sim = simForEvent(item.row);
      const durationHours = Number(item.row.duration_hours) || 3;
      const durationMinutes = Number(item.row.duration_minutes) || durationHours * 60;
      return {
        eventId: String(item.row.id),
        name: String(item.row.name),
        sim,
        format: String(item.row.format || 'endurance'),
        circuit: String(item.row.circuit || ''),
        startsAt: item.startsAt,
        time: item.time,
        durationMinutes,
        categories: [...item.categories],
        crewName: item.crewName,
        official: item.row.event_community_id === OFFICIAL,
        community: item.badge,
        path: racePath({id: String(item.row.id), circuit: String(item.row.circuit || ''), sim})
      };
    });
}

export async function pilotsApi({
  path,
  method,
  request,
  env,
  actor,
  community
}: {
  path: string;
  method: string;
  request: Request;
  env: Env;
  actor: Actor;
  community: Community;
}): Promise<Response | null> {
  if (!path.startsWith('/api/pilots/')) return null;

  if (path === '/api/pilots/me' && method === 'PUT') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
    if (!actor.manager && !actor.permissions?.has('access')) fail(403, 'Accès réservé aux membres de la communauté.');
    if (isViewing(request)) fail(403, 'Tu regardes seulement : rien n’est enregistré.');
    let raw: unknown;
    try {
      raw = await body(request);
    } catch {
      fail(400, 'Requête invalide.');
    }
    let normalized;
    try {
      normalized = normalizePilotProfileInput(raw);
    } catch (error) {
      fail(400, error instanceof Error ? error.message : 'Profil invalide.');
    }
    const updatedAt = now();
    await env.DB.prepare(
      `INSERT INTO pilot_profiles (user_id, simulators, preferred_categories, preferred_cars, usual_slots, bio, channel_url, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         simulators = excluded.simulators,
         preferred_categories = excluded.preferred_categories,
         preferred_cars = excluded.preferred_cars,
         usual_slots = excluded.usual_slots,
         bio = excluded.bio,
         channel_url = excluded.channel_url,
         updated_at = excluded.updated_at`
    )
      .bind(
        actor.user!.id,
        JSON.stringify(normalized!.simulators),
        JSON.stringify(normalized!.preferredCategories),
        JSON.stringify(normalized!.preferredCars),
        JSON.stringify(normalized!.usualSlots),
        normalized!.bio,
        normalized!.channelUrl,
        updatedAt
      )
      .run();
    return json({ok: true, profile: normalized});
  }

  const match = path.match(PILOT_ROUTE);
  if (!match || method !== 'GET') return null;

  if (!actor.user) fail(401, 'Connecte-toi avec Discord pour consulter une fiche pilote.');
  const viewerGrants = (await readerPermissions(env, actor)) as Map<string, CommunityGrant>;
  if (!viewerGrants.size) fail(403, 'Accès réservé aux membres de la communauté.');

  const targetParam = match[1].toLowerCase();
  let targetUserId = '';
  let requestedParticipantId = '';
  if (targetParam === 'me') {
    targetUserId = actor.user!.id;
  } else {
    const partRow = (await env.DB.prepare('SELECT id, user_id FROM participants WHERE id=? AND user_id IS NOT NULL')
      .bind(targetParam)
      .first()) as Row | null;
    if (!partRow || !partRow.user_id) fail(404, 'Fiche pilote introuvable.');
    targetUserId = String(partRow.user_id);
    requestedParticipantId = String(partRow.id);
  }
  const isOwn = targetUserId === actor.user!.id;

  const [membershipsResult, userRow, profileRow, participantRow] = await Promise.all([
    env.DB.prepare(
      `SELECT community_id, nickname, discord_avatar, discord_role_color
       FROM memberships WHERE user_id=? AND status='member'`
    )
      .bind(targetUserId)
      .all(),
    // Strictly never select lmu_name here: reserved for crew managers on LMU races only.
    env.DB.prepare('SELECT id, name FROM users WHERE id=?').bind(targetUserId).first(),
    env.DB.prepare(
      `SELECT simulators, preferred_categories, preferred_cars, usual_slots, bio, channel_url
       FROM pilot_profiles WHERE user_id=?`
    )
      .bind(targetUserId)
      .first()
      .catch(() => null),
    requestedParticipantId
      ? Promise.resolve(null)
      : env.DB.prepare(
          'SELECT id FROM participants WHERE user_id=? ORDER BY CASE WHEN community_id=? THEN 0 ELSE 1 END, created_at ASC LIMIT 1'
        )
          .bind(targetUserId, community.id)
          .first()
  ]);

  if (!userRow) fail(404, 'Fiche pilote introuvable.');

  const memberships = (membershipsResult.results || []) as Row[];
  const sharedMemberships = memberships.filter(item => viewerGrants.has(String(item.community_id)));

  // Community isolation: non-owners without a shared active membership cannot read the profile
  // unless they share a community on a published official race registration.
  let sharedOnOfficial = false;
  if (!isOwn && !actor.manager && !sharedMemberships.length) {
    const viewerIdsJson = JSON.stringify([...viewerGrants.keys()]);
    const officialMatch = await env.DB.prepare(
      `SELECT 1 FROM registrations r
       JOIN participants p ON p.id = r.participant_id
       JOIN events e ON e.id = r.event_id
       WHERE p.user_id = ? AND e.community_id = ? AND r.status != 'unavailable'
         AND r.community_id IN (SELECT value FROM json_each(?))
       LIMIT 1`
    )
      .bind(targetUserId, OFFICIAL, viewerIdsJson)
      .first();
    sharedOnOfficial = Boolean(officialMatch);
    if (!sharedOnOfficial) fail(403, 'Cette fiche pilote n’est pas accessible dans ta communauté.');
  }

  const primaryMembership =
    sharedMemberships.find(item => String(item.community_id) === community.id) ||
    sharedMemberships[0] ||
    (isOwn ? memberships.find(item => String(item.community_id) === community.id) || memberships[0] : undefined);

  const displayName = String(primaryMembership?.nickname || userRow.name || '');
  const identity = primaryMembership
    ? publicIdentity({
        user_id: targetUserId,
        discord_avatar: primaryMembership.discord_avatar,
        discord_role_color: primaryMembership.discord_role_color
      })
    : {};

  const sharedCommunities: CommunityBadgeDto[] = sharedMemberships
    .map(item => viewerGrants.get(String(item.community_id))?.community)
    .filter((item): item is Community => Boolean(item))
    .map(toCommunityBadge);

  const participantId = requestedParticipantId || (participantRow?.id ? String(participantRow.id) : null);
  const profile = safeParsePilotProfileRow(profileRow as Record<string, unknown> | null);
  const upcomingRaces = await upcomingSharedRaces(env, targetUserId, viewerGrants, community, Date.now());

  return json({
    pilot: {
      participantId,
      name: displayName,
      ...(identity.avatarUrl ? {avatarUrl: identity.avatarUrl} : {}),
      ...(identity.roleColor ? {roleColor: identity.roleColor} : {}),
      isOwn,
      canEdit: isOwn && !isViewing(request),
      communities: sharedCommunities
    },
    profile,
    upcomingRaces
  });
}
