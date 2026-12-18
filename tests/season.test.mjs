import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonMonths,defaultSeason,validStart,validMonths} from '../shared/season.mjs';

// EVENT TDZ seasons (Nathan, 2026-11-07): the organisers choose the first month and the length; seasons follow each other.
test('a season: its first month and length, then the next ones on their own', () => {
  const season = {start:'2026-09', months:4};
  assert.deepEqual(seasonMonths(season, '2026-11'), ['2026-09','2026-10','2026-11','2026-12']);
  assert.deepEqual(seasonMonths(season, '2027-01'), ['2027-01','2027-02','2027-03','2027-04']);
  assert.deepEqual(seasonMonths(season, '2026-11', -1), ['2026-05','2026-06','2026-07','2026-08']);
  assert.deepEqual(seasonMonths({start:'2026-11', months:1}, '2026-11', 1), ['2026-12']);
  assert.deepEqual(seasonMonths({start:'2025-12', months:12}, '2026-11'), Array.from({length:12}, (_, index) => index ? `2026-${String(index).padStart(2, '0')}` : '2025-12'));
});
test('without a choice: the calendar quarter; only valid settings are kept', () => {
  assert.deepEqual(defaultSeason(Date.parse('2026-11-07T12:00:00Z')), {start:'2026-10', months:3});
  assert.ok(validStart('2026-11'));assert.ok(!validStart('2026-13'));assert.ok(!validStart('26-11'));
  assert.ok(validMonths(12));assert.ok(!validMonths(0));assert.ok(!validMonths(13));assert.ok(!validMonths(2.5));
});

test('the endurances get a month view too, with a Liste / Mois switch (Nathan 2026-11-07)', async () => {
  const {readFileSync} = await import('node:fs');
  const home = readFileSync(new URL('../front/app/home-view.mjs', import.meta.url), 'utf8');
  const calendar = readFileSync(new URL('../front/app/season-calendar.mjs', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../front/app/actions.mjs', import.meta.url), 'utf8');
  assert.match(home, /if\(calendarView\(solo\)==='month'\)\{renderSeasonCalendar\(/);
  assert.match(home, /solo&&state\.eventTdz&&state\.tdzSeason\?'month':'list'/);
  assert.match(actions, /case 'cal-view': setCalendarView\(/);
  assert.match(calendar, /if \(!isSolo\(event\)\) return event\.eventType === 'special' \? 'special' : event\.eventType === 'lmu' \? 'championnat' : 'prive';/);
});

test('month view keeps 760/761px breakpoints, partial-stream endurances, past checkmarks, logos and Ce mois-ci shortcut', async () => {
  const {readFileSync} = await import('node:fs');
  const css = readFileSync(new URL('../styles/season-calendar.css', import.meta.url), 'utf8');
  const pilotCss = readFileSync(new URL('../styles/pilot-calendar.css', import.meta.url), 'utf8');
  const calendar = readFileSync(new URL('../front/app/season-calendar.mjs', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../front/app/home-view.mjs', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../front/app/actions.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /max-width:\s*700px|min-width:\s*701px/);
  assert.match(pilotCss, /\.cal-cell b > \.community-tag/);
  assert.match(calendar, /isStreamedCard/);
  assert.match(calendar, /hasPartialStream/);
  assert.match(calendar, /calendarDayItems\(events,\{includeArchived:true\}\)/);
  assert.match(calendar, /function monthShowsDuration\(event\) \{ return usesTrackArtwork\(event\) && !isStreamedCard\(event\); \}/);
  assert.match(calendar, /includePast:\s*true/);
  assert.match(calendar, /gridfest-stacked\.png[\s\S]*streamPanel\(event\)/);
  assert.match(calendar, /data-action="cal-today"|button\('cal-today'/);
  assert.match(home, /seasonCalendar\(visible,\{\.\.\.monthCardRenderers\(\)/);
  assert.match(home, /block\(\{\.\.\.item,kind:kindOf/);
  assert.match(actions, /case 'cal-today':/);
  assert.match(actions, /max-width:\s*1100px/);
  assert.match(css, /grid-template-columns:minmax\(0,1fr\) 280px/);
  assert.match(css, /grid-template-rows:auto var\(--mobile-rows\)/);
});

test('the published month grid is kept; only the separate day panel uses the shared full cards', async () => {
  const {readFileSync}=await import('node:fs');
  const prefs=readFileSync(new URL('../front/app/tdz-home-state.mjs',import.meta.url),'utf8');
  const month=readFileSync(new URL('../front/app/season-calendar.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(prefs,/monthPreview|month-v4/);
  assert.doesNotMatch(month,/cal-v4|previewCellHtml|previewDots|detailRow/);
  assert.match(month,/grid\(state.calendarMonth, gridDays, selected\)/);
  assert.match(month,/\$\{side\}<\/div>/);
  assert.match(month,/day\.map\(renderEntry\)/);
  assert.match(month,/later\.map\(renderPending\)/);
  assert.match(month,/mobileRows \+= crowded \? ' 98px' : busy \? ' 84px' : ' 44px'/);
  assert.match(month,/homePriority\(a\.event\)-homePriority\(b\.event\)/);
});
