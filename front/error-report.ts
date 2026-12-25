// What breaks in a pilot's browser, sent to the « Erreurs » of the manager's space (server/telemetry.ts).
export function reportClientError({kind = 'network', path = '', method = '', message = '', detail = ''}) {
  try {
    const payload = JSON.stringify({
      kind,
      page: location.pathname.slice(0, 160),
      apiPath: String(path).slice(0, 160),
      method: String(method).slice(0, 12),
      message: String(message).slice(0, 500),
      detail: String(detail).slice(0, 1000),
      userAgent: navigator.userAgent.slice(0, 500),
      viewport: `${innerWidth}x${innerHeight}`,
      online: navigator.onLine !== false
    });
    // One report per error: the beacon when the browser accepts it, a keepalive fetch otherwise.
    try {
      if (navigator.sendBeacon?.('/telemetry/client-error', new Blob([payload], {type: 'text/plain;charset=UTF-8'}))) return;
    } catch {}
    fetch('/telemetry/client-error', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive: true,
      headers: {'Content-Type': 'text/plain;charset=UTF-8'},
      body: payload
    }).catch(() => {});
  } catch {}
}
