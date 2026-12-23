// The fields of a community event (solo format), for every simulator: start time, server password, and per round the
// circuit, categories, practice / qualifying / race minutes, weather, fuel and tyre multipliers. The page itself, for a
// prepared event as for a published one, is plan-event-form.mjs.
// LMU takes its circuits and categories from the catalog; on AMS2, iRacing and ACE they are typed, with the car.
import type {Round} from '../../shared/types.ts';
import type {Row} from '../types.ts';
import {streamerData, syncStreamerFields} from './grindfest.ts';
import {isGrindfest} from '../../shared/grindfest.ts';
import {esc} from './core.ts';
import {simCatalog, eventCatalog, isRandomCircuit, isTrainingType} from '../../shared/catalog.ts';
import {setClock, addMinutes, clockState, minutesBetween, syncStream, fold, typeOf} from './solo-form-fields.ts';
import {WEATHERS} from './solo.ts';

const MAX_ROUNDS = 4;
// A type named OPEN or SAFE already says the access: the access choice is then hidden.
export const accessType = (type: string) => ['open', 'safe'].includes(String(type || '').toLowerCase());
const categoryLogo = (config: Row | undefined) =>
  config?.image ? `<img class="category-logo" src="/images/${esc(config.image)}" alt="">` : '';
const numberField = (name: string, label: string, value: unknown, max: number, extra = '') =>
  `<label class="form-label">${label}<input name="${name}" type="number" min="0" max="${max}" step="1" value="${esc(value ?? '')}" ${extra}></label>`;

function circuitField(sim: string, round: Partial<Round> = {}) {
  const catalog = eventCatalog(sim);
  // An older iRacing event keeps the name of its catalog circuit.
  const typed = simCatalog(sim)?.circuits.find(item => item.id === round.circuit)?.name || round.circuit || '';
  return catalog
    ? `<label class="form-label solo-round-circuit">Circuit<select name="roundCircuit" required><option value="">Choisir</option>${catalog.circuits.map(item => `<option value="${esc(item.id)}" ${round.circuit === item.id ? 'selected' : ''}>${esc(item.random ? 'Circuit aléatoire' : item.name)}</option>`).join('')}</select></label>`
    : `<label class="form-label solo-round-circuit">Circuit<input name="roundCircuit" maxlength="60" value="${esc(typed)}" required></label>`;
}
// Categories of a round (LMU and iRacing): optional; none means a one-click entry.
function categoryField(sim: string, round: Partial<Round> = {}) {
  const catalog = eventCatalog(sim),
    chosen = round.categories || [];
  // No catalog (AMS2, iRacing, ACE): the category and the car are typed.
  if (!catalog)
    return `<div class="solo-form-row"><label class="form-label">Catégorie <small>(facultatif)</small><input name="roundCategoryText" maxlength="40" value="${esc(round.category || '')}"></label><label class="form-label">Voiture <small>(facultatif)</small><input name="roundCar" maxlength="60" value="${esc(round.car || '')}"></label></div>`;
  if (isRandomCircuit(round.circuit))
    return '<p class="solo-random-category"><span aria-hidden="true">❓</span> Circuit aléatoire : la catégorie sera aléatoire aussi.</p>';
  return `<span class="form-label">Catégories <small>(facultatif)</small></span><div class="solo-round-categories" role="group" aria-label="Catégories">${Object.entries(
    catalog.categories
  )
    .map(
      ([name, config]) =>
        `<label class="solo-category-chip ${esc(config.css || '')}" title="${esc(name)}"><input type="checkbox" name="roundCategory" value="${esc(name)}" ${chosen.includes(name) ? 'checked' : ''}>${categoryLogo(config)}<span>${esc(name)}</span></label>`
    )
    .join('')}</div>`;
}
// An event of the community has no limit of places; one that already had one keeps it until it is emptied.
const roundFormatFields = (
  round: Row
) => `<div class="solo-round-format">${numberField('roundPractice', 'Essais (min)', round.practice, 600)}${numberField('roundQualifying', 'Qualifs (min)', round.qualifying, 600)}${numberField('roundMinutes', 'Course (min)', round.durationMinutes || 30, 600, 'min="5" required')}</div>
    ${weatherField(round)}<div class="solo-round-format">${numberField('roundFuel', 'Conso carburant ×', round.fuel, 10)}${numberField('roundTyres', 'Usure pneus ×', round.tyres, 10)}${round.capacity ? numberField('roundCapacity', 'Places <small>(vide = illimité)</small>', round.capacity, 120, 'placeholder="∞"') : ''}</div>`;
export function roundField(sim: string, round: Partial<Round> = {}) {
  return `<div class="solo-round"><div class="solo-round-head"><span class="solo-round-title"></span><button type="button" class="link-button" data-remove-round>Retirer</button></div>
    ${circuitField(sim, round)}<div data-round-categories>${categoryField(sim, round)}</div>
    ${fold('round', roundFormatFields(round))}</div>`;
}
// Weather as icons; touching the chosen one again clears it.
function weatherField(round: Row) {
  const group = `weather-${Math.random().toString(36).slice(2)}`;
  return `<fieldset class="solo-weather"><legend class="form-label">Météo</legend><div class="solo-weather-row">${WEATHERS.map(([value, icon, label]) => `<label class="solo-weather-chip" title="${label}"><input type="radio" name="${group}" value="${value}" data-weather ${round.weather === value ? 'checked' : ''}><span aria-hidden="true">${icon}</span><span class="sr-only">${label}</span></label>`).join('')}</div></fieldset>`;
}
// Numbers the rounds (« Manche 2 ») and shows the add / remove buttons that apply.
function syncRounds(form: HTMLFormElement) {
  const rounds = [...form.querySelectorAll('.solo-round')];
  rounds.forEach((row, index) => {
    row.querySelector('.solo-round-title').textContent = `Manche ${index + 1}`;
    row.querySelector('[data-remove-round]').hidden = rounds.length < 2;
  });
  form.querySelector('[data-add-round]').hidden = rounds.length >= MAX_ROUNDS || trainingOf(form);
  syncStreamerFields(form);
}
const trainingOf = (form: HTMLFormElement) => isTrainingType(typeOf(form));
// A training: an end time, only the circuit and categories (no rounds, sessions, places).
function syncTraining(form: HTMLFormElement) {
  const training = trainingOf(form),
    end = form.elements.eventEnd;
  const start = form.querySelector('.departure-field [name="time"]')?.value || '';
  if (training && !end.value) setClock(end, addMinutes(start, 120));
  clockState(end, training, end.value && minutesBetween(start, end.value) < 5 ? 'La fin doit être après le début.' : '');
  // The start of a training is the start of its window.
  const startLabel = form.querySelector('.departure-field .time-picker > .form-label');
  if (startLabel) startLabel.textContent = training ? 'Début (Paris)' : 'Heure (Paris)';
  syncRounds(form);
  form.querySelectorAll('.solo-round').forEach((row: Row, index: number) => {
    row.hidden = training && index > 0;
    row.querySelectorAll('.solo-round-format,.solo-weather,.plan-fold').forEach((part: Row) => {
      part.hidden = training;
      part.querySelectorAll('input').forEach((input: any) => {
        input.disabled = training;
      });
    });
  });
  if (training) form.querySelector('[data-add-round]').hidden = true;
}

export function syncEventForm(form: HTMLFormElement) {
  syncRounds(form);
  syncStreamerFields(form);
  syncTraining(form);
  syncStream(form);
}
// A training's end, from its start and its length.
export const trainingEnd = (type: string, time: string, minutes: number) =>
  isTrainingType(type) && time ? addMinutes(time, Number(minutes) || 0) : '';
// The form as the API wants it.
export function formData(form: HTMLFormElement) {
  const value = (row: Row, name: string) => row.querySelector(`[name="${name}"]`)?.value.trim() ?? '';
  const optional = (row: Row, name: string) => (value(row, name) === '' ? null : Number(value(row, name)));
  const rounds = [...form.querySelectorAll('.solo-round')].map(row => ({
    circuit: value(row, 'roundCircuit'),
    durationMinutes: Number(value(row, 'roundMinutes')),
    categories: [...row.querySelectorAll('[name="roundCategory"]:checked')].map(input => input.value),
    category: value(row, 'roundCategoryText'),
    car: value(row, 'roundCar'),
    practice: optional(row, 'roundPractice'),
    qualifying: optional(row, 'roundQualifying'),
    weather: row.querySelector('[data-weather]:checked')?.value || '',
    fuel: optional(row, 'roundFuel'),
    tyres: optional(row, 'roundTyres'),
    capacity: optional(row, 'roundCapacity')
  }));
  const start = form.querySelector('.departure-field');
  const live = (name: string) => (form.elements[name] && !form.elements[name].disabled ? form.elements[name].value : '');
  const details: Row = {
    type: typeOf(form),
    password: form.elements.eventPassword.value.trim(),
    note: form.elements.eventNote.value.trim(),
    streamTime: live('eventStreamTime'),
    streamEnd: live('eventStreamEnd')
  };
  // A training: its first circuit only, as long as its window.
  if (isTrainingType(details.type)) {
    rounds.splice(1);
    Object.assign(rounds[0], {
      durationMinutes: minutesBetween(start.querySelector('[name="time"]').value, form.elements.eventEnd.value),
      practice: null,
      qualifying: null,
      weather: '',
      fuel: null,
      tyres: null,
      capacity: null
    });
  }
  if (isGrindfest({details})) {
    details.streamers = streamerData(form);
    rounds.forEach(round => {
      round.capacity = null;
    });
  }
  return {
    name: form.elements.eventName.value.trim(),
    format: 'solo',
    sim: form.elements.eventSim.value,
    access: form.querySelector('[name="eventAccess"]:checked')?.value || 'open',
    rounds,
    categories: [],
    details,
    departures: [
      {
        id: start.dataset.id || undefined,
        date: start.querySelector('[name="date"]').value,
        time: start.querySelector('[name="time"]').value,
        tbd: false
      }
    ]
  };
}
if (typeof document !== 'undefined') {
  document.addEventListener('change', event => {
    const field = event.target!,
      form = field.closest?.('form[data-kind="solo-event"]');
    if (form && field.name === 'eventType') {
      // A type named OPEN or SAFE sets the access.
      const access = form.querySelector(`[name="eventAccess"][value="${field.value.toLowerCase()}"]`);
      if (access) access.checked = true;
      const fieldset = form.querySelector('.solo-access');
      if (fieldset) fieldset.hidden = accessType(field.value);
      syncTraining(form);
      syncStream(form);
      return;
    }
    if (form && (field.name === 'eventStreamed' || field.matches('[data-clock] select,[name="timeHour"],[name="timeMinute"]'))) {
      syncTraining(form);
      syncStream(form);
      return;
    }
    if (form && field.name === 'roundCircuit' && field.tagName === 'SELECT') {
      // Random circuit: the category is random too (and back to the chips otherwise).
      const row = field.closest('.solo-round'),
        box = row.querySelector('[data-round-categories]'),
        random = isRandomCircuit(field.value);
      if (random || box.querySelector('.solo-random-category'))
        box.innerHTML = categoryField(form.elements.eventSim.value, {circuit: field.value});
      return;
    }
    if (!form || field.name !== 'eventSim') return;
    // Another simulator: its circuits and categories.
    form.querySelectorAll('.solo-round').forEach((row: Row) => {
      row.querySelector('.solo-round-circuit').outerHTML = circuitField(field.value);
      row.querySelector('[data-round-categories]').innerHTML = categoryField(field.value);
    });
  });
  // A weather icon touched again is unselected (the weather is optional).
  document.addEventListener('pointerdown', event => {
    const input = event.target!.closest?.('.solo-weather-chip')?.querySelector('input');
    if (input) input.dataset.was = String(input.checked);
  });
  document.addEventListener('click', event => {
    const form = event.target!.closest?.('form[data-kind="solo-event"]');
    if (!form) return;
    const weather = event.target!.closest('.solo-weather-chip input');
    if (weather && weather.dataset.was === 'true') {
      weather.checked = false;
      weather.dataset.was = 'false';
      return;
    }
    if (event.target!.closest('[data-add-round]')) {
      // A new round keeps the lengths and multipliers of the previous one; circuit and categories are chosen again.
      const previous = formData(form).rounds.pop() || {};
      form
        .querySelector('[data-rounds]')
        .insertAdjacentHTML(
          'beforeend',
          roundField(form.elements.eventSim.value, {...previous, circuit: '', categories: [], category: '', car: ''})
        );
      syncRounds(form);
      form.dispatchEvent(new CustomEvent('plan:sync'));
      return;
    }
    const remove = event.target!.closest('[data-remove-round]');
    if (remove) {
      remove.closest('.solo-round').remove();
      syncRounds(form);
      form.dispatchEvent(new CustomEvent('plan:sync'));
    }
  });
}
