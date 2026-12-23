import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, access} from 'node:fs/promises';
import {hasCode, lacksCode} from './source.ts';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('le build produit les deux espaces simulateurs et Cloudflare conserve les URLs avec slash', async () => {
  const [build, wrangler, home, hub, homeView] = await Promise.all([
    read('scripts/build.ts'),
    read('wrangler.jsonc'),
    read('index.html'),
    read('front/game-hub.ts'),
    read('front/app/home-view.ts')
  ]);

  hasCode(build, /lmu\/index\.html/);
  hasCode(build, /iracing\/index\.html/);
  assert.equal(JSON.parse(wrangler).assets.html_handling, 'auto-trailing-slash');
  assert.match(home, /href="\/lmu\/"/);
  assert.match(home, /href="\/iracing\/"/);
  hasCode(homeView, /mainNavigation\(state,activeGame\)/);
  hasCode(await read('front/account-menu.ts'), /mainNavigation\(session,sim\)/);
  lacksCode(homeView, /function gameLink/);
});

test('la base commune rend les inscriptions sans interface parallèle', async () => {
  const [app, game, registration, eventView] = await Promise.all([
    read('app.ts'),
    read('game.html'),
    read('front/app/registration.ts'),
    read('front/app/event-view.ts')
  ]);

  assert.match(app, /front\/app\/actions\.ts/);
  hasCode(registration, /function renderRegistrationWorkspace\(event: RaceEvent,departure: Departure\)/);
  hasCode(registration, /function renderRegistrationForm\(event: RaceEvent,departure: Departure,stateDraft=draftFor\(departure\)\)/);
  hasCode(eventView, /Inscrire un autre pilote/);
  assert.doesNotMatch(
    game,
    /front\/registration-sharing\.mjs|ux-refinement\.js|crew-accordion\.js|front\/crew-controls\.mjs|front\/layout-polish\.mjs|front\/course-crew-flatten\.mjs|front\/my-entries-native\.mjs/
  );
});

test('les scripts actifs ne dépendent plus de MutationObserver ni d’un proxy global fetch', async () => {
  const paths = [
    'app.ts',
    'front/app/actions.ts',
    'front/app/core.ts',
    'front/app/registration.ts',
    'front/app/crews.ts',
    'front/app/event-view.ts',
    'front/app/router.ts',
    'front/app/auto-refresh.ts',
    'front/timeline-colors.ts',
    'crew-builder.ts'
  ];
  const sources = await Promise.all(paths.map(read));
  for (const [index, source] of sources.entries()) {
    lacksCode(source, /MutationObserver/, `${paths[index]} ne doit pas observer le DOM`);
  }
  const context = await read('front/game-context.ts');
  lacksCode(context, /globalThis\.fetch\s*=/);
});

test('les anciens scripts métier ont réellement disparu du dépôt', async () => {
  const legacy = [
    'crew-accordion.js',
    'ux-refinement.js',
    'front/crew-controls.mjs',
    'front/pilot-display.mjs',
    'front/layout-polish.mjs',
    'front/course-crew-flatten.mjs',
    'front/my-entries-native.mjs',
    'front/app/entries-view.ts',
    'front/home-event-card.mjs',
    'front/circuit-sources.mjs',
    'front/event-entry-state.mjs',
    'front/help-loader.mjs'
  ];
  for (const path of legacy) {
    await assert.rejects(access(new URL(`../${path}`, import.meta.url)), undefined, `${path} doit être supprimé`);
  }
});

test('les modules internes sont importés sous une seule adresse (pas de doublon ?v=)', async () => {
  lacksCode(await read('front/app/actions.ts'), /\.(mjs|ts)\?v=/);
});

test('the shared CSS bundle ends with the ux-refresh layer', async () => {
  const build = await read('scripts/build.ts');
  hasCode(build, /FINAL_LAYER = 'styles\/ux-refresh\.css'/);
  hasCode(build, /\.sort\(\(a, b\) => Number\(a === FINAL_LAYER\) - Number\(b === FINAL_LAYER\)\)/);
});
