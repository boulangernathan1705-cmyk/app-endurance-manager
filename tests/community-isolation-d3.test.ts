import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {sendAlerts} from '../server/alerts.ts';
import {registrationParticipant} from '../server/core.ts';
import {decideCrewRequestCard} from '../server/crew-request-discord.ts';
import {DEV_COMMUNITY, linkTestServer, setMember} from './fixtures/discord-server.ts';
import {hasCode} from './source.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function setupDb() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter(file => file.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  db.exec('PRAGMA foreign_keys=OFF;');
  linkTestServer(db);
  const queries: string[] = [];
  const DB = {
    prepare: (sql: string) => {
      queries.push(sql);
      let values: unknown[] = [];
      const statement = {
        bind: (...params: unknown[]) => ((values = params), statement),
        first: async () => (db.prepare(sql).get(...(values as never[])) as Record<string, unknown> | undefined) || null,
        all: async () => ({results: db.prepare(sql).all(...(values as never[])) as Record<string, unknown>[]}),
        run: async () => ({meta: {changes: Number(db.prepare(sql).run(...(values as never[])).changes)}})
      };
      return statement;
    }
  };
  return {db, DB, queries};
}

test('sendAlerts n’envoie aucune alerte officielle d’une communauté quittée', async () => {
  const {db, DB} = setupDb();
  const userId = '222222222222222222';
  const nowSec = Math.floor(Date.now() / 1000);
  db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(userId, 'Alice');
  // Membre uniquement de commu-dev, PAS de commu-autre.
  setMember(db, userId);
  db.prepare("INSERT INTO alert_channels(id,user_id,kind,address,site,created_at) VALUES('ch-1',?,'discord','123456','commu-dev',?)").run(
    userId,
    nowSec
  );
  db.prepare(
    "INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at,read_at) VALUES('n-off-old',?,'commu-autre',1,'entry','spa','{\"eventName\":\"Spa\"}',?,NULL)"
  ).run(userId, nowSec + 5);

  let sentCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    sentCalls++;
    return new Response('{}', {status: 200});
  }) as typeof fetch;
  try {
    const env = {DB, APP_ORIGIN: 'https://site.example', COMMUNITY: DEV_COMMUNITY, DISCORD_BOT_TOKEN: 'bot'};
    const sent = await sendAlerts(env as never);
    assert.equal(sent, 0);
    assert.equal(sentCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('decideCrewRequestCard filtre toujours les équipages par communauté et événement', async () => {
  const {db, DB, queries} = setupDb();
  const crewId = '11111111-1111-4111-8111-111111111111';
  db.prepare("INSERT OR IGNORE INTO communities(id,slug,name,short_name,created_at) VALUES('commu-other','other','Other','OTH',0)").run();
  db.prepare(
    "INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,rounds,community_id,details) VALUES('ev-1','Spa','[\"GT3\"]','[{\"id\":\"dep-1\",\"startsAt\":4000000000000,\"time\":\"14:00\"}]',1,'sys',0,6,'special','spa',0,'endurance','open','[]','official','{}')"
  ).run();
  db.prepare(
    "INSERT INTO crews(id,event_id,departure_id,name,category,car,version,created_at,locked,community_id,game_entered) VALUES(?,'ev-1','dep-1','Secret Team','GT3','Porsche',1,0,0,'commu-other',0)"
  ).run(crewId);
  db.prepare("INSERT INTO participants(id,name,created_by,created_at,community_id) VALUES('p-secret','Secret','u1',0,'commu-other')").run();
  db.prepare(
    "INSERT INTO registrations(id,event_id,departure_id,participant_id,name,name_key,category,car,car_preferences,car_any,status,preferred_pilot,version,created_at,round_choices,solo_driver,community_id,comment,game_name,stream_time,stream_end,guest_hash) VALUES('reg-secret','ev-1','dep-1','p-secret','Secret','secret','GT3','Porsche','[]',0,'available','',1,0,'[]',0,'commu-other','','','','','guest-secret')"
  ).run();
  db.prepare("INSERT INTO crew_members(crew_id,registration_id) VALUES(?,'reg-secret')").run(crewId);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({id: 'msg-1'}), {status: 200})) as typeof fetch;
  try {
    await decideCrewRequestCard(
      {DB, APP_ORIGIN: 'https://site.example', DISCORD_BOT_TOKEN: 'bot'} as never,
      {id: DEV_COMMUNITY, name: 'Dev', slug: 'dev', modules: {}} as never,
      {id: 'req-1', event_id: 'ev-1', departure_id: 'dep-1', name: 'Demande', discord_channel_id: 'ch-1', discord_message_id: 'msg-1'},
      {status: 'accepted', by: 'Leo', crewId}
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.ok(queries.some(sql => sql.includes('FROM crews WHERE id=? AND community_id=? AND event_id=?')));
  assert.equal(
    queries.some(sql => sql.includes('FROM crew_members WHERE crew_id=?')),
    false,
    'ne doit jamais lire les membres d’un équipage d’une autre communauté'
  );
});

test('registrationParticipant limite la détection d’homonyme Discord à la communauté courante', async () => {
  const {db, DB} = setupDb();
  db.prepare("INSERT OR IGNORE INTO communities(id,slug,name,short_name,created_at) VALUES('commu-other','other','Other','OTH',0)").run();
  db.prepare("INSERT INTO users(id,name,created_at) VALUES('900000000000000001','Alex',0)").run();
  db.prepare("INSERT INTO users(id,name,created_at) VALUES('900000000000000002','Bruno',0)").run();
  // Alex est membre de commu-other uniquement ; Bruno est membre de DEV_COMMUNITY.
  db.prepare(
    "INSERT INTO memberships(community_id,user_id,discord_roles,nickname,discord_admin,status,checked_at,created_at,discord_avatar,discord_role_color) VALUES('commu-other','900000000000000001','[]','',0,'member',9999999999,0,'','')"
  ).run();
  db.prepare(
    'INSERT INTO memberships(community_id,user_id,discord_roles,nickname,discord_admin,status,checked_at,created_at,discord_avatar,discord_role_color) VALUES(?,?,?,?,?,?,?,?,?,?)'
  ).run(DEV_COMMUNITY, '900000000000000002', '[]', '', 0, 'member', 9999999999, 0, '', '');

  const env = {DB};
  const actor = {user: {id: '800000000000000000', name: 'Admin'}, permissions: new Set(['manage_registrations']), manager: false};
  const community = {id: DEV_COMMUNITY, name: 'Dev', discordGuildId: 'guild-dev'};

  // « Alex » n'est pas dans DEV_COMMUNITY -> autorisé en pilote externe.
  const external = await registrationParticipant(
    env as never,
    actor as never,
    {forOther: true},
    {name: 'Alex', nameKey: 'alex'},
    community as never
  );
  assert.equal(external?.name, 'Alex');
  assert.equal(external?.community_id, DEV_COMMUNITY);

  // « Bruno » est membre de DEV_COMMUNITY -> refusé (409).
  await assert.rejects(
    () => registrationParticipant(env as never, actor as never, {forOther: true}, {name: 'Bruno', nameKey: 'bruno'}, community as never),
    (error: unknown) => {
      const err = error as {status?: number; message?: string};
      return err.status === 409 && String(err.message).includes('Ce pseudo correspond à un pilote Discord');
    }
  );
});

test('les garde-fous multi-communautés D3 sont en place sur api-shared, api-crews, worker et event-list', () => {
  hasCode(read('server/api-shared.ts'), /communityAccess\(env,actor,target,\{write:true\}\)/);
  hasCode(read('server/worker.ts'), /else if\(solo&&!tdzOnly\(here,isDevelopment\(env\)\)\)/);
  hasCode(read('server/api-crews.ts'), /SELECT id FROM crews WHERE id=\? AND event_id=\? AND community_id=\?/);
  hasCode(read('server/event-list.ts'), /function actorForCommunity\(/);
  hasCode(read('server/event-list.ts'), /canSeeRegistrationCreator\(reg,actorForCommunity\(reg,actor,community,perms\)\)/);
  hasCode(read('server/event-list.ts'), /canConfirmEntry:can\(actorForCommunity\(crew,actor,community,perms\),'crews'\)/);
  hasCode(read('server/api-crews.ts'), /if\(!can\(who,'crews'\)\)fail\(403/);
});
