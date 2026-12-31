import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {posix} from 'node:path';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(new URL(dir + '/', root), {withFileTypes: true})) {
    const next = posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(next));
    else if (entry.name.endsWith('.ts')) out.push(next);
  }
  return out.sort();
}

function stripStrings(source: string) {
  return source.replace(
    /(\/\*[\s\S]*?\*\/|\/\/.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/gm,
    (_match, comment: string | undefined) => comment || "''"
  );
}

function stripComments(source: string) {
  return source.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    (_match, literal: string | undefined) => literal || ''
  );
}

const TS_DIRECTIVE = /@ts-ignore|@ts-expect-error|@ts-nocheck/g;
const ANY_PATTERN = /:\s*any\b|\bas\s+any\b|<\s*any\b|\bany\s*[,>]/g;

// Directives (@ts-*) live inside comments, so they must be counted BEFORE stripComments().
// Generic any forms (Record<string, any>, Promise<any>, etc.) are counted on comment-free code.
export function countAnyInSource(source: string) {
  return (stripStrings(source).match(TS_DIRECTIVE) || []).length + (stripComments(source).match(ANY_PATTERN) || []).length;
}

function countAny(path: string) {
  return countAnyInSource(read(path));
}

// Per-file anti-regression ceilings for production TypeScript files (mirrors tests/design-token-guard.test.ts).
// Lower a ceiling as types are tightened; any new or clean file defaults to 0.
const budgets: Record<string, number> = {
  'crew-builder.ts': 13,
  'front/admin/accesses.ts': 7,
  'front/admin/discord-page.ts': 9,
  'front/admin/image-cropper.ts': 4,
  'front/admin/look.ts': 5,
  'front/admin/members.ts': 3,
  'front/admin/modules.ts': 2,
  'front/admin/reviews.ts': 4,
  'front/admin/welcome.ts': 5,
  'front/app/actions.ts': 4,
  'front/app/api-client.ts': 2,
  'front/app/category-entry.ts': 4,
  'front/app/core.ts': 4,
  'front/app/crew-request.ts': 1,
  'front/app/crews.ts': 1,
  'front/app/event-form.ts': 2,
  'front/app/event-review.ts': 10,
  'front/app/event-view.ts': 3,
  'front/app/grindfest.ts': 1,
  'front/app/home-view.ts': 2,
  'front/app/lmu-weekly-solo.ts': 15,
  'front/app/plan-entry.ts': 1,
  'front/app/plan-event-form.ts': 1,
  'front/app/plan-official.ts': 3,
  'front/app/plan-preview.ts': 2,
  'front/app/plan-sheets.ts': 3,
  'front/app/planning.ts': 1,
  'front/app/registration.ts': 3,
  'front/app/router.ts': 2,
  'front/app/solo-form-fields.ts': 4,
  'front/app/solo-form.ts': 1,
  'front/app/static-render.ts': 1,
  'front/app/stream-logo.ts': 1,
  'front/app/time-attack-media.ts': 1,
  'front/app/time-attack-preview.ts': 29,
  'front/app/week-view.ts': 3,
  'front/combos-analysis.ts': 54,
  'front/combos-page.ts': 81,
  'front/combos-picker.ts': 6,
  'front/combos-stats.ts': 21,
  'front/compat.ts': 5,
  'front/context-help.ts': 1,
  'front/endurance-card.ts': 1,
  'front/game-context.ts': 1,
  'front/lazy-load.ts': 1,
  'front/look-preview.ts': 1,
  'front/manager-page.ts': 1,
  'front/manager/calendars.ts': 3,
  'front/manager/communities.ts': 6,
  'front/manager/compare.ts': 1,
  'front/manager/dev-tools.ts': 1,
  'front/manager/verify.ts': 3,
  'front/members-page.ts': 6,
  'front/notifications.ts': 1,
  'front/pit-wall.ts': 109,
  'front/simhub-page.ts': 9,
  'front/types.ts': 36,
  'scripts/audit-codebase.ts': 2,
  'scripts/benchmark-browser.ts': 21,
  'scripts/css-compare.ts': 4,
  'scripts/pit-catalog.ts': 2,
  'scripts/plugin-edition.ts': 1,
  'scripts/plugin-manifest.ts': 1,
  'scripts/seed-local.ts': 6,
  'server/combos.ts': 7,
  'server/community-look.ts': 8,
  'server/core.ts': 2,
  'server/crew-discord.ts': 2,
  'server/crew-request-discord.ts': 2,
  'server/demo-tdz.ts': 1,
  'server/demo.ts': 2,
  'server/discord-announce.ts': 2,
  'server/discord-api.ts': 1,
  'server/discord-diagnostic.ts': 2,
  'server/discord-layout.ts': 2,
  'server/discord-supervision.ts': 1,
  'server/discord-weekly-snapshot.ts': 2,
  'server/event-feedback.ts': 6,
  'server/event-reviews.ts': 2,
  'server/gridfest-discord.ts': 1,
  'server/iracing-import.ts': 6,
  'server/iracing-secondary.ts': 1,
  'server/iracing-supervision.ts': 4,
  'server/link-preview.ts': 4,
  'server/lmu-community-merge.ts': 1,
  'server/lmu-parsers.ts': 5,
  'server/lmu-sync.ts': 5,
  'server/notifications.ts': 1,
  'server/official-discord.ts': 1,
  'server/official-match.ts': 1,
  'server/official-starts.ts': 1,
  'server/planning.ts': 3,
  'server/recap-discord.ts': 1,
  'server/review-rules.ts': 1,
  'server/stream-crew.ts': 2,
  'server/stream-reviews.ts': 2,
  'server/types.ts': 8,
  'shared/grindfest.ts': 1,
  'sw.ts': 4
};

test('TypeScript guard detects @ts-* directives in comments and generic any forms', () => {
  assert.equal(countAnyInSource('// @ts-ignore\nconst x = 1;'), 1);
  assert.equal(countAnyInSource('/* @ts-expect-error */\nconst y = 2;'), 1);
  assert.equal(countAnyInSource('const r: Record<string, any> = {};'), 1);
  assert.equal(countAnyInSource('const s = "// @ts-ignore";'), 0);
});

test('TypeScript: no production file increases any or @ts-* suppression debt', () => {
  const files = [
    ...walkTs('server'),
    ...walkTs('front'),
    ...walkTs('shared'),
    ...walkTs('relay'),
    ...walkTs('scripts'),
    ...['app.ts', 'crew-builder.ts', 'help.ts', 'sw.ts'].filter(path => existsSync(new URL(path, root)))
  ].sort();
  const nonZero = new Set<string>();
  for (const path of files) {
    const budget = budgets[path] || 0;
    const actual = countAny(path);
    if (actual > 0) nonZero.add(path);
    assert.ok(actual <= budget, `any/@ts-* : ${actual} > ${budget} in ${path}; type it properly instead of adding any`);
  }
  for (const path of Object.keys(budgets)) {
    assert.ok(nonZero.has(path), `stale TS any budget entry (remove it, now 0 or deleted): ${path}`);
  }
});
