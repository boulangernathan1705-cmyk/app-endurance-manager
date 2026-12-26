import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {GOOGLE_AGENDA_SCOPE, googleAgendaApi, googleAgendaEligible, pkceChallenge, seal, unseal} from '../server/google-agenda.ts';
import type {Env} from '../server/types.ts';

const ORIGIN = 'https://dev.endurance-manager.app',
  BASE = '/api/me/google-agenda',
  PILOT = '222222222222222222',
  OTHER = '333333333333333333',
  SECRET = 'a'.repeat(64),
  GRANT = 'fictitious-refresh-token';
const pilot = {userId: PILOT, communityId: 'fmt-test', sessionHash: 'b'.repeat(64), hasAccess: true};

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE communities(id TEXT PRIMARY KEY);');
  db.prepare('INSERT INTO users VALUES (?),(?)').run(PILOT, OTHER);
  db.prepare('INSERT INTO communities VALUES (?),(?)').run('fmt-test', 'other');
  db.exec(readFileSync(new URL('../migrations/0139_google_agenda_oauth.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0140_google_agenda_sync.sql', import.meta.url), 'utf8'));
  const env = {
    DB: {
      prepare(sql: string) {
        let values: unknown[] = [];
        const statement = {
          bind(...args: unknown[]) {
            values = args;
            return statement;
          },
          async first() {
            return db.prepare(sql).get(...(values as never[])) || null;
          },
          async all() {
            return {results: db.prepare(sql).all(...(values as never[]))};
          },
          async run() {
            return {meta: {changes: db.prepare(sql).run(...(values as never[])).changes}};
          }
        };
        return statement;
      }
    },
    SITE_ENV: 'development',
    APP_ORIGIN: ORIGIN,
    GOOGLE_AGENDA_ENABLED: 'on',
    GOOGLE_AGENDA_COMMUNITY_ID: 'fmt-test',
    GOOGLE_AGENDA_TESTER_IDS: PILOT,
    GOOGLE_AGENDA_CLIENT_ID: 'fake.apps.googleusercontent.com',
    GOOGLE_AGENDA_CLIENT_SECRET: 'fake-secret',
    GOOGLE_AGENDA_KEY: SECRET
  } as unknown as Env;
  const calls: {url: string; form: URLSearchParams}[] = [];
  let scope = GOOGLE_AGENDA_SCOPE;
  const fetcher = (async (input, init) => {
    const url = String(input);
    if (url.startsWith('https://www.googleapis.com/calendar/v3')) {
      if (url.endsWith('/calendars') && init?.method === 'POST') return Response.json({id: 'cal-em-1'});
      if (url.includes('/events')) return Response.json({items: []});
      return Response.json({});
    }
    calls.push({url, form: new URLSearchParams(String(init?.body))});
    if (url.endsWith('/revoke')) return new Response(null, {status: 200});
    return Response.json({refresh_token: GRANT, access_token: 'fake-access-token', scope});
  }) as typeof fetch;
  const call = (path = BASE, method = 'GET', who = pilot, origin = ORIGIN) =>
    googleAgendaApi(new Request(origin + path, {method, headers: {Origin: origin}}), env, who, fetcher);
  const start = async () => new URL((await (await call(BASE + '/start', 'POST'))!.json()).authorizationUrl);
  const callback = (authorization: URL, who = pilot) =>
    call(BASE + '/callback?code=fake-code&state=' + authorization.searchParams.get('state'), 'GET', who);
  return {db, env, call, start, callback, calls, setScope: (value: string) => (scope = value)};
}

test('DEV only, the selected community and explicitly invited pilot, no manager bypass', () => {
  const {env} = setup();
  assert.ok(googleAgendaEligible(env, pilot, ORIGIN));
  assert.equal(googleAgendaEligible(env, {...pilot, userId: OTHER}, ORIGIN), false);
  assert.equal(googleAgendaEligible(env, {...pilot, communityId: 'other'}, ORIGIN), false);
  assert.equal(googleAgendaEligible(env, {...pilot, hasAccess: false}, ORIGIN), false);
  assert.equal(googleAgendaEligible(env, {...pilot, sessionHash: ''}, ORIGIN), false);
  assert.equal(googleAgendaEligible(env, pilot, 'https://dev2.endurance-manager.app'), false);
  assert.equal(googleAgendaEligible({...env, SITE_ENV: 'production'}, pilot, ORIGIN), false);
  assert.equal(googleAgendaEligible({...env, GOOGLE_AGENDA_ENABLED: 'off'}, pilot, ORIGIN), false);
  assert.equal(googleAgendaEligible({...env, GOOGLE_AGENDA_TESTER_IDS: PILOT + ',bad'}, pilot, ORIGIN), false);
});

test('AES-GCM seals a grant and binds it to its owner/context', async () => {
  const ciphertext = await seal(SECRET, GRANT, 'user:refresh');
  assert.ok(!ciphertext.includes(GRANT));
  assert.equal(await unseal(SECRET, ciphertext, 'user:refresh'), GRANT);
  await assert.rejects(unseal(SECRET, ciphertext, 'other:refresh'));
  assert.notEqual(await seal(SECRET, GRANT, 'user:refresh'), ciphertext);
});

test('PKCE S256 matches RFC 7636 test vector', async () => {
  assert.equal(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('OAuth start requests only app-created calendars; callback stores encrypted refresh, then rejects replay', async () => {
  const {db, call, start, callback, calls} = setup();
  const url = await start();
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('scope'), GOOGLE_AGENDA_SCOPE);
  assert.equal(url.searchParams.get('redirect_uri'), ORIGIN + BASE + '/callback');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  const row = db.prepare('SELECT * FROM google_agenda_oauth_states').get()!;
  assert.notEqual(row.state_hash, url.searchParams.get('state'));
  assert.ok(!String(row.verifier).includes('fake'));
  const response = await callback(url);
  assert.equal(response?.status, 200);
  const tokenCalls = calls.filter(c => c.url.endsWith('/token'));
  assert.ok(tokenCalls.length >= 1);
  assert.equal(await pkceChallenge(tokenCalls[0].form.get('code_verifier')!), url.searchParams.get('code_challenge'));
  const connection = db.prepare('SELECT * FROM google_agenda_connections').get()!;
  assert.ok(!String(connection.refresh_cipher).includes(GRANT));
  const status = (await (await call())!.json()) as Record<string, unknown>;
  assert.equal(status.available, true);
  assert.equal(status.ready, true);
  assert.equal(status.connected, true);
  assert.equal(status.connectedAt, connection.connected_at);
  assert.equal((await callback(url))?.status, 400);
  assert.equal(calls.filter(c => c.url.endsWith('/token')).length, tokenCalls.length);
  assert.equal((await call(BASE + '/start', 'POST'))?.status, 409);
});

test('session mismatch, missing permission and expired OAuth state never reach Google', async () => {
  const {db, call, start, callback, calls} = setup();
  const url = await start();
  assert.equal((await callback(url, {...pilot, sessionHash: 'c'.repeat(64)}))?.status, 400);
  assert.equal((await callback(url, {...pilot, userId: OTHER}))?.status, 400);
  assert.equal((await call(BASE + '/start', 'POST', {...pilot, communityId: 'other'}))?.status, 403);
  db.exec('UPDATE google_agenda_oauth_states SET expires_at=1');
  assert.equal((await callback(url))?.status, 400);
  assert.equal(calls.length, 0);
});

test('unexpected scope is revoked and never saved', async () => {
  const {db, start, callback, calls, setScope} = setup();
  setScope('https://www.googleapis.com/auth/calendar');
  assert.equal((await callback(await start()))?.status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM google_agenda_connections').get()?.n, 0);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].url.endsWith('/revoke'));
});

test('disconnect revokes the grant and clears the connection, without calendar writes', async () => {
  const {db, call, start, callback, calls} = setup();
  assert.equal((await callback(await start()))?.status, 200);
  assert.equal((await call(BASE, 'DELETE'))?.status, 200);
  assert.equal(calls.at(-1)?.form.get('token'), GRANT);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM google_agenda_connections').get()?.n, 0);
  assert.equal((await call(BASE, 'DELETE'))?.status, 200);
  assert.equal(calls.length, 2);
});

test('configuration missing: eligible pilot sees waiting, uninvited pilot sees nothing', async () => {
  const {env, call} = setup();
  env.GOOGLE_AGENDA_CLIENT_SECRET = '';
  assert.deepEqual(await (await call())!.json(), {available: true, ready: false, connected: false});
  assert.deepEqual(await (await call(BASE, 'GET', {...pilot, userId: OTHER}))!.json(), {available: false});
  assert.equal((await call(BASE + '/start', 'POST'))?.status, 503);
});
