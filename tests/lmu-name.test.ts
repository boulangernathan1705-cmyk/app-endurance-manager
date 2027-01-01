import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.ts';
import {linkTestServer, setMember, ORGA_ROLE} from './fixtures/discord-server.ts';

const ROOT = 'https://site.example';
const ORGA = '111111111111111111';
const PILOT = '222222222222222222';
const COMMU = 'e0a1c0de-0000-4000-8000-000000000001';
const MIGRATIONS = readdirSync(new URL('../migrations/', import.meta.url))
  .filter(name => name.endsWith('.sql'))
  .sort();

class D1 {
  db: DatabaseSync;
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON;');
    for (const file of MIGRATIONS) this.db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  prepare(sql: string) {
    const self = this;
    return {
      params: [] as unknown[],
      bind(...params: unknown[]) {
        this.params = params;
        return this;
      },
      async first() {
        return self.db.prepare(sql).get(...this.params) || null;
      },
      async all() {
        return {results: self.db.prepare(sql).all(...this.params)};
      },
      async run() {
        const result = self.db.prepare(sql).run(...this.params);
        return {meta: {changes: Number(result.changes)}};
      }
    };
  }
  async batch(statements: ReturnType<D1['prepare']>[]) {
    this.db.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

function harness() {
  const DB = new D1();
  linkTestServer(DB.db, COMMU);
  const env = {
    DB,
    APP_ORIGIN: ROOT,
    COMMUNITY: 'commu-dev',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'test-only-secret',
    ADMIN_DISCORD_IDS: ORGA,
    ASSETS: {fetch: async () => new Response('static')}
  };
  const jars = new Map<string, Record<string, string>>();
  async function req(path: string, method = 'GET', data?: unknown, actor = 'guest') {
    const jar = jars.get(actor) || {};
    const headers: Record<string, string> = {
      'CF-Connecting-IP': actor,
      Cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')
    };
    if (method !== 'GET') {
      headers.Origin = ROOT;
      headers['Content-Type'] = 'application/json';
    }
    const response = await worker.fetch(
      new Request(ROOT + path, {method, headers, body: method === 'GET' ? undefined : JSON.stringify(data || {})}),
      env as unknown as Parameters<typeof worker.fetch>[1]
    );
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i),
        value = pair.slice(i + 1);
      if (value) jar[name] = value;
      else delete jar[name];
    }
    jars.set(actor, jar);
    return {
      status: response.status,
      data: (await response.json().catch(() => null)) as Record<string, unknown> | null
    };
  }
  async function login(discordId: string, actor: string, name: string) {
    const start = await worker.fetch(
      new Request(ROOT + '/api/auth/discord', {headers: {'CF-Connecting-IP': actor}}),
      env as unknown as Parameters<typeof worker.fetch>[1]
    );
    const state = new URL(start.headers.get('Location') || ROOT).searchParams.get('state');
    const jar: Record<string, string> = {};
    for (const raw of start.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      jar[pair.slice(0, i)] = pair.slice(i + 1);
    }
    jars.set(actor, jar);
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url =>
      new Response(JSON.stringify(String(url).endsWith('/token') ? {access_token: 'mock'} : {id: discordId, username: name}), {
        headers: {'Content-Type': 'application/json'}
      });
    try {
      await req(`/api/auth/discord/callback?code=test&state=${state}`, 'GET', undefined, actor);
    } finally {
      globalThis.fetch = realFetch;
    }
    setMember(DB.db, discordId, discordId === ORGA ? [ORGA_ROLE] : [], {communityId: COMMU});
  }
  return {req, login, revision: () => DB.db.prepare('SELECT revision FROM event_list_revision WHERE id=1').get()!.revision};
}

test('M1: PUT /api/me/lmu-name validates input, dismisses prompt, and updates session', async () => {
  const {req, login, revision} = harness();
  assert.equal((await req('/api/me/lmu-name', 'PUT', {lmuName: 'Cam_42'}, 'guest')).status, 401);
  await login(PILOT, 'pilot', 'Camille');

  const initial = await req('/api/session', 'GET', undefined, 'pilot');
  assert.equal(initial.data?.askLmuName, true);
  assert.equal((initial.data?.user as Record<string, unknown>)?.lmuName, '');

  assert.equal((await req('/api/me/lmu-name', 'PUT', {lmuName: 'a'.repeat(61)}, 'pilot')).status, 400);
  assert.equal((await req('/api/me/lmu-name', 'PUT', {lmuName: 'Cam\n42'}, 'pilot')).status, 400);

  const dismissed = await req('/api/me/lmu-name', 'PUT', {dismiss: true}, 'pilot');
  assert.equal(dismissed.status, 200);
  assert.equal((await req('/api/session', 'GET', undefined, 'pilot')).data?.askLmuName, false);

  const before = revision();
  const saved = await req('/api/me/lmu-name', 'PUT', {lmuName: '  Cam_Laurent#42  '}, 'pilot');
  assert.equal(saved.status, 200);
  const edited = revision();
  assert.notEqual(before, edited);
  assert.equal(saved.data?.lmuName, 'Cam_Laurent#42');
  const afterSave = await req('/api/session', 'GET', undefined, 'pilot');
  assert.equal((afterSave.data?.user as Record<string, unknown>)?.lmuName, 'Cam_Laurent#42');
  assert.equal(afterSave.data?.askLmuName, false);

  assert.equal((await req('/api/me/lmu-name', 'PUT', {lmuName: '   '}, 'pilot')).status, 400);
  const cleared = await req('/api/me/lmu-name', 'PUT', {clear: true}, 'pilot');
  assert.equal(cleared.status, 200);
  assert.notEqual(revision(), edited);
  assert.equal(cleared.data?.lmuName, '');
});

test('M1: lmuName is visible only to crew organisers on LMU races while Discord name stays everywhere', async () => {
  const {req, login} = harness();
  await login(ORGA, 'orga', 'Max');
  await login(PILOT, 'pilot', 'Camille');
  await req('/api/me/lmu-name', 'PUT', {lmuName: 'Cam_Laurent#42'}, 'pilot');

  const lmuRace = {
    name: '6h de Spa',
    circuit: 'spa',
    categories: ['GT3'],
    departures: [{date: '2090-10-15', time: '20:00'}]
  };
  const iracingRace = {
    name: '12h Sebring',
    circuit: 'iracing-sebring',
    categories: ['GT3'],
    departures: [{date: '2090-10-16', time: '20:00'}]
  };
  assert.equal((await req('/api/events', 'POST', lmuRace, 'orga')).status, 201);
  assert.equal((await req('/api/events', 'POST', iracingRace, 'orga')).status, 201);
  const events = (await req('/api/events', 'GET', undefined, 'orga')).data?.events as Array<Record<string, unknown>>;
  const spa = events.find(ev => ev.name === '6h de Spa')!;
  const sebring = events.find(ev => ev.name === '12h Sebring')!;
  const spaDep = (spa.departures as Array<Record<string, unknown>>)[0];
  const sebDep = (sebring.departures as Array<Record<string, unknown>>)[0];

  assert.equal(
    (
      await req(
        `/api/events/${spa.id}/departures/${spaDep.id}/registrations`,
        'POST',
        {name: 'x', category: 'GT3', status: 'whole'},
        'pilot'
      )
    ).status,
    201
  );
  assert.equal(
    (
      await req(
        `/api/events/${sebring.id}/departures/${sebDep.id}/registrations`,
        'POST',
        {
          name: 'x',
          category: 'GT3',
          status: 'whole'
        },
        'pilot'
      )
    ).status,
    201
  );

  // Organiser sees lmuName on LMU race (with Discord name unchanged), NOT on iRacing race.
  const orgaEvents = (await req('/api/events', 'GET', undefined, 'orga')).data?.events as Array<Record<string, unknown>>;
  const orgaSpaReg = (
    (orgaEvents.find(ev => ev.name === '6h de Spa')!.departures as Array<Record<string, unknown>>)[0].availability as Array<
      Record<string, unknown>
    >
  )[0];
  assert.equal(orgaSpaReg.name, 'Camille');
  assert.equal(orgaSpaReg.lmuName, 'Cam_Laurent#42');
  const orgaSebReg = (
    (orgaEvents.find(ev => ev.name === '12h Sebring')!.departures as Array<Record<string, unknown>>)[0].availability as Array<
      Record<string, unknown>
    >
  )[0];
  assert.equal(orgaSebReg.name, 'Camille');
  assert.equal('lmuName' in orgaSebReg, false);

  // Ordinary pilot (no crews right) never receives lmuName from /api/events.
  const pilotEvents = (await req('/api/events', 'GET', undefined, 'pilot')).data?.events as Array<Record<string, unknown>>;
  const pilotSpaReg = (
    (pilotEvents.find(ev => ev.name === '6h de Spa')!.departures as Array<Record<string, unknown>>)[0].availability as Array<
      Record<string, unknown>
    >
  )[0];
  assert.equal(pilotSpaReg.name, 'Camille');
  assert.equal('lmuName' in pilotSpaReg, false);
});
