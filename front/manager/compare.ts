// « Comparer »: what a race says on the site next to what the official calendar says, and one choice.
import type {Row} from '../types.ts';
import {dayMonthLong, dayMonthShort, timeAt} from '../dates.ts';
import {api, closeSheet, esc, openSheet, plural, say, sheetError, sheetHead} from '../space-ui.ts';
import {state} from './state.ts';

const FIELDS: Record<string, string> = {
  name: 'Nom',
  circuit: 'Circuit',
  layout: 'Tracé',
  duration: 'Durée',
  durationMinutes: 'Durée',
  categories: 'Catégories',
  cars: 'Voitures',
  starts: 'Départs',
  rounds: 'Manches',
  status: 'Statut',
  driverChangeRequired: 'Changement de pilote',
  series: 'Série',
  entries: 'Inscriptions'
};
// Reports without a field to compare: what they mean, in one sentence.
const REASONS: Record<string, string> = {
  manual: 'La course a été corrigée à la main sur le site.',
  lookalike: 'Une course existante lui ressemble.',
  missing: 'Le calendrier officiel ne l’annonce plus.',
  absent: 'Le calendrier officiel ne l’annonce plus.',
  cancelled: 'La course est annulée officiellement.',
  postponed: 'La course est reportée officiellement.',
  partial: 'L’annonce officielle est incomplète.',
  circuit: 'Le site ne connaît pas encore ce circuit.',
  configuration: 'Le site ne connaît pas encore ce tracé.',
  unverified: 'La durée officielle reste à confirmer.',
  duration: 'La durée officielle reste à confirmer.',
  capacity: 'Il y a plus de départs que le site n’en accepte.',
  catalogue: 'Des voitures ne sont pas au catalogue du site.',
  series: 'La série reste à vérifier.',
  categories: 'Les catégories restent à vérifier.',
  invalid: 'L’annonce officielle ne se lit pas bien.',
  starts: 'Les départs restent à vérifier.',
  'official-article': 'Une annonce officielle parle d’une course que le site n’a pas.'
};
const CHANGES: Record<string, string> = {
  starts: 'le départ officiel a changé',
  durationMinutes: 'la durée officielle a changé',
  duration: 'la durée officielle a changé',
  circuit: 'le circuit officiel a changé',
  categories: 'les catégories officielles ont changé',
  cars: 'les voitures officielles ont changé',
  name: 'le nom officiel a changé'
};
// « 6h de Watkins Glen : le départ officiel a changé ».
export function conflictTitle(item: Row) {
  const {fields = [], reason = ''} = item.reason || {};
  if (reason === 'community') return `${item.name} ressemble à une course officielle`;
  if (['missing', 'absent'].includes(reason)) return `${item.name} : plus annoncée officiellement`;
  if (reason === 'duration' && !item.eventId) return `${item.name} n’est pas au calendrier : durée inconnue`;
  if (reason === 'cancelled') return `${item.name} : annulée officiellement`;
  if (reason === 'postponed') return `${item.name} : reportée officiellement`;
  return `${item.name} : ${fields.length === 1 && CHANGES[fields[0]] ? CHANGES[fields[0]] : 'à comparer avec l’officiel'}`;
}

const hours = (minutes: number) =>
  minutes % 60 ? `${minutes >= 60 ? `${Math.floor(minutes / 60)} h ` : ''}${minutes % 60} min` : `${minutes / 60} h`;
// Starts of one day: "27 déc. · 15h, 21h".
function startsLabel(starts: number[]) {
  const days = new Map<string, string[]>();
  for (const start of starts) days.set(dayMonthShort(start), [...(days.get(dayMonthShort(start)) || []), timeAt(start)]);
  return [...days].map(([day, times]) => `${day} · ${times.join(', ')}`).join('\n') || 'Aucun';
}
function shown(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'starts' && Array.isArray(value)) return startsLabel(value);
  if (field === 'durationMinutes' && typeof value === 'number') return hours(value);
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (Array.isArray(value))
    return value.map(item => (item && typeof item === 'object' ? item.name || JSON.stringify(item) : item)).join(', ');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

// The two buttons say the result: « Garder 19h » and « Passer à 20h » when only one start differs.
function choices(entries: Row[]) {
  const [entry] = entries;
  if (entries.length === 1 && entry.field === 'starts') {
    const [before] = entry.local || entry.previous || [],
      [after] = entry.incoming || [];
    if ((entry.local || entry.previous)?.length === 1 && entry.incoming?.length === 1) {
      const label = (start: number) =>
        dayMonthLong(before) === dayMonthLong(after) ? timeAt(start) : `${dayMonthShort(start)} ${timeAt(start)}`;
      return {keep: `Garder ${label(before)}`, apply: `Passer à ${label(after)}`};
    }
  }
  return {keep: 'Garder le site', apply: 'Prendre l’officiel'};
}

export function openCompare(game: string, key: string, done: () => Promise<void>) {
  const list: Row[] = (game === 'lmu' ? state.lmu : state.iracing)?.conflicts || [],
    item = list.find(row => row.source_key === key);
  if (!item) return say('Ce point est déjà réglé.');
  const {details} = item,
    community = details.reason === 'community',
    fields: Row[] = (details.fields || []).filter((entry: Row) => entry.field),
    // Only what is confirmed: iRacing also reports what it has not finished publishing.
    decided = fields.filter(entry => ['manual', 'occupied', 'lookalike'].includes(entry.reason)),
    entries = decided.length ? decided : fields,
    source = game === 'lmu' ? 'LMU' : 'iRacing',
    entered = [item.registrations && plural(item.registrations, 'inscrit'), item.crews && plural(item.crews, 'équipage')].filter(Boolean),
    label = community ? {keep: 'Garder séparée', apply: 'Fusionner'} : choices(entries);
  const reason = community
    ? details.blocked || `Elle ressemble à l’officielle « ${details.officialName} ».`
    : REASONS[details.reason] || (entries.length ? '' : 'À vérifier.');
  const rows = entries
    .map(
      entry =>
        `<tr><th scope="row">${esc(FIELDS[entry.field] || entry.field)}</th><td>${esc(shown(entry.field, entry.local ?? entry.previous))}</td><td class="is-changed">${esc(shown(entry.field, entry.incoming))}</td></tr>`
    )
    .join('');
  // The site prepares the correction and keeps the pilots (server/official-starts.ts): the manager only confirms.
  const after = item.canApply
    ? entered.length
      ? entries.some(entry => entry.field === 'starts')
        ? 'Les inscrits et les équipages passent sur le départ officiel le plus proche.'
        : 'Les inscrits et les équipages restent.'
      : ''
    : '';
  const sheet = openSheet(`${sheetHead(item.name, [source, ...entered].join(' · '))}
    ${reason ? `<p>${esc(reason)}</p>` : ''}
    ${rows ? `<table class="sp-table"><thead><tr><td></td><th scope="col">Sur le site</th><th scope="col">Officiel</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
    ${after ? `<p class="sp-muted">${esc(after)}</p>` : ''}
    <p class="sp-status" role="status" data-sheet-status></p>
    <div class="sp-actions">${item.event_id ? `<a class="sp-button" href="/${game}/#event=${encodeURIComponent(item.event_id)}">Ouvrir la course</a>` : ''}
      <button type="button" class="sp-button" data-decision="keep">${esc(item.canApply || community ? label.keep : 'C’est vu')}</button>
      ${item.canApply ? `<button type="button" class="sp-button is-primary" data-decision="apply">${esc(label.apply)}</button>` : ''}</div>`);
  for (const button of sheet.querySelectorAll('[data-decision]'))
    button.addEventListener('click', async () => {
      const action = button.dataset.decision;
      for (const other of sheet.querySelectorAll('[data-decision]')) other.disabled = true;
      try {
        await api(`/api/platform/${game}`, 'PATCH', {key, revision: Number(item.updated_at), action});
        closeSheet();
        say(
          action === 'keep'
            ? item.canApply || community
              ? 'C’est noté : la course ne change pas.'
              : 'C’est noté.'
            : community
              ? 'Course fusionnée avec l’officielle.'
              : 'Course mise à jour.'
        );
        await done();
      } catch (error: any) {
        sheetError(error.message);
        for (const other of sheet.querySelectorAll('[data-decision]')) other.disabled = false;
      }
    });
}
