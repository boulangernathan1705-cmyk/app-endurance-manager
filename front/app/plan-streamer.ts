// The streamers of the community on the planning: each keeps his own channel (« Ma chaîne »), and an event can be
// prepared for another one, with his name, his link and his hours, never one's own by mistake.
import type {RaceEvent, Row} from '../types.ts';
import {formSheet} from './event-form-shell.ts';
import {state, esc, api, notifyRender} from './core.ts';
import {openPlanning} from './plan-page.ts';
import {planError} from './plan-sheets.ts';
import {logoField, showLogo} from './stream-logo.ts';
import {streamUrl} from '../../shared/stream.ts';

export const streamers = () => state.planning?.streamers || [];
// Without a saved channel: his name, and the community's link.
export const myChannel = () =>
  streamers().find((item: Row) => item.mine) || {
    id: state.user?.id,
    name: (state.user?.name || '').slice(0, 60),
    streamUrl: state.communityStreamUrl || '',
    streamUrl2: '',
    logoUrl: '',
    streamTime: '',
    streamEnd: '',
    mine: true
  };
export const channelOf = (id: string) => streamers().find((item: Row) => item.id === id) || (id === state.user?.id ? myChannel() : null);
// Who streams the event: asked only when there is a choice.
export function streamerField(event: RaceEvent | null = null) {
  const others = streamers().filter((item: Row) => !item.mine),
    mine = myChannel(),
    chosen = event?.draft?.streamer.id || mine.id;
  if (event && !event.draft) return '';
  const list = [mine, ...others];
  // He left the community or has no channel here: the event keeps him.
  if (!list.some(item => item.id === chosen)) list.push({id: chosen, name: event!.draft.streamer.name});
  return list.length < 2
    ? ''
    : `<label class="form-label">Streamer<select name="streamerId">${list.map(item => `<option value="${esc(item.id)}" ${item.id === chosen ? 'selected' : ''}>${esc(item.name)}${item.mine ? ' (moi)' : ''}</option>`).join('')}</select></label>`;
}
export const streamerIn = (form: HTMLFormElement) =>
  channelOf(form.elements.streamerId?.value) || (state.editingEvent ? null : myChannel());
// Its own link on the event, only when it is not the community's (Administration › Discord).
export function ownChannel(form: HTMLFormElement) {
  const channel = streamerIn(form);
  if (!channel)
    return {streamUrl: state.editingEvent?.details?.streamUrl || '', streamerName: state.editingEvent?.details?.streamerName || ''};
  const url = streamUrl(channel.streamUrl);
  return url && url !== streamUrl(state.communityStreamUrl) ? {streamUrl: url, streamerName: channel.name} : {};
}

export function renderChannel() {
  const mine = myChannel();
  const body = formSheet(null, 'Ma chaîne', 'planning');
  const field = (name: string, label: string, value: unknown, extra = '') =>
    `<label class="form-label">${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
  body.innerHTML = `<form class="form-panel event-creation stream-event-form plan-sheet" data-kind="plan-channel" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    <p class="creation-help">Reprise à chaque stream que tu ajoutes au planning.</p>
    ${field('streamerName', 'Nom du streamer', mine.name, 'maxlength="60"')}
    ${field('streamUrl', 'Ma chaîne', mine.streamUrl, 'maxlength="200" placeholder="Twitch, YouTube ou Kick"')}
    ${field('streamUrl2', 'Autre chaîne <small>(facultatif)</small>', mine.streamUrl2, 'maxlength="200" placeholder="Twitch, YouTube ou Kick"')}
    <div class="solo-form-row">${field('streamTime', 'Début habituel <small>(facultatif)</small>', mine.streamTime, 'type="time"')}${field('streamEnd', 'Fin habituelle <small>(facultatif)</small>', mine.streamEnd, 'type="time"')}</div>
    ${logoField(mine.logoUrl)}
    <div class="creation-actions registration-step-nav"><button type="submit" class="primary-button registration-next">Enregistrer</button></div></form>`;
  showLogo(body.querySelector('form'));
  notifyRender();
}
export async function submitChannel(form: HTMLFormElement) {
  const value = (name: string) => form.elements[name].value.trim();
  if (form.dataset.logoBusy) return;
  try {
    await api('/api/planning/streamer', 'PUT', {
      name: value('streamerName'),
      streamUrl: value('streamUrl'),
      streamUrl2: value('streamUrl2'),
      logoUrl: value('logoUrl'),
      streamTime: value('streamTime'),
      streamEnd: value('streamEnd')
    });
  } catch (error) {
    return planError(form, error.message);
  }
  await openPlanning({message: 'Ta chaîne est enregistrée.'});
}
