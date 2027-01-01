import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.ts';
import {linkTestServer, setMember, ORGA_ROLE} from './fixtures/discord-server.ts';
import {PILOT_BIO_MAX, normalizePilotProfileInput, preferredRegistrationDefaults, validateChannelUrl} from '../shared/pilot-profile.ts';

const ROOT = 'https://site.example';
const ROOT_OTHER = 'https://other.example';
const COMMU_A = 'e0a1c0de-0000-4000-8000-000000000001';
const COMMU_B = 'e0a1c0de-0000-4000-8000-000000000002';
const ADMIN_A = '111111111111111111';
const PILOT_A = '222222222222222222';
const PILOT_B = '333333333333333333';
const PILOT_OUTSIDER = '444444444444444444';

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
  const createdAt = Math.floor(Date.now() / 1000);
  linkTestServer(DB.db, COMMU_A);
  DB.db
    .prepare(
      `INSERT INTO communities (id, slug, name, short_name, discord_guild_id, modules, created_at)
       VALUES (?, 'commu-b', 'Commu B', 'CB', '888888888888888888', '{"soloRaces":true}', ?)`
    )
    .run(COMMU_B, createdAt);
  DB.db
    .prepare(
      `INSERT OR REPLACE INTO community_role_permissions (community_id, discord_role_id, permissions, updated_at)
       VALUES (?, '888888888888888888', '["access","endurance","solo_open"]', 0)`
    )
    .run(COMMU_B);
  DB.db.prepare(`UPDATE communities SET modules='{"soloRaces":true,"iracingImport":true}' WHERE id=?`).run(COMMU_A);

  const env = {
    DB,
    APP_ORIGIN: ROOT,
    COMMUNITY: 'commu-dev',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'test-only-secret',
    ADMIN_DISCORD_IDS: ADMIN_A,
    ASSETS: {fetch: async () => new Response('static')}
  };

  const jars = new Map<string, Record<string, string>>();
  async function req(path: string, method = 'GET', data?: unknown, actor = 'guest', extraHeaders: Record<string, string> = {}) {
    const jar = jars.get(actor) || {};
    const headers: Record<string, string> = {
      'CF-Connecting-IP': actor,
      Cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
      ...extraHeaders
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

  async function login(discordId: string, actor: string, name: string, {communityId = COMMU_A, roles = [] as string[]} = {}) {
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
    setMember(DB.db, discordId, roles, {communityId});
  }

  function addParticipant(userId: string, name: string, id: string, communityId = COMMU_A) {
    DB.db
      .prepare('INSERT INTO participants (id, name, user_id, community_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, name, userId, communityId, userId, createdAt);
  }

  function addEvent({
    id,
    name,
    communityId = COMMU_A,
    format = 'endurance',
    sim = 'lmu',
    access = 'open',
    circuit = 'spa',
    startsAt,
    categories = ['Hypercar', 'GT3']
  }: {
    id: string;
    name: string;
    communityId?: string;
    format?: string;
    sim?: string;
    access?: string;
    circuit?: string;
    startsAt: number;
    categories?: string[];
  }) {
    const depId = `${id.slice(0, 24)}000000000001`;
    const departures = JSON.stringify([{id: depId, date: '2030-01-01', time: '21:00', startsAt}]);
    DB.db
      .prepare(
        `INSERT INTO events (id, name, community_id, format, sim, access, circuit, categories, departures, created_by, created_at, duration_hours, duration_minutes, last_start)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 6, 360, ?)`
      )
      .run(id, name, communityId, format, sim, access, circuit, JSON.stringify(categories), departures, ADMIN_A, createdAt, startsAt);
    return depId;
  }

  function register({
    regId,
    eventId,
    depId,
    participantId,
    userId = PILOT_A,
    communityId = COMMU_A,
    name,
    category = 'Hypercar',
    status = 'whole'
  }: {
    regId: string;
    eventId: string;
    depId: string;
    participantId: string;
    userId?: string;
    communityId?: string;
    name: string;
    category?: string;
    status?: string;
  }) {
    DB.db
      .prepare(
        `INSERT INTO registrations (id, event_id, departure_id, participant_id, user_id, community_id, name, name_key, category, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(regId, eventId, depId, participantId, userId, communityId, name, name.toLowerCase(), category, status, createdAt);
  }

  return {db: DB.db, req, login, addParticipant, addEvent, register, createdAt};
}

test('validators: bio cap, HTTPS channel hosts, preferred cars per simulator and category', () => {
  assert.equal(validateChannelUrl(''), '');
  assert.equal(validateChannelUrl('https://www.twitch.tv/camille'), 'https://www.twitch.tv/camille');
  assert.equal(validateChannelUrl('https://youtube.com/@camille'), 'https://youtube.com/@camille');
  assert.equal(validateChannelUrl('https://kick.com/camille'), 'https://kick.com/camille');
  assert.throws(() => validateChannelUrl('http' + '://twitch.tv/camille'), /https:\/\//);
  assert.throws(() => validateChannelUrl('https://evil.example/camille'), /Twitch, YouTube ou Kick/);
  assert.throws(() => validateChannelUrl('javascript:alert(1)'), /https:\/\//);

  const ok = normalizePilotProfileInput({
    simulators: ['lmu', 'iracing'],
    preferredCategories: ['Hypercar', 'GT3'],
    preferredCars: {
      'lmu:Hypercar': 'Ferrari 499P',
      'lmu:GT3': 'Porsche 911 GT3 R LMGT3',
      'iracing:GT3': 'BMW M4 GT3 EVO',
      'lmu:LMP3': 'Ligier JS P325' // ignored because LMP3 is not selected
    },
    usualSlots: ['weekday_evening', 'weekend_evening'],
    bio: '  Roule propre\net régulier.  ',
    channelUrl: 'https://twitch.tv/camille'
  });
  assert.equal(ok.bio, 'Roule propre et régulier.');
  assert.deepEqual(ok.preferredCars, {
    'lmu:Hypercar': 'Ferrari 499P',
    'lmu:GT3': 'Porsche 911 GT3 R LMGT3',
    'iracing:GT3': 'BMW M4 GT3 EVO'
  });

  assert.throws(
    () =>
      normalizePilotProfileInput({
        simulators: ['lmu'],
        preferredCategories: ['GT3'],
        preferredCars: {'lmu:GT3': 'Voiture inexistante'},
        usualSlots: [],
        bio: '',
        channelUrl: ''
      }),
    /Voiture non reconnue/
  );
  assert.throws(
    () =>
      normalizePilotProfileInput({
        simulators: ['lmu'],
        preferredCategories: [],
        preferredCars: {},
        usualSlots: [],
        bio: 'x'.repeat(PILOT_BIO_MAX + 1),
        channelUrl: ''
      }),
    /160/
  );
});

test('preferredRegistrationDefaults: matches event sim and categories, ignores absent ones', () => {
  const profile = {
    simulators: ['lmu' as const],
    preferredCategories: ['Hypercar', 'GT3', 'LMP3'],
    preferredCars: {
      'lmu:Hypercar': 'Ferrari 499P',
      'lmu:GT3': 'Porsche 911 GT3 R LMGT3'
    }
  };
  assert.deepEqual(preferredRegistrationDefaults(profile, {circuit: 'spa', categories: ['GT3', 'LMP2 WEC']}), {
    categories: ['GT3'],
    carsBy: {GT3: ['Porsche 911 GT3 R LMGT3']}
  });
  assert.deepEqual(preferredRegistrationDefaults(profile, {circuit: 'iracing-sebring', categories: ['GT3']}), {
    categories: [],
    carsBy: {}
  });
});

test('API /api/pilots: 401 when logged out, community isolation, zero lmuName, upcoming race filters', async () => {
  const h = harness();
  const partA = '10000000-0000-4000-8000-000000000001';
  const partAB = '10000000-0000-4000-8000-000000000004';
  const partB = '10000000-0000-4000-8000-000000000002';
  const partOut = '10000000-0000-4000-8000-000000000003';

  assert.equal((await h.req('/api/pilots/me')).status, 401);
  assert.equal((await h.req(`/api/pilots/${partA}`)).status, 401);

  await h.login(ADMIN_A, 'admin', 'ChefOrga', {communityId: COMMU_A, roles: [ORGA_ROLE]});
  await h.login(PILOT_A, 'pilotA', 'Camille', {communityId: COMMU_A});
  await h.login(PILOT_B, 'pilotB', 'Lucas', {communityId: COMMU_A});
  await h.login(PILOT_OUTSIDER, 'outsider', 'Externe', {communityId: COMMU_B});

  h.addParticipant(PILOT_A, 'Camille', partA, COMMU_A);
  h.addParticipant(PILOT_A, 'Camille B', partAB, COMMU_B);
  h.addParticipant(PILOT_B, 'Lucas', partB, COMMU_A);
  h.addParticipant(PILOT_OUTSIDER, 'Externe', partOut, COMMU_B);

  // Store a secret LMU name on Camille — must NEVER leak on /api/pilots even to admins.
  h.db.prepare('UPDATE users SET lmu_name=? WHERE id=?').run('SECRET_LMU_DRIVER', PILOT_A);

  // X-EM-View blocks writes (403).
  const blockedView = await h.req(
    '/api/pilots/me',
    'PUT',
    {simulators: ['lmu'], preferredCategories: [], preferredCars: {}, usualSlots: [], bio: '', channelUrl: ''},
    'admin',
    {'X-EM-View': 'pilote'}
  );
  assert.equal(blockedView.status, 403);

  // Camille saves her profile.
  const saveRes = await h.req(
    '/api/pilots/me',
    'PUT',
    {
      simulators: ['lmu'],
      preferredCategories: ['Hypercar', 'GT3'],
      preferredCars: {'lmu:Hypercar': 'Ferrari 499P'},
      usualSlots: ['weekday_evening', 'weekend_evening'],
      bio: 'Endurance propre et bonne ambiance.',
      channelUrl: 'https://twitch.tv/camille_sim'
    },
    'pilotA'
  );
  assert.equal(saveRes.status, 200);
  assert.equal(JSON.stringify(saveRes.data).includes('lmuName'), false);
  assert.equal(JSON.stringify(saveRes.data).includes('SECRET_LMU_DRIVER'), false);

  // /api/session exposes lightweight pilotProfile prefs.
  const sessionA = await h.req('/api/session', 'GET', undefined, 'pilotA');
  assert.deepEqual(sessionA.data?.pilotProfile, {
    simulators: ['lmu'],
    preferredCategories: ['Hypercar', 'GT3'],
    preferredCars: {'lmu:Hypercar': 'Ferrari 499P'}
  });

  // Add upcoming races: 1 past, 1 official shared (Commu A), 1 official private (Commu B), 3+ visible (max 3 returned), 1 SAFE solo, 1 private commu B.
  const base = Date.now() + 86_400_000;
  const evPast = h.addEvent({
    id: '20000000-0000-4000-8000-000000000001',
    name: 'Past Spa',
    circuit: 'spa',
    startsAt: Date.now() - 86_400_000
  });
  const evOfficialA = h.addEvent({
    id: '20000000-0000-4000-8000-000000000008',
    name: 'Officielle Spa Partagée',
    communityId: 'official',
    circuit: 'spa',
    startsAt: base + 8_000
  });
  const evOfficialB = h.addEvent({
    id: '20000000-0000-4000-8000-000000000009',
    name: 'Officielle Commu B Non Partagée',
    communityId: 'official',
    circuit: 'monza',
    startsAt: base + 2_000
  });
  const ev1 = h.addEvent({id: '20000000-0000-4000-8000-000000000002', name: '6h de Spa', circuit: 'spa', startsAt: base + 10_000});
  const ev2 = h.addEvent({id: '20000000-0000-4000-8000-000000000003', name: '4h de Monza', circuit: 'monza', startsAt: base + 20_000});
  const ev3 = h.addEvent({id: '20000000-0000-4000-8000-000000000004', name: '8h de Fuji', circuit: 'fuji', startsAt: base + 30_000});
  const evSafe = h.addEvent({
    id: '20000000-0000-4000-8000-000000000006',
    name: 'Course SAFE secrète',
    format: 'solo',
    access: 'safe',
    circuit: 'imola',
    startsAt: base + 5_000
  });
  const evPrivateB = h.addEvent({
    id: '20000000-0000-4000-8000-000000000007',
    name: 'Privée Commu B',
    communityId: COMMU_B,
    circuit: 'le-mans',
    startsAt: base + 1_000
  });

  h.register({
    regId: '30000000-0000-4000-8000-000000000001',
    eventId: '20000000-0000-4000-8000-000000000001',
    depId: evPast,
    participantId: partA,
    name: 'Camille'
  });
  h.register({
    regId: '30000000-0000-4000-8000-000000000008',
    eventId: '20000000-0000-4000-8000-000000000008',
    depId: evOfficialA,
    participantId: partA,
    communityId: COMMU_A,
    name: 'Camille'
  });
  h.register({
    regId: '30000000-0000-4000-8000-000000000009',
    eventId: '20000000-0000-4000-8000-000000000009',
    depId: evOfficialB,
    participantId: partAB,
    communityId: COMMU_B,
    name: 'Camille B'
  });
  h.register({
    regId: '30000000-0000-4000-8000-000000000002',
    eventId: '20000000-0000-4000-8000-000000000002',
    depId: ev1,
    participantId: partA,
    name: 'Camille'
  });
  h.register({
    regId: '30000000-0000-4000-8000-000000000003',
    eventId: '20000000-0000-4000-8000-000000000003',
    depId: ev2,
    participantId: partA,
    name: 'Camille'
  });
  h.register({
    regId: '30000000-0000-4000-8000-000000000004',
    eventId: '20000000-0000-4000-8000-000000000004',
    depId: ev3,
    participantId: partA,
    name: 'Camille'
  });
  h.register({
    regId: '30000000-0000-4000-8000-000000000006',
    eventId: '20000000-0000-4000-8000-000000000006',
    depId: evSafe,
    participantId: partA,
    name: 'Camille'
  });
  h.register({
    regId: '30000000-0000-4000-8000-000000000007',
    eventId: '20000000-0000-4000-8000-000000000007',
    depId: evPrivateB,
    participantId: partAB,
    communityId: COMMU_B,
    name: 'Camille B'
  });

  // Same-community pilot Lucas sees Camille's profile, max 3 chronological races (shared official + 2 private A), no past/SAFE/Commu B, no lmuName.
  const viewByLucas = await h.req(`/api/pilots/${partA}`, 'GET', undefined, 'pilotB');
  assert.equal(viewByLucas.status, 200);
  const rawLucas = JSON.stringify(viewByLucas.data);
  assert.equal(rawLucas.includes('lmuName'), false);
  assert.equal(rawLucas.includes('lmu_name'), false);
  assert.equal(rawLucas.includes('SECRET_LMU_DRIVER'), false);
  assert.equal(rawLucas.includes('Course SAFE'), false);
  assert.equal(rawLucas.includes('Privée Commu B'), false);
  assert.equal(rawLucas.includes('Officielle Commu B Non Partagée'), false);
  assert.equal(rawLucas.includes('Past Spa'), false);
  const races = (viewByLucas.data?.upcomingRaces || []) as Array<{name: string; circuit: string}>;
  assert.deepEqual(
    races.map(r => r.name),
    ['Officielle Spa Partagée', '6h de Spa', '4h de Monza']
  );

  // Admin / crews manager ALSO never receives lmuName from /api/pilots.
  const viewByAdmin = await h.req(`/api/pilots/${partA}`, 'GET', undefined, 'admin');
  assert.equal(viewByAdmin.status, 200);
  assert.equal(JSON.stringify(viewByAdmin.data).includes('SECRET_LMU_DRIVER'), false);
  assert.equal(JSON.stringify(viewByAdmin.data).includes('lmuName'), false);

  // Unrelated community outsider receives 403.
  const viewByOutsider = await h.req(`/api/pilots/${partA}`, 'GET', undefined, 'outsider');
  assert.equal(viewByOutsider.status, 403);

  // Own /api/pilots/me never leaks lmuName either.
  const own = await h.req('/api/pilots/me', 'GET', undefined, 'pilotA');
  assert.equal(own.status, 200);
  assert.equal(JSON.stringify(own.data).includes('SECRET_LMU_DRIVER'), false);
  assert.equal((own.data?.pilot as Record<string, unknown>)?.canEdit, true);

  // Mobile tab bar regression guard: no #profil tab added.
  const tabBar = readFileSync(new URL('../front/tab-bar.ts', import.meta.url), 'utf8');
  assert.equal(tabBar.includes('profil'), false);
  assert.equal(tabBar.includes('nav-profile'), false);

  // Origin check keeps unused ROOT_OTHER clean.
  assert.ok(ROOT_OTHER.startsWith('https://'));
});

test('prepareEntries: prefills new self-registration only, never edits or forOther', async () => {
  Object.assign(globalThis, {
    addEventListener() {},
    document: {
      readyState: 'loading',
      getElementById: () => null,
      addEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      cookie: '',
      documentElement: {dataset: {}},
      body: {dataset: {}}
    },
    location: {pathname: '/lmu/', hostname: 'localhost', search: '', hash: '', href: 'http://localhost/lmu/', origin: 'http://localhost'},
    localStorage: {getItem: () => null, setItem() {}, removeItem() {}}
  });
  const {state} = await import('../front/app/core.ts');
  const {prepareEntries} = await import('../front/app/registration.ts');
  const previousProfile = state.pilotProfile;
  state.pilotProfile = {
    simulators: ['lmu'],
    preferredCategories: ['Hypercar', 'GT3', 'LMP3'],
    preferredCars: {
      'lmu:Hypercar': 'Ferrari 499P',
      'lmu:GT3': 'Porsche 911 GT3 R LMGT3'
    }
  };
  try {
    const race = {
      id: 'ev-prefill',
      name: '6h de Spa',
      sim: 'lmu',
      format: 'endurance',
      circuit: 'spa',
      categories: ['Hypercar', 'GT3', 'LMP2 WEC'],
      departures: []
    };
    const dep = {id: 'dep-prefill', startsAt: Date.now() + 86_400_000, time: '21:00', date: '2030-11-08', availability: [], crews: []};

    // New self-registration: Hypercar + GT3 pre-checked with preferred cars; LMP3 ignored.
    const newDraft: Record<string, unknown> = {id: null, forOther: false, category: '', cars: [], carAny: false, status: ''};
    prepareEntries(
      dep as unknown as Parameters<typeof prepareEntries>[0],
      newDraft,
      race as unknown as Parameters<typeof prepareEntries>[2]
    );
    assert.deepEqual(newDraft.categories, ['Hypercar', 'GT3']);
    assert.deepEqual(newDraft.carsBy, {
      Hypercar: ['Ferrari 499P'],
      GT3: ['Porsche 911 GT3 R LMGT3']
    });
    assert.ok(newDraft.profilePrefilled);

    // Editing an existing registration: keeps saved category, NEVER overwritten by profile.
    const existingReg = {
      id: 'reg-1',
      participantId: 'p-1',
      category: 'LMP2 WEC',
      cars: [],
      carAny: true,
      status: 'whole',
      version: 1
    };
    const depWithReg = {...dep, availability: [existingReg]};
    const editDraft: Record<string, unknown> = {
      id: 'reg-1',
      participantId: 'p-1',
      forOther: false,
      category: 'LMP2 WEC',
      cars: [],
      carAny: true,
      status: 'whole'
    };
    prepareEntries(
      depWithReg as unknown as Parameters<typeof prepareEntries>[0],
      editDraft,
      race as unknown as Parameters<typeof prepareEntries>[2]
    );
    assert.deepEqual(editDraft.categories, ['LMP2 WEC']);
    assert.equal(editDraft.profilePrefilled, undefined);

    // Registering another pilot: NEVER pre-filled from viewer's profile.
    const otherDraft: Record<string, unknown> = {id: null, forOther: true, category: '', cars: [], carAny: false, status: ''};
    prepareEntries(
      dep as unknown as Parameters<typeof prepareEntries>[0],
      otherDraft,
      race as unknown as Parameters<typeof prepareEntries>[2]
    );
    assert.deepEqual(otherDraft.categories, []);
    assert.equal(otherDraft.profilePrefilled, undefined);
  } finally {
    state.pilotProfile = previousProfile;
  }
});
