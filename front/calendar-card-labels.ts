import type {Crew, EventDetails, EventStart, Registration, Row} from './types.ts';
import {RACE_SKIES, RACE_WEATHERS} from '../shared/catalog.ts';
export {shortCircuitName} from '../shared/circuit-names.ts';

// Dry conditions do not establish that the sky is sunny.
const skyKind = (sky: string) =>
  /Storm/.test(sky)
    ? 'storm'
    : /Rain|Drizzle/.test(sky)
      ? 'rain'
      : sky === 'clear'
        ? 'sun'
        : sky === 'lightClouds' || sky === 'partlyCloudy'
          ? 'partly'
          : 'cloud';
export function calendarWeather(details: EventDetails | null = {}) {
  const slots = (Array.isArray(details?.weatherSlots) ? details.weatherSlots : []).filter((sky: string) => Object.hasOwn(RACE_SKIES, sky));
  if (slots.length) {
    const kinds = slots.map(skyKind),
      distinct = new Set(kinds);
    return {
      kind: distinct.has('storm') ? 'storm' : distinct.size > 1 ? (distinct.has('rain') ? 'mixed' : 'partly') : kinds[0],
      label: slots
        .map((sky: string) => RACE_SKIES[sky])
        .filter((label, index, all) => index === 0 || label !== all[index - 1])
        .join(' → ')
    };
  }
  const label = details?.weather && Object.hasOwn(RACE_WEATHERS, details.weather) ? RACE_WEATHERS[details.weather] : '';
  return label ? {kind: details!.weather!, label} : null;
}

/** A personal status is never the global crew count. Prefer a real assignment
 * on any of the selected day's starts, not just the first own registration. */
export function calendarOwnEntry(starts: EventStart[], solo = false) {
  const entries = (starts || []).flatMap(({departure}) =>
    (departure.availability || [])
      .filter((reg: Registration) => reg.mine && reg.status !== 'unavailable')
      .map((reg: Registration) => ({
        reg,
        departure,
        crew: solo
          ? null
          : (departure.crews || []).find((crew: Crew) =>
              (crew.registrationIds || []).some((id: string) => String(id) === String(reg.id))
            ) || null
      }))
  );
  return entries.find((entry: Row) => entry.crew) || entries.find((entry: Row) => !entry.reg.waitlistPosition) || entries[0] || null;
}

/** The starts still to come where the pilot is entered without being in any crew. */
export const startsWithoutCrew = (starts: EventStart[], now: number) =>
  (starts || []).filter(({departure}) => {
    const mine = (departure.availability || []).filter(reg => reg.mine && reg.status !== 'unavailable').map(reg => String(reg.id));
    return (
      Number(departure.startsAt) > now &&
      mine.length > 0 &&
      !(departure.crews || []).some(crew => (crew.registrationIds || []).some(id => mine.includes(String(id))))
    );
  });
