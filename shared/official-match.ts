import type {EventDraft} from './types.ts';

// « Rendre officielle » (Nathan 2026-12-16): does a race made by a community look like an official one? Same circuit,
// and a start within 3 h of an official start, or a day of an official special event (a window of one to three days).
// Shared by the creation form (front/app/event-form.ts) and the server (server/official-match.ts).
const HOUR = 3600000,
  DAY = 24 * HOUR,
  NEAR = 3 * HOUR;

export const startsOf = (event?: EventDraft | null): number[] =>
  (event?.departures || [])
    .map(departure => Number(departure.startsAt) || (departure.date ? Date.parse(`${departure.date}T12:00:00Z`) : NaN))
    .filter(Number.isFinite);

export function sameRace(event?: EventDraft | null, official?: EventDraft | null): boolean {
  const circuit = String(event?.circuit || '');
  if (!circuit || circuit !== official?.circuit || circuit.endsWith('-tbd')) return false;
  const mine = startsOf(event),
    theirs = startsOf(official);
  if (!mine.length || !theirs.length) return false;
  const window =
    official.eventType === 'special' || official.schedulePending === true || (official.departures || []).some(departure => departure.tbd);
  if (window) {
    const from = Math.min(...theirs) - DAY,
      to = Math.max(...theirs) + DAY;
    return mine.some(start => start >= from && start <= to);
  }
  return mine.some(start => theirs.some(other => Math.abs(start - other) <= NEAR));
}

// Same name, written another way (case, spaces, « @ », accents).
export const sameName = (a: unknown, b: unknown): boolean => {
  const key = (value: unknown) =>
    String(value || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return key(a) === key(b);
};
