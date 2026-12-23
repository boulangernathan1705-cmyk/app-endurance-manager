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
const {absenceText, pilotAbsence, uncoveredText} = await import('../front/app/crews-page.ts');
const {renderPilots, filterFreePilots} = await import('../front/app/crews.ts');
const {pilotName} = await import('../front/app/pilot-card.ts');
const {state} = await import('../front/app/core.ts');

const startsAt = Date.parse('2090-12-02T14:00:00Z');
const event: any = {
  id: 'e',
  name: '6h de Spa',
  circuit: 'spa',
  format: 'endurance',
  durationMinutes: 360,
  durationHours: 6,
  categories: ['Hypercar', 'LMP2 ELMS', 'GT3'],
  departures: []
};
const reg = (id, name, category, status = 'whole', extra = {}): any => ({
  id,
  name,
  participantId: name,
  category,
  status,
  cars: [],
  carAny: true,
  version: 1,
  ...extra
});
const start = (availability, crews = []): any => ({id: 'd', startsAt, time: '15:00', availability, crews});

test('only the hours away are written, up to the real finish; nothing for a pilot there all along', () => {
  const departure = start([]);
  assert.equal(absenceText(event, departure, reg('1', 'A', 'GT3')), '');
  assert.equal(absenceText(event, departure, reg('1', 'A', 'GT3', 'h1,h2,h3,h4,h5,h6')), '');
  assert.equal(absenceText(event, departure, reg('1', 'A', 'GT3', 'h1,h2,h5,h6')), 'Absent 17h–19h');
  assert.equal(absenceText(event, departure, reg('1', 'A', 'GT3', 'h1,h2,h3')), 'Absent 18h–21h30');
  // There in the middle only: one present range reads better than two absences.
  assert.equal(absenceText(event, departure, reg('1', 'A', 'GT3', 'h3,h4')), 'Présent 17h–19h');
  assert.equal(
    pilotAbsence(event, departure, [reg('1', 'A', 'GT3', 'h1,h2,h3'), reg('2', 'A', 'Hypercar', 'h1,h2,h3')]),
    'Absent 18h–21h30'
  );
  assert.equal(pilotAbsence(event, departure, [reg('1', 'A', 'GT3', 'h1,h2,h3'), reg('2', 'A', 'Hypercar')]), 'GT3 : Absent 18h–21h30');
});

test('a race over several days names the day of each absence', () => {
  const long = {...event, durationMinutes: 1440, durationHours: 24},
    hours = Array.from({length: 24}, (_, i) => i + 1)
      .filter(i => i < 13 || i > 18)
      .map(i => `h${i}`)
      .join(',');
  assert.match(absenceText(long, start([]), reg('1', 'A', 'GT3', hours)), /^Absent \S+ 3h–9h$/);
});

test('a crew says the hours nobody drives, nothing when the race is covered', () => {
  const departure = start([]);
  assert.equal(uncoveredText(event, departure, [reg('1', 'A', 'GT3', 'h1,h2,h3'), reg('2', 'B', 'GT3', 'h5,h6')]), 'Personne 18h–19h');
  assert.equal(uncoveredText(event, departure, [reg('1', 'A', 'GT3', 'h1,h2,h3'), reg('2', 'B', 'GT3', 'h4,h5,h6')]), '');
});

test('free pilots: one card per pilot with every category, the viewer first, no bar of hours', () => {
  const html = renderPilots(
    event,
    start([
      reg('1', 'Kevin', 'Hypercar', 'whole', {carAny: false, cars: ['Ferrari 499P']}),
      reg('2', 'Kevin', 'GT3', 'whole', {carAny: false, cars: ['Ferrari 296 LMGT3']}),
      reg('3', 'Kevin', 'LMP2 ELMS'),
      reg('4', 'Zoé', 'GT3', 'h1,h2', {mine: true, canEdit: true})
    ])
  );
  assert.equal(html.match(/<article class="free-pilot/g)!.length, 2);
  assert.ok(html.indexOf('Zoé') < html.indexOf('Kevin'));
  // The cars are a detail: one small line under the name, no brand logo, nothing when any car suits him.
  assert.equal(html.match(/<div class="pilot-cars">/g)!.length, 2);
  assert.equal(html.match(/class="pilot-cars-category"/g)!.length, 4);
  assert.match(html, /data-tip="Hypercar · Ferrari 499P">.*?<span class="pilot-cars-list">499P<\/span>/);
  assert.match(html, />296</);
  assert.equal(html.match(/pilot-cars-list/g)!.length, 2);
  assert.doesNotMatch(html, /car-brand|Peu importe/);
  assert.match(html, /Cherchent un équipage <strong>2</);
  assert.doesNotMatch(html, /crews-bar|free-pilots-filter/);
  assert.equal(html.match(/free-pilot-menu"/g)!.length, 1, 'no menu on the entries the viewer cannot change');
});

test('free pilots: a category with a single car (LMP2) shows its logo alone, even on an old entry that names the car', () => {
  const html = renderPilots(event, start([reg('1', 'Kevin', 'LMP2 ELMS', 'whole', {carAny: false, cars: ['Oreca 07 ELMS']})]));
  assert.equal(html.match(/class="pilot-cars-category"/g)!.length, 1);
  assert.doesNotMatch(html, /pilot-cars-list|Oreca/);
});

test('from 12 free pilots a category filter appears, a pilot in two categories is in both', () => {
  const many = Array.from({length: 12}, (_, i) => reg(`r${i}`, `Pilote ${i}`, i < 6 ? 'GT3' : 'Hypercar')),
    departure = start([...many, reg('x', 'Pilote 0', 'Hypercar')]);
  const all = renderPilots(event, departure);
  assert.match(all, /data-value="" [^>]*aria-pressed="true">Toutes <small>12<\/small>/);
  assert.match(all, /data-value="Hypercar"[^>]*>Hypercar <small>7<\/small>/);
  filterFreePilots('d', 'GT3');
  assert.equal(renderPilots(event, departure).match(/<article class="free-pilot/g)!.length, 6);
  filterFreePilots('d', '');
});

test('a crew: absences beside the names, « Inscrit dans LMU » once validated, never open or closed', () => {
  state.user = {id: '100000000000000001', name: 'Max'} as any;
  const availability = [reg('1', 'A', 'GT3', 'h1,h2,h3', {addedByName: 'Max'}), reg('2', 'B', 'GT3', 'h1,h2,h3')];
  const crew = (gameEntered): any => ({
    id: 'c',
    name: 'Apex',
    category: 'GT3',
    car: 'BMW M4 LMGT3',
    gameEntered,
    version: 1,
    canManage: true,
    registrationIds: ['1', '2']
  });
  const before = renderPilots(event, start(availability, [crew(false)] as any)),
    after = renderPilots(event, start(availability, [crew(true)] as any));
  assert.match(before, /Personne 18h–21h30/);
  assert.match(before, /data-action="join-crew"/);
  assert.match(before, /Marquer « Inscrit dans LMU »/);
  assert.match(after, /✓<span class="crew-entered-text"> Inscrit dans LMU</);
  assert.doesNotMatch(after, /data-action="join-crew"/);
  assert.match(after, /Retirer « Inscrit dans LMU »/);
  assert.doesNotMatch(before + after, /Ouvert|Fermé|crews-bar/);
});

test('a pilot shows his Discord photo and role colour, else his initials', () => {
  const photo = `https://cdn.discordapp.com/avatars/100000000000000009/${'a'.repeat(32)}.png?size=128`;
  const html = pilotName(reg('1', 'Alex Moreau', 'GT3', 'whole', {avatarUrl: photo, roleColor: '#ff8800'}));
  assert.ok(html.includes(photo));
  assert.match(html, /style="color:#/);
  assert.match(html, />AM</);
  assert.doesNotMatch(pilotName(reg('1', 'Alex', 'GT3', 'whole', {avatarUrl: 'https://evil.example/a.png'})), /<img/);
});

test('a pilot’s entry: several categories, present unless he says otherwise', async () => {
  const {prepareEntries, toggleEntryCategory, toggleEntryCar} = await import('../front/app/registration.ts');
  const event: any = {categories: ['Hypercar', 'GT3']},
    departure: any = {id: 'd', availability: [], crews: []};
  const draft: any = prepareEntries(departure, {status: '', category: '', cars: []});
  assert.equal(draft.status, 'whole', 'there all along unless he says otherwise');
  toggleEntryCategory(event, draft, '*');
  assert.deepEqual(draft.categories, ['Hypercar', 'GT3']);
  toggleEntryCategory(event, draft, 'Hypercar');
  assert.deepEqual([draft.categories, draft.category, draft.carAny], [['GT3'], 'GT3', true]);
  toggleEntryCar(draft, 'GT3', 'BMW M4 LMGT3');
  assert.deepEqual([draft.cars, draft.carAny], [['BMW M4 LMGT3'], false]);
  // An existing entry keeps its hours and opens with all its categories; in a crew, the category is locked.
  const regs = [
    {id: 'a', version: 2, participantId: 'p', category: 'GT3', cars: ['BMW M4 LMGT3'], status: 'h1,h2', mine: true},
    {id: 'b', version: 1, participantId: 'p', category: 'Hypercar', carAny: true, comment: 'Nuit', status: 'h1,h2', mine: true}
  ];
  const saved: any = prepareEntries({...departure, availability: regs}, {id: 'a', participantId: 'p', category: 'GT3', status: 'h1,h2'});
  assert.deepEqual([saved.categories, saved.status, saved.comment, saved.locked], [['GT3', 'Hypercar'], 'h1,h2', 'Nuit', false]);
  assert.equal(
    (
      prepareEntries({...departure, availability: [regs[0]], crews: [{registrationIds: ['a']}]} as any, {
        id: 'a',
        participantId: 'p',
        category: 'GT3',
        status: 'whole'
      }) as any
    ).locked,
    true
  );
});

test('a closed start shows its pilots with their Discord photo and colour, as on their cards', async () => {
  const {renderPlanning, planningDays} = await import('../front/app/planning.ts');
  const pilot = reg('r1', 'Nathan', 'GT3', 'whole', {
    avatarUrl: 'https://cdn.discordapp.com/avatars/100000000000000001/' + 'a'.repeat(32) + '.png?size=128',
    roleColor: '#e91e63'
  });
  const race = {
    ...event,
    departures: [
      {...start([pilot, reg('r2', 'Leo', 'GT3')], [{id: 'c', name: 'Apex', category: 'GT3', registrationIds: ['r2']}]), date: '2090-12-02'}
    ]
  };
  const html = renderPlanning(race, planningDays(race), () => '');
  assert.match(html, /data-free-pilots.*cdn\.discordapp\.com\/avatars.*pilot-id-name"[^>]*style="color:#[0-9a-f]{6}"[^>]*>Nathan</s);
  assert.match(html, /data-crew-line.*pilot-id-name"[^>]*>Leo</s);
  // Several categories: one card, with the logos of all of them.
  const both = {
    ...race,
    departures: [
      {
        ...race.departures[0],
        crews: [],
        availability: [reg('r1', 'Nathan', 'Hypercar'), reg('r2', 'Nathan', 'GT3'), reg('r3', 'Leo', 'GT3')]
      }
    ]
  };
  const several = renderPlanning(both, planningDays(both), () => '');
  assert.equal(several.match(/>Nathan</g)?.length, 1);
  assert.equal(several.match(/class="planning-free-pilot"/g)?.length, 2);
  assert.match(several, />Nathan<\/strong><\/span><img[^>]*><img[^>]*GT3[^>]*><\/span>/);
  // Several communities: a crew says its own once, not again before each of its pilots.
  const community = {name: 'Alpha', shortName: 'ALP'};
  const shared = {
    ...race,
    departures: [
      {
        ...race.departures[0],
        crews: [{...race.departures[0].crews[0], community}],
        availability: race.departures[0].availability.map((item: any) => ({...item, community}))
      }
    ],
    mixedCommunities: true
  } as any;
  // A single community shown: its logo says nothing the page does not already say (Nathan 2026-12-23).
  assert.doesNotMatch(
    renderPlanning({...shared, mixedCommunities: false}, planningDays(shared), () => ''),
    /community-tag/
  );
  assert.equal(
    renderPlanning(shared, planningDays(shared), () => '')
      .match(/data-crew-line.*?(?=<span class="planning-row)/s)![0]
      .match(/community-tag/g)?.length,
    1
  );
  // The crew's car, without opening the start.
  const crewed = renderPlanning(
    {...race, departures: [{...race.departures[0], crews: [{...race.departures[0].crews[0], car: 'BMW M4 LMGT3'}]}]} as any,
    planningDays({...race, departures: [{...race.departures[0], crews: [{...race.departures[0].crews[0], car: 'BMW M4 LMGT3'}]}]} as any),
    () => ''
  );
  assert.match(crewed, /crew-car">.*bmw.*M4/i);
});

test('LMP2 only: a single car, so no car to choose (Nathan 2026-12-22)', async () => {
  const {lmp2Car} = await import('../shared/catalog.ts');
  const {carPreferenceChoices} = await import('../front/app/core.ts');
  assert.equal(lmp2Car('LMP2 ELMS'), 'Oreca 07 Gibson ELMS');
  assert.equal(lmp2Car('LMP2 WEC'), 'Oreca 07 Gibson');
  assert.equal(lmp2Car('Innovative'), '', 'another category with one car keeps its choice');
  assert.equal(lmp2Car('GT3'), '');
  assert.equal(carPreferenceChoices('LMP2 ELMS'), '');
  assert.match(carPreferenceChoices('GT3'), /Peu importe/);
});

test('step 1 shows the cars of every category chosen, « Peu importe » first; none in LMP2 (Nathan 2026-12-22)', async () => {
  const {entryCars} = await import('../front/app/registration.ts');
  const html = entryCars(start([]), {categories: ['LMP2 ELMS', 'GT3'], carsBy: {GT3: ['BMW M4 LMGT3']}});
  assert.match(html, /data-category="GT3" data-value="" aria-pressed="false"/);
  assert.match(html, /data-category="GT3" data-value="BMW M4 LMGT3" aria-pressed="true"/);
  assert.match(html, /data-value="Ferrari 296 LMGT3" aria-pressed="false"/);
  assert.doesNotMatch(html, /data-action="entry-car"[^>]*LMP2/);
});
