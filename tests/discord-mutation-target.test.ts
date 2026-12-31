import test from 'node:test';
import assert from 'node:assert/strict';
import workerWithMigrations, {discordMutationTarget, flushDiscord, queueWeeklySync} from '../server/worker-with-migrations.ts';
const event = '11111111-1111-4111-8111-111111111111',
  registration = '22222222-2222-4222-8222-222222222222';
test('official entry from another community syncs that community without consuming the body', async () => {
  const request = new Request(`https://tdz.example/api/races/${event}/departures/${registration}/registrations`, {
    method: 'POST',
    body: JSON.stringify({communityId: 'fmt'})
  });
  assert.deepEqual(await discordMutationTarget({} as any, request), {eventId: event, communityId: 'fmt'});
  assert.deepEqual(await request.json(), {communityId: 'fmt'});
});
test('deleting an entry uses its community, read before the row disappears', async () => {
  const env: any = {
    DB: {
      prepare(sql) {
        assert.match(sql, /SELECT event_id,community_id FROM registrations/);
        return {
          bind(id) {
            assert.equal(id, registration);
            return {
              async first() {
                return {event_id: event, community_id: 'fmt'};
              }
            };
          }
        };
      }
    }
  };
  assert.deepEqual(
    await discordMutationTarget(env, new Request(`https://tdz.example/api/registrations/${registration}`, {method: 'DELETE'})),
    {eventId: event, communityId: 'fmt'}
  );
});
test('an endurance saved in one go syncs the community chosen, or the one of the entries already there', async () => {
  const entries = (body: object) =>
    new Request(`https://fmt.example/api/races/${event}/entries`, {method: 'PUT', body: JSON.stringify(body)});
  const env: any = {
    DB: {prepare: () => ({bind: (id: string) => ({first: async () => (id === registration ? {community_id: 'spm'} : null)})})}
  };
  const added = [{departureId: 'd', category: 'GT3'}];
  assert.deepEqual(await discordMutationTarget(env, entries({communityId: 'tdz', items: added})), {eventId: event, communityId: 'tdz'});
  assert.deepEqual(await discordMutationTarget(env, entries({items: added})), {eventId: event, communityId: null});
  assert.deepEqual(await discordMutationTarget(env, entries({communityId: 'tdz', items: [{id: registration}]})), {
    eventId: event,
    communityId: 'spm'
  });
  assert.deepEqual(await discordMutationTarget(env, entries({remove: [{id: registration, version: 1}]})), {
    eventId: event,
    communityId: 'spm'
  });
});
test('entries without explicit community keep the current site fallback', async () => {
  const request = new Request(`https://fmt.example/api/races/${event}/departures/${registration}/registrations`, {
    method: 'POST',
    body: '{}'
  });
  assert.deepEqual(await discordMutationTarget({} as any, request), {eventId: event, communityId: null});
});
test('changes are gathered: each community noted is done once per pass, taken off the list first', async () => {
  const done = [];
  const env: any = {
    DB: {
      prepare(sql) {
        return {
          bind(...params) {
            return {
              async all() {
                assert.match(sql, /FROM discord_pending ORDER BY queued_at LIMIT/);
                return {results: [{community_id: 'fmt', event_id: event}]};
              },
              async run() {
                done.push([sql.split(' ')[0], ...params]);
                return {meta: {changes: 1}};
              },
              async first() {
                return null;
              }
            };
          }
        };
      }
    }
  };
  assert.equal(await flushDiscord(env), 1);
  assert.deepEqual(done[0], ['DELETE', 'fmt']);
});

test('creating an official race queues a shared update without consuming the request body', async () => {
  const request = new Request('https://site.example/api/events', {method: 'POST', body: JSON.stringify({official: true})});
  assert.deepEqual(await discordMutationTarget({} as any, request), {eventId: null, communityId: null, shared: true});
  assert.deepEqual(await request.json(), {official: true});
});
test('editing, deleting or promoting an official race targets all Discords', async () => {
  for (const [method, suffix, owner] of [
    ['PATCH', '', 'official'],
    ['DELETE', '', 'official'],
    ['POST', '/official', 'fmt']
  ]) {
    const env: any = {
      DB: {
        prepare() {
          return {
            bind() {
              return {
                async first() {
                  return {community_id: owner};
                }
              };
            }
          };
        }
      }
    };
    const request = new Request(`https://site.example/api/events/${event}${suffix}`, {method});
    assert.deepEqual(await discordMutationTarget(env, request), {eventId: event, communityId: null, shared: true});
  }
});
test('official updates enqueue enabled Discord configurations in one database operation', async () => {
  const pending = [];
  let calls = 0;
  const env: any = {
    DB: {
      prepare(sql) {
        assert.match(sql, /SELECT community_id,\?,\? FROM community_recap_settings WHERE enabled=1/);
        return {
          bind(id, at) {
            assert.equal(id, event);
            assert.equal(typeof at, 'number');
            return {sql};
          }
        };
      },
      async batch(statements) {
        calls++;
        assert.deepEqual(
          statements.map(item => item.sql.match(/INTO (\w+)/)[1]),
          ['discord_pending', 'discord_pending_races']
        );
      }
    }
  };
  queueWeeklySync(
    env,
    {
      waitUntil(task) {
        pending.push(task);
      }
    } as any,
    new Request('https://site.example'),
    event,
    null,
    true
  );
  await Promise.all(pending);
  assert.equal(calls, 1);
});

test('unauthenticated POST skips discordMutationTarget without reading JSON or D1', async () => {
  const queries: string[] = [];
  const env: any = {
    APP_ORIGIN: 'https://site.example',
    DB: {
      prepare(sql: string) {
        queries.push(sql);
        return {
          bind() {
            return {
              first: async () => (/rate_limits/.test(sql) ? {count: 1} : null),
              all: async () => ({results: []}),
              run: async () => ({meta: {changes: 0}})
            };
          }
        };
      }
    }
  };
  const request = new Request(`https://site.example/api/events/${event}`, {
    method: 'DELETE',
    headers: {Origin: 'https://site.example'}
  });
  const response = await workerWithMigrations.fetch(request, env, {waitUntil() {}} as any);
  assert.ok([401, 404].includes(response.status));
  assert.equal(
    queries.some(sql => /SELECT event_id,community_id|SELECT community_id FROM events/.test(sql)),
    false,
    `unexpected pre-auth D1 query: ${queries.join('; ')}`
  );
  const bigRequest = new Request('https://site.example/api/events', {
    method: 'POST',
    headers: {Origin: 'https://site.example', 'Content-Type': 'application/json', Cookie: `__Host-em_session=${'a'.repeat(64)}`},
    body: JSON.stringify({official: true, pad: 'x'.repeat(100_000)})
  });
  queries.length = 0;
  const bigResponse = await workerWithMigrations.fetch(bigRequest, env, {waitUntil() {}} as any);
  assert.ok([401, 404, 413].includes(bigResponse.status));
  assert.equal(
    queries.some(sql => /SELECT community_id FROM (events|registrations)/.test(sql)),
    false,
    `unexpected oversized pre-auth D1 query: ${queries.join('; ')}`
  );
});
