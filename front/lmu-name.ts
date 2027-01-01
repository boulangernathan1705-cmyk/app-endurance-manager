import {esc} from '../shared/html.ts';
import {entryHeader, mountEntryDialog} from './entry-dialog.ts';
import {confirmDialog} from './confirm-dialog.ts';

interface NameOptions {
  accountId: string;
  discord: string;
  prompt?: boolean;
  onSaved: (name: string) => void;
}
const laterKey = (id: string) => 'em_lmu_name_later_v2:' + id;

export function openLmuNameDialog(current: string, {accountId, discord, prompt = false, onSaved}: NameOptions) {
  if (document.querySelector('[data-lmu-name-dialog]') || document.documentElement.classList.contains('is-viewing-as')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro entry-dialog lmu-name-dialog';
  dialog.dataset.lmuNameDialog = 'true';
  dialog.setAttribute('aria-labelledby', 'lmu-name-title');
  dialog.innerHTML =
    entryHeader('lmu-name-title', 'Ton nom dans LMU', 'Profil pilote · Facultatif') +
    `
 <form data-lmu-name-form class="entry-body">
 <p>Quel nom les responsables doivent-ils chercher dans le jeu pour t’inscrire ?</p>
 <label class="lmu-name-field"><span>Nom affiché en jeu</span>
 <input name="lmuName" maxlength="60" required value="${esc(current)}" placeholder="Ex. Camille Martin" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="lmu-help"></label>
 ${discord && discord.length <= 60 ? `<button type="button" class="secondary-button entry-discord" data-lmu-use-discord>Utiliser mon pseudo Discord <strong translate="no">${esc(discord)}</strong></button>` : ''}
 <p id="lmu-help" class="entry-note">Seuls les responsables d’équipages ont accès à ce nom pour l’inscription. Tu peux le modifier dans Mon compte.</p>
 ${current ? '<button type="button" class="danger-link" data-lmu-clear>Effacer mon nom LMU</button>' : ''}
 <p class="entry-error" data-lmu-name-error role="alert" hidden></p>
 <div class="entry-actions"><button type="button" class="link-button" data-lmu-cancel>${prompt ? 'Plus tard' : 'Annuler'}</button>
 <button type="submit" class="primary-button" data-lmu-name-save disabled>Enregistrer</button></div>
 </form>`;
  const form = dialog.querySelector('form') as HTMLFormElement;
  const input = form.querySelector('input')!;
  const save = form.querySelector('[data-lmu-name-save]') as HTMLButtonElement;
  const error = form.querySelector('[data-lmu-name-error]') as HTMLElement;
  let busy = false;
  function cancel() {
    if (busy) return;
    if (prompt)
      try {
        sessionStorage.setItem(laterKey(accountId), '1');
      } catch {}
    dialog.close();
  }
  const sync = () => {
    save.disabled = busy || !input.value.trim() || input.value.trim() === current;
  };
  input.addEventListener('input', sync);
  form.querySelector('[data-lmu-cancel]')!.addEventListener('click', cancel);
  form.querySelector('[data-lmu-use-discord]')?.addEventListener('click', () => {
    input.value = discord;
    sync();
    input.focus();
    input.select();
  });
  async function submit(clear: boolean) {
    if (busy || (!clear && save.disabled)) return;
    busy = true;
    error.hidden = true;
    dialog.querySelectorAll('button,input').forEach(el => ((el as HTMLButtonElement).disabled = true));
    save.textContent = 'Enregistrement…';
    try {
      const response = await fetch('/api/me/lmu-name', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(clear ? {clear: true} : {lmuName: input.value.trim()})
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.lmuName !== 'string')
        throw new Error(data?.error || 'Nom non enregistré. Réessaie dans un instant.');
      onSaved(data.lmuName);
      dialog.close();
    } catch (e) {
      error.textContent = e instanceof Error && !(e instanceof TypeError) ? e.message : 'Connexion impossible. Réessaie dans un instant.';
      error.hidden = false;
      busy = false;
      dialog.querySelectorAll('button,input').forEach(el => ((el as HTMLButtonElement).disabled = false));
      save.textContent = 'Enregistrer';
      sync();
      input.focus();
    }
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    void submit(false);
  });
  form.querySelector('[data-lmu-clear]')?.addEventListener('click', async () => {
    if (
      await confirmDialog(
        'Effacer ton nom LMU ?',
        'Les responsables ne pourront plus le copier pour tes prochaines inscriptions.',
        'Effacer'
      )
    )
      await submit(true);
  });
  mountEntryDialog(dialog, cancel);
}

export function askLmuName(options: NameOptions) {
  if (
    !document.querySelector('[data-lmu-entry]') ||
    document.querySelector(
      'dialog[open],[role="dialog"][aria-modal="true"],[data-home-choice],[data-community-intro],[data-alerts-prompt],[data-crew-builder-panel]'
    )
  )
    return;
  try {
    if (sessionStorage.getItem(laterKey(options.accountId))) return;
  } catch {}
  openLmuNameDialog('', {...options, prompt: true});
}
