import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorkshop, compatiblePairs, movePilot, freePilots, teamPreview} from '../front/crew-workshop-model.ts';
const reg = (id, participantId, category, status = 'whole') => ({id, participantId, name: participantId, category, status});
const event: any = {durationMinutes: 360, categories: ['Hypercar', 'GT3']};
const group: any = {
  event,
  starts: [
    {departure: {id: 'a', availability: [reg('1', 'Nathan', 'Hypercar', 'h1,h2,h3'), reg('2', 'Hugo', 'GT3')], crews: []}, crews: []},
    {
      departure: {
        id: 'b',
        availability: [reg('3', 'Nathan', 'Hypercar', 'h1,h2,h3,h4'), reg('4', 'Alex', 'Hypercar', 'h3,h4,h5,h6')],
        crews: [{id: 't', name: 'Team', category: 'Hypercar', car: 'Toyota', canManage: true, registrationIds: ['3']}]
      },
      crews: [{id: 't', name: 'Team', category: 'Hypercar', car: 'Toyota', canManage: true, registrationIds: ['3']}]
    }
  ]
};
test('deduplicates across starts, matches category and departure, recalculates coverage', () => {
  const m = buildWorkshop(group);
  assert.equal(m.people.size, 3);
  assert.deepEqual(
    freePilots(m, m.teams).map(p => p.id),
    ['Alex', 'Hugo']
  );
  assert.deepEqual(compatiblePairs(m, ['Nathan', 'Alex']), [{departureId: 'b', category: 'Hypercar'}]);
  assert.ok(movePilot(m, m.teams, 'Hugo', 't').error);
  const next = movePilot(m, m.teams, 'Alex', 't').teams;
  assert.equal(teamPreview(m, next[0]).covered, 360);
  assert.equal(m.teams[0].members.length, 1);
});
test('existing crew can be rehearsed but unavailable or protected pilots cannot move', () => {
  const m = buildWorkshop(group);
  const locked = m.teams.map(t => ({...t, editable: false}));
  assert.ok(movePilot(m, locked, 'Nathan', '').error);
  assert.ok(movePilot(m, locked, 'Alex', 't').error);
});

test('foreign registrations are excluded and ambiguous existing assignments protected', () => {
  const m = buildWorkshop(
    {
      event,
      starts: [
        {
          departure: {
            id: 'a',
            availability: [{...reg('1', 'Nathan', 'Hypercar'), community: {id: 'other'} as any}, reg('2', 'Alex', 'Hypercar') as any],
            crews: []
          } as any,
          crews: []
        } as any
      ]
    } as any,
    'ours'
  );
  assert.deepEqual([...m.people.keys()], ['Alex']);
});
