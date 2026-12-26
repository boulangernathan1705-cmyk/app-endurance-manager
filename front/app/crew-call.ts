// « Chercher un pilote » (Nathan 2026-12-24): on the « Équipages » page, for a crew with hours nobody drives. The message is
// read here first, then the bot sends it (server/crew-calls.ts).
import type {Row} from '../types.ts';
import {state, api, esc, showError} from './core.ts';

// What the server says: whether the calls are on, and the crews already looking for someone.
let known: {events: unknown; on: boolean; crews: string[]} | null = null,
  asking = false;
export function callOf(crewId: string): '' | 'ready' | 'open' {
  if (!known?.on) return '';
  return known.crews.includes(crewId) ? 'open' : 'ready';
}
// Asked again each time the races are read again: a crew completed meanwhile is no longer looking.
export async function readCalls(redraw: () => unknown) {
  if (asking || known?.events === state.events) return;
  asking = true;
  const events = state.events,
    before = JSON.stringify([known?.on, known?.crews]);
  const answer = await api('/api/crew-calls').catch(() => ({on: false, crews: []}));
  known = {events, on: answer.on, crews: answer.crews};
  asking = false;
  if (JSON.stringify([known.on, known.crews]) !== before) redraw();
}

const bold = (line: string) => esc(line).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const whereText = ({place, name, ready}: Row) =>
  place === 'channel'
    ? `Le bot écrit dans ${name ? `<b translate="no"># ${esc(name)}</b>` : 'le salon de recherche'}, sans ping.`
    : `Le bot écrit dans le fil de la course, sans ping.${ready ? '' : ' Il ouvre d’abord le fil : quelques minutes.'}`;

export async function openCall(crewId: string, done: (text: string) => void) {
  let call: Row;
  // Loaded when asked for: the window itself reads the page that draws the button.
  const {showWindow} = await import('./start-window.ts');
  try {
    call = await api(`/api/crews/${crewId}/call`);
  } catch (error) {
    return showError(error);
  }
  const title = call.active ? 'Recherche en cours' : 'Chercher un pilote';
  showWindow(
    `<div class="start-window-head"><strong>${title}</strong></div>
    <p class="crew-call-where">${call.active ? 'Le message suit l’équipage et passe au vert quand tout est couvert.' : whereText(call)}</p>
    <div class="crew-call-message" translate="no"><strong>${esc(call.title)}</strong>${call.lines.map((line: string) => `<span>${bold(line)}</span>`).join('')}<u>Je peux rouler</u></div>
    <div class="start-window-actions">${call.active ? '<button type="button" class="secondary-button" data-call="DELETE">Arrêter la recherche</button>' : '<button type="button" class="primary-button" data-call="POST">Envoyer sur Discord</button>'}</div>`,
    title
  );
  const button = document.querySelector('dialog.start-window[open] [data-call]') as HTMLButtonElement | null;
  let sending = false;
  button?.addEventListener('click', async () => {
    if (sending) return;
    sending = true;
    button.disabled = true;
    done(call.active ? 'Arrêt en cours…' : 'Envoi sur Discord…');
    try {
      const answer = await api(`/api/crews/${crewId}/call`, button.dataset.call, {});
      if (known) known.events = null;
      done(
        call.active ? 'Recherche arrêtée' : answer.posted ? 'Message envoyé sur Discord' : 'Le bot ouvre le fil, puis envoie le message'
      );
    } catch (error) {
      sending = false;
      button.disabled = false;
      showError(error);
    }
  });
}
