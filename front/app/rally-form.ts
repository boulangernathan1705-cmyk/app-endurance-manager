// « Soirée rallye » of AC Rally, on one page as every event (Nathan 2026-12-23): its card on top, then folded lines that say
// what they hold. One entry covers the whole evening; its stages may stay open.
import type {RaceEvent, Row} from '../types.ts';
import {fold, say, sayStream, setStreamTime, simChoice, streamFields, syncStream, typeField, typeOf} from './solo-form-fields.ts';
import {esc, notifyRender, showError, state} from './core.ts';
import {formSheet} from './event-form-shell.ts';
import {departureFields} from './event-departure-fields.ts';
import {saveEvent} from './plan-data.ts';
import {checkPlan, planActions, planError} from './plan-sheets.ts';
import {ownChannel, streamerField, streamerIn} from './plan-streamer.ts';
import {previewBox, showPreview} from './plan-preview.ts';
import {longDay} from './plan-page.ts';
import {WEATHERS} from './solo.ts';
import {timeLabel} from '../dates.ts';
import {EVENT_SIMS} from '../../shared/catalog.ts';

const ACCESS: Record<string, string> = {OPEN: 'open', SAFE: 'safe'};
const MAX_STAGES = 20;
const options = (name: string, legend: string, values: string[][], chosen: string) =>
  `<fieldset class="sim-options" data-rally-choice="${name}"><legend class="form-label">${legend}</legend><div class="sim-option-row">${values.map(([value, label]) => `<label class="sim-option"><input type="radio" name="${name}" value="${value}" ${value === chosen ? 'checked' : ''} required><span>${label}</span></label>`).join('')}</div></fieldset>`;
const stageField = (stage = '') =>
  `<div class="solo-form-row rally-stage"><label class="form-label">Spéciale et variante<input name="rallyStage" maxlength="60" value="${esc(stage)}" placeholder="Lieu, spéciale, sens"></label><button type="button" class="secondary-button" data-rally-remove>Retirer</button></div>`;
// `start`: a new evening filled as the last one, or what was already said for another game.
export function renderRallyEventForm(event: RaceEvent | null = null, start: Row = {}) {
  const shown: Row = {...event, ...start},
    details: Row = shown.details || {},
    round: Row = shown.rounds?.[0] || {},
    departure = shown.departures[0],
    kind = details.type || '';
  const mode = details.rallyCarMode || (round.car ? 'car' : round.category ? 'category' : 'all');
  const when = departureFields({id: departure.id, date: departure.date, time: departure.time}).replace(
    /<button[^>]*data-action="remove-departure"[^>]*>.*?<\/button>/,
    ''
  );
  const body = formSheet(event?.draft ? null : event, `${kind || 'Soirée rallye'} · ${longDay(departure.date)}`, 'create-event');
  state.editingEvent = event;
  body.innerHTML = `<form class="form-panel event-creation solo-event-form rally-event-form plan-sheet plan-event" data-kind="rally-event" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    ${previewBox()}
    ${event ? '' : `<input type="hidden" name="eventType" value="${esc(kind)}">`}
    ${event && event.sim === 'acrally' ? '' : `<fieldset class="sim-options"><legend class="form-label">Jeu</legend><div class="sim-option-row">${EVENT_SIMS.map(item => simChoice(item, 'acrally')).join('')}</div></fieldset>`}
    <div class="plan-folds">${fold(
      'stages',
      `<div data-rally-stages>${(details.rallyStages || []).map(stageField).join('')}</div><button type="button" class="secondary-button" data-rally-add>+ Ajouter une spéciale</button>
      <div class="solo-form-row"><label class="form-label">Météo <small>(facultatif)</small><select name="rallyWeather"><option value="">À définir</option>${WEATHERS.map(([value, icon, label]) => `<option value="${value}" ${round.weather === value ? 'selected' : ''}>${icon} ${label}</option>`).join('')}</select></label><label class="form-label">Durée en minutes <small>(facultatif)</small><input name="rallyMinutes" type="number" min="5" max="600" step="1" value="${details.rallyEstimatedMinutes || ''}" placeholder="Ex. 60"></label></div>`
    )}
    ${fold(
      'lobby',
      `${options(
        'rallyAccess',
        'Accès au lobby',
        [
          ['open', 'OPEN'],
          ['safe', 'SAFE']
        ],
        ACCESS[kind] || shown.access || 'open'
      )}
      <label class="form-label" data-rally-password>Mot de passe <small>(facultatif)</small><input name="eventPassword" maxlength="30" value="${esc(details.password || '')}" autocomplete="off"></label>
      <div class="solo-form-row"><label class="form-label">Hôte, pseudo en jeu <small>(facultatif)</small><input name="rallyHost" maxlength="60" value="${esc(details.rallyHost || '')}"></label><label class="form-label">Places<input name="rallyCapacity" type="number" min="2" max="16" step="1" value="${round.capacity || shown.capacity || 16}" required></label></div>
      ${options(
        'rallyCarMode',
        'Voitures',
        [
          ['all', 'Choix libre'],
          ['category', 'Catégorie'],
          ['car', 'Même voiture']
        ],
        mode
      )}
      <label class="form-label" data-rally-category>Catégorie<input name="rallyCategory" maxlength="40" value="${esc(round.category || '')}" placeholder="Son nom dans le jeu"></label><label class="form-label" data-rally-car>Voiture<input name="rallyCar" maxlength="60" value="${esc(round.car || '')}" placeholder="Son nom dans le jeu"></label>`
    )}
    ${fold('start', `<div class="solo-form-start">${when}</div>`)}
    ${fold('stream', streamFields(details) + streamerField(event))}
    ${fold('more', `<label class="form-label">Nom<input name="eventName" maxlength="100" value="${esc(shown.name || '')}" required></label>${event ? typeField(kind) : ''}<label class="form-label">Info <small>(facultatif)</small><input name="eventNote" maxlength="120" value="${esc(details.note || '')}" placeholder="Discord, débutants, déroulement…"></label>`)}</div>
    ${planActions(event)}</form>`;
  const form: HTMLFormElement = body.querySelector('form');
  form.addEventListener('change', ({target}: Row) => {
    // Another game: its own form, as « ＋ » opens it.
    if (target.name === 'eventSim') {
      const date = form.querySelector('[name="date"]').value;
      import('./plan-event-form.ts')
        .then(({renderPlanEvent}) => renderPlanEvent(event, {date, type: kind, sim: target.value}))
        .catch(showError);
      return;
    }
    if (target.name === 'eventType') {
      const access = ACCESS[target.value];
      if (access) form.elements.rallyAccess.value = access;
    }
    // Another streamer: his usual hours.
    if (target.name === 'streamerId') {
      const channel = streamerIn(form);
      setStreamTime(form, channel?.streamTime, channel?.streamEnd);
    }
    // The pickers and the start write their hidden field on the document, after this listener.
    setTimeout(() => {
      if (form.isConnected) sync(form);
    });
  });
  form.addEventListener('input', () => sync(form));
  form.addEventListener('click', ({target}: Row) => {
    if (target.closest('[data-rally-add]')) {
      const list = form.querySelector('[data-rally-stages]');
      list.insertAdjacentHTML('beforeend', stageField());
      list.querySelector('.rally-stage:last-child input').focus();
    } else if (target.closest('[data-rally-remove]')) target.closest('.rally-stage').remove();
    else return;
    sync(form);
  });
  sync(form);
  notifyRender();
}
// The fields that depend on another one, what each folded line says, and the card on top.
function sync(form: HTMLFormElement) {
  for (const [selector, active, optional] of [
    ['[data-rally-password]', form.elements.rallyAccess.value === 'safe', true],
    ['[data-rally-category]', form.elements.rallyCarMode.value === 'category', false],
    ['[data-rally-car]', form.elements.rallyCarMode.value === 'car', false]
  ] as [string, boolean, boolean][]) {
    const label = form.querySelector(selector),
      input = label.querySelector('input');
    label.hidden = !active;
    input.disabled = !active;
    input.required = active && !optional;
  }
  // A type named OPEN or SAFE already says the access.
  form.querySelector('[data-rally-choice="rallyAccess"]').hidden = Boolean(ACCESS[typeOf(form)]);
  form.querySelector('[data-rally-add]').hidden = form.querySelectorAll('[name="rallyStage"]').length >= MAX_STAGES;
  syncStream(form);
  const data = rallyFormData(form),
    {details} = data,
    [round] = data.rounds,
    [departure] = data.departures,
    stages = details.rallyStages.length;
  say(
    form,
    'stages',
    stages ? `${stages} spéciale${stages > 1 ? 's' : ''}` : 'Spéciales à choisir ce soir-là',
    [
      stages ? details.rallyStages.join(', ') : '',
      WEATHERS.find(([value]) => value === round.weather)?.[2],
      details.rallyEstimatedMinutes ? `environ ${details.rallyEstimatedMinutes} min` : ''
    ]
      .filter(Boolean)
      .join(' · ')
  );
  say(
    form,
    'lobby',
    `${data.access.toUpperCase()} · ${round.capacity} places`,
    [
      round.car ||
        round.category ||
        (details.rallyCarMode === 'all'
          ? 'Voitures au choix'
          : details.rallyCarMode === 'car'
            ? 'Voiture à indiquer'
            : 'Catégorie à indiquer'),
      details.rallyHost && `Hôte ${details.rallyHost}`,
      details.password && 'Avec mot de passe'
    ]
      .filter(Boolean)
      .join(' · ')
  );
  say(form, 'start', `Départ ${timeLabel(departure.time)}`, departure.date ? longDay(departure.date) : '');
  sayStream(form, details.streamTime, details.streamEnd, details.streamUrl);
  say(form, 'more', data.name || 'Nom à indiquer', details.note || 'Info');
  showPreview(form, data);
}
export function rallyFormData(form: HTMLFormElement) {
  const value = (name: string) => form.elements[name].value.trim(),
    access = value('rallyAccess'),
    mode = value('rallyCarMode');
  const stages = [...form.querySelectorAll('[name="rallyStage"]')].map(input => input.value.trim()).filter(Boolean),
    minutes = value('rallyMinutes');
  const start = form.querySelector('.departure-field'),
    live = (name: string) => (form.elements[name] && !form.elements[name].disabled ? form.elements[name].value : '');
  const details: Row = {
    type: typeOf(form) || access.toUpperCase(),
    password: access === 'safe' ? value('eventPassword') : '',
    note: value('eventNote'),
    rallyHost: value('rallyHost'),
    rallyCarMode: mode,
    rallyStages: stages,
    rallyEstimatedMinutes: minutes ? Number(minutes) : null,
    streamTime: live('eventStreamTime'),
    streamEnd: live('eventStreamEnd')
  };
  if (details.streamTime) Object.assign(details, ownChannel(form));
  return {
    name: value('eventName'),
    format: 'solo',
    sim: 'acrally',
    access,
    categories: [],
    rounds: [
      {
        circuit: stages[0] || '',
        durationMinutes: minutes ? Number(minutes) : 60,
        capacity: Number(value('rallyCapacity')),
        categories: [],
        category: mode === 'category' ? value('rallyCategory') : '',
        car: mode === 'car' ? value('rallyCar') : '',
        weather: value('rallyWeather')
      }
    ],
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
export async function submitRallyEvent(form: HTMLFormElement) {
  if (!checkPlan(form)) return;
  try {
    await saveEvent(rallyFormData(form), 'Soirée rallye modifiée.', form.elements.streamerId?.value);
  } catch (error) {
    planError(form, error.message);
  }
}
