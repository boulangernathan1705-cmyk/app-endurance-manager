import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {communityAdmins, communityAdminsBatch} from '../server/access.ts';
import type {Community, Env} from '../server/types.ts';
import {hasCode} from './source.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function setupDb() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter(file => file.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  let queries = 0;
  const DB = {
    prepare: (sql: string) => {
      let values: unknown[] = [];
      const statement = {
        bind: (...params: unknown[]) => ((values = params), statement),
        first: async () => {
          queries++;
          return (db.prepare(sql).get(...(values as never[])) as Record<string, unknown> | undefined) || null;
        },
        all: async () => {
          queries++;
          return {results: db.prepare(sql).all(...(values as never[])) as Record<string, unknown>[]};
        },
        run: async () => ({meta: {changes: Number(db.prepare(sql).run(...(values as never[])).changes)}})
      };
      return statement;
    }
  };
  return {db, DB, resetCount: () => (queries = 0), count: () => queries};
}

test('communityAdminsBatch renvoie les mêmes admins que communityAdmins en 2 requêtes D1', async () => {
  const {db, DB, resetCount, count} = setupDb();
  const checkedAt = Math.floor(Date.now() / 1000);
  db.prepare(
    "INSERT INTO communities(id,slug,name,short_name,discord_guild_id,created_at) VALUES('c1','c1','C1','C1','100000000000000001',0)"
  ).run();
  db.prepare(
    "INSERT INTO communities(id,slug,name,short_name,discord_guild_id,created_at) VALUES('c2','c2','C2','C2','100000000000000002',0)"
  ).run();
  db.prepare(
    "INSERT INTO communities(id,slug,name,short_name,discord_guild_id,created_at) VALUES('c3','c3','C3','C3','100000000000000003',0)"
  ).run();
  db.prepare("INSERT INTO users(id,name,created_at) VALUES('u1','U1',0),('u2','U2',0),('u3','U3',0)").run();
  db.prepare(
    "INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES('c1','200000000000000001','[\"access\",\"admin\"]',0)"
  ).run();
  db.prepare(
    "INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES('c2','100000000000000002','[\"access\"]',0),('c2','200000000000000002','[\"admin\"]',0)"
  ).run();
  db.prepare(
    'INSERT INTO memberships(community_id,user_id,discord_roles,nickname,discord_admin,status,checked_at,created_at,discord_avatar,discord_role_color) VALUES(?,?,?,?,?,?,?,?,?,?)'
  ).run('c1', 'u1', '["200000000000000001"]', '', 0, 'member', checkedAt, 0, '', '');
  db.prepare(
    'INSERT INTO memberships(community_id,user_id,discord_roles,nickname,discord_admin,status,checked_at,created_at,discord_avatar,discord_role_color) VALUES(?,?,?,?,?,?,?,?,?,?)'
  ).run('c2', 'u2', '["200000000000000002"]', '', 0, 'member', checkedAt, 0, '', '');
  db.prepare(
    'INSERT INTO memberships(community_id,user_id,discord_roles,nickname,discord_admin,status,checked_at,created_at,discord_avatar,discord_role_color) VALUES(?,?,?,?,?,?,?,?,?,?)'
  ).run('c3', 'u3', '[]', '', 1, 'member', checkedAt, 0, '', '');

  const communities = [
    {id: 'c1', discordGuildId: '100000000000000001'},
    {id: 'c2', discordGuildId: '100000000000000002'},
    {id: 'c3', discordGuildId: '100000000000000003'}
  ] as unknown as Community[];
  const env = {DB} as unknown as Env;

  const expected = (await Promise.all(communities.map(c => communityAdmins(env, c)))).flat();
  resetCount();
  const actual = await communityAdminsBatch(env, communities);
  assert.equal(count(), 2);
  assert.deepEqual(
    actual.sort((a, b) => (a.community_id + a.user_id).localeCompare(b.community_id + b.user_id)),
    expected.sort((a, b) => (a.community_id + a.user_id).localeCompare(b.community_id + b.user_id))
  );
});

test('les optimisations D5 sont en place dans recap-discord, worker, event-list, api-platform et combos', () => {
  hasCode(read('server/recap-discord.ts'), /env\.DB\.batch\(ids\.map\(id=>env\.DB\.prepare\(/);
  hasCode(read('server/worker.ts'), /const sessionGranted=isSession&&actor\.user\?await readerPermissions\(env,actor\):null;/);
  hasCode(read('server/worker.ts'), /myCommunities\(env,actor,community,sessionGranted\)/);
  hasCode(read('server/event-list.ts'), /const firstCandidates=can\(actor,'crews'\)\|\|can\(actor,'admin'\)\?registrations:/);
  hasCode(read('server/api-platform.ts'), /const admins=await communityAdminsBatch\(env,communities\);/);
  hasCode(read('server/combos.ts'), /return cachedSheet\(env,community,userId,url,\{current:false,extra:/);
});
