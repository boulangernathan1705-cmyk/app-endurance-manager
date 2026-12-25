// Standalone help page: the admins' questions show to admins only.
import {pageSession} from './page-session.ts';

async function renderStandaloneHelp() {
  let session = null;
  try {
    session = await pageSession();
  } catch {}
  try {
    const module = await import('../help.ts');
    module.renderHelp(session);
  } catch {
    const app = document.getElementById('app');
    app.innerHTML =
      '<div class="help-load-error"><p role="alert">L’aide n’a pas pu se charger.</p><button class="primary-button" type="button">Réessayer</button></div>';
    app.querySelector('button').addEventListener('click', () => location.reload());
  }
}

void renderStandaloneHelp();
