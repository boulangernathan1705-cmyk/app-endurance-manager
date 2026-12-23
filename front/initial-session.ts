import type {Session} from './types.ts';
import {api} from './app/api-client.ts';
import {previewSession} from './look-preview.ts';

// Exactly two startup consumers in the game template. No cross-page storage,
// no cache of later session reads, and no shared mutable session object.
export function createInitialSessionReader(read: () => Promise<Session>) {
  const consumed = new Set<string>();
  let shared: Promise<Session> | null = null;
  let expiration: ReturnType<typeof setTimeout> | undefined;
  function discard() {
    shared = null;
    clearTimeout(expiration);
  }
  return function readFor(consumer: string): Promise<Session> {
    if (consumed.has(consumer)) {
      discard();
      return read();
    }
    consumed.add(consumer);
    if (!shared) {
      const request = Promise.resolve().then(read);
      shared = request;
      // A late-loading menu may reuse the completed startup read briefly.
      request.then(
        () => {
          if (shared === request) expiration = setTimeout(discard, 5000);
        },
        () => {
          if (shared === request) discard();
        }
      );
    }
    const request = shared;
    if (consumed.size === 2) discard();
    return request.then(session => structuredClone(session));
  };
}
export const readGameSession = createInitialSessionReader(() => api('/api/session?crewRequests=1').then(previewSession));
