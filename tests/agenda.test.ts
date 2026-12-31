import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {agendaApi, agendaFeed, foldLine, purgeAgendaLinks} from '../server/agenda.ts';
import {agendaChoices, deviceOf} from '../front/agenda.ts';
import {linkTestServer, setMember, DEV_COMMUNITY} from './fixtures/discord-server.ts';

const PILOT = '222222222222222222',
  MATE = '333333333333333333',
  HOUR = 3600000,
  START = Math.ceil(Date.now() / HOUR) * HOUR + 48 * HOUR;

function setup() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter(file => file.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  db.exec('PRAGMA foreign_keys=OFF;');
  linkTestServer(db);
  for (const [id, name] of [
    [PILOT, 'Alice'],
    [MATE, 'Bob']
  ]) {
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(id, name);
    db.prepare('INSERT INTO participants(id,user_id,name,community_id,created_at) VALUES(?,?,?,?,0)').run(
      `p-${name}`,
      id,
      name,
      DEV_COMMUNITY
    );
    setMember(db, id);
  }
  const DB = {
    prepare: (sql: string) => {
      let values: any[] = [];
      const statement = {
        bind: (...params: any[]) => ((values = params), statement),
        first: async () => db.prepare(sql).get(...values) || null,
        all: async () => ({results: db.prepare(sql).all(...values)}),
        run: async () => ({meta: {changes: Number(db.prepare(sql).run(...values).changes)}})
      };
      return statement;
    }
  };
  const env: any = {DB, APP_ORIGIN: 'https://site.example', COMMUNITY: 'commu-dev'};
  const race = (id: string, name: string, departure: any = {}, columns: any = {}) => {
    const event: any = {
      id,
      name,
      circuit: 'spa',
      categories: '["GT3"]',
      departures: JSON.stringify([{id: 'd1', startsAt: START, ...departure}]),
      first_start: START,
      last_start: START,
      community_id: DEV_COMMUNITY,
      duration_minutes: 360,
      created_by: PILOT,
      created_at: 0,
      ...columns
    };
    const known = new Set((db.prepare('PRAGMA table_info(events)').all() as any[]).map(column => column.name));
    const keys = Object.keys(event).filter(key => known.has(key));
    db.prepare(`INSERT INTO events(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...keys.map(key => event[key]));
  };
  const enter = (pilot: string, event: string, status = 'whole') => {
    const known = new Set((db.prepare('PRAGMA table_info(registrations)').all() as any[]).map(column => column.name));
    const reg: any = {
      id: `${pilot}-${event}`,
      event_id: event,
      departure_id: 'd1',
      participant_id: `p-${pilot}`,
      owner_user_id: PILOT,
      user_id: pilot === 'Bob' ? MATE : PILOT,
      name: pilot,
      name_key: pilot,
      category: 'GT3',
      status,
      community_id: DEV_COMMUNITY,
      created_at: 0
    };
    const keys = Object.keys(reg).filter(key => known.has(key));
    db.prepare(`INSERT INTO registrations(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...keys.map(key => reg[key]));
  };
  const link = async () => (await agendaApi('/api/me/agenda', 'POST', env, PILOT))!.json() as Promise<any>;
  const read = async (url: string) =>
    (await agendaFeed(new URL(url).pathname, 'GET', env))!.text().then(text => text.replace(/\r\n /g, ''));
  return {db, env, race, enter, link, read};
}

test('his calendar holds his races only, with their true end, and nobody else', async () => {
  const {race, enter, link, read} = setup();
  race('aaaaaaaa-0000-4000-8000-000000000001', '6h de Spa, la nuit');
  race('bbbbbbbb-0000-4000-8000-000000000002', 'Course de Bob');
  race('cccccccc-0000-4000-8000-000000000003', 'Course où il est absent');
  enter('Alice', 'aaaaaaaa-0000-4000-8000-000000000001');
  enter('Bob', 'aaaaaaaa-0000-4000-8000-000000000001');
  enter('Bob', 'bbbbbbbb-0000-4000-8000-000000000002');
  enter('Alice', 'cccccccc-0000-4000-8000-000000000003', 'unavailable');
  const first = await link();
  assert.equal(first.active, false);
  const text = await read(first.url);
  assert.equal(text.match(/BEGIN:VEVENT/g)?.length, 1);
  assert.match(text, /SUMMARY:6h de Spa\\, la nuit/);
  assert.doesNotMatch(text, /Bob/);
  const compact = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, '');
  assert.ok(text.includes(`DTSTART:${compact(START)}`));
  assert.ok(text.includes(`DTEND:${compact(START + 6.5 * HOUR)}`), '30 minutes before the green flag, then 6 h');
  const again = await link();
  assert.deepEqual(again, {url: first.url, active: true}, 'the same address, now read by a calendar');
});

test('an hour to be confirmed is a whole day, a cancelled race says so', async () => {
  const {race, enter, link, read} = setup();
  race('aaaaaaaa-0000-4000-8000-000000000001', 'Sans heure', {tbd: true});
  race('bbbbbbbb-0000-4000-8000-000000000002', 'Annulée', {}, {official_schedule_status: 'cancelled'});
  enter('Alice', 'aaaaaaaa-0000-4000-8000-000000000001');
  enter('Alice', 'bbbbbbbb-0000-4000-8000-000000000002');
  const text = await read((await link()).url);
  assert.match(text, /DTSTART;VALUE=DATE:\d{8}\r\nDTEND;VALUE=DATE:\d{8}/);
  assert.match(text, /Horaire à confirmer/);
  assert.equal(text.match(/STATUS:CANCELLED/g)?.length, 1);
});

test('« Supprimer la synchro » empties the calendar, then a new address is made; leaving the community empties it too', async () => {
  const {db, env, race, enter, link, read} = setup();
  race('aaaaaaaa-0000-4000-8000-000000000001', '6h de Spa');
  enter('Alice', 'aaaaaaaa-0000-4000-8000-000000000001');
  const old = (await link()).url;
  assert.match(await read(old), /VEVENT/);
  await agendaApi('/api/me/agenda', 'DELETE', env, PILOT);
  assert.doesNotMatch(await read(old), /VEVENT/);
  const fresh = (await link()).url;
  assert.notEqual(fresh, old);
  assert.match(await read(fresh), /VEVENT/);
  db.prepare("UPDATE memberships SET status='left' WHERE user_id=?").run(PILOT);
  assert.doesNotMatch(await read(fresh), /VEVENT/);
  db.exec('UPDATE agenda_links SET removed_at=1 WHERE removed_at IS NOT NULL');
  await purgeAgendaLinks(env);
  await assert.rejects(read(old), /introuvable/);
});

test('signed out: no address; a made-up address opens nothing', async () => {
  const {env} = setup();
  await assert.rejects(agendaApi('/api/me/agenda', 'POST', env, undefined), /Connecte-toi/);
  await assert.rejects(agendaFeed(`/api/agenda/${'a'.repeat(64)}.ics`, 'GET', env), /introuvable/);
  assert.equal(await agendaFeed('/api/agenda/abc.ics', 'GET', env), null);
});

test('long lines are cut at 75 bytes without breaking a character', () => {
  const folded = foldLine('SUMMARY:' + 'é'.repeat(100));
  for (const line of folded.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.equal(folded.replace(/\r\n /g, ''), 'SUMMARY:' + 'é'.repeat(100));
});

test('each device is offered what works on it', () => {
  const device = (userAgent: string, maxTouchPoints = 0) => deviceOf({userAgent, maxTouchPoints});
  assert.equal(device('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 5), 'iphone');
  assert.equal(device('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'iphone', 'iPad');
  assert.equal(device('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac');
  assert.equal(device('Mozilla/5.0 (Linux; Android 16; Pixel 10)', 5), 'android');
  assert.equal(device('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10), 'computer');
  const url = 'https://site.example/api/agenda/abc.ics';
  assert.match(agendaChoices(url, 'iphone'), /href="webcal:\/\/site\.example\/api\/agenda\/abc\.ics"/);
  assert.doesNotMatch(agendaChoices(url, 'android'), /href=/);
  assert.match(agendaChoices(url, 'android'), /Copier le lien/);
  assert.match(agendaChoices(url, 'iphone'), /Copier le lien/);
  assert.match(agendaChoices(url, 'iphone'), /Google Agenda/);
  assert.match(agendaChoices(url, 'computer'), /cid=webcal%3A%2F%2Fsite\.example/);
  assert.doesNotMatch(agendaChoices(url, 'computer'), /Apple/);
});

test('agenda feed stores token_hash, backfills legacy links and answers 304 when unchanged', async () => {
  const {db, env, race, enter, link} = setup();
  race('aaaaaaaa-0000-4000-8000-000000000001', '6h de Spa');
  enter('Alice', 'aaaaaaaa-0000-4000-8000-000000000001');
  const url = (await link()).url;
  const path = new URL(url).pathname;
  const stored = db.prepare('SELECT token_hash FROM agenda_links WHERE user_id=?').get(PILOT);
  assert.match(String(stored?.token_hash || ''), /^[a-f0-9]{64}$/);
  db.prepare('UPDATE agenda_links SET token_hash=NULL WHERE user_id=?').run(PILOT);
  const first = (await agendaFeed(path, 'GET', env, new Request(url)))!;
  assert.equal(first.status, 200);
  const tag = first.headers.get('ETag');
  assert.ok(tag && tag.startsWith('W/"a-'));
  const backfilled = db.prepare('SELECT token_hash FROM agenda_links WHERE user_id=?').get(PILOT);
  assert.equal(backfilled?.token_hash, stored?.token_hash);
  const unchanged = (await agendaFeed(path, 'GET', env, new Request(url, {headers: {'If-None-Match': tag}})))!;
  assert.equal(unchanged.status, 304);
});
