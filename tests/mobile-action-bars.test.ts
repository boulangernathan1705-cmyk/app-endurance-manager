import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('les barres mobiles d’action restent au-dessus du menu bas avec marge safe-area', () => {
  const spaces = read('styles/spaces.css');
  assert.match(
    spaces,
    /body\.has-tab-bar\s+\.sp-save\s*\{\s*z-index:\s*60;\s*bottom:\s*calc\(76px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);\s*\}/
  );
  assert.match(spaces, /body\.has-tab-bar\s+\.sp-page:has\(\.sp-save:not\(\[hidden\]\)\)\s*\{\s*padding-bottom:\s*204px;\s*\}/);

  const planning = read('styles/pages/planning.css');
  assert.match(planning, /\.plan-bar\s*\{[^}]*bottom:\s*calc\(76px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/);

  const crews = read('styles/pages/crew-organisers.css');
  assert.match(crews, /\.crews-place\s*\{[^}]*bottom:\s*calc\(74px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/);
});
