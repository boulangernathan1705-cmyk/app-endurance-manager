import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanPitGeometry, nextPitSnapshot, publishPitCatalogue, pitCatalogueDownload} from '../server/pit-catalogue.ts';
import {buildPitCatalogue} from '../scripts/pit-catalog.ts';
const g = {
  track: 'Spa',
  length: 6981.6005859375,
  revision: 'v2:' + 'a'.repeat(64),
  entry: 6820.554215905286,
  span: 415.35509624194015,
  slipIn: 333.28245179902206,
  slipOut: 150.79919808155432,
  validated: true
};
const empty = {format: 1, revision: 1, allKnownValidated: false, circuits: []};
test('publication strips extraneous data, is idempotent and refuses replacement', () => {
  const next = nextPitSnapshot(empty, {...g, user: 'secret'});
  assert.deepEqual(next, {...empty, revision: 2, circuits: [g]});
  assert.equal(nextPitSnapshot(next, g), null);
  assert.throws(
    () => nextPitSnapshot(next, {...g, slipIn: 500}),
    (e: any) => e.status === 409
  );
  assert.throws(
    () => cleanPitGeometry({...g, validated: false}),
    (e: any) => e.status === 400
  );
  assert.throws(
    () => cleanPitGeometry({...g, slipIn: -1}),
    (e: any) => e.status === 400
  );
});
test('publish, retrieve identical bytes and preserve older revision', async () => {
  const initial = buildPitCatalogue(empty),
    rows = [];
  const DB = {
    prepare(sql) {
      let params = [];
      return {
        bind(...p) {
          params = p;
          return this;
        },
        async first() {
          if (sql.includes('WHERE sha256')) return rows.find(r => r.sha256 === params[0]) || null;
          return rows.at(-1) || null;
        },
        async run() {
          const [revision, sha256, body, manifest] = params;
          if (rows.some(r => r.revision === revision)) return {meta: {changes: 0}};
          rows.push({revision, sha256, body, manifest});
          return {meta: {changes: 1}};
        }
      };
    }
  };
  const env: any = {
    DB,
    ASSETS: {fetch: async r => new Response(r.url.endsWith('revision.json') ? JSON.stringify(initial.manifest) : initial.body)}
  };
  const root = 'https://endurance-manager.app/downloads/simhub/pits/v1/';
  const post = x => new Request('https://endurance-manager.app/api/combos/plugin/pit-catalogue', {method: 'POST', body: JSON.stringify(x)});
  assert.equal((await publishPitCatalogue(post(g), env, 'admin')).revision, 2);
  assert.equal((await publishPitCatalogue(post(g), env, 'admin')).already, true);
  const m = await (await pitCatalogueDownload(new Request(root + 'revision.json'), env)).json();
  const body = await (await pitCatalogueDownload(new Request(root + 'catalogue-' + m.sha256 + '.json'), env)).text();
  assert.deepEqual(JSON.parse(body).circuits, [g]);
  assert.deepEqual(m, buildPitCatalogue(JSON.parse(body)).manifest);
  assert.equal((await publishPitCatalogue(post({...g, track: 'Le Mans'}), env, 'admin')).revision, 3);
  assert.equal(await (await pitCatalogueDownload(new Request(root + 'catalogue-' + m.sha256 + '.json'), env)).text(), body);
});
