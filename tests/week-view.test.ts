import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parisDay, weekStart, weekDays, calendarDayItems, calendarDepartureDay, undatedEvents} from '../front/week-days.ts';
import {hasCode, lacksCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const day = text => Date.parse(text + 'T00:00:00Z') / 86400000;

test('the week runs from Monday to Sunday in Paris time, summer time included', () => {
  // Sunday 1 November 2026, 23h30 in Paris (22h30 UTC): still the week of Monday 26 October.
  assert.equal(weekStart(Date.parse('2026-11-01T22:30:00Z')), day('2026-10-26'));
  // Monday 2 November, 0h30 in Paris (23h30 UTC on Sunday): the new week.
  assert.equal(weekStart(Date.parse('2026-11-01T23:30:00Z')), day('2026-11-02'));
  assert.equal(weekStart(Date.parse('2026-11-01T23:30:00Z'), -1), day('2026-10-26'));
  // Sunday 25 October, the night the clocks go back.
  assert.equal(parisDay(Date.parse('2026-10-24T22:30:00Z')), day('2026-10-25'));
});

test("each start of the week is on its day, in time order, with the pilot's own starts marked", () => {
  const monday = day('2026-11-02');
  const spa: any = {
    id: 'spa',
    name: '6h de Spa',
    durationHours: 6,
    durationMinutes: 360,
    departures: [
      {
        id: 'a',
        startsAt: Date.parse('2026-11-07T14:00:00Z'),
        availability: [
          {id: 'r1', mine: true, status: 'whole'},
          {id: 'r2', status: 'whole'}
        ]
      },
      {id: 'b', startsAt: Date.parse('2026-11-07T20:00:00Z'), availability: [{id: 'r3', status: 'unavailable'}]}
    ]
  };
  const next: any = {id: 'next', name: 'Hors semaine', departures: [{id: 'c', startsAt: Date.parse('2026-11-09T19:00:00Z')}]};
  const monza = {id: 'monza', name: 'Monza', durationHours: 1, departures: [{id: 'd', startsAt: Date.parse('2026-11-07T08:00:00Z')}]};
  const days = weekDays([spa, next, monza], monday);
  assert.equal(days.length, 7);
  // A race's starts of the same day share ONE card (Nathan 2026-11-01), the pilot's own start as its start.
  assert.deepEqual(
    days[5].items.map(item => `${item.event.id}:${item.starts.map(start => start.departure.id).join('+')}`),
    ['monza:d', 'spa:a+b']
  );
  assert.equal(days[5].items[1].departure.id, 'a');
  assert.equal(days[5].items[1].mine, true);
  assert.equal(days[5].items[1].pilots, 2);
  assert.equal(days[5].items[1].starts[1].mine, false);
  assert.equal(days[5].items[1].starts[1].pilots, 0);
  // The card ends with its last start: 30 min of practice and qualifying after its 6 h (as everywhere on the site).
  assert.equal(days[5].items[1].endsAt, Date.parse('2026-11-08T02:30:00Z'));
  // Starts on other days stay on their own day.
  const two = {
    id: 'two',
    name: 'Deux jours',
    durationHours: 1,
    departures: [
      {id: 'f', startsAt: Date.parse('2026-11-07T08:00:00Z')},
      {id: 'g', startsAt: Date.parse('2026-11-08T08:00:00Z')}
    ]
  };
  const split = weekDays([two as any], monday);
  assert.equal(split[5].items.length, 1);
  assert.equal(split[6].items.length, 1);
  // A solo event keeps its own length.
  const cup = {
    id: 'cup',
    name: 'Coupe',
    format: 'solo',
    durationMinutes: 60,
    departures: [{id: 'e', startsAt: Date.parse('2026-11-04T19:00:00Z')}]
  };
  assert.equal(weekDays([cup as any], monday)[2].items[0].endsAt, Date.parse('2026-11-04T20:00:00Z'));
  assert.equal(
    days.flatMap(item => item.items).some(item => item.event.id === 'next'),
    false
  );
});

test("« Accueil » is reached from the bar and its own address, and shows both simulators' endurances", () => {
  const view = read('front/app/week-view.ts'),
    router = read('front/app/router.ts');
  hasCode(router, /WEEK_HASH='#accueil'/);
  // Its first address (#semaine) still leads there.
  hasCode(router, /OLD_WEEK_HASH='#semaine'/);
  hasCode(read('front/app/home-view.ts'), /mainNavigation\(state,activeGame\)/);
  hasCode(read('front/account-menu.ts'), /mainNavigation\(session,sim\)/);
  hasCode(read('front/main-navigation.ts'), /href:'\/',label:'Calendrier'/);
  // No cards repeating the bar (Nathan 2026-11-01): the week, and the pilot's next race beside it; endurances filtered by sim.
  lacksCode(view, /home-card/);
  const mine = read('front/app/my-races.ts');
  hasCode(view, /myRacesBox\(all,now\)/);
  // Signed up nowhere: no box, the week takes the whole width.
  hasCode(mine, /if\(!starts\.length\)return '';/);
  hasCode(view, /home-layout\$\{box\?'':' is-full'\}/);
  // An event block takes its simulator's colour, like its card.
  hasCode(view, /kind\.key==='event'\?` sim-\$\{simForEvent\(event\)\}`/);
  assert.match(read('styles/pages/weekly-calendar.css'), /\.week-block\.is-event \{ --kind: var\(--sim, var\(--em-kind-event\)\); \}/);
  // Nothing is created from the calendar: those who may do it have their « Planning » tab (Nathan 2026-12-21).
  lacksCode(view + read('front/app/home-view.ts'), /homeCreateMenu|addMenu/);
  lacksCode(view, /départ\$\{count/);
  hasCode(view, /\['mine','Mes courses'\],\['lmu','Endurance LMU'\],\['iracing','Endurance iRacing'\]/);
  // The other simulator's endurances open in its own space.
  hasCode(read('front/app/race-service.ts'), /api\(racesPath\(otherGame,scope\)/);
  hasCode(read('front/app/race-service.ts'), /otherGameEndurances\(view: string, onLoad: \(\) => void, scope='upcoming'\)/);
  hasCode(view, /eventHref\(event\.otherGame,event\.id,destination\)/);
});

test('a week card shows its simulator on top, its start time(s), the name and its circuit, never its end', () => {
  const view = read('front/app/week-view.ts');
  hasCode(view, /<span class="week-block-sim">/);
  // No end time (Nathan 2026-11-01): the circuit tells the weekend's endurances apart.
  lacksCode(view, /fin \$\{/);
  lacksCode(view, /Arrivée \$\{hour/);
  hasCode(view, /class="week-block-circuit" title="\$\{circuit\}"/);
  hasCode(view, /class="week-circuit-short">.*\$\{shortCircuit\}/);
  hasCode(view, /simCatalog\(event\.otherGame\|\|gameForEvent\(event\)\|\|activeGame\)/);
  // Every departure is rendered in the wrapping schedule.
  hasCode(view, /const compact=raceRows;/);
  hasCode(view, /const line=compact\.map\(row=>/);
});

test('community cards retain logos while endurances share a compact header', () => {
  const view = read('front/app/week-view.ts');
  const css = read('styles/pages/weekly-calendar.css') + read('styles/pages/endurance-cards.css');
  hasCode(view, /<span class="week-block-body">/);
  hasCode(view, /enduranceArtwork\(event,enduSim\)/);
  lacksCode(view, /\/images\/event-access\/endurance-/);
  assert.match(css, /\.week-block\.is-endurance::before \{ display: none; \}/);
  hasCode(view, /équipage\$\{crews!==1\?'s':''\}/);
  hasCode(view, /Tu es sans équipage/);
  hasCode(view, /calendarOwnEntry\(starts,solo\)/);
  hasCode(view, /participant\$\{confirmed!==1\?'s':''\}/);
  lacksCode(view, /places?\$\{|Complet/);
  const universal = read('styles/pilot-calendar.css');
  assert.match(universal, /grid-template-areas:"head head head" "main schedule facts"/);
  assert.match(universal, /grid-template-areas:"head" "main" "schedule" "facts"/);
  assert.match(css, /\.week-block-body \{ display: contents; \}/);
  assert.match(
    css,
    /\.week-block \{ --week-logo-panel: 76px; display: grid; grid-template-columns: var\(--week-logo-panel\) minmax\(0, 1fr\);/
  );
  assert.match(css, /\.week-block-logo \{ width: 60px; height: 60px;/);
});

test('finished races remain visible, busy days are wider, the home takes the width', () => {
  const view = read('front/app/week-view.ts'),
    css = read('styles/pages/weekly-calendar.css'),
    pilotCss = read('styles/pilot-calendar.css'),
    actions = read('front/app/actions.ts');
  lacksCode(view, /week-done/);
  lacksCode(actions, /case 'week-done':/);
  hasCode(view, /weight:day\.items\.length\?1:0\.3/);
  hasCode(view, /shown:day\.items/);
  hasCode(view, /past&&'Terminé'/);
  hasCode(view, /style="--week-columns:\$\{widths\}"/);
  hasCode(view, /class="week-day-count"/);
  hasCode(view, /class="week-quiet-banner"/);
  // The boxes around the calendar: three lines at most, the same head everywhere (Nathan 2026-12-23).
  hasCode(read('front/app/my-races.ts'), /export const SIDE_LINES=3;/);
  for (const file of ['week-view', 'after-race', 'time-attack-preview']) hasCode(read(`front/app/${file}.ts`), /slice\(0,SIDE_LINES\)/);
  hasCode(view, /\$\{facts\?`<span class="calendar-card-count">/);
  hasCode(actions, /case 'week-reset-filters':/);
  assert.match(css, /grid-template-columns: var\(--week-columns, repeat\(7, minmax\(0, 1fr\)\)\)/);
  assert.match(css, /main:not\(\.charte\):has\(\.home-layout\) \{ max-width: 2400px; \}/);
  assert.match(css, /\.week-day-list \{ max-height: none; overflow-y: visible; \}/);
  assert.match(css, /\.week-nav \.week-back \{ order: -1; \}/);
  assert.match(pilotCss, /:not\(\.is-endurance\) > \.week-block-head::after/);
  assert.match(pilotCss, /--calendar-art:clamp\(52px,24%,112px\)/);
  assert.match(pilotCss, /\.calendar-list-meta/);
  assert.match(pilotCss, /\.calendar-list-crew-hint/);
  hasCode(view, /export function homeSideBox\(/);
  hasCode(view, /export function weekQuietBanner\(/);
  hasCode(view, /function listRaceMeta\(/);
  hasCode(view, /function enduranceCrewHint\(/);
  const homeView = read('front/app/home-view.ts');
  hasCode(homeView, /block\(item,now,\{rich:true\}\)/);
  hasCode(homeView, /homeSideBox\(all,now\)/);
  hasCode(homeView, /replace\(\/\^1 \/,'1er '\)/);
});

test('on a phone a week card shows its schedule, start → end, the stream first when it starts first (Nathan 2026-11-02, option G)', () => {
  const view = read('front/app/week-view.ts'),
    css = read('styles/pages/weekly-calendar.css');
  // One line per moment: the stream with its link, then the race, each start of an endurance without its end.
  hasCode(view, /function planOf\(item/);
  hasCode(view, /icon:'📺',label:'Stream'/);
  hasCode(view, /label:solo\?\(starts\.length>1\?`Course \$\{index\+1\}`:name\):''/);
  hasCode(view, /to:!solo\|\|pending\|\|!start\.endsAt\?'':hour\(start\.endsAt\)/);
  hasCode(view, /rows\.sort\(\(a,b\)=>a\.key-b\.key\)/);
  // On a computer (option P1): the times in a coloured band, the stream on its own line with its link.
  hasCode(view, /class="week-block-band/);
  hasCode(view, /class="week-block-live"/);
  // « Aujourd’hui · dans 3 h » on today's heading.
  hasCode(view, /function soonOf\(items: Row\[\],now: number\)/);
  // The schedule replaces the start time and the stream line, on a computer too.
  assert.match(css, /\.week-block \.week-block-time, \.week-block \.week-block-stream, \.week-block-sim \{ display: none; \}/);
  assert.match(css, /\.week-block-plan \{ grid-column: 2;/);
});

test('multi-community calendar: official solo races stay distinct from community events, solo/streams sort first everywhere, and visual polish holds', () => {
  const core = read('front/app/core.ts'),
    solo = read('front/app/solo.ts'),
    state = read('front/app/tdz-home-state.ts');
  const view = read('front/app/week-view.ts'),
    home = read('front/app/home-view.ts'),
    month = read('front/app/season-calendar.ts');
  const crews = read('front/app/crews-page.ts'),
    mine = read('front/app/my-races.ts'),
    eventView = read('front/app/event-view.ts');
  // Official races never take TDZ branding or OPEN/SAFE logos.
  hasCode(
    core,
    /export const tdzEvent = \(event: RaceEvent\) => \(event\?\.official \? false : event\?\.site \? event\.site\.eventTdz === true : state\.eventTdz\);/
  );
  hasCode(solo, /export const isOfficialSolo = \(event: RaceEvent\) => Boolean\(event\?\.official && isSolo\(event\)\);/);
  hasCode(solo, /if \(\(!header && !tdzEvent\(event\)\) \|\| !isSolo\(event\) \|\| isOfficialSolo\(event\)/);
  hasCode(eventView, /if\(isOfficialSolo\(event\)\)return circuitDrawing\(event\.circuit\);/);
  // Official solo iRacing races filter under their simulator, not community Events, and use track artwork.
  hasCode(state, /const isCommunitySolo=\(event: RaceEvent\)=>event\?\.format==='solo'&&!event\?\.official;/);
  hasCode(view, /if\(isOfficialSolo\(event\)\)return \{key:'endurance',label:'Solo'\};/);
  hasCode(home, /const solo=isSolo\(event\)&&!isOfficialSolo\(event\);/);
  hasCode(month, /const usesTrackArtwork = \(event: RaceEvent\) => !isSolo\(event\) \|\| isOfficialSolo\(event\);/);
  // Community events and streams prioritize at the top of days on every community with soloVisible.
  hasCode(view, /if\(state\.soloVisible\)items\.sort\(\(a,b\)=>priority\(a\)-priority\(b\)\);/);
  hasCode(home, /state\.soloVisible\?homePriority/);
  // Cross-community streams, links and crews isolation.
  hasCode(view, /event\.site&&event\.site\.id!==state\.community\?\.id\?event\.site\.streamUrl\|\|'':state\.communityStreamUrl/);
  hasCode(crews, /event\.format!=='solo'&&!foreignSite\(event\)/);
  hasCode(month, /foreignSite\(event\)[\s\S]*siteEventHref/);
  hasCode(month, /eventHref\(event\.otherGame, event\.id, departure\?\.id \? \{departureId:departure\.id\} : \{\}\)/);
  hasCode(mine, /foreignSite\(event\)\?siteEventHref/);
  // Visual polish: stream filter violet dot without double icon, nowrap race label, fallback category pill colour.
  hasCode(state, /\['stream','Streams'\]/);
  assert.match(read('styles/pages/weekly-calendar.css'), /\.week-filters \.is-stream \{ --kind: var\(--em-kind-stream\); \}/);
  assert.match(read('styles/pilot-calendar.css'), /\.calendar-race-label \{flex:none;white-space:nowrap;\}/);
  assert.match(read('styles/pilot-calendar.css'), /\.week-block-logo \{width:100%;max-width:var\(--calendar-logo-max,96px\)/);
  hasCode(read('front/community-filters.ts'), /calendarStreams:departure\.calendarStreams\.filter\(keep\)/);
  hasCode(state, /\(use\|\|chosenCommunities\.length\)&&!isCommunitySolo\(event\)\?raceFilterView/);
  assert.match(read('styles/pilot-calendar.css'), /\.week-plan-row \{display:inline-flex;justify-content:flex-start;align-items:center;/);
  hasCode(read('server/planning.ts'), /sim === 'stream' && row\.created_by !== userId/);
  hasCode(eventView, /class="linked-streams-bar"/);
  assert.match(read('styles/application.css'), /border: 1px solid var\(--category-color, var\(--em-border\)\);/);
});

test('month and week share Paris days, date-only starts, archives and unique pilot counts', () => {
  const d = day('2026-12-19'),
    start = Date.parse('2026-12-18T23:30:00Z');
  const event = {
    id: 'race',
    name: 'Endurance',
    durationMinutes: 360,
    departures: [
      {id: 'one', startsAt: start, date: '2026-12-19', availability: [{id: 'a', participantId: 'p1', status: 'whole'}]},
      {
        id: 'two',
        startsAt: null,
        date: '2026-12-19',
        availability: [
          {id: 'b', participantId: 'p1', status: 'whole'},
          {id: 'c', participantId: 'p2', status: 'whole'}
        ]
      },
      {id: 'no-date', startsAt: null, tbd: true, date: '2026-12-19'},
      {id: 'next', startsAt: Date.parse('2026-12-20T11:00:00Z'), date: '2026-12-20'}
    ]
  };
  assert.equal(calendarDepartureDay(event.departures[0] as any), d);
  assert.equal(calendarDepartureDay(event.departures[1] as any), d);
  assert.equal(calendarDepartureDay(event.departures[2] as any), null);
  const items = calendarDayItems([event as any]);
  assert.equal(items.get(d).length, 1);
  assert.deepEqual(
    items.get(d)[0].starts.map(s => s.departure.id),
    ['one', 'two']
  );
  assert.equal(items.get(d)[0].starts[1].departure.hideClock, true);
  assert.equal(items.get(d)[0].pilots, 2);
  assert.equal(items.get(d + 1)[0].starts.length, 1);
  assert.equal(calendarDayItems([{...event, archived: true} as any]).size, 0);
  assert.deepEqual(calendarDayItems([{...event, archived: true} as any], {includeArchived: true}).get(d)[0].starts, items.get(d)[0].starts);
  assert.deepEqual(weekDays([event as any], d - 5)[5].items, items.get(d));
});

test('a race without its hours stays on its own day, never under every week', () => {
  const may = day('2027-05-07'),
    monday = day('2027-05-03'),
    range = (from: number, current = false) => ({from, to: from + 6, current});
  const start = (at: string) => ({id: 'x', date: at.slice(0, 10), time: '20:00', startsAt: Date.parse(at), tbd: true});
  const nurburgring: any = {
    id: 'nur',
    official: true,
    schedulePending: true,
    circuit: 'iracing-nordschleife',
    durationMinutes: 1440,
    departures: [start('2027-05-07T18:00:00Z')]
  };
  const [item] = weekDays([nurburgring], monday)[may - monday].items;
  assert.equal(item.starts[0].departure.hideClock, true);
  assert.equal(item.endsAt, null);
  assert.equal(calendarDayItems([nurburgring]).size, 1);
  assert.deepEqual(undatedEvents([nurburgring], range(day('2026-12-28'), true)), []);
  assert.deepEqual(undatedEvents([nurburgring], range(monday)), []);
  // Some hours published: the real starts with their time, the waiting one (same date) not counted.
  const partial: any = {
    ...nurburgring,
    departures: [start('2027-05-07T18:00:00Z'), {id: 'real', startsAt: Date.parse('2027-05-07T18:00:00Z')}]
  };
  const real = weekDays([partial], monday)[may - monday].items[0].starts;
  assert.deepEqual(
    real.map(({departure}) => [departure.id, Boolean(departure.hideClock)]),
    [['real', false]]
  );
  assert.deepEqual(undatedEvents([partial], range(monday, true)), []);
  // LMU's season only gives the week: under that week, its Sunday 22h UTC being Monday in Paris in summer.
  const lmu: any = {...nurburgring, id: 'lmu', circuit: 'spa', departures: [start('2027-05-09T22:00:00Z')]};
  assert.equal(calendarDayItems([lmu]).size, 0);
  assert.deepEqual(undatedEvents([lmu], range(monday)), [lmu]);
  assert.deepEqual(undatedEvents([lmu], range(monday + 7, true)), []);
  // No date at all: under the current week only.
  const none: any = {id: 'none', schedulePending: true, departures: []};
  assert.deepEqual(undatedEvents([none], range(monday, true)), [none]);
  assert.deepEqual(undatedEvents([none], range(monday)), []);
});
