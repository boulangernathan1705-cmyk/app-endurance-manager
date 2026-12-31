import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {alertSyncFailure} from '../server/sync-alerts.ts';
import {NOTIFICATION_KINDS} from '../server/notifications.ts';
import type {Database, Env, Statement} from '../server/types.ts';

const MANAGER = '111111111111111111';
const CHANNEL = '999999999999999999';
const BASE_MS = Date.UTC(2026, 11, 31, 12, 0, 0);

function createDb(): {db: DatabaseSync; DB: Database} {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter(file => file.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  }
  db.exec('PRAGMA foreign_keys=OFF;');
  db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(MANAGER, 'Nathan');
  const makeStatement = (sql: string): Statement => {
    let values: unknown[] = [];
    const statement: Statement = {
      bind(...params: unknown[]) {
        values = params;
        return statement;
      },
      async first(column?: string) {
        const row = (db.prepare(sql).get(...(values as never[])) as Record<string, unknown> | undefined) ?? null;
        if (!row) return null;
        return column ? row[column] : row;
      },
      async all() {
        return {
          results: db.prepare(sql).all(...(values as never[])) as Record<string, unknown>[],
          success: true,
          meta: {changes: 0, last_row_id: 0}
        };
      },
      async run() {
        const info = db.prepare(sql).run(...(values as never[]));
        return {
          results: [],
          success: true,
          meta: {changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid)}
        };
      }
    };
    return statement;
  };
  const DB: Database = {
    prepare: makeStatement,
    async batch(statements: Statement[]) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    }
  };
  return {db, DB};
}

function makeEnv(DB: Database, overrides: Partial<Env> = {}): Env {
  return {
    DB,
    ASSETS: {fetch: async () => new Response('ok')} as unknown as Fetcher,
    APP_ORIGIN: 'https://endurance-manager.app',
    ADMIN_DISCORD_IDS: MANAGER,
    DISCORD_BOT_TOKEN: 'bot-token',
    SYNC_ALERT_CHANNEL_ID: CHANNEL,
    ...overrides
  };
}

function mockDiscord(t: test.TestContext): {url: string; body: string}[] {
  const sent: {url: string; body: string}[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({url: String(input), body: typeof init?.body === 'string' ? init.body : ''});
    return new Response(JSON.stringify({id: 'msg-1'}), {status: 200, headers: {'Content-Type': 'application/json'}});
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  return sent;
}

test('sync_failed n’est plus dans la cloche', () => {
  assert.equal(NOTIFICATION_KINDS.includes('sync_failed'), false);
});

test('1 seul échec iRacing ne déclenche aucune alerte', async t => {
  const {db, DB} = createDb();
  const sent = mockDiscord(t);
  db.prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)').run('r1', 'calendar', BASE_MS, BASE_MS + 1000, 'failed', '{}');

  const result = await alertSyncFailure(makeEnv(DB), {
    key: 'sync:iracing:calendar',
    label: 'iRacing (calendrier)',
    runsTable: 'iracing_sync_runs',
    mode: 'calendar',
    detail: 'HTTP 503',
    atMs: BASE_MS + 1000
  });
  assert.deepEqual(result, {alerted: false, channelSent: false});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get()!.n, 0);
  assert.equal(sent.length, 0);
});

test('2 échecs consécutifs postent sur le salon Discord sans rien mettre dans la cloche, puis ignorent le 3e échec', async t => {
  const {db, DB} = createDb();
  const sent = mockDiscord(t);
  const env = makeEnv(DB);
  db.prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)').run('r1', 'calendar', BASE_MS, BASE_MS + 1000, 'failed', '{}');
  db.prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)').run('r2', 'calendar', BASE_MS + 60_000, BASE_MS + 61_000, 'failed', '{}');

  const first = await alertSyncFailure(env, {
    key: 'sync:iracing:calendar',
    label: 'iRacing (calendrier)',
    runsTable: 'iracing_sync_runs',
    mode: 'calendar',
    detail: 'HTTP 503',
    atMs: BASE_MS + 61_000
  });
  assert.deepEqual(first, {alerted: true, channelSent: true});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get()!.n, 0);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].url.endsWith(`/channels/${CHANNEL}/messages`));
  assert.match(sent[0].body, /iRacing \(calendrier\)/);

  // 3e échec consécutif : pas de répétition.
  db.prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)').run(
    'r3',
    'calendar',
    BASE_MS + 120_000,
    BASE_MS + 121_000,
    'failed',
    '{}'
  );
  const second = await alertSyncFailure(env, {
    key: 'sync:iracing:calendar',
    label: 'iRacing (calendrier)',
    runsTable: 'iracing_sync_runs',
    mode: 'calendar',
    detail: 'HTTP 503',
    atMs: BASE_MS + 121_000
  });
  assert.deepEqual(second, {alerted: false, channelSent: false});
  assert.equal(sent.length, 1);
});

test('sur dev, aucun message n’est envoyé au salon Discord', async t => {
  const {db, DB} = createDb();
  const sent = mockDiscord(t);
  db.prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)').run('r1', 'calendar', BASE_MS, BASE_MS + 1000, 'failed', '{}');
  db.prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)').run('r2', 'calendar', BASE_MS + 60_000, BASE_MS + 61_000, 'failed', '{}');

  const result = await alertSyncFailure(makeEnv(DB, {SITE_ENV: 'development'}), {
    key: 'sync:iracing:calendar',
    label: 'iRacing (calendrier)',
    runsTable: 'iracing_sync_runs',
    mode: 'calendar',
    detail: 'HTTP 500',
    atMs: BASE_MS + 61_000
  });
  assert.deepEqual(result, {alerted: false, channelSent: false});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get()!.n, 0);
  assert.equal(sent.length, 0);
});

test('LMU auto : un succès entre deux échecs remet le compteur à zéro', async t => {
  const {db, DB} = createDb();
  const sent = mockDiscord(t);
  const env = makeEnv(DB);
  const insert = (id: string, offset: number, status: string) =>
    db
      .prepare('INSERT INTO lmu_sync_runs(id, mode, started_at, finished_at, status, summary) VALUES(?,?,?,?,?,?)')
      .run(id, 'auto', BASE_MS + offset, BASE_MS + offset + 1000, status, '{}');

  insert('l1', 0, 'failed');
  insert('l2', 60_000, 'ok');
  insert('l3', 120_000, 'failed');
  const interrupted = await alertSyncFailure(env, {
    key: 'sync:lmu:auto',
    label: 'LMU (calendrier officiel)',
    runsTable: 'lmu_sync_runs',
    mode: 'auto',
    detail: 'source indisponible',
    atMs: BASE_MS + 121_000
  });
  assert.deepEqual(interrupted, {alerted: false, channelSent: false});
  assert.equal(sent.length, 0);

  insert('l4', 180_000, 'failed');
  const alerted = await alertSyncFailure(env, {
    key: 'sync:lmu:auto',
    label: 'LMU (calendrier officiel)',
    runsTable: 'lmu_sync_runs',
    mode: 'auto',
    detail: 'source indisponible',
    atMs: BASE_MS + 181_000
  });
  assert.deepEqual(alerted, {alerted: true, channelSent: true});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get()!.n, 0);
  assert.equal(sent.length, 1);
});

test('si Discord répond 503 au 2e échec, l’alerte est retentée au 3e puis bloquée au 4e', async t => {
  const {db, DB} = createDb();
  const env = makeEnv(DB);
  let calls = 0;
  let status = 503;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify(status === 200 ? {id: 'msg-ok'} : {message: 'down'}), {
      status,
      headers: {'Content-Type': 'application/json'}
    });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = original;
  });

  const insert = (id: string, offset: number) =>
    db
      .prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)')
      .run(id, 'calendar', BASE_MS + offset, BASE_MS + offset + 1000, 'failed', '{}');

  insert('f1', 0);
  insert('f2', 60_000);
  const first = await alertSyncFailure(env, {
    key: 'sync:iracing:calendar',
    label: 'iRacing (calendrier)',
    runsTable: 'iracing_sync_runs',
    mode: 'calendar',
    detail: 'HTTP 503',
    atMs: BASE_MS + 61_000
  });
  assert.deepEqual(first, {alerted: false, channelSent: false});
  assert.equal(calls, 1);

  status = 200;
  insert('f3', 120_000);
  const retried = await alertSyncFailure(env, {
    key: 'sync:iracing:calendar',
    label: 'iRacing (calendrier)',
    runsTable: 'iracing_sync_runs',
    mode: 'calendar',
    detail: 'HTTP 503',
    atMs: BASE_MS + 121_000
  });
  assert.deepEqual(retried, {alerted: true, channelSent: true});
  assert.equal(calls, 2);

  insert('f4', 180_000);
  const deduped = await alertSyncFailure(env, {
    key: 'sync:iracing:calendar',
    label: 'iRacing (calendrier)',
    runsTable: 'iracing_sync_runs',
    mode: 'calendar',
    detail: 'HTTP 503',
    atMs: BASE_MS + 181_000
  });
  assert.deepEqual(deduped, {alerted: false, channelSent: false});
  assert.equal(calls, 2);
});
