import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {translateTextForLocale, localeTag, ensureEnglishLoaded} from '../front/i18n.ts';
import {translateExtendedTextForLocale} from '../front/i18n-content.ts';
import {hasCode, lacksCode} from './source.ts';

await ensureEnglishLoaded();

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('les libellés principaux existent en anglais', () => {
  assert.equal(translateTextForLocale('Événements', 'en'), 'Events');
  assert.equal(translateTextForLocale('Départs passés', 'en'), 'Past starts');
  assert.equal(translateTextForLocale('3 pilotes inscrits', 'en'), '3 registered drivers');
  assert.equal(translateTextForLocale('Inscrit dans LMU', 'en'), 'Entered in LMU');
  assert.equal(translateTextForLocale('Événements', 'fr'), 'Événements');
});

test('les compteurs dynamiques et libellés de course sont traduits sans reste français', () => {
  assert.equal(translateTextForLocale('1 inscrit', 'en'), '1 driver');
  assert.equal(translateTextForLocale('2 inscrits', 'en'), '2 drivers');
  assert.equal(translateTextForLocale('2 équipages engagés', 'en'), '2 crews entered');
  assert.equal(translateTextForLocale('Championnat iRacing', 'en'), 'iRacing Championship');
  assert.equal(translateTextForLocale('12h', 'en'), '12:00');
  assert.equal(translateTextForLocale('12h30', 'en'), '12:30');
});

test('la version française normalise les libellés incohérents ou fautifs', () => {
  assert.equal(translateTextForLocale('Special event', 'fr'), 'Événement spécial');
  assert.equal(translateTextForLocale('Ajouter un évènement', 'fr'), 'Ajouter un événement');
  assert.equal(translateTextForLocale('Pilote souhaité', 'fr'), 'Coéquipier souhaité');
  assert.equal(translateTextForLocale('Pseudo du pilote souhaité', 'fr'), 'Pseudo du coéquipier souhaité');
  assert.equal(
    translateTextForLocale('Les dates et heures sont saisies en heure de Paris.', 'fr'),
    'Les dates et heures sont saisies à l’heure de Paris.'
  );
});

test('les dialogues dynamiques sont traduisibles en anglais', () => {
  assert.equal(translateTextForLocale('Marquer « Inscrit dans LMU »', 'en'), 'Mark “Entered in LMU”');
  assert.equal(translateTextForLocale('Absent 15h–18h', 'en').startsWith('Away '), true);
  assert.equal(
    translateTextForLocale('Supprimer « ALPHA01 » et toutes ses inscriptions ? Cette suppression est définitive.', 'en'),
    'Delete “ALPHA01” and all its entries? This action is permanent.'
  );
});

test('les écrans avancés et contenus longs ont une couverture anglaise cohérente', () => {
  assert.equal(translateExtendedTextForLocale('FORMATION D’ÉQUIPAGE', 'en'), 'CREW SETUP');
  assert.equal(translateExtendedTextForLocale('Aucun pilote sélectionné.', 'en'), 'No driver selected.');
  assert.equal(translateExtendedTextForLocale('2 h de course ne sont pas encore couvertes.', 'en'), '2 race hours are still not covered.');
  assert.equal(translateExtendedTextForLocale('1 h de course n’est pas encore couverte.', 'en'), '1 race hour is still not covered.');
  assert.equal(
    translateExtendedTextForLocale('Équipage « ALPHA01 » créé. 2 autre(s) inscription(s) des pilotes ont été retirées.', 'en'),
    'Crew “ALPHA01” created. 2 other entries were removed for these pilots.'
  );
  assert.equal(translateExtendedTextForLocale('Consulter les événements', 'en'), 'Browse events');
  assert.equal(translateExtendedTextForLocale('Politique de confidentialité', 'en'), 'Privacy policy');
  assert.equal(translateExtendedTextForLocale('Crédits des cartes de circuits', 'en'), 'Circuit map credits');
  assert.equal(translateExtendedTextForLocale('2. Données traitées', 'en'), '2. Data processed');
});

test('la locale anglaise utilise un format britannique cohérent avec les heures 24 h', () => {
  assert.equal(localeTag('en'), 'en-GB');
  assert.equal(localeTag('fr'), 'fr-FR');
});

test('le build injecte le socle de traduction et réserve les dictionnaires anglais à la locale anglaise', () => {
  const build = read('scripts/build.ts');
  hasCode(build, /front\/i18n\.mjs/);
  lacksCode(build, /src="\/front\/i18n-content\.mjs"/);
  lacksCode(build, /src="\/front\/i18n-en\.mjs"/);
  hasCode(read('front/i18n.ts'), /if\(locale==='en'\)void import\('\.\/i18n-content\.ts'\)/);
  hasCode(read('front/i18n.ts'), /import\('\.\/i18n-en\.ts'\)/);
  lacksCode(read('front/i18n.ts').replace(/\/\/.*$/gm, ''), /\bawait\b/);
  assert.doesNotMatch(read('front/context-help.ts'), /^import\s+.*context-help-content\.ts/m);
  hasCode(read('front/context-help.ts'), /import\('\.\/context-help-content\.ts'\)/);
  hasCode(build, /privacy\.html/);
  hasCode(build, /circuit-credits\.html/);
});

test('les dates applicatives utilisent la locale sélectionnée', () => {
  hasCode(read('front/schedule.ts'), /localeTag\(\)/);
  // Dates are formatted in one module, with the selected locale, and used by every page.
  hasCode(read('front/dates.ts'), /Intl\.DateTimeFormat\(localeTag\(\)/);
  for (const file of ['front/app/home-view.ts', 'front/app/entries-view.ts', 'front/app/event-view.ts', 'crew-builder.ts'])
    hasCode(read(file), /dates\.ts/);
});

test('le sélecteur traduit aussi les confirmations natives en anglais', () => {
  const i18n = read('front/i18n.ts');
  hasCode(i18n, /installNativeDialogTranslation/);
  hasCode(i18n, /globalThis\.confirm=message=>nativeConfirm\(translateTextForLocale\(message,'en'\)\)/);
});

test('accueil, vue Liste et page Équipages traduits en anglais', () => {
  for (const [fr, en] of [
    ['Liste', 'List'],
    ['Mois', 'Month'],
    ['Filtres', 'Filters'],
    ['Mes courses', 'My races'],
    ['Ajouter', 'Add'],
    ['Semaine suivante', 'Next week'],
    ['du 23 novembre au 29 novembre', '23 November to 29 November'],
    ['À former · 3', 'To form · 3'],
    ['Ajouter Jules Martin à un équipage', 'Add Jules Martin to a crew'],
    ['3 à placer', '3 to place'],
    ['Placer Jules Martin en GT3 ?', 'Place Jules Martin in GT3?'],
    ['Jules Martin rejoint Team Dune', 'Jules Martin joins Team Dune'],
    ['+ Créer un équipage', '+ Create a crew'],
    ['fin 21h30', 'ends 21h30'],
    ['1 équipage · 2 pilotes', '1 crew · 2 drivers'],
    ['5 équipages · 24 pilotes', '5 crews · 24 drivers'],
    ['Personne 17h–18h', 'Nobody 17h–18h']
  ])
    assert.equal(translateTextForLocale(fr, 'en'), en);
  assert.equal(translateTextForLocale('Liste', 'fr'), 'Liste');
});
