import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker-with-migrations.ts';

const call = (path: string, invite: string | null) =>
  worker.fetch(
    new Request(`https://endurance-manager.app${path}`),
    {
      APP_ORIGIN: 'https://endurance-manager.app',
      BASE_DOMAIN: 'endurance-manager.app',
      ASSETS: {fetch: async () => new Response('page')},
      DB: {prepare: () => ({bind: () => ({first: async () => ({id: 'em', slug: 'commu-dev', discord_invite_url: invite})})})}
    } as any,
    {waitUntil() {}} as any
  );

test('« Contact » leads to the official Discord server, or back to the page while it has no invite', async () => {
  const response = await call('/api/contact', 'https://discord.gg/exemple');
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('Location'), 'https://discord.gg/exemple');
  assert.equal((await call('/api/contact', null)).headers.get('Location'), '/legal.html#contact');
});

test('the former « À propos » page leads to « Confidentialité »', async () => {
  for (const path of ['/about', '/about.html']) {
    const response = await call(path, null);
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get('Location'), '/privacy.html', path);
  }
  const root = new URL('../', import.meta.url);
  for (const page of readdirSync(root).filter(name => name.endsWith('.html')))
    assert.doesNotMatch(readFileSync(new URL(page, root), 'utf8'), /\/about\.html/, page);
});
