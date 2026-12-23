import type {EventDetails} from '../types.ts';
import {state, esc} from './core.ts';
import {streamSpan, streamUrl} from '../../shared/stream.ts';
import {streamIcon} from './stream-mark.ts';

// On the planning's page, what rarely changes is folded behind one line that says it.
export const fold = (name: string, content: string) =>
  `<details class="plan-fold" data-plan-fold="${name}"><summary><span><strong></strong><small></small></span><em>Changer</em></summary><div class="plan-fold-body">${content}</div></details>`;

export const folded = (form: HTMLFormElement, name: string) => form.querySelector(`[data-plan-fold="${name}"]`);
export const sayLine = (box: HTMLElement, title: string, text = '') => {
  box.querySelector('summary strong')!.textContent = title;
  box.querySelector('summary small')!.textContent = text;
};
export const say = (form: HTMLFormElement, name: string, title: string, text = '') => sayLine(folded(form, name), title, text);
// The stream's line, the same on every form (Nathan 2026-12-23): « Stream 20h–23h30 », and who streams when several may.
export function sayStream(form: HTMLFormElement, start: string, end: string, url = '', day = '') {
  const streamer = form.elements.streamerId;
  say(
    form,
    'stream',
    start ? `Stream ${streamSpan(start, end)}` : 'Sans stream',
    [day, streamer ? `Avec ${streamer.selectedOptions[0].text}` : ''].filter(Boolean).join(' · ')
  );
  if (start)
    folded(form, 'stream')
      .querySelector('summary strong')
      .insertAdjacentHTML('afterbegin', streamIcon(url || state.communityStreamUrl));
}
export const simChoice = (sim: {id: string; short: string}, selected: string) =>
  `<label class="sim-option sim-${sim.id}"><input type="radio" name="eventSim" value="${sim.id}" ${sim.id === selected ? 'checked' : ''} required><span>${esc(sim.short)}</span></label>`;

// The community's event types; an event keeps its type even once removed from the list.
export function typeField(chosen: string) {
  if (chosen === 'Grindfest') chosen = 'Gridfest';
  const types = [...state.eventTypes];
  if (chosen && !types.includes(chosen)) types.push(chosen);
  if (!types.length) return '';
  return `<fieldset class="sim-options"><legend class="form-label">Type d’événement</legend><div class="sim-option-row">${types.map(type => `<label class="sim-option event-type-option"><input type="radio" name="eventType" value="${esc(type)}" ${type === chosen ? 'checked' : ''} required><span>${esc(type)}</span></label>`).join('')}</div></fieldset>`;
}

// Chosen in the step form, given by « ＋ » on the planning's page.
export const typeOf = (form: HTMLFormElement) =>
  form.querySelector('[name="eventType"]:checked,input[type="hidden"][name="eventType"]')?.value || '';

// An hour and minutes picked as on the start (24 h on every browser), kept in a hidden field « HH:MM ».
const FIVE = Array.from({length: 12}, (_, index) => String(index * 5).padStart(2, '0'));
export const timeInput = (name: string, label: string, value: unknown) => {
  const [hour, minute] = String(value || '21:00').split(':'),
    minutes = FIVE.includes(minute) ? FIVE : [...FIVE, minute].sort();
  return `<div class="form-label time-picker" data-clock><span>${label}</span><span class="time-picker-row" role="group" aria-label="${esc(label)}"><select data-clock-hour aria-label="Heure">${Array.from(
    {length: 24},
    (_, n) => String(n).padStart(2, '0')
  )
    .map(item => `<option value="${item}" ${item === hour ? 'selected' : ''}>${item} h</option>`)
    .join(
      ''
    )}</select><span aria-hidden="true">:</span><select data-clock-minute aria-label="Minutes">${minutes.map(item => `<option value="${item}" ${item === minute ? 'selected' : ''}>${item}</option>`).join('')}</select></span><input type="hidden" name="${name}" value="${esc(value || '')}"></div>`;
};
const clockOf = (input: any) => input.closest('[data-clock]');
// Writes « HH:MM » in a picker (its selects and its hidden field).
export function setClock(input: any, value: string) {
  if (!value) return;
  const [hour, minute] = value.split(':'),
    box = clockOf(input),
    select = box.querySelector('[data-clock-minute]');
  if (![...select.options].some(option => option.value === minute))
    select.insertAdjacentHTML('beforeend', `<option value="${minute}">${minute}</option>`);
  box.querySelector('[data-clock-hour]').value = hour;
  select.value = minute;
  input.value = value;
}
export const addMinutes = (time: string, minutes: number) => {
  const [h, m] = String(time || '21:00')
      .split(':')
      .map(Number),
    at = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
};
// A picker's hidden field and selects are on or off together; its error shows on the hour.
export function clockState(input: any, on: boolean, error = '') {
  const box = clockOf(input);
  box.hidden = !on;
  input.disabled = !on;
  box.querySelectorAll('select').forEach((select: any) => {
    select.disabled = !on;
  });
  box.querySelector('[data-clock-hour]').setCustomValidity(on ? error : '');
  if (on && !input.value) input.value = `${box.querySelector('[data-clock-hour]').value}:${box.querySelector('[data-clock-minute]').value}`;
}
// EVENT TDZ (Nathan 2026-11-02): « Sans stream » or « En stream », always answered; streamed, its start and end are asked
// and the link is the community's (Discord setting). It decides the morning poster (@everyone or not) and the 📺 line.
export function streamChoice(details: Partial<EventDetails> = {}, editing = false) {
  if (!state.eventTdz) return '';
  const on = Boolean(details.streamTime),
    chosen = editing ? (on ? 'yes' : 'no') : '',
    url = streamUrl(state.communityStreamUrl);
  const option = (value: unknown, label: string) =>
    `<label class="sim-option stream-choice-option"><input type="radio" name="eventStreamed" value="${value}" ${chosen === value ? 'checked' : ''} required><span>${label}</span></label>`;
  return `<fieldset class="sim-options stream-choice"><legend class="form-label">Stream</legend><div class="sim-option-row">${option('no', 'Sans stream')}${option('yes', `${streamIcon(state.communityStreamUrl)}En stream`)}</div></fieldset>
    <div data-stream-times ${on ? '' : 'hidden'}><div class="solo-form-row">${timeInput('eventStreamTime', 'Début du stream', details.streamTime)}${timeInput('eventStreamEnd', 'Fin du stream', details.streamEnd)}</div>
    <p class="creation-help stream-choice-link">${url ? `Lien : <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url.replace(/^https:\/\/(www\.)?/, ''))}</a>` : 'Aucun lien de stream réglé : ajoute-le dans Administration › Discord.'}</p></div>`;
}
// The stream of an event: asked with « Sans stream / En stream » for TDZ, two optional hours elsewhere.
export const streamFields = (details: Partial<EventDetails>) =>
  state.eventTdz
    ? streamChoice(details, true)
    : `<div class="solo-form-row"><label class="form-label">Début du stream <small>(facultatif)</small><input name="eventStreamTime" type="time" value="${esc(details.streamTime || '')}"></label><label class="form-label">Fin du stream <small>(facultatif)</small><input name="eventStreamEnd" type="time" value="${esc(details.streamEnd || '')}"></label></div>`;
export function setStreamTime(form: HTMLFormElement, start?: string, end?: string) {
  if (!start) return;
  for (const [name, time] of [
    ['eventStreamTime', start],
    ['eventStreamEnd', end]
  ])
    if (time) {
      const field = form.elements[name!];
      if (field.closest('[data-clock]')) setClock(field, time);
      else field.value = time;
    }
}
// « 22h → 1h » is the next morning (until 6h); otherwise the end must follow the start.
export const endBefore = (start: string, end: string) => Boolean(start && end) && (end === start || (end < start && end > '06:00'));
export const minutesBetween = (start: number, end: number) => {
  const [a, b] = [start, end].map(time => {
    const [h, m] = String(time).split(':').map(Number);
    return h * 60 + m;
  });
  return (b - a + 1440) % 1440;
};
// Shows the stream times when « En stream » is chosen; hidden fields are disabled so they are neither checked nor sent.
export function syncStream(form: HTMLFormElement) {
  const box = form.querySelector('[data-stream-times]');
  if (!box) return;
  const on = form.querySelector('[name="eventStreamed"]:checked')?.value === 'yes',
    start = form.elements.eventStreamTime,
    end = form.elements.eventStreamEnd;
  // Just chosen: the stream as the event (a training's window, or the start and two hours), to change if needed.
  if (on && box.hidden && !start.value) {
    const begin = form.querySelector('.departure-field [name="time"]')?.value || '21:00',
      training = form.elements.eventEnd && !form.elements.eventEnd.disabled;
    setClock(start, begin);
    setClock(end, training ? form.elements.eventEnd.value : addMinutes(begin, 120));
  }
  box.hidden = !on;
  clockState(start, on);
  clockState(end, on, endBefore(start.value, end.value) ? 'La fin du stream doit être après son début.' : '');
}
if (typeof document !== 'undefined')
  // A picker's selects write its hidden field first (before the forms read it).
  document.addEventListener('change', event => {
    const box = event.target!.closest?.('[data-clock]');
    if (!box) return;
    box.querySelector('input[type="hidden"]').value =
      `${box.querySelector('[data-clock-hour]').value}:${box.querySelector('[data-clock-minute]').value}`;
  });
