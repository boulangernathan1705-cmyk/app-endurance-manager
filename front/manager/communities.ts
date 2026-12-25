// « Communautés »: a card per community with its banner, the requests first. A card opens its sheet; a request opens the
// creation, already filled in.
import {managedSite} from '../app-site.ts';
import type {Row} from '../types.ts';
import {api, closeSheet, copyText, esc, openSheet, plural, say, sheetError, sheetHead, stamp} from '../space-ui.ts';
import {state} from './state.ts';

export const GAMES: Record<string, string> = {lmu: 'LMU', iracing: 'iRacing', both: 'LMU et iRacing'};
const MODULES: Record<string, string> = {
  iracingImport: 'Courses iRacing',
  soloRaces: 'Events',
  lmuWeeklySolo: 'Courses solo LMU',
  eventReviews: 'Avis',
  categoryEntry: 'Inscription par catégorie'
};
const bot = (slug: string): Row | undefined => state.discord?.communities?.find((item: Row) => item.slug === slug);

// What the card says of the bot: absent, an error it wrote down, or nothing to say.
function health(item: Row): [string, string] {
  const problems = state.todo.filter(point => point.type === 'bot' && point.slug === item.slug);
  if (!item.guildId) return ['', 'Sans serveur'];
  if (problems.some(point => point.absent)) return ['sp-warn', 'Bot absent'];
  if (problems.length) return ['sp-warn', 'À vérifier'];
  return item.botPresent ? ['sp-ok', '✓ Tout fonctionne'] : ['', 'Discord ne répond pas'];
}
const banner = (item: Row) => {
  const version = String(item.bannerUrl || '').split('?')[1];
  return version ? `--sp-image:url('/api/community/banner?community=${encodeURIComponent(item.slug)}&amp;${esc(version)}');` : '';
};

export function communitiesMarkup() {
  const pending = state.requests.filter(item => item.status === 'pending'),
    past = state.requests.length - pending.length;
  const requests = pending
    .map(
      item =>
        `<li class="sp-card is-request"><div class="sp-card-title"><strong>${esc(item.communityName)}</strong><small class="sp-warn">Demande</small></div><small>${esc(item.members)} membres, ${esc(GAMES[item.games] || item.games)}. Par ${esc(item.requester?.name || '')}, ${esc(stamp(item.createdAt))}.</small>
      <div class="sp-actions"><button type="button" class="sp-button" data-request-refuse="${esc(item.id)}">Refuser</button><button type="button" class="sp-button is-primary" data-request-open="${esc(item.id)}">Préparer</button></div></li>`
    )
    .join('');
  const cards = state.platform.communities
    .map((item: Row) => {
      const [css, text] = health(item);
      return `<li><button type="button" class="sp-card sp-community" data-community="${esc(item.slug)}" style="${item.accent ? `--sp-color:${esc(item.accent)};` : ''}${banner(item)}">
        <span class="sp-community-image">${esc(item.name)}</span><span class="sp-community-line"><span>${esc(plural(item.members, 'membre'))}</span><small class="${css}">${esc(text)}</small></span></button></li>`;
    })
    .join('');
  return `<ul class="sp-grid">${requests}${cards}<li><button type="button" class="sp-new" data-community-new>＋ Nouvelle communauté</button></li></ul>
    ${past ? `<button type="button" class="sp-button is-quiet" data-requests-past>Anciennes demandes</button>` : ''}`;
}

/* ---------- The sheet of a community ---------- */
const THREADS: Record<string, string> = {
  archived: 'Archivé sur Discord',
  active: 'Encore actif sur Discord',
  missing: 'Introuvable sur Discord',
  forbidden: 'Accès refusé par Discord',
  unavailable: 'État indisponible',
  unconfigured: 'Bot Discord non configuré'
};
const ISSUES: Record<string, string> = {
  thread: 'Fil à fermer',
  'voice-close': 'Vocal à fermer',
  'voice-create': 'Vocal attendu',
  'voice-message': 'Message du vocal manquant'
};
export function openCommunity(slug: string, done: () => Promise<void>) {
  const item: Row | undefined = state.platform.communities.find((row: Row) => row.slug === slug);
  if (!item) return;
  const record = bot(slug),
    official = state.platform.official?.slug === slug,
    absent = state.todo.some(point => point.type === 'bot' && point.slug === slug && point.absent),
    problems = [
      ...(record?.errors || []),
      ...(record?.wrongServer ? ['Le serveur réglé n’est plus celui de la communauté.'] : []),
      ...(record?.issues || []).map((issue: Row) => `${ISSUES[issue.kind] || issue.kind} : ${issue.name}`)
    ],
    modules = [...new Set(item.modules.map((key: string) => MODULES[key]).filter(Boolean))];
  const rows = [
    ['Membres', `${item.members}, dont ${plural(item.pilots, 'pilote')}`],
    ['Administrateurs', item.admins.join(', ') || 'Aucun vu sur le site'],
    ['Serveur', item.discordServer || (!item.guildId ? 'Aucun' : absent ? 'Bot absent' : 'Discord ne répond pas')],
    ['Modules', modules.join(', ') || 'Aucun'],
    record && [
      'Discord',
      `${plural(record.openThreads || 0, 'fil ouvert', 'fils ouverts')}, ${plural(record.openVoices || 0, 'vocal', 'vocaux')}`
    ]
  ].filter(Boolean) as string[][];
  const closed = (record?.closedThreads || [])
    .map(
      (thread: Row) =>
        `<li><span>${esc(thread.name)}<small>Fermé ${esc(stamp(thread.closedAt))}</small></span><button type="button" class="sp-button" data-thread="${esc(thread.eventId)}">Vérifier</button></li>`
    )
    .join('');
  const sheet = openSheet(`${sheetHead(item.name, item.url.replace(/^https?:\/\//, ''))}
    ${absent && item.botInviteUrl ? `<p class="sp-warn">Le bot n’est pas sur le serveur. Envoie son invitation à un administrateur.</p><div class="sp-actions"><button type="button" class="sp-button" data-copy-invite>Copier l’invitation du bot</button></div>` : ''}
    ${problems.length ? `<ul class="sp-problems">${problems.map(text => `<li>${esc(text)}</li>`).join('')}</ul>` : ''}
    <table class="sp-table"><tbody>${rows.map(([name, value]) => `<tr><th scope="row">${esc(name)}</th><td>${esc(value)}</td></tr>`).join('')}</tbody></table>
    <label class="sp-switch-row"><span><strong>Plugin SimHub</strong><small>Ses administrateurs donnent ensuite l’accès aux rôles.</small></span><span class="admin-switch"><input type="checkbox" role="switch" data-plugin ${item.plugin ? 'checked' : ''}><i aria-hidden="true"></i></span></label>
    ${closed ? `<details class="sp-details"><summary>Derniers fils fermés</summary><ul class="sp-rows">${closed}</ul></details>` : ''}
    <p class="sp-status" role="status" data-sheet-status></p>
    <div class="sp-actions">${item.deletable ? '<button type="button" class="sp-button is-danger" data-delete>Supprimer</button>' : ''}${official ? '<button type="button" class="sp-button" data-official-setup>Mettre en place le serveur</button>' : ''}
      <a class="sp-button" href="${esc(item.url)}/" target="_blank" rel="noopener">Ouvrir le site</a>${managedSite() === slug ? '' : `<a class="sp-button is-primary" href="?commu=${esc(slug)}">Administrer</a>`}</div>`);
  sheet.querySelector('[data-copy-invite]')?.addEventListener('click', () => void copyText(item.botInviteUrl, 'Invitation copiée.'));
  sheet.querySelector('[data-plugin]').addEventListener('change', async (event: Event) => {
    const box = event.target as HTMLInputElement;
    box.disabled = true;
    try {
      await api(`/api/platform/communities/${encodeURIComponent(slug)}`, 'PATCH', {plugin: box.checked});
      item.plugin = box.checked;
      say(box.checked ? `Plugin SimHub ouvert chez ${item.name}.` : `Plugin SimHub fermé chez ${item.name}.`);
    } catch (error: any) {
      box.checked = !box.checked;
      sheetError(error.message);
    }
    box.disabled = false;
  });
  for (const button of sheet.querySelectorAll('[data-thread]'))
    button.addEventListener('click', async () => {
      button.disabled = true;
      const params = new URLSearchParams({community: slug, event: button.dataset.thread});
      const answer = await api(`/api/platform/discord/supervision/thread?${params}`).catch((error: Error) => ({message: error.message}));
      button.replaceWith(answer.message || THREADS[answer.state] || THREADS.unavailable);
    });
  sheet.querySelector('[data-official-setup]')?.addEventListener('click', async (event: Event) => {
    const button = event.target as HTMLButtonElement;
    button.disabled = true;
    sheetError('Mise en place…');
    try {
      const {made, moved = []} = await api('/api/platform/official/setup', 'POST');
      sheetError(
        [made.length && `Créé : ${made.join(', ')}.`, moved.length && `Rangé : ${moved.join(', ')}.`].filter(Boolean).join(' ') ||
          'Tout était déjà en place.'
      );
    } catch (error: any) {
      sheetError(error.message);
    }
    button.disabled = false;
  });
  // Asked a second time on the button itself: an empty community (no race, no pilot) is all it can delete.
  sheet.querySelector('[data-delete]')?.addEventListener('click', async (event: Event) => {
    const button = event.target as HTMLButtonElement;
    if (!button.dataset.sure) {
      button.dataset.sure = 'true';
      button.textContent = 'Supprimer pour de bon';
      return;
    }
    button.disabled = true;
    try {
      await api(`/api/platform/communities/${encodeURIComponent(slug)}`, 'DELETE');
      closeSheet();
      say(`${item.name} est supprimée.`);
      await done();
    } catch (error: any) {
      sheetError(error.message);
      button.disabled = false;
    }
  });
}

/* ---------- Requests and creation ---------- */
const answer = (id: string, status: string) => api(`/api/platform/community-requests/${encodeURIComponent(id)}`, 'PATCH', {status});
export async function refuseRequest(id: string, done: () => Promise<void>) {
  try {
    await answer(id, 'rejected');
    closeSheet();
    say('Demande refusée.', () => {
      answer(id, 'pending').then(done, (error: Error) => say(error.message));
    });
    await done();
  } catch (error: any) {
    say(error.message);
  }
}
export function openPastRequests(done: () => Promise<void>) {
  const rows = state.requests
    .filter(item => item.status !== 'pending')
    .map(
      item =>
        `<li><span>${esc(item.communityName)}<small>${item.status === 'done' ? 'Espace créé' : 'Refusée'}, ${esc(stamp(item.createdAt))}</small></span>${item.status === 'rejected' ? `<button type="button" class="sp-button" data-reopen="${esc(item.id)}">Reprendre</button>` : ''}</li>`
    )
    .join('');
  const sheet = openSheet(
    `${sheetHead('Anciennes demandes')}<ul class="sp-rows">${rows}</ul><p class="sp-status" role="status" data-sheet-status></p>`
  );
  for (const button of sheet.querySelectorAll('[data-reopen]'))
    button.addEventListener('click', async () => {
      try {
        await answer(button.dataset.reopen, 'pending');
        await done();
        openRequest(button.dataset.reopen, done);
      } catch (error: any) {
        sheetError(error.message);
      }
    });
}

const welcome = (url: string, invite: string) =>
  `Ton espace est prêt : ${url}/\n\n1. Ajoute le bot à ton serveur Discord : ${invite || '(lien indisponible)'}\n2. Connecte-toi sur ${url}/ avec Discord, puis ouvre « Administration ».`;
// From a request (its answers fill the fields), or an empty form.
export function openRequest(id: string | null, done: () => Promise<void>) {
  const item: Row = state.requests.find(row => row.id === id) || {},
    {testSite, baseDomain} = state.platform,
    who = item.requester?.name || '';
  const field = (name: string, label: string, value: unknown, extra: string) =>
    `<label><span>${label}</span><input name="${name}" value="${esc(value)}" required ${extra}></label>`;
  const sheet =
    openSheet(`${sheetHead(item.communityName || 'Nouvelle communauté', who ? `Demande de ${who}, ${stamp(item.createdAt)}` : '')}
    ${item.message ? `<blockquote>${esc(item.message)}</blockquote>` : ''}
    ${item.id ? `<p class="sp-muted">${esc([`${item.members} membres`, GAMES[item.games], item.contact].filter(Boolean).join(' · '))}${item.inviteUrl ? ` · <a href="${esc(item.inviteUrl)}" target="_blank" rel="noopener">Voir son serveur</a>` : ''}</p>` : ''}
    <form class="sp-form">
      ${field('name', 'Nom', item.communityName, 'maxlength="80"')}${field('shortName', 'Nom court', item.shortName, 'maxlength="12"')}
      <label><span>Adresse</span><span class="sp-address"><input name="slug" value="${esc(item.slug)}" required maxlength="40" pattern="[a-z0-9][a-z0-9\\-]{1,38}[a-z0-9]" autocapitalize="none" spellcheck="false"><small>.${esc(baseDomain || 'endurance-manager.app')}</small></span></label>
      ${field('guildId', 'ID du serveur Discord', item.guildId, 'inputmode="numeric" pattern="[0-9]{15,22}"')}
      <label><span>Simulateurs</span><select name="games">${Object.entries(GAMES)
        .map(([key, name]) => `<option value="${key}" ${key === (item.games || 'both') ? 'selected' : ''}>${name}</option>`)
        .join('')}</select><small class="sp-muted">Allume ses premiers modules. Son administrateur règle le reste.</small></label>
      ${testSite ? '<p class="sp-warn">Version de test : crée la communauté depuis endurance-manager.app.</p>' : ''}
      <p class="sp-status" role="status" data-sheet-status></p>
      <div class="sp-actions">${item.id ? '<button type="button" class="sp-button" data-refuse>Refuser</button>' : ''}<button class="sp-button is-primary" ${testSite ? 'disabled' : ''}>Créer la communauté</button></div></form>`);
  sheet.querySelector('[data-refuse]')?.addEventListener('click', () => void refuseRequest(item.id, done));
  sheet.querySelector('form').addEventListener('submit', async (event: SubmitEvent) => {
    event.preventDefault();
    const form = event.target as HTMLFormElement,
      button = form.querySelector('.is-primary');
    button.disabled = true;
    try {
      const input = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value).trim()]));
      const result = await api('/api/platform/communities', 'POST', {...input, requestId: item.id || ''});
      const text = welcome(result.url, result.botInviteUrl);
      openSheet(`${sheetHead(`${input.name} est créée`, who ? `Envoie ce message à ${who}.` : 'Envoie ce message à son administrateur.')}
        <blockquote class="is-message">${esc(text)}</blockquote><div class="sp-actions"><button type="button" class="sp-button" data-sheet-close>Fermer</button><button type="button" class="sp-button is-primary" data-copy-welcome>Copier le message</button></div>`)
        .querySelector('[data-copy-welcome]')
        .addEventListener('click', () => void copyText(text, 'Message copié.'));
      await done();
    } catch (error: any) {
      sheetError(error.message);
      button.disabled = false;
    }
  });
}
