import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(globalThis, {
  addEventListener() {},
  document: {
    readyState: 'loading',
    getElementById: () => null,
    addEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    cookie: '',
    documentElement: {dataset: {}, matches: () => false},
    body: {dataset: {}}
  },
  location: {pathname: '/lmu/', hostname: 'localhost', search: '', hash: '', href: 'http://localhost/lmu/', origin: 'http://localhost'},
  localStorage: {getItem: () => null, setItem() {}, removeItem() {}}
});
const {gainText, crewBar, pilotsToPlace, isTarget, pilotRegs, crewOf} = await import('../front/app/crews-page.ts');

const startsAt = Date.parse('2090-12-02T14:00:00Z');
const event: any = {id: 'e', format: 'endurance', categories: ['GT3', 'Hypercar'], durationMinutes: 360};
const reg = (id: string, status: string, category = 'GT3', participantId = id): any => ({id, participantId, name: id, status, category});
const departure: any = {id: 'd', startsAt, availability: [], crews: []};

test('a card held over a crew says what the pilot brings', () => {
  const first = reg('a', 'h1,h2,h3');
  assert.equal(gainText(event, departure, [], first), 'Premier pilote');
  assert.equal(gainText(event, departure, [first], reg('b', 'h4,h5,h6')), 'Toute la course couverte');
  assert.equal(gainText(event, departure, [first], reg('b', 'h4')), 'Couvre 18h–19h');
  assert.equal(gainText(event, departure, [first], reg('b', 'h1')), 'Reste vide 18h–21h30');
  assert.equal(gainText(event, departure, [reg('c', 'whole')], first), 'Pilote en plus');
});

test('the bar shows the hours he adds, and those still empty', () => {
  const classes = (html: string) => [...html.matchAll(/<i class="([^"]*)"/g)].map(found => found[1]);
  assert.deepEqual(classes(crewBar(event, departure, [reg('a', 'h1,h2')])), ['on', 'on', 'hole', 'hole', 'hole', 'hole']);
  assert.deepEqual(classes(crewBar(event, departure, [reg('a', 'h1,h2')], reg('b', 'h2,h3'))), [
    'on',
    'on',
    'gain',
    'hole',
    'hole',
    'hole'
  ]);
});

test('a pilot goes only to a crew of one of his categories, that the organiser may change', () => {
  const both = [reg('1', 'whole', 'GT3', 'p'), reg('2', 'whole', 'Hypercar', 'p')],
    crew: any = {id: 'c', category: 'GT3', canManage: true, registrationIds: ['3']};
  const start: any = {
    event,
    departure: {...departure, availability: [...both, reg('3', 'whole', 'GT3', 'q')], crews: [crew]},
    crews: [crew],
    requests: [],
    alone: [{main: both[0], regs: both}]
  };
  assert.equal(isTarget(start, crew, both), true);
  assert.equal(isTarget(start, crew, [both[1]]), false);
  assert.equal(isTarget(start, {...crew, canManage: false}, both), false);
  assert.equal(isTarget({...start, event: {...event, officialScheduleStatus: 'suspended'}}, crew, both), false);
  // Every category of a pilot to place; only the one of his crew once he is in.
  assert.deepEqual(pilotRegs(start, 'p'), both);
  assert.equal(crewOf(start, 'q'), crew);
  assert.deepEqual(
    pilotRegs(start, 'q').map(item => item.id),
    ['3']
  );
});

test('a pilot of a request is not counted twice', () => {
  const alone = ['a', 'b'].map(id => ({main: reg(id, 'whole'), regs: [reg(id, 'whole')]}));
  const start: any = {event, departure, crews: [], alone, requests: [{id: 'r', registrationIds: ['a']}]};
  assert.deepEqual(
    pilotsToPlace(start).map((pilot: any) => pilot.main.id),
    ['b']
  );
});
