import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {hasCode, lacksCode} from './source.ts';

const read = (file: string) => fs.readFileSync(file, 'utf8');

function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  const channels = [0, 2, 4].map(index => {
    const value = parseInt(clean.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(fg: string, bg: string): number {
  const a = luminance(fg),
    b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('D7: faint text and red notification badges exceed 4.5:1 WCAG contrast', () => {
  const tokens = read('styles/tokens.css');
  const faint = /--em-faint:\s*(#[0-9a-f]{6})/i.exec(tokens)?.[1];
  const badge = /--em-danger-badge:\s*(#[0-9a-f]{6})/i.exec(tokens)?.[1];
  assert.equal(faint, '#7e8b90');
  assert.equal(badge, '#c9362c');
  assert.ok(contrast(faint!, '#111315') >= 4.5, 'faint on panel');
  assert.ok(contrast(faint!, '#171a1d') >= 4.5, 'faint on panel-2');
  assert.ok(contrast(faint!, '#161c1e') >= 4.5, 'faint on surface-raised');
  assert.ok(contrast('#ffffff', badge!) >= 4.5, 'white on danger badge');
  assert.ok(read('styles/components/bottom-navigation.css').includes('var(--em-danger-badge)'));
  assert.ok(read('styles/pages/weekly-calendar.css').includes('var(--em-danger-badge)'));
});

test('D7: account-menu does not read translated textContent to detect legacy tabs', () => {
  const accountMenu = read('front/account-menu.ts');
  lacksCode(accountMenu, /item\.textContent\.trim\(\)/);
});

test('D7: tooltips support aria-describedby and keyboard toggle/escape, and info icons are focusable', () => {
  const tooltip = read('front/tooltip.ts');
  hasCode(tooltip, /aria-describedby/);
  hasCode(tooltip, /event\.key === 'Escape'/);
  hasCode(tooltip, /event\.key !== 'Enter' && event\.key !== ' '/);
  for (const file of ['front/app/race-info.ts', 'front/app/event-form.ts']) {
    hasCode(read(file), /class="tip-info" tabindex="0" role="button"/);
  }
  hasCode(read('styles/ux-departure-planning.css'), /\.tip-info:hover, \.tip-info:focus-visible/);
});

test('D7: focus-trap helper is wired into dialogs and modals', () => {
  const trap = read('front/focus-trap.ts');
  hasCode(trap, /export function trapFocus/);
  hasCode(trap, /event\.key !== 'Tab'/);
  hasCode(trap, /previous\.focus\(/);
  for (const file of [
    'front/confirm-dialog.ts',
    'front/app/start-window.ts',
    'front/agenda.ts',
    'front/app/category-entry.ts',
    'crew-builder.ts'
  ]) {
    hasCode(read(file), /trapFocus\(/);
  }
});

test('D7: simhub.html has a single main landmark and complete ARIA tabs', () => {
  const html = read('simhub.html');
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.ok(html.includes('id="sh-tab-memo"'));
  assert.ok(html.includes('aria-controls="combos-app"'));
  assert.ok(html.includes('aria-labelledby="sh-tab-memo"'));
  assert.ok(html.includes('id="sh-tab-wall"'));
  assert.ok(html.includes('aria-controls="sh-panel-wall"'));
  assert.ok(html.includes('aria-labelledby="sh-tab-wall"'));
  const simhubJs = read('front/simhub-page.ts');
  hasCode(simhubJs, /ArrowRight/);
  hasCode(simhubJs, /ArrowLeft/);
});

test('D7: mobile modal heights use dvh fallback pairs', () => {
  const reg = read('styles/ux-race-registration.css');
  const dep = read('styles/ux-departure-planning.css');
  assert.ok(reg.includes('max-height: min(88dvh, 860px);'));
  assert.ok(reg.includes('max-height: 92dvh;'));
  assert.ok(dep.includes('max-height: calc(100dvh - 32px);'));
});

test('D7: proper names carry translate="no" across key views', () => {
  for (const file of [
    'front/app/home-view.ts',
    'front/app/race-card.ts',
    'front/app/lmu-weekly-solo.ts',
    'front/notifications.ts',
    'front/pit-wall.ts',
    'front/live-page.ts',
    'front/combos-page.ts'
  ]) {
    assert.ok(read(file).includes('translate="no"'), `missing translate="no" in ${file}`);
  }
});
