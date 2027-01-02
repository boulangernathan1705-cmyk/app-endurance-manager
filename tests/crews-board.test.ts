import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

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
const {entryPending, clearUnknownEntries} = await import('../front/app/crew-entry.ts');
const {
  gainText,
  crewBar,
  crewCard,
  crewDiscordSummary,
  pilotsToPlace,
  isTarget,
  pilotRegs,
  crewOf,
  raceStartDate,
  emptyPoolText,
  requestAvailable
} = await import('../front/app/crews-page.ts');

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

test('only organisers have one game entry control, immediately below the crew name', () => {
  const p1 = reg('1', 'h1,h2'),
    p2 = reg('2', 'h1,h2');
  const make = (gameEntered: boolean, registrationIds: string[], game = 'lmu', canConfirmEntry = true, gameReview = false) => {
    const crew: any = {
      id: 'c1',
      name: 'Team Dune',
      category: 'GT3',
      car: 'BMW M4 LMGT3',
      gameEntered,
      canConfirmEntry,
      gameReview,
      canManage: true,
      registrationIds
    };
    const dep: any = {...departure, availability: [p1, p2], crews: [crew]};
    return crewCard({event, game, departure: dep, crews: [crew], alone: [], requests: []} as any, crew, '');
  };
  const onePilot = make(false, ['1']);
  assert.match(onePilot, />Inscrire dans LMU</);
  assert.doesNotMatch(onePilot, /crews-enter-btn|crew-check-btn|Marquer «/);
  assert.equal(onePilot.match(/data-crews-do="entered"/g)?.length, 1);
  assert.doesNotMatch(make(false, []), /data-crews-do="entered"/);
  assert.match(make(true, []), /✓ Inscrit</);
  const twoPilotsHole = make(false, ['1', '2']);
  assert.match(twoPilotsHole, /crews-title.*data-crews-do="entered"[^>]*>Inscrire dans LMU<\/button><\/div><details/s);
  assert.equal(twoPilotsHole.match(/data-crews-do="entered"/g)?.length, 1);
  assert.match(twoPilotsHole, /data-crews-do="copy-lmu"/);
  assert.doesNotMatch(make(false, ['1', '2'], 'lmu', false), /data-crews-do="(?:entered|copy-lmu)"/);
  assert.match(make(false, ['1', '2'], 'lmu', true, true), />Vérifier dans LMU</);
  const entered = make(true, ['1', '2'], 'iracing');
  assert.match(entered, />✓ Inscrit</);
  assert.doesNotMatch(entered, /LMU/);
  assert.match(make(false, ['1', '2'], 'iracing'), />Inscrire dans iRacing</);
  assert.equal(entered.match(/data-crews-do="entered"/g)?.length, 1);
  assert.match(entered, /data-crews-do="copy-discord"/);
});

test('crewDiscordSummary formats crew details, Discord names only, and link for Discord (D6)', () => {
  const race = {...event, name: '6h de Spa'};
  const p1 = {...reg('1', 'whole'), name: 'Camille', lmuName: 'Cam_Laurent#42'};
  const p2 = {...reg('2', 'whole'), name: 'Nico', lmuName: 'Nico'};
  const p3 = {...reg('3', 'whole'), name: 'Sara'};
  const crew: any = {
    id: 'c1',
    name: 'Team Dune #92',
    category: 'GT3',
    car: 'BMW M4 LMGT3',
    canManage: true,
    registrationIds: ['1', '2', '3']
  };
  const dep: any = {...departure, availability: [p1, p2, p3], crews: [crew]};
  const lmu = crewDiscordSummary(
    {event: race, game: 'lmu', departure: dep, startsAt, crews: [crew], alone: [], requests: []} as any,
    crew,
    'https://endurance-manager.app'
  );
  assert.match(lmu, /\*\*Team Dune #92\*\* · GT3/);
  assert.match(lmu, /6h de Spa/);
  assert.match(lmu, /BMW M4 LMGT3/);
  assert.match(lmu, /Camille, Nico, Sara/);
  assert.doesNotMatch(lmu, /Cam_Laurent|LMU :/);
  assert.match(lmu, /https:\/\/endurance-manager\.app\/lmu\/#event=e/);

  const iracing = crewDiscordSummary(
    {event: race, game: 'iracing', departure: dep, startsAt, crews: [{...crew, car: ''}], alone: [], requests: []} as any,
    {...crew, car: ''},
    'https://endurance-manager.app'
  );
  assert.match(iracing, /Voiture à choisir/);
  assert.doesNotMatch(iracing, /LMU :/);
  assert.match(iracing, /https:\/\/endurance-manager\.app\/iracing\/#event=e/);
});

test('D1 D2 D6 D7: correct context and independent coverage', () => {
  const first: any = {startsAt, departure: {...departure, startsAt}, event, alone: [], crews: [], requests: []};
  assert.match(raceStartDate([first]), /15h/);
  assert.doesNotMatch(raceStartDate([first, first]), /15h/);
  assert.doesNotMatch(raceStartDate([{...first, departure: {...first.departure, hideClock: true}}]), /15h/);
  assert.equal(raceStartDate([{...first, departure: {...first.departure, tbd: true}}]), 'Date à confirmer');
  assert.equal(emptyPoolText(first), 'Aucun inscrit');
  assert.match(emptyPoolText({...first, requests: [{}]}), /Une demande à traiter/);
  const alice = reg('a', 'whole'),
    bob = reg('b', 'whole');
  const crew: any = {id: 'a', name: 'Crew', category: 'GT3', car: '', canManage: true, canConfirmEntry: true, registrationIds: ['a']};
  const populated = {
    ...first,
    game: 'lmu',
    departure: {...departure, availability: [alice, bob], crews: [crew]},
    crews: [crew],
    alone: [{main: bob, regs: [bob]}]
  };
  assert.equal(emptyPoolText(populated), 'Tout le monde a un équipage');
  assert.deepEqual(
    requestAvailable(populated, {registrationIds: ['a', 'b'], category: 'GT3'}).map(reg => reg.id),
    ['b']
  );
  const html = crewCard(populated, crew, '');
  assert.match(html, /Choisir la voiture/);
  assert.match(html, /Horaires couverts/);
  entryPending.set(crew.id, 'saving');
  try {
    assert.match(crewCard(populated, crew, ''), /aria-busy="true" disabled>Enregistrement…/);
    assert.doesNotMatch(crewCard(populated, crew, ''), /data-crews-do="entered"/);
  } finally {
    entryPending.delete(crew.id);
  }
  entryPending.set(crew.id, 'unknown');
  try {
    assert.match(crewCard(populated, crew, ''), /disabled>À actualiser</);
    clearUnknownEntries();
    assert.equal(entryPending.has(crew.id), false);
  } finally {
    entryPending.delete(crew.id);
  }
  const actionsSource = readFileSync(new URL('../front/app/actions.ts', import.meta.url), 'utf8');
  assert.match(actionsSource, /entryPending\.has\(crew\.id\)/);
  assert.match(actionsSource, /entryPending\.set\(crew\.id, 'saving'\)/);
  assert.match(actionsSource, /entryPending\.set\(crew\.id, 'unknown'\)/);
});
