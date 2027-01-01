// D8 (Nathan 2027-01-01, Option B): guided one-crew-at-a-time drawer to copy crew/driver names into LMU or iRacing.
import type {Crew, CrewStart} from '../types.ts';
import {lmp2Car} from '../../shared/catalog.ts';
import {esc} from '../../shared/html.ts';
import {crewsToRegister, currentStart} from './crews-page.ts';
import {rosterAt} from '../crews-overview.ts';

interface DrawerActions {
  markEntered: (crewId: string) => Promise<boolean>;
  say: (text: string) => void;
}

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {}
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function drawerMarkup(start: CrewStart, crew: Crew, position: number, total: number): string {
  const sim = start.game === 'iracing' ? 'iRacing' : 'LMU';
  const car = crew.car || lmp2Car(crew.category) || 'Voiture à choisir';
  const regs = rosterAt(start.departure, crew);
  const pilots = regs
    .map(reg => {
      const lmu = start.game === 'lmu' ? String((reg as {lmuName?: string}).lmuName || '').trim() : '';
      const copyValue = lmu || reg.name;
      const hint = lmu
        ? `<small translate="no">LMU : ${esc(lmu)}</small>`
        : start.game === 'lmu'
          ? '<small>Nom LMU non renseigné</small>'
          : '';
      return `<div class="crews-drawer-pilot"><span><strong translate="no">${esc(reg.name)}</strong>${hint}</span><button type="button" class="crews-copy-chip" data-drawer-copy="${esc(copyValue)}">${lmu ? 'Copier LMU' : 'Copier'}</button></div>`;
    })
    .join('');
  return `<section class="community-intro crews-drawer" role="dialog" aria-modal="true" aria-labelledby="crews-drawer-title">
    <div class="crews-drawer-top">
      <div><h2 id="crews-drawer-title">Inscrire dans ${sim}</h2><p>Équipage ${position} sur ${total}</p></div>
      <button type="button" class="link-button" data-drawer-close>Fermer</button>
    </div>
    <div class="crews-drawer-card is-single">
      <div class="crews-drawer-head"><strong translate="no">${esc(crew.name)}</strong><button type="button" class="crews-copy-chip" data-drawer-copy="${esc(crew.name)}">Copier nom</button></div>
      <p class="crews-drawer-meta">${esc(crew.category)} · ${esc(car)}</p>
      <div class="crews-drawer-pilots">${pilots}</div>
    </div>
    <div class="crews-drawer-actions">
      <button type="button" class="secondary-button" data-drawer-skip>Passer</button>
      <button type="button" class="primary-button" data-drawer-done>${total > 1 ? '✓ Fait, suivant →' : '✓ Fait, terminer'}</button>
    </div>
  </section>`;
}

export function openRegisterDrawer({markEntered, say}: DrawerActions) {
  document.querySelector('[data-crews-register-drawer]')?.remove();
  const initial = currentStart();
  if (!initial) return;
  let queue = crewsToRegister(initial).map(crew => crew.id);
  if (!queue.length) return;
  const total = queue.length;
  let doneCount = 0;

  const overlay = document.createElement('div');
  overlay.className = 'community-intro-overlay';
  overlay.dataset.crewsRegisterDrawer = 'true';

  const remaining = () => {
    const start = currentStart();
    if (!start) return {start: null as CrewStart | null, list: [] as Crew[]};
    const byId = new Map(crewsToRegister(start).map(crew => [crew.id, crew]));
    queue = queue.filter(id => byId.has(id));
    return {start, list: queue.map(id => byId.get(id)!)};
  };

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  };

  const render = () => {
    const {start, list} = remaining();
    if (!start || !list.length) {
      const sim = (start || initial).game === 'iracing' ? 'iRacing' : 'LMU';
      close();
      if (doneCount) say(`Tous les équipages prêts sont inscrits dans ${sim}`);
      return;
    }
    const position = Math.min(total, doneCount + 1);
    overlay.innerHTML = drawerMarkup(start, list[0], position, Math.max(position, doneCount + list.length));
    (overlay.querySelector('[data-drawer-done]') as HTMLButtonElement | null)?.focus();
  };

  overlay.addEventListener('click', async event => {
    const target = event.target as Element | null;
    if (target === overlay || target?.closest('[data-drawer-close]')) {
      close();
      return;
    }
    const copyBtn = target?.closest('[data-drawer-copy]') as HTMLButtonElement | null;
    if (copyBtn) {
      const value = copyBtn.dataset.drawerCopy || '';
      const label = copyBtn.textContent || 'Copier';
      const ok = await copyText(value);
      if (ok) {
        copyBtn.textContent = '✓ Copié';
        copyBtn.disabled = true;
        setTimeout(() => {
          copyBtn.textContent = label;
          copyBtn.disabled = false;
        }, 1200);
      }
      return;
    }
    if (target?.closest('[data-drawer-skip]')) {
      if (queue.length <= 1) {
        close();
        return;
      }
      const first = queue.shift()!;
      queue.push(first);
      render();
      return;
    }
    const doneBtn = target?.closest('[data-drawer-done]') as HTMLButtonElement | null;
    if (doneBtn) {
      const {list} = remaining();
      const crew = list[0];
      if (!crew) {
        close();
        return;
      }
      for (const btn of overlay.querySelectorAll('button')) (btn as HTMLButtonElement).disabled = true;
      const saved = await markEntered(crew.id);
      if (!saved) {
        render();
        return;
      }
      doneCount++;
      queue = queue.filter(id => id !== crew.id);
      render();
    }
  });

  document.addEventListener('keydown', onKey, true);
  document.body.append(overlay);
  render();
}
