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
const {gainText, crewBar, crewCard, crewDiscordSummary, pilotsToPlace, isTarget, pilotRegs, crewOf} =
  await import('../front/app/crews-page.ts');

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
  assert.match(onePilot, /1 pilote/);
  assert.doesNotMatch(onePilot, /crews-enter-btn|crew-check-btn|Marquer «/);
  assert.equal(onePilot.match(/data-crews-do="entered"/g)?.length, 1);
  assert.doesNotMatch(make(false, []), /data-crews-do="entered"/);
  assert.match(make(true, []), /aria-checked="true"/);
  const twoPilotsHole = make(false, ['1', '2']);
  assert.match(twoPilotsHole, /<\/details><\/div>\s*<button[^>]*aria-checked="false"[^>]*data-crews-do="entered"/);
  assert.equal(twoPilotsHole.match(/data-crews-do="entered"/g)?.length, 1);
  assert.match(twoPilotsHole, /Inscrit dans LMU/);
  assert.doesNotMatch(make(false, ['1', '2'], 'lmu', false), /data-crews-do="entered"|role="checkbox"/);
  assert.match(make(false, ['1', '2'], 'lmu', true, true), /À revérifier/);
  const entered = make(true, ['1', '2'], 'iracing');
  assert.match(entered, /aria-checked="true"/);
  assert.match(entered, /Inscrit dans iRacing/);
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

test('crewsToRegister and drawerMarkup support LMU names, Discord fallback, and iRacing labels (D8)', async () => {
  const {crewsToRegister} = await import('../front/app/crews-page.ts');
  const {drawerMarkup} = await import('../front/app/crews-register-drawer.ts');
  const p1 = {...reg('1', 'whole'), name: 'Camille', lmuName: 'Cam_Laurent#42'};
  const p2 = {...reg('2', 'whole'), name: 'Yann'};
  const readyCrew: any = {
    id: 'c1',
    name: 'Team Dune #92',
    category: 'GT3',
    car: 'BMW M4 LMGT3',
    gameEntered: false,
    canManage: true,
    canConfirmEntry: true,
    registrationIds: ['1', '2']
  };
  const alreadyEntered: any = {...readyCrew, id: 'c2', gameEntered: true};
  const soloCrew: any = {...readyCrew, id: 'c3', registrationIds: ['1']};
  const notManaged: any = {...readyCrew, id: 'c4', canConfirmEntry: false, ownedByMe: true};
  const dep: any = {...departure, availability: [p1, p2], crews: [readyCrew, alreadyEntered, soloCrew, notManaged]};
  const startLmu: any = {
    event: {...event, name: '6h de Spa', circuit: 'spa'},
    game: 'lmu',
    departure: dep,
    startsAt,
    crews: dep.crews,
    alone: [],
    requests: []
  };

  assert.deepEqual(
    crewsToRegister(startLmu).map(crew => crew.id),
    ['c1']
  );
  assert.deepEqual(crewsToRegister({...startLmu, event: {...event, officialScheduleStatus: 'suspended'}}), []);

  const multi = drawerMarkup(startLmu, readyCrew, 3);
  assert.match(multi, /Le Mans Ultimate/);
  assert.match(multi, /3 équipages à traiter/);
  assert.match(multi, /data-drawer-copy="Team Dune #92"/);
  assert.match(multi, /data-drawer-copy="Cam_Laurent#42"/);
  assert.match(multi, /Copier LMU/);
  assert.match(multi, /data-drawer-copy="Yann"/);
  assert.match(multi, /Nom LMU à vérifier/);
  assert.match(multi, /Passer/);
  assert.match(multi, /crews-drawer-head.*?role="checkbox"[^>]*data-drawer-done.*?crews-drawer-meta/s);
  assert.equal(multi.match(/data-drawer-done/g)?.length, 1);
  assert.doesNotMatch(drawerMarkup(startLmu, notManaged, 1), /data-drawer-done/);

  const singleIracing = drawerMarkup({...startLmu, game: 'iracing'}, readyCrew, 1);
  assert.match(singleIracing, /iRacing/);
  assert.doesNotMatch(singleIracing, /LMU/);
  assert.match(singleIracing, /1 équipage à traiter/);
});
