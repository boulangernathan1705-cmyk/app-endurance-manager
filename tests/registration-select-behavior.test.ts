import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hasCode, lacksCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('inscrire un autre pilote n’ouvre pas automatiquement la liste des pilotes', () => {
  const behavior = read('front/registration-select-behavior.ts');
  const registration = read('front/app/registration.ts');
  const html = read('game.html');

  hasCode(behavior, /ux-summary-registration-other\[data-action="new-registration"\]/);
  lacksCode(behavior, /\.focus\s*\(/);
  hasCode(registration, /Choose a driver.*Choisir un pilote/);
  hasCode(registration, /Other driver.*Autre pilote/);
  assert.match(html, /registration-select-behavior\.mjs\?v=1/);
});
