import type {Api, Row} from '../types.ts';
import {esc} from './markup.ts';

const endpoint = '/api/platform/lmu';
const configEndpoint = '/api/platform/lmu/config';
const date = new Intl.DateTimeFormat('fr-FR', {dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris'});
const when = (value: any) => (value ? date.format(value) : '—');
const states: Record<string, string> = {
  ok: 'Réussie',
  partial: 'Partielle',
  failed: 'Échec',
  available: 'Disponible',
  unchanged: 'Inchangée',
  stale: 'Copie conservée',
  unavailable: 'Indisponible',
  unconfigured: 'Non configuré'
};
const sourceLabels: Record<string, string> = {
  news: 'Actualités lemansultimate.com',
  'news-api': 'Actualités lemansultimate.com',
  'news-html': 'Actualités lemansultimate.com',
  specialCalendar: 'Calendrier Special Events',
  'special-calendar': 'Calendrier Special Events',
  season: 'Championnats de saison',
  'season-championships': 'Championnats de saison',
  'season-forum': 'Fil officiel Championnats',
  'season-thread': 'Fil officiel Championnats',
  discord: 'Salon Discord suivi'
};
const fieldLabels: Record<string, string> = {
  name: 'Nom',
  circuit: 'Circuit',
  durationMinutes: 'Durée',
  categories: 'Catégories',
  starts: 'Départs',
  entries: 'Inscriptions'
};
const reasonLabels: Record<string, string> = {
  manual: 'Correction locale',
  occupied: 'Course avec inscrits',
  lookalike: 'Course existante proche',
  missing: 'Retirée du calendrier officiel',
  community: 'Course d’une communauté'
};

const formatValue = (field: string, v: unknown) => {
  if (v == null) return '—';
  if (field === 'starts' && Array.isArray(v)) return v.map(when).join(' · ') || 'Aucun';
  if (field === 'durationMinutes' && typeof v === 'number') return `${v} min`;
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

export const LMU_PANEL = `<section class="settings-card"><h2>Synchronisation Le Mans Ultimate</h2>
  <p class="members-help">Vérification automatique le mardi et le jeudi à 20 h, ou à la demande (aucun appel vers racecontrol.gg). Importe les <strong>endurances équipe</strong> et le <strong>championnat équipe</strong> dans le calendrier LMU.</p>
  <details class="discord-diagnostic" data-lmu-supervision><summary>Ouvrir le suivi et la synchronisation LMU</summary>
    <div class="setup-actions">
      <button type="button" class="secondary-button" data-lmu-control="load">Actualiser</button>
      <button type="button" class="primary-button" data-lmu-control="sync">Synchroniser maintenant</button>
    </div>
    <p class="settings-status" role="status" data-lmu-status></p>
    <div data-lmu-body></div>
  </details></section>`;

// A race of a community that looks like an official one: what differs, then one choice.
function communityMarkup(item: Row) {
  const {officialName, blocked, fields = []} = item.details;
  const lines = fields
    .map(({field, local, incoming}: Row) =>
      field === 'entries'
        ? `<li><strong>Inscriptions en double</strong> : ${local - incoming} (même pilote, même départ), une seule gardée</li>`
        : `<li><strong>${esc(fieldLabels[field])}</strong> : ${esc(formatValue(field, local))}<br>Officiel : ${esc(formatValue(field, incoming))}</li>`
    )
    .join('');
  return `<details class="discord-diagnostic"><summary>${esc(item.name)} · ${item.registrations} inscription(s) · ${item.crews} équipage(s)</summary>
    <p class="members-help">Cette course de communauté ressemble à l’officielle « ${esc(officialName)} ».</p>
    ${
      blocked
        ? `<p class="members-help">${esc(blocked)}</p>`
        : `<ul class="members-help">${lines}</ul>
    <p class="members-help">Fusionner garde les inscrits et les équipages, sur le départ officiel le plus proche.</p>`
    }
    <div class="setup-actions">
    <a class="secondary-button" href="/lmu/#event=${encodeURIComponent(item.event_id)}">Ouvrir la course</a>
    ${
      item.canApply
        ? `<button type="button" class="primary-button" data-lmu-control="resolve" data-decision="apply" data-key="${esc(item.source_key)}"
      data-revision="${item.updated_at}">Fusionner</button>`
        : ''
    }
    <button type="button" class="secondary-button" data-lmu-control="resolve" data-decision="keep" data-key="${esc(item.source_key)}"
      data-revision="${item.updated_at}">Garder séparée</button></div>
  </details>`;
}

function conflictMarkup(item: Row) {
  if (item.details.reason === 'community') return communityMarkup(item);
  const entries = item.details.fields || [{reason: item.details.reason, previous: item.details.previous, incoming: item.details.incoming}];
  const occupied = Boolean(item.registrations || item.crews);
  const changes = entries
    .map(
      (entry: Row) => `<li><strong>${esc(fieldLabels[entry.field] || reasonLabels[entry.reason] || 'Vérification')}</strong>
    ${entry.field ? ` · ${esc(reasonLabels[entry.reason] || entry.reason)}` : ''}
    <dl>${entry.local !== undefined ? `<dt>Sur le site</dt><dd>${esc(formatValue(entry.field, entry.local))}</dd>` : ''}
    <dt>Existant</dt><dd>${esc(formatValue(entry.field, entry.previous))}</dd>
    <dt>Officiel</dt><dd>${esc(formatValue(entry.field, entry.incoming))}</dd></dl>
  </li>`
    )
    .join('');
  return `<details class="discord-diagnostic"><summary>${esc(item.name)} · ${item.registrations} inscription(s) · ${item.crews} équipage(s)</summary>
    <ul class="members-help">${changes}</ul>
    ${item.details.reason === 'missing' ? '<p class="members-help">Les sources officielles ne l’annoncent plus. Vérifie-la, puis supprime-la depuis sa fiche ou conserve-la.</p>' : ''}
    ${occupied && item.canApply ? '<p class="members-help">La fusion corrige les infos officielles sans supprimer la course : chaque inscrit et équipage reste conservé et est replacé sur le départ officiel le plus proche.</p>' : ''}
    <div class="setup-actions">
    ${item.event_id ? `<a class="secondary-button" href="/lmu/#event=${encodeURIComponent(item.event_id)}">Ouvrir la course</a>` : ''}
    ${
      item.canApply
        ? `<button type="button" class="primary-button" data-lmu-control="resolve" data-decision="apply" data-key="${esc(item.source_key)}"
      data-revision="${item.updated_at}">${occupied ? 'Fusionner et corriger (sans perdre les inscrits)' : 'Appliquer les valeurs officielles'}</button>`
        : ''
    }
    <button type="button" class="secondary-button" data-lmu-control="resolve" data-decision="keep" data-key="${esc(item.source_key)}"
      data-revision="${item.updated_at}">${item.event_id ? 'Conserver les valeurs actuelles' : 'Clore le signalement'}</button>
    <button type="button" class="secondary-button" data-lmu-control="later">Décider plus tard</button></div>
  </details>`;
}

function renderPreview(preview: Row | null) {
  if (!preview) return '';
  const detectedLabels: Record<string, string> = {
    'discord-weekly': 'Message hebdomadaire Discord LMU',
    'season-championships': 'Saison Championnats officiels LMU',
    'special-calendar': 'Calendrier Special Events lemansultimate.com',
    unknown: 'Format non reconnu',
    empty: 'Texte vide'
  };
  const teamRows = (preview.teamEvents || [])
    .map(
      (ev: Row) =>
        `<li><strong>${esc(ev.name)}</strong> · ${esc(ev.kind === 'special' ? 'Special Event' : 'Championnat LMU')} · ${ev.durationMinutes} min · ${esc((ev.categories || []).join(', '))} · ${ev.schedulePending ? 'horaire à préciser' : `${ev.departuresCount} départ(s)`}</li>`
    )
    .join('');
  const soloLine = preview.weeklySolo
    ? `<li>Programme Solo (${esc(preview.weeklySolo.weekStart)}) : ${preview.weeklySolo.dailyCount} Daily · ${preview.weeklySolo.weeklyCount} Weekly Solo</li>`
    : preview.soloChampionshipsCount
      ? `<li>Championnats Solo (Saison ${esc(preview.season || '?')}) : ${preview.soloChampionshipsCount} série(s) solo pour la page d’information</li>`
      : '';
  const warnings = (preview.warnings || []).map((w: Row) => `<li>${esc(w)}</li>`).join('');
  return `<div class="discord-diagnostic"><p><strong>Aperçu détecté :</strong> ${esc(detectedLabels[preview.detected] || preview.detected)}</p>
    <ul class="members-help">${teamRows}${soloLine}${!teamRows && !soloLine ? '<li>Aucune course détectée.</li>' : ''}</ul>
    ${warnings ? `<p class="members-help"><strong>Remarques :</strong></p><ul class="members-help">${warnings}</ul>` : ''}
  </div>`;
}

function sourceDetail(name: string, src: Row) {
  const parts = [states[src.status] || 'Copie disponible', when(src.savedAt)];
  if (name === 'discord' && typeof src.scanned === 'number') parts.push(`${src.matched ?? 0} planning(s) sur ${src.scanned} message(s)`);
  if (name === 'season' && (src.season || src.teamCount || src.soloCount)) {
    const label = [
      src.season ? `Saison ${src.season}` : '',
      `${src.teamCount ?? 0} endurance(s) équipe`,
      `${src.soloCount ?? 0} championnat(s) solo`
    ]
      .filter(Boolean)
      .join(' · ');
    parts.push(label);
  }
  if (src.error) parts.push(src.error);
  return parts.join(' · ');
}

function render(result: any, pasteText = '', preview: Row | null = null) {
  const sourceStates: Row = {};
  for (const run of [...(result.history || [])].reverse()) Object.assign(sourceStates, run.summary?.sources || {});
  for (const entry of result.sources || []) sourceStates[entry.name] ||= {savedAt: entry.saved_at};
  const sources = Object.entries(sourceStates)
    .map(([name, src]) => `<li><strong>${esc(sourceLabels[name] || name)}</strong> · ${esc(sourceDetail(name, src))}</li>`)
    .join('');
  const teamEvents = (result.upcomingTeamEvents || [])
    .map(
      (ev: Row) =>
        `<li><a href="/lmu/#event=${encodeURIComponent(ev.id)}"><strong>${esc(ev.name)}</strong></a> · ${esc(ev.event_type === 'special' ? 'Special Event' : 'Championnat LMU')} · ${ev.duration_minutes} min${ev.schedule_pending ? ' · horaires à préciser' : ''}</li>`
    )
    .join('');
  const soloWeeks = (result.weeklySoloWeeks || [])
    .map((w: Row) => {
      const counts = [];
      if (w.dailyCount) counts.push(`${w.dailyCount} Daily`);
      if (w.weeklyCount) counts.push(`${w.weeklyCount} Weekly`);
      if (w.championshipsCount) counts.push(`${w.championshipsCount} Championnat(s) Solo`);
      const summary = counts.length ? ` · ${counts.join(' · ')}` : '';
      return `<li>Semaine du <strong>${esc(w.week_start)}</strong>${esc(summary)} · mis à jour le ${esc(when(w.updated_at))}</li>`;
    })
    .join('');
  const history = (result.history || [])
    .map(
      (run: Row) =>
        `<li>${esc(when(run.started_at))} · ${run.mode === 'paste' ? 'Copier-coller' : run.mode === 'auto' ? 'Synchro automatique' : 'Synchro sources'} · ${esc(states[run.status] || run.status)} · ${run.summary.created ?? 0} ajout(s) · ${run.summary.updated ?? 0} mise(s) à jour${run.summary.merged ? ` · ${run.summary.merged} fusion(s)` : ''} · ${run.summary.weeklyWeeks ?? 0} semaine(s) solo${run.summary.errors?.length ? `<small> · ${esc(run.summary.errors.join(' · '))}</small>` : ''}</li>`
    )
    .join('');

  return `<form class="settings-appearance" data-lmu-config-form>
      <label class="form-label">Salon Discord suivi (ID numérique du salon qui reçoit les annonces officielles LMU)
        <input name="discordChannelId" value="${esc(result.config?.discordChannelId || '')}" placeholder="Ex. 1329485710293847561" maxlength="25" inputmode="numeric">
      </label>
      <label class="form-label">Forum officiel Championnats <small>(facultatif · le lien du forum détecte automatiquement la dernière saison)</small>
        <input name="seasonForumUrl" type="url" value="${esc(result.config?.seasonForumUrl || '')}" placeholder="https://community.lemansultimate.com/index.php?forums/online-discussion.8/" maxlength="260">
      </label>
      <div class="setup-actions">
        <button type="submit" class="secondary-button">Enregistrer les sources</button>
      </div>
    </form>
    <h3>Sources vérifiées</h3>
    <ul class="members-help">${sources || '<li>Aucune synchronisation effectuée pour l’instant.</li>'}</ul>
    <h3>Endurances équipe à venir (${(result.upcomingTeamEvents || []).length})</h3>
    <ul class="members-help">${teamEvents || '<li>Aucune endurance équipe LMU synchronisée.</li>'}</ul>
    <h3>Courses de la semaine Solo (${(result.weeklySoloWeeks || []).length})</h3>
    <ul class="members-help">${soloWeeks || '<li>Aucune semaine solo enregistrée.</li>'}</ul>
    ${result.soloAvailable ? '<p class="members-help"><a href="/lmu/#courses-solo">Ouvrir la page Courses de la semaine Solo →</a></p>' : '<p class="members-help">Enregistrées pour la future page Courses Solo, pas encore ouverte.</p>'}
    <details class="discord-diagnostic" ${pasteText ? 'open' : ''}><summary>Importer manuellement par copier-coller (secours Discord / Forum)</summary>
      <p class="members-help">Colle ici un message du salon Discord officiel LMU, le texte du fil Championnats (forum officiel) ou le calendrier Special Events de lemansultimate.com.</p>
      <textarea data-lmu-paste rows="5" maxlength="60000" placeholder="Daily Race Schedule from: 15th December 2026...">${esc(pasteText)}</textarea>
      <div class="setup-actions">
        <button type="button" class="secondary-button" data-lmu-control="preview">Analyser (aperçu)</button>
        <button type="button" class="primary-button" data-lmu-control="import-paste">Confirmer l’import</button>
      </div>
      <div data-lmu-preview>${renderPreview(preview)}</div>
    </details>
    <h3>Signalements (${(result.conflicts || []).length})</h3>
    ${(result.conflicts || []).map(conflictMarkup).join('') || '<p class="members-help">Aucun signalement ouvert.</p>'}
    <details class="discord-diagnostic"><summary>Historique récent</summary><ul class="members-help">${history || '<li>Aucune tentative enregistrée.</li>'}</ul></details>`;
}

export function installLmuSupervision(app: HTMLElement, api: Api) {
  let lastPaste = '';
  let lastPreview: Row | null = null;

  async function refresh(panel: HTMLElement, action: string, button?: HTMLButtonElement) {
    if (action === 'later') {
      button!.closest('details').open = false;
      return;
    }
    if (panel.dataset.busy) return;
    panel.dataset.busy = 'true';
    const status = panel.querySelector('[data-lmu-status]');
    const pasteField = panel.querySelector('[data-lmu-paste]');
    if (pasteField) lastPaste = pasteField.value;
    status.textContent =
      action === 'sync'
        ? 'Synchronisation LMU en cours…'
        : action === 'preview'
          ? 'Analyse du texte…'
          : action === 'import-paste'
            ? 'Importation en cours…'
            : 'Chargement…';
    let outcome = '';
    try {
      if (action === 'sync') {
        const form = panel.querySelector('[data-lmu-config-form]');
        if (form) {
          const data = new FormData(form);
          await api(configEndpoint, 'PUT', {
            discordChannelId: String(data.get('discordChannelId') || '').trim(),
            seasonForumUrl: String(data.get('seasonForumUrl') || '').trim()
          });
        }
        const res = await api(endpoint, 'POST', {});
        const base = `${res.created ?? 0} ajout, ${res.updated ?? 0} mise à jour, ${res.merged ?? 0} fusion, ${res.weeklyWeeks ?? 0} semaine(s) solo`;
        outcome = res.errors?.length
          ? `Synchronisation partielle (${base}) — ${res.errors.join(' · ')}`
          : `Synchronisation terminée (${base}).`;
      }
      if (action === 'preview' || action === 'import-paste') {
        const text = String(lastPaste || '').trim();
        if (!text) throw new Error('Colle d’abord le texte officiel à analyser.');
        const res = await api(endpoint, 'POST', {paste: text, preview: action === 'preview'});
        if (action === 'preview') {
          lastPreview = res;
          const box = panel.querySelector('[data-lmu-preview]');
          if (box) box.innerHTML = renderPreview(lastPreview);
          status.textContent = res.detected === 'unknown' ? 'Format non reconnu.' : 'Aperçu prêt. Vérifie puis confirme l’import.';
          return;
        }
        lastPreview = null;
        lastPaste = '';
        outcome = `Import terminé (${res.created ?? 0} ajout, ${res.updated ?? 0} mise à jour, ${res.merged ?? 0} fusion, ${res.weeklyWeeks ?? 0} semaine(s) solo).`;
      }
      if (action === 'resolve') {
        await api(endpoint, 'PATCH', {
          key: button!.dataset.key,
          revision: Number(button!.dataset.revision),
          action: button!.dataset.decision
        });
        outcome =
          button!.dataset.decision === 'apply'
            ? button!.dataset.key!.startsWith('community:')
              ? 'Course fusionnée avec l’officielle.'
              : 'Valeurs officielles appliquées.'
            : 'Signalement clos.';
      }
    } catch (error) {
      outcome = error.message;
    } finally {
      if (action !== 'preview') {
        try {
          panel.querySelector('[data-lmu-body]').innerHTML = render(await api(endpoint), lastPaste, lastPreview);
          panel.dataset.loaded = 'true';
          status.textContent = outcome;
        } catch (error) {
          status.textContent = outcome || error.message;
        }
      }
      delete panel.dataset.busy;
    }
  }

  app.addEventListener(
    'toggle',
    (event: any) => {
      const panel = event.target;
      if (panel.matches?.('[data-lmu-supervision]') && panel.open && !panel.dataset.loaded) refresh(panel, 'load');
    },
    true
  );

  app.addEventListener('click', (event: any) => {
    const button = event.target.closest('[data-lmu-control]');
    if (button) refresh(button.closest('[data-lmu-supervision]'), button.dataset.lmuControl, button);
  });

  app.addEventListener('submit', async (event: any) => {
    const form = event.target;
    if (!form.matches?.('[data-lmu-config-form]')) return;
    event.preventDefault();
    const panel = form.closest('[data-lmu-supervision]');
    if (!panel || panel.dataset.busy) return;
    panel.dataset.busy = 'true';
    const status = panel.querySelector('[data-lmu-status]');
    status.textContent = 'Enregistrement des sources…';
    try {
      const data = new FormData(form);
      await api(configEndpoint, 'PUT', {
        discordChannelId: String(data.get('discordChannelId') || '').trim(),
        seasonForumUrl: String(data.get('seasonForumUrl') || '').trim()
      });
      panel.querySelector('[data-lmu-body]').innerHTML = render(await api(endpoint), lastPaste, lastPreview);
      status.textContent = 'Sources enregistrées.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      delete panel.dataset.busy;
    }
  });
}
