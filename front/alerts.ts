// Under the bell (Nathan 2026-12-24): « Me prévenir aussi » on Discord, and on this phone or computer. Both off at first.
import {deviceOf} from './agenda.ts';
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
export async function showAlerts(foot: HTMLElement) {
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
  if (!alerts) return;
  const {discord, devices, key} = alerts;
  pushKey = key;
  const here = deviceAlerts(deviceOf(navigator), able());
  const current = here?.ready ? await subscription().catch(() => null) : null;
  foot.innerHTML = `<p>Me prévenir aussi</p>${row('discord', 'Sur Discord', 'En message privé', discord)}${
    here ? row('push', here.label, here.note, Boolean(current && devices.includes(current.endpoint)), here.ready) : ''
  }`;
  foot.hidden = false;
  if (foot.dataset.alertsBound) return;
  foot.dataset.alertsBound = 'true';
  foot.addEventListener('change', async event => {
    const input = event.target as HTMLInputElement,
      kind = input.dataset.alert as Kind,
      note = input.closest('.notif-switch')?.querySelector('small'),
      on = input.checked;
    input.disabled = true;
    try {
      if (kind === 'push') await (on ? subscribe(pushKey) : forgetDevice());
      else await call(on ? 'POST' : 'DELETE', {kind});
      // Kept for the next opening of the bell, which draws the switches again.
      if (kind === 'discord') alerts!.discord = on;
      else if (on) alerts!.devices.push((await subscription())?.endpoint || '');
      if (note) note.textContent = on ? 'Allumé, un premier message arrive' : kind === 'push' ? 'Une notification' : 'En message privé';
    } catch (error) {
      input.checked = !on;
      if (note) note.textContent = error instanceof Error ? error.message : 'Réessaie dans un instant.';
    }
    input.disabled = false;
  });
}
