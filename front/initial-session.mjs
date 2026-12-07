import {api} from './app/api-client.mjs';

// Exactly two startup consumers in the game template. No cross-page storage,
// no cache of later session reads, and no shared mutable session object.
export function createInitialSessionReader(read) {
  const consumed = new Set();
  let shared = null;
  let expiration;
  function discard() {
    shared = null;
    clearTimeout(expiration);
  }
  return function readFor(consumer) {
    if (consumed.has(consumer)) {
      discard();
      return read();
    }
    consumed.add(consumer);
    if (!shared) {
      const request = Promise.resolve().then(read);
      shared = request;
      // A late-loading menu may reuse the completed startup read briefly.
      request.then(() => {
        if (shared === request) expiration = setTimeout(discard, 5000);
      }, () => {
        if (shared === request) discard();
      });
    }
    const request = shared;
    if (consumed.size === 2) discard();
    return request.then(session => structuredClone(session));
  };
}
export const readGameSession = createInitialSessionReader(() => api('/api/session?crewRequests=1'));
