// M1 (Nathan 2027-01-01): optional one-time prompt and account-menu dialog for the pilot's LMU name.
// The Discord name stays displayed everywhere on the site; crew organisers see the LMU name only to register crews.
const DISMISSED_KEY = 'em_lmu_name_dismissed_v1';
const LATER_KEY = 'em_lmu_name_later_v1';

interface DialogOptions {
  prompt?: boolean;
  onSaved?: (name: string) => void;
}

const escAttr = (value: string) =>
  value.replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char] || char);

export function openLmuNameDialog(current = '', {prompt = false, onSaved}: DialogOptions = {}) {
  document.querySelector('[data-lmu-name-dialog]')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'community-intro-overlay';
  overlay.dataset.lmuNameDialog = 'true';
  overlay.innerHTML = `<section class="community-intro lmu-name-dialog" role="dialog" aria-modal="true" aria-labelledby="lmu-name-title">
    <h2 id="lmu-name-title">Ton nom dans LMU</h2>
    <p>Les responsables s’en servent uniquement pour inscrire ton équipage. Ton nom Discord reste affiché partout sur le site.</p>
    <form data-lmu-name-form>
      <label class="lmu-name-field">
        <span>Nom exact dans Le Mans Ultimate</span>
        <input type="text" name="lmuName" maxlength="60" value="${escAttr(current)}" placeholder="Ex. Prenom Nom #42" autocomplete="off">
      </label>
      <p class="lmu-name-error" data-lmu-name-error hidden></p>
      <div class="alerts-prompt-actions">
        <button type="submit" class="primary-button" data-lmu-name-save>Enregistrer</button>
        ${
          prompt
            ? '<button type="button" class="link-button" data-lmu-name-later>Plus tard</button><button type="button" class="link-button" data-lmu-name-dismiss>Même nom que Discord</button>'
            : '<button type="button" class="link-button" data-lmu-name-cancel>Annuler</button>'
        }
      </div>
    </form>
  </section>`;

  const form = overlay.querySelector('[data-lmu-name-form]') as HTMLFormElement;
  const input = form.querySelector('input[name="lmuName"]') as HTMLInputElement;
  const errorBox = form.querySelector('[data-lmu-name-error]') as HTMLElement;
  const buttons = () => [...overlay.querySelectorAll('button')];

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const closeLater = () => {
    if (prompt) {
      try {
        sessionStorage.setItem(LATER_KEY, '1');
      } catch {}
    }
    close();
  };
  const showError = (message: string) => {
    errorBox.textContent = message;
    errorBox.hidden = false;
  };
  const setBusy = (busy: boolean) => {
    for (const btn of buttons()) btn.disabled = busy;
    input.disabled = busy;
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeLater();
    }
  };

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const cleaned = input.value.trim();
    errorBox.hidden = true;
    setBusy(true);
    try {
      const response = await fetch('/api/me/lmu-name', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({lmuName: cleaned})
      });
      const payload = (await response.json().catch(() => null)) as {lmuName?: string; error?: string} | null;
      if (!response.ok) {
        showError(payload?.error || 'Impossible d’enregistrer ce nom.');
        setBusy(false);
        return;
      }
      try {
        localStorage.setItem(DISMISSED_KEY, '1');
      } catch {}
      onSaved?.(payload?.lmuName ?? cleaned);
      close();
    } catch {
      showError('Connexion impossible. Réessaie dans un instant.');
      setBusy(false);
    }
  });

  overlay.addEventListener('click', event => {
    const target = event.target as Element | null;
    if (target?.closest('[data-lmu-name-dismiss]')) {
      try {
        localStorage.setItem(DISMISSED_KEY, '1');
      } catch {}
      void fetch('/api/me/lmu-name', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({dismiss: true})
      }).catch(() => {});
      close();
    } else if (target?.closest('[data-lmu-name-later]') || target?.closest('[data-lmu-name-cancel]') || target === overlay) {
      closeLater();
    }
  });

  document.addEventListener('keydown', onKey, true);
  document.body.append(overlay);
  input.focus();
  input.select();
}

export function askLmuName(current = '', onSaved?: (name: string) => void) {
  if (current.trim()) return;
  if (document.documentElement.classList.contains('is-viewing-as')) return;
  if (document.querySelector('[data-home-choice],[data-community-intro],[data-alerts-prompt],[data-lmu-name-dialog]')) return;
  try {
    if (localStorage.getItem(DISMISSED_KEY) === '1' || sessionStorage.getItem(LATER_KEY) === '1') return;
  } catch {}
  openLmuNameDialog('', {prompt: true, onSaved});
}
