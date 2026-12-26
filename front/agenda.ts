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
  let googleMarkup = '';
  let googleError = '';
  let icsActive = false;
  let lastGoogleStatus: Record<string, unknown> | null = null;
  const formatDateTime = (unixSeconds: unknown) => {
    const value = Number(unixSeconds);
    if (!Number.isFinite(value) || value <= 0) return 'jamais';
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Europe/Paris'
    }).format(new Date(value * 1000));
  };
  const renderGoogle = () => {
    const area = dialog.querySelector('[data-google-agenda]') as HTMLElement | null;
    if (!area) return;
    area.hidden = !googleMarkup && !googleError;
    area.innerHTML = googleMarkup + (googleError ? `<p class="creation-error">${esc(googleError)}</p>` : '');
  };
  const googleCall = async (method: 'GET' | 'POST' | 'DELETE', suffix = '', payload: Record<string, unknown> = {}) => {
    const response = await fetch('/api/me/google-agenda' + suffix, {
      method,
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      ...(method !== 'GET' ? {body: JSON.stringify(payload)} : {})
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error || 'Google Agenda est momentanément indisponible.'));
    return data;
  };
  const buildGoogleMarkup = (status: Record<string, unknown>) => {
    const title = '<h3>Google Agenda · Test FMT</h3>';
    if (!status.ready) return title + '<p>Configuration Google en attente.</p>';
    const icsNotice =
      icsActive && status.connected
        ? '<p>Ton ancien abonnement ICS est toujours actif. Une fois Google Agenda vérifié, tu peux masquer l’ancien agenda ICS dans Google pour éviter les doublons.</p>'
        : '';
    if (!status.connected) {
      return (
        title +
        '<p>Crée ton agenda secondaire « Endurance Manager » et synchronise automatiquement les courses auxquelles tu es réellement inscrit.</p>' +
        '<button type="button" class="primary-button" data-google-agenda-connect>Connecter Google Agenda</button>'
      );
    }
    const reconnect = Boolean(status.reconnectRequired);
    const stateLabel = reconnect
      ? 'Reconnexion requise'
      : status.status === 'error'
        ? 'Erreur de synchronisation'
        : status.status === 'disabled'
          ? 'Synchronisation en pause'
          : 'Connecté';
    const pendingRaces = Array.isArray(status.pendingRaces) ? (status.pendingRaces as {name?: unknown; reason?: unknown}[]) : [];
    const pendingHtml = pendingRaces.length
      ? `<details><summary>${pendingRaces.length} course${pendingRaces.length > 1 ? 's' : ''} en attente d’horaire définitif</summary><p>${pendingRaces
          .map(item => `${esc(item.name)} — ${esc(item.reason)}`)
          .join('<br>')}</p></details>`
      : '';
    const lastError = status.lastError ? `<p class="creation-error">${esc(status.lastError)}</p>` : '';
    const primaryAction = reconnect
      ? '<button type="button" class="primary-button" data-google-agenda-connect>Reconnecter Google Agenda</button>'
      : '<button type="button" class="primary-button" data-google-agenda-sync>Synchroniser maintenant</button>';
    return (
      title +
      `<p>État : <strong>${esc(stateLabel)}</strong> · Dernière synchro : ${esc(formatDateTime(status.lastSyncedAt))} · Courses synchronisées : ${esc(status.syncedCount ?? 0)}</p>` +
      lastError +
      pendingHtml +
      icsNotice +
      `<div class="agenda-actions">${primaryAction}<button type="button" class="secondary-button" data-google-agenda-disconnect>Déconnecter (conserver)</button><button type="button" class="danger-link" data-google-agenda-disconnect-delete>Déconnecter et retirer les courses</button></div>`
    );
  };
  const loadGoogle = async () => {
    try {
      const status = await googleCall('GET');
      if (!status.available) return;
      lastGoogleStatus = status;
      googleMarkup = buildGoogleMarkup(status);
      renderGoogle();
    } catch {
      // The existing agenda must work even when Google is unavailable.
    }
  };
  const show = (title: string, body: string, left = '') => {
    dialog.innerHTML = `<h2 id="agenda-title">${title}</h2>${body}<section data-google-agenda hidden></section><div class="agenda-foot">${left}<button type="button" class="secondary-button" data-agenda-close>Fermer</button></div>`;
    renderGoogle();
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
    else if (
      button?.hasAttribute('data-google-agenda-connect') ||
      button?.hasAttribute('data-google-agenda-sync') ||
      button?.hasAttribute('data-google-agenda-disconnect') ||
      button?.hasAttribute('data-google-agenda-disconnect-delete')
    ) {
      const connecting = button.hasAttribute('data-google-agenda-connect');
      const syncing = button.hasAttribute('data-google-agenda-sync');
      const deleteEvents = button.hasAttribute('data-google-agenda-disconnect-delete');
      button.disabled = true;
      googleError = '';
      try {
        if (connecting) {
          const result = await googleCall('POST', '/start');
          const destination = new URL(String(result.authorizationUrl));
          if (destination.origin !== 'https://accounts.google.com' || destination.pathname !== '/o/oauth2/v2/auth')
            throw new Error('Adresse de connexion Google invalide.');
          window.location.assign(destination.href);
        } else if (syncing) {
          await googleCall('POST', '/sync');
          await loadGoogle();
        } else {
          await googleCall('DELETE', '', {deleteEvents});
          await loadGoogle();
        }
      } catch (error) {
        googleError = error instanceof Error ? error.message : 'Impossible pour le moment. Réessaie.';
        renderGoogle();
      } finally {
        button.disabled = false;
      }
    } else if (button?.hasAttribute('data-agenda-copy')) {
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
  void loadGoogle();
  try {
    const link: {url: string; active: boolean} = await call('POST');
    url = link.url;
    icsActive = Boolean(link.active);
    if (lastGoogleStatus) {
      googleMarkup = buildGoogleMarkup(lastGoogleStatus);
    }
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
