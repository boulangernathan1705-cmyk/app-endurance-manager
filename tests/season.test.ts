import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonMonths, defaultSeason, validStart, validMonths} from '../shared/season.ts';
import {hasCode} from './source.ts';

// EVENT TDZ seasons (Nathan, 2026-11-07): the organisers choose the first month and the length; seasons follow each other.
test('a season: its first month and length, then the next ones on their own', () => {
  const season = {start: '2026-09', months: 4};
  assert.deepEqual(seasonMonths(season, '2026-11'), ['2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepEqual(seasonMonths(season, '2027-01'), ['2027-01', '2027-02', '2027-03', '2027-04']);
  assert.deepEqual(seasonMonths(season, '2026-11', -1), ['2026-05', '2026-06', '2026-07', '2026-08']);
  assert.deepEqual(seasonMonths({start: '2026-11', months: 1}, '2026-11', 1), ['2026-12']);
  assert.deepEqual(
    seasonMonths({start: '2025-12', months: 12}, '2026-11'),
    Array.from({length: 12}, (_, index) => (index ? `2026-${String(index).padStart(2, '0')}` : '2025-12'))
  );
});
test('without a choice: the calendar quarter; only valid settings are kept', () => {
  assert.deepEqual(defaultSeason(Date.parse('2026-11-07T12:00:00Z')), {start: '2026-10', months: 3});
  assert.ok(validStart('2026-11'));
  assert.ok(!validStart('2026-13'));
  assert.ok(!validStart('26-11'));
  assert.ok(validMonths(12));
  assert.ok(!validMonths(0));
  assert.ok(!validMonths(13));
  assert.ok(!validMonths(2.5));
});

test('the endurances get a month view too, with a Liste / Mois switch (Nathan 2026-11-07)', async () => {
  const {readFileSync} = await import('node:fs');
  const home = readFileSync(new URL('../front/app/home-view.ts', import.meta.url), 'utf8');
  const calendar = readFileSync(new URL('../front/app/season-calendar.ts', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../front/app/actions.ts', import.meta.url), 'utf8');
  hasCode(home, /if\(calendarView\(solo\)==='month'\)\{renderSeasonCalendar\(/);
  hasCode(home, /solo&&state\.eventTdz&&state\.tdzSeason\?'month':'list'/);
  hasCode(actions, /case 'cal-view': setCalendarView\(/);
  hasCode(
    calendar,
    /if \(!isSolo\(event\)\) return event\.eventType === 'special' \? 'special' : event\.eventType === 'lmu' \? 'championnat' : 'prive';/
  );
});

test('month view keeps 760/761px breakpoints, partial-stream endurances, past checkmarks, logos and Ce mois-ci shortcut', async () => {
  const {readFileSync} = await import('node:fs');
  const css = readFileSync(new URL('../styles/season-calendar.css', import.meta.url), 'utf8');
  const pilotCss = readFileSync(new URL('../styles/pilot-calendar.css', import.meta.url), 'utf8');
  const calendar = readFileSync(new URL('../front/app/season-calendar.ts', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../front/app/home-view.ts', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../front/app/actions.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /max-width:\s*700px|min-width:\s*701px/);
  assert.match(pilotCss, /\.cal-cell b > \.community-tag/);
  hasCode(calendar, /hasMonthStream/);
  hasCode(calendar, /calendarDayItems\(events,\{includeArchived:true\}\)/);
  hasCode(calendar, /function monthShowsDuration\(event: RaceEvent\) \{ return usesTrackArtwork\(event\); \}/);
  hasCode(calendar, /includePast:\s*true/);
  hasCode(calendar, /gridfest-stacked\.png[\s\S]*streamPanel\(event\)/);
  hasCode(calendar, /data-action="cal-today"|button\('cal-today'/);
  hasCode(home, /seasonCalendar\(visible,\{\.\.\.monthCardRenderers\(\)/);
  hasCode(home, /block\(\{\.\.\.item,kind:kindOf/);
  hasCode(actions, /case 'cal-today':/);
  hasCode(actions, /getComputedStyle\(side\)\.gridColumnStart/);
  assert.match(css, /grid-row:var\(--detail-row\)/);
});

test('Mois V4 is a temporary opt-in comparison scoped to dev hosts', async () => {
  const {readFileSync} = await import('node:fs');
  const prefs = readFileSync(new URL('../front/app/tdz-home-state.ts', import.meta.url), 'utf8');
  const month = readFileSync(new URL('../front/app/season-calendar.ts', import.meta.url), 'utf8');
  hasCode(prefs, /\['dev\.endurance-manager\.app','dev2\.endurance-manager\.app','localhost','127\.0\.0\.1'\]\.includes\(hostname\)/);
  hasCode(prefs, /if\(preview&&!monthPreviewAvailable\(\)\)return/);
  hasCode(prefs, /const views=\['week','month','list'\]/);
  hasCode(month, /detailRow=weeks\+2;/);
  hasCode(month, /preview\?previewCellHtml:cellHtml/);
  hasCode(month, /preview\?previewDots\(list\):dots\(list\)/);
});
