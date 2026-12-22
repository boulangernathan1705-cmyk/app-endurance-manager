import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCounts, countReports, parseReports} from '../scripts/typecheck.mjs';

const output = `server/a.mjs(3,5): error TS2339: Property 'x' does not exist on type '{}'.
  Détail sur une deuxième ligne.
server/a.mjs(9,1): error TS2339: Property 'y' does not exist on type '{}'.
front/b.mjs(1,2): error TS2554: Expected 0 arguments, but got 1.
`;

test('les signalements TypeScript sont comptés par fichier et par type', () => {
  assert.deepEqual(countReports(parseReports(output)), {'front/b.mjs TS2554': 1, 'server/a.mjs TS2339': 2});
});

test('une hausse bloque, une baisse est seulement signalée', () => {
  const counts = countReports(parseReports(output));
  assert.deepEqual(compareCounts(counts, counts), {worse: [], better: []});
  assert.deepEqual(compareCounts(counts, {'server/a.mjs TS2339': 3}), {worse: ['front/b.mjs TS2554'], better: ['server/a.mjs TS2339']});
});
