import test from 'node:test';
import assert from 'node:assert/strict';
import {belongsToCommunity, waitingCrewEntries} from '../front/admin-todo.ts';

test('the pilots without a crew: neither the unavailable, nor those of another community', () => {
  const departure: any = {
    availability: [
      {id: 'r1', status: 'whole'},
      {id: 'r2', status: 'whole'},
      {id: 'r3', status: 'unavailable'},
      {id: 'r4', foreign: true, status: 'whole'}
    ],
    crews: [{id: 'c1', registrationIds: ['r2']}]
  };
  assert.deepEqual(
    waitingCrewEntries(departure).map((reg: any) => reg.id),
    ['r1']
  );
});

test('a crew of another community is never ours', () => {
  assert.equal(belongsToCommunity({id: 'c', community: {id: 'other'}} as any, 'current'), false);
  assert.equal(belongsToCommunity({id: 'c', foreign: true} as any, 'current'), false);
  assert.equal(belongsToCommunity({id: 'c', community: {id: 'current'}} as any, 'current'), true);
  assert.equal(belongsToCommunity({id: 'c'} as any, 'current'), true);
});
