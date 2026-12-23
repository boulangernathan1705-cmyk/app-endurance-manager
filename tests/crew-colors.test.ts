import test from 'node:test';
import assert from 'node:assert/strict';
import {crewColors} from '../front/app/crew-colors.ts';

const race = (...starts: string[][]) => ({departures: starts.map(names => ({crews: names.map(name => ({name}))}))}) as any;

test('a crew keeps its colour on every start, whatever its place in the list', () => {
  const colorOf = crewColors(race(['Alpha', 'Bravo', 'Charlie'], ['Charlie', 'Alpha']));
  assert.equal(colorOf({name: 'Charlie'}), colorOf({name: ' charlie '}));
  assert.match(colorOf({name: 'Alpha'}), /^crew-palette-[0-7]$/);
});
test('up to eight crews of a race have eight different colours', () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
    colorOf = crewColors(race(names.slice(0, 4), names));
  assert.equal(new Set(names.map(name => colorOf({name}))).size, 8);
  assert.doesNotThrow(() => crewColors(race([...names, 'I', 'J']))({name: 'J'}));
});
