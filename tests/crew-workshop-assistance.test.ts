import test from 'node:test';
import assert from 'node:assert/strict';
import {workshopExamples} from '../front/crew-workshop-examples.ts';
import {buildWorkshop, assessPilot, workshopProgress, movePilot} from '../front/crew-workshop-model.ts';
test('gain preview compares the same departure, never mutates the draft, and progress deduplicates pilots', () => {
  const m = buildWorkshop(workshopExamples(1700000000000, 'test')[0], 'test'),
    id = 'cw-demo-spa-hc1';
  const a = assessPilot(m, m.teams, 'cw-demo-spa-alex', id);
  assert.equal(a.preferred.gain, 120);
  assert.equal(a.preferred.covered, 360);
  assert.equal(m.teams.find(t => t.id === id).members.length, 1);
  const before = workshopProgress(m, m.teams),
    after = workshopProgress(m, movePilot(m, m.teams, 'cw-demo-spa-alex', id).teams);
  assert.equal(before.total, 9);
  assert.equal(before.placed, 4);
  assert.equal(after.placed, 5);
  assert.equal(after.free, 4);
  assert.ok(assessPilot(m, m.teams, 'cw-demo-spa-alex', 'cw-demo-spa-gt1').error);
});
