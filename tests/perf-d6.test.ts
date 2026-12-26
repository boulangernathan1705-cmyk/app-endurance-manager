import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {hasCode, lacksCode} from './source.ts';

const read = (file: string) => fs.readFileSync(file, 'utf8');

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

test('D6: /api/participants is loaded lazily and excluded from launch reads', () => {
  const core = read('front/app/core.ts');
  const gameContext = read('front/game-context.ts');
  hasCode(core, /export async function ensureParticipants\(\): Promise<Row\[\]>/);
  lacksCode(core, /always:\[paths\.upcoming,'\/api\/participants'/);
  hasCode(gameContext, /if \(path === '\/api\/participants'\) continue;/);
});

test('D6: Time Attack background polling sends active=1&knownMonth= and merges delta payload', () => {
  const core = read('front/app/core.ts');
  hasCode(core, /\/api\/time-attack\?active=1&knownMonth=\$\{encodeURIComponent\(knownMonth\)\}/);
  hasCode(core, /if \(timeAttackData\?\.activeOnly && state\.timeAttackData && !state\.timeAttackData\.error\)/);
});

test('D6: admin modules preview uses the small GT3 thumbnail', () => {
  const modules = read('front/admin/modules.ts');
  assert.ok(modules.includes('/images/category-small/GT3.webp'));
  assert.ok(!modules.includes('/images/GT3.webp'));
});

test('D6: pit-wall, live-page and countdowns pause when the tab is hidden', () => {
  const pitWall = read('front/pit-wall.ts');
  const livePage = read('front/live-page.ts');
  const actions = read('front/app/actions.ts');
  hasCode(pitWall, /function drawCurves\(feed: Row\) \{\s*if \(document\.hidden \|\| !shown\(\)\) return;/);
  hasCode(pitWall, /if \(canvas\.width !== targetWidth \|\| canvas\.height !== targetHeight\)/);
  hasCode(pitWall, /cancelAnimationFrame\(glideId\)/);
  hasCode(pitWall, /if \(!view\.started \|\| document\.hidden \|\| !shown\(\)/);
  hasCode(livePage, /cancelAnimationFrame\(glideId\)/);
  hasCode(livePage, /if \(!document\.hidden && current\(\)\) render\(\);/);
  hasCode(actions, /if \(!document\.hidden\) updateCountdowns\(\);/);
});

test('D6: build filters doc files from public/images/ and sets long cache headers', () => {
  const build = read('scripts/build.ts');
  hasCode(build, /filter: path => !\/\\\.\(\?:md\|txt\|json\)\$\/i\.test\(path\)/);
  for (const prefix of [
    '/images/brands/*',
    '/images/memo-cars/*',
    '/images/category-small/*',
    '/images/endurance-manager-banner.webp',
    '/images/endurance-manager-banner-mobile.webp'
  ]) {
    assert.ok(build.includes(prefix), `missing cache rule for ${prefix}`);
  }
  if (fs.existsSync('public/images')) {
    const leaked = walk('public/images').filter(file => /\.(?:md|txt|json)$/i.test(file));
    assert.deepEqual(leaked, []);
  }
});
