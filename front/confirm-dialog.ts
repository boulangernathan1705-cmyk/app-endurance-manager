import {trapFocus} from './focus-trap.ts';

// In-page dialogs replacing browser confirm() / alert() / prompt(): styled with the site's charte and translatable
// by the browser (native popups are not). Standalone so pages outside /lmu/ (fiches combo, SimHub) reuse it cleanly.
const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    character => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[character]
  );

let sequence = 0;
const nextTitleId = () => `confirm-dialog-title-${++sequence}`;

export interface ConfirmOptions {
  danger?: boolean;
}

export interface PromptOptions {
  placeholder?: string;
  readOnly?: boolean;
  cancelLabel?: string;
}

export function clickedOutsideDialog(dialog: HTMLDialogElement, event: MouseEvent): boolean {
  if (event.target !== dialog) return false;
  const rect = dialog.getBoundingClientRect();
  if (!rect.width && !rect.height) return true;
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

export function confirmDialog(title: string, text: string, action: string, options: ConfirmOptions = {}): Promise<boolean> {
  const titleId = nextTitleId();
  const buttonClass = options.danger === false ? 'primary-button' : 'danger-button';
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro confirm-dialog';
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.innerHTML = `<h2 id="${titleId}">${escapeHtml(title)}</h2>${text ? `<p>${escapeHtml(text)}</p>` : ''}<div class="official-check-actions"><button type="button" class="secondary-button" data-confirm="no">Annuler</button><button type="button" class="${buttonClass}" data-confirm="yes">${escapeHtml(action)}</button></div>`;
  const releaseFocus = trapFocus(dialog);
  document.body.append(dialog);
  const listeners = new AbortController();
  return new Promise<boolean>(resolve => {
    const cancel = () => dialog.close('no');
    addEventListener('popstate', cancel, {signal: listeners.signal});
    addEventListener('hashchange', cancel, {signal: listeners.signal});
    dialog.addEventListener('close', () => {
      listeners.abort();
      dialog.remove();
      releaseFocus();
      resolve(dialog.returnValue === 'yes');
    });
    dialog.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null;
      const answer = target?.closest<HTMLElement>('[data-confirm]')?.dataset.confirm;
      if (answer || clickedOutsideDialog(dialog, event)) dialog.close(answer || 'no');
    });
    dialog.showModal();
  });
}

export function alertDialog(title: string, text: string, action = 'OK'): Promise<void> {
  const titleId = nextTitleId();
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro confirm-dialog';
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.innerHTML = `<h2 id="${titleId}">${escapeHtml(title)}</h2>${text ? `<p>${escapeHtml(text)}</p>` : ''}<div class="official-check-actions"><button type="button" class="primary-button" data-confirm="yes">${escapeHtml(action)}</button></div>`;
  const releaseFocus = trapFocus(dialog);
  document.body.append(dialog);
  const listeners = new AbortController();
  return new Promise<void>(resolve => {
    const cancel = () => dialog.close('yes');
    addEventListener('popstate', cancel, {signal: listeners.signal});
    addEventListener('hashchange', cancel, {signal: listeners.signal});
    dialog.addEventListener('close', () => {
      listeners.abort();
      dialog.remove();
      releaseFocus();
      resolve();
    });
    dialog.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-confirm]') || clickedOutsideDialog(dialog, event)) dialog.close('yes');
    });
    dialog.showModal();
  });
}

export function promptDialog(
  title: string,
  text: string,
  initialValue: string,
  action: string,
  options: PromptOptions = {}
): Promise<string | null> {
  const titleId = nextTitleId();
  const readOnly = Boolean(options.readOnly);
  const cancelLabel = options.cancelLabel || 'Annuler';
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro confirm-dialog';
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.innerHTML = `<h2 id="${titleId}">${escapeHtml(title)}</h2>${text ? `<p>${escapeHtml(text)}</p>` : ''}<form class="confirm-dialog-form"><input type="text" class="confirm-dialog-input" value="${escapeHtml(initialValue)}"${options.placeholder ? ` placeholder="${escapeHtml(options.placeholder)}"` : ''}${readOnly ? ' readonly' : ''} aria-labelledby="${titleId}"><div class="official-check-actions">${readOnly ? '' : `<button type="button" class="secondary-button" data-confirm="no">${escapeHtml(cancelLabel)}</button>`}<button type="submit" class="primary-button" data-confirm="yes">${escapeHtml(action)}</button></div></form>`;
  const releaseFocus = trapFocus(dialog);
  document.body.append(dialog);
  const input = dialog.querySelector('.confirm-dialog-input') as HTMLInputElement;
  const form = dialog.querySelector('.confirm-dialog-form') as HTMLFormElement;
  const listeners = new AbortController();
  return new Promise<string | null>(resolve => {
    const cancel = () => dialog.close('no');
    addEventListener('popstate', cancel, {signal: listeners.signal});
    addEventListener('hashchange', cancel, {signal: listeners.signal});
    dialog.addEventListener('close', () => {
      listeners.abort();
      const result = dialog.returnValue === 'yes' ? input.value : null;
      dialog.remove();
      releaseFocus();
      resolve(result);
    });
    form.addEventListener('submit', (event: Event) => {
      event.preventDefault();
      dialog.close('yes');
    });
    dialog.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-confirm="no"]') || clickedOutsideDialog(dialog, event)) dialog.close('no');
    });
    dialog.showModal();
    input.focus();
    input.select();
  });
}
