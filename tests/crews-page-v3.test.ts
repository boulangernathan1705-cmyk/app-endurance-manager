import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const page=await readFile(new URL('../front/app/crews-page.ts',import.meta.url),'utf8');

test('Équipages page: « Inscrit dans LMU » is set and taken back in one click, without confirmation',()=>{
  const lock=page.slice(page.indexOf("if(action==='crews-entered')"),page.indexOf("if(action==='crews-entered')")+400);
  assert.match(lock,/PATCH',\{gameEntered:target\.dataset\.entered!=='1'/);
  assert.doesNotMatch(lock,/confirm\(/);
});

test('Équipages page: gauge, coverage, pilot details and a saved category filter',()=>{
  assert.match(page,/pilotes placés/);
  assert.match(page,/Personne \$\{holes\.join/);
  assert.match(page,/pilotNote\(regs\)/);
  assert.match(page,/CATS_KEY='em-crews-categories'/);
});
