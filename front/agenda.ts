import {clickedOutsideDialog} from './confirm-dialog.ts';
import {trapFocus} from './focus-trap.ts';
// « Synchroniser mon agenda » (account menu, Nathan 2026-12-24): the pilot's races in the calendar of his phone or computer.
// Each device is offered only what works on it: Google takes a synchronisation from a computer only.
type Device = 'iphone' | 'android' | 'mac' | 'computer';
export function deviceOf({userAgent, maxTouchPoints}: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): Device {
  if (/Android/i.test(userAgent)) return 'android';
  // An iPad says it is a Mac; only its touch screen tells them apart.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'iphone';
  return /Macintosh/.test(userAgent) ? 'mac' : 'computer';
}
export function agendaChoices(url: string, device: Device): string {
  const webcal = url.replace(/^https?:/, 'webcal:');
  const apple = (label: string, css: string) => `<a class="${css}" href="${webcal}">${label}</a>`;
  const google = `<a class="primary-button" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener noreferrer">Google Agenda</a>`;
  if (device === 'android')
    return `<p>Google n’accepte la synchro que depuis un ordinateur. Ouvre ce menu une fois sur ton ordinateur, avec le même compte Google : tes courses arriveront aussi sur ce téléphone.</p>`;
  if (device === 'iphone') return `<div class="agenda-actions">${apple('Ajouter à l’agenda de l’iPhone', 'primary-button')}</div>`;
  return `<div class="agenda-actions">${google}${device === 'mac' ? apple('Agenda Apple', 'secondary-button') : ''}<button type="button" class="link-button" data-agenda-copy>Copier le lien</button></div><p class="community-intro-foot">Google peut mettre jusqu’à une journée à suivre un changement.</p>`;
}
const PROMISE =
  'Tes courses s’ajoutent à ton agenda. Les nouvelles inscriptions, les changements d’heure et les désinscriptions suivent tout seuls.';

const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    character => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[character]
  );

export async function openAgenda() {
  document.querySelector('[data-agenda]')?.remove();
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro confirm-dialog agenda-dialog';
  dialog.dataset.agenda = 'true';
  dialog.setAttribute('aria-labelledby', 'agenda-title');
  const show = (title: string, body: string, left = '') => {
    dialog.innerHTML = `<h2 id="agenda-title">${title}</h2>${body}<div class="agenda-foot">${left}<button type="button" class="secondary-button" data-agenda-close>Fermer</button></div>`;
  };
  const call = async (method: 'POST' | 'DELETE') => {
    const response = await fetch('/api/me/agenda', {
      method,
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: '{}'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Impossible pour le moment. Réessaie dans un instant.');
    return data;
  };
  let url = '';
  const listeners = new AbortController();
  const releaseFocus = trapFocus(dialog);
  const close = () => dialog.close();
  addEventListener('popstate', close, {signal: listeners.signal});
  addEventListener('hashchange', close, {signal: listeners.signal});
  dialog.addEventListener('close', () => {
    listeners.abort();
    dialog.remove();
    releaseFocus();
  });
  dialog.addEventListener('click', async event => {
    const target = event.target instanceof Element ? event.target : null,
      button = target?.closest<HTMLButtonElement>('button');
    if (clickedOutsideDialog(dialog, event) || button?.hasAttribute('data-agenda-close')) dialog.close();
    else if (button?.hasAttribute('data-agenda-copy')) {
      const copied = await navigator.clipboard.writeText(url).then(
        () => true,
        () => false
      );
      button.textContent = copied ? 'Lien copié' : 'Copie impossible';
    } else if (button?.hasAttribute('data-agenda-remove')) {
      button.disabled = true;
      try {
        await call('DELETE');
        show(
          'Synchro supprimée',
          '<p>Tes courses quitteront ton agenda à sa prochaine mise à jour. Il restera un agenda « Endurance Manager » vide, que tu peux effacer.</p>'
        );
      } catch (error) {
        const message = error instanceof Error && error.message ? error.message : 'Impossible pour le moment. Réessaie dans un instant.';
        let note = dialog.querySelector('[data-agenda-error]');
        if (!note) {
          note = document.createElement('p');
          note.className = 'creation-error';
          note.setAttribute('data-agenda-error', 'true');
          dialog.querySelector('.agenda-foot')?.before(note);
        }
        note.textContent = message;
        button.disabled = false;
        button.textContent = 'Réessayer de supprimer';
      }
    }
  });
  show('Synchroniser mon agenda', '<p>Chargement…</p>');
  document.body.append(dialog);
  dialog.showModal();
  try {
    const link: {url: string; active: boolean} = await call('POST');
    url = link.url;
    const choices = agendaChoices(url, deviceOf(navigator));
    if (link.active)
      show(
        'Synchro agenda active',
        `<p>${PROMISE}</p><details><summary>Ajouter un autre appareil</summary>${choices}</details>`,
        '<button type="button" class="danger-link" data-agenda-remove>Supprimer la synchro</button>'
      );
    else show('Synchroniser mon agenda', `<p>${PROMISE}</p>${choices}`);
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : 'Impossible pour le moment. Réessaie dans un instant.';
    show('Synchroniser mon agenda', `<p>${esc(message)}</p>`);
  }
}
