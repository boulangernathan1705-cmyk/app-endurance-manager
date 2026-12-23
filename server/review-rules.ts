import type {Form, Row} from './types.ts';
import {fail} from './core.ts';
import {isStream} from '../shared/stream.ts';

// Rules shared by the pilots' reviews (event-reviews.mjs) and the stream's (stream-reviews.mjs).
export const REVIEW_WINDOW = 7 * 86400000;
export const REVIEW_GRACE = 30 * 60000;
export const REVIEW_REPLY_WINDOW = 30 * 86400000;
export const REVIEW_RETENTION = 90 * 86400000;
const parse = (value: unknown, fallback: unknown): any => {
  try {
    return typeof value === 'string' ? JSON.parse(value) : (value ?? fallback);
  } catch {
    return fallback;
  }
};

export function reviewOpensAt(event: Row) {
  if (event.schedule_pending || event.official_schedule_status || isStream(event)) return null;
  const departures = parse(event.departures, []);
  const starts = departures.filter((d: Row) => !d.tbd && Number.isFinite(d.startsAt) && d.startsAt > 0).map((d: Row) => d.startsAt);
  const duration = Number(event.duration_minutes) || Number(event.duration_hours) * 60;
  if (!starts.length || !Number.isFinite(duration) || duration <= 0) return null;
  return Math.max(...starts) + duration * 60000 + REVIEW_GRACE;
}

export function validateReview(input: Form) {
  if (typeof input?.rating !== 'number' || !Number.isInteger(input.rating * 2) || input.rating < 0.5 || input.rating > 5)
    fail(400, 'Choisis une note de 0,5 à 5 étoiles, par demi-étoile.');
  if (input.comment != null && typeof input.comment !== 'string') fail(400, 'Commentaire invalide.');
  const comment = (input.comment || '').trim();
  if ([...comment].length > 1000) fail(400, 'Le commentaire est limité à 1000 caractères.');
  return {rating: input.rating, comment};
}
