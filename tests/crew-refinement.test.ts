import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hasCode, lacksCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Course rend directement les équipages et pilotes du départ sur une seule page', () => {
  const crews = read('front/app/crews.ts');
  const eventView = read('front/app/event-view.ts');
  hasCode(crews, /crew-tile/);
  lacksCode(crews, /Fermé|Ouvert/);
  hasCode(crews, /Cherchent un équipage/);
  hasCode(crews, /ux-course-crews-body/);
  hasCode(eventView, /renderPilots\(event,departure/);
  lacksCode(eventView, /event-section-tabs/);
  lacksCode(crews, /MutationObserver/);
});

test('un pilote peut rejoindre quitter gérer et supprimer son équipage depuis la vue course', () => {
  const crews = read('front/app/crews.ts');
  const actions = read('front/app/actions.ts');
  hasCode(crews, /button\('join-crew','Rejoindre'/);
  hasCode(crews, /button\('leave-crew','Quitter'/);
  hasCode(crews, /button\('edit-crew','Gérer'/);
  lacksCode(crews, /crew\.ownedByMe\?'Gérer':'Modifier'/);
  hasCode(crews, /button\('delete-crew',.*<span>Supprimer<\/span>/);
  hasCode(crews, /danger-link crew-delete-button/);
  hasCode(crews, /crew\.canManage/);
  hasCode(crews, /crew\.gameEntered/);
  hasCode(actions, /case 'join-crew'/);
  hasCode(actions, /case 'leave-crew'/);
  hasCode(actions, /case 'delete-crew'/);
});

test('création et modification utilisent le même éditeur équipage contextualisé au départ', () => {
  const builder = read('crew-builder.ts');
  const crews = read('front/app/crews.ts');
  hasCode(builder, /async function openBuilder\(crewId = null, preferredDepartureId = '', preset: Row = \{\}\)/);
  hasCode(builder, /mode:'edit'/);
  hasCode(builder, /mode:'create'/);
  hasCode(builder, /Créer mon équipage/);
  hasCode(builder, /Responsable de l’équipage/);
  hasCode(builder, /found\.crew\.canManage/);
  hasCode(builder, /const data = create\.dataset;/);
  hasCode(builder, /\[data-action="edit-crew"\]/);
  hasCode(crews, /crew-section-create/);
  lacksCode(builder, /MutationObserver/);
});

test('la responsabilité d’équipage vient de la migration 0016, jamais d’un contrôle à chaque démarrage du worker', () => {
  const wrapper = read('server/worker-with-migrations.ts');
  const dev = read('wrangler.jsonc');
  const prod = read('wrangler.prod.jsonc');
  // The deployment applies the migrations first: no database call spent on the schema at each cold start.
  lacksCode(wrapper, /PRAGMA table_info|ALTER TABLE|CREATE (TABLE|INDEX)/);
  assert.match(read('migrations/0016_crew_ownership.sql'), /ALTER TABLE crews ADD COLUMN owner_user_id/);
  assert.match(dev, /server\/worker-with-migrations\.ts/);
  assert.match(prod, /server\/worker-with-migrations\.ts/);
});

test('le rendu principal publie des événements explicites au lieu d’observer le DOM', () => {
  const core = read('front/app/core.ts');
  const homeView = read('front/app/home-view.ts');
  const router = read('front/app/router.ts');
  const timeline = read('front/timeline-colors.ts');
  hasCode(core, /endurance:render/);
  hasCode(core, /endurance:nav/);
  hasCode(homeView, /addEventListener\('endurance:render'/);
  hasCode(router, /addEventListener\('endurance:render'/);
  hasCode(timeline, /addEventListener\('endurance:render'/);
});
