// « Stream libre »: a free-form event of the community, on one page, being prepared or already published. Its native card
// is its live preview.
import type {Departure, RaceEvent, Row} from '../types.ts';
import {formSheet} from './event-form-shell.ts';
import {parisToday} from './event-departure-fields.ts';
import {state, esc, notifyRender} from './core.ts';
import {fold, folded, say, sayStream} from './solo-form-fields.ts';
import {lastLike, saveEvent} from './plan-data.ts';
import {longDay} from './plan-page.ts';
import {planActions, planError} from './plan-sheets.ts';
import {myChannel, streamerField, streamerIn} from './plan-streamer.ts';
import {logoField, showLogo} from './stream-logo.ts';
import {streamEventCard} from './home-view.ts';
import {streamDetails, streamStart, isStream} from '../../shared/stream.ts';

export function renderStreamForm(event: RaceEvent | null = null, {date = ''} = {}) {
  const mine = myChannel(),
    last = event ? null : lastLike('', 'stream')?.details;
  const details = event
    ? streamDetails(event)
    : {
        ...streamDetails({}),
        ...mine,
        streamerName: mine.name,
        streamTime: mine.streamTime || last?.streamTime || '20:00',
        streamEnd: mine.streamEnd || (last ? last.streamEnd || '' : '23:30')
      };
  const departure: Partial<Departure> = event?.departures?.[0] || {date};
  const title = `<label class="form-label">Titre<input name="eventName" maxlength="100" value="${esc(event?.name || '')}" placeholder="Le programme de ta soirée" required></label>`;
  const identity = `<label class="form-label">Nom du streamer <small>(facultatif)</small><input name="streamerName" maxlength="60" value="${esc(details.streamerName)}" placeholder="Ton pseudo"></label>
    <label class="form-label">Lien du stream <small>(facultatif)</small><input name="streamUrl" maxlength="200" value="${esc(details.streamUrl)}" placeholder="Twitch, YouTube ou Kick" list="stream-links"></label><datalist id="stream-links"></datalist>${logoField(details.logoUrl)}`;
  const when = `<div class="solo-form-row"><label class="form-label">Jour<input name="streamDate" type="date" value="${esc(departure.date || '')}" ${event ? '' : `min="${parisToday()}"`} required data-date-picker></label><label class="form-label">Début du stream<input name="streamTime" type="time" value="${esc(details.streamTime)}"></label><label class="form-label">Fin <small>(facultatif)</small><input name="streamEnd" type="time" value="${esc(details.streamEnd)}"></label></div>
    <label class="sim-option stream-race-toggle" ${details.isRace ? '' : 'hidden'}><input type="checkbox" name="streamRace" ${details.isRace ? 'checked' : ''}><span>🏁 Je diffuse une course</span></label>
    <div class="stream-race" ${details.isRace ? '' : 'hidden'}><label class="form-label">Départ de la course<input name="raceTime" type="time" value="${esc(details.raceTime)}"></label></div>`;
  const about = `<label class="form-label">Jeu ou activité <small>(facultatif)</small><input name="activity" maxlength="100" value="${esc(details.activity)}" placeholder="Ex. Automobilista 2, rallye, discussion…"></label>
    <label class="form-label">Description <small>(facultatif)</small><textarea name="description" maxlength="1200" rows="4" placeholder="Présente ton programme, l’ambiance ou les infos à partager…">${esc(details.description)}</textarea></label>`;
  const body = formSheet(event?.draft ? null : event, `Stream · ${longDay(departure.date!)}`, 'planning');
  state.editingEvent = event ? structuredClone(event) : null;
  body.innerHTML = `<form class="form-panel event-creation stream-event-form plan-sheet plan-event" data-kind="stream-event" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    <div class="stream-form-preview" data-stream-card-preview inert></div>${title}
    <p class="creation-help" data-stream-duplicate hidden></p>
    <div class="plan-folds">${fold('stream', when + streamerField(event))}${fold('about', about)}${fold('identity', identity)}</div>${planActions(event)}</form>`;
  const form = body.querySelector('form');
  form.addEventListener('input', ({target}: Row) => {
    if (target.type === 'file') return;
    // Another streamer: his channel and his hours take the place of the previous ones.
    if (target.name === 'streamerId') useChannel(form, streamerIn(form));
    sync(form);
  });
  sync(form);
  notifyRender();
}
function useChannel(form: HTMLFormElement, channel: Row) {
  if (!channel) return;
  for (const [name, value] of [
    ['streamerName', channel.name],
    ['streamUrl', channel.streamUrl],
    ['logoUrl', channel.logoUrl]
  ])
    form.elements[name].value = value;
  if (channel.streamTime) form.elements.streamTime.value = channel.streamTime;
  if (channel.streamEnd) form.elements.streamEnd.value = channel.streamEnd;
}
export function streamFormData(form: HTMLFormElement) {
  const value = (name: string) => form.elements[name].value.trim(),
    isRace = form.elements.streamRace.checked;
  const details = {
    streamerName: value('streamerName'),
    logoUrl: value('logoUrl'),
    activity: value('activity'),
    description: value('description'),
    isRace,
    streamTime: value('streamTime'),
    streamEnd: value('streamEnd'),
    raceTime: isRace ? value('raceTime') : '',
    streamUrl: value('streamUrl')
  };
  return {
    name: value('eventName'),
    format: 'solo',
    sim: 'stream',
    access: 'open',
    rounds: [{circuit: '', durationMinutes: 60, categories: []}],
    categories: [],
    details,
    departures: [
      {
        id: state.editingEvent?.departures?.[0]?.id,
        date: value('streamDate'),
        time: streamStart(details.streamTime, details.raceTime),
        tbd: false
      }
    ]
  };
}
// The card on top and the folded lines follow the form.
function sync(form: HTMLFormElement) {
  const event: Row = streamFormData(form),
    departure = event.departures[0],
    {details} = event;
  // The preview needs a date tile only; the server resolves the actual Paris start time on save.
  departure.startsAt = departure.date ? Date.parse(`${departure.date}T12:00:00Z`) : null;
  form.querySelector('.stream-race').hidden = !details.isRace;
  form.querySelector('[data-stream-card-preview]').innerHTML = streamEventCard(event as RaceEvent, {preview: true});
  showLogo(form);
  sayStream(
    form,
    details.streamTime || details.raceTime,
    details.streamTime ? details.streamEnd : '',
    details.streamUrl,
    departure.date ? longDay(departure.date) : ''
  );
  say(form, 'about', details.activity || 'Jeu, description', details.description.split('\n')[0] || 'Facultatif');
  say(form, 'identity', details.streamerName || 'Nom du streamer', 'Nom, lien, logo');
  const channel = streamerIn(form);
  form.querySelector('#stream-links').innerHTML = [channel?.streamUrl, channel?.streamUrl2]
    .filter(Boolean)
    .map(url => `<option value="${esc(url)}"></option>`)
    .join('');
  // An event of that day already streamed (« En stream »): announcing it again would make two stream posters.
  const twin =
    departure.date &&
    state.events.find(
      item =>
        item.format === 'solo' &&
        !isStream(item) &&
        item.id !== state.editingEvent?.id &&
        item.details?.streamTime &&
        (item.departures || []).some(
          start =>
            Number.isFinite(Number(start.startsAt)) &&
            new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris'}).format(Number(start.startsAt)) === departure.date
        )
    );
  const note = form.querySelector('[data-stream-duplicate]');
  note.hidden = !twin;
  note.textContent = twin ? `« ${twin.name} » est déjà annoncé en stream ce jour-là.` : '';
}
export async function submitStreamEvent(form: HTMLFormElement) {
  if (form.dataset.logoBusy) return;
  const data = streamFormData(form),
    {isRace, streamTime, raceTime} = data.details;
  const when = (message: string) => {
    folded(form, 'stream').open = true;
    planError(form, message);
  };
  planError(form, '');
  if (!data.name) return planError(form, 'Donne un titre à ton stream.');
  if (!data.departures[0].date) return when('Choisis le jour du stream.');
  if (!streamTime && !raceTime) return when(isRace ? 'Indique l’heure du stream ou celle du départ.' : 'Indique l’heure du stream.');
  try {
    await saveEvent(data, 'Stream modifié.', form.elements.streamerId?.value);
  } catch (error) {
    planError(form, error.message);
  }
}
