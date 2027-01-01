import {esc} from '../shared/html.ts';
import {clickedOutsideDialog} from './confirm-dialog.ts';
import {trapFocus} from './focus-trap.ts';

// Same simulator panel and diagonal as the calendar. No course or pilot data in the image URL.
export function entryHeader(id: string, title: string, subtitle: string, game = 'lmu', photo = '/images/endurance/lmu.webp') {
  const sim = game === 'iracing' ? 'iracing' : 'lmu';
  return `<div class="entry-heading endurance-sim-${sim}">
 <span class="entry-photo"><img src="${esc(photo)}" alt=""></span>
 <div><span class="entry-kind">${sim === 'lmu' ? 'Le Mans Ultimate' : 'iRacing'}</span>
 <h2 tabindex="-1" id="${id}" autofocus>${esc(title)}</h2><p>${esc(subtitle)}</p></div>
 <button type="button" class="entry-close" data-entry-close aria-label="Fermer">×</button></div>`;
}

export function mountEntryDialog(dialog: HTMLDialogElement, onCancel: () => void) {
  const release = trapFocus(dialog);
  const controller = new AbortController();
  const leave = () => dialog.close();
  for (const event of ['hashchange', 'popstate']) window.addEventListener(event, leave, {signal: controller.signal});
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    onCancel();
  });
  dialog.addEventListener('click', e => {
    if ((e.target as Element).closest('[data-entry-close]') || clickedOutsideDialog(dialog, e)) onCancel();
  });
  dialog.addEventListener(
    'close',
    () => {
      controller.abort();
      dialog.remove();
      release();
    },
    {once: true}
  );
  document.body.append(dialog);
  dialog.showModal();
}
