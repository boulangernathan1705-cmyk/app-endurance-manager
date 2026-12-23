// The test site only (dev.endurance-manager.app): fill the community with fictional weeks, send real test messages.
import {api, esc, openSheet, sheetHead} from '../space-ui.ts';
import {state} from './state.ts';

const ask = (title: string, text: string, action: string) =>
  new Promise<boolean>(resolve => {
    const sheet = openSheet(
      `${sheetHead(title)}<p>${esc(text)}</p><div class="sp-actions"><button type="button" class="sp-button" data-sheet-close>Annuler</button><button type="button" class="sp-button is-primary" data-yes>${esc(action)}</button></div>`
    );
    let yes = false;
    sheet.querySelector('[data-yes]').addEventListener('click', () => {
      yes = true;
      sheet.close();
    });
    sheet.addEventListener('close', () => resolve(yes), {once: true});
  });

async function discordTest(action: string) {
  if (
    action === 'PREPARER_LOGOS' &&
    !(await ask(
      'Préparer les logos',
      'Ajoute les logos manquants au bot. S’il est partagé avec la production, ils y seront aussi. Aucun logo existant ne change.',
      'Ajouter'
    ))
  )
    return '';
  if (
    action === 'APERÇU' &&
    !(await ask(
      'Envoyer un essai',
      'Crée de vrais fils et vocaux de test dans une catégorie isolée du salon privé. Données fictives, aucun ping.',
      'Envoyer'
    ))
  )
    return '';
  const result = await api('/api/platform/discord/test-preview', 'POST', {confirm: action});
  if (!result.ok) return `${result.stage || 'Envoi'} : ${result.error}${result.missing?.length ? ` (${result.missing.join(', ')})` : ''}`;
  if (action === 'DIAGNOSTIC') return 'Webhook valide.';
  if (action === 'PREPARER_LOGOS') return `${result.added.length} logo(s) ajouté(s).`;
  return `${result.sent} messages, ${result.created.threads.length} fils et ${result.created.voices.length} vocaux créés.`;
}

export function installDevTools(box: HTMLElement) {
  box.innerHTML = `<details class="sp-details"><summary>Outils de la version de test</summary>
    <p class="sp-muted">Six semaines d’events fictifs dans cette communauté. Tes propres events ne bougent pas, rien ne part sur Discord.</p>
    <div class="sp-actions is-left"><button type="button" class="sp-button" data-tdz="POST">Remplir</button><button type="button" class="sp-button" data-tdz="DELETE">Tout retirer</button></div>
    ${
      state.discord?.testPreviewAvailable
        ? '<p class="sp-muted">Rendus exacts du bot, dans son salon de test.</p><div class="sp-actions is-left"><button type="button" class="sp-button" data-test="APERÇU">Envoyer un essai</button><button type="button" class="sp-button" data-test="PREPARER_LOGOS">Préparer les logos</button><button type="button" class="sp-button" data-test="DIAGNOSTIC">Vérifier le webhook</button></div>'
        : ''
    }<p class="sp-status" role="status"></p></details>`;
  const status = box.querySelector('.sp-status');
  box.addEventListener('click', async event => {
    const button = event.target!.closest('[data-tdz],[data-test]');
    if (!button) return;
    button.disabled = true;
    status.textContent = 'En cours…';
    try {
      if (button.dataset.test) status.textContent = await discordTest(button.dataset.test);
      else {
        const {events} = await api('/api/platform/tdz-copy', button.dataset.tdz);
        status.textContent = events ? `${events} events fictifs dans le calendrier.` : 'Copie retirée.';
      }
    } catch (error: any) {
      status.textContent = error.message;
    }
    button.disabled = false;
  });
}
