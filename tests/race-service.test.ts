import test from 'node:test';
import assert from 'node:assert/strict';
import {createRaceService} from '../front/app/race-service.ts';

// Each page refresh (every minute) used to read all the past races again: the first cause of the database's daily quota.
test('the past races are read again by the page itself every 15 minutes, and after each action', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-12-23T12:00:00Z')});
  const reads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    reads.push(path);
    return new Response(JSON.stringify({events: [{id: 'past', circuit: 'spa', name: `lecture ${reads.length}`}]}), {
      headers: {'Content-Type': 'application/json'}
    });
  });
  const races = createRaceService('lmu');
  races.setSession('max');
  await races.fetchArchive();
  const again = await races.fetchArchive({background: true});
  assert.equal(reads.length, 1);
  // The page may change what it receives: the kept copy stays whole.
  again[0].name = 'changé';
  assert.equal((await races.fetchArchive({background: true}))[0].name, 'lecture 1');
  await races.fetchArchive();
  assert.equal(reads.length, 2);
  t.mock.timers.tick(15 * 60000);
  await races.fetchArchive({background: true});
  assert.equal(reads.length, 3);
  // Another account or other permissions: never the previous copy.
  races.setSession('leo');
  await races.fetchArchive({background: true});
  assert.equal(reads.length, 4);
});

test('a race just started keeps the fresh copy of the upcoming list, not the kept archive', async t => {
  t.mock.method(
    globalThis,
    'fetch',
    async (path: string) =>
      new Response(
        JSON.stringify({
          events: [
            {id: 'running', circuit: 'iracing-spa', name: path.includes('archived') ? 'archive' : 'à venir'},
            ...(path.includes('archived') ? [{id: 'past', circuit: 'iracing-spa', name: 'archive'}] : [])
          ]
        }),
        {headers: {'Content-Type': 'application/json'}}
      )
  );
  const races = createRaceService('lmu');
  races.setSession('max');
  await Promise.all(
    ['upcoming', 'archived'].map(
      scope =>
        new Promise<void>(done => {
          races.otherGameEndurances(scope, done, scope);
        })
    )
  );
  assert.deepEqual(
    races.otherGameEndurances('week', () => {}, 'archived').map(event => event.id),
    ['past']
  );
});

test('the other simulator’s races are here before the first drawing, read once', async t => {
  const reads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    reads.push(path);
    return new Response(JSON.stringify({events: [{id: 'autre', circuit: 'iracing-spa'}]}));
  });
  const races = createRaceService('lmu');
  races.setSession('max', {pilotCalendar: true});
  await races.otherGameReady('upcoming');
  assert.deepEqual(
    races.otherGameEndurances('calendar', () => assert.fail('no second drawing')).map(event => event.id),
    ['autre']
  );
  assert.deepEqual(reads, ['/api/races?game=iracing&scope=upcoming&everywhere=1']);
  // The addresses remembered for the next opening are the ones really read.
  assert.ok(races.launchPaths().home.includes(reads[0]));
});
