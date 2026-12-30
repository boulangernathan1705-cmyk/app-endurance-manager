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
import {drawWeek} from './share-week.ts';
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
export async function openShareWeek() {
  const {monday, items} = sharedWeek(),
    [from, to] = [monday, monday + 6].map(day => new Date(day * 86400000)),
    date = (day: Date) => `${day.getUTCDate() === 1 ? '1er' : day.getUTCDate()} ${month.format(day)}`,
    dates = `${from.getUTCMonth() === to.getUTCMonth() ? date(from).split(' ')[0] : date(from)} au ${date(to)}`,
    link = siteAddress();
  const entries = items.map(({event, starts, startsAt}) => ({
    // The starts of that day only: a race over several days comes back on each of them.
    race: {
      ...named(event),
      departures: starts.map(({departure, startsAt}) => ({...departure, startsAt, tbd: departure.tbd || departure.hideClock}))
    },
    at: startsAt,
    badgeUrl: badgeUrl(event)
  }));
  const canvas = await drawWeek(entries, dates, siteLook());
  return openPicture(canvas, `La semaine du ${dates}`, link, `semaine-${from.toISOString().slice(0, 10)}`);
}

async function openPicture(canvas: HTMLCanvasElement, name: string, link: string, fileName: string) {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => (value ? resolve(value) : reject(new Error('Image impossible à créer.'))), 'image/png')
  );
  const file = new File([blob], `${fileName}.png`, {type: 'image/png'}),
    url = URL.createObjectURL(blob);
  const phone = matchMedia('(pointer: coarse)').matches && Boolean(navigator.canShare?.({files: [file]}));
  const choices = phone
    ? [['send', 'Partager l’image']]
    : [...('ClipboardItem' in window ? [['copy', 'Copier l’image']] : []), ['save', 'Télécharger l’image']];
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro confirm-dialog share-window';
  dialog.setAttribute('aria-labelledby', 'share-title');
  dialog.innerHTML = `<h2 id="share-title">Partager</h2><div class="share-actions">${[...choices, ['link', 'Copier le lien']]
    .map(
      ([action, label], index) =>
        `<button type="button" class="${index ? 'secondary' : 'primary'}-button" data-share="${action}">${label}</button>`
    )
    .join('')}</div><button type="button" class="share-close" data-share="close" aria-label="Fermer">✕</button>`;
  // The canvas itself: the site's security policy refuses a picture from a blob address.
  canvas.className = 'share-picture';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Image de ${name}`);
  dialog.querySelector('h2')!.after(canvas);
  document.body.append(dialog);
  const release = trapFocus(dialog);
  dialog.addEventListener('close', () => {
    URL.revokeObjectURL(url);
    dialog.remove();
    release();
  });
  dialog.addEventListener('click', async click => {
    const target = (click.target as Element).closest<HTMLElement>('[data-share]'),
      action = target?.dataset.share;
    if (action === 'close' || clickedOutsideDialog(dialog, click)) return dialog.close();
    if (action === 'send') await navigator.share({files: [file], text: `${name}\n${link}`}).catch(() => {});
    if (action === 'save') Object.assign(document.createElement('a'), {href: url, download: file.name}).click();
    if (action === 'copy')
      await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]).then(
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
