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
const {startCrews} = await import('../front/app/planning.ts');
const {crewWindow, pilotWindow} = await import('../front/app/start-window.ts');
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

test('pilots without a crew: one line each with his categories and a clock, his cars in his window', () => {
  const kevin = [
      reg('1', 'Kevin', 'Hypercar', 'whole', {carAny: false, cars: ['Ferrari 499P']}),
      reg('2', 'Kevin', 'GT3', 'whole', {carAny: false, cars: ['Ferrari 296 LMGT3']}),
      reg('3', 'Kevin', 'LMP2 ELMS')
    ],
    departure = start([...kevin, reg('4', 'Zoé', 'GT3', 'h1,h2', {mine: true, canEdit: true})]),
    html = startCrews(event, departure);
  assert.equal(html.match(/<button type="button" class="planning-pilot planning-free-pilot"/g)!.length, 2);
  assert.equal(html.match(/category-logo/g)!.length, 4);
  assert.equal(html.match(/class="pilot-clock" data-tip="Absent 17h–21h30"/g)!.length, 1);
  // The cars he would like: on hover only.
  assert.match(html, /class="pilot-wish" data-tip="Hypercar · Ferrari 499P"/);
  assert.doesNotMatch(html, /pilot-cars|planning-ask|planning-new-crew/);
  const card = pilotWindow(event, departure, kevin);
  assert.match(card, /data-tip="Hypercar · Ferrari 499P">.*?<span class="pilot-cars-list">499P<\/span>/);
  assert.match(card, />296</);
  assert.doesNotMatch(card, /edit-registration|car-brand|Peu importe/, 'no button on the entries the viewer cannot change');
  assert.match(pilotWindow(event, departure, [departure.availability[3]]), /Toi<.*Absent 17h–21h30.*data-action="edit-registration"/s);
  // LMP2: a single car, its logo alone, even on an old entry that names the car.
  const lmp2 = pilotWindow(event, departure, [reg('5', 'Kevin', 'LMP2 ELMS', 'whole', {carAny: false, cars: ['Oreca 07 ELMS']})]);
  assert.equal(lmp2.match(/class="pilot-cars-category"/g)!.length, 1);
  assert.doesNotMatch(lmp2, /pilot-cars-list|Oreca/);
});

test('a crew: a clock on its card, the hours in its window, « Inscrit dans LMU » once validated, never open or closed', () => {
  state.user = {id: '100000000000000001', name: 'Max'} as any;
  const availability = [reg('1', 'A', 'GT3', 'h1,h2,h3', {addedByName: 'Max'}), reg('2', 'B', 'GT3', 'h1,h2,h3')];
  const crew = (gameEntered, extra = {}): any => ({
    id: 'c',
    name: 'Apex',
    category: 'GT3',
    car: 'BMW M4 LMGT3',
    gameEntered,
    canConfirmEntry: true,
    version: 1,
    canManage: true,
    registrationIds: ['1', '2'],
    ...extra
  });
  const card = startCrews(event, start(availability, [crew(false)] as any)),
    show = item => crewWindow(event, start(availability, [item] as any), item),
    before = show(crew(false)),
    after = show(crew(true));
  assert.match(card, /Personne 18h–21h30/);
  assert.equal(card.match(/pilot-clock/g)!.length, 2);
  assert.match(card, /data-action="start-window" data-departure="d" data-id="c"/);
  assert.match(before, /Absent 18h–21h30.*Personne 18h–21h30/s);
  assert.match(before, /data-action="edit-crew"/);
  for (const [html, text] of [
    [before, 'Inscrire dans LMU'],
    [after, '✓ Inscrit']
  ]) {
    assert.equal(html.match(/data-action="crew-entered"/g)?.length, 1);
    assert.match(html, /start-window-head.*crew-readiness.*data-action="crew-entered"/s);
    assert.ok(html.includes('>' + text + '</button>'));
    assert.doesNotMatch(html, /Marquer «|Retirer «|crew-entered-text/);
  }
  const owner = show(crew(true, {canConfirmEntry: false, ownedByMe: true}));
  assert.match(owner, /edit-crew/);
  assert.match(owner, /✓ Inscrit dans LMU/);
  assert.doesNotMatch(owner, /data-action="crew-entered"|role="checkbox"/);
  assert.doesNotMatch(show(crew(false, {canManage: false})), /edit-crew|delete-crew|crew-entered"/);
  assert.doesNotMatch(card + before + after, /Ouvert|Fermé|crews-bar/);
});

test('« Rejoindre » is on a card only when the viewer can join it; a visitor finds it in the window (Nathan 2026-12-23)', () => {
  state.user = {id: '100000000000000001', name: 'Max'} as any;
  const crew = (id, category): any => ({id, name: id, category, version: 1, registrationIds: []}),
    crews: any = [crew('gt', 'GT3'), crew('hyper', 'Hypercar')],
    mine = reg('1', 'Max', 'GT3', 'whole', {mine: true, canEdit: true});
  const joins = (html: string) => html.match(/data-action="join-crew"/g)?.length || 0;
  assert.equal(joins(startCrews(event, start([mine], crews))), 1);
  assert.equal(joins(startCrews(event, start([], crews))), 0);
  assert.equal(joins(crewWindow(event, start([], crews), crews[0])), 1);
  // Already in a crew: nowhere.
  const placed: any = [{...crews[0], registrationIds: ['1']}, crews[1]];
  assert.equal(joins(startCrews(event, start([mine], placed))), 0);
  assert.equal(joins(crewWindow(event, start([mine], placed), placed[0])), 0);
});

test('« + Créer un équipage » is a card for those who can, « Demander un équipage » a link in « Sans équipage »', () => {
  const departure = start([reg('1', 'Max', 'GT3')]);
  const builder = startCrews(event, departure, {kind: 'builder', label: 'Créer un équipage', attrs: 'data-crew-builder-open'}),
    request = startCrews(event, departure, {kind: 'request', label: 'Demander un équipage', attrs: 'data-action="crew-request"'});
  assert.match(builder, /<button type="button" class="planning-row planning-new-crew" data-crew-builder-open>\+ Créer un équipage</);
  assert.match(request, /Sans équipage · 1<.*planning-ask" data-action="crew-request">Demander un équipage</s);
  assert.doesNotMatch(request, /planning-new-crew/);
});

test('a finished start is folded, its arrow shows its crews', async () => {
  const {renderPlanning, planningDays} = await import('../front/app/planning.ts');
  const past = Date.now() - 48 * 36e5,
    day = new Date(past).toISOString().slice(0, 10),
    race: any = {...event, departures: [{...start([reg('1', 'Max', 'GT3')]), startsAt: past, date: day}]};
  const draw = () => renderPlanning(race, planningDays(race), () => '');
  state.openDepartures.clear();
  assert.match(draw(), /data-action="start-fold"[^>]*aria-expanded="false"/);
  assert.doesNotMatch(draw(), /planning-crews/);
  state.openDepartures.add('d');
  assert.match(draw(), /aria-expanded="true".*planning-crews/s);
  state.openDepartures.clear();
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

test('a start shows its pilots with their Discord photo and colour, as on their cards', async () => {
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
  // Several categories: still one line.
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
  assert.equal(several.match(/planning-free-pilot"/g)?.length, 2);
  assert.match(several, /Sans équipage · 2</);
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
      .match(/data-crew-line.*?(?=<div class="planning-row|$)/s)![0]
      .match(/community-tag/g)?.length,
    1
  );
  // The crew's car.
  const crewed = renderPlanning(
    {...race, departures: [{...race.departures[0], crews: [{...race.departures[0].crews[0], car: 'BMW M4 LMGT3'}]}]} as any,
    planningDays({...race, departures: [{...race.departures[0], crews: [{...race.departures[0].crews[0], car: 'BMW M4 LMGT3'}]}]} as any),
    () => ''
  );
  assert.match(crewed, /crew-car" data-tip="BMW M4 LMGT3">.*bmw.*M4/i);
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

test('pilotWindow shows remove action for editable entries only (Nathan 2026-12-24)', () => {
  state.user = {id: '100000000000000001', name: 'Max'} as any;
  const otherEditable = reg('1', 'Jules', 'GT3', 'whole', {canEdit: true});
  const ownEditable = reg('2', 'Max', 'GT3', 'whole', {mine: true, canEdit: true});
  const readonly = reg('3', 'Léa', 'GT3', 'whole', {canEdit: false});
  const dep = start([otherEditable, ownEditable, readonly]);
  assert.match(pilotWindow(event, dep, [otherEditable]), /data-action="delete-registration"[^>]*>Supprimer l’inscription</);
  assert.match(pilotWindow(event, dep, [ownEditable]), /data-action="delete-registration"[^>]*>Me désinscrire</);
  assert.doesNotMatch(pilotWindow(event, dep, [readonly]), /data-action="delete-registration"/);
});

test('crewWindow shows a read-only entry status to pilots before start, including LMP2 auto car (Nathan 2026-12-24)', () => {
  state.user = {id: '100000000000000001', name: 'Max'} as any;
  const full = reg('1', 'Max', 'GT3', 'whole', {mine: true});
  const partial = reg('2', 'Tom', 'GT3', 'h1,h2');
  const crewReady: any = {
    id: 'c1',
    name: 'Apex',
    category: 'GT3',
    car: 'BMW M4 LMGT3',
    gameEntered: true,
    version: 1,
    registrationIds: ['1']
  };
  const crewMissing: any = {id: 'c2', name: 'Dune', category: 'GT3', car: '', gameEntered: false, version: 1, registrationIds: ['2']};
  const crewLmp2: any = {id: 'c3', name: 'Nova', category: 'LMP2 ELMS', car: '', gameEntered: false, version: 1, registrationIds: []};
  const htmlReady = crewWindow(event, start([full], [crewReady]), crewReady);
  assert.match(htmlReady, /crew-check is-ok">✓ Voiture<.*crew-check is-ok">✓ Couverture<.*✓ Inscrit dans LMU</s);
  const htmlMissing = crewWindow(event, start([partial], [crewMissing]), crewMissing);
  assert.match(htmlMissing, /crew-check is-warn">○ Voiture<.*crew-check is-warn">○ Couverture<.*Inscription LMU en attente</s);
  const htmlLmp2 = crewWindow(event, start([], [crewLmp2]), crewLmp2);
  assert.match(htmlLmp2, /crew-check is-ok">✓ Voiture</);
});

test('without a crew, the viewer is first and marked « Toi »; the others keep their order (Nathan 2026-12-24)', () => {
  const others = [reg('1', 'Alix', 'Hypercar'), reg('2', 'Bob', 'GT3'), reg('3', 'Chloé', 'GT3')];
  const names = (html: string) => [...html.matchAll(/planning-free-pilot[^>]*data-id="(\w+)"/g)].map(match => match[1]);
  const mine = reg('4', 'Zoé', 'GT3', 'whole', {mine: true, canEdit: true});
  assert.deepEqual(names(startCrews(event, start(others))), ['1', '2', '3']);
  const html = startCrews(event, start([...others, mine]));
  assert.deepEqual(names(html), ['4', '1', '2', '3']);
  assert.equal(html.match(/>Toi</g)!.length, 1);
  assert.doesNotMatch(startCrews(event, start(others)), />Toi</);
  // A solo event has no crews: its list does not change.
  assert.doesNotMatch(startCrews({...event, format: 'solo'}, start([...others, mine])), />Toi</);
});

test('a crew marked À revérifier shows its tag below the name, never inside crew-facts (D1)', () => {
  const crewReview: any = {
    id: 'c-review',
    name: 'Apex Racing #7',
    category: 'Hypercar',
    car: 'Alpine A424',
    gameEntered: false,
    gameReview: true,
    version: 1,
    registrationIds: ['1']
  };
  const html = startCrews(event, start([reg('1', 'Max', 'Hypercar', 'whole', {mine: true})], [crewReview]));
  assert.match(html, /planning-tag crew-check is-warn">À revérifier<\/span>/);
  const facts = html.match(/<span class="crew-facts">([\s\S]*?)<\/span>/)?.[1] || '';
  assert.doesNotMatch(facts, /À revérifier/);
});
