import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url),'utf8');

test('Mes inscriptions reste personnelle, avec disponibilités dépliables et accès ciblés',()=>{
  const view=read('front/app/entries-view.ts');
  assert.match(view,/my-entry-availability/);
  assert.match(view,/Mon équipage/);
  assert.match(view,/registrationId:reg.id/);
  assert.match(view,/my-managed-entries/);
  assert.doesNotMatch(view,/Autres équipages|Cherchent un équipage|my-entry-collective/);
  assert.doesNotMatch(view,/<details class="native-my-entry-card/);
});

test('les modules internes sont importés sous une seule adresse (pas de doublon ?v=)',()=>{
  const actions=read('front/app/actions.ts');
  assert.match(actions,/from '\.\/entries-view\.ts'/);
  assert.doesNotMatch(actions,/\.(mjs|ts)\?v=/);
});
