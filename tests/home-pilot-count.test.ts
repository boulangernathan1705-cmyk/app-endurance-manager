import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compact, hasCode, lacksCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('la carte événement compte les pilotes par catégorie, sans répéter un total', () => {
  const home = read('front/app/home-view.ts');
  hasCode(home, /const categoryCounts=solo\?null:eventCategoryCounts\(event\)/);
  assert.equal((compact(home).match(/eventBadge\(category,categoryCounts!\.get\(category\),game\)/g) || []).length, 2);
  lacksCode(home, /class="event-pilot-count"/);
});
