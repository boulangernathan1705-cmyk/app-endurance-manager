// « Apparence »: the real calendar in a frame (front/look-preview.ts), which follows the form while the admin chooses;
// nothing is kept before « Enregistrer ». Pictures are kept as soon as they are sent.
import {managedSite, siteHeaders, sitePicture} from '../app-site.ts';
import type {Row} from '../types.ts';
import {applyBanner} from '../community-look.ts';
import {saveDraft} from '../look-preview.ts';
import {isLinkUrl, LINK_LABEL_MAX, LINKS_MAX, readLinks, TAGLINE_MAX, type CommunityLink} from '../../shared/community-links.ts';
import {WEEK_STYLES, weekStyle, type WeekStyle} from '../../shared/week-style.ts';
import {api, closeSheet, esc, openSheet, say, sheetError, sheetHead} from '../space-ui.ts';
import {bannerImage, botImage, cropCanvas, eventLogoImage, openCropper, resetCropper, setZoom} from './image-cropper.ts';
import {state, type Refresh} from './state.ts';

const OWN = '#52d3d8'; // the colour of Endurance Manager, kept as « none »
const COLOURS = [OWN, '#f3b33d', '#e5484d', '#5bd98a', '#a970ff', '#4f74d8', '#ef8197', '#f47c57'];
const SITE_BANNER = '/images/endurance-manager-banner.webp';
const VIEWS = {ordinateur: 'Ordinateur', telephone: 'Téléphone', visiteurs: 'Visiteurs', discord: 'Discord', semaine: 'Semaine'};
type View = keyof typeof VIEWS;
interface Look {
  name: string;
  shortName: string;
  tagline: string;
  accent: string;
  bannerFocus: number;
  links: CommunityLink[];
  weekStyle: WeekStyle;
}
let draft: Look | null = null;
let view: View = 'ordinateur';

const saved = (): Look => {
  const look: Row = state.settings.community;
  return {
    name: look.name || '',
    shortName: look.shortName || '',
    tagline: look.tagline || '',
    accent: look.accent || OWN,
    bannerFocus: look.bannerFocus ?? 31,
    links: readLinks(look.links),
    weekStyle: weekStyle(look.weekStyle)
  };
};
const shown = () => draft || saved();
const toServer = (look: Look) => ({...look, accent: look.accent === OWN ? null : look.accent});

/* ---------- The preview ---------- */
// The bot's card of the week, with the community's logo, colour and banner.
function discordCard({name, accent}: Look) {
  const look: Row = state.settings.community;
  return `<div class="sp-discord-shot"><img class="sp-discord-bot" src="${esc(look.botAvatarUrl || '/images/app-icon-192.png')}" alt=""><div>
    <strong>Endurance Manager <em>APP</em></strong>
    <div class="sp-discord-embed" style="--sp-color:${esc(accent)}"><span>${look.logoUrl ? `<img src="${esc(look.logoUrl)}" alt="">` : ''}${esc(name)}</span><b>📝 Courses de la semaine</b><img src="${esc(sitePicture(look.bannerUrl || SITE_BANNER))}" alt=""></div></div></div>`;
}
// The picture of the week to share, with example races.
let drawing = 0;
async function drawWeekStage() {
  const turn = ++drawing,
    {drawWeek} = await import('../app/share-week.ts'),
    look: Row = state.settings.community,
    now = shown(),
    race = (day: number, hours: number[], values: Row) => {
      const starts = hours.map(hour => Date.UTC(2027, 0, day, hour - 1));
      return {at: starts[0], race: {sim: 'lmu', departures: starts.map(startsAt => ({startsAt})), ...values}};
    };
  const canvas = await drawWeek(
    [
      race(5, [21], {name: 'Sprint du mardi', circuit: 'monza', durationMinutes: 40, categories: ['GT3', 'LMP3']}),
      race(9, [8, 14, 20], {
        name: 'Nürburgring 4h',
        sim: 'iracing',
        circuit: 'iracing-nurburgring-gp',
        durationMinutes: 240,
        categories: ['GT3', 'GT4']
      }),
      race(9, [14], {name: '8h de Bahreïn', circuit: 'bahrain', durationMinutes: 480, categories: ['Hypercar', 'LMP3', 'GT3']}),
      race(10, [15, 21], {name: '6h de Spa', circuit: 'spa', durationMinutes: 360, categories: ['Hypercar', 'LMP2 ELMS', 'GT3']})
    ],
    '4 au 10 janvier',
    {
      name: now.name,
      logoUrl: look.logoUrl || '/images/app-icon-512.png',
      bannerUrl: sitePicture(look.bannerUrl || ''),
      accent: now.accent,
      address: location.host,
      style: now.weekStyle
    }
  );
  // Drawn again meanwhile, or another preview chosen.
  const place = document.querySelector('[data-look-week]');
  if (turn !== drawing || !place) return;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Aperçu de la semaine à partager');
  place.replaceChildren(canvas);
}
const stage = () =>
  view === 'discord'
    ? discordCard(shown())
    : view === 'semaine'
      ? '<div class="sp-week-shot" data-look-week></div>'
      : `<div class="sp-frame is-${view}" data-look-frame><iframe src="/lmu/?apercu=${view === 'visiteurs' ? 'visiteur' : 'membre'}${managedSite() && `&commu=${managedSite()}`}#accueil" title="Aperçu : ${VIEWS[view]}" tabindex="-1" inert></iframe></div>`;
// The page keeps the width of a real screen, then is made smaller to fit.
const sizes = new ResizeObserver(entries => {
  for (const {target, contentRect} of entries) {
    const width = view === 'telephone' ? 390 : 1280;
    (target as HTMLElement).style.setProperty('--sp-scale', String(Math.min(1, contentRect.width / width)));
  }
});
function watchFrame() {
  sizes.disconnect();
  if (view === 'semaine') void drawWeekStage();
  const frame = document.querySelector('[data-look-frame]');
  if (frame) sizes.observe(frame);
}
export function chooseLookView(button: HTMLElement) {
  view = button.dataset.lookView as View;
  for (const tab of button.parentElement!.children) tab.setAttribute('aria-pressed', String(tab === button));
  document.querySelector('[data-look-stage]')!.innerHTML = stage();
  watchFrame();
}

/* ---------- The form ---------- */
const picture = (kind: string, label: string, src: string, removable: boolean, hint = '') =>
  `<div class="sp-bot is-${kind}">${src ? `<img src="${esc(src)}" alt="">` : ''}<span><strong>${label}</strong>${hint ? `<small>${hint}</small>` : ''}</span>${removable ? `<button type="button" class="sp-button is-quiet" data-image-remove="${kind}">Retirer</button>` : ''}<label class="sp-button">${src ? 'Changer' : 'Ajouter'}<input type="file" accept="image/png,image/jpeg,image/webp" data-image-file="${kind}" aria-label="${label}" class="sr-only"></label></div>`;
const linksLabel = ({links}: Look) => (links.length ? `Liens · ${links.length}` : 'Liens');
export function lookMarkup() {
  const look: Row = state.settings.community,
    {modules} = state.settings,
    now = shown();
  saveDraft(toServer(now));
  requestAnimationFrame(watchFrame);
  return `<div class="sp-look"><section class="sp-card sp-look-view" aria-label="Aperçu"><div class="sp-segment" role="group" aria-label="Aperçu">${Object.entries(
    VIEWS
  )
    .map(
      ([key, label]) => `<button type="button" class="sp-button" data-look-view="${key}" aria-pressed="${key === view}">${label}</button>`
    )
    .join('')}</div><div data-look-stage>${stage()}</div></section>
    <form class="sp-card sp-form" data-appearance>
      <label><span>Nom</span><input name="name" maxlength="80" required value="${esc(now.name)}"></label>
      <label><span>Nom court</span><input name="shortName" maxlength="12" required value="${esc(now.shortName)}"></label>
      <label><span>Phrase d’accueil</span><input name="tagline" maxlength="${TAGLINE_MAX}" placeholder="Pour les visiteurs" value="${esc(now.tagline)}"></label>
      <fieldset class="sp-colours"><legend>Couleur</legend>${COLOURS.map(
        (colour, index) =>
          `<label style="--sp-color:${colour}"><input type="radio" name="colour" value="${colour}" aria-label="${index ? `Couleur ${index + 1}` : 'Couleur d’Endurance Manager'}" ${colour === now.accent ? 'checked' : ''}></label>`
      ).join(
        ''
      )}<label class="is-free" style="--sp-color:${esc(now.accent)}"><input type="color" name="free" value="${esc(now.accent)}" aria-label="Une autre couleur"></label></fieldset>
      ${picture('banner', 'Bannière', sitePicture(look.bannerUrl || ''), !!look.bannerUrl, look.bannerUrl ? '' : 'Faite avec ton logo et ton nom')}
      ${look.bannerUrl ? `<label><span>Partie visible de la bannière</span><input type="range" name="bannerFocus" min="0" max="100" value="${now.bannerFocus}" aria-label="Partie visible de la bannière, du haut vers le bas"></label>` : ''}
      ${modules?.soloRaces && !modules.eventTdzAvailable ? picture('event', 'Logo des events', look.eventLogoUrl || '', !!look.eventLogoUrl, look.eventLogoUrl ? '' : 'Sur tes events solo') : ''}
      <fieldset class="sp-week-style"><legend>Image de la semaine</legend>${Object.entries(WEEK_STYLES)
        .map(
          ([key, label]) =>
            `<label><input type="radio" name="weekStyle" value="${key}" ${key === now.weekStyle ? 'checked' : ''}> ${label}</label>`
        )
        .join('')}</fieldset>
      <div class="sp-bot"><span><strong data-links-label>${linksLabel(now)}</strong><small>En touchant ton logo</small></span><button type="button" class="sp-button" data-look-links>Modifier</button></div>
      ${look.discordServer ? picture('bot', 'Logo du bot', look.botAvatarUrl || '/images/app-icon-192.png', !!look.botAvatarUrl, 'Sur ton serveur Discord') : ''}
      <p class="sp-muted">${look.logoUrl ? 'Ton logo est celui de ton serveur Discord : il se change là-bas.' : 'Ton serveur Discord n’a pas d’icône : ajoute-la là-bas, elle devient ton logo ici.'}</p>
      <p class="sp-status" data-look-status role="alert"></p>
      <div class="sp-actions"><button type="button" class="sp-button" data-look-cancel ${draft ? '' : 'disabled'}>Annuler</button><button class="sp-button is-primary" ${draft ? '' : 'disabled'}>Enregistrer</button></div></form></div>`;
}

// The preview follows the form at each letter; the page itself is not drawn again.
function follow(next: Look) {
  draft = JSON.stringify(next) === JSON.stringify(saved()) ? null : next;
  saveDraft(toServer(next));
  if (view === 'discord') document.querySelector('[data-look-stage]')!.innerHTML = stage();
  if (view === 'semaine') void drawWeekStage();
  const form = document.querySelector('form[data-appearance]')!;
  form.querySelector('[data-links-label]')!.textContent = linksLabel(next);
  for (const button of form.querySelectorAll('[data-look-cancel], .is-primary') as Iterable<HTMLButtonElement>) button.disabled = !draft;
}
export function lookInput(field: HTMLInputElement) {
  const form = field.closest('form[data-appearance]') as HTMLFormElement | null;
  if (!form || field.type === 'file') return false;
  const next = {...shown()};
  if (field.name === 'colour' || field.name === 'free') {
    next.accent = field.value;
    field.closest('.sp-colours')!.querySelector('.is-free')!.style.setProperty('--sp-color', field.value);
    for (const radio of form.querySelectorAll('[name="colour"]') as Iterable<HTMLInputElement>) radio.checked = radio.value === field.value;
  } else if (field.name === 'bannerFocus') next.bannerFocus = Number(field.value);
  else if (field.name === 'weekStyle') {
    next.weekStyle = weekStyle(field.value);
    draft = next;
    // Shown at once: the choice is about this picture only.
    if (view !== 'semaine') chooseLookView(document.querySelector('[data-look-view="semaine"]')!);
  } else if (field.name === 'name' || field.name === 'shortName' || field.name === 'tagline') next[field.name] = field.value;
  follow(next);
  return true;
}
export const cancelLook = () => {
  draft = null;
};
export async function saveLook(form: HTMLFormElement) {
  try {
    await api('/api/community/appearance', 'PATCH', toServer(shown()));
    draft = null;
    // The header, the menus and the colours of the page itself follow.
    location.reload();
  } catch (error: any) {
    form.querySelector('[data-look-status]')!.textContent = error.message;
  }
}

/* ---------- Three links at most, in a window ---------- */
export function openLinks() {
  const {links} = shown();
  const rows = Array.from({length: LINKS_MAX}, (_, index) => {
    const link = links[index];
    return `<div class="sp-link-row"><input name="label" maxlength="${LINK_LABEL_MAX}" placeholder="${['Notre Discord', 'La chaîne', 'Le site'][index]}" aria-label="Nom du lien ${index + 1}" value="${esc(link?.label || '')}"><input name="url" type="url" maxlength="300" placeholder="https://" aria-label="Adresse du lien ${index + 1}" value="${esc(link?.url || '')}"></div>`;
  }).join('');
  const sheet = openSheet(
    `${sheetHead('Liens de la communauté', 'En touchant ton logo, et sur la page des visiteurs')}<form class="sp-form">${rows}<p class="sp-status" data-sheet-status role="alert"></p><div class="sp-actions"><button type="button" class="sp-button" data-sheet-close>Annuler</button><button class="sp-button is-primary">Valider</button></div></form>`
  );
  sheet.querySelector('form')!.addEventListener('submit', (event: Event) => {
    event.preventDefault();
    const chosen: CommunityLink[] = [];
    for (const row of sheet.querySelectorAll('.sp-link-row')) {
      const [label, url] = [...row.querySelectorAll('input')].map(input => input.value.trim());
      if (!label && !url) continue;
      if (!label) return sheetError('Donne un nom à chaque lien.');
      if (!isLinkUrl(url)) return sheetError(`« ${label} » : colle une adresse complète, qui commence par https://`);
      chosen.push({label, url});
    }
    closeSheet();
    follow({...shown(), links: chosen});
  });
}

/* ---------- Banner, logo of the events and of the bot: framed in a window, then sent ---------- */
const IMAGES: Record<
  string,
  {path: string; title: string; image: (canvas: HTMLCanvasElement) => Promise<Blob>; saved: string; removed: string}
> = {
  banner: {
    path: '/api/community/banner',
    title: 'Bannière',
    image: bannerImage,
    saved: 'Bannière enregistrée',
    removed: 'Ta bannière reprend ton logo et ton nom'
  },
  event: {
    path: '/api/community/event-logo',
    title: 'Logo des events',
    image: eventLogoImage,
    saved: 'Logo des events enregistré',
    removed: 'Logo des events retiré'
  },
  bot: {
    path: '/api/community/bot-avatar',
    title: 'Logo du bot',
    image: botImage,
    saved: 'Logo du bot enregistré',
    removed: 'Le bot reprend son logo'
  }
};
export async function chooseImage(input: HTMLInputElement, refresh: Refresh) {
  const kind = input.dataset.imageFile!,
    file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const sheet = openSheet(
    `${sheetHead(IMAGES[kind].title)}<div class="settings-banner" data-image-kind="${kind}"><div class="settings-banner-preview"></div></div><p class="sp-status" data-sheet-status role="alert"></p>`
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
      const image = await IMAGES[kind].image(canvas);
      const response = await fetch(IMAGES[kind].path, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {...siteHeaders(), 'Content-Type': image.type},
        body: image
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'L’envoi a échoué.');
      if (kind === 'banner') applyBanner({...state.settings.community, bannerUrl: result.bannerUrl});
      resetCropper();
      closeSheet();
      await refresh();
      say(IMAGES[kind].saved);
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
  const {path, removed} = IMAGES[button.dataset.imageRemove!];
  try {
    await api(path, 'DELETE', {});
    await refresh();
    if (button.dataset.imageRemove === 'banner')
      applyBanner({...state.settings.community, ownBand: state.session.community?.appearance?.ownBand});
    say(removed);
  } catch (error: any) {
    say(error.message);
  }
}
