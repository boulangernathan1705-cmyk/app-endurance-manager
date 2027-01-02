// Under the bell (Nathan 2026-12-24): « Me prévenir aussi » on Discord, and on this phone or computer. Both off at first.
import {deviceOf} from './agenda.ts';
import {clickedOutsideDialog} from './confirm-dialog.ts';
import {trapFocus} from './focus-trap.ts';
interface Alerts {
  discord: boolean;
  devices: string[];
  key: string;
}
type Kind = 'discord' | 'push';

const call = async (method: string, body?: object) => {
  const response = await fetch('/api/me/alerts', {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    ...(body ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Réessaie dans un instant.');
  return data;
};

// What this device can do. An iPhone only notifies from the icon of the home screen; a browser that cannot at all shows nothing.
export function deviceAlerts(device: ReturnType<typeof deviceOf>, able: boolean): {label: string; note: string; ready: boolean} | null {
  const label = device === 'iphone' || device === 'android' ? 'Sur ce téléphone' : 'Sur cet ordinateur';
  if (able) return {label, note: 'Une notification', ready: true};
  return device === 'iphone'
    ? {label, note: 'Touche Partager, puis « Sur l’écran d’accueil ». Ouvre le site depuis son icône pour l’allumer.', ready: false}
    : null;
}
const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const row = (kind: Kind, label: string, note: string, on: boolean, ready = true) =>
  `<label class="notif-switch"><span>${label}<small aria-live="polite">${note}</small></span><input type="checkbox" role="switch" data-alert="${kind}"${on ? ' checked' : ''}${ready ? '' : ' disabled'}></label>`;

const subscription = async () => (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null;
async function subscribe(key: string) {
  // Asked first, while the touch still counts: Safari refuses it later.
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('Autorise les notifications de ce site dans les réglages du navigateur.');
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const current =
    (await registration.pushManager.getSubscription()) ||
    (await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key}).catch(() => {
      throw new Error('Ce navigateur bloque les notifications.');
    }));
  const {endpoint, keys} = current.toJSON();
  await call('POST', {kind: 'push', address: endpoint, p256dh: keys?.p256dh, auth: keys?.auth});
}
// Also when the pilot signs out: the next one on this device does not receive his messages.
export async function forgetDevice() {
  const current = able() ? await subscription() : null;
  if (!current) return;
  await call('DELETE', {kind: 'push', address: current.endpoint});
  await current.unsubscribe();
}

let alerts: Alerts | null = null;
let loading: Promise<void> | null = null;
let pushKey = '';

async function loadAlerts(): Promise<Alerts | null> {
  if (!alerts) {
    if (!loading) {
      loading = call('GET')
        .then(data => {
          alerts = data as Alerts;
        })
        .catch(() => {
          loading = null;
        });
    }
    await loading;
  }
  return alerts;
}

async function renderSwitches(container: HTMLElement): Promise<Alerts | null> {
  const data = await loadAlerts();
  if (!data) return null;
  const {discord, devices, key} = data;
  pushKey = key;
  const here = deviceAlerts(deviceOf(navigator), able());
  const current = here?.ready ? await subscription().catch(() => null) : null;
  container.innerHTML = `${row('discord', 'Sur Discord', 'En message privé', discord)}${
    here ? row('push', here.label, here.note, Boolean(current && devices.includes(current.endpoint)), here.ready) : ''
  }`;
  return data;
}

function bindSwitches(foot: HTMLElement, onChanged?: (kind: Kind, on: boolean) => void) {
  if (foot.dataset.alertsBound) return;
  foot.dataset.alertsBound = 'true';
  foot.addEventListener('change', async event => {
    const input = event.target as HTMLInputElement,
      kind = input.dataset.alert as Kind,
      note = input.closest('.notif-switch')?.querySelector('small'),
      on = input.checked;
    if (!kind) return;
    input.disabled = true;
    try {
      if (kind === 'push') await (on ? subscribe(pushKey) : forgetDevice());
      else await call(on ? 'POST' : 'DELETE', {kind});
      if (kind === 'discord') alerts!.discord = on;
      else if (on) alerts!.devices.push((await subscription())?.endpoint || '');
      else {
        const endpoint = (await subscription())?.endpoint || '';
        alerts!.devices = alerts!.devices.filter(item => item !== endpoint);
      }
      if (note) note.textContent = on ? 'Allumé, un premier message arrive' : kind === 'push' ? 'Une notification' : 'En message privé';
      onChanged?.(kind, on);
    } catch (error) {
      input.checked = !on;
      if (note) note.textContent = error instanceof Error ? error.message : 'Réessaie dans un instant.';
    }
    input.disabled = false;
  });
}

export async function showAlerts(foot: HTMLElement) {
  const data = await loadAlerts();
  if (!data) return;
  foot.innerHTML = '<p>Me prévenir aussi</p><div data-alerts-switches></div>';
  const holder = foot.querySelector('[data-alerts-switches]') as HTMLElement;
  await renderSwitches(holder);
  foot.hidden = false;
  bindSwitches(holder);
}

// D4 (Nathan 2026-12-31): shown once on first/next connection when both alerts are off and not dismissed.
export async function askAlerts(accountId: string) {
  const laterKey = 'em_alerts_later_v2:' + accountId;
  const occupied = () =>
    document.querySelector(
      'dialog[open],[role="dialog"][aria-modal="true"],[data-crew-builder-panel],[data-lmu-entry],[data-lmu-name-dialog],[data-home-choice],[data-community-intro],[data-alerts-prompt]'
    );
  if (document.documentElement.classList.contains('is-viewing-as')) return;
  if (occupied()) return;
  try {
    if (sessionStorage.getItem(laterKey) === '1') return;
  } catch {}
  const data = await loadAlerts();
  if (!data || data.discord || data.devices.length) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro confirm-dialog alerts-prompt';
  dialog.dataset.alertsPrompt = 'true';
  dialog.setAttribute('aria-labelledby', 'alerts-prompt-title');
  dialog.innerHTML = `<button type="button" class="start-window-close" data-alerts-later aria-label="Fermer">×</button>
    <h2 id="alerts-prompt-title">Être prévenu de tes équipages&nbsp;?</h2>
    <p>Choisis comment recevoir les nouvelles de tes courses et équipages. Tu pourras changer d’avis sous la cloche.</p>
    <div class="alerts-prompt-switches" data-alerts-switches></div>
    <p role="alert" class="entry-error" hidden>Choix non enregistré. Réessaie dans un instant.</p>
    <div class="alerts-prompt-actions">
      <button type="button" class="secondary-button" data-alerts-later data-alerts-done>Plus tard</button>
      <button type="button" class="link-button" data-alerts-dismiss>Ne plus me le demander</button>
    </div>`;
  const holder = dialog.querySelector('[data-alerts-switches]') as HTMLElement;
  await renderSwitches(holder);
  const doneBtn = dialog.querySelector('[data-alerts-done]') as HTMLButtonElement;
  bindSwitches(holder, () => {
    const active = Boolean(alerts?.discord || alerts?.devices.length);
    doneBtn.textContent = active ? 'C’est bon' : 'Plus tard';
    doneBtn.className = active ? 'primary-button' : 'secondary-button';
  });
  let saving = false;
  const controller = new AbortController();
  const leave = () => dialog.close();
  for (const event of ['hashchange', 'popstate']) window.addEventListener(event, leave, {signal: controller.signal});
  const releaseFocus = trapFocus(dialog);
  const closeLater = () => {
    if (saving) return;
    try {
      sessionStorage.setItem(laterKey, '1');
    } catch {}
    dialog.close();
  };
  const dismiss = async () => {
    if (saving) return;
    saving = true;
    const dismissBtn = dialog.querySelector('[data-alerts-dismiss]') as HTMLButtonElement;
    dismissBtn.disabled = true;
    try {
      const response = await fetch('/api/me/alerts/dismiss', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: '{}'
      });
      if (!response.ok) throw Error();
      dialog.close();
    } catch {
      saving = false;
      dismissBtn.disabled = false;
      (dialog.querySelector('[role=alert]') as HTMLElement).hidden = false;
    }
  };
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeLater();
  });
  dialog.addEventListener('click', event => {
    const target = event.target as Element | null;
    if (target?.closest('[data-alerts-dismiss]')) dismiss();
    else if (target?.closest('[data-alerts-later]') || clickedOutsideDialog(dialog, event)) closeLater();
  });
  dialog.addEventListener(
    'close',
    () => {
      controller.abort();
      dialog.remove();
      releaseFocus();
    },
    {once: true}
  );
  if (occupied()) {
    controller.abort();
    releaseFocus();
    return;
  }
  dialog.tabIndex = -1;
  document.body.append(dialog);
  dialog.showModal();
  dialog.focus({preventScroll: true});
}
