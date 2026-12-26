import type {Community, Env} from './types.ts';
import {membershipsPermissions} from './access.ts';
import {CIRCUITS} from '../shared/catalog.ts';
import {eventMinutes, raceFinishAt} from '../shared/duration.ts';
import {racePath} from '../shared/race-link.ts';

export const GOOGLE_AGENDA_CALENDAR_NAME = 'Endurance Manager';
export const GOOGLE_AGENDA_CALENDAR_COLOR = '#d50000';
export const GOOGLE_AGENDA_CALENDAR_TEXT = '#ffffff';
export const GOOGLE_AGENDA_TIMEZONE = 'Europe/Paris';
const PAST_DAYS = 60;
const DAY_MS = 86_400_000;
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const BACKOFF_SECONDS = [60, 300, 900, 3600] as const;
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface PendingGoogleRace {
  eventId: string;
  name: string;
  reason: string;
  url: string;
}

export interface GoogleEventPayload {
  summary: string;
  location?: string;
  description: string;
  start: {dateTime: string; timeZone: string};
  end: {dateTime: string; timeZone: string};
  extendedProperties: {
    private: {
      emApp: 'endurance-manager';
      emSourceKey: string;
      emCommunityId: string;
    };
  };
}

export interface ProjectedGoogleRace {
  sourceKey: string;
  payload: GoogleEventPayload;
  payloadHash: string;
}

export interface ProjectionResult {
  eligible: boolean;
  events: ProjectedGoogleRace[];
  pending: PendingGoogleRace[];
}

export interface GoogleSyncStateView {
  status: 'idle' | 'ok' | 'syncing' | 'error' | 'reconnect_required' | 'disabled';
  lastSyncedAt: number | null;
  lastError: string | null;
  reconnectRequired: boolean;
  syncedCount: number;
  pendingCount: number;
  pendingRaces: PendingGoogleRace[];
}

interface RegistrationProjectionRow {
  id: string;
  name: string;
  sim: string | null;
  circuit: string | null;
  format: string | null;
  departures: string | null;
  duration_minutes: number | null;
  duration_hours: number | null;
  schedule_pending: number | null;
  official_schedule_status: string | null;
  departure_id: string;
  category: string | null;
  crew_name: string | null;
  crew_car: string | null;
}

interface RawDeparture {
  id?: unknown;
  startsAt?: unknown;
  tbd?: unknown;
}

interface MappedEventRow {
  source_key: string;
  google_event_id: string;
  payload_hash: string;
}

interface SyncStateRow {
  calendar_id: string | null;
  last_synced_at: number | null;
  status: string;
  last_error: string | null;
  reconnect_required: number;
  synced_count: number;
  pending_count: number;
}

interface ConnectionRow {
  user_id: string;
  community_id: string;
  refresh_cipher: string;
  connected_at: number;
}

interface GoogleListItem {
  id?: unknown;
  extendedProperties?: {
    private?: Record<string, string | undefined>;
  };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function unhex(value: string): Uint8Array<ArrayBuffer> {
  if (!/^(?:[a-f0-9]{2})+$/.test(value)) throw new Error('Données de connexion invalides.');
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function importAesKey(secret: string): Promise<CryptoKey> {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('Clé de connexion indisponible.');
  return crypto.subtle.importKey('raw', unhex(secret), 'AES-GCM', false, ['decrypt']);
}

async function unsealRefresh(secret: string, value: string, context: string): Promise<string> {
  const [iv, body] = value.split('.');
  if (!iv || !body || iv.length !== 24) throw new Error('Données de connexion invalides.');
  return dec.decode(
    await crypto.subtle.decrypt(
      {name: 'AES-GCM', iv: unhex(iv), additionalData: enc.encode(context)},
      await importAesKey(secret),
      unhex(body)
    )
  );
}

function refreshContext(userId: string, communityId: string): string {
  return 'em-google-agenda-dev:' + userId + ':' + communityId + ':refresh';
}

async function hashPayload(payload: GoogleEventPayload): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(payload))));
  return hex(bytes);
}

function parseDepartures(raw: string | null): RawDeparture[] {
  try {
    const parsed: unknown = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? (parsed as RawDeparture[]) : [];
  } catch {
    return [];
  }
}

function simLabel(sim: string | null): string {
  const value = (sim || '').trim().toLowerCase();
  if (value === 'lmu') return 'Le Mans Ultimate';
  if (value === 'iracing') return 'iRacing';
  return sim ? sim.trim() : '';
}

function isCommunityModuleEnabled(env: Env, community: Community | null | undefined): boolean {
  if (env.SITE_ENV === 'development') return Boolean(community && env.GOOGLE_AGENDA_COMMUNITY_ID === community.id);
  return community?.modules?.googleAgenda === true;
}

// Prepared for future per-community rollout without opening access beyond DEV beta today.
export function communityGoogleAgendaReady(env: Env, community: Community | null | undefined): boolean {
  if (env.GOOGLE_AGENDA_ENABLED !== 'on') return false;
  return isCommunityModuleEnabled(env, community);
}

function isConfigured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_AGENDA_CLIENT_ID?.endsWith('.apps.googleusercontent.com') &&
    env.GOOGLE_AGENDA_CLIENT_SECRET &&
    /^[a-f0-9]{64}$/.test(env.GOOGLE_AGENDA_KEY || '')
  );
}

function isDevScopeAllowed(env: Env, userId: string, communityId: string): boolean {
  const ids = (env.GOOGLE_AGENDA_TESTER_IDS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
  return Boolean(
    env.SITE_ENV === 'development' &&
    env.APP_ORIGIN === 'https://dev.endurance-manager.app' &&
    env.GOOGLE_AGENDA_ENABLED === 'on' &&
    env.GOOGLE_AGENDA_COMMUNITY_ID &&
    communityId === env.GOOGLE_AGENDA_COMMUNITY_ID &&
    ids.length > 0 &&
    ids.every(id => /^\d{15,22}$/.test(id)) &&
    ids.includes(userId)
  );
}

export async function projectPilotGoogleRaces(
  env: Env,
  userId: string,
  communityId: string,
  atMs = Date.now(),
  siteOrigin = env.APP_ORIGIN
): Promise<ProjectionResult> {
  const permissionsMap = await membershipsPermissions(env, userId);
  const entry = permissionsMap.get(communityId);
  if (!entry || !entry.permissions.has('access')) {
    return {eligible: false, events: [], pending: []};
  }

  const rows = ((
    await env.DB.prepare(
      `SELECT e.id,e.name,e.sim,e.circuit,e.format,e.departures,e.duration_minutes,e.duration_hours,
        e.schedule_pending,e.official_schedule_status,r.departure_id,r.category,c.name AS crew_name,c.car AS crew_car
      FROM participants p
      JOIN registrations r ON r.participant_id=p.id
      JOIN events e ON e.id=r.event_id
      LEFT JOIN crew_members cm ON cm.registration_id=r.id
      LEFT JOIN crews c ON c.id=cm.crew_id
      WHERE p.user_id=? AND r.community_id=? AND r.status<>'unavailable' AND e.last_start>?
      ORDER BY e.last_start,e.id LIMIT 500`
    )
      .bind(userId, communityId, atMs - PAST_DAYS * DAY_MS)
      .all()
  ).results || []) as RegistrationProjectionRow[];

  // Group rows per event to handle crew departures and ambiguous multiple starts cleanly.
  const byEvent = new Map<string, RegistrationProjectionRow[]>();
  for (const row of rows) {
    const list = byEvent.get(row.id) || [];
    list.push(row);
    byEvent.set(row.id, list);
  }

  const events: ProjectedGoogleRace[] = [];
  const pending: PendingGoogleRace[] = [];

  for (const [eventId, eventRows] of byEvent) {
    const sample = eventRows[0];
    if (sample.official_schedule_status === 'cancelled') continue;
    const url = siteOrigin + racePath({id: eventId, circuit: sample.circuit, sim: sample.sim});

    // Prefer crew-assigned departure(s) when the pilot is placed in a crew for this event.
    const crewRows = eventRows.filter(row => Boolean(row.crew_name));
    const activeRows = crewRows.length > 0 ? crewRows : eventRows;

    // Deduplicate by departure_id, keeping crew metadata if present.
    const byDeparture = new Map<string, RegistrationProjectionRow>();
    for (const row of activeRows) {
      const existing = byDeparture.get(row.departure_id);
      if (!existing || (!existing.crew_name && row.crew_name)) byDeparture.set(row.departure_id, row);
    }

    // Multiple non-crew departures on an endurance mean the final start is not settled yet.
    if (crewRows.length === 0 && (sample.format || 'endurance') !== 'solo' && byDeparture.size > 1) {
      pending.push({eventId, name: sample.name, reason: 'Départ à confirmer', url});
      continue;
    }

    const departures = parseDepartures(sample.departures);
    for (const [departureId, row] of byDeparture) {
      const departure = departures.find(item => String(item.id || '') === departureId);
      const startsAt = Number(departure?.startsAt);
      const waiting = Boolean(sample.schedule_pending) || departure?.tbd === true || sample.official_schedule_status === 'postponed';
      if (waiting) {
        pending.push({eventId, name: sample.name, reason: 'Horaire à confirmer', url});
        continue;
      }
      if (!Number.isFinite(startsAt) || startsAt <= 0) continue;

      const minutes = eventMinutes({
        durationMinutes: sample.duration_minutes ?? undefined,
        durationHours: sample.duration_hours ?? undefined
      });
      const endsAt = sample.format === 'solo' ? startsAt + minutes * 60_000 : raceFinishAt(startsAt, minutes);
      const circuit = CIRCUITS.find(item => item.id === sample.circuit);
      const validCircuit = circuit && !circuit.random && !circuit.id.endsWith('-tbd') ? circuit.name : undefined;
      const sourceKey = `em:${communityId}:${eventId}:${departureId}`;
      const game = simLabel(sample.sim);
      const descriptionLines = [
        game ? `Jeu : ${game}` : '',
        validCircuit ? `Circuit : ${validCircuit}` : '',
        row.category ? `Catégorie : ${row.category}` : '',
        row.crew_name ? `Équipage : ${row.crew_name}` : '',
        row.crew_car ? `Voiture : ${row.crew_car}` : '',
        `Fiche Endurance Manager : ${url}`
      ].filter(Boolean);

      const payload: GoogleEventPayload = {
        summary: sample.name,
        ...(validCircuit ? {location: validCircuit} : {}),
        description: descriptionLines.join('\n'),
        start: {dateTime: new Date(startsAt).toISOString(), timeZone: GOOGLE_AGENDA_TIMEZONE},
        end: {dateTime: new Date(endsAt).toISOString(), timeZone: GOOGLE_AGENDA_TIMEZONE},
        extendedProperties: {
          private: {
            emApp: 'endurance-manager',
            emSourceKey: sourceKey,
            emCommunityId: communityId
          }
        }
      };
      events.push({sourceKey, payload, payloadHash: await hashPayload(payload)});
    }
  }

  return {eligible: true, events, pending};
}

class SyncHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function exchangeAccessToken(
  env: Env,
  refreshToken: string,
  fetcher: typeof fetch
): Promise<{accessToken?: string; invalidGrant?: boolean; retryable?: boolean}> {
  try {
    const response = await fetcher(TOKEN_URL, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        client_id: env.GOOGLE_AGENDA_CLIENT_ID || '',
        client_secret: env.GOOGLE_AGENDA_CLIENT_SECRET || '',
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000)
    });
    if (response.ok) {
      const data = (await response.json()) as {access_token?: unknown};
      if (typeof data.access_token === 'string' && data.access_token) return {accessToken: data.access_token};
      return {retryable: true};
    }
    if (response.status === 400 || response.status === 401) {
      const body = (await response.json().catch(() => null)) as {error?: unknown} | null;
      if (body?.error === 'invalid_grant' || response.status === 401) return {invalidGrant: true};
      return {invalidGrant: false, retryable: false};
    }
    if (response.status === 429 || response.status >= 500) return {retryable: true};
    return {retryable: false};
  } catch {
    return {retryable: true};
  }
}

async function googleRequest<T>(
  fetcher: typeof fetch,
  accessToken: string,
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown
): Promise<{status: number; data: T | null}> {
  const response = await fetcher(`${CALENDAR_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body !== undefined ? {'Content-Type': 'application/json'} : {})
    },
    ...(body !== undefined ? {body: JSON.stringify(body)} : {}),
    redirect: 'error',
    signal: AbortSignal.timeout(12_000)
  });
  if (response.status === 204) return {status: 204, data: null};
  if (response.status === 404 || response.status === 410) return {status: response.status, data: null};
  if (!response.ok) throw new SyncHttpError(response.status, `Google Calendar HTTP ${response.status}`);
  const data = (await response.json().catch(() => null)) as T | null;
  return {status: response.status, data};
}

async function applyCalendarColorBestEffort(fetcher: typeof fetch, accessToken: string, calendarId: string): Promise<void> {
  try {
    await googleRequest(fetcher, accessToken, `/users/me/calendarList/${encodeURIComponent(calendarId)}?colorRgbFormat=true`, 'PATCH', {
      backgroundColor: GOOGLE_AGENDA_CALENDAR_COLOR,
      foregroundColor: GOOGLE_AGENDA_CALENDAR_TEXT
    });
  } catch {
    // Some restricted scopes may refuse calendarList color customization; never block sync for color.
  }
}

async function ensureCalendar(
  env: Env,
  fetcher: typeof fetch,
  accessToken: string,
  userId: string,
  communityId: string,
  currentCalendarId: string | null,
  stamp: number
): Promise<{calendarId: string; created: boolean}> {
  if (currentCalendarId) {
    const check = await googleRequest<{id?: string}>(fetcher, accessToken, `/calendars/${encodeURIComponent(currentCalendarId)}`, 'GET');
    if (check.status === 200 && check.data?.id) {
      return {calendarId: currentCalendarId, created: false};
    }
    if (check.status !== 404 && check.status !== 410) {
      throw new SyncHttpError(check.status, 'Vérification de l’agenda Google impossible.');
    }
  }
  const inserted = await googleRequest<{id?: string}>(fetcher, accessToken, '/calendars', 'POST', {
    summary: GOOGLE_AGENDA_CALENDAR_NAME,
    timeZone: GOOGLE_AGENDA_TIMEZONE,
    description: 'Courses synchronisées automatiquement depuis Endurance Manager'
  });
  const calendarId = inserted.data?.id;
  if (!calendarId) throw new SyncHttpError(502, 'Création de l’agenda Google impossible.');
  await applyCalendarColorBestEffort(fetcher, accessToken, calendarId);
  await env.DB.prepare(
    `INSERT INTO google_agenda_sync_state(user_id,community_id,calendar_id,status,reconnect_required,updated_at)
     VALUES(?,?,?,'syncing',0,?)
     ON CONFLICT(user_id) DO UPDATE SET community_id=excluded.community_id,calendar_id=excluded.calendar_id,updated_at=excluded.updated_at`
  )
    .bind(userId, communityId, calendarId, stamp)
    .run();
  return {calendarId, created: true};
}

async function listManagedEvents(fetcher: typeof fetch, accessToken: string, calendarId: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({
      privateExtendedProperty: 'emApp=endurance-manager',
      showDeleted: 'false',
      maxResults: '250',
      ...(pageToken ? {pageToken} : {})
    });
    const res = await googleRequest<{items?: GoogleListItem[]; nextPageToken?: string}>(
      fetcher,
      accessToken,
      `/calendars/${encodeURIComponent(calendarId)}/events?${query.toString()}`,
      'GET'
    );
    for (const item of res.data?.items || []) {
      const id = typeof item.id === 'string' ? item.id : '';
      const sourceKey = item.extendedProperties?.private?.emSourceKey;
      if (id && sourceKey) found.set(sourceKey, id);
    }
    if (!res.data?.nextPageToken) break;
    pageToken = res.data.nextPageToken;
  }
  return found;
}

async function markReconnectRequired(env: Env, userId: string, communityId: string, stamp: number): Promise<void> {
  const message = 'Ton autorisation Google a expiré. Reconnecte Google Agenda.';
  await env.DB.prepare(
    `INSERT INTO google_agenda_sync_state(user_id,community_id,status,last_error,last_attempt_at,reconnect_required,updated_at)
     VALUES(?,?,'reconnect_required',?,?,1,?)
     ON CONFLICT(user_id) DO UPDATE SET status='reconnect_required',last_error=excluded.last_error,
       last_attempt_at=excluded.last_attempt_at,reconnect_required=1,updated_at=excluded.updated_at`
  )
    .bind(userId, communityId, message, stamp, stamp)
    .run();
  await env.DB.prepare('DELETE FROM google_agenda_outbox WHERE user_id=?').bind(userId).run();
}

async function scheduleRetry(env: Env, userId: string, communityId: string, reason: string, stamp: number, message: string): Promise<void> {
  const current = (await env.DB.prepare('SELECT attempts FROM google_agenda_outbox WHERE user_id=?').bind(userId).first()) as {
    attempts?: number;
  } | null;
  const attempts = Number(current?.attempts || 0) + 1;
  const delay = BACKOFF_SECONDS[Math.min(attempts - 1, BACKOFF_SECONDS.length - 1)];
  await env.DB.prepare(
    `INSERT INTO google_agenda_outbox(user_id,community_id,reason,attempts,next_attempt_at,queued_at,last_error)
     VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,
       reason=excluded.reason,last_error=excluded.last_error`
  )
    .bind(userId, communityId, reason, attempts, stamp + delay, stamp, message)
    .run();
}

export async function readGoogleSyncState(env: Env, userId: string, communityId: string, atMs = Date.now()): Promise<GoogleSyncStateView> {
  const row = (await env.DB.prepare(
    'SELECT calendar_id,last_synced_at,status,last_error,reconnect_required,synced_count,pending_count FROM google_agenda_sync_state WHERE user_id=? AND community_id=?'
  )
    .bind(userId, communityId)
    .first()) as SyncStateRow | null;
  const projection = await projectPilotGoogleRaces(env, userId, communityId, atMs).catch(() => ({
    eligible: false,
    events: [] as ProjectedGoogleRace[],
    pending: [] as PendingGoogleRace[]
  }));
  const status = (row?.status || 'idle') as GoogleSyncStateView['status'];
  return {
    status,
    lastSyncedAt: row?.last_synced_at ?? null,
    lastError: row?.last_error ?? null,
    reconnectRequired: Number(row?.reconnect_required || 0) === 1,
    syncedCount: Number(row?.synced_count || 0),
    pendingCount: projection.pending.length,
    pendingRaces: projection.pending
  };
}

export async function syncPilotGoogleAgenda(
  env: Env,
  userId: string,
  options: {fetcher?: typeof fetch; reason?: string; atMs?: number; reconcile?: boolean} = {}
): Promise<{ok: boolean; status: string; syncedCount?: number; pendingCount?: number; error?: string}> {
  const fetcher = options.fetcher || fetch;
  const atMs = options.atMs ?? Date.now();
  const stamp = Math.floor(atMs / 1000);
  const reason = options.reason || 'manual';

  if (!isConfigured(env)) return {ok: false, status: 'unconfigured'};
  const connection = (await env.DB.prepare(
    'SELECT user_id,community_id,refresh_cipher,connected_at FROM google_agenda_connections WHERE user_id=?'
  )
    .bind(userId)
    .first()) as ConnectionRow | null;
  if (!connection) return {ok: false, status: 'disconnected'};

  if (!isDevScopeAllowed(env, userId, connection.community_id)) {
    await env.DB.prepare(
      `INSERT INTO google_agenda_sync_state(user_id,community_id,status,last_error,last_attempt_at,reconnect_required,updated_at)
       VALUES(?,?,'disabled','La synchronisation est désactivée pour ce compte ou cette communauté.',?,0,?)
       ON CONFLICT(user_id) DO UPDATE SET status='disabled',last_error=excluded.last_error,last_attempt_at=excluded.last_attempt_at,updated_at=excluded.updated_at`
    )
      .bind(userId, connection.community_id, stamp, stamp)
      .run();
    await env.DB.prepare('DELETE FROM google_agenda_outbox WHERE user_id=?').bind(userId).run();
    return {ok: false, status: 'disabled'};
  }

  const projection = await projectPilotGoogleRaces(env, userId, connection.community_id, atMs);
  if (!projection.eligible) {
    // Do not wipe personal calendar events when community access is gone; simply stop syncing.
    await env.DB.prepare(
      `INSERT INTO google_agenda_sync_state(user_id,community_id,status,last_error,last_attempt_at,updated_at)
       VALUES(?,?,'disabled','Accès à la communauté requis pour synchroniser.',?,?)
       ON CONFLICT(user_id) DO UPDATE SET status='disabled',last_error=excluded.last_error,last_attempt_at=excluded.last_attempt_at,updated_at=excluded.updated_at`
    )
      .bind(userId, connection.community_id, stamp, stamp)
      .run();
    await env.DB.prepare('DELETE FROM google_agenda_outbox WHERE user_id=?').bind(userId).run();
    return {ok: false, status: 'disabled'};
  }

  let refreshToken = '';
  try {
    refreshToken = await unsealRefresh(env.GOOGLE_AGENDA_KEY!, connection.refresh_cipher, refreshContext(userId, connection.community_id));
  } catch {
    await markReconnectRequired(env, userId, connection.community_id, stamp);
    return {ok: false, status: 'reconnect_required', error: 'Ton autorisation Google ne peut plus être lue.'};
  }

  const tokenResult = await exchangeAccessToken(env, refreshToken, fetcher);
  if (tokenResult.invalidGrant) {
    await markReconnectRequired(env, userId, connection.community_id, stamp);
    return {ok: false, status: 'reconnect_required', error: 'Ton autorisation Google a expiré.'};
  }
  if (!tokenResult.accessToken) {
    const message = 'Google Agenda est momentanément indisponible. Nouvelle tentative automatique prévue.';
    await env.DB.prepare(
      `INSERT INTO google_agenda_sync_state(user_id,community_id,status,last_error,last_attempt_at,updated_at)
       VALUES(?,?,'error',?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET status='error',last_error=excluded.last_error,last_attempt_at=excluded.last_attempt_at,updated_at=excluded.updated_at`
    )
      .bind(userId, connection.community_id, message, stamp, stamp)
      .run();
    if (tokenResult.retryable !== false) await scheduleRetry(env, userId, connection.community_id, reason, stamp, message);
    return {ok: false, status: 'error', error: message};
  }

  const accessToken = tokenResult.accessToken;
  const stateRow = (await env.DB.prepare('SELECT calendar_id,last_synced_at FROM google_agenda_sync_state WHERE user_id=?')
    .bind(userId)
    .first()) as {calendar_id: string | null; last_synced_at: number | null} | null;

  try {
    const {calendarId, created} = await ensureCalendar(
      env,
      fetcher,
      accessToken,
      userId,
      connection.community_id,
      stateRow?.calendar_id ?? null,
      stamp
    );
    const oldCalendarId = stateRow?.calendar_id;
    if (oldCalendarId && oldCalendarId !== calendarId) {
      await env.DB.prepare('DELETE FROM google_agenda_events WHERE user_id=?').bind(userId).run();
    }

    const mappedRows = ((
      await env.DB.prepare('SELECT source_key,google_event_id,payload_hash FROM google_agenda_events WHERE user_id=?').bind(userId).all()
    ).results || []) as MappedEventRow[];
    const mapped = new Map(mappedRows.map(row => [row.source_key, row]));

    // On initial sync, reconnect, or when creating events with empty mapping, reconcile existing EM-owned events.
    const needsReconcile = options.reconcile || created || !stateRow?.last_synced_at || mapped.size === 0;
    const remoteBySource = needsReconcile ? await listManagedEvents(fetcher, accessToken, calendarId) : new Map<string, string>();

    const targetKeys = new Set(projection.events.map(item => item.sourceKey));
    for (const item of projection.events) {
      const existing = mapped.get(item.sourceKey);
      if (existing && existing.payload_hash === item.payloadHash) continue;

      let eventId = existing?.google_event_id || remoteBySource.get(item.sourceKey) || '';
      if (eventId) {
        const updated = await googleRequest<{id?: string}>(
          fetcher,
          accessToken,
          `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
          'PUT',
          item.payload
        );
        if (updated.status === 404 || updated.status === 410) eventId = '';
      }
      if (!eventId) {
        const inserted = await googleRequest<{id?: string}>(
          fetcher,
          accessToken,
          `/calendars/${encodeURIComponent(calendarId)}/events`,
          'POST',
          item.payload
        );
        if (!inserted.data?.id) throw new SyncHttpError(502, 'Création d’événement Google impossible.');
        eventId = inserted.data.id;
      }
      await env.DB.prepare(
        `INSERT INTO google_agenda_events(user_id,source_key,google_event_id,payload_hash,updated_at)
         VALUES(?,?,?,?,?)
         ON CONFLICT(user_id,source_key) DO UPDATE SET google_event_id=excluded.google_event_id,
           payload_hash=excluded.payload_hash,updated_at=excluded.updated_at`
      )
        .bind(userId, item.sourceKey, eventId, item.payloadHash, stamp)
        .run();
    }

    // Delete events managed by EM that are no longer in the target set (cancelled, withdrawn, absent, TBD, ambiguous).
    const toDelete = new Map<string, string>();
    for (const [sourceKey, row] of mapped) {
      if (!targetKeys.has(sourceKey)) toDelete.set(sourceKey, row.google_event_id);
    }
    for (const [sourceKey, remoteId] of remoteBySource) {
      if (!targetKeys.has(sourceKey) && !toDelete.has(sourceKey)) toDelete.set(sourceKey, remoteId);
    }
    for (const [sourceKey, googleEventId] of toDelete) {
      const deleted = await googleRequest(
        fetcher,
        accessToken,
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(googleEventId)}`,
        'DELETE'
      );
      if (deleted.status === 200 || deleted.status === 204 || deleted.status === 404 || deleted.status === 410) {
        await env.DB.prepare('DELETE FROM google_agenda_events WHERE user_id=? AND source_key=?').bind(userId, sourceKey).run();
      }
    }

    await env.DB.prepare(
      `INSERT INTO google_agenda_sync_state(user_id,community_id,calendar_id,last_synced_at,last_attempt_at,status,last_error,reconnect_required,synced_count,pending_count,updated_at)
       VALUES(?,?,?,?,?,'ok',NULL,0,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET community_id=excluded.community_id,calendar_id=excluded.calendar_id,
         last_synced_at=excluded.last_synced_at,last_attempt_at=excluded.last_attempt_at,status='ok',last_error=NULL,
         reconnect_required=0,synced_count=excluded.synced_count,pending_count=excluded.pending_count,updated_at=excluded.updated_at`
    )
      .bind(userId, connection.community_id, calendarId, stamp, stamp, projection.events.length, projection.pending.length, stamp)
      .run();
    await env.DB.prepare('DELETE FROM google_agenda_outbox WHERE user_id=?').bind(userId).run();
    return {ok: true, status: 'ok', syncedCount: projection.events.length, pendingCount: projection.pending.length};
  } catch (error) {
    if (error instanceof SyncHttpError && error.status === 401) {
      await markReconnectRequired(env, userId, connection.community_id, stamp);
      return {ok: false, status: 'reconnect_required', error: 'Ton autorisation Google a expiré.'};
    }
    const retryable = !(error instanceof SyncHttpError) || error.status === 429 || error.status >= 500;
    const message =
      error instanceof SyncHttpError && error.status === 429
        ? 'Limite temporaire Google atteinte. Nouvelle tentative automatique prévue.'
        : 'Synchronisation interrompue. Nouvelle tentative automatique prévue.';
    await env.DB.prepare(
      `INSERT INTO google_agenda_sync_state(user_id,community_id,status,last_error,last_attempt_at,updated_at)
       VALUES(?,?,'error',?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET status='error',last_error=excluded.last_error,last_attempt_at=excluded.last_attempt_at,updated_at=excluded.updated_at`
    )
      .bind(userId, connection.community_id, message, stamp, stamp)
      .run();
    if (retryable) await scheduleRetry(env, userId, connection.community_id, reason, stamp, message);
    return {ok: false, status: 'error', error: message};
  }
}

export async function deleteManagedGoogleEvents(
  env: Env,
  userId: string,
  communityId: string,
  refreshToken: string,
  fetcher: typeof fetch = fetch
): Promise<{ok: boolean; deleted: number}> {
  const state = (await env.DB.prepare('SELECT calendar_id FROM google_agenda_sync_state WHERE user_id=? AND community_id=?')
    .bind(userId, communityId)
    .first()) as {calendar_id: string | null} | null;
  if (!state?.calendar_id) {
    await env.DB.prepare('DELETE FROM google_agenda_events WHERE user_id=?').bind(userId).run();
    return {ok: true, deleted: 0};
  }
  const tokenResult = await exchangeAccessToken(env, refreshToken, fetcher);
  if (!tokenResult.accessToken) return {ok: false, deleted: 0};
  const mappedRows = ((
    await env.DB.prepare('SELECT source_key,google_event_id FROM google_agenda_events WHERE user_id=?').bind(userId).all()
  ).results || []) as {source_key: string; google_event_id: string}[];
  let deleted = 0;
  try {
    for (const row of mappedRows) {
      const res = await googleRequest(
        fetcher,
        tokenResult.accessToken,
        `/calendars/${encodeURIComponent(state.calendar_id)}/events/${encodeURIComponent(row.google_event_id)}`,
        'DELETE'
      );
      if (res.status === 200 || res.status === 204 || res.status === 404 || res.status === 410) {
        await env.DB.prepare('DELETE FROM google_agenda_events WHERE user_id=? AND source_key=?').bind(userId, row.source_key).run();
        deleted++;
      }
    }
    return {ok: true, deleted};
  } catch {
    return {ok: false, deleted};
  }
}

export async function enqueueGoogleAgendaForCommunity(
  env: Env,
  communityId: string | null,
  reason: string,
  shared = false,
  stamp = Math.floor(Date.now() / 1000)
): Promise<number> {
  if (env.GOOGLE_AGENDA_ENABLED !== 'on') return 0;
  const rows = ((shared || !communityId
    ? await env.DB.prepare('SELECT user_id,community_id FROM google_agenda_connections').all()
    : await env.DB.prepare('SELECT user_id,community_id FROM google_agenda_connections WHERE community_id=?').bind(communityId).all()
  ).results || []) as {user_id: string; community_id: string}[];
  let queued = 0;
  for (const row of rows) {
    if (!isDevScopeAllowed(env, row.user_id, row.community_id)) continue;
    await env.DB.prepare(
      `INSERT INTO google_agenda_outbox(user_id,community_id,reason,attempts,next_attempt_at,queued_at,last_error)
       VALUES(?,?,?,0,?,?,NULL)
       ON CONFLICT(user_id) DO UPDATE SET reason=excluded.reason,next_attempt_at=excluded.next_attempt_at,queued_at=excluded.queued_at`
    )
      .bind(row.user_id, row.community_id, reason, stamp, stamp)
      .run();
    queued++;
  }
  return queued;
}

export async function flushGoogleAgendaOutbox(
  env: Env,
  options: {limit?: number; fetcher?: typeof fetch; atMs?: number} = {}
): Promise<number> {
  if (env.GOOGLE_AGENDA_ENABLED !== 'on' || !isConfigured(env)) return 0;
  const atMs = options.atMs ?? Date.now();
  const stamp = Math.floor(atMs / 1000);
  const limit = Math.max(1, Math.min(options.limit ?? 5, 20));
  const due = ((
    await env.DB.prepare('SELECT user_id,reason FROM google_agenda_outbox WHERE next_attempt_at<=? ORDER BY next_attempt_at LIMIT ?')
      .bind(stamp, limit)
      .all()
  ).results || []) as {user_id: string; reason: string}[];
  let processed = 0;
  for (const row of due) {
    await syncPilotGoogleAgenda(env, row.user_id, {fetcher: options.fetcher, reason: row.reason, atMs});
    processed++;
  }
  return processed;
}

export async function purgeExpiredGoogleAgendaStates(env: Env, stamp = Math.floor(Date.now() / 1000)): Promise<void> {
  await env.DB.prepare('DELETE FROM google_agenda_oauth_states WHERE expires_at<?').bind(stamp).run();
}
