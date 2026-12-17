import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {posix} from 'node:path';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

function walkCss(dir) {
  const out = [];
  for (const entry of readdirSync(new URL(dir + '/', root), {withFileTypes: true})) {
    const next = posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkCss(next));
    else if (entry.name.endsWith('.css')) out.push(next);
  }
  return out.sort();
}

function measure(path) {
  const css = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
  return {
    hex: (css.match(/#[0-9a-f]{3,8}(?![\w-])/gi) || []).length,
    functions: (css.match(/\b(?:rgba?|hsla?)\(/gi) || []).length,
    important: (css.match(/!\s*important\b/gi) || []).length
  };
}

// Per-file anti-regression ceilings across every stylesheet in styles/ (tokens.css is the token source).
// Lower a ceiling as debt is removed; any new stylesheet added under styles/ defaults to {hex:0, functions:0, important:0}.
const budgets = {
  'styles/account-menu.css': {hex: 22, functions: 23, important: 2},
  'styles/admin.css': {hex: 25, functions: 0, important: 10},
  'styles/application.css': {hex: 91, functions: 4, important: 0},
  'styles/banner-media.css': {hex: 3, functions: 8, important: 0},
  'styles/brand-theme.css': {hex: 22, functions: 1, important: 0},
  'styles/charte.css': {hex: 0, functions: 1, important: 0},
  'styles/circuit-sources.css': {hex: 0, functions: 0, important: 23},
  'styles/combos.css': {hex: 26, functions: 10, important: 14},
  'styles/community-request.css': {hex: 16, functions: 4, important: 4},
  'styles/components/bottom-navigation.css': {hex: 1, functions: 0, important: 3},
  'styles/components/create-menu.css': {hex: 0, functions: 0, important: 5},
  'styles/context-help.css': {hex: 18, functions: 1, important: 0},
  'styles/crew-builder-registration-shortcut.css': {hex: 2, functions: 5, important: 0},
  'styles/crew-controls.css': {hex: 29, functions: 4, important: 42},
  'styles/crew-open-compact.css': {hex: 7, functions: 1, important: 51},
  'styles/crew-summary.css': {hex: 0, functions: 0, important: 2},
  'styles/desktop-circuit.css': {hex: 0, functions: 0, important: 0},
  'styles/desktop-nav-unified.css': {hex: 0, functions: 3, important: 6},
  'styles/desktop-polish.css': {hex: 0, functions: 0, important: 4},
  'styles/diagnostics.css': {hex: 0, functions: 3, important: 0},
  'styles/event-polish.css': {hex: 23, functions: 13, important: 156},
  'styles/event-shell-alignment.css': {hex: 0, functions: 0, important: 15},
  'styles/foundation.css': {hex: 41, functions: 1, important: 0},
  'styles/game-context.css': {hex: 8, functions: 9, important: 0},
  'styles/game-hub.css': {hex: 2, functions: 2, important: 0},
  'styles/grindfest.css': {hex: 32, functions: 16, important: 0},
  'styles/home-event-card.css': {hex: 1, functions: 0, important: 0},
  'styles/layout-polish.css': {hex: 5, functions: 0, important: 59},
  'styles/legal.css': {hex: 0, functions: 0, important: 0},
  'styles/live.css': {hex: 21, functions: 3, important: 1},
  'styles/members-page.css': {hex: 0, functions: 1, important: 0},
  'styles/mobile-density-v2.css': {hex: 0, functions: 0, important: 97},
  'styles/mobile-final.css': {hex: 0, functions: 0, important: 103},
  'styles/mobile.css': {hex: 1, functions: 6, important: 217},
  'styles/my-entries-native.css': {hex: 14, functions: 13, important: 0},
  'styles/pages/crew-organisers.css': {hex: 8, functions: 0, important: 4},
  'styles/pages/crew-workshop.css': {hex: 0, functions: 0, important: 0},
  'styles/pages/endurance-cards.css': {hex: 23, functions: 17, important: 60},
  'styles/pages/race-planning-extensions.css': {hex: 3, functions: 0, important: 2},
  'styles/pages/tdz-event-artwork.css': {hex: 0, functions: 0, important: 49},
  'styles/pages/time-attack.css': {hex: 42, functions: 2, important: 4},
  'styles/pages/weekly-calendar.css': {hex: 18, functions: 11, important: 0},
  'styles/past-departures.css': {hex: 6, functions: 0, important: 0},
  'styles/pilot-calendar.css': {hex: 1, functions: 0, important: 12},
  'styles/pilot-emphasis.css': {hex: 3, functions: 8, important: 5},
  'styles/pit-wall.css': {hex: 40, functions: 35, important: 0},
  'styles/racing-theme.css': {hex: 48, functions: 55, important: 0},
  'styles/registration-context.css': {hex: 3, functions: 6, important: 0},
  'styles/registration-sharing.css': {hex: 11, functions: 4, important: 5},
  'styles/season-calendar.css': {hex: 11, functions: 3, important: 14},
  'styles/simhub.css': {hex: 0, functions: 0, important: 2},
  'styles/stream.css': {hex: 23, functions: 9, important: 0},
  'styles/timeline.css': {hex: 13, functions: 0, important: 0},
  'styles/ux-departure-planning.css': {hex: 256, functions: 71, important: 77},
  'styles/ux-navigation-race-list.css': {hex: 11, functions: 8, important: 28},
  'styles/ux-race-crews.css': {hex: 40, functions: 23, important: 164},
  'styles/ux-race-details-events.css': {hex: 176, functions: 61, important: 101},
  'styles/ux-race-registration.css': {hex: 15, functions: 7, important: 34},
  'styles/ux-refresh.css': {hex: 0, functions: 0, important: 0}
};

const STRICT_NEW_FILE = {hex: 0, functions: 0, important: 0};

// This lexical check is a guardrail, not a CSS parser or a visual test.
test('design tokens: no stylesheet in styles/ increases raw colours or !important debt', () => {
  const files = walkCss('styles').filter(path => path !== 'styles/tokens.css');
  for (const path of files) {
    const budget = budgets[path] || STRICT_NEW_FILE;
    const actual = measure(path);
    for (const key of Object.keys(budget)) {
      assert.ok(actual[key] <= budget[key], `${key}: ${actual[key]} > ${budget[key]} in ${path}; use a design token or document an explicit exception`);
    }
  }
  for (const path of Object.keys(budgets)) {
    assert.ok(files.includes(path), `stale CSS budget entry (remove it): ${path}`);
  }
});

test('semantic dimensions preserve the established design values', () => {
  const css = read('styles/tokens.css');
  for (const [name, value] of Object.entries({'radius-button': '4px', 'radius-filter': '6px', 'radius-status': '7px', 'radius-card': '10px', 'control-height': '38px', 'control-height-touch': '40px'})) {
    assert.ok(css.includes('--em-' + name + ': ' + value + ';'), name);
  }
});
