import type {Departure, RaceEvent, Row} from '../types.ts';
import {timeLabel} from '../dates.ts';
import {durationLabel, eventMinutes, driverChangeRequired, SOLO_DRIVER_LIMIT_MINUTES} from '../../shared/duration.ts';
import {
  app,
  state,
  activeGame,
  esc,
  button,
  can,
  canEditRace,
  CATEGORIES,
  EVENT_TYPES,
  CIRCUITS,
  categories,
  logo,
  notifyRender
} from './core.ts';
import {raceInfoFields, raceInfoRecap} from './race-info.ts';
import {weekDates, addDays, bulkStarts, parisStart} from '../../shared/start-times.ts';
import {departureFields, MINUTES, parisToday} from './event-departure-fields.ts';
import {formSheet} from './event-form-shell.ts';
import {removeDraft, editSoloEvent} from './plan-sheets.ts';
import {livePreview, previewBox, showPreview} from './plan-preview.ts';
import {sameRace} from '../../shared/official-match.ts';

export {departureFields, parisToday} from './event-departure-fields.ts';
export {formSheet} from './event-form-shell.ts';

// Endurance duration: hours and minutes (5-minute steps), like the start time picker.
function durationField(event: RaceEvent | null) {
  const total = eventMinutes(event || {durationHours: 6}),
    hours = Math.min(24, Math.floor(total / 60)),
    minutes = String(total % 60).padStart(2, '0');
  const hourOptions = Array.from({length: 24}, (_, index) => index + 1)
    .map(value => `<option value="${value}" ${value === hours ? 'selected' : ''}>${value} h</option>`)
    .join('');
  return `<div class="form-label time-picker duration-picker"><span id="duration-label">Durée de la course</span><span class="time-picker-row" role="group" aria-labelledby="duration-label"><select name="eventDurationHours" aria-label="Heures">${hourOptions}</select><select name="eventDurationMinutes" aria-label="Minutes">${MINUTES.map(value => `<option value="${value}" ${value === minutes ? 'selected' : ''}>${value} min</option>`).join('')}</select></span></div>`;
}
// iRacing: the organizer says whether a driver change is required (a driver alone does not count in the
// classification). Until they touch it, it follows the duration (over 4 h). Always required on LMU.
function driverChangeField(event: RaceEvent | null) {
  if (activeGame !== 'iracing') return '';
  const checked = driverChangeRequired(event || {circuit: 'iracing-tbd', durationMinutes: 360});
  return `<label class="event-schedule-option" data-format-section="endurance"><input type="checkbox" name="eventDriverChange" ${checked ? 'checked' : ''} ${typeof event?.driverChangeRequired === 'boolean' ? 'data-touched="true"' : ''}><span><strong>Changement de pilote obligatoire</strong><small>Un pilote qui fait la course seul ne comptera pas au classement. Par défaut, pour les courses de plus de 4 h.</small></span></label>`;
}
export function formDurationMinutes(form: HTMLFormElement) {
  return Number(form.elements.eventDurationHours?.value || 6) * 60 + Number(form.elements.eventDurationMinutes?.value || 0);
}
// Several starts at once (special events: often 3 days with 5 or 6 starts each): first day, number of days,
// and the times of each day typed in one go (« 10h 14h 18h », « 10:00, 13:30 »).
const dayChip = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short'});
// The days of one week, as ticks (days before today cannot be chosen); the ticked days are kept when the week changes.
function bulkDayChips(panel: HTMLElement) {
  const today = parisToday(),
    chosen = new Set(JSON.parse(panel.dataset.days || '[]'));
  return weekDates(panel.dataset.week || today)
    .map(date => {
      const [weekday, day, month] = dayChip
        .format(new Date(`${date}T12:00:00Z`))
        .replace('.', '')
        .split(' ');
      return `<label class="bulk-chip bulk-day"><input type="checkbox" name="bulkDay" value="${date}" ${chosen.has(date) ? 'checked' : ''} ${date < today ? 'disabled' : ''}><span><small>${weekday}</small><strong>${day}</strong><small>${month || ''}</small></span></label>`;
    })
    .join('');
}
function bulkDeparturesPanel() {
  const today = parisToday();
  const hours = Array.from(
    {length: 24},
    (_, hour) =>
      `<label class="bulk-chip bulk-hour"><input type="checkbox" name="bulkHour" value="${hour}"><span>${String(hour).padStart(2, '0')}h</span></label>`
  ).join('');
  const minutes = ['00', '15', '30', '45'].map(minute => `<option value="${minute}">:${minute}</option>`).join('');
  return `<details class="bulk-departures" data-bulk-departures data-week="${today}" data-days="[]"><summary>Ajouter plusieurs départs d’un coup</summary>
    <div class="bulk-departures-body"><p class="creation-help">Coche les jours de course, puis les heures de départ : chaque jour coché reçoit toutes les heures cochées. Tu pourras ensuite retoucher ou supprimer chaque départ.</p>
      <div class="bulk-step"><div class="bulk-step-head"><span class="form-label">1. Jours de course</span><span class="bulk-week-nav">${button('bulk-week', '←', 'data-shift="-7" aria-label="Semaine précédente"', 'secondary-button')}${button('bulk-week', '→', 'data-shift="7" aria-label="Semaine suivante"', 'secondary-button')}</span></div>
        <div class="bulk-days" data-bulk-days></div></div>
      <div class="bulk-step"><div class="bulk-step-head"><span class="form-label">2. Heures de départ (Paris)</span><label class="bulk-minute">minutes <select name="bulkMinute">${minutes}</select></label></div>
        <div class="bulk-hours">${hours}</div></div>
      <div class="bulk-departures-actions"><strong data-bulk-preview aria-live="polite">Coche au moins un jour et une heure.</strong>${button('bulk-departures', 'Ajouter ces départs', '', 'primary-button')}</div></div></details>`;
}
// Draws the days of the panel's week (after the form is shown, and when the week changes).
export function renderBulkDays(panel: HTMLElement) {
  const box = panel?.querySelector('[data-bulk-days]');
  if (box) box.innerHTML = bulkDayChips(panel);
}
export function shiftBulkWeek(panel: HTMLElement, days: any) {
  panel.dataset.week = addDays(panel.dataset.week || parisToday(), days);
  renderBulkDays(panel);
}
export function bulkPreview(form: HTMLFormElement) {
  const panel = form.querySelector('[data-bulk-departures]');
  const days = JSON.parse(panel.dataset.days || '[]'),
    hours = [...form.querySelectorAll('[name="bulkHour"]:checked')].map(box => box.value);
  const starts = bulkStarts(days, hours, form.elements.bulkMinute?.value);
  const preview = form.querySelector('[data-bulk-preview]');
  if (preview)
    preview.textContent = starts.length
      ? `${starts.length} départ${starts.length > 1 ? 's' : ''} : ${days.length} jour${days.length > 1 ? 's' : ''} × ${hours.length} heure${hours.length > 1 ? 's' : ''}`
      : 'Coche au moins un jour et une heure.';
  return starts;
}
if (typeof document !== 'undefined') {
  document.addEventListener('change', event => {
    const field = event.target!;
    if (field.matches?.('[name="eventDriverChange"]')) {
      field.dataset.touched = 'true';
      return;
    }
    if (field.matches?.('[name="eventSchedulePending"]')) {
      toggleCommonStart(field);
      return;
    }
    // 24 h is the longest race: no minutes beyond it.
    if (field.matches?.('[name="eventDurationHours"],[name="eventDurationMinutes"]')) {
      const form = field.form;
      if (form.elements.eventDurationHours.value === '24') form.elements.eventDurationMinutes.value = '00';
      const change = form.elements.eventDriverChange;
      if (change && !change.dataset.touched) change.checked = formDurationMinutes(form) > SOLO_DRIVER_LIMIT_MINUTES;
      return;
    }
    if (field.matches?.('[name="bulkDay"]')) {
      const panel = field.closest('[data-bulk-departures]'),
        days = new Set(JSON.parse(panel.dataset.days || '[]'));
      field.checked ? days.add(field.value) : days.delete(field.value);
      panel.dataset.days = JSON.stringify([...days]);
      bulkPreview(field.form);
      return;
    }
    if (field.matches?.('[name="bulkHour"],[name="bulkMinute"]')) {
      bulkPreview(field.form);
      return;
    }
  });
  document.addEventListener('click', event => {
    const input = event.target!.closest?.('input[data-date-picker]');
    try {
      input?.showPicker?.();
    } catch {}
  });
}
// The endurance form: the events of the calendar have their own page (plan-event-form.mjs).
function formatChoice() {
  return '<input type="hidden" data-format-value value="endurance">';
}
// Shows the fields of the chosen format; the hidden ones are disabled so they are not validated.
export function applyEventFormat(form: HTMLFormElement) {
  const format =
    form.querySelector('[name="eventFormat"]:checked')?.value || form.querySelector('[data-format-value]')?.value || 'endurance';
  form.dataset.format = format;
  form.querySelectorAll('[data-format-section]').forEach(section => {
    const active = section.dataset.formatSection === format;
    section.hidden = !active;
    section.querySelectorAll('input,select').forEach((field: Row) => {
      field.disabled = !active;
    });
  });
}
// "Horaires à confirmer" ticked: a common start "à définir" (day only); unticked: a start with a time.
// New race: the single start switches between both. Edited race with a single start: it switches too (same
// start, its entries stay on it); with several starts, ticking adds a common start next to them.
// Next to real starts it stays (it may hold entries; the server drops it when nobody is on it).
function toggleCommonStart(field: Row) {
  const list = document.getElementById('departureFields');
  if (!list) return;
  const rows = [...list.querySelectorAll('.departure-field')],
    common = rows.find(row => row.dataset.tbd === 'true');
  const values = (row: Row) => ({
    id: row.dataset.id || undefined,
    date: row.querySelector('[name="date"]')?.value || '',
    time: row.querySelector('[name="time"]')?.value || '20:00'
  });
  if (!state.editingEvent) {
    const first: {date?: string} = rows[0] ? values(rows[0]) : {};
    list.innerHTML = departureFields(field.checked ? {tbd: true, date: first.date} : {date: first.date});
  } else if (field.checked && !common && rows.length === 1) {
    rows[0].outerHTML = departureFields({...values(rows[0]), tbd: true});
  } else if (field.checked && !common) {
    list.insertAdjacentHTML('afterbegin', departureFields({tbd: true, date: rows[0] ? values(rows[0]).date : ''}));
  } else if (!field.checked && common && rows.length === 1) {
    common.outerHTML = departureFields(values(common));
  }
  syncDepartureStep(field.form);
  updateRemoveButtons();
}
// Creating a race with "Horaires à confirmer": a single common start, no other start to add until the
// race is edited with its real times.
export function syncDepartureStep(form: HTMLFormElement) {
  const creatingPending = !state.editingEvent && form?.elements.eventSchedulePending?.checked;
  const add = form?.querySelector('.add-departure-button');
  if (add) add.hidden = Boolean(creatingPending);
  const bulk = form?.querySelector('[data-bulk-departures]');
  if (bulk) bulk.hidden = Boolean(creatingPending);
  const help = form?.querySelector('[data-departure-help]');
  if (help)
    help.textContent = creatingPending
      ? 'Horaires à confirmer : indique seulement le jour. Tu ajouteras les horaires en modifiant la course.'
      : 'Les dates et heures sont saisies à l’heure de Paris.';
}
export function updateRemoveButtons() {
  const buttons = app.querySelectorAll('[data-action="remove-departure"]');
  buttons.forEach((button: HTMLElement) => {
    button.disabled = buttons.length === 1;
  });
  const form = app.querySelector('form[data-kind="event"]');
  if (form) showPreview(form, previewData(form));
}
// What the calendar's card shows of the race being written.
function previewData(form: HTMLFormElement) {
  const value = (name: string) => form.elements[name]?.value || '';
  return {
    name: value('eventName'),
    format: 'endurance',
    eventType: value('eventType'),
    circuit: value('eventCircuit'),
    durationMinutes: formDurationMinutes(form),
    official: Boolean(form.elements.eventOfficial?.checked || state.editingEvent?.official),
    categories: [...form.querySelectorAll('[name="eventCategory"]:checked')].map(input => input.value),
    details: {},
    departures: [...form.querySelectorAll('.departure-field')].map(row => ({
      date: row.querySelector('[name="date"]').value,
      time: row.querySelector('[name="time"]').value,
      tbd: row.dataset.tbd === 'true'
    }))
  };
}
export function renderEventForm(event: RaceEvent | null = null, options: {date?: string; focusPassword?: boolean} = {}) {
  if (event ? !canEditRace(event) : !can('create_race')) throw Error('Tu n’as pas l’autorisation de créer ou modifier cette course.');
  state.page = 'form';
  state.editingEvent = event ? structuredClone(event) : null;
  // Events of the calendar (solo format): their own short page.
  if (event?.format === 'solo') return editSoloEvent(event, options);
  formSheet(event, event ? 'Modifier l’endurance' : 'Nouvelle endurance').innerHTML =
    `<form class="form-panel event-creation event-stepper" data-kind="event" data-step="${event ? 4 : 1}" data-new="${event ? 'false' : 'true'}"><div class="registration-progress" aria-hidden="true" data-event-progress>${EVENT_STEPS.map((_, index) => `<span class="${index < (event ? 4 : 1) ? 'done' : ''}"></span>`).join('')}</div><p class="registration-step-label" data-event-step-label>Étape ${event ? 4 : 1} sur 4 · ${EVENT_STEPS[event ? 3 : 0]}</p>${previewBox(' is-stepped')}<div class="creation-intro"><span class="creation-kicker">${event ? 'ÉDITION' : 'CONFIGURATION'} DE LA COURSE</span><h2>${event ? 'Mettre à jour la course' : 'Préparer une nouvelle course'}</h2><p>Renseigne les informations essentielles, puis ajoute les départs et les catégories ouvertes aux pilotes.</p></div><section class="creation-card creation-basics event-step" data-event-step="1" ${event ? 'hidden' : ''}><div class="creation-card-heading"><span class="creation-step">01</span><div><h2>Informations générales</h2><p>Le nom et le circuit apparaîtront dans le récapitulatif.</p></div></div>${formatChoice()}<div class="creation-field-grid"><label class="form-label">Nom de l’événement<input name="eventName" maxlength="100" value="${esc(event?.name || '')}" required></label><div class="format-contents" data-format-section="endurance">${durationField(event)}<label class="form-label">Type d’événement <span class="tip-info" tabindex="0" role="button" data-tip="Événement spécial : course officielle ponctuelle, souvent sur un week-end. Championnat ${activeGame === 'iracing' ? 'iRacing' : 'LMU'} : manche du championnat officiel. Championnat privé : course organisée par ta communauté.">ⓘ</span><select name="eventType">${Object.entries(
      EVENT_TYPES
    )
      .map(
        ([key, item]) => `<option value="${key}" ${(event?.eventType || 'private') === key ? 'selected' : ''}>${esc(item.label)}</option>`
      )
      .join(
        ''
      )}</select></label><label class="form-label">Circuit<select name="eventCircuit" required><option value="">Sélectionner un circuit</option>${CIRCUITS.map(c => `<option value="${c.id}" ${(event?.circuit || '') === c.id ? 'selected' : ''}>${esc(c.random ? 'Circuit à confirmer' : c.name)}</option>`).join('')}</select></label></div>${raceInfoFields(event)}<label class="event-schedule-option"><input type="checkbox" name="eventSchedulePending" ${event?.schedulePending ? 'checked' : ''}><span><strong>Horaires à confirmer</strong><small>Tu indiques seulement le jour : les pilotes s’inscrivent et forment leurs équipages, et tu ajoutes les horaires plus tard en modifiant la course.</small></span></label>${!event && state.manager ? '<label class="event-schedule-option"><input type="checkbox" name="eventOfficial"><span><strong>Course officielle</strong><small>Commune à toutes les communautés : chaque pilote s’y inscrit avec la sienne et voit les inscrits de toutes ses communautés.</small></span></label>' : ''}${driverChangeField(event)}</div></section><fieldset class="creation-card creation-fieldset event-step" data-event-step="2" hidden><legend>02 · Catégories autorisées</legend><div class="format-contents" data-format-section="endurance"><p class="creation-help">Choisis une ou plusieurs catégories disponibles pour cette course.</p><div class="event-category-options">${CATEGORIES.map(category => `<label class="event-category-option ${categories[category].css}"><input type="checkbox" name="eventCategory" value="${esc(category)}" ${event?.categories.includes(category) ? 'checked' : ''}>${logo(category)}<span>${esc(category)}</span></label>`).join('')}</div></div></fieldset><fieldset class="creation-card creation-fieldset event-step" data-event-step="3" hidden><legend>03 · Départs possibles</legend><p class="creation-help" data-departure-help>Les dates et heures sont saisies à l’heure de Paris.</p>${bulkDeparturesPanel()}<div id="departureFields" class="departure-fields">${(event?.departures || [{date: options.date}]).map(departureFields).join('')}</div>${button('add-departure', '+ Ajouter un départ', '', 'secondary-button add-departure-button')}</fieldset><section class="creation-card event-step event-recap" data-event-step="4" ${event ? '' : 'hidden'}><div class="creation-card-heading"><span class="creation-step">04</span><div><h2>Récapitulatif</h2><p>Vérifie la course avant de ${event ? 'l’enregistrer' : 'la créer'}. Touche une ligne pour la modifier.</p></div></div><div class="registration-summary" data-event-recap></div>${event && !event.draft ? '<p class="creation-help">Un départ supprimé garde ses inscrits : ils sont prévenus et choisissent un autre horaire. Une catégorie encore utilisée reste.</p>' : ''}</section><div class="creation-actions registration-step-nav event-step-nav">${button('event-step', 'Retour', 'data-step="back" ' + (event ? '' : 'hidden'), 'secondary-button registration-back')}${button('event-step', 'Continuer', 'data-step="next" ' + (event ? 'hidden' : ''), 'primary-button registration-next')}<button type="submit" class="primary-button registration-next" data-event-submit ${event ? '' : 'hidden'}>${event ? 'ENREGISTRER LES MODIFICATIONS' : 'AJOUTER AU PLANNING'}</button></div>${removeDraft(event)}</form>`;
  applyEventFormat(app.querySelector('form[data-kind="event"]'));
  // Several starts at once: the week of the race's first start (or of today).
  const bulk = app.querySelector('[data-bulk-departures]');
  if (bulk) {
    const first = (event?.departures || [])
      .map((departure: Departure) => departure.date)
      .filter(Boolean)
      .sort()[0];
    if (first && first > bulk.dataset.week) bulk.dataset.week = first;
    renderBulkDays(bulk);
  }
  syncDepartureStep(app.querySelector('form[data-kind="event"]'));
  updateRemoveButtons();
  if (event) fillEventRecap(app.querySelector('form[data-kind="event"]'));
  livePreview(app.querySelector('form[data-kind="event"]'), previewData);
  notifyRender();
}

// Step-by-step event form: 1 general information, 2 categories, 3 starts, 4 summary.
// Every field stays in the form; steps are only shown or hidden, so submitEvent reads it as before.
export const EVENT_STEPS = ['Informations générales', 'Catégories', 'Départs', 'Récapitulatif'];
const parisDate = new Intl.DateTimeFormat('fr-FR', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'});
export function fillEventRecap(form: HTMLFormElement) {
  const recap = form?.querySelector('[data-event-recap]');
  if (!recap) return;
  const value = (name: string) => form.elements[name]?.value || '';
  const selectedText = (name: string) => form.elements[name]?.selectedOptions?.[0]?.textContent || '—';
  const cats = [...form.querySelectorAll('[name="eventCategory"]:checked')].map(input => input.value);
  const deps = [...form.querySelectorAll('.departure-field')]
    .map(row => {
      const date = row.querySelector('[name="date"]').value,
        time = row.querySelector('[name="time"]').value;
      return date
        ? `${parisDate.format(new Date(`${date}T00:00:00Z`))} · ${row.dataset.tbd === 'true' ? 'à définir' : timeLabel(time)}`
        : '';
    })
    .filter(Boolean);
  const row = (step: number, label: string, content: string) =>
    `<button type="button" class="registration-summary-row" data-action="event-step" data-step="${step}"><span>${label}</span><strong>${content}</strong><em>Modifier</em></button>`;
  recap.innerHTML =
    officialLookalike(form) +
    row(1, 'Course', `${esc(value('eventName') || '—')} · ${esc(durationLabel(formDurationMinutes(form)))}`) +
    row(1, 'Type', esc(selectedText('eventType')) + (form.elements.eventSchedulePending?.checked ? ' · Horaires à confirmer' : '')) +
    row(1, 'Circuit', esc(value('eventCircuit') ? selectedText('eventCircuit') : '—')) +
    (raceInfoRecap(form) ? row(1, 'Infos', esc(raceInfoRecap(form))) : '') +
    row(2, 'Catégories', cats.length ? cats.map(category => `${logo(category)} ${esc(category)}`).join(' ') : '—') +
    row(3, 'Départs', deps.length ? esc(deps.join(' · ')) : '—');
}
// A new race of the community that looks like an official one (same circuit, same start or days): its pilots can enter
// the official race with their community instead of a copy (Nathan 2026-12-16). Said in the summary, not in a window.
function officialLookalike(form: HTMLFormElement) {
  if (form.dataset.new !== 'true' || form.elements.eventOfficial?.checked) return '';
  const departures = [...form.querySelectorAll('.departure-field')]
    .map(row => {
      const date = row.querySelector('[name="date"]')?.value,
        time = row.querySelector('[name="time"]')?.value;
      return date ? {startsAt: parisStart(date, row.dataset.tbd === 'true' ? '12:00' : time)} : null;
    })
    .filter(departure => departure !== null);
  const race = {circuit: form.elements.eventCircuit?.value || '', departures};
  const official = (state.events || []).find(item => item.official && sameRace(race, item));
  if (!official) return '';
  return `<p class="official-lookalike" role="note"><strong>Cette course existe déjà en officielle : « ${esc(official.name)} ».</strong> Tes pilotes peuvent s’y inscrire avec ta communauté, sans créer de copie. <a href="/${activeGame}/#event=${esc(official.id)}">Voir l’officielle</a></p>`;
}
function validateEventStep(form: HTMLFormElement, step: number) {
  const section = form.querySelector(`[data-event-step="${step}"]`);
  for (const field of section?.querySelectorAll('input,select') || []) {
    if (!field.checkValidity()) {
      field.reportValidity();
      throw Error('Complète les champs de cette étape.');
    }
  }
  if (step === 2 && !form.querySelector('[name="eventCategory"]:checked')) throw Error('Sélectionne au moins une catégorie.');
}
export function goToEventStep(form: HTMLFormElement, target: any) {
  const current = Number(form.dataset.step) || 1;
  const wanted = target === 'next' ? current + 1 : target === 'back' ? current - 1 : Number(target);
  if (!(wanted >= 1 && wanted <= 4)) return;
  if (wanted > current) for (let step = current; step < wanted; step++) validateEventStep(form, step);
  form.dataset.step = String(wanted);
  form.querySelectorAll('[data-event-step]').forEach(section => {
    section.hidden = Number(section.dataset.eventStep) !== wanted;
  });
  form.querySelectorAll('[data-event-progress] span').forEach((bar, index: number) => bar.classList.toggle('done', index < wanted));
  form.querySelector('[data-event-step-label]').textContent = `Étape ${wanted} sur 4 · ${EVENT_STEPS[wanted - 1]}`;
  form.querySelector('[data-step="back"]').hidden = wanted === 1;
  form.querySelector('[data-step="next"]').hidden = wanted === 4;
  form.querySelector('[data-event-submit]').hidden = wanted !== 4;
  if (wanted === 4) fillEventRecap(form);
  form.scrollIntoView({block: 'start', behavior: 'auto'});
}
