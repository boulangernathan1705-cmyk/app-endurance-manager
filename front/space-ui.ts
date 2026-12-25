// What the two spaces share (members.html, gestionnaire.html): the calls to the server, the window, the short message with « Annuler ».
import {shortDateLabel, timeAt} from './dates.ts';
import {esc} from './admin/markup.ts';
import {siteHeaders} from './app-site.ts';

export {esc};
// `community`: another one than the page's (the table of the manager's space). The platform itself has none.
export async function api(path: string, method = 'GET', data?: unknown, community = '') {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      ...(path.startsWith('/api/platform/') ? {} : siteHeaders()),
      ...(community ? {'X-EM-Community': community} : {}),
      ...(method === 'GET' ? {} : {'Content-Type': 'application/json'})
    },
    body: method === 'GET' ? undefined : JSON.stringify(data || {})
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Cette action a échoué.');
  return result;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
// "mar. 22 déc. à 20h"; the database keeps some dates in seconds.
export const stamp = (value: unknown) => {
  const time = Number(value) || 0,
    ms = time < 1e11 ? time * 1000 : time;
  return time ? `${shortDateLabel(ms)} à ${timeAt(ms)}` : '';
};

/* ---------- One window at a time ---------- */
let sheet: HTMLDialogElement | null = null;
export const sheetHead = (title: string, sub = '') =>
  `<div class="sp-sheet-head"><span><h2 id="sp-sheet-title">${esc(title)}</h2>${sub ? `<small>${esc(sub)}</small>` : ''}</span><button type="button" class="sp-button is-quiet" data-sheet-close>Fermer</button></div>`;
export function openSheet(html: string) {
  if (!sheet) {
    sheet = document.createElement('dialog');
    sheet.className = 'sp-sheet';
    sheet.setAttribute('aria-labelledby', 'sp-sheet-title');
    sheet.addEventListener('click', event => {
      if (event.target === sheet || event.target!.closest('[data-sheet-close]')) sheet!.close();
    });
    document.querySelector('main').after(sheet);
  }
  sheet.innerHTML = `<div class="sp-sheet-body">${html}</div>`;
  if (!sheet.open) sheet.showModal();
  return sheet;
}
export const closeSheet = () => sheet?.close();

// The error of an action is said in the window, above its buttons.
export function sheetError(message: string) {
  const line = sheet?.querySelector('[data-sheet-status]');
  if (line) line.textContent = message;
  else say(message);
}

/* ---------- « Demande refusée · Annuler » ---------- */
let toast: HTMLElement | null = null,
  timer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string, undo: (() => void) | null = null) {
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'sp-toast';
    toast.setAttribute('role', 'status');
    document.body.append(toast);
  }
  clearTimeout(timer);
  toast.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button">Annuler</button>' : ''}`;
  const clear = () => toast!.replaceChildren();
  toast.querySelector('button')?.addEventListener('click', () => {
    clear();
    undo!();
  });
  timer = setTimeout(clear, 8000);
}

export async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    say(done);
  } catch {
    say('La copie n’a pas marché : sélectionne le texte.');
  }
}
export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'})),
    link = Object.assign(document.createElement('a'), {href: url, download: name.replace(/[^\w.-]+/g, '-')});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
