// « Rendre officielle » (platform managers, Nathan 2026-12-16): the check against the official race before confirming
// (server/official-match.ts). Already on the site: the race merges into it (the official race is the reference).
// From the iRacing calendar: a correction is proposed for what differs.
import type {RaceEvent, Row} from '../types.ts';
import {api, esc} from './core.ts';
import {durationLabel} from '../../shared/duration.ts';

const LABELS: Record<string, string> = {name: 'Nom', durationMinutes: 'Durée'};
const shown = (field: string, value: unknown) => (field === 'durationMinutes' ? durationLabel(Number(value)) : String(value ?? ''));
const day = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', day: 'numeric', month: 'long'});
const start = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  weekday: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
});
const dates = (match: Row) =>
  match.dateStart
    ? match.dateEnd && match.dateEnd !== match.dateStart
      ? `${day.format(new Date(match.dateStart))} – ${day.format(new Date(match.dateEnd))}`
      : day.format(new Date(match.dateStart))
    : '';

// Resolves the result once the race is official ({mergedInto} names the official race it merged into), null when cancelled.
export async function confirmMakeOfficial(event: RaceEvent) {
  const check = await api(`/api/races/${event.id}/official`);
  const {match, diffs = [], blocked = ''} = check || {};
  const merge = match?.source === 'site';
  const source = merge ? 'l’officielle déjà sur le site' : match?.source === 'lmu' ? 'le calendrier LMU' : 'le calendrier iRacing';
  const diffRow = (diff: Row) =>
    merge
      ? `<div class="official-check-row is-diff"><span>${esc(LABELS[diff.field] || diff.field)}</span><span><s>${esc(shown(diff.field, diff.current))}</s> → <strong>${esc(shown(diff.field, diff.expected))}</strong></span></div>`
      : `<label class="official-check-row is-diff"><input type="checkbox" name="apply" value="${esc(diff.field)}" checked><span>${esc(LABELS[diff.field] || diff.field)}</span><span><s>${esc(shown(diff.field, diff.current))}</s> → <strong>${esc(shown(diff.field, diff.expected))}</strong></span></label>`;
  const lead = merge
    ? ' Les inscrits et les équipages passent sur l’officielle, qui garde ses infos :'
    : diffs.length
      ? ' Coche ce qu’il faut corriger :'
      : ' Tout correspond.';
  const rows = match
    ? [
        ...diffs.map(diffRow),
        ...(dates(match) ? [`<div class="official-check-row"><span>Dates</span><span>${esc(dates(match))}</span></div>`] : []),
        ...(match.starts?.length
          ? [
              `<div class="official-check-row"><span>Départs</span><span>${esc(match.starts.map((at: number) => start.format(new Date(at))).join(' · '))}</span></div>`
            ]
          : [])
      ].join('')
    : '';
  const found = match
    ? `<p class="official-check-source">Ressemble à <strong>${esc(match.name)}</strong> (${esc(source)}).${lead}</p><div class="official-check-table">${rows}</div>${merge && !blocked ? '<p class="official-check-note">Chaque inscrit va au départ le plus proche. Cette course disparaît ensuite.</p>' : ''}`
    : '<p class="official-check-source">Aucune course officielle semblable trouvée (même circuit, mêmes jours).</p>';
  const overlay = document.createElement('div');
  overlay.className = 'community-intro-overlay';
  overlay.innerHTML = `<section class="community-intro official-check" role="dialog" aria-modal="true" aria-labelledby="official-check-title">
    <h2 id="official-check-title">${merge ? 'Fusionner avec l’officielle ?' : 'Rendre officielle ?'}</h2>
    ${found}
    <ul class="official-check-facts"><li>Visible dans toutes les communautés, chaque pilote s’inscrit avec la sienne.</li><li>Les inscrits et les équipages restent dans leur communauté.</li><li>Seuls les gestionnaires pourront la modifier. Impossible de revenir en arrière.</li></ul>
    ${blocked ? `<p class="official-check-blocked" role="alert">${esc(blocked)}</p>` : ''}
    <div class="official-check-actions"><button type="button" class="secondary-button" data-official-cancel>Annuler</button>${blocked ? '' : `<button type="button" class="primary-button" data-official-confirm>${merge ? 'Fusionner avec l’officielle' : diffs.length ? 'Corriger et rendre officielle' : 'Rendre officielle'}</button>`}</div>
  </section>`;
  document.body.append(overlay);
  overlay.querySelector('[data-official-confirm],[data-official-cancel]')?.focus();
  return new Promise<{mergedInto?: string} | null>((resolve, reject) => {
    const close = () => {
      overlay.remove();
      resolve(null);
    };
    overlay.addEventListener('keydown', key => {
      if (key.key === 'Escape') {
        key.stopPropagation();
        close();
      }
    });
    overlay.addEventListener('click', async click => {
      if (click.target === overlay || click.target!.closest('[data-official-cancel]')) return close();
      const confirm = click.target!.closest('[data-official-confirm]');
      if (!confirm) return;
      confirm.disabled = true;
      const apply = [...overlay.querySelectorAll('[name="apply"]:checked')].map(input => input.value);
      try {
        const result = await api(`/api/races/${event.id}/official`, 'POST', {version: event.version, apply});
        overlay.remove();
        resolve(result || {});
      } catch (error) {
        overlay.remove();
        reject(error);
      }
    });
  });
}
