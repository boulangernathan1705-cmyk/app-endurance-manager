import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {NOTIFICATION_KINDS} from '../server/notifications.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Audit of 2026-11-09 (Nathan OK'd its 14 points).
test('the Discord setting says what the bot does: a poster, « S’inscrire », @everyone on stream days only', () => {
  const page = read('front/admin/discord-settings.ts');
  assert.doesNotMatch(page, /avec @everyone : les events/);
  assert.doesNotMatch(page, /Présent et Absent/);
  assert.doesNotMatch(page, /La soirée avec/);
  assert.match(page, /@everyone seulement les jours de stream/);
  assert.match(page, /En direct avec…/);
});

test('a step of the entry that misses something says it under its title, not in a window', () => {
  const actions = read('front/app/actions.ts');
  assert.match(actions, /registration-step-error/);
  assert.match(read('styles/registration-context.css'), /\.registration-step-error\{/);
  // « Continuer » on every step (Nathan 2026-12-21).
  assert.match(read('front/app/registration.ts'), /const next=step<last\?button\('registration-step'/);
});

test('« Mes inscriptions » has one title; its two groups are named only when the pilot manages other entries', () => {
  const entries = read('front/app/entries-view.ts');
  assert.doesNotMatch(entries, /ESPACE PILOTE/);
  assert.match(entries, /\$\{managed\?`<div class="native-my-entries-group-heading">/);
});

test('the administrators are told in the bell when the bot loses a right, once', () => {
  assert.ok(NOTIFICATION_KINDS.includes('discord_error'));
  const recap = read('server/recap-discord.ts');
  assert.match(recap, /!before\?\.last_error && \[401,403,404\]\.includes\(error\.status\)/);
  assert.match(read('front/notifications.ts'), /case 'discord_error'/);
  assert.match(read('front/notifications.ts'), /'\/members#discord'/);
});

test('« Nouveautés » shows the latest versions, the older ones behind a button', () => {
  const changelog = read('front/changelog.ts');
  assert.match(changelog, /const LATEST = 5/);
  assert.match(read('privacy.css'), /\.changelog-page:not\(\.all-versions\) \.changelog-version\.is-older \{ display: none; \}/);
});

test('a stream keeps its logo beside its name and time in a day of the month', () => {
  const css = read('styles/season-calendar.css');
  assert.doesNotMatch(css, /,\.cal-main \.cal-day \.cal-logo-text\{/);
});

test('race page: thin hour bars and « Couverture », managers can manage crews directly from the race page',async()=>{
  const crews=read('front/app/crews.ts');
  assert.match(crews,/hoursAxis\(event,departure\)/);
  assert.match(crews,/hoursCoverage\(event,departure,regs\)/);
  assert.match(crews,/if\(crew\.canManage\)/);
  assert.doesNotMatch(crews,/renderAvailabilityTimeline/);
  const view=read('front/app/event-view.ts');
  assert.match(view,/renderPilots\(event,departure,\{crewAction:crewButton/);
  const page=read('front/app/crews-page.ts');
  assert.match(page,/data-action="crews-delete"/);
});

test('a 24 h race groups its hours by Paris day',async()=>{
  const {raceDayGroups,renderAvailabilityTimeline}=await import('../front/timeline.ts');
  const departure: any={id:'d',startsAt:Date.UTC(2026,11,12,15,0),time:'16:00'};
  const groups=raceDayGroups(departure,24);
  assert.deepEqual(groups.map(group=>group.hours.length),[8,16]);
  assert.match(groups[0].name,/samedi 12/);assert.match(groups[1].short,/dim/);
  const html=renderAvailabilityTimeline({departure,duration:24,status:'h1,h9',interactive:true});
  assert.equal((html.match(/class="presence-day"/g)||[]).length,2);
  assert.equal((html.match(/aria-pressed="true"/g)||[]).length,2);
  assert.equal(raceDayGroups({...departure,tbd:true} as any,24).length,1);
});

test('a race over several days is a table: one row per start time, one button on a closed start, « Absent » above, the pilots without a crew in their start like over one day',()=>{
  const planning=read('front/app/planning.ts');
  assert.match(planning,/const table=days\.length>1&&!isSolo\(event\)/);
  assert.match(planning,/--rows:\$\{times\.length\}/);
  assert.doesNotMatch(planning,/dayFree/);
  assert.match(read('front/app/event-view.ts'),/absence:isSolo\(event\)\?'':absenceButton\(event,'Absent pour cette course'\)/);
  const css=read('styles/pages/race-planning-extensions.css');
  assert.match(css,/\.departure-planning\.is-table \.planning-day \{[^}]*grid-template-rows: subgrid/);
  assert.match(read('styles/components/race-start.css'),/\.planning-quick > \.planning-quick-button:not\(\.is-primary\) \{ display: none; \}/);
  assert.doesNotMatch(css,/planning-day-free|\[data-free-pilots\] \{ display: none/);
});

test('EVENT TDZ is a flag of the community in the database, no longer only its name',async()=>{
  const {tdzOnly}=await import('../shared/catalog.ts');
  assert.equal(tdzOnly({slug:'autre',eventTdz:true}),true);
  assert.equal(tdzOnly({slug:'autre',eventTdz:false}),false);
  assert.equal(tdzOnly({slug:'tdz'}),true);
  assert.match(read('migrations/0097_community_event_tdz.sql'),/UPDATE communities SET event_tdz = 1 WHERE slug = 'tdz'/);
  assert.match(read('server/community.ts'),/eventTdz:Number\(row\.event_tdz\) === 1/);
});
