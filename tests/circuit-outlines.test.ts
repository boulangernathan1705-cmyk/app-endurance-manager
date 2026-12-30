import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GAME_CATALOGS} from '../shared/catalog.ts';
import {OUTLINE_FRAME, circuitFinish, circuitOutline} from '../shared/circuit-outlines.ts';

test('an outline is one closed curve that holds in its frame', () => {
  const drawn = Object.values(GAME_CATALOGS)
    .flatMap(catalog => catalog.circuits)
    .filter(circuit => circuitOutline(circuit.id));
  assert.ok(drawn.length >= 75, `${drawn.length} circuits`);
  for (const {id} of drawn) {
    const line = circuitOutline(id);
    assert.match(line, /^M[\d.]+ [\d.]+(?:C-?[\d.]+(?: -?[\d.]+){5}){15,}Z$/, id);
    const [start, ...bends] = line
      .slice(1, -1)
      .split('C')
      .map(part => part.split(' ').map(Number));
    // The control points of a bend may lie a little outside; the road itself, its ends, never does.
    const ends = [start, ...bends.map(bend => bend.slice(4))];
    assert.ok(
      ends.every(([x, y]) => x >= 0 && x <= OUTLINE_FRAME.width && y >= 0 && y <= OUTLINE_FRAME.height),
      id
    );
    assert.deepEqual(ends.at(-1), start, `${id} closes`);
    // The finish line crosses the road: its middle lies on the outline.
    const [ax, ay, bx, by] = circuitFinish(id).slice(1).split(/[ L]/).map(Number),
      middle = [(ax + bx) / 2, (ay + by) / 2];
    const away = bends.flatMap((bend, index) => {
      const [x0, y0] = bends.at(index - 1)!.slice(4);
      return Array.from({length: 41}, (_, step) => {
        const u = step / 40,
          v = 1 - u,
          at = (p0: number, p1: number, p2: number, p3: number) => v ** 3 * p0 + 3 * u * v * v * p1 + 3 * u * u * v * p2 + u ** 3 * p3;
        return Math.hypot(at(x0, bend[0], bend[2], bend[4]) - middle[0], at(y0, bend[1], bend[3], bend[5]) - middle[1]);
      });
    });
    assert.ok(Math.min(...away) < 1.6, `${id}, finish line: ${Math.min(...away)}`);
    // No broken angle: each bend leaves in the direction the previous one arrived.
    bends.forEach((bend, index) => {
      const before = bends.at(index - 1)!,
        arrive = Math.atan2(before[5] - before[3], before[4] - before[2]),
        leave = Math.atan2(bend[1] - before[5], bend[0] - before[4]),
        turn = Math.abs(Math.atan2(Math.sin(leave - arrive), Math.cos(leave - arrive)));
      assert.ok(turn < 0.1, `${id}, bend ${index}: ${turn}`);
    });
  }
});

test('a layout never borrows the outline of another one', () => {
  assert.equal(circuitOutline('spa-elms'), circuitOutline('spa'));
  assert.equal(circuitOutline('iracing-spa'), circuitOutline('spa'));
  assert.notEqual(circuitOutline('le-mans-mulsanne'), circuitOutline('le-mans'));
  for (const id of ['bahrain-outer', 'watkins-glen-short', 'random', 'iracing-tbd', '', null, 'constructor'])
    assert.equal(circuitOutline(id) + circuitFinish(id), '', String(id));
});

test('OpenStreetMap is credited', () => {
  assert.match(readFileSync(new URL('../circuit-credits.html', import.meta.url), 'utf8'), /contributeurs d’OpenStreetMap/);
});
