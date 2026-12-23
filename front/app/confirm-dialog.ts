import {esc} from './core.ts';

// A question asked in the page, never in the browser's own window. Resolves true when it is confirmed.
export function confirmDialog(title: string, text: string, action: string) {
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro confirm-dialog';
  dialog.setAttribute('aria-labelledby', 'confirm-dialog-title');
  dialog.innerHTML = `<h2 id="confirm-dialog-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}<div class="official-check-actions"><button type="button" class="secondary-button" data-confirm="no">Annuler</button><button type="button" class="danger-button" data-confirm="yes">${esc(action)}</button></div>`;
  document.body.append(dialog);
  return new Promise<boolean>(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    });
    dialog.addEventListener('click', event => {
      const answer = event.target!.closest('[data-confirm]')?.dataset.confirm;
      if (answer || event.target === dialog) dialog.close(answer || 'no');
    });
    dialog.showModal();
  });
}
