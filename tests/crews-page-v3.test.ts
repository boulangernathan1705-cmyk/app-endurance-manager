import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compact, hasCode} from './source.ts';

const page = await readFile(new URL('../front/app/crews-page.ts', import.meta.url), 'utf8');

test('Équipages page: « Inscrit dans LMU » is set and taken back in one click, without confirmation', () => {
  const lock = compact(page).split("if(action==='crews-entered')")[1].slice(0, 400);
  assert.match(lock, /PATCH',\{gameEntered:target\.dataset\.entered!=='1'/);
  assert.doesNotMatch(lock, /confirm\(/);
});

test('Équipages page: gauge, coverage, pilot details and a saved category filter', () => {
  hasCode(page, /pilotes placés/);
  hasCode(page, /Personne \$\{holes\.join/);
  hasCode(page, /pilotNote\(regs\)/);
  hasCode(page, /CATS_KEY='em-crews-categories'/);
});
