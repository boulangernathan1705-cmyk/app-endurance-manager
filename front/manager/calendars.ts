// « Calendriers »: LMU and iRacing side by side, with the same drawing: last check, next races, sources.
import type {Row} from '../types.ts';
import {dayMonthShort, timeAt} from '../dates.ts';
import {api, closeSheet, esc, openSheet, plural, say, sheetError, sheetHead, stamp} from '../space-ui.ts';
import {state} from './state.ts';

const SOURCES: Record<string, string> = {
  news: 'Site LMU',
  'news-api': 'Site LMU',
  'news-html': 'Site LMU',
  specialCalendar: 'Special Events',
  'special-calendar': 'Special Events',
  season: 'Championnats',
  'season-championships': 'Championnats',
  'season-forum': 'Forum LMU',
  'season-thread': 'Forum LMU',
  discord: 'Salon Discord LMU',
  manifest: 'Saisons iRacing',
  articles: 'Articles iRacing'
};
const sourceName = (name: string) => SOURCES[name] || name.replace(/^season:/, 'Saison ');
const RUNS: Record<string, string> = {ok: 'réussie', partial: 'en partie', failed: 'échec'};
const startsOf = (race: Row): number[] => {
  try {
    const list = typeof race.departures === 'string' ? JSON.parse(race.departures) : race.departures;
    return (list || []).filter((item: Row) => item.startsAt && !item.tbd).map((item: Row) => Number(item.startsAt));
  } catch {
    return [];
  }
};
// The state of each source, from the oldest run to the newest.
function sources(result: Row) {
  const found: Record<string, Row> = {};
  for (const run of [...(result.history || [])].reverse()) Object.assign(found, run.summary?.sources || {});
  for (const entry of result.sources || []) found[entry.name] ||= {};
  const shown = new Map<string, Row>();
  for (const [name, source] of Object.entries(found)) {
    const label = sourceName(name),
      failed = ['stale', 'unavailable'].includes(source.status);
    if (!shown.has(label) || failed) shown.set(label, {failed, error: source.error, off: source.status === 'unconfigured'});
  }
  return [...shown].filter(([, source]) => !source.off);
}

function calendar(game: string, name: string, result: Row | null, rhythm: string, races: Row[], actions = '', more = '') {
  if (!result)
    return `<li class="sp-card" data-sim="${game}"><div class="sp-card-title"><strong>${name}</strong></div><small>Le suivi ne répond pas.</small></li>`;
  const last = result.history?.[0];
  const rows = races
    .slice(0, 6)
    .map(race => {
      const conflict = result.conflicts.find((item: Row) => item.event_id === race.id),
        starts = startsOf(race),
        body = `<small>${esc(dayMonthShort(starts[0] || race.last_start))}</small><strong>${esc(race.name)}</strong><em class="${conflict || !starts.length || race.schedule_pending ? 'sp-warn' : ''}">${conflict ? 'À comparer' : race.schedule_pending || !starts.length ? 'Horaire attendu' : starts.length > 3 ? plural(starts.length, 'départ') : esc(starts.map(timeAt).join(', '))}</em>`;
      return conflict
        ? `<li><button type="button" class="sp-race" data-compare="${game}" data-key="${esc(conflict.source_key)}">${body}</button></li>`
        : `<li><a class="sp-race" href="/${game}/#event=${encodeURIComponent(race.id)}">${body}</a></li>`;
    })
    .join('');
  const list = sources(result)
    .map(([label, source]) => `<li class="${source.failed ? 'is-late' : ''}">${esc(label)}${source.failed ? ' : pas de réponse' : ''}</li>`)
    .join('');
  return `<li class="sp-card" data-sim="${game}"><div class="sp-card-title"><strong>${name}</strong></div>
    <small>${last ? `Vérifié ${esc(stamp(last.started_at))}${last.status === 'ok' ? '' : `, ${esc(RUNS[last.status] || last.status)}`}.` : 'Pas encore vérifié.'} ${rhythm}</small>
    <ul class="sp-races">${rows || '<li class="sp-muted">Aucune course à venir.</li>'}</ul>${more}
    ${list ? `<ul class="sp-sources" aria-label="Sources">${list}</ul>` : ''}
    <div class="sp-actions is-left"><button type="button" class="sp-button" data-sync="${game}">Vérifier maintenant</button>${actions}<button type="button" class="sp-button is-quiet" data-history="${game}">Historique</button></div></li>`;
}

// Announced by iRacing without its duration or its classes: the site adds the race once they are published.
function announced(races: Row[] = []) {
  return races.length
    ? `<details class="sp-details"><summary>${plural(races.length, 'course annoncée, pas encore complète', 'courses annoncées, pas encore complètes')}</summary>
      <p class="sp-muted">Le site les ajoute dès qu’iRacing publie le reste.</p><ul class="sp-races">${races.map(race => `<li class="sp-race"><small>${race.dateStart ? esc(dayMonthShort(Date.parse(race.dateStart))) : ''}</small><strong>${esc(race.name)}</strong></li>`).join('')}</ul></details>`
    : '';
}

export function calendarsMarkup() {
  return `<ul class="sp-grid is-two">${calendar('lmu', 'LMU', state.lmu, 'Automatique mardi et jeudi à 20h.', state.lmu?.upcomingTeamEvents || [], '<button type="button" class="sp-button" data-paste>Coller une annonce</button><button type="button" class="sp-button is-quiet" data-lmu-sources>Sources</button>')}
    ${calendar('iracing', 'iRacing', state.iracing, 'Automatique, plusieurs fois par jour.', state.iracing?.upcoming || [], '', announced(state.iracing?.announced))}</ul>`;
}

export async function syncCalendar(game: string, button: HTMLButtonElement, done: () => Promise<void>) {
  button.disabled = true;
  button.textContent = 'Vérification…';
  try {
    const result = await api(`/api/platform/${game}`, 'POST');
    const changes = [
      result.created && plural(result.created, 'course ajoutée', 'courses ajoutées'),
      result.updated && plural(result.updated, 'course mise à jour', 'courses mises à jour')
    ].filter(Boolean);
    say(
      result.disabled
        ? 'La vérification est coupée sur ce site.'
        : `${result.errors?.length ? 'Vérifié en partie' : 'Vérifié'} : ${changes.join(', ') || 'rien de nouveau'}.`
    );
    await done();
  } catch (error: any) {
    say(error.message);
    button.disabled = false;
    button.textContent = 'Vérifier maintenant';
  }
}

const MODES: Record<string, string> = {paste: 'annonce collée', auto: 'automatique', calendar: 'calendrier', special: 'Special Events'};
export function openHistory(game: string) {
  const runs: Row[] = (game === 'lmu' ? state.lmu : state.iracing)?.history || [];
  const rows = runs
    .map(run => {
      const changes = [run.summary.created && `${run.summary.created} en plus`, run.summary.updated && `${run.summary.updated} à jour`]
        .filter(Boolean)
        .join(', ');
      return `<li><span>${esc(stamp(run.started_at))}<small>${esc([MODES[run.mode], changes || 'rien de nouveau', ...(run.summary.errors || [])].filter(Boolean).join(' · '))}</small></span><small class="${run.status === 'ok' ? 'sp-ok' : 'sp-warn'}">${esc(RUNS[run.status] || run.status)}</small></li>`;
    })
    .join('');
  openSheet(
    `${sheetHead(`Historique ${game === 'lmu' ? 'LMU' : 'iRacing'}`)}<ul class="sp-rows">${rows || '<li>Aucune vérification enregistrée.</li>'}</ul>`
  );
}

/* ---------- LMU: an announcement pasted by hand, and the addresses read ---------- */
function pastePreview(preview: Row) {
  const races = (preview.teamEvents || []).map(
    (item: Row) =>
      `<li><span>${esc(item.name)}<small>${item.schedulePending ? 'horaire attendu' : esc(plural(item.departuresCount, 'départ'))}</small></span></li>`
  );
  if (preview.weeklySolo) races.push(`<li><span>Programme Solo<small>semaine du ${esc(preview.weeklySolo.weekStart)}</small></span></li>`);
  else if (preview.soloChampionshipsCount)
    races.push(`<li><span>Championnats Solo<small>${esc(plural(preview.soloChampionshipsCount, 'série'))}</small></span></li>`);
  return `${races.length ? `<ul class="sp-rows">${races.join('')}</ul>` : '<p class="sp-warn">Aucune course reconnue dans ce texte.</p>'}${(preview.warnings || []).map((text: string) => `<p class="sp-muted">${esc(text)}</p>`).join('')}`;
}
export function openPaste(done: () => Promise<void>) {
  const sheet = openSheet(`${sheetHead('Coller une annonce', 'Message Discord, forum ou calendrier de LMU')}
    <form class="sp-form"><label><span>Annonce</span><textarea name="paste" rows="7" maxlength="60000" required></textarea></label><div data-preview></div>
    <p class="sp-status" role="status" data-sheet-status></p><div class="sp-actions"><button class="sp-button is-primary">Voir les courses</button></div></form>`);
  const form = sheet.querySelector('form'),
    button = form.querySelector('.is-primary');
  let ready = false;
  form.elements.paste.addEventListener('input', () => {
    ready = false;
    button.textContent = 'Voir les courses';
  });
  form.addEventListener('submit', async (event: SubmitEvent) => {
    event.preventDefault();
    button.disabled = true;
    sheetError('');
    try {
      const result = await api('/api/platform/lmu', 'POST', {paste: form.elements.paste.value.trim(), preview: !ready});
      if (ready) {
        closeSheet();
        say(`Annonce ajoutée : ${plural(result.created || 0, 'nouvelle course', 'nouvelles courses')}, ${result.updated || 0} à jour.`);
        return void (await done());
      }
      form.querySelector('[data-preview]').innerHTML = pastePreview(result);
      ready = Boolean(result.teamEvents?.length || result.weeklySolo || result.soloChampionshipsCount);
      if (ready) button.textContent = 'Ajouter au calendrier';
    } catch (error: any) {
      sheetError(error.message);
    } finally {
      button.disabled = false;
    }
  });
}
export function openSources(done: () => Promise<void>) {
  const config = state.lmu?.config || {};
  const sheet = openSheet(`${sheetHead('Sources LMU', 'Ce que le site lit en plus de lemansultimate.com')}
    <form class="sp-form"><label><span>Salon Discord suivi (ID)</span><input name="discordChannelId" value="${esc(config.discordChannelId)}" maxlength="25" inputmode="numeric"></label>
    <label><span>Forum des championnats</span><input name="seasonForumUrl" type="url" value="${esc(config.seasonForumUrl)}" maxlength="260"></label>
    <p class="sp-status" role="status" data-sheet-status></p><div class="sp-actions"><button class="sp-button is-primary">Enregistrer</button></div></form>`);
  const form = sheet.querySelector('form');
  form.addEventListener('submit', async (event: SubmitEvent) => {
    event.preventDefault();
    try {
      await api('/api/platform/lmu/config', 'PUT', {
        discordChannelId: form.elements.discordChannelId.value.trim(),
        seasonForumUrl: form.elements.seasonForumUrl.value.trim()
      });
      closeSheet();
      say('Sources enregistrées.');
      await done();
    } catch (error: any) {
      sheetError(error.message);
    }
  });
}
