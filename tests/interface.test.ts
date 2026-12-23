import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {toJavaScript} from '../scripts/typescript.ts';
import {compact, hasCode, lacksCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function scheduleHarness() {
  const context = vm.createContext({Intl, Date, console, globalThis: {}});
  const catalog = toJavaScript(read('shared/catalog.ts')).replace(/\bexport\s+/g, '');
  const duration = toJavaScript(read('shared/duration.ts')).replace(/\bexport\s+/g, '');
  const schedule = toJavaScript(read('front/schedule.ts'))
    .replace(/^import .*?;\s*/gm, '')
    .replace(/\bexport\s+/g, '');
  const localeHelpers = "const getLocale=()=> 'fr'; const localeTag=()=> 'fr-FR';";
  vm.runInContext(catalog + '\n' + duration + '\n' + localeHelpers + '\n' + schedule, context);
  return {run: code => vm.runInContext(code, context)};
}

test('agenda sorts unsorted departures and groups upcoming races by Paris weeks and months', () => {
  const h = scheduleHarness();
  const result = h.run(`(() => {
    const race=(name,dates)=>({name,durationHours:6,departures:dates.map(date=>({startsAt:Date.parse(date)}))});
    return groupEvents([
      race('October',['2026-10-12T10:00:00Z']),
      race('Later',['2026-09-24T10:00:00Z']),
      race('Multiple',['2026-09-13T10:00:00Z','2026-09-08T10:00:00Z','2026-09-01T10:00:00Z']),
      race('Next week',['2026-09-14T10:00:00Z']),
      race('Soonest',['2026-09-07T12:00:00Z'])
    ],'upcoming',Date.parse('2026-09-07T08:00:00Z'));
  })()`);
  assert.deepEqual(
    Array.from(result, (g: any) => g.label),
    ['Cette semaine', 'La semaine prochaine', 'Plus tard en septembre', 'octobre']
  );
  assert.deepEqual(
    Array.from(result[0].items, (x: any) => x.event.name),
    ['Soonest', 'Multiple']
  );
});

test('archive uses the last departure start and sorts newest starts first', () => {
  const h = scheduleHarness();
  const result = h.run(`(() => {
    const now=Date.parse('2026-09-07T12:00:00Z');
    const race=(name,start,durationHours)=>({name,durationHours,departures:[{startsAt:Date.parse(start)}]});
    const source=[race('Old','2026-09-02T00:00:00Z',6),race('Running','2026-09-07T00:00:00Z',24),race('Just finished','2026-09-07T06:00:00Z',6),{name:'Undated',departures:[]}];
    return {active:groupEvents(source,'upcoming',now),archive:groupEvents(source,'archived',now)};
  })()`);
  assert.equal(result.active[0].label, 'Dates à confirmer');
  assert.deepEqual(
    Array.from(result.archive[0].items, (x: any) => x.event.name),
    ['Just finished', 'Running', 'Old']
  );
});

test('agenda handles Paris midnight, Sunday to Monday, DST and new year', () => {
  const h = scheduleHarness();
  const group = (now, date) =>
    h.run(`groupEvents([{name:'Race',departures:[{startsAt:Date.parse('${date}')}]}],'upcoming',Date.parse('${now}'))[0].label`);
  assert.equal(group('2026-09-06T21:30:00Z', '2026-09-06T22:30:00Z'), 'La semaine prochaine');
  assert.equal(group('2026-09-06T22:15:00Z', '2026-09-07T12:00:00Z'), 'Cette semaine');
  assert.equal(group('2026-10-25T00:30:00Z', '2026-10-25T23:30:00Z'), 'La semaine prochaine');
  assert.equal(group('2026-12-20T12:00:00Z', '2027-01-15T12:00:00Z'), 'janvier 2027');
});

test('Course produit directement l’interface finale', () => {
  const eventView = read('front/app/event-view.ts');
  const crews = read('front/app/crews.ts');
  hasCode(eventView, /race-head/);
  hasCode(eventView, /raceDateBlock\(event/);
  hasCode(eventView, /renderPlanning\(event/);
  lacksCode(eventView, /renderMyRace/);
  hasCode(eventView, /departure-fold/);
  hasCode(eventView, /Modifier mon inscription/);
  hasCode(eventView, /Inscrire un autre pilote/);
  hasCode(eventView, /departure-participation-section/);
  hasCode(crews, /ux-course-pilots/);
  hasCode(crews, /ux-course-crews-block/);
});

test('la page événement garde les actions événement séparées des actions équipage', () => {
  const eventView = read('front/app/event-view.ts');
  const crews = read('front/app/crews.ts');
  lacksCode(eventView, /Retour aux événements/);
  hasCode(eventView, /race-header-actions/);
  hasCode(crews, /crew-section-create/);
  // Background refresh replaced the manual "Actualiser" button; sharing comes first.
  lacksCode(eventView, /button\('refresh'/);
  const layout = compact(eventView);
  const share = layout.indexOf("button('share-event','Copierlelien'");
  const edit = layout.indexOf("button('edit-event','Modifierl’événement'");
  const remove = layout.indexOf("button('delete-event',`${trash}<span>Supprimerl’événement</span>`");
  // Deletion is a discreet red link, not a button with the same weight as the others.
  hasCode(eventView, /<span>Supprimer l’événement<\/span>`,`data-id="\$\{event\.id\}"`,'danger-link'\)/);
  assert.ok(share >= 0 && edit >= 0 && remove > edit);
  hasCode(eventView, /race-actions-menu/);
  lacksCode(eventView, /event-create-crew/);
});

test('les actions du départ restent compactes et contextualisées', () => {
  const eventView = read('front/app/event-view.ts');
  const css = read('styles/event-polish.css');
  hasCode(eventView, /ux-summary-registration-actions/);
  hasCode(eventView, /ux-summary-registration-toggle/);
  hasCode(eventView, /ux-summary-registration-other/);
  lacksCode(eventView, /ux-summary-create-crew/);
  hasCode(eventView, /data-crew-builder-open/);
  assert.match(css, /\.ux-summary-registration-actions/);
  assert.doesNotMatch(css, /\.ux-summary-create-crew/, 'no style left for a button the page no longer has');
});

test('le compte déconnecté garde Aide et Discord alignés horizontalement et explicite OAuth', () => {
  const account = read('front/account-menu.ts');
  const css = read('styles/account-menu.css');
  const game = read('game.html');
  hasCode(account, /account-disconnected-actions/);
  hasCode(account, /account-oauth-trust/);
  hasCode(account, /Discord OAuth/);
  hasCode(account, /aucun mot de passe transmis à Endurance Manager/);
  assert.match(css, /\.account-disconnected-actions\s*\{[^}]*display:\s*flex/s);
  assert.match(css, /white-space:\s*nowrap/);
  assert.match(game, /account-menu\.css\?v=4-oauth-trust/);
});

test('inscrire un autre pilote reste réservé à un compte connecté', () => {
  const eventView = read('front/app/event-view.ts');
  // "Inscrire un autre pilote": the Discord roles with this permission in the community.
  hasCode(eventView, /can\('manage_registrations'\)\?button\('new-registration','Inscrire un autre pilote'/);
});

test('Équipages est intégré directement dans chaque départ avec actions pilote contextuelles', () => {
  const crews = read('front/app/crews.ts');
  const eventView = read('front/app/event-view.ts');
  lacksCode(eventView, /event-section','Équipages'/);
  hasCode(eventView, /renderPilots\(event,departure,\{crewAction:crewButton/);
  hasCode(eventView, /Créer un équipage/);
  hasCode(eventView, /data-crew-builder-open/);
  hasCode(crews, /crew-tile/);
  hasCode(crews, /crew-card-shell/);
  hasCode(crews, /crew\.canManage/);
  hasCode(crews, /button\('crew-entered'/);
  hasCode(crews, /button\('join-crew','Rejoindre'/);
  hasCode(crews, /button\('leave-crew','Quitter'/);
  hasCode(crews, /button\('edit-crew','Gérer'/);
  lacksCode(crews, /crew\.ownedByMe\?'Gérer':'Modifier'/);
  hasCode(read('front/app/crew-head.ts'), /logo\(crew\.category\)/);
});

test('l’aide décrit les 5 autorisations et les écrans actuels', () => {
  const help = read('help.ts');
  // The five permissions of a Discord role (server/access.ts), no more « organisateur ».
  for (const key of ['endurance', 'solo_open', 'solo_safe', 'crews', 'admin']) hasCode(help, new RegExp(`\\['${key}', L\\(`));
  lacksCode(help, /[Oo]rganisateur|Créer des courses|Gérer toutes les courses/);
  // No more entries without an account.
  lacksCode(help, /lien personnel|sans compte/);
  // The help follows the current screens: one-click entry, Absent, step windows, the 4 parts of Administration.
  hasCode(help, /<strong>M’inscrire<\/strong>/);
  hasCode(help, /<strong>Absent<\/strong>/);
  hasCode(help, /4 étapes/);
  hasCode(help, /en 4 parties/);
  lacksCode(help, /Actualiser/);
});

test('chaque capture de l’aide existe et aucune ancienne capture ne traîne', async () => {
  const {readdirSync} = await import('node:fs');
  const help = read('help.ts');
  const used = new Set([...help.matchAll(/helpScreenshot\('([a-z-]+)'/g)].map(match => match[1]));
  const files = new Set(
    readdirSync(new URL('../images/help/', import.meta.url))
      .filter(name => name.endsWith('.jpg'))
      .map(name => name.replace(/\.jpg$/, ''))
  );
  for (const name of used) assert.ok(files.has(name), `images/help/${name}.jpg is missing`);
  for (const name of files) assert.ok(used.has(name), `images/help/${name}.jpg is not used by the help`);
});

test('les cartes pilotes et équipages utilisent les vrais logos de catégorie', () => {
  const registration = read('front/app/registration.ts');
  const crews = read('front/app/crews.ts');
  const css = read('styles/registration-sharing.css');
  hasCode(registration, /pilot-category-logo[^`]*\$\{cats\.length\?cats\.map\(\(category: string\)=>logo\(category\)\)\.join\(''\):'—'\}/);
  lacksCode(registration, /pilot-category-text/);
  hasCode(read('front/app/crew-head.ts'), /\$\{logo\(crew\.category\)\}/);
  assert.match(css, /\.pilot-main \.pilot-category-logo \.category-logo/);
});

test('le formulaire inscription est unique et compact', () => {
  const registration = read('front/app/registration.ts');
  hasCode(registration, /registration-identity-grid/);
  hasCode(registration, /Coéquipiers souhaités/);
  hasCode(registration, /TOUTE LA COURSE/);
  lacksCode(registration, /button\('availability','INDISPONIBLE'/);
  hasCode(registration, /renderAvailabilityTimeline\(\{departure,duration,status:stateDraft\.status,interactive:true/);
  hasCode(registration, /pilot-category-logo/);
});

test('Mes inscriptions reprend la carte de course et les frises d’équipage', () => {
  const entries = read('front/app/entries-view.ts');
  hasCode(entries, /native-my-entry-card race-card/);
  hasCode(entries, /Mes inscriptions personnelles/);
  hasCode(entries, /Inscriptions que je gère/);
  lacksCode(entries, /Cherchent un équipage/);
  hasCode(entries, /departureDateBlock\(departure\)/);
  hasCode(entries, /crewAvailability\(event,departure,members\)/);
  hasCode(entries, /my-entry-availability/);
  hasCode(entries, /categories\[crew\.category\]\?\.css/);
});

test('les blocs dépliables ont un identifiant pour que le rafraîchissement automatique les garde ouverts', () => {
  const refresh = read('front/app/auto-refresh.ts');
  hasCode(refresh, /\[selector,details\.open\]/);
  hasCode(read('front/app/entries-view.ts'), /<details class="my-entry-availability" id="entry-hours-\$\{esc\(reg\.id\)\}"/);
  hasCode(read('front/app/crews.ts'), /<details class="free-pilot-menu" id="pilot-menu-/);
  hasCode(read('front/app/event-view.ts'), /<details class="departure-fold[^>]*id="departure-\$\{departure\.id\}"/);
});

test('no remains of the entries without an account (personal link) in the site', async () => {
  const {readdirSync, readFileSync} = await import('node:fs');
  const files = readdirSync(new URL('../front/app/', import.meta.url)).filter(name => /\.(mjs|ts)$/.test(name));
  for (const name of files) {
    const code = readFileSync(new URL(`../front/app/${name}`, import.meta.url), 'utf8');
    lacksCode(code, /showRecoveryLink|recoveryLink|guest-link|\/api\/guest\//, name);
  }
});

test('several starts at once: the ticked days of a week times the ticked hours', async () => {
  const {weekDates, bulkStarts, addDays} = await import('../shared/start-times.ts');
  assert.deepEqual(
    weekDates('2026-10-30'),
    ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01'],
    'Monday to Sunday'
  );
  assert.deepEqual(weekDates('2026-11-01')[0], '2026-10-26', 'a Sunday belongs to the week before');
  assert.equal(addDays('2026-10-30', 7), '2026-11-06');
  const starts = bulkStarts(['2026-10-31', '2026-10-30'], ['22', '10', '14'], '30');
  assert.equal(starts.length, 6);
  assert.deepEqual(starts.slice(0, 3), [
    {date: '2026-10-30', time: '10:30'},
    {date: '2026-10-30', time: '14:30'},
    {date: '2026-10-30', time: '22:30'}
  ]);
  hasCode(read('front/app/actions.ts'), /case 'bulk-departures'/);
});

test('race page: a race over several days shows its starts as a planning, one column per day', async () => {
  const {raceDays} = await import('../shared/start-times.ts');
  const at = (date, time) => Date.parse(`${date}T${time}:00+02:00`);
  const starts = [
    ['2026-10-17', '14:00'],
    ['2026-10-16', '22:00'],
    ['2026-10-16', '02:00'],
    ['2026-10-18', '00:30'],
    ['2026-10-17', '02:00']
  ].map(([date, time], index) => ({id: `d${index}`, date, time, startsAt: at(date, time)}));
  const days = raceDays(starts);
  assert.deepEqual(
    days.map(day => day.key),
    ['2026-10-16', '2026-10-17', '2026-10-18'],
    'days in Paris time, in order'
  );
  assert.deepEqual(
    days[0].items.map(item => item.departure.time),
    ['02:00', '22:00'],
    'starts of a day in order'
  );
  assert.equal(days[1].items[1].index, 0, 'each start keeps its place in the race (its number)');
  assert.deepEqual(raceDays(starts.slice(1, 3)), [], 'a single day keeps the list of starts');
  assert.equal(raceDays(starts.slice(1, 3), {minDays: 1}).length, 1, 'the event page shows a single day as a planning too');
  assert.deepEqual(raceDays([...starts, {id: 'tbd', tbd: true, startsAt: null}]), [], 'a start to define keeps the list');
  const view = readFileSync(new URL('../front/app/event-view.ts', import.meta.url), 'utf8');
  hasCode(view, /planningDays\(event\)/);
  const planning = readFileSync(new URL('../front/app/planning.ts', import.meta.url), 'utf8');
  hasCode(planning, /id="departure-\$\{departure\.id\}"/, 'a start keeps its id: registration, auto-refresh and links find it');
});
