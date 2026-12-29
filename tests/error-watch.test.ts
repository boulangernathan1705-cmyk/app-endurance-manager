import test from 'node:test';
import assert from 'node:assert/strict';

test('the harmless ResizeObserver message is not reported, a real error still is', async () => {
  const listeners: Record<string, (event: any) => void> = {},
    sent: string[] = [];
  const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  set('addEventListener', (kind: string, listener: (event: any) => void) => (listeners[kind] = listener));
  set('location', {pathname: '/members'});
  set('innerWidth', 390);
  set('innerHeight', 844);
  set('navigator', {userAgent: 'test', onLine: true, sendBeacon: (_path: string, body: Blob) => Boolean(sent.push(String(body.size)))});
  await import('../front/error-watch.ts');
  listeners.error({message: 'ResizeObserver loop completed with undelivered notifications.'});
  listeners.error({message: 'ResizeObserver loop limit exceeded'});
  assert.equal(sent.length, 0);
  listeners.error({message: 'TypeError: ResizeObserver is not a constructor'});
  assert.equal(sent.length, 1);
});
