// « Apparence »: a page of the site in large, changed while the admin chooses; nothing is kept before « Enregistrer ».
import type {Row} from '../types.ts';
import {api, closeSheet, esc, openSheet, say, sheetError, sheetHead} from '../space-ui.ts';
import {bannerImage, botImage, cropCanvas, openCropper, resetCropper, setZoom} from './image-cropper.ts';
import {state, type Refresh} from './state.ts';

const OWN = '#52d3d8'; // the colour of Endurance Manager, kept as « none »
const COLOURS = [OWN, '#f3b33d', '#e5484d', '#5bd98a', '#a970ff', '#4f74d8', '#ef8197', '#f47c57'];
const SITE_BANNER = '/images/endurance-manager-banner.webp';
let draft: {name: string; shortName: string; accent: string} | null = null;

const saved = () => {
  const look: Row = state.settings.community;
  return {name: look.name || '', shortName: look.shortName || '', accent: look.accent || OWN};
};
export function lookMarkup() {
  const look: Row = state.settings.community,
    {name, shortName, accent} = draft || saved();
  const race = (title: string, when: string) =>
    `<div class="sp-site-race"><span><strong>${title}</strong><small>${when}</small></span><b>M’inscrire</b></div>`;
  return `<div class="sp-look"><div class="sp-site" data-look-preview style="--sp-color:${esc(accent)}">
      <div class="sp-site-banner"><img src="${esc(look.bannerUrl || SITE_BANNER)}" alt="Bannière actuelle"><div class="sp-actions">${look.bannerUrl ? '<button type="button" class="sp-button" data-image-remove="banner">Remettre celle du site</button>' : ''}<label class="sp-button">Changer la bannière<input type="file" accept="image/png,image/jpeg,image/webp" data-image-file="banner" class="sr-only"></label></div></div>
      <div class="sp-site-nav" aria-hidden="true">${look.logoUrl ? `<img src="${esc(look.logoUrl)}" alt="">` : `<b data-preview-short>${esc(shortName.slice(0, 4))}</b>`}<span data-preview-name>${esc(name)}</span><span class="is-active">CALENDRIER</span><span>ÉQUIPAGES</span></div>
      <div class="sp-site-body" aria-hidden="true">${race('6H DE SPA', 'Samedi · 15h et 21h')}${race('EVENT GT3 · MONZA', 'Mercredi · 20h30')}</div></div>
    <form class="sp-card sp-form" data-appearance>
      <label><span>Nom</span><input name="name" maxlength="80" required value="${esc(name)}"></label>
      <label><span>Nom court</span><input name="shortName" maxlength="12" required value="${esc(shortName)}"></label>
      <fieldset class="sp-colours"><legend>Couleur</legend>${COLOURS.map(
        (colour, index) =>
          `<label style="--sp-color:${colour}"><input type="radio" name="colour" value="${colour}" aria-label="${index ? `Couleur ${index + 1}` : 'Couleur d’Endurance Manager'}" ${colour === accent ? 'checked' : ''}></label>`
      ).join(
        ''
      )}<label class="is-free" style="--sp-color:${esc(accent)}"><input type="color" name="free" value="${esc(accent)}" aria-label="Une autre couleur"></label></fieldset>
      <p class="sp-muted">${look.logoUrl ? 'Ton logo est celui de ton serveur Discord : il se change là-bas.' : 'Ton serveur Discord n’a pas d’icône : ajoute-la là-bas, elle devient ton logo ici.'}</p>
      ${look.discordServer ? `<div class="sp-bot"><img src="${esc(look.botAvatarUrl || '/images/app-icon-192.png')}" alt=""><span><strong>Logo du bot</strong><small>Sur ton serveur Discord</small></span>${look.botAvatarUrl ? '<button type="button" class="sp-button is-quiet" data-image-remove="bot">Retirer</button>' : ''}<label class="sp-button">Changer<input type="file" accept="image/png,image/jpeg,image/webp" data-image-file="bot" class="sr-only"></label></div>` : ''}
      <p class="sp-status" data-look-status role="alert"></p>
      <div class="sp-actions"><button type="button" class="sp-button" data-look-cancel ${draft ? '' : 'disabled'}>Annuler</button><button class="sp-button is-primary" ${draft ? '' : 'disabled'}>Enregistrer</button></div></form></div>`;
}

// The page follows the form at each letter, without being drawn again.
function follow(form: HTMLFormElement) {
  const next = {name: form.elements.name.value, shortName: form.elements.shortName.value, accent: draft?.accent || saved().accent};
  draft = JSON.stringify(next) === JSON.stringify(saved()) ? null : next;
  const page = form.closest('.sp-look')!.querySelector('[data-look-preview]')!;
  page.style.setProperty('--sp-color', next.accent);
  page.querySelector('[data-preview-name]')!.textContent = next.name;
  const short = page.querySelector('[data-preview-short]');
  if (short) short.textContent = next.shortName.slice(0, 4);
  for (const button of form.querySelectorAll('[data-look-cancel], .is-primary') as Iterable<HTMLButtonElement>) button.disabled = !draft;
}
export function lookInput(field: HTMLInputElement) {
  const form = field.closest('form[data-appearance]') as HTMLFormElement | null;
  if (!form) return false;
  if (field.name === 'colour' || field.name === 'free') {
    draft = {...(draft || saved()), accent: field.value};
    field.closest('.sp-colours')!.querySelector('.is-free')!.style.setProperty('--sp-color', field.value);
    for (const radio of form.querySelectorAll('[name="colour"]') as Iterable<HTMLInputElement>) radio.checked = radio.value === field.value;
  }
  follow(form);
  return true;
}
export const cancelLook = () => {
  draft = null;
};
export async function saveLook(form: HTMLFormElement) {
  const {name, shortName, accent} = draft || saved();
  try {
    await api('/api/community/appearance', 'PATCH', {name, shortName, accent: accent === OWN ? null : accent});
    draft = null;
    // The header, the menus and the colours of the page itself follow.
    location.reload();
  } catch (error: any) {
    form.querySelector('[data-look-status]')!.textContent = error.message;
  }
}

/* ---------- Banner and logo of the bot: framed in a window, then sent ---------- */
const PATHS: Record<string, string> = {banner: '/api/community/banner', bot: '/api/community/bot-avatar'};
export async function chooseImage(input: HTMLInputElement, refresh: Refresh) {
  const kind = input.dataset.imageFile,
    file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const sheet = openSheet(
    `${sheetHead(kind === 'bot' ? 'Logo du bot' : 'Bannière')}<div class="settings-banner" data-image-kind="${kind}"><div class="settings-banner-preview"></div></div><p class="sp-status" data-sheet-status role="alert"></p>`
  );
  const box = sheet.querySelector('.settings-banner')!;
  try {
    await openCropper(file, box);
  } catch {
    sheetError('Cette image ne peut pas être lue : essaie un fichier PNG, JPEG ou WebP.');
    return;
  }
  box.addEventListener('input', (event: any) => {
    if (event.target!.matches('[data-banner-zoom]') && cropCanvas()) setZoom(Number(event.target!.value));
  });
  box.addEventListener('click', async (event: any) => {
    if (event.target!.closest('[data-banner-cancel]')) {
      resetCropper();
      closeSheet();
      return;
    }
    const button = event.target!.closest('[data-banner-save]') as HTMLButtonElement | null,
      canvas = cropCanvas();
    if (!button || !canvas) return;
    button.disabled = true;
    try {
      const image = await (kind === 'bot' ? botImage(canvas) : bannerImage(canvas));
      const response = await fetch(PATHS[kind], {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {'Content-Type': image.type},
        body: image
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'L’envoi a échoué.');
      if (kind === 'banner')
        for (const img of document.querySelectorAll('.hero-banner')) {
          img.removeAttribute('srcset');
          img.src = result.bannerUrl;
        }
      resetCropper();
      closeSheet();
      await refresh();
      say(kind === 'bot' ? 'Logo du bot enregistré' : 'Bannière enregistrée');
    } catch (error: any) {
      button.disabled = false;
      sheetError(error.message);
    }
  });
}
// Asked once more on the button itself: the image sent before is not kept.
export async function removeImage(button: HTMLButtonElement, refresh: Refresh) {
  if (!button.dataset.sure) {
    button.dataset.sure = '1';
    button.textContent = 'Confirmer';
    return;
  }
  try {
    await api(PATHS[button.dataset.imageRemove], 'DELETE', {});
    await refresh();
    say(button.dataset.imageRemove === 'bot' ? 'Le bot reprend son logo' : 'La bannière du site est de retour');
  } catch (error: any) {
    say(error.message);
  }
}
