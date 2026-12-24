// Public, shareable event targets. The server remains the authority for all permissions.
import type {EventFocus, Route} from './types.ts';
const UUID = /^[a-f0-9-]{36}$/i;
const VIEWS = ['availability', 'crews', 'reviews'];
const FIELDS = [
  ['departure', 'departureId'],
  ['crew', 'crewId'],
  ['registration', 'registrationId']
] as const;
function focusParams(focus: EventFocus, params = new URLSearchParams()) {
  for (const [key, field] of FIELDS) {
    const value = focus[field];
    if (value && UUID.test(value)) params.set(key, value);
  }
  if (focus.view && VIEWS.includes(focus.view)) params.set('view', focus.view);
  return params;
}
function readFocus(params: URLSearchParams): EventFocus {
  const focus: EventFocus = {};
  for (const [key, field] of FIELDS) {
    const value = params.get(key);
    if (value && UUID.test(value)) focus[field] = value;
  }
  const view = params.get('view');
  if (view && VIEWS.includes(view)) focus.view = view;
  return focus;
}
export function eventHash(eventId: string, focus: EventFocus = {}) {
  return '#' + focusParams(focus, new URLSearchParams({event: eventId}));
}
// What a race's own address (/c/…, shared/race-link.ts) opens in its page.
export function focusHash(focus: EventFocus = {}) {
  const params = focusParams(focus).toString();
  return params && '#' + params;
}
export const focusTarget = (hash: string) => readFocus(new URLSearchParams(String(hash).replace(/^#/, '')));
export function eventTarget(hash: string): (Route & {eventId: string}) | null {
  const params = new URLSearchParams(String(hash).replace(/^#/, ''));
  const eventId = params.get('event');
  if (!eventId || !UUID.test(eventId)) return null;
  return {page: 'event', eventId, ...readFocus(params)};
}
export function eventHref(game: string, eventId: string, focus: EventFocus = {}) {
  return '/' + (game === 'iracing' ? 'iracing' : 'lmu') + '/' + eventHash(eventId, focus);
}
