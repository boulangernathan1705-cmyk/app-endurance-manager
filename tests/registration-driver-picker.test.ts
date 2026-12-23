import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hasCode} from './source.ts';

const registration = readFileSync(new URL('../front/app/registration.ts', import.meta.url), 'utf8');

test('inscrire un autre pilote demande d’abord de choisir un pilote', () => {
  hasCode(registration, /Choose a driver':'Choisir un pilote/);
  hasCode(registration, /value="__manual__"/);
  hasCode(registration, /Other driver':'Autre pilote/);
  hasCode(registration, /manualOther=field\.value==='__manual__'/);
  hasCode(registration, /!draft\.participantUserId&&!draft\.manualOther\)throw Error\('Choisis un pilote\.'/);
});
