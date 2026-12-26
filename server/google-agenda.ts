import type {Env} from './types.ts';
import {deleteManagedGoogleEvents, readGoogleSyncState, syncPilotGoogleAgenda} from './google-agenda-sync.ts';

// DEV beta (Lot 2): OAuth authorization + automatic synchronization of the pilot's confirmed races
// into a dedicated secondary calendar ("Endurance Manager").
export const GOOGLE_AGENDA_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
export const GOOGLE_AGENDA_CALLBACK = '/api/me/google-agenda/callback';
const BASE = '/api/me/google-agenda';
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
const TTL = 600;
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface GoogleAgendaPilot {
  userId: string;
  sessionHash: string;
  communityId: string;
  hasAccess: boolean;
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
function randomHex(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}
async function digest(value: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value)));
}
export async function pkceChallenge(verifier: string): Promise<string> {
  return btoa(String.fromCharCode(...(await digest(verifier))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
async function key(secret: string): Promise<CryptoKey> {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('Clé de connexion indisponible.');
  return crypto.subtle.importKey('raw', unhex(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(secret: string, value: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv, additionalData: enc.encode(context)},
    await key(secret),
    enc.encode(value)
  );
  return hex(iv) + '.' + hex(new Uint8Array(body));
}
export async function unseal(secret: string, value: string, context: string): Promise<string> {
  const [iv, body] = value.split('.');
  if (!iv || !body || iv.length !== 24) throw new Error('Données de connexion invalides.');
  return dec.decode(
    await crypto.subtle.decrypt({name: 'AES-GCM', iv: unhex(iv), additionalData: enc.encode(context)}, await key(secret), unhex(body))
  );
}

export function googleAgendaEligible(env: Env, pilot: GoogleAgendaPilot, requestOrigin: string): boolean {
  // DEV has separate test communities, not the real FMT. Never enable on main,
  // and do not inherit platform managers' or DEV testers' broader permissions.
  const ids = (env.GOOGLE_AGENDA_TESTER_IDS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
  return Boolean(
    env.SITE_ENV === 'development' &&
    env.APP_ORIGIN === 'https://dev.endurance-manager.app' &&
    requestOrigin === env.APP_ORIGIN &&
    env.GOOGLE_AGENDA_ENABLED === 'on' &&
    env.GOOGLE_AGENDA_COMMUNITY_ID &&
    pilot.communityId === env.GOOGLE_AGENDA_COMMUNITY_ID &&
    pilot.hasAccess &&
    /^[a-f0-9]{64}$/.test(pilot.sessionHash) &&
    ids.length > 0 &&
    ids.every(id => /^\d{15,22}$/.test(id)) &&
    ids.includes(pilot.userId)
  );
}

function configured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_AGENDA_CLIENT_ID?.endsWith('.apps.googleusercontent.com') &&
    env.GOOGLE_AGENDA_CLIENT_SECRET &&
    /^[a-f0-9]{64}$/.test(env.GOOGLE_AGENDA_KEY || '')
  );
}
function context(pilot: GoogleAgendaPilot, purpose: string): string {
  return 'em-google-agenda-dev:' + pilot.userId + ':' + pilot.communityId + ':' + purpose;
}
function json(value: object, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'}
  });
}
function error(message: string, status = 400): Response {
  return json({error: message}, status);
}
function callbackPage(success: boolean, message: string): Response {
  // All messages here are constant application text, never Google error or request content.
  return new Response(
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Google Agenda · Endurance Manager</title></head><body><main><h1>' +
      (success ? 'Google Agenda connecté' : 'Connexion non terminée') +
      '</h1><p>' +
      message +
      '</p><p><a href="/">Revenir à Endurance Manager</a></p></main></body></html>',
    {
      status: success ? 200 : 400,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        'X-Robots-Tag': 'noindex'
      }
    }
  );
}
async function revoke(fetcher: typeof fetch, refresh: string): Promise<boolean> {
  try {
    const response = await fetcher(REVOKE, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({token: refresh}),
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    });
    // Google documents invalid_token as a possible response if already revoked.
    if (response.ok) return true;
    if (response.status !== 400) return false;
    const value = (await response.json().catch(() => null)) as {error?: unknown} | null;
    return value?.error === 'invalid_token';
  } catch {
    return false;
  }
}

export async function googleAgendaApi(
  request: Request,
  env: Env,
  pilot: GoogleAgendaPilot,
  fetcher: typeof fetch = fetch,
  ctx?: Pick<ExecutionContext, 'waitUntil'>
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path !== BASE && !path.startsWith(BASE + '/')) return null;
  const callback = path === GOOGLE_AGENDA_CALLBACK && request.method === 'GET';
  const unavailable = () => callbackPage(false, 'Cette connexion est réservée aux testeurs invités sur DEV.');
  if (!googleAgendaEligible(env, pilot, url.origin)) {
    if (path === BASE && request.method === 'GET') return json({available: false});
    return callback ? unavailable() : error('Cette connexion est réservée aux testeurs invités sur DEV.', 403);
  }
  if (path === BASE && request.method === 'GET') {
    if (!configured(env)) return json({available: true, ready: false, connected: false});
    const row = await env.DB.prepare('SELECT connected_at FROM google_agenda_connections WHERE user_id=? AND community_id=?')
      .bind(pilot.userId, pilot.communityId)
      .first();
    if (!row) {
      return json({
        available: true,
        ready: true,
        connected: false,
        connectedAt: null,
        status: 'idle',
        lastSyncedAt: null,
        lastError: null,
        reconnectRequired: false,
        syncedCount: 0,
        pendingCount: 0,
        pendingRaces: []
      });
    }
    const syncState = await readGoogleSyncState(env, pilot.userId, pilot.communityId).catch(() => null);
    return json({
      available: true,
      ready: true,
      connected: true,
      connectedAt: row.connected_at ?? null,
      status: syncState?.status ?? 'idle',
      lastSyncedAt: syncState?.lastSyncedAt ?? null,
      lastError: syncState?.lastError ?? null,
      reconnectRequired: syncState?.reconnectRequired ?? false,
      syncedCount: syncState?.syncedCount ?? 0,
      pendingCount: syncState?.pendingCount ?? 0,
      pendingRaces: syncState?.pendingRaces ?? []
    });
  }
  if (!configured(env))
    return callback
      ? callbackPage(false, 'La configuration Google est en attente.')
      : error('La configuration Google est en attente.', 503);

  const stamp = Math.floor(Date.now() / 1000);
  const secret = env.GOOGLE_AGENDA_KEY!;
  const redirectUri = env.APP_ORIGIN + GOOGLE_AGENDA_CALLBACK;
  if (path === BASE + '/start' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return error('Origine refusée.', 403);
    const existing = await env.DB.prepare(
      `SELECT c.user_id, COALESCE(s.reconnect_required, 0) AS reconnect_required
       FROM google_agenda_connections c
       LEFT JOIN google_agenda_sync_state s ON s.user_id=c.user_id
       WHERE c.user_id=?`
    )
      .bind(pilot.userId)
      .first();
    if (existing && Number(existing.reconnect_required || 0) !== 1) return error('Déconnecte d’abord ton compte Google.', 409);
    const state = randomHex();
    const verifier = randomHex();
    const stateHash = hex(await digest(state));
    const sealed = await seal(secret, verifier, context(pilot, 'pkce'));
    const saved = await env.DB.prepare(
      `INSERT INTO google_agenda_oauth_states(user_id,community_id,session_hash,state_hash,verifier,expires_at,used_at)
      VALUES(?,?,?,?,?,?,NULL)
      ON CONFLICT(user_id) DO UPDATE SET community_id=excluded.community_id,session_hash=excluded.session_hash,
        state_hash=excluded.state_hash,verifier=excluded.verifier,expires_at=excluded.expires_at,used_at=NULL
      WHERE google_agenda_oauth_states.used_at IS NULL OR google_agenda_oauth_states.expires_at<?
      RETURNING state_hash`
    )
      .bind(pilot.userId, pilot.communityId, pilot.sessionHash, stateHash, sealed, stamp + TTL, stamp)
      .first();
    if (!saved) return error('Une connexion est déjà en cours. Réessaie bientôt.', 409);
    const authorization = new URL(AUTHORIZE);
    authorization.search = new URLSearchParams({
      client_id: env.GOOGLE_AGENDA_CLIENT_ID!,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: GOOGLE_AGENDA_SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'false',
      state,
      code_challenge: await pkceChallenge(verifier),
      code_challenge_method: 'S256'
    }).toString();
    return json({authorizationUrl: authorization.href});
  }

  if (callback) {
    const state = url.searchParams.get('state') || '';
    if (!/^[a-f0-9]{64}$/.test(state)) return callbackPage(false, 'Retour Google invalide. Relance la connexion depuis Endurance Manager.');
    const stateHash = hex(await digest(state));
    const saved = await env.DB.prepare(
      `UPDATE google_agenda_oauth_states SET used_at=? WHERE user_id=? AND community_id=? AND session_hash=? AND state_hash=?
       AND expires_at>=? AND used_at IS NULL RETURNING verifier`
    )
      .bind(stamp, pilot.userId, pilot.communityId, pilot.sessionHash, stateHash, stamp)
      .first();
    if (!saved) return callbackPage(false, 'La demande a expiré ou a déjà été utilisée. Relance la connexion.');
    const clearState = () =>
      env.DB.prepare('DELETE FROM google_agenda_oauth_states WHERE user_id=? AND state_hash=?').bind(pilot.userId, stateHash).run();
    const code = url.searchParams.get('code') || '';
    if (url.searchParams.has('error') || !code || code.length > 2048) {
      await clearState();
      return callbackPage(false, 'L’autorisation a été refusée ou annulée.');
    }
    let refresh = '';
    try {
      const verifier = await unseal(secret, String(saved.verifier), context(pilot, 'pkce'));
      const response = await fetcher(TOKEN, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({
          client_id: env.GOOGLE_AGENDA_CLIENT_ID!,
          client_secret: env.GOOGLE_AGENDA_CLIENT_SECRET!,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code,
          code_verifier: verifier
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) return callbackPage(false, 'Google n’a pas validé la connexion. Réessaie depuis Endurance Manager.');
      const result = (await response.json()) as {refresh_token?: unknown; scope?: unknown};
      if (typeof result.refresh_token === 'string') refresh = result.refresh_token;
      const scopes = typeof result.scope === 'string' ? result.scope.trim().split(/\s+/) : [];
      if (!refresh || refresh.length > 4096 || scopes.length !== 1 || scopes[0] !== GOOGLE_AGENDA_SCOPE) {
        if (refresh) await revoke(fetcher, refresh);
        return callbackPage(false, 'Google n’a pas accordé exactement l’autorisation requise. Aucun accès n’a été enregistré.');
      }
      const cipher = await seal(secret, refresh, context(pilot, 'refresh'));
      // Allow overwriting an expired grant (reconnect_required = 1) without duplicating the calendar or events.
      const existing = await env.DB.prepare(
        `SELECT c.user_id, COALESCE(s.reconnect_required, 0) AS reconnect_required
         FROM google_agenda_connections c
         LEFT JOIN google_agenda_sync_state s ON s.user_id=c.user_id
         WHERE c.user_id=?`
      )
        .bind(pilot.userId)
        .first();
      if (existing && Number(existing.reconnect_required || 0) !== 1) {
        await revoke(fetcher, refresh);
        return callbackPage(false, 'Un compte Google est déjà connecté. Déconnecte-le d’abord si tu souhaites le remplacer.');
      }
      const written = await env.DB.prepare(
        `INSERT INTO google_agenda_connections(user_id,community_id,refresh_cipher,connected_at)
         SELECT user_id,community_id,?,? FROM google_agenda_oauth_states WHERE user_id=? AND state_hash=? AND used_at IS NOT NULL
         ON CONFLICT(user_id) DO UPDATE SET community_id=excluded.community_id,refresh_cipher=excluded.refresh_cipher,connected_at=excluded.connected_at
         RETURNING user_id`
      )
        .bind(cipher, stamp, pilot.userId, stateHash)
        .first();
      if (!written) {
        await revoke(fetcher, refresh);
        return callbackPage(false, 'La demande n’est plus active. Relance la connexion.');
      }
      const initialSync = syncPilotGoogleAgenda(env, pilot.userId, {fetcher, reason: 'connect', reconcile: true});
      if (ctx?.waitUntil) {
        ctx.waitUntil(initialSync.catch(() => null));
        return callbackPage(
          true,
          'L’autorisation est enregistrée. Ton agenda secondaire « Endurance Manager » et tes courses confirmées sont en cours de synchronisation.'
        );
      }
      await initialSync.catch(() => null);
      return callbackPage(
        true,
        'L’autorisation est enregistrée. Ton agenda secondaire « Endurance Manager » a été créé et tes courses confirmées sont synchronisées.'
      );
    } catch {
      if (refresh) await revoke(fetcher, refresh);
      return callbackPage(false, 'La connexion n’a pas pu être enregistrée. Réessaie.');
    } finally {
      await clearState();
    }
  }

  if (path === BASE + '/sync' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return error('Origine refusée.', 403);
    const result = await syncPilotGoogleAgenda(env, pilot.userId, {fetcher, reason: 'manual', reconcile: true});
    const syncState = await readGoogleSyncState(env, pilot.userId, pilot.communityId).catch(() => null);
    if (!result.ok && result.status === 'disconnected') return error('Aucun compte Google connecté.', 409);
    if (!result.ok && result.status !== 'reconnect_required') {
      return json({ok: false, status: result.status, error: result.error, ...syncState}, 502);
    }
    return json({ok: result.ok, ...syncState});
  }

  if (path === BASE && request.method === 'DELETE') {
    if (request.headers.get('Origin') !== url.origin) return error('Origine refusée.', 403);
    let deleteEvents = false;
    try {
      const body = (await request.json()) as {deleteEvents?: unknown};
      deleteEvents = body?.deleteEvents === true;
    } catch {
      deleteEvents = false;
    }
    await env.DB.prepare('DELETE FROM google_agenda_oauth_states WHERE user_id=?').bind(pilot.userId).run();
    const connection = await env.DB.prepare('SELECT refresh_cipher FROM google_agenda_connections WHERE user_id=? AND community_id=?')
      .bind(pilot.userId, pilot.communityId)
      .first();
    if (!connection) return json({ok: true});
    try {
      const refresh = await unseal(secret, String(connection.refresh_cipher), context(pilot, 'refresh'));
      if (deleteEvents) {
        const cleaned = await deleteManagedGoogleEvents(env, pilot.userId, pilot.communityId, refresh, fetcher);
        if (!cleaned.ok) return error('La suppression des courses dans Google a échoué. Réessaie.', 502);
      }
      if (!(await revoke(fetcher, refresh))) return error('La révocation Google a échoué. Réessaie.', 502);
      await env.DB.prepare('DELETE FROM google_agenda_outbox WHERE user_id=?').bind(pilot.userId).run();
      await env.DB.prepare('DELETE FROM google_agenda_connections WHERE user_id=? AND community_id=? AND refresh_cipher=?')
        .bind(pilot.userId, pilot.communityId, connection.refresh_cipher)
        .run();
      await env.DB.prepare(
        `UPDATE google_agenda_sync_state SET status='idle',reconnect_required=0,last_error=NULL,synced_count=?,updated_at=? WHERE user_id=?`
      )
        .bind(deleteEvents ? 0 : 0, stamp, pilot.userId)
        .run();
      return json({ok: true, deletedEvents: deleteEvents});
    } catch {
      return error('Impossible de terminer la déconnexion. Réessaie.', 502);
    }
  }
  return error('Action introuvable.', 404);
}
