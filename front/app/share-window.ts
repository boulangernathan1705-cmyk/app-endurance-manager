// « Partager » on a race or on a week: its picture, then what to do with it. A phone opens its own sharing sheet (Instagram, X, Discord…).
// Loaded on the first click only (front/app/actions.ts).
import {siteAddress, sitePicture} from '../app-site.ts';
import {isGrindfest} from '../../shared/grindfest.ts';
import {racePath} from '../../shared/race-link.ts';
import {joinableStream} from '../../shared/stream.ts';
import {calendarEventsWithStreams} from '../calendar-streams.ts';
import {trapFocus} from '../focus-trap.ts';
import {clickedOutsideDialog} from '../confirm-dialog.ts';
import type {RaceEvent} from '../types.ts';
import {promptDialog} from './confirm-dialog.ts';
import {state} from './core.ts';
import {drawCard} from './share-card.ts';
import type {ShareLook} from './share-paint.ts';
import {drawWeekFormat} from './share-week-formats.ts';
import {WEEK_FORMATS, type WeekFormat} from './share-week.ts';
import {eventLogo, joinedTitle} from './solo.ts';
import {sharedWeek} from './week-view.ts';

const badgeUrl = (event: RaceEvent) => (isGrindfest(event) ? '/images/event-access/gridfest-horizontal.png' : eventLogo(event)?.src);
const named = (event: RaceEvent) => (joinableStream(event) ? {...event, name: joinedTitle(event)} : event);
const plainAddress = (link: string) => link.replace(/^https?:\/\//, '').replace(/\/$/, '');
// The banner, the colour and the address of the community the page is on, whoever runs the race (Nathan 2026-12-30).
const siteLook = (): ShareLook => {
  const look = state.community?.appearance || {};
  return {
    name: state.community?.name || 'Endurance Manager',
    logoUrl: look.logoUrl || '/images/app-icon-512.png',
    bannerUrl: look.bannerUrl ? sitePicture(look.bannerUrl) : state.community?.name ? '' : '/images/endurance-manager-banner.webp',
    bannerFocus: look.bannerFocus,
    accent: look.accent,
    address: plainAddress(siteAddress()),
    streamUrl: state.communityStreamUrl
  };
};

export async function openShare(event: RaceEvent) {
  const path = racePath(event, state.events),
    link = siteAddress() + path,
    race = named(event);
  // With the streams announced on their own that go with it, as on the calendar.
  const streamed = calendarEventsWithStreams(state.events).find(item => item.id === event.id) || event;
  const canvas = await drawCard({...race, departures: streamed.departures}, siteLook(), badgeUrl(event));
  return openPicture(canvas, race.name, link, path.slice(3));
}

const month = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', month: 'long'});
const FORMAT_ORDER: WeekFormat[] = ['post', 'story', 'obs'];

export async function openShareWeek() {
  const {monday, items} = sharedWeek(),
    [from, to] = [monday, monday + 6].map(day => new Date(day * 86400000)),
    date = (day: Date) => `${day.getUTCDate() === 1 ? '1er' : day.getUTCDate()} ${month.format(day)}`,
    dates = `${from.getUTCMonth() === to.getUTCMonth() ? date(from).split(' ')[0] : date(from)} au ${date(to)}`,
    link = siteAddress(),
    look = siteLook();
  const entries = items.map(({event, starts, startsAt}) => ({
    // The starts of that day only: a race over several days comes back on each of them.
    race: {
      ...named(event),
      departures: starts.map(({departure, startsAt}) => ({...departure, startsAt, tbd: departure.tbd || departure.hideClock}))
    },
    at: startsAt,
    badgeUrl: badgeUrl(event)
  }));
  const canvas = await drawWeekFormat('post', entries, dates, look);
  return openPicture(canvas, `La semaine du ${dates}`, link, `semaine-${from.toISOString().slice(0, 10)}`, format =>
    drawWeekFormat(format, entries, dates, look)
  );
}

interface RenderedAsset {
  canvas: HTMLCanvasElement;
  blob: Blob;
  file: File;
  url: string;
}

async function canvasToAsset(canvas: HTMLCanvasElement, fileName: string): Promise<RenderedAsset> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => (value ? resolve(value) : reject(new Error('Image impossible à créer.'))), 'image/png')
  );
  return {canvas, blob, file: new File([blob], `${fileName}.png`, {type: 'image/png'}), url: URL.createObjectURL(blob)};
}

function attachPicture(canvas: HTMLCanvasElement, name: string, transparent: boolean) {
  // The canvas itself: the site's security policy refuses a picture from a blob address.
  canvas.className = transparent ? 'share-picture is-transparent' : 'share-picture';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Image de ${name}`);
}

async function openPicture(
  initialCanvas: HTMLCanvasElement,
  name: string,
  link: string,
  baseFileName: string,
  renderFormat?: (format: WeekFormat) => Promise<HTMLCanvasElement>
) {
  let activeFormat: WeekFormat = 'post';
  let active = await canvasToAsset(initialCanvas, baseFileName);
  const cache = new Map<WeekFormat, RenderedAsset>([['post', active]]);
  const phone = matchMedia('(pointer: coarse)').matches && Boolean(navigator.canShare?.({files: [active.file]}));
  const choices = phone
    ? [['send', 'Partager l’image']]
    : [...('ClipboardItem' in window ? [['copy', 'Copier l’image']] : []), ['save', 'Télécharger l’image']];
  const formatBar = renderFormat
    ? `<div class="share-formats" role="group" aria-label="Format de l’image">${FORMAT_ORDER.map(
        format => `<button type="button" data-format="${format}" aria-pressed="${format === 'post'}">${WEEK_FORMATS[format].label}</button>`
      ).join('')}</div>`
    : '';
  const dialog = document.createElement('dialog');
  dialog.className = renderFormat
    ? 'community-intro confirm-dialog share-window has-formats'
    : 'community-intro confirm-dialog share-window';
  dialog.setAttribute('aria-labelledby', 'share-title');
  dialog.innerHTML = `<h2 id="share-title">Partager</h2>${formatBar}<p class="share-hint" hidden>PNG 1920×1080 à fond transparent pour OBS</p><div class="share-actions">${[
    ...choices,
    ['link', 'Copier le lien']
  ]
    .map(
      ([action, label], index) =>
        `<button type="button" class="${index ? 'secondary' : 'primary'}-button" data-share="${action}">${label}</button>`
    )
    .join('')}</div><button type="button" class="share-close" data-share="close" aria-label="Fermer">✕</button>`;

  const hint = dialog.querySelector('.share-hint') as HTMLParagraphElement;
  const actions = dialog.querySelector('.share-actions') as HTMLDivElement;
  const copyButton = dialog.querySelector('[data-share="copy"]') as HTMLButtonElement | null;
  const linkButton = dialog.querySelector('[data-share="link"]') as HTMLButtonElement | null;
  attachPicture(active.canvas, name, false);
  actions.before(active.canvas);
  document.body.append(dialog);
  const release = trapFocus(dialog);
  let closed = false;
  let switchToken = 0;
  let requested: WeekFormat = activeFormat;
  const obsHint = hint.textContent;
  hint.setAttribute('role', 'status');
  const selectFormat = (format: WeekFormat) => {
    for (const btn of dialog.querySelectorAll<HTMLButtonElement>('[data-format]'))
      btn.setAttribute('aria-pressed', String(btn.dataset.format === format));
  };
  const setBusy = (busy: boolean) => {
    actions.setAttribute('aria-busy', String(busy));
    for (const btn of actions.querySelectorAll<HTMLButtonElement>('button:not([data-share="link"])')) btn.disabled = busy;
    if (busy) {
      hint.hidden = false;
      hint.textContent = 'Préparation de l’image…';
    }
  };

  dialog.addEventListener('close', () => {
    closed = true;
    for (const item of cache.values()) URL.revokeObjectURL(item.url);
    cache.clear();
    dialog.remove();
    release();
  });

  dialog.addEventListener('click', async click => {
    const el = click.target as Element;
    const formatBtn = el.closest<HTMLButtonElement>('[data-format]');
    if (formatBtn && renderFormat) {
      const next = formatBtn.dataset.format as WeekFormat;
      if (next === requested || !Object.hasOwn(WEEK_FORMATS, next)) return;
      requested = next;
      const token = ++switchToken;
      selectFormat(next);
      setBusy(true);
      try {
        let nextAsset = cache.get(next);
        if (!nextAsset) {
          const rendered = await renderFormat(next);
          if (closed || token !== switchToken) return;
          nextAsset = await canvasToAsset(rendered, `${baseFileName}${WEEK_FORMATS[next].suffix}`);
          if (closed || token !== switchToken) {
            URL.revokeObjectURL(nextAsset.url);
            return;
          }
          cache.set(next, nextAsset);
        }
        attachPicture(nextAsset.canvas, name, next === 'obs');
        if (active !== nextAsset) active.canvas.replaceWith(nextAsset.canvas);
        active = nextAsset;
        activeFormat = next;
        hint.hidden = next !== 'obs';
        hint.textContent = obsHint;
        if (copyButton) copyButton.textContent = 'Copier l’image';
      } catch {
        if (closed || token !== switchToken) return;
        requested = activeFormat;
        selectFormat(activeFormat);
        hint.hidden = false;
        hint.textContent = 'Image impossible à créer. Le format précédent reste disponible.';
      } finally {
        if (!closed && token === switchToken) setBusy(false);
      }
      return;
    }

    const target = el.closest<HTMLElement>('[data-share]'),
      action = target?.dataset.share;
    if (action === 'close' || clickedOutsideDialog(dialog, click)) return dialog.close();
    if (action === 'send') await navigator.share({files: [active.file], text: `${name}\n${link}`}).catch(() => {});
    if (action === 'save') Object.assign(document.createElement('a'), {href: active.url, download: active.file.name}).click();
    if (action === 'copy')
      await navigator.clipboard.write([new ClipboardItem({'image/png': active.blob})]).then(
        () => (target!.textContent = 'Image copiée ✓'),
        () => (target!.textContent = 'Copie refusée : télécharge l’image')
      );
    if (action === 'link')
      await navigator.clipboard.writeText(link).then(
        () => (target!.textContent = 'Lien copié ✓'),
        () => {
          dialog.close();
          return promptDialog('Copier le lien', 'Sélectionne et copie cette adresse :', link, 'Fermer', {readOnly: true});
        }
      );
  });
  dialog.showModal();
}
