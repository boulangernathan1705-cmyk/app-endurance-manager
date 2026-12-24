// Endurance Manager as an installable app. Pages always come from the network (races and entries must be
// fresh); without a connection, a small offline page is shown. Nothing else is cached, never the API.
const worker = self as any;
const CACHE = 'em-offline-v2';
worker.addEventListener('install', (event: any) => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/offline'])));
  worker.skipWaiting();
});
worker.addEventListener('activate', (event: any) => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))));
  worker.clients.claim();
});
worker.addEventListener('fetch', (event: any) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline')));
});
// A notification of the bell (server/alerts.ts): shown, and opens its race.
interface PushNotice {
  data?: {json: () => {title: string; body: string; url: string; tag: string}};
  notification?: {close: () => void; data?: {url?: string}};
  waitUntil: (work: Promise<unknown>) => void;
}
worker.addEventListener('push', (event: PushNotice) => {
  if (!event.data) return;
  const {title, body, url, tag} = event.data.json();
  event.waitUntil(worker.registration.showNotification(title, {body, tag, icon: '/images/app-icon-192.png', data: {url}}));
});
worker.addEventListener('notificationclick', (event: PushNotice) => {
  event.notification?.close();
  event.waitUntil(worker.clients.openWindow(event.notification?.data?.url || '/'));
});
