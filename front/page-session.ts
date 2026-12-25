// The session of a page of its own (administration, manager's space), asked once for the menu and for the page: a visitor
// sent to the welcome screen leaves no request behind him.
import type {Session} from './types.ts';

let shared: Promise<Session> | undefined;
async function read(): Promise<Session> {
  const response = await fetch('/api/session', {credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json'}});
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Cette action a échoué.');
  return result;
}
export const pageSession = async (): Promise<Session> => structuredClone(await (shared ??= read()));
