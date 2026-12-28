// Endurance Manager as an installable app. Pages always come from the network (races and entries must be
// fresh); without a connection, a small offline page is shown. Nothing else is cached, never the API.
const worker = self as any;
const CACHE = 'em-offline-v3';
worker.addEventListener('install', (event: any) => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/offline', '/images/app-icon-192.png'])));
  worker.skipWaiting();
});
worker.addEventListener('activate', (event: any) => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))));
  worker.clients.claim();
});
worker.addEventListener('fetch', (event: any) => {
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline')));
    return;
  }
  if (event.request.method === 'GET' && new URL(event.request.url).pathname === '/images/app-icon-192.png') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/images/app-icon-192.png')));
  }
});
// A notification of the bell (server/alerts.ts): shown, and opens its race. The page stays at the address of this site,
// named with its community (`dans`, front/app-site.ts): on a phone, any other address would leave the installed app.
interface PushNotice {
  data?: {json: () => {title: string; body: string; url: string; tag: string; site?: string}};
  notification?: {close: () => void; data?: {url?: string; site?: string}};
  waitUntil: (work: Promise<unknown>) => void;
}
worker.addEventListener('push', (event: PushNotice) => {
  if (!event.data) return;
  const {title, body, url, tag, site} = event.data.json();
  event.waitUntil(worker.registration.showNotification(title, {body, tag, icon: '/images/app-icon-192.png', data: {url, site}}));
});
worker.addEventListener('notificationclick', (event: PushNotice) => {
  event.notification?.close();
  const {url = '/', site} = event.notification?.data || {},
    page = new URL(url, worker.location.origin);
  if (site) page.searchParams.set('dans', site);
  event.waitUntil(worker.clients.openWindow(site ? page.pathname + page.search + page.hash : url));
});
