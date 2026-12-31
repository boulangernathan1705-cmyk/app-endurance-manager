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
    documentElement: {dataset: {}},
    body: {dataset: {}}
  },
  location: {pathname: '/lmu/', hostname: 'localhost', search: '', hash: '', href: 'http://localhost/lmu/', origin: 'http://localhost'},
  localStorage: {getItem: () => null, setItem() {}, removeItem() {}}
});

const {soloEntryList, soloPasswordBlock, roundPage} = await import('../front/app/solo.ts');

const baseDeparture = (availability: object[]) =>
  ({
    id: 'dep-1',
    date: '2090-10-15',
    time: '21:00',
    startsAt: Date.parse('2090-10-15T19:00:00Z'),
    crews: [],
    availability
  }) as any;

test('D5: multiclass solo events show compact category counts only when >= 2 categories and >= 1 confirmed pilot', () => {
  const multi = {
    id: 'ev-1',
    format: 'solo',
    sim: 'lmu',
    categories: ['Hypercar', 'LMP2 WEC', 'GT3'],
    rounds: [{circuit: 'le-mans', categories: ['Hypercar', 'LMP2 WEC', 'GT3']}]
  } as any;
  const entries = [
    {id: 'r1', name: 'Alex', status: 'whole', category: 'Hypercar'},
    {id: 'r2', name: 'Camille', status: 'whole', category: 'Hypercar'},
    {id: 'r3', name: 'Léa', status: 'whole', category: 'LMP2 WEC'},
    {id: 'r4', name: 'Tom', status: 'whole', category: 'GT3'},
    {id: 'r5', name: 'Wait', status: 'whole', category: 'GT3', waitlistPosition: 1}
  ] as any;
  const html = soloEntryList(multi, baseDeparture(entries), entries, {capacity: 40});
  assert.match(html, /class="solo-category-counts"/);
  assert.match(html, /title="Hypercar : 2"/);
  assert.match(html, /title="LMP2 WEC : 1"/);
  assert.match(html, /title="GT3 : 1"/);
  // Empty multiclass event hides category pills.
  const emptyHtml = soloEntryList(multi, baseDeparture([]), [], {capacity: 40});
  assert.doesNotMatch(emptyHtml, /solo-category-counts/);
  // Single-class event never renders category pills.
  const mono = {
    id: 'ev-2',
    format: 'solo',
    sim: 'lmu',
    categories: ['GT3'],
    rounds: [{circuit: 'spa', categories: ['GT3']}]
  } as any;
  const monoEntries = [{id: 'r1', name: 'Tom', status: 'whole', category: 'GT3'}] as any;
  assert.doesNotMatch(soloEntryList(mono, baseDeparture(monoEntries), monoEntries, {capacity: 40}), /solo-category-counts/);
});

test('D7: soloPasswordBlock hides separate box on roundPage events while keeping Gridfest MP Discord and non-entrant secrecy', () => {
  const entered = [{id: 'r1', mine: true, name: 'Nathan', status: 'whole'}];
  const standard = {
    id: 'ev-std',
    format: 'solo',
    sim: 'lmu',
    details: {type: 'SAFE', password: 'secret-password'},
    rounds: [{circuit: 'le-mans', durationMinutes: 60}],
    departures: [baseDeparture(entered)]
  } as any;
  assert.equal(roundPage(standard), true);
  assert.equal(soloPasswordBlock(standard), '');

  const grindfest = {
    id: 'ev-gf',
    format: 'solo',
    sim: 'lmu',
    details: {type: 'Gridfest', password: 'hidden-gf-password'},
    rounds: [{circuit: 'spa', durationMinutes: 60}],
    departures: [baseDeparture(entered)]
  } as any;
  assert.equal(roundPage(grindfest), false);
  const gfHtml = soloPasswordBlock(grindfest);
  assert.match(gfHtml, /Par MP Discord/);
  assert.doesNotMatch(gfHtml, /hidden-gf-password/);

  const grindfestOut = {...grindfest, departures: [baseDeparture([])]} as any;
  assert.equal(soloPasswordBlock(grindfestOut), '');
});

test('A skipped round cannot grant a password to a waiting pilot. A confirmed round can.', async () => {
  const {canSeePassword, soloCounts, roundPilots} = await import('../front/app/solo.ts');
  const check = (fields: object, expected: boolean) => {
    const departure = baseDeparture([{mine: true, status: 'whole', ...fields}]);
    const event = {rounds: [{}, {}], departures: [departure]} as any;
    assert.equal(canSeePassword(event), expected);
    assert.equal(soloCounts(event, departure).confirmed, Number(expected));
    assert.equal(
      [0, 1].some(index => roundPilots(event, index, departure) > 0),
      expected
    );
  };
  check({waitlistPosition: 1}, false);
  check({roundWaitlist: [2, 1]}, false);
  check({roundWaitlist: [null, 1], roundChoices: [{skip: true}, {}]}, false);
  check({roundWaitlist: [null, 1]}, true);
  check({status: 'unavailable'}, false);
  assert.equal(canSeePassword({departures: [baseDeparture([{mine: false, status: 'whole'}])]} as any), false);
});
