import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parisDay,weekStart,weekDays,calendarDayItems,calendarDepartureDay} from '../front/week-days.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url),'utf8');
const day = text => Date.parse(text+'T00:00:00Z')/86400000;

test('the week runs from Monday to Sunday in Paris time, summer time included', () => {
  // Sunday 1 November 2026, 23h30 in Paris (22h30 UTC): still the week of Monday 26 October.
  assert.equal(weekStart(Date.parse('2026-11-01T22:30:00Z')), day('2026-10-26'));
  // Monday 2 November, 0h30 in Paris (23h30 UTC on Sunday): the new week.
  assert.equal(weekStart(Date.parse('2026-11-01T23:30:00Z')), day('2026-11-02'));
  assert.equal(weekStart(Date.parse('2026-11-01T23:30:00Z'), -1), day('2026-10-26'));
  // Sunday 25 October, the night the clocks go back.
  assert.equal(parisDay(Date.parse('2026-10-24T22:30:00Z')), day('2026-10-25'));
});

test('each start of the week is on its day, in time order, with the pilot\'s own starts marked', () => {
  const monday = day('2026-11-02');
  const spa = {id:'spa', name:'6h de Spa', durationHours:6, durationMinutes:360, departures:[
    {id:'a', startsAt:Date.parse('2026-11-07T14:00:00Z'), availability:[{id:'r1', mine:true, status:'whole'}, {id:'r2', status:'whole'}]},
    {id:'b', startsAt:Date.parse('2026-11-07T20:00:00Z'), availability:[{id:'r3', status:'unavailable'}]}]};
  const next = {id:'next', name:'Hors semaine', departures:[{id:'c', startsAt:Date.parse('2026-11-09T19:00:00Z')}]};
  const monza = {id:'monza', name:'Monza', durationHours:1, departures:[{id:'d', startsAt:Date.parse('2026-11-07T08:00:00Z')}]};
  const days = weekDays([spa, next, monza], monday);
  assert.equal(days.length, 7);
  // A race's starts of the same day share ONE card (Nathan 2026-11-01), the pilot's own start as its start.
  assert.deepEqual(days[5].items.map(item => `${item.event.id}:${item.starts.map(start => start.departure.id).join('+')}`), ['monza:d', 'spa:a+b']);
  assert.equal(days[5].items[1].departure.id, 'a');
  assert.equal(days[5].items[1].mine, true); assert.equal(days[5].items[1].pilots, 2);
  assert.equal(days[5].items[1].starts[1].mine, false); assert.equal(days[5].items[1].starts[1].pilots, 0);
  // The card ends with its last start: 30 min of practice and qualifying after its 6 h (as everywhere on the site).
  assert.equal(days[5].items[1].endsAt, Date.parse('2026-11-08T02:30:00Z'));
  // Starts on other days stay on their own day.
  const two = {id:'two', name:'Deux jours', durationHours:1, departures:[{id:'f', startsAt:Date.parse('2026-11-07T08:00:00Z')}, {id:'g', startsAt:Date.parse('2026-11-08T08:00:00Z')}]};
  const split = weekDays([two], monday);
  assert.equal(split[5].items.length, 1); assert.equal(split[6].items.length, 1);
  // A solo event keeps its own length.
  const cup = {id:'cup', name:'Coupe', format:'solo', durationMinutes:60, departures:[{id:'e', startsAt:Date.parse('2026-11-04T19:00:00Z')}]};
  assert.equal(weekDays([cup], monday)[2].items[0].endsAt, Date.parse('2026-11-04T20:00:00Z'));
  assert.equal(days.flatMap(item => item.items).some(item => item.event.id === 'next'), false);
});

test('« Accueil » is reached from the bar and its own address, and shows both simulators\' endurances', () => {
  const view = read('front/app/week-view.mjs'), router = read('front/app/router.mjs');
  assert.match(router, /WEEK_HASH='#accueil'/);
  // Its first address (#semaine) still leads there.
  assert.match(router, /OLD_WEEK_HASH='#semaine'/);
  assert.match(read('front/app/home-view.mjs'), /mainNavigation\(state,activeGame\)/);
  assert.match(read('front/account-menu.mjs'), /mainNavigation\(session,sim\)/);
  assert.match(read('front/main-navigation.mjs'), /href:base\+'#accueil',label:'Calendrier'/);
  // No cards repeating the bar (Nathan 2026-11-01): the week, and the pilot's next race beside it; endurances filtered by sim.
  assert.doesNotMatch(view, /home-card/);
  assert.match(view, /function nextBox\(all,now\)/);
  // Signed up nowhere: no box, the week takes the whole width.
  assert.match(view, /if\(!next\)return '';/);
  assert.match(view, /home-layout\$\{box\?'':' is-full'\}/);
  // An event block takes its simulator's colour, like its card.
  assert.match(view, /kind\.key==='event'\?` sim-\$\{simForEvent\(event\)\}`/);
  assert.match(read('styles/pages/weekly-calendar.css'), /\.week-block\.is-event \{ --kind: var\(--sim, var\(--em-kind-event\)\); \}/);
  // Those who may create races add an event or announce a stream from here.
  assert.match(read('front/app/tdz-home-state.mjs'), /can\('create_race'\)&&state\.soloRaces/);
  // Behind one small « ＋ Ajouter » menu (core.mjs addMenu, 2026-11-03).
  assert.match(view, /const create=homeCreateMenu\(\)/);
  assert.match(read('front/app/tdz-home-state.mjs'), /addMenu\(items\)/);
  assert.doesNotMatch(view, /départ\$\{count/);
  assert.match(view, /\['lmu','Endurance LMU'\],\['iracing','Endurance iRacing'\]/);
  // The other simulator's endurances open in its own space.
  assert.match(read('front/app/race-service.mjs'), /\/api\/races\?game=\$\{otherGame\}&scope=\$\{scope\}/);
  assert.match(read('front/app/race-service.mjs'), /otherGameEndurances\(view, onLoad, scope='upcoming'\)/);
  assert.match(view, /eventHref\(event\.otherGame,event\.id,destination\)/);
});

test('a week card shows its simulator on top, its start time(s), the name and its circuit, never its end', () => {
  const view = read('front/app/week-view.mjs');
  assert.match(view, /<span class="week-block-sim">/);
  // No end time (Nathan 2026-11-01): the circuit tells the weekend's endurances apart.
  assert.doesNotMatch(view, /fin \$\{/);
  assert.doesNotMatch(view, /Arrivée \$\{hour/);
  assert.match(view, /class="week-block-circuit" title="\$\{circuit\}"/);
  assert.match(view, /class="week-circuit-short">\$\{shortCircuit\}/);
  assert.match(view, /simCatalog\(event\.otherGame\|\|gameForEvent\(event\)\|\|activeGame\)/);
  // Every departure is rendered in the wrapping schedule.
  assert.match(view, /const compact=raceRows;/);
  assert.match(view, /const line=compact\.map\(row=>/);
});

test('community cards retain logos while endurances share a compact header', () => {
  const view = read('front/app/week-view.mjs');
  const css = read('styles/pages/weekly-calendar.css') + read('styles/pages/endurance-cards.css');
  assert.match(view, /<span class="week-block-body">/);
  assert.match(view, /enduranceArtwork\(event,enduSim\)/);
  assert.doesNotMatch(view, /\/images\/event-access\/endurance-/);
  assert.match(css, /\.week-block\.is-endurance::before \{ display: none; \}/);
  assert.match(view, /équipage\$\{crews!==1\?'s':''\}/);
  assert.match(view, /Tu es sans équipage/);
  assert.match(view, /calendarOwnEntry\(starts,solo\)/);
  assert.match(view, /participant\$\{confirmed!==1\?'s':''\}/);
  assert.doesNotMatch(view, /places?\$\{|Complet/);
  const universal=read('styles/pilot-calendar.css');
  assert.match(universal, /grid-template-areas:"head head head" "main schedule facts"/);
  assert.match(universal, /grid-template-areas:"head" "main" "schedule" "facts"/);
  assert.match(css, /\.week-block-body \{ display: contents; \}/);
  assert.match(css, /\.week-block \{ --week-logo-panel: 76px; display: grid; grid-template-columns: var\(--week-logo-panel\) minmax\(0, 1fr\);/);
  assert.match(css, /\.week-block-logo \{ width: 60px; height: 60px;/);
});

test('finished races remain visible, busy days are wider, the home takes the width', () => {
  const view = read('front/app/week-view.mjs'), css = read('styles/pages/weekly-calendar.css'), pilotCss = read('styles/pilot-calendar.css'), actions = read('front/app/actions.mjs');
  assert.doesNotMatch(view, /week-done/);
  assert.doesNotMatch(actions, /case 'week-done':/);
  assert.match(view, /weight:day\.items\.length\?1:\.3/);
  assert.match(view, /shown:day\.items/);
  assert.match(view, /past&&'Terminé'/);
  assert.match(view, /style="--week-columns:\$\{widths\}"/);
  assert.match(view, /class="week-day-count"/);
  assert.match(view, /class="week-quiet-banner"/);
  assert.match(view, /class="home-next-actions"/);
  assert.match(view, /\$\{facts\?`<span class="calendar-card-count">/);
  assert.match(actions, /case 'week-reset-filters':/);
  assert.match(css, /grid-template-columns: var\(--week-columns, repeat\(7, minmax\(0, 1fr\)\)\)/);
  assert.match(css, /main:not\(\.charte\):has\(\.home-layout\) \{ max-width: 2400px; \}/);
  assert.match(css, /\.week-day-list \{ max-height: none; overflow-y: visible; \}/);
  assert.match(css, /\.week-nav \.week-back \{ order: -1; \}/);
  assert.match(pilotCss, /:not\(\.is-endurance\) > \.week-block-head::after/);
  assert.match(pilotCss, /--calendar-art:clamp\(52px,24%,112px\)/);
  assert.match(pilotCss, /\.calendar-list-meta/);
  assert.match(pilotCss, /\.calendar-list-crew-hint/);
  assert.match(view, /export function homeSideBox\(/);
  assert.match(view, /export function weekQuietBanner\(/);
  assert.match(view, /function listRaceMeta\(/);
  assert.match(view, /function enduranceCrewHint\(/);
  const homeView = read('front/app/home-view.mjs');
  assert.match(homeView, /block\(item,now,\{rich:true\}\)/);
  assert.match(homeView, /homeSideBox\(all,now\)/);
  assert.match(homeView, /replace\(\/\^1 \/,'1er '\)/);
});

test('on a phone a week card shows its schedule, start → end, the stream first when it starts first (Nathan 2026-11-02, option G)', () => {
  const view = read('front/app/week-view.mjs'), css = read('styles/pages/weekly-calendar.css');
  // One line per moment: the stream with its link, then the race, each start of an endurance without its end.
  assert.match(view, /function planOf\(item/);
  assert.match(view, /icon:'📺',label:'Stream'/);
  assert.match(view, /label:solo\?\(starts\.length>1\?`Course \$\{index\+1\}`:name\):''/);
  assert.match(view, /to:!solo\|\|pending\|\|!start\.endsAt\?'':hour\(start\.endsAt\)/);
  assert.match(view, /rows\.sort\(\(a,b\)=>a\.key-b\.key\)/);
  // On a computer (option P1): the times in a coloured band, the stream on its own line with its link.
  assert.match(view, /class="week-block-band/);
  assert.match(view, /class="week-block-live"/);
  // « Aujourd’hui · dans 3 h » on today's heading.
  assert.match(view, /function soonOf\(items,now\)/);
  // The schedule replaces the start time and the stream line, on a computer too.
  assert.match(css, /\.week-block \.week-block-time, \.week-block \.week-block-stream, \.week-block-sim \{ display: none; \}/);
  assert.match(css, /\.week-block-plan \{ grid-column: 2;/);
});

test('multi-community calendar: official solo races stay distinct from community events, solo/streams sort first everywhere, and visual polish holds', () => {
  const core = read('front/app/core.mjs'), solo = read('front/app/solo.mjs'), state = read('front/app/tdz-home-state.mjs');
  const view = read('front/app/week-view.mjs'), home = read('front/app/home-view.mjs'), month = read('front/app/season-calendar.mjs');
  const crews = read('front/app/crews-page.mjs'), entries = read('front/app/entries-view.mjs'), eventView = read('front/app/event-view.mjs');
  // Official races never take TDZ branding or OPEN/SAFE logos.
  assert.match(core, /export const tdzEvent = event => event\?\.official \? false : event\?\.site \? event\.site\.eventTdz === true : state\.eventTdz;/);
  assert.match(solo, /export const isOfficialSolo = event => Boolean\(event\?\.official && isSolo\(event\)\);/);
  assert.match(solo, /if \(\(!header && !tdzEvent\(event\)\) \|\| !isSolo\(event\) \|\| isOfficialSolo\(event\)/);
  assert.match(eventView, /if\(isOfficialSolo\(event\)\)return circuitVisual\(event\.circuit\);/);
  // Official solo iRacing races filter under their simulator, not community Events, and use track artwork.
  assert.match(state, /const isCommunitySolo=event=>event\?\.format==='solo'&&!event\?\.official;/);
  assert.match(view, /if\(isOfficialSolo\(event\)\)return \{key:'endurance',label:'Solo'\};/);
  assert.match(home, /const solo=isSolo\(event\)&&!isOfficialSolo\(event\);/);
  assert.match(month, /const usesTrackArtwork = event => !isSolo\(event\) \|\| isOfficialSolo\(event\);/);
  // Community events and streams prioritize at the top of days on every community with soloVisible.
  assert.match(view, /if\(state\.soloVisible\)items\.sort\(\(a,b\)=>priority\(a\)-priority\(b\)\);/);
  assert.match(home, /state\.soloVisible\?homePriority/);
  // Cross-community streams, links and crews isolation.
  assert.match(view, /event\.site&&event\.site\.id!==state\.community\?\.id\?\(event\.site\.streamUrl\|\|''\):state\.communityStreamUrl/);
  assert.match(crews, /event\.format!=='solo'&&!foreignSite\(event\)/);
  assert.match(month, /foreignSite\(event\)[\s\S]*siteEventHref/);
  assert.match(month, /eventHref\(event\.otherGame, event\.id, departure\?\.id \? \{departureId:departure\.id\} : \{\}\)/);
  assert.match(entries, /foreignSite\(event\)\?siteEventHref/);
  // Visual polish: stream filter violet dot without double icon, nowrap race label, fallback category pill colour.
  assert.match(state, /\['stream','Streams'\]/);
  assert.match(read('styles/pages/weekly-calendar.css'), /\.week-filters \.is-stream \{ --kind: var\(--em-kind-stream\); \}/);
  assert.match(read('styles/pilot-calendar.css'), /\.calendar-race-label \{flex:none;white-space:nowrap;\}/);
  assert.match(read('styles/pilot-calendar.css'), /\.week-block-logo \{width:100%;max-width:var\(--calendar-logo-max,96px\)/);
  assert.match(read('front/community-filters.mjs'), /calendarStreams:departure\.calendarStreams\.filter\(keep\)/);
  assert.match(state, /\(use\|\|chosenCommunities\.length\)&&!isCommunitySolo\(event\)\?raceFilterView/);
  assert.match(read('styles/pilot-calendar.css'), /\.week-plan-row \{display:inline-flex;justify-content:flex-start;align-items:center;/);
  assert.match(read('front/app/stream-form.mjs'), /isStream\(item\)&&item\.createdByMe&&!foreignSite\(item\)/);
  assert.match(eventView, /class="linked-streams-bar"/);
  assert.match(read('styles/application.css'), /border: 1px solid var\(--category-color, var\(--em-border\)\);/);
});

test('month and week share Paris days, date-only starts, archives and unique pilot counts',()=>{
  const d=day('2026-12-19'), start=Date.parse('2026-12-18T23:30:00Z');
  const event={id:'race',name:'Endurance',durationMinutes:360,departures:[
    {id:'one',startsAt:start,date:'2026-12-19',availability:[{id:'a',participantId:'p1',status:'whole'}]},
    {id:'two',startsAt:null,date:'2026-12-19',availability:[{id:'b',participantId:'p1',status:'whole'},{id:'c',participantId:'p2',status:'whole'}]},
    {id:'no-date',startsAt:null,tbd:true, date:'2026-12-19'},
    {id:'next',startsAt:Date.parse('2026-12-20T11:00:00Z'),date:'2026-12-20'}
  ]};
  assert.equal(calendarDepartureDay(event.departures[0]),d);
  assert.equal(calendarDepartureDay(event.departures[1]),d);
  assert.equal(calendarDepartureDay(event.departures[2]),null);
  const items=calendarDayItems([event]);
  assert.equal(items.get(d).length,1);
  assert.deepEqual(items.get(d)[0].starts.map(s=>s.departure.id),['one','two']);
  assert.equal(items.get(d)[0].starts[1].departure.hideClock,true);
  assert.equal(items.get(d)[0].pilots,2);
  assert.equal(items.get(d+1)[0].starts.length,1);
  assert.equal(calendarDayItems([{...event,archived:true}]).size,0);
  assert.deepEqual(calendarDayItems([{...event,archived:true}],{includeArchived:true}).get(d)[0].starts,items.get(d)[0].starts);
  assert.deepEqual(weekDays([event],d-5)[5].items,items.get(d));
});
