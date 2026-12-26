import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {mergeIntoOfficial} from '../server/official-match.ts';
import {resolveFeedbackTopic} from '../server/feedback-topics.ts';
import {hasCode} from './source.ts';
import type {Community, Env, Row} from '../server/types.ts';

class SqliteStatement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: (string | number | bigint | Uint8Array | null)[];
  constructor(db: DatabaseSync, sql: string, params: (string | number | bigint | Uint8Array | null)[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params: (string | number | bigint | Uint8Array | null)[]) {
    return new SqliteStatement(this.db, this.sql, params);
  }
  async first(): Promise<Row | null> {
    const row = this.db.prepare(this.sql).get(...this.params);
    return (row as Row | undefined) ?? null;
  }
  async all(): Promise<{results: Row[]}> {
    return {results: this.db.prepare(this.sql).all(...this.params) as Row[]};
  }
  async run(): Promise<{meta: {changes: number}}> {
    const result = this.db.prepare(this.sql).run(...this.params);
    return {meta: {changes: Number(result.changes)}};
  }
}

class TransactionalD1 {
  readonly db: DatabaseSync;
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON;');
  }
  prepare(sql: string) {
    return new SqliteStatement(this.db, sql);
  }
  async batch(statements: SqliteStatement[]) {
    this.db.exec('BEGIN');
    try {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

function makeMergeEnv(): {env: Env; db: DatabaseSync} {
  const d1 = new TransactionalD1();
  const db = d1.db;
  db.exec(`
    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      community_id TEXT NOT NULL,
      name TEXT NOT NULL,
      categories TEXT NOT NULL,
      departures TEXT NOT NULL,
      duration_hours INTEGER NOT NULL DEFAULT 6,
      duration_minutes INTEGER NOT NULL DEFAULT 360,
      version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE crews (id TEXT PRIMARY KEY, event_id TEXT, departure_id TEXT, community_id TEXT);
    CREATE TABLE registrations (id TEXT PRIMARY KEY, event_id TEXT, departure_id TEXT, participant_id TEXT);
    CREATE TABLE crew_members (crew_id TEXT, registration_id TEXT);
    CREATE TABLE crew_requests (id TEXT PRIMARY KEY, event_id TEXT, departure_id TEXT, registration_ids TEXT);
    CREATE TABLE event_absences (event_id TEXT, user_id TEXT, community_id TEXT);
    CREATE TABLE race_reminders (event_id TEXT, departure_id TEXT);
    CREATE TABLE race_bell_reminders (event_id TEXT, departure_id TEXT);
    CREATE TABLE event_feedback_sessions (event_id TEXT, community_id TEXT);
    CREATE TABLE event_feedback_messages (event_id TEXT, community_id TEXT);
    CREATE TABLE event_feedback_ratings (event_id TEXT, community_id TEXT);
    CREATE TABLE event_feedback_hearts (event_id TEXT, community_id TEXT);
    CREATE TABLE combo_notes (id TEXT PRIMARY KEY, event_id TEXT NOT NULL);
  `);
  return {env: {DB: d1} as unknown as Env, db};
}

test('D8: mergeIntoOfficial aborts atomically on stale source version with zero partial writes', async () => {
  const {env, db} = makeMergeEnv();
  const OFFICIAL = '00000000-0000-4000-8000-000000000000';
  const COMM = '11111111-1111-4111-8111-111111111111';
  const deps = JSON.stringify([{id: 'd1', date: '2026-12-27', time: '14:00', startsAt: 1798380000000}]);
  db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?)').run(
    'off-1',
    OFFICIAL,
    '6h de Spa',
    '["Hypercar"]',
    deps,
    6,
    360,
    1,
    'system:lmu',
    0
  );
  // Stored version is 2, while caller passes stale version 1.
  db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?)').run('src-1', COMM, '6h de Spa', '["Hypercar"]', deps, 6, 360, 2, 'u1', 0);
  db.prepare('INSERT INTO event_absences VALUES(?,?,?)').run('src-1', 'u2', COMM);
  db.prepare('INSERT INTO combo_notes VALUES(?,?)').run('n1', 'src-1');

  await assert.rejects(
    () =>
      mergeIntoOfficial(
        env,
        {id: 'src-1', community_id: COMM, name: '6h de Spa', departures: deps, duration_minutes: 360, version: 1},
        'off-1'
      ),
    (error: unknown) => (error as {status?: number}).status === 409
  );
  const official = db.prepare('SELECT version FROM events WHERE id=?').get('off-1') as {version: number};
  const note = db.prepare('SELECT event_id FROM combo_notes WHERE id=?').get('n1') as {event_id: string};
  const absences = db.prepare('SELECT event_id FROM event_absences').all() as {event_id: string}[];
  assert.equal(official.version, 1, 'official event version must stay unchanged');
  assert.equal(note.event_id, 'src-1', 'combo_notes must not move on conflict');
  assert.deepEqual(
    absences.map(a => a.event_id),
    ['src-1'],
    'no absence copied to official event on conflict'
  );
});

test('D8: event-feedback rejects nested replies and returns empty replies for a child comment', () => {
  const src = fs.readFileSync('server/event-feedback.ts', 'utf8');
  hasCode(src, /if \(message\.parent_id\) return json\(\{replies: \[\], more: false\}\);/);
  hasCode(src, /if \(message\.parent_id\) fail\(400, 'Tu ne peux répondre qu’à un commentaire principal\.'\);/);
});

test('D8: resolveFeedbackTopic blocks lmu/champ topics when community module is disabled', async () => {
  const d1 = new TransactionalD1();
  d1.db.exec(
    'CREATE TABLE topic_feedback_sessions (event_id TEXT, community_id TEXT, title TEXT, opens_at INT, rating_ends_at INT, reply_ends_at INT, expires_at INT);'
  );
  const env = {DB: d1} as unknown as Env;
  const communityDisabled = {id: 'c1', modules: {lmuWeeklySolo: false}} as unknown as Community;
  await assert.rejects(
    () => resolveFeedbackTopic(env, communityDisabled, JSON.stringify(['lmu', '2026-12-22', 'bronze', 'spa'])),
    (error: unknown) => (error as {status?: number}).status === 404
  );
  await assert.rejects(
    () => resolveFeedbackTopic(env, communityDisabled, JSON.stringify(['champ', 's1', 'r1'])),
    (error: unknown) => (error as {status?: number}).status === 404
  );
});

test('D8: crew-calls checks INSERT OR IGNORE changes and sends Discord nonce (<=25 chars)', () => {
  const src = fs.readFileSync('server/crew-calls.ts', 'utf8');
  hasCode(src, /const inserted = await env\.DB\.prepare\(\s*'INSERT OR IGNORE INTO crew_calls/);
  hasCode(src, /if \(!inserted\.meta\.changes\) fail\(409, 'Une recherche est déjà en cours pour cet équipage\.'\);/);
  hasCode(src, /const nonce = String\(row\.id\)\.replace\(\/-\/g, ''\)\.slice\(0, 25\);/);
  hasCode(src, /\{\.\.\.message, nonce, enforce_nonce: true\}/);
});
