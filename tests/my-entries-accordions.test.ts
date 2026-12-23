import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hasCode, lacksCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Mes inscriptions reste personnelle, avec disponibilités dépliables et accès ciblés', () => {
  const view = read('front/app/entries-view.ts');
  hasCode(view, /my-entry-availability/);
  hasCode(view, /Mon équipage/);
  hasCode(view, /registrationId:reg.id/);
  hasCode(view, /my-managed-entries/);
  lacksCode(view, /Autres équipages|Cherchent un équipage|my-entry-collective/);
  lacksCode(view, /<details class="native-my-entry-card/);
});

test('les modules internes sont importés sous une seule adresse (pas de doublon ?v=)', () => {
  const actions = read('front/app/actions.ts');
  hasCode(actions, /from '\.\/entries-view\.ts'/);
  lacksCode(actions, /\.(mjs|ts)\?v=/);
});
