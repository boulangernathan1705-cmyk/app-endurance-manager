// « Discord »: the server on the left, what is chosen on the right (from the bottom on a phone). A change is only a draft:
// the bar says what the bot will do (server/discord-plan.ts), and nothing leaves before « Enregistrer ».
import type {Row} from '../types.ts';
import {api, closeSheet, esc, openSheet, plural, say, sheetError, sheetHead} from '../space-ui.ts';
import {state, type Refresh} from './state.ts';
import {TASKS, guessAnswers, hasEvents, isOn, isPrivate, layoutOf, savedAnswers, showsEvents, type Task} from './discord-answers.ts';
import {serverMarkup} from './discord-server.ts';
import {messageMarkup, panelMarkup} from './discord-panels.ts';

let draft: Row | null = null, // null: as saved
  places: Row[] | null = null, // the channels of the server
  placesError = '',
  found: Row | null = null, // what the bot has made (server/discord-diagnostic.ts)
  previews: Row[] = [],
  chosen: Task = 'fils',
  plan: {summary: string; details: string[]; warning: string} | null = null,
  planError = '',
  asked = 0,
  timer: ReturnType<typeof setTimeout> | undefined;
let page: HTMLElement | null = null;
const phone = matchMedia('(max-width: 760px)');

const config = (): Row => state.setup.botRecap || {};
const enabled = () => config().enabled === true;
const leaving = () => !enabled() && Boolean(config().leftovers);
const answers = () => draft || savedAnswers();
const sent = (value: Row) => JSON.stringify(layoutOf(value, places));
const changed = () => draft !== null && sent(draft) !== sent(savedAnswers());
const waiting = () => changed() || (!enabled() && !leaving());

/* ---------- What each thing says ---------- */
const problemsOf = (task: Task): Row[] =>
  ((task === 'fils' ? found?.threads : task === 'voc' ? found?.crews : null) || []).filter((item: Row) => item.state === 'missing');
function taskState(task: Task): [string, string] {
  const now = answers(),
    saved = savedAnswers();
  const [a, b] = [layoutOf(now, places), layoutOf(saved, places)];
  if (enabled() && TASKS[task].keys.some(key => JSON.stringify(a[key]) !== JSON.stringify(b[key]))) return ['Modifié', 'accent'];
  if (!isOn(task, now)) return ['Éteint', 'muted'];
  if (!enabled()) return ['Prévu', 'muted'];
  const crews = state.settings.crews || {};
  if (task === 'voc' && (crews.botReady === false || crews.lastError)) return ['À régler', 'warn'];
  if (problemsOf(task).length) return [`${plural(problemsOf(task).length, 'introuvable')}`, 'warn'];
  const list: Row[] = (task === 'fils' ? found?.threads : task === 'voc' ? found?.crews : null) || [],
    open = list.filter(item => item.state === 'ok').length;
  if (open) return [`✓ ${plural(open, 'ouvert')}`, 'ok'];
  if (list.length) return [`${list.length} en attente`, 'muted'];
  if (task === 'aff' && found?.announcement?.posted) return ['✓ Publiée ce matin', 'ok'];
  return ['✓ En place', 'ok'];
}
const notes = () =>
  problemsOf(chosen).length
    ? `<div class="sp-note"><span>Supprimé sur Discord : ${esc(
        problemsOf(chosen)
          .map(item => item.name)
          .join(', ')
      )}.</span><button type="button" class="sp-button" data-discord-repair>Refaire</button></div>`
    : '';

/* ---------- Drawing ---------- */
export function discordMarkup() {
  const {setup} = state,
    links = [
      [setup.recapBotInviteUrl, 'Lui redonner ses droits'],
      [setup.recapBotAdminInviteUrl, 'Le rendre administrateur']
    ].filter(([url]) => url);
  return `${enabled() ? '' : `<p class="sp-lead">${leaving() ? 'Le bot finit de retirer ce qu’il avait créé.' : 'Voilà ce que le bot ferait sur ton serveur. Rien n’est publié avant « Activer ».'}</p>`}
    <div class="sp-discord-page"><section class="sp-server"><div class="sp-server-head"><strong translate="no">${esc(setup.guild?.name || 'Ton serveur')}</strong><button type="button" class="sp-button is-quiet" data-discord-reload>Relire mes salons</button></div><div data-discord-server></div></section>
      <dialog class="sp-panel" data-discord-panel aria-label="Réglage"></dialog></div>
    <div class="sp-save" data-discord-save hidden><div><strong data-save-title></strong><p data-save-text role="status"></p><p class="sp-warn" data-save-warning></p><details data-save-more><summary>Détail</summary><ul></ul></details></div><button type="button" class="sp-button" data-discord-cancel>Annuler</button><button type="button" class="sp-button is-primary" data-discord-submit>Enregistrer</button></div>
    <div class="sp-discord-foot">${links.length ? `<details><summary>Le bot ne voit pas un salon privé ?</summary><p class="sp-muted">Ajoute « Endurance Manager » dans les permissions de la catégorie : les autres accès ne changent pas. Ou touche un lien.</p><div class="sp-actions is-left">${links.map(([url, label]) => `<a class="sp-button" href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`).join('')}</div></details>` : ''}${enabled() || leaving() ? '<button type="button" class="sp-button is-quiet" data-discord-remove>Tout retirer de Discord</button>' : ''}</div>`;
}
const part = (name: string) => (page?.querySelector(`[data-discord-${name}]`) || null) as HTMLElement | null;
function drawServer() {
  const box = part('server');
  if (!box) return;
  box.innerHTML = placesError
    ? `<p class="sp-status">Tes salons n’ont pas pu être lus : ${esc(placesError)}</p>${serverMarkup(answers(), [], found, chosen, taskState)}`
    : places
      ? serverMarkup(answers(), places, found, phone.matches ? '' : chosen, taskState)
      : '<p class="sp-muted">Lecture de tes salons…</p>';
}
function drawPanel() {
  const panel = part('panel') as HTMLDialogElement | null;
  if (!panel) return;
  if (!hasEvents() && chosen === 'cal') chosen = 'fils';
  const active = panel.contains(document.activeElement) ? (document.activeElement as HTMLInputElement) : null,
    back = active?.name ? `[name="${active.name}"]${active.type === 'radio' ? `[value="${active.value}"]` : ''}` : '';
  panel.innerHTML = panelMarkup(
    chosen,
    answers(),
    places,
    messageMarkup(chosen, previews, state.settings.community?.botAvatarUrl),
    notes()
  );
  if (back) (panel.querySelector(back) as HTMLElement | null)?.focus({preventScroll: true});
  // Beside the server on a computer; a window from the bottom on a phone, only when asked for.
  if (!phone.matches && !panel.open) panel.setAttribute('open', '');
}
function drawBar() {
  const bar = part('save');
  if (!bar) return;
  bar.hidden = !waiting() || (!enabled() && !places);
  const set = (name: string, text: string) => {
    bar.querySelector(`[data-save-${name}]`)!.textContent = text;
  };
  const cancel = bar.querySelector('[data-discord-cancel]') as HTMLButtonElement,
    submit = bar.querySelector('[data-discord-submit]') as HTMLButtonElement;
  set('title', planError ? 'Pas possible comme ça' : enabled() ? 'Pas encore enregistré' : 'Prêt à activer');
  set('text', planError || plan?.summary || 'Le bot regarde ce que ça change…');
  set('warning', planError ? '' : plan?.warning || '');
  bar.classList.toggle('is-problem', Boolean(planError));
  const more = bar.querySelector('[data-save-more]') as HTMLElement;
  more.hidden = Boolean(planError) || !plan?.details.length;
  more.querySelector('ul')!.innerHTML = (plan?.details || []).map(line => `<li>${esc(line)}</li>`).join('');
  cancel.hidden = !changed();
  submit.textContent = planError ? 'Réessayer' : enabled() ? 'Enregistrer' : 'Activer';
  submit.disabled = !plan && !planError;
}
function draw() {
  drawServer();
  drawPanel();
  drawBar();
}

/* ---------- What the bot will do ---------- */
function askPlan(wait = 500) {
  clearTimeout(timer);
  plan = null;
  planError = '';
  const mine = ++asked;
  if (!waiting()) return drawBar();
  drawBar();
  timer = setTimeout(async () => {
    try {
      const result = await api('/api/community/discord/plan', 'POST', {layout: layoutOf(answers(), places)});
      if (mine === asked) plan = result;
    } catch (error: any) {
      if (mine === asked) planError = error.message;
    }
    if (mine === asked) drawBar();
  }, wait);
}
async function readPlaces() {
  try {
    const result = await api('/api/community/recap/destinations');
    places = result.destinations || [];
    placesError = '';
  } catch (error: any) {
    placesError = error.message;
  }
}
async function readBot() {
  // On Discord itself when it answers, else as the bot noted it.
  found = await api('/api/community/discord/diagnostic?live=1')
    .catch(() => api('/api/community/discord/diagnostic'))
    .catch(() => null);
}
async function readPreviews() {
  const result = await api('/api/community/recap/preview', 'POST', {layout: layoutOf(answers(), places)}).catch(() => null);
  previews = result?.previews || [];
}
// Called each time the space is drawn; the server is read once, then after each save.
let reading: Row | null = null;
export function mountDiscord(app: HTMLElement) {
  page = app.querySelector('[data-page="discord"]');
  if (!page) return;
  draw();
  if (reading === state.setup) return;
  reading = state.setup;
  void (async () => {
    await Promise.all([readPlaces(), readBot()]);
    draw();
    askPlan(0);
    await readPreviews();
    drawPanel();
  })();
}

/* ---------- Changes ---------- */
function answer(field: HTMLInputElement) {
  const next: Row = {...answers()};
  next.week = {...next.week};
  const {name, value} = field;
  if (name === 'split') next.split = value === 'apart';
  else if (name === 'copy' || name === 'pitCopy') next[name] = value === 'private';
  else if (field.type === 'checkbox') next[name] = field.checked;
  else if (name.startsWith('week-')) next.week[name.slice(5)] = value;
  else next[name] = value;
  // Below a private category: private too, unless said otherwise.
  if (name === 'under') next.copy = isPrivate(places || [], value);
  if (name === 'pitAt') next.pitCopy = isPrivate(places || [], value);
  // The calendar of the events stays shown, or not, from one way to the other.
  if (name === 'mode') {
    const shown = showsEvents(answers());
    next.showEvents = shown;
    next.events = shown ? next.events || 'same' : '';
  }
  // « Dans tes salons » without any yet: those with the right name.
  if (name === 'mode' && value === 'general' && !Object.values(next.week).some(Boolean)) {
    const guess = guessAnswers(places || [], next);
    if (guess.mode === 'general') Object.assign(next, {sims: guess.sims, split: guess.split, week: guess.week});
  }
  draft = next;
}
// The channels proposed to a new community (front/admin/welcome.ts).
export async function proposeDiscord() {
  await readPlaces();
  if (placesError) throw new Error(placesError);
  const guess = guessAnswers(places!, savedAnswers()),
    layout = layoutOf(guess, places);
  return {answers: guess, layout, places: places!, plan: await api('/api/community/discord/plan', 'POST', {layout})};
}
export const startFrom = (guess: Row) => {
  draft = guess;
};

async function save(button: HTMLButtonElement, refresh: Refresh) {
  if (planError) {
    button.disabled = true;
    await readPlaces();
    draw();
    return askPlan(0);
  }
  button.disabled = true;
  try {
    const result = await api('/api/community/discord', 'PUT', {layout: layoutOf(answers(), places)});
    draft = null;
    plan = null;
    await refresh();
    say(result.published ? 'Enregistré, le bot s’en occupe' : result.error || 'Enregistré, le bot réessaiera');
  } catch (error: any) {
    planError = error.message;
    drawBar();
  }
}
async function openRemove(refresh: Refresh) {
  const sheet = openSheet(`${sheetHead('Tout retirer de Discord', 'Tes réglages restent pour la prochaine fois')}
    <p data-remove-text>Le bot regarde ce qu’il a créé…</p><p class="sp-warn" data-remove-warning></p><p class="sp-status" data-sheet-status role="alert"></p>
    <div class="sp-actions"><button type="button" class="sp-button" data-sheet-close>Garder</button><button type="button" class="sp-button is-danger" data-remove-confirm disabled>Tout retirer</button></div>`);
  const confirm = sheet.querySelector('[data-remove-confirm]') as HTMLButtonElement;
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    try {
      const result = await api('/api/community/discord', 'DELETE', {});
      draft = null;
      closeSheet();
      await refresh();
      say(result.done ? 'Tout est retiré' : 'Le bot finit dans quelques minutes');
    } catch (error: any) {
      confirm.disabled = false;
      sheetError(error.message);
    }
  });
  try {
    const result = await api('/api/community/discord/plan', 'POST', {enabled: false});
    sheet.querySelector('[data-remove-text]')!.textContent = result.summary;
    sheet.querySelector('[data-remove-warning]')!.textContent = result.warning;
    confirm.disabled = false;
  } catch (error: any) {
    sheetError(error.message);
  }
}
async function tryPoster(button: HTMLButtonElement) {
  const panel = part('panel')!,
    status = panel.querySelector('[data-try-status]')!,
    channel = (panel.querySelector('[name="announcementTestChannel"]') as HTMLSelectElement).value;
  if (!channel) return void (status.textContent = 'Choisis d’abord un salon.');
  button.disabled = true;
  status.textContent = 'Envoi…';
  try {
    const result = await api('/api/community/discord/announcement-test', 'POST', {channel});
    status.textContent = result.poster ? '✓ Affiche envoyée.' : '✓ Envoyée en texte : l’image n’a pas pu être créée.';
  } catch (error: any) {
    status.textContent = error.message;
  }
  button.disabled = false;
}

export function installDiscordPage(app: HTMLElement, refresh: Refresh) {
  app.addEventListener('click', async (event: any) => {
    const target = event.target!,
      panel = part('panel') as HTMLDialogElement | null;
    // Beside the window (its backdrop), on a phone.
    if (panel && target === panel && phone.matches) return panel.close();
    const button = target.closest('button') as HTMLButtonElement | null;
    if (!button) return;
    const {dataset} = button;
    if (dataset.task) {
      chosen = dataset.task as Task;
      drawServer();
      drawPanel();
      if (phone.matches) panel?.showModal();
      else (app.querySelector(`[data-task="${chosen}"]`) as HTMLElement | null)?.focus({preventScroll: true});
    } else if ('discordClose' in dataset) panel?.close();
    else if ('discordCancel' in dataset) {
      draft = null;
      draw();
      askPlan(0);
    } else if ('discordSubmit' in dataset) await save(button, refresh);
    else if ('discordRemove' in dataset) await openRemove(refresh);
    else if ('discordTry' in dataset) await tryPoster(button);
    else if ('discordReload' in dataset) {
      button.disabled = true;
      await Promise.all([readPlaces(), readBot()]);
      button.disabled = false;
      draw();
      askPlan(0);
    } else if ('discordRepair' in dataset) {
      button.disabled = true;
      try {
        const result = await api('/api/community/recap/repair', 'POST', {});
        await refresh();
        say(result.queued ? 'Le bot est occupé, réessaie dans un instant' : 'Salons et messages refaits');
      } catch (error: any) {
        button.disabled = false;
        say(error.message);
      }
    }
  });
  const inPanel = (event: any): HTMLInputElement | null =>
    event.target.closest('[data-discord-panel]') && event.target.name && event.target.name !== 'announcementTestChannel'
      ? event.target
      : null;
  // A text being typed keeps its field: only the bar follows.
  app.addEventListener('input', event => {
    const field = inPanel(event);
    if (!field || !['stream', 'streamName', 'calendarPingTime'].includes(field.name)) return;
    answer(field);
    askPlan();
  });
  app.addEventListener('change', event => {
    const field = inPanel(event);
    if (!field || ['stream', 'streamName', 'calendarPingTime'].includes(field.name)) return;
    answer(field);
    drawServer();
    drawPanel();
    askPlan();
  });
  phone.addEventListener('change', () => {
    (part('panel') as HTMLDialogElement | null)?.close();
    draw();
  });
}
