import test from 'node:test';
import assert from 'node:assert/strict';
import {workshopExamples} from '../front/crew-workshop-examples.ts';
import {buildWorkshop, freePilots, movePilot, teamPreview} from '../front/crew-workshop-model.ts';
test('the isolated workshop examples contain real test scenarios without actual registrations', () => {
  const groups = workshopExamples(1700000000000, 'test');
  assert.equal(groups.length, 2);
  const m = buildWorkshop(groups[0], 'test');
  assert.equal(m.people.size, 9);
  assert.equal(m.teams.length, 3);
  assert.equal(freePilots(m, m.teams).length, 5);
  const next = movePilot(m, m.teams, 'cw-demo-spa-alex', 'cw-demo-spa-hc1').teams;
  assert.equal(
    teamPreview(
      m,
      next.find(t => t.id === 'cw-demo-spa-hc1')
    ).covered,
    360
  );
  assert.ok(movePilot(m, next, 'cw-demo-spa-hugo', 'cw-demo-spa-hc1').error);
  assert.equal(m.teams.find(t => t.id === 'cw-demo-spa-hc1').members.length, 1);
});
