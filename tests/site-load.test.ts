import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hasCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a page left open without a gesture stops refreshing, and catches up at the first gesture', () => {
  hasCode(read('front/idle.ts'), /IDLE_AFTER_MS=15\*60000/);
  const refresh = read('front/app/auto-refresh.ts');
  hasCode(refresh, /document\.hidden\|\|isIdle\(\)/);
  hasCode(refresh, /onWake\(catchUp\)/);
  const bell = read('front/notifications.ts');
  hasCode(bell, /document\.hidden \|\| isIdle\(\)/);
  hasCode(bell, /onWake\(catchUp\)/);
  hasCode(bell, /const RETURN_STALE_MS = 20000/);
  hasCode(bell, /if \(age < 0 \|\| age >= RETURN_STALE_MS\) void load\(\)/);
  hasCode(bell, /setInterval\(load, REFRESH_MS\)/);
});

test('the build lists every module of a page as a preload', () => {
  const build = read('scripts/build.ts');
  hasCode(build, /rel="modulepreload"/);
  hasCode(build, /'lmu\/index\.html', 'iracing\/index\.html'/);
});
