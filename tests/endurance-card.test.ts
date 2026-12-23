import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enduranceDuration,
  enduranceHeader,
  enduranceCardIdentity,
  enduranceArtworkClass,
  endurancePreviewClass,
  endurancePanoramaClass,
  IRACING_ARTWORK
} from '../front/endurance-card.ts';
test('the endurance header only shows a real duration absent from the title', () => {
  for (const name of ['4h du Castellet', '4 heures du Castellet', '4 Hours of Le Castellet', '4 H du Castellet'])
    assert.equal(enduranceDuration({name, durationMinutes: 240} as any), '');
  for (const name of ['2h30 de Spa', '2 h 30 de Spa', '2 hours 30 minutes of Spa'])
    assert.equal(enduranceDuration({name, durationMinutes: 150} as any), '');
  assert.equal(enduranceDuration({name: 'Production Endurance Challenge', durationMinutes: 120} as any), '2H');
  assert.equal(enduranceDuration({name: '6h de Spa', durationMinutes: 150} as any), '2H30');
  assert.equal(enduranceDuration({name: 'Race', durationHours: 4} as any), '4H');
  assert.equal(enduranceDuration({name: 'Race'} as any), '');
  assert.equal(enduranceDuration({name: 'Race', durationMinutes: 0} as any), '');
  assert.match(
    enduranceHeader({name: 'Race', durationMinutes: 150} as any, 'iracing'),
    /Endurance<\/span><span class="endurance-card-brand">iRacing[\s\S]*2H30/
  );
  assert.match(
    enduranceCardIdentity({official: true, format: 'solo', circuit: 'iracing-hockenheim'} as any, 'iracing'),
    /<b>iRacing<\/b> <span>Solo<\/span>/
  );
  assert.match(
    enduranceHeader({name: 'IMSA Sportscar Endurance Challenge', official: true, format: 'solo', durationMinutes: 120} as any, 'iracing'),
    /Solo<\/span><span class="endurance-card-brand">iRacing[\s\S]*2H/
  );
});

import {GAME_CATALOGS} from '../shared/catalog.ts';
import {existsSync, readFileSync} from 'node:fs';
test('all named LMU circuits have local artwork; other games and unknown circuits keep their fallback', () => {
  for (const c of GAME_CATALOGS.lmu.circuits.filter(c => !c.random && !c.id.endsWith('-tbd'))) {
    const asset = c.assetId || c.id;
    assert.equal(enduranceArtworkClass({circuit: c.id} as any, 'lmu'), ' endurance-track-' + asset);
    assert.ok(existsSync(new URL('../images/endurance/lmu/' + asset + '.webp', import.meta.url)));
  }
  assert.equal(enduranceArtworkClass({circuit: 'spa'} as any, 'iracing'), '');
  assert.equal(enduranceArtworkClass({circuit: 'random'} as any, 'lmu'), '');
});

test('preview artwork never crosses simulator boundaries', () => {
  for (const c of GAME_CATALOGS.iracing.circuits) {
    const active = Object.hasOwn(IRACING_ARTWORK, c.id);
    const track = active ? ' endurance-track-' + c.id : '';
    const preview = active ? ' endurance-preview-track-' + c.id : '';
    assert.equal(endurancePreviewClass({circuit: c.id} as any), ' endurance-preview' + preview + ' endurance-preview-iracing');
    assert.equal(enduranceArtworkClass({circuit: c.id} as any, 'iracing'), track);
    assert.equal(endurancePanoramaClass({circuit: c.id} as any, 'iracing'), active ? ' endurance-pano' + track : '');
    if (active) {
      assert.ok(!c.random && !c.id.endsWith('-tbd'));
      assert.ok(existsSync(new URL('../images/endurance/iracing/' + c.id + '.webp', import.meta.url)));
      assert.ok(existsSync(new URL('../images/endurance/iracing-pano/' + c.id + '.webp', import.meta.url)));
    }
  }
  for (const c of GAME_CATALOGS.lmu.circuits.filter(c => !c.random)) {
    assert.equal(
      endurancePreviewClass({circuit: c.id} as any, 'lmu'),
      ' endurance-preview endurance-preview-track-' + (c.assetId || c.id) + ' endurance-preview-lmu'
    );
    assert.equal(endurancePreviewClass({circuit: c.id} as any, 'iracing'), ' endurance-preview endurance-preview-iracing');
  }
  assert.equal(endurancePreviewClass({circuit: 'iracing-spa'} as any, 'lmu'), ' endurance-preview endurance-preview-lmu');
  assert.equal(endurancePreviewClass({circuit: 'unrecognized'} as any, 'iracing'), ' endurance-preview endurance-preview-iracing');
});

test('iRacing candidate inventory covers exactly the named circuit catalogue', () => {
  const source = readFileSync(new URL('../docs/IRACING_ARTWORK.md', import.meta.url), 'utf8');
  const rows = [...source.matchAll(/^\| (iracing-[a-z0-9-]+) \| \[Capture\]\((https:\/\/[^)]+)\) \|/gm)];
  const expected = GAME_CATALOGS.iracing.circuits
    .filter(c => !c.random && !c.id.endsWith('-tbd'))
    .map(c => c.id)
    .sort();
  assert.deepEqual(rows.map(m => m[1]).sort(), expected);
  assert.equal(new Set(rows.map(m => m[2])).size, expected.length);
  for (const id of Object.keys(IRACING_ARTWORK)) assert.ok(expected.includes(id));
});

test('all named iRacing circuits have independently licensed photos', () => {
  assert.deepEqual(
    Object.keys(IRACING_ARTWORK).sort(),
    GAME_CATALOGS.iracing.circuits
      .filter(c => !c.random && !c.id.endsWith('-tbd'))
      .map(c => c.id)
      .sort()
  );
});
