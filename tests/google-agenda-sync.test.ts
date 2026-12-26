import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {googleAgendaApi, seal} from '../server/google-agenda.ts';
import {
  GOOGLE_AGENDA_CALENDAR_COLOR,
  GOOGLE_AGENDA_CALENDAR_NAME,
  enqueueGoogleAgendaForCommunity,
  flushGoogleAgendaOutbox,
  projectPilotGoogleRaces,
  syncPilotGoogleAgenda
} from '../server/google-agenda-sync.ts';
import {linkTestServer, setMember, DEV_COMMUNITY} from './fixtures/discord-server.ts';
import type {Env} from '../server/types.ts';

const ORIGIN = 'https://dev.endurance-manager.app';
const PILOT = '222222222222222222';
const MATE = '333333333333333333';
const OTHER_COMMUNITY = 'other-community-id';
const SECRET = 'a'.repeat(64);
const GRANT = 'refresh-grant-token';
const HOUR = 3_600_000;
const BASE_START = Math.ceil(Date.now() / HOUR) * HOUR + 48 * HOUR;

interface FakeEvent {
  id: string;
  body: Record<string, unknown>;
}

function createFakeGoogle() {
  let calendarId = '';
  let nextEventId = 1;
  let tokenBehavior: 'ok' | 'invalid_grant' | 'rate_limit' = 'ok';
  let colorStatus = 200;
  let eventPostStatus = 200;
  let revoked = 0;
  const events = new Map<string, FakeEvent>();
  const requests: {method: string; url: string; body?: Record<string, unknown>}[] = [];

  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    if (url === 'https://oauth2.googleapis.com/token') {
      if (tokenBehavior === 'invalid_grant') return Response.json({error: 'invalid_grant'}, {status: 400});
      if (tokenBehavior === 'rate_limit') return Response.json({error: 'temporarily_unavailable'}, {status: 429});
      return Response.json({
        access_token: 'access-123',
        refresh_token: GRANT,
        scope: 'https://www.googleapis.com/auth/calendar.app.created'
      });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') {
      revoked++;
      return new Response(null, {status: 200});
    }
    const body =
      typeof init?.body === 'string' && init.body.startsWith('{') ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    requests.push({method, url, body});

    if (url.endsWith('/calendars') && method === 'POST') {
      calendarId = 'cal-em-secondary';
      return Response.json({id: calendarId, summary: body?.summary});
    }
    if (url.includes('/users/me/calendarList/') && method === 'PATCH') {
      return new Response(JSON.stringify({id: calendarId}), {status: colorStatus});
    }
    if (url.endsWith(`/calendars/${calendarId}`) && method === 'GET') {
      return calendarId ? Response.json({id: calendarId}) : new Response(null, {status: 404});
    }
    if (url.includes(`/calendars/${calendarId}/events?`) && method === 'GET') {
      const parsed = new URL(url);
      const filter = parsed.searchParams.get('privateExtendedProperty') || '';
      const [k, v] = filter.split('=');
      const items = [...events.values()]
        .filter(item => {
          if (!k) return true;
          const priv = (item.body.extendedProperties as {private?: Record<string, string>} | undefined)?.private;
          return priv?.[k] === v;
        })
        .map(item => ({id: item.id, ...item.body}));
      return Response.json({items});
    }
    if (url.endsWith(`/calendars/${calendarId}/events`) && method === 'POST') {
      if (eventPostStatus !== 200) return new Response(null, {status: eventPostStatus});
      const id = `evt-${nextEventId++}`;
      events.set(id, {id, body: body || {}});
      return Response.json({id, ...body});
    }
    const singleMatch = url.match(/\/events\/([^/?]+)$/);
    if (singleMatch) {
      const id = decodeURIComponent(singleMatch[1]);
      if (method === 'PUT') {
        if (!events.has(id)) return new Response(null, {status: 404});
        events.set(id, {id, body: body || {}});
        return Response.json({id, ...body});
      }
      if (method === 'DELETE') {
        events.delete(id);
        return new Response(null, {status: 204});
      }
    }
    return new Response(null, {status: 404});
  }) as typeof fetch;

  return {
    fetcher,
    events,
    requests,
    getCalendarId: () => calendarId,
    getRevoked: () => revoked,
    setTokenBehavior: (mode: 'ok' | 'invalid_grant' | 'rate_limit') => (tokenBehavior = mode),
    setColorStatus: (status: number) => (colorStatus = status),
    setEventPostStatus: (status: number) => (eventPostStatus = status),
    seedManualEvent: (id: string, summary: string) => events.set(id, {id, body: {summary}})
  };
}

function setup() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter(file => file.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  }
  db.exec('PRAGMA foreign_keys=OFF;');
  linkTestServer(db);
  db.prepare('INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,?,?,?,0)').run(
    OTHER_COMMUNITY,
    'tdz-test',
    'TDZ Test',
    'TDZ'
  );
  for (const [id, name] of [
    [PILOT, 'Nathan'],
    [MATE, 'SecretMateName']
  ]) {
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(id, name);
    db.prepare('INSERT INTO participants(id,user_id,name,community_id,created_at) VALUES(?,?,?,?,0)').run(
      `p-${id}`,
      id,
      name,
      DEV_COMMUNITY
    );
    setMember(db, id);
  }
  db.prepare('INSERT INTO participants(id,user_id,name,community_id,created_at) VALUES(?,?,?,?,0)').run(
    `p-${PILOT}-other`,
    PILOT,
    'Nathan',
    OTHER_COMMUNITY
  );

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
            return {meta: {changes: Number(db.prepare(sql).run(...(values as never[])).changes)}};
          }
        };
        return statement;
      }
    },
    SITE_ENV: 'development',
    DEV_PRIVATE: 'on',
    DEV_ALLOWED_DISCORD_IDS: `${PILOT},${MATE}`,
    APP_ORIGIN: ORIGIN,
    GOOGLE_AGENDA_ENABLED: 'on',
    GOOGLE_AGENDA_COMMUNITY_ID: DEV_COMMUNITY,
    GOOGLE_AGENDA_TESTER_IDS: PILOT,
    GOOGLE_AGENDA_CLIENT_ID: 'fake.apps.googleusercontent.com',
    GOOGLE_AGENDA_CLIENT_SECRET: 'fake-secret',
    GOOGLE_AGENDA_KEY: SECRET
  } as unknown as Env;

  const insertEvent = (
    id: string,
    name: string,
    departures: {id: string; startsAt: number; tbd?: boolean}[],
    extra: Record<string, unknown> = {}
  ) => {
    const known = new Set((db.prepare('PRAGMA table_info(events)').all() as {name: string}[]).map(c => c.name));
    const event: Record<string, unknown> = {
      id,
      name,
      sim: 'lmu',
      circuit: 'spa',
      format: 'endurance',
      categories: '["GT3"]',
      departures: JSON.stringify(departures),
      first_start: departures[0]?.startsAt ?? BASE_START,
      last_start: departures.at(-1)?.startsAt ?? BASE_START,
      community_id: DEV_COMMUNITY,
      duration_minutes: 360,
      created_by: PILOT,
      created_at: 0,
      ...extra
    };
    const keys = Object.keys(event).filter(k => known.has(k));
    db.prepare(`INSERT INTO events(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(
      ...(keys.map(k => event[k]) as never[])
    );
  };

  const insertReg = (id: string, eventId: string, departureId: string, userId = PILOT, communityId = DEV_COMMUNITY, status = 'whole') => {
    const known = new Set((db.prepare('PRAGMA table_info(registrations)').all() as {name: string}[]).map(c => c.name));
    const participantId = communityId === DEV_COMMUNITY ? `p-${userId}` : `p-${userId}-other`;
    const reg: Record<string, unknown> = {
      id,
      event_id: eventId,
      departure_id: departureId,
      participant_id: participantId,
      owner_user_id: userId,
      user_id: userId,
      name: userId === PILOT ? 'Nathan' : 'SecretMateName',
      name_key: userId,
      category: 'GT3',
      status,
      community_id: communityId,
      created_at: 0
    };
    const keys = Object.keys(reg).filter(k => known.has(k));
    db.prepare(`INSERT INTO registrations(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(
      ...(keys.map(k => reg[k]) as never[])
    );
  };

  const insertCrew = (crewId: string, eventId: string, departureId: string, name: string, car: string, regIds: string[]) => {
    db.prepare('INSERT INTO crews(id,event_id,departure_id,name,category,car,community_id,created_at) VALUES(?,?,?,?,?,?,?,0)').run(
      crewId,
      eventId,
      departureId,
      name,
      'GT3',
      car,
      DEV_COMMUNITY
    );
    for (const regId of regIds) {
      db.prepare('INSERT INTO crew_members(crew_id,registration_id) VALUES(?,?)').run(crewId, regId);
    }
  };

  const seedConnection = async () => {
    const cipher = await seal(SECRET, GRANT, `em-google-agenda-dev:${PILOT}:${DEV_COMMUNITY}:refresh`);
    db.prepare('INSERT INTO google_agenda_connections(user_id,community_id,refresh_cipher,connected_at) VALUES(?,?,?,?)').run(
      PILOT,
      DEV_COMMUNITY,
      cipher,
      1000
    );
  };

  return {db, env, insertEvent, insertReg, insertCrew, seedConnection};
}

test('projection isolates community, includes solo/crew, excludes absent/cancelled/TBD/ambiguous, and never leaks teammates', async () => {
  const {env, insertEvent, insertReg, insertCrew} = setup();
  insertEvent('ev-crew', '6h de Spa', [
    {id: 'd1', startsAt: BASE_START},
    {id: 'd2', startsAt: BASE_START + 2 * HOUR}
  ]);
  insertReg('r-crew-1', 'ev-crew', 'd1');
  insertReg('r-crew-2', 'ev-crew', 'd2');
  insertReg('r-mate', 'ev-crew', 'd1', MATE);
  insertCrew('c1', 'ev-crew', 'd1', 'FMT Red', 'Ferrari 296 GT3', ['r-crew-1', 'r-mate']);

  insertEvent('ev-solo', 'Course Solo LMU', [{id: 'ds1', startsAt: BASE_START + 5 * HOUR}], {format: 'solo', duration_minutes: 60});
  insertReg('r-solo', 'ev-solo', 'ds1');

  insertEvent('ev-absent', 'Race Absent', [{id: 'da1', startsAt: BASE_START + 8 * HOUR}]);
  insertReg('r-absent', 'ev-absent', 'da1', PILOT, DEV_COMMUNITY, 'unavailable');

  insertEvent('ev-cancel', 'Race Cancelled', [{id: 'dc1', startsAt: BASE_START + 10 * HOUR}], {official_schedule_status: 'cancelled'});
  insertReg('r-cancel', 'ev-cancel', 'dc1');

  insertEvent('ev-tbd', 'Race TBD', [{id: 'dt1', startsAt: BASE_START + 12 * HOUR, tbd: true}]);
  insertReg('r-tbd', 'ev-tbd', 'dt1');

  insertEvent('ev-ambig', 'Race Ambiguous', [
    {id: 'dm1', startsAt: BASE_START + 14 * HOUR},
    {id: 'dm2', startsAt: BASE_START + 16 * HOUR}
  ]);
  insertReg('r-ambig-1', 'ev-ambig', 'dm1');
  insertReg('r-ambig-2', 'ev-ambig', 'dm2');

  insertEvent('ev-other-comm', 'Other Community Race', [{id: 'do1', startsAt: BASE_START + 20 * HOUR}], {community_id: OTHER_COMMUNITY});
  insertReg('r-other', 'ev-other-comm', 'do1', PILOT, OTHER_COMMUNITY);

  const projection = await projectPilotGoogleRaces(env, PILOT, DEV_COMMUNITY, BASE_START - HOUR);
  assert.equal(projection.eligible, true);
  assert.deepEqual(projection.events.map(item => item.payload.summary).sort(), ['6h de Spa', 'Course Solo LMU']);
  const spa = projection.events.find(item => item.payload.summary === '6h de Spa')!;
  assert.match(spa.payload.description, /FMT Red/);
  assert.match(spa.payload.description, /Ferrari 296 GT3/);
  assert.match(spa.payload.description, /Le Mans Ultimate/);
  assert.ok(!spa.payload.description.includes('SecretMateName'));
  assert.equal(projection.pending.length, 2);
});

test('sync creates secondary calendar with best-effort red color, updates schedule, deletes withdrawal, preserves manual events, avoids duplicates', async () => {
  const {db, env, insertEvent, insertReg, seedConnection} = setup();
  const google = createFakeGoogle();
  google.setColorStatus(403); // Best-effort color must never block sync.
  await seedConnection();
  insertEvent('ev-1', '4h de Monza', [{id: 'd1', startsAt: BASE_START}], {circuit: 'monza'});
  insertReg('r-1', 'ev-1', 'd1');

  const first = await syncPilotGoogleAgenda(env, PILOT, {fetcher: google.fetcher, reason: 'connect', reconcile: true});
  assert.equal(first.ok, true);
  assert.equal(first.syncedCount, 1);
  assert.equal(google.events.size, 1);
  const createCal = google.requests.find(r => r.method === 'POST' && r.url.endsWith('/calendars'));
  assert.equal(createCal?.body?.summary, GOOGLE_AGENDA_CALENDAR_NAME);
  const patchColor = google.requests.find(r => r.method === 'PATCH' && r.url.includes('colorRgbFormat=true'));
  assert.equal(patchColor?.body?.backgroundColor, GOOGLE_AGENDA_CALENDAR_COLOR);

  // Add manual event directly in Google Agenda; EM must never delete it.
  google.seedManualEvent('manual-1', 'Dîner perso');

  // Re-run sync with no change -> no duplicate created.
  const second = await syncPilotGoogleAgenda(env, PILOT, {fetcher: google.fetcher, reason: 'manual', reconcile: true});
  assert.equal(second.ok, true);
  assert.equal(google.events.size, 2);

  // Schedule changes -> updated in place (same Google event id).
  const eventRowId = [...google.events.keys()].find(id => id !== 'manual-1')!;
  db.prepare('UPDATE events SET departures=? WHERE id=?').run(JSON.stringify([{id: 'd1', startsAt: BASE_START + HOUR}]), 'ev-1');
  const updated = await syncPilotGoogleAgenda(env, PILOT, {fetcher: google.fetcher, reason: 'mutation'});
  assert.equal(updated.ok, true);
  assert.equal([...google.events.keys()].filter(id => id !== 'manual-1')[0], eventRowId);

  // Withdrawal -> EM event removed, manual event kept.
  db.prepare('DELETE FROM registrations WHERE id=?').run('r-1');
  const withdrawn = await syncPilotGoogleAgenda(env, PILOT, {fetcher: google.fetcher, reason: 'mutation'});
  assert.equal(withdrawn.ok, true);
  assert.equal(withdrawn.syncedCount, 0);
  assert.equal(google.events.has('manual-1'), true);
  assert.equal(google.events.size, 1);
});

test('429/5xx triggers backoff retry without wiping existing events; invalid_grant switches to reconnect_required and allows reconnect', async () => {
  const {db, env, insertEvent, insertReg, seedConnection} = setup();
  const google = createFakeGoogle();
  await seedConnection();
  insertEvent('ev-1', '12h Sebring', [{id: 'd1', startsAt: BASE_START}]);
  insertReg('r-1', 'ev-1', 'd1');

  assert.equal((await syncPilotGoogleAgenda(env, PILOT, {fetcher: google.fetcher})).ok, true);
  assert.equal(google.events.size, 1);

  google.setTokenBehavior('rate_limit');
  const failed = await syncPilotGoogleAgenda(env, PILOT, {fetcher: google.fetcher, reason: 'mutation'});
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 'error');
  assert.equal(google.events.size, 1);
  const outbox = db.prepare('SELECT attempts FROM google_agenda_outbox WHERE user_id=?').get(PILOT) as {attempts: number};
  assert.equal(outbox.attempts, 1);

  google.setTokenBehavior('invalid_grant');
  const expired = await syncPilotGoogleAgenda(env, PILOT, {fetcher: google.fetcher, reason: 'mutation'});
  assert.equal(expired.ok, false);
  assert.equal(expired.status, 'reconnect_required');
  assert.equal(google.events.size, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM google_agenda_outbox').get()?.n, 0);

  // Pilot can restart OAuth directly when reconnect_required=1 without disconnecting first.
  const startResp = await googleAgendaApi(
    new Request(ORIGIN + '/api/me/google-agenda/start', {method: 'POST', headers: {Origin: ORIGIN}}),
    env,
    {userId: PILOT, communityId: DEV_COMMUNITY, sessionHash: 'b'.repeat(64), hasAccess: true},
    google.fetcher
  );
  assert.equal(startResp?.status, 200);
});

test('outbox enqueue and disconnect (keep vs delete managed events)', async () => {
  const {env, insertEvent, insertReg, seedConnection} = setup();
  const google = createFakeGoogle();
  await seedConnection();
  insertEvent('ev-1', '24h Le Mans', [{id: 'd1', startsAt: BASE_START}]);
  insertReg('r-1', 'ev-1', 'd1');

  assert.equal(await enqueueGoogleAgendaForCommunity(env, DEV_COMMUNITY, 'mutation'), 1);
  assert.equal(await flushGoogleAgendaOutbox(env, {fetcher: google.fetcher}), 1);
  google.seedManualEvent('manual-keep', 'Anniversaire');
  assert.equal(google.events.size, 2);

  // Disconnect with deleteEvents=true removes only EM event, revokes token, and keeps manual event.
  const delResp = await googleAgendaApi(
    new Request(ORIGIN + '/api/me/google-agenda', {
      method: 'DELETE',
      headers: {Origin: ORIGIN, 'Content-Type': 'application/json'},
      body: JSON.stringify({deleteEvents: true})
    }),
    env,
    {userId: PILOT, communityId: DEV_COMMUNITY, sessionHash: 'b'.repeat(64), hasAccess: true},
    google.fetcher
  );
  assert.equal(delResp?.status, 200);
  assert.equal(google.getRevoked(), 1);
  assert.equal(google.events.has('manual-keep'), true);
  assert.equal(google.events.size, 1);
});
