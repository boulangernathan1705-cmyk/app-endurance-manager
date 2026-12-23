const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[char]
  );

export const helpContext = (topic: string) => `<span hidden data-help-topic="${esc(topic)}"></span>`;

let launcher: HTMLButtonElement | null = null,
  observer: MutationObserver | null = null,
  scheduled = false,
  opening = false;
let contentModule: Promise<typeof import('./context-help-content.ts')> | null = null;

function loadContextHelp() {
  return (
    contentModule ||
    (contentModule = import('./context-help-content.ts').catch(error => {
      contentModule = null;
      throw error;
    }))
  );
}

function currentContext() {
  const markers = [...document.querySelectorAll('[data-help-topic]')].filter(
    marker => !marker.parentElement.closest('[hidden]') && marker.parentElement.getClientRects().length
  );
  const marker = markers.filter(marker => marker.closest('[role="dialog"]')).at(-1) || markers.at(-1);
  return {topic: marker?.dataset.helpTopic || 'general', workspace: marker?.closest('[role="dialog"]')};
}

function syncLauncher() {
  if (!launcher || document.querySelector('dialog.context-help-dialog')) return;
  const {topic, workspace} = currentContext();
  const label = 'Aide';
  launcher.dataset.contextHelp = topic;
  launcher.setAttribute('aria-label', label);
  launcher.title = label;
  // One DOM button, next to the bell on every page. In a full-screen workspace it
  // moves into its header, so it remains reachable without closing the form.
  const actions = workspace?.querySelector('.registration-workspace-actions');
  if (actions) {
    if (launcher.nextElementSibling !== actions) actions.before(launcher);
  } else {
    const anchor = document.querySelector('.notif-wrap') || document.getElementById('account-menu-root');
    if (anchor && launcher.nextElementSibling !== anchor) anchor.before(launcher);
  }
}

export function installContextHelp() {
  if (!launcher) {
    launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'context-help-button';
    launcher.setAttribute('aria-haspopup', 'dialog');
    launcher.innerHTML = '<span aria-hidden="true">?</span>';
  }
  if (!observer) {
    observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        syncLauncher();
      });
    });
    observer.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['hidden']});
  }
  syncLauncher();
}

// Native modal: isolates keyboard/focus from the registration form underneath, which stays untouched.
export async function openContextHelp(trigger: any) {
  if (opening || document.querySelector('dialog.context-help-dialog')) return;
  opening = true;
  let contextHelp;
  try {
    ({contextHelp} = await loadContextHelp());
  } catch (error) {
    console.warn('Context help unavailable', error);
    return;
  } finally {
    opening = false;
  }
  if (document.querySelector('dialog.context-help-dialog')) return;
  const [title, lines] = contextHelp(trigger.dataset.contextHelp);
  const dialog = document.createElement('dialog');
  dialog.className = 'context-help-dialog';
  dialog.setAttribute('aria-labelledby', 'context-help-title');
  // The whole help opens in another tab: what is typed in the form underneath stays.
  dialog.innerHTML = `<header><h2 id="context-help-title">${esc(title)}</h2><button type="button" class="context-help-close" aria-label="Fermer l’aide" autofocus>×</button></header><div class="context-help-body"><ol>${lines.map(text => `<li>${esc(text)}</li>`).join('')}</ol><a href="/help.html" target="_blank" rel="noopener">Toute l’aide</a></div>`;
  const close = () => dialog.close();
  dialog.querySelector('button').addEventListener('click', close);
  dialog.addEventListener('click', event => {
    event.stopPropagation();
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    }
  });
  const onKey = (event: KeyboardEvent) => {
    // Two controls, the close button and the link: keep Tab between them, even on browsers
    // that move focus to browser chrome after the last control of a native dialog.
    if (event.key === 'Tab') {
      event.preventDefault();
      event.stopImmediatePropagation();
      const button = dialog.querySelector('button');
      (document.activeElement === button ? dialog.querySelector('a') : button).focus();
    }
    // The underlying application also closes forms with Escape. Only the help closes here.
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  dialog.addEventListener(
    'close',
    () => {
      document.removeEventListener('keydown', onKey, true);
      dialog.remove();
      syncLauncher();
      if (trigger.isConnected) trigger.focus({preventScroll: true});
    },
    {once: true}
  );
  document.body.append(dialog);
  dialog.showModal();
}

if (globalThis.document) {
  document.addEventListener(
    'click',
    event => {
      const trigger = event.target!.closest?.('[data-context-help]');
      if (!trigger) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      syncLauncher();
      openContextHelp(trigger);
    },
    true
  );
}
