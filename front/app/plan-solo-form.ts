// « Course officielle » of LMU solo (Nathan 2026-12-21): a Daily, a Hebdo or a championship race that the streamer runs
// with his community. It becomes a card of the calendar that the pilots enter (a stream with details.join,
// shared/stream.ts); the entry in the game itself stays theirs to make.
import type {EventDetails, RaceEvent, Row} from '../types.ts';
import {formSheet} from './event-form-shell.ts';
import {state, esc, notifyRender} from './core.ts';
import {addMinutes, endBefore, fold, folded, sayStream, setClock, timeInput} from './solo-form-fields.ts';
import {previewBox, showPreview} from './plan-preview.ts';
import {LEVELS, officialChange, officialProgramme, raceDate, racesOfDay} from './plan-official.ts';
import {drafts, saveEvent} from './plan-data.ts';
import {longDay} from './plan-page.ts';
import {planActions, planError} from './plan-sheets.ts';
import {myChannel, streamerField, streamerIn} from './plan-streamer.ts';
import {timeLabel} from '../dates.ts';
import {addDays} from '../../shared/start-times.ts';
import {raceNextDay, streamStart} from '../../shared/stream.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';

const KINDS: Record<string, string> = {weekly: 'Hebdo', championship: 'Championnat'};
let races: ReturnType<typeof racesOfDay> = {daily: {}, timed: [], known: false, season: false};
const generic = (rank: string) => ({kind: 'daily', label: `Daily ${LEVELS.find(([key]) => key === rank)![1]}`, rank});
// The circuit with its flag, then the rest: « Hebdo · 🇧🇪 Spa · 20h ».
const raceText = (text: string, join?: Row | null, kind = '') =>
  `<small>${kind ? `${esc(kind)} · ` : ''}${trackFlag(join?.circuitId) || trackFlag(join?.circuit)}${esc(text)}</small>`;
const isLevel = (kind: string) => LEVELS.some(([rank]) => rank === kind);
const savedJoin = (form: HTMLFormElement) => JSON.parse(form.dataset.join || 'null');
function chosenJoin(form: HTMLFormElement) {
  const kind = form.elements.soloKind.value;
  if (!kind) return null;
  if (!isLevel(kind)) return races.timed.find(race => race.key === kind)?.join || savedJoin(form);
  const key = form.elements.soloRace?.value;
  return (races.daily[kind] || []).find((race: Row) => race.key === key)?.join || (key === 'kept' ? savedJoin(form) : generic(kind));
}
export async function renderPlanSolo(event: RaceEvent | null = null, day = '') {
  // The day of the race: a stream may start the evening before.
  const date = event ? raceDate(event)! : day,
    body = formSheet(event?.draft ? null : event, `Course officielle · ${longDay(date)}`, 'planning');
  state.editingEvent = event ? structuredClone(event) : null;
  notifyRender();
  const data = await officialProgramme();
  races = racesOfDay(data, date);
  if (!body.isConnected) return;
  const mine = myChannel(),
    last = drafts()
      .filter((item: Row) => item.details?.join && item.draft.mine && item !== event)
      .at(-1)?.details;
  const join: Row | undefined = event?.details.join,
    details: Partial<EventDetails> = event?.details || {
      streamTime: mine.streamTime || last?.streamTime || '20:30',
      streamEnd: mine.streamEnd || last?.streamEnd || '22:30'
    };
  const current = join && (join.kind === 'daily' ? join.rank : races.timed.find(race => race.join.label === join.label)?.key || 'kept');
  const row = (value: unknown, title: string, text: string) =>
    `<label class="plan-row plan-tick"><input type="radio" name="soloKind" value="${esc(value)}" ${value === current ? 'checked' : ''}><span><strong>${esc(title)}</strong>${text}</span></label>`;
  const timed = [
    ...races.timed.map(race => row(race.key, race.name, raceText(race.text, race.join, KINDS[race.join.kind]))),
    ...(current === 'kept' ? [row('kept', join!.race || join!.label, raceText(join!.circuit || '', join, KINDS[join!.kind]))] : [])
  ].join('');
  const change = event ? officialChange(event, data) : '';
  body.innerHTML = `<form class="form-panel event-creation plan-sheet plan-event" data-kind="plan-solo" data-date="${esc(date)}" data-join="${esc(JSON.stringify(join || null))}" data-start="${esc(join && join.kind !== 'daily' ? details.raceTime || '' : '')}" novalidate><p class="plan-error" role="alert" data-plan-error ${change ? '' : 'hidden'}>${esc(change)}</p>
    ${previewBox()}
    <p class="form-label">Un Daily</p><div class="plan-types is-levels">${LEVELS.map(([rank, label]) => `<label class="sim-option is-${rank}"><input type="radio" name="soloKind" value="${rank}" ${current === rank ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
    <div class="plan-rows" data-plan-races></div>
    ${timed ? `<p class="form-label">Avec un horaire fixe ce jour-là</p><div class="plan-rows">${timed}</div><div data-plan-starts></div>` : ''}
    <div class="plan-folds">${fold('stream', `<div class="solo-form-row">${timeInput('streamStart', 'Début du stream', details.streamTime)}${timeInput('streamEnd', 'Fin du stream', details.streamEnd)}</div>${streamerField(event)}`)}</div>
    <p class="creation-help">Ta commu s’inscrit ici. L’inscription à la course se fait aussi dans le jeu.</p>${planActions(event)}</form>`;
  const form = body.querySelector('form');
  form.addEventListener('change', ({target}: Row) => {
    planError(form, '');
    if (target.name === 'soloKind') {
      drawRaces(form);
      drawStarts(form);
    }
    if (target.name === 'soloStart') streamAround(form);
    // Another streamer: his usual hours, around no race of a fixed time.
    if (target.name === 'streamerId' && !form.elements.soloStart?.value) {
      const channel = streamerIn(form);
      setClock(form.elements.streamStart, channel?.streamTime);
      setClock(form.elements.streamEnd, channel?.streamEnd);
    }
    // The pickers write their hidden field on the document, after this listener.
    setTimeout(() => {
      if (form.isConnected) sync(form);
    });
  });
  drawRaces(form);
  drawStarts(form);
  sync(form);
}
// These races start at fixed times, with few attempts: he says which start he takes (Nathan 2026-12-22).
function drawStarts(form: HTMLFormElement) {
  const box = form.querySelector('[data-plan-starts]'),
    kind = form.elements.soloKind.value;
  if (!box) return;
  if (!kind || isLevel(kind)) {
    box.innerHTML = '';
    return;
  }
  const race = races.timed.find(item => item.key === kind),
    saved = !race || race.join.label === savedJoin(form)?.label ? form.dataset.start : '';
  const starts = [...new Set([...(race?.starts || []), saved].filter(Boolean))].sort(),
    chosen = saved || (starts.length === 1 ? starts[0] : '');
  box.innerHTML = starts.length
    ? `<fieldset class="sim-options"><legend class="form-label">Départ officiel</legend><div class="sim-option-row">${starts.map(time => `<label class="sim-option"><input type="radio" name="soloStart" value="${time}" ${time === chosen ? 'checked' : ''}><span>${timeLabel(time)}</span></label>`).join('')}</div></fieldset>`
    : '';
  if (chosen && !saved) streamAround(form);
}
// The stream starts 30 minutes before that start and ends with the race, to change if needed.
function streamAround(form: HTMLFormElement) {
  const time = form.elements.soloStart.value,
    race = races.timed.find(item => item.key === form.elements.soloKind.value);
  setClock(form.elements.streamStart, addMinutes(time, -30));
  if (race) setClock(form.elements.streamEnd, addMinutes(time, Math.ceil(race.minutes / 15) * 15));
}
// The races of the chosen level; none has to be chosen (he may decide on stream).
function drawRaces(form: HTMLFormElement) {
  const rank = form.elements.soloKind.value,
    list = races.daily[rank],
    join = savedJoin(form),
    box = form.querySelector('[data-plan-races]');
  if (!list) {
    box.innerHTML = '';
    return;
  }
  const saved =
    join?.kind === 'daily' && join.rank === rank
      ? list.find((race: Row) => race.join.label === join.label)?.key || (join.race ? 'kept' : '')
      : null;
  const rows = [
    ...list,
    ...(saved === 'kept' ? [{key: 'kept', name: join.race, text: join.circuit || '', join}] : []),
    {key: '', name: 'On verra en stream', text: list.length ? '' : 'Les Daily de cette semaine ne sont pas encore annoncés'}
  ];
  const checked = saved ?? rows[0].key;
  box.innerHTML = rows
    .map(
      race =>
        `<label class="plan-row plan-tick"><input type="radio" name="soloRace" value="${esc(race.key)}" ${race.key === checked ? 'checked' : ''}><span><strong>${esc(race.name)}</strong>${race.text ? raceText(race.text, race.join) : ''}</span></label>`
    )
    .join('');
}
function formEvent(form: HTMLFormElement) {
  const join = chosenJoin(form),
    streamTime = form.elements.streamStart.value,
    streamEnd = form.elements.streamEnd.value,
    raceTime = join.kind === 'daily' ? '' : form.elements.soloStart?.value || '';
  // Another streamer chosen: his name and his link. Else what the event already says.
  const kept = state.editingEvent,
    channel = streamerIn(form),
    same = kept && (!channel || !kept.draft || channel.id === kept.draft.streamer.id);
  const {name: streamerName = '', streamUrl = ''} = same
    ? {name: kept.details.streamerName, streamUrl: kept.details.streamUrl}
    : channel || {};
  return {
    name: join.label,
    format: 'solo',
    sim: 'stream',
    access: 'open',
    rounds: [{circuit: '', durationMinutes: 60, categories: []}],
    categories: [],
    details: {
      streamTime,
      streamEnd,
      isRace: Boolean(raceTime),
      raceTime,
      activity: 'Le Mans Ultimate',
      streamerName,
      streamUrl: streamUrl || '',
      join
    },
    departures: [
      {
        id: kept?.departures[0].id,
        date: raceNextDay(streamTime, raceTime) ? addDays(form.dataset.date, -1) : form.dataset.date,
        time: streamStart(streamTime, raceTime),
        tbd: false
      }
    ]
  };
}
function sync(form: HTMLFormElement) {
  const box = form.querySelector('[data-plan-preview]');
  sayStream(form, form.elements.streamStart.value, form.elements.streamEnd.value, streamerIn(form)?.streamUrl);
  if (!chosenJoin(form)) {
    box.innerHTML = '';
    box.hidden = true;
    return;
  }
  showPreview(form, formEvent(form));
}
export async function submitPlanSolo(form: HTMLFormElement) {
  if (!chosenJoin(form)) return planError(form, 'Choisis une course.');
  if (form.elements.soloStart && !form.elements.soloStart.value) return planError(form, 'Choisis ton départ officiel.');
  if (endBefore(form.elements.streamStart.value, form.elements.streamEnd.value)) {
    folded(form, 'stream').open = true;
    return planError(form, 'La fin du stream doit être après son début.');
  }
  try {
    await saveEvent(formEvent(form), 'Stream modifié.', form.elements.streamerId?.value);
  } catch (error) {
    planError(form, error.message);
  }
}
