// Public, shareable event targets. The server remains the authority for all permissions.
import type {EventFocus, Route} from './types.ts';
const UUID = /^[a-f0-9-]{36}$/i;
const VIEWS = ['availability', 'crews', 'reviews'];
export function eventHash(eventId: string, {departureId, crewId, registrationId, view}: EventFocus = {}) {
  const params = new URLSearchParams({event: eventId});
  for (const [key, value] of [
    ['departure', departureId],
    ['crew', crewId],
    ['registration', registrationId]
  ] as const)
    if (value && UUID.test(value)) params.set(key, value);
  if (view && VIEWS.includes(view)) params.set('view', view);
  return '#' + params.toString();
}
export function eventTarget(hash: string): (Route & {eventId: string}) | null {
  const params = new URLSearchParams(String(hash).replace(/^#/, ''));
  const eventId = params.get('event');
  if (!eventId || !UUID.test(eventId)) return null;
  const target: Route & {eventId: string} = {page: 'event', eventId};
  for (const [key, field] of [
    ['departure', 'departureId'],
    ['crew', 'crewId'],
    ['registration', 'registrationId']
  ] as const) {
    const value = params.get(key);
    if (value && UUID.test(value)) target[field] = value;
  }
  const view = params.get('view');
  if (view && VIEWS.includes(view)) target.view = view;
  return target;
}
export function eventHref(game: string, eventId: string, focus: EventFocus = {}) {
  return '/' + (game === 'iracing' ? 'iracing' : 'lmu') + '/' + eventHash(eventId, focus);
}
