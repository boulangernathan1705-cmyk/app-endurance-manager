import test from 'node:test';
import assert from 'node:assert/strict';
import {mainNavigation} from '../front/main-navigation.ts';
test('member navigation is shared across simulators and excludes legacy sections', () => {
  const session = {access: 'member', soloRaces: true, eventTdz: true, combos: true, timeAttackPreview: true, permissions: ['crews']};
  for (const game of ['lmu', 'iracing']) {
    const items = mainNavigation(session, game);
    assert.deepEqual(
      items.map(item => item.label),
      ['Calendrier', 'Time Attack', 'Équipages', 'Espace pilote']
    );
    assert.equal(items[0].href, '/');
    assert.equal(items[1].href, '/time-attack');
    assert.equal(items[2].href, '/' + game + '/#equipages');
    assert.equal(items.at(-1).href, '/simhub.html');
  }
});
test('« Planning » is only for those who create the races', () => {
  const items = mainNavigation({access: 'member', permissions: ['create_race']}, 'lmu'),
    planning = items.find(item => item.label === 'Planning');
  assert.equal(planning.href, '/lmu/#planning');
});
test('optional sections follow access and module permissions', () => {
  assert.deepEqual(mainNavigation({access: 'anonymous'}), []);
  assert.deepEqual(
    mainNavigation({access: 'member', permissions: []}).map(item => item.label),
    ['Calendrier']
  );
});
