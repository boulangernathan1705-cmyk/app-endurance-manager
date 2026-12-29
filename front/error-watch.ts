// The script errors of every page (loaded by its menu, front/account-menu.ts): the administration and the manager's space
// report theirs like the races.
import {reportClientError} from './error-report.ts';

// The browser postponing a measure to its next frame: nothing broke, nothing to report (Nathan 2026-12-28).
const HARMLESS = /^ResizeObserver loop (?:completed with undelivered notifications|limit exceeded)\.?$/;

addEventListener('error', event => {
  if (HARMLESS.test(event.message || '')) return;
  if (event.error || event.message)
    reportClientError({
      kind: 'javascript',
      message: event.message || event.error?.message || 'Erreur JavaScript',
      detail: event.error?.stack || `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`
    });
});
addEventListener('unhandledrejection', event => {
  const reason = event.reason;
  reportClientError({kind: 'promise', message: reason?.message || String(reason || 'Promise rejetée'), detail: reason?.stack || ''});
});
