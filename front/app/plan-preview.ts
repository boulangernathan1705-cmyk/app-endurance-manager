// The calendar's real card on top of every creation form: a wrong day, circuit or category shows at once
// (Nathan 2026-12-22, for the endurances too).
import type {RaceEvent, Row} from '../types.ts';
import {parisStart} from '../../shared/start-times.ts';
import {block, kindOf} from './week-view.ts';
import {calendarDayItems} from '../week-days.ts';

export const previewBox = (css = '') => `<div class="plan-preview event-agenda tdz-agenda${css}" data-plan-preview inert></div>`;
const dayItems = (event: RaceEvent) => [...calendarDayItems([event])].sort(([a], [b]) => a - b).map(([, items]) => items[0]);
const itemCard = (item: Row) =>
  block({...item, kind: kindOf(item.event), pending: item.starts.every((start: Row) => start.departure.hideClock === true)}, Date.now());
// The card of a race on the first day of its starts.
export const raceCard = (event: RaceEvent) => {
  const [first] = dayItems(event);
  return first ? itemCard(first) : '';
};
// `data`: what the form would save. Several days: the first one's card, and how many follow.
export function showPreview(form: HTMLFormElement, data: any) {
  const box = form.querySelector('[data-plan-preview]'),
    rounds = data.rounds || [];
  const departures = (data?.departures || [])
    .filter((start: Row) => start.date)
    .map((start: Row, index: number) => ({
      ...start,
      id: `preview-${index}`,
      availability: [],
      crews: [],
      ...(start.tbd ? {tbd: false, hideClock: true, startsAt: null} : {startsAt: parisStart(start.date, start.time)})
    }));
  const event = {
    ...data,
    id: 'preview',
    name: data.name || 'Nom à indiquer',
    schedulePending: false,
    departures,
    ...(data.format === 'solo'
      ? {
          circuit: rounds[0]?.circuit || '',
          durationMinutes: rounds.reduce(
            (sum: number, round: Row) => sum + (round.practice || 0) + (round.qualifying || 0) + (round.durationMinutes || 0),
            0
          ),
          categories: [...new Set(rounds.flatMap((round: Row) => round.categories || []))]
        }
      : {})
  };
  const days = dayItems(event),
    [first] = days;
  box.hidden = !first;
  box.innerHTML = first
    ? itemCard(first) +
      (days.length > 1
        ? `<p class="plan-same">+ ${days.length - 1} autre${days.length > 2 ? 's' : ''} jour${days.length > 2 ? 's' : ''} de course</p>`
        : '')
    : '';
}
// Follows the form. The fields made of several selects write their value on the document, after the form's own listeners.
export function livePreview(form: HTMLFormElement, read: any) {
  const draw = () => showPreview(form, read(form));
  for (const type of ['input', 'change', 'click'])
    form.addEventListener(type, () =>
      setTimeout(() => {
        if (form.isConnected) draw();
      })
    );
  draw();
}
