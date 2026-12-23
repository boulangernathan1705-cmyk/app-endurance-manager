// « Discord »: the buttons of the page and of its questions (front/admin/discord-settings.ts draws them).
import {api, say} from '../space-ui.ts';
import {
  closeDiscordSheet,
  discordInput,
  discordPage,
  discordRefresh,
  loadDiscordDestinations,
  openDiscordSheet,
  recapPreviewMarkup
} from './discord-settings.ts';
import type {Refresh} from './state.ts';

export function installDiscordPage(app: HTMLElement, refresh: Refresh) {
  const finalStatus = () => app.querySelector('[data-discord-form] .setup-actions .settings-status');
  // Shown again at the end of its questions, where the buttons are.
  const reopen = async (message: string) => {
    await refresh();
    openDiscordSheet(app, api, true);
    const status = finalStatus();
    if (status) status.textContent = message;
  };
  app.addEventListener('click', async (event: any) => {
    const target = event.target!;
    if (target.closest('[data-discord-open]')) return openDiscordSheet(app, api);
    if (target.closest('[data-discord-close]')) return closeDiscordSheet(app);
    const button = target.closest('[data-discord-form] button[type="button"]') as HTMLButtonElement | null;
    if (!button) return;
    const form = button.closest('[data-discord-form]') as any,
      status = form.querySelector('.setup-actions .settings-status');
    // The previous or next question.
    if (button.matches('[data-discord-step]')) {
      form._step = Math.max(0, (form._step || 0) + Number(button.dataset.discordStep));
      discordPage(form);
      form.scrollIntoView({block: 'start'});
      return;
    }
    button.disabled = true;
    status.textContent = '';
    try {
      if (button.matches('[data-discord-destinations]')) {
        await loadDiscordDestinations(form, api);
        status.textContent = '✓';
      } else if (button.matches('[data-discord-announcement-test]')) {
        const channel = form.elements.announcementTestChannel.value.trim();
        if (!channel) throw new Error('Indique le salon de test.');
        status.textContent = 'Envoi de l’aperçu…';
        const sent = await api('/api/community/discord/announcement-test', 'POST', {channel});
        status.textContent = sent?.poster
          ? '✓ Affiche envoyée dans le salon choisi, sans mention.'
          : '✓ Aperçu envoyé en texte : l’affiche n’a pas pu être créée (navigateur Cloudflare non réglé).';
      } else if (button.matches('[data-discord-preview]')) {
        const preview = form.querySelector('[data-recap-preview]'),
          input = discordInput(form);
        preview.textContent = 'Chargement de l’aperçu…';
        const result = await api('/api/community/recap/preview', 'POST', input);
        // A late answer never replaces a newer choice.
        if (JSON.stringify(discordInput(form)) === JSON.stringify(input)) preview.innerHTML = recapPreviewMarkup(result.previews);
      } else if (button.matches('[data-discord-repair]')) {
        status.textContent = 'Réparation…';
        const result = await api('/api/community/recap/repair', 'POST', {});
        await reopen(
          result.queued
            ? 'Une synchronisation est en cours. Réessaie dans un instant.'
            : '✓ Salons et messages vérifiés, réglages conservés.'
        );
      } else if (button.matches('[data-discord-remove]')) {
        // Asked twice, on the button itself.
        if (!button.dataset.confirm) {
          button.dataset.confirm = '1';
          button.textContent = 'Confirmer : tout retirer';
          status.textContent = 'Le bot supprime ses messages, salons, catégories et vocaux. Tes réponses restent pour la prochaine fois.';
          return;
        }
        status.textContent = 'Retrait…';
        const result = await api('/api/community/discord', 'DELETE', {});
        await reopen(
          result.done
            ? '✓ Tout est retiré.'
            : 'Retrait commencé : le bot finit dans quelques minutes (les vocaux occupés attendent d’être vides).'
        );
      }
    } catch (error: any) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  app.addEventListener('submit', async (event: any) => {
    const form = event.target!.closest('form[data-discord-form]') as HTMLFormElement | null;
    if (!form) return;
    event.preventDefault();
    const status = form.querySelector('.setup-actions .settings-status')!,
      button = form.querySelector('[type="submit"]') as HTMLButtonElement;
    button.disabled = true;
    status.textContent = 'Enregistrement…';
    try {
      const result = await api('/api/community/discord', 'PUT', discordInput(form));
      await refresh();
      say(result.published ? 'Enregistré, le bot s’en occupe' : result.error || 'Enregistré ; la publication sera réessayée.');
    } catch (error: any) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
  // The rows and the sketch follow the choices; nothing is saved before « Activer ».
  app.addEventListener('change', event => {
    const form = event.target!.closest('form[data-discord-form]') as HTMLFormElement | null;
    if (!form) return;
    form.querySelector('[data-recap-preview]')!.innerHTML = '';
    discordRefresh(form);
  });
  app.addEventListener('keydown', event => {
    if (event.key === 'Escape' && app.querySelector('.adm-sheet')) closeDiscordSheet(app);
  });
}
