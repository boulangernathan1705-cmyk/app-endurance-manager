// « Partager » on a race: its picture, then what to do with it. A phone opens its own sharing sheet (Instagram, X, Discord…).
// Loaded on the first click only (front/app/actions.ts).
import {siteAddress} from '../app-site.ts';
import {isGrindfest} from '../../shared/grindfest.ts';
import {racePath} from '../../shared/race-link.ts';
import {joinableStream} from '../../shared/stream.ts';
import {trapFocus} from '../focus-trap.ts';
import {clickedOutsideDialog} from '../confirm-dialog.ts';
import type {RaceEvent} from '../types.ts';
import {promptDialog} from './confirm-dialog.ts';
import {state} from './core.ts';
import {drawCard} from './share-card.ts';
import {eventLogo, joinedTitle} from './solo.ts';

export async function openShare(event: RaceEvent) {
  const path = racePath(event, state.events),
    link = siteAddress() + path,
    name = joinableStream(event) ? joinedTitle(event) : event.name,
    community = event.official ? null : state.community;
  const canvas = await drawCard(
    {...event, name},
    {
      name: community?.name || 'Endurance Manager',
      logoUrl: community?.appearance?.logoUrl || '/images/app-icon-512.png',
      address: link.replace(/^https?:\/\//, ''),
      badgeUrl: isGrindfest(event) ? '/images/event-access/gridfest-horizontal.png' : eventLogo(event)?.src
    }
  );
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => (value ? resolve(value) : reject(new Error('Image impossible à créer.'))), 'image/png')
  );
  const file = new File([blob], `${path.slice(3)}.png`, {type: 'image/png'}),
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
          return promptDialog('Copier le lien de la course', 'Sélectionne et copie cette adresse :', link, 'Fermer', {readOnly: true});
        }
      );
  });
  dialog.showModal();
}
