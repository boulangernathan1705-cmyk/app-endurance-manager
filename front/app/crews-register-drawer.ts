import type {Crew, CrewStart} from '../types.ts';
import {lmp2Car} from '../../shared/catalog.ts';
import {esc} from '../../shared/html.ts';
import {crewsToRegister, currentStart, startLabel} from './crews-page.ts';
import {crewEntry} from './crew-entry.ts';
import {rosterAt} from '../crews-overview.ts';
import {entryHeader, mountEntryDialog} from '../entry-dialog.ts';
import {eventBackdrop} from '../endurance-card.ts';
import {logo, carLogo} from './core.ts';

interface DrawerActions {
  markEntered: (start: CrewStart, crew: Crew) => Promise<boolean>;
  copy: (text: string) => Promise<boolean>;
  say: (text: string) => void;
}

export function drawerMarkup(start: CrewStart, crew: Crew, remaining: number): string {
  const lmu = start.game === 'lmu';
  const car = crew.car || lmp2Car(crew.category);
  const roster = rosterAt(start.departure, crew);
  const pilots = roster
    .map(reg => {
      const name = lmu ? reg.lmuName?.trim() : '';
      const detail = name ? (name === reg.name ? 'Identique à Discord' : name) : 'Nom LMU à vérifier';
      return `<div class="crews-drawer-pilot"><span><strong translate="no">${esc(reg.name)}</strong>${lmu ? `<small class="${name ? '' : 'is-unknown'}" ${name && name !== reg.name ? 'translate="no"' : ''}>${esc(detail)}</small>` : ''}</span>
 <button type="button" class="crews-copy-chip" data-drawer-copy="${esc(name || reg.name)}">${name ? 'Copier LMU' : 'Copier Discord'}</button></div>`;
    })
    .join('');
  const count = remaining === 1 ? '1 équipage à traiter' : remaining + ' équipages à traiter';
  const photo = eventBackdrop(start.event).photo;
  return (
    entryHeader('crews-drawer-title', start.event.name, startLabel(start), start.game, photo) +
    `
 <div class="entry-body">
 <div class="entry-progress"><strong>${count}</strong></div>
 <div class="crews-drawer-card">
 <div class="crews-drawer-head"><strong translate="no">${esc(crew.name)}</strong><button type="button" class="crews-copy-chip" data-drawer-copy="${esc(crew.name)}">Copier le nom</button></div>
 ${crewEntry(crew, start.game, roster.length, 'data-drawer-done')}
 <div class="crews-drawer-meta">${logo(crew.category, start.game, crew.category)}${car ? carLogo(car) : ''}<span translate="no">${esc(car || 'Voiture à choisir')}</span></div>
 ${pilots}</div>
 <p class="entry-note">Inscris l’équipage dans ${lmu ? 'LMU' : 'iRacing'}, puis coche la case sous son nom pour prévenir les pilotes.</p>
 <p class="entry-error" data-drawer-error role="alert" hidden></p>
 <div class="entry-actions"><button type="button" class="link-button" data-drawer-skip>${remaining > 1 ? 'Passer' : 'Fermer'}</button></div></div>`
  );
}

export function openRegisterDrawer({markEntered, copy, say}: DrawerActions) {
  if (document.querySelector('[data-crews-register-drawer]')) return;
  const initial = currentStart();
  if (!initial) return;
  const queue = crewsToRegister(initial).map(c => c.id);
  if (!queue.length) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'community-intro entry-dialog crews-drawer';
  dialog.dataset.crewsRegisterDrawer = 'true';
  dialog.setAttribute('aria-labelledby', 'crews-drawer-title');
  let busy = false;
  let lastConfirmation = -Infinity;
  function close() {
    if (!busy) dialog.close();
  }
  function error(message: string) {
    const box = dialog.querySelector('[data-drawer-error]') as HTMLElement;
    box.textContent = message;
    box.hidden = false;
    box.scrollIntoView({block: 'nearest'});
  }
  function render(message = '') {
    const start = currentStart();
    if (!start || start.departure.id !== initial!.departure.id || !queue.length) {
      close();
      if (message) say(message);
      return;
    }
    const eligible = crewsToRegister(start);
    const crew = eligible.find(c => c.id === queue[0]);
    if (!crew) {
      const item = start.crews.find(c => c.id === queue[0]);
      // Never silently substitute the next crew for the one that was on screen.
      const reason = item?.gameEntered
        ? 'Inscription déjà confirmée dans EM.'
        : 'Équipage indisponible. Vérifie la liste avant de continuer.';
      dialog.innerHTML =
        entryHeader('crews-drawer-title', start.event.name, startLabel(start), start.game, eventBackdrop(start.event).photo) +
        `<div class="entry-body"><strong>${esc(item?.name || 'Équipage modifié')}</strong><p role="status">${reason}</p><div class="entry-actions"><button class="secondary-button" data-drawer-next>${queue.length > 1 ? 'Suivant' : 'Fermer'}</button></div></div>`;
    } else {
      dialog.innerHTML = drawerMarkup(start, crew, queue.length);
      if (message) error(message);
    }
    dialog.scrollTop = 0;
    dialog.querySelector('h2')?.focus({preventScroll: true});
    // Capture the rendered crew/version, not a potentially different first row after a refresh.
    const snapshot = crew ? {...crew, registrationIds: [...crew.registrationIds]} : null;
    (dialog.querySelector('[data-drawer-done]') as HTMLButtonElement | null)?.addEventListener('click', async e => {
      // A quick second tap must never validate the next crew after a fast response.
      if (busy || !snapshot || performance.now() - lastConfirmation < 450) return;
      busy = true;
      dialog.querySelectorAll('button').forEach(button => (button.disabled = true));
      (e.currentTarget as HTMLButtonElement).textContent = 'Enregistrement…';
      const saved = await markEntered(start, snapshot).catch(() => false);
      busy = false;
      if (!dialog.open) return;
      if (!saved) {
        render('Confirmation non enregistrée. Vérifie les pilotes et la voiture avant de réessayer.');
        return;
      }
      lastConfirmation = performance.now();
      queue.shift();
      if (!queue.length) {
        close();
        say('Inscription confirmée dans EM.');
        return;
      }
      render();
    });
  }
  dialog.addEventListener('click', async e => {
    if (busy) return;
    const target = e.target as Element;
    if (target.closest('[data-drawer-next]')) {
      queue.shift();
      render();
      return;
    }
    if (target.closest('[data-drawer-skip]')) {
      if (queue.length === 1) {
        close();
        return;
      }
      queue.push(queue.shift()!);
      render();
      return;
    }
    const button = target.closest<HTMLButtonElement>('[data-drawer-copy]');
    if (!button) return;
    const text = button.textContent;
    const ok = await copy(button.dataset.drawerCopy || '');
    if (!button.isConnected) return;
    if (!ok) {
      error('Copie impossible. Sélectionne le nom pour le copier manuellement.');
      return;
    }
    button.textContent = '✓ Copié';
    button.disabled = true;
    setTimeout(() => {
      if (!busy) {
        button.textContent = text;
        button.disabled = false;
      }
    }, 1100);
  });
  render();
  mountEntryDialog(dialog, close);
}
