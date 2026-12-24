import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.ts';

function fakeEnv(reads: string[]) {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer;
  return {
    APP_ORIGIN: 'https://endurance-manager.app',
    BASE_DOMAIN: 'endurance-manager.app',
    COMMUNITY: 'official',
    DB: {
      prepare(sql: string) {
        return {
          bind(slug: string) {
            return {
              async first() {
                reads.push(`${sql.includes('event_logos') ? 'logo' : 'banner'}:${slug}`);
                return {image: bytes, content_type: 'image/png'};
              }
            };
          }
        };
      }
    }
  };
}

function fakeCaches() {
  const store = new Map<string, Response>();
  return {
    store,
    default: {
      async match(request: Request) {
        const hit = store.get(request.url);
        return hit ? hit.clone() : undefined;
      },
      async put(request: Request, response: Response) {
        store.set(request.url, response.clone());
      }
    }
  };
}

test('community banner and event logo are served from edge cache on repeat requests', async () => {
  const reads: string[] = [];
  const env = fakeEnv(reads);
  const previousCaches = (globalThis as any).caches;
  (globalThis as any).caches = fakeCaches();
  try {
    for (const path of ['/api/community/banner?v=3', '/api/community/event-logo?community=tdz&v=3']) {
      const url = 'https://endurance-manager.app' + path;
      const first = await worker.fetch(new Request(url), env as any);
      assert.equal(first.status, 200);
      assert.equal(first.headers.get('Content-Type'), 'image/png');
      assert.equal(first.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
      assert.equal(first.headers.get('X-Content-Type-Options'), 'nosniff');
      const second = await worker.fetch(new Request(url), env as any);
      assert.equal(second.status, 200);
      assert.equal(await second.arrayBuffer().then(buf => buf.byteLength), 8);
    }
    assert.deepEqual(reads, ['banner:official', 'logo:tdz']);

    // Unversioned URL stays short-cached so updates propagate quickly.
    const unversioned = await worker.fetch(new Request('https://endurance-manager.app/api/community/banner'), env as any);
    assert.equal(unversioned.status, 200);
    assert.equal(unversioned.headers.get('Cache-Control'), 'public, max-age=300');
    assert.equal(reads.length, 3);
  } finally {
    if (previousCaches === undefined) delete (globalThis as any).caches;
    else (globalThis as any).caches = previousCaches;
  }
});

test('community images still work when caches API is unavailable', async () => {
  const reads: string[] = [];
  const env = fakeEnv(reads);
  const previousCaches = (globalThis as any).caches;
  delete (globalThis as any).caches;
  try {
    const response = await worker.fetch(new Request('https://endurance-manager.app/api/community/banner?v=1'), env as any);
    assert.equal(response.status, 200);
    assert.equal(reads.length, 1);
  } finally {
    if (previousCaches !== undefined) (globalThis as any).caches = previousCaches;
  }
});
