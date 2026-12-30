import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {signPass, readPass, relaySocketUrl, relaySocketOrigins, PASS_FOR, RELAY_SITES} from '../shared/relay-pass.ts';

const secret = 'x'.repeat(40);

test('a pass signed by the site opens the relay for its community and role, a few minutes only', async () => {
  const pass = await signPass(secret, {c: 'fmt', r: 'viewer', u: 'u1', n: 'Jordi', col: ''}, 1000);
  const data = await readPass(secret, pass, 2000);
  assert.equal(data.c, 'fmt');
  assert.equal(data.r, 'viewer');
  assert.equal(data.n, 'Jordi');
  assert.equal(await readPass(secret, pass, 1000 + PASS_FOR + 1), null);
});

test('a pass from another secret, changed, or made up is refused', async () => {
  const pass = await signPass(secret, {c: 'fmt', r: 'driver', u: 'u1'}, 1000);
  assert.equal(await readPass('y'.repeat(40), pass, 2000), null);
  const [body, signature] = pass.split('.');
  const other = await signPass(secret, {c: 'tdz', r: 'driver', u: 'u1'}, 1000);
  assert.equal(await readPass(secret, `${other.split('.')[0]}.${signature}`, 2000), null);
  assert.equal(await readPass(secret, body, 2000), null);
  assert.equal(await readPass(secret, 'nimporte.quoi', 2000), null);
  assert.equal(await readPass(secret, '', 2000), null);
  const admin = await signPass(secret, {c: 'fmt', r: 'admin' as any, u: 'u1'}, 1000);
  assert.equal(await readPass(secret, admin, 2000), null);
});

test('a short secret is never used to sign', async () => {
  await assert.rejects(signPass('court', {c: 'fmt', r: 'viewer'}));
});

test('the relay address becomes its WebSocket door with the pass', () => {
  assert.equal(relaySocketUrl('https://relais.example.workers.dev/', 'a.b'), 'wss://relais.example.workers.dev/socket?pass=a.b');
});

test('each site has its own relay, that the pages may reach and no community may take the address of', () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  for (const [file, origin] of [
    ['wrangler.relay-prod.jsonc', RELAY_SITES[0]],
    ['wrangler.relay-dev.jsonc', RELAY_SITES[1]]
  ]) {
    const host = new URL(origin).host;
    assert.match(host, /\.endurance-manager\.app$/, 'the plugin accepts only this domain');
    assert.ok(read(file).includes(`"pattern": "${host}/*"`), file);
    assert.ok(read('server/community-requests.ts').includes(`'${host.split('.')[0]}'`), host);
    assert.ok(relaySocketOrigins().includes(`wss://${host}`), host);
  }
  assert.ok(read('wrangler.prod.jsonc').includes(`"RELAY_URL": "${RELAY_SITES[0]}"`), 'prod uses its own relay');
  assert.ok(read('wrangler.dev.jsonc').includes(`"RELAY_URL": "${RELAY_SITES[1]}"`), 'dev uses its own relay');
});

// A relay deployment may cut a race: Cloudflare rebuilds it only for the files listed in DEPLOYMENT.md.
test('the files that rebuild the relay are all those it runs, and only those', () => {
  const root = new URL('../', import.meta.url),
    seen = new Set<string>();
  const visit = url => {
    const path = url.href.slice(root.href.length);
    if (seen.has(path)) return;
    seen.add(path);
    for (const [, type, from] of readFileSync(url, 'utf8').matchAll(/^(?:import|export)(\s+type)?\s[^'"]*?from '(\.[^']+)'/gm))
      if (!type) visit(new URL(from, url));
  };
  visit(new URL('relay/worker.ts', root));
  const listed = readFileSync(new URL('DEPLOYMENT.md', root), 'utf8')
    .match(/^relay\/\*, (.+)$/m)[1]
    .split(', ');
  assert.deepEqual([...seen].filter(path => !path.startsWith('relay/')).sort(), listed.sort());
});

test('the relay says who is driving only with a pass, to the community of the pass', async () => {
  const {default: relay} = await import('../relay/worker.ts');
  const asked: string[] = [];
  const env: any = {
    RELAY_SECRET: 'x'.repeat(40),
    LIVE: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: async (url: string, init: any) => {
          asked.push(`${name} ${new URL(url).pathname} ${init.headers['X-Live-User']}`);
          return Response.json({drivers: []});
        }
      })
    }
  };
  assert.equal((await relay.fetch(new Request('https://relais.test/drivers'), env)).status, 403);
  const pass = await signPass(env.RELAY_SECRET, {c: 'fmt', r: 'viewer', u: 'u1'});
  const answer = await relay.fetch(new Request(`https://relais.test/drivers?pass=${encodeURIComponent(pass)}`), env);
  assert.deepEqual(await answer.json(), {drivers: []});
  assert.deepEqual(asked, ['fmt /drivers u1']);
});
