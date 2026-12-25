// « Administration » (members.html): what the admins of a community set, in four pages on one line, like the crews page:
// who comes in, Discord, the modules, the look. What blocks something is said above; when all is well, nothing is.
// The managers of Endurance Manager have a page of their own (front/manager-page.ts), which shows this one, the same, in
// the tab of each community.
import {managedSite} from './app-site.ts';
import {pageSession} from './page-session.ts';
import {viewAs} from './view-as.ts';
import {applyAccent, applyBanner} from './community-look.ts';
import type {Row} from './types.ts';
import {api, esc, openSheet, plural, say, sheetError, sheetHead} from './space-ui.ts';
import {accesses, readState, state} from './admin/state.ts';
import {accessesMarkup, installRoleDrag, openAccess, openRole, showPool} from './admin/accesses.ts';
import {memberCount, membersMarkup, openMember, refreshMembers} from './admin/members.ts';
import {importIracing, modulesMarkup, modulesOn, saveModule} from './admin/modules.ts';
import {cancelLook, chooseImage, chooseLookView, lookInput, lookMarkup, openLinks, removeImage, saveLook} from './admin/look.ts';
import {
  keepChannels,
  keepProposal,
  openInvite,
  proposeChannels,
  useChannels,
  welcomeFirst,
  welcomeLeft,
  welcomeMarkup
} from './admin/welcome.ts';
import {openReviews} from './admin/reviews.ts';
import {discordMarkup, installDiscordPage, mountDiscord} from './admin/discord-page.ts';
import {helpContext} from './context-help.ts';

const app: HTMLElement = document.getElementById('members-app');
let query = '',
  everyone = false; // « Tous les membres »

const peopleMarkup = () => {
  const view = (all: boolean, label: string) =>
    `<button type="button" class="sp-button" data-people="${all ? 'all' : ''}" aria-pressed="${all === everyone}">${label}</button>`;
  return `<div class="sp-bar"><input type="search" name="memberSearch" placeholder="Chercher un membre…" aria-label="Chercher un membre" autocomplete="off" value="${esc(query)}">
      <div class="sp-segment" role="group" aria-label="Affichage">${view(false, 'Par accès')}${view(true, 'Tous les membres')}</div></div>
    <div data-people-list>${peopleList()}</div>`;
};
const peopleList = () => (everyone || query ? membersMarkup(query) : accessesMarkup());
const PAGES: Record<string, () => string> = {
  acces: peopleMarkup,
  discord: discordMarkup,
  modules: modulesMarkup,
  apparence: lookMarkup,
  bienvenue: welcomeMarkup
};
// The addresses of the tabs before the two spaces.
const OLD: Record<string, string> = {roles: 'acces', members: 'acces', people: 'acces', eventReviews: 'modules', look: 'apparence'};
// The showcase (main address) has no Discord server and nobody real: only its modules and its look.
const showcase = () => state.session.openSite || (managedSite() !== '' && !state.setup.guild?.id);
const pages = () => (showcase() ? ['modules', 'apparence'] : ['acces', 'discord', 'modules', 'apparence']);
function page() {
  const hash = location.hash.slice(1),
    wanted = OLD[hash] || hash;
  if (!showcase() && welcomeLeft() && (wanted === 'bienvenue' || (!hash && welcomeFirst()))) return 'bienvenue';
  return pages().includes(wanted) ? wanted : pages()[0];
}

/* ---------- What blocks something, above the page ---------- */
const problem = (title: string, text: string, action: string) =>
  `<li class="sp-line is-problem"><em>À régler</em><span><strong>${title}</strong><small>${text}</small></span>${action}</li>`;
const again = '<button type="button" class="sp-button" data-refresh>Vérifier</button>';
const invite = (url: string, label: string) =>
  url ? `<a class="sp-button" href="${esc(url)}" target="_blank" rel="noopener">${label}</a>` : '';
const crewProblem = (crews: Row) => {
  const missing = (crews.botMissing || []).join(', ');
  if (crews.botProblem === 'channel')
    return `Dans « ${crews.botChannelName || 'le salon'} », un administrateur Discord doit autoriser Endurance Manager : ${missing}. Les autres accès ne changent pas.`;
  if (crews.botProblem === 'absent') return 'Le bot n’est pas sur ton serveur.';
  if (crews.botProblem === 'discord') return 'Discord ne répond pas pour l’instant.';
  return missing ? `Il manque au bot : ${missing}.` : 'Le bot n’a pas ses droits pour les créer.';
};
function problems(current: string) {
  if (showcase()) return [];
  const {setup, settings} = state,
    recap = setup.botRecap,
    crews = settings.crews || {},
    list: string[] = [];
  const discord = (label: string) => (current === 'discord' ? '' : `<a class="sp-button" href="#discord">${label}</a>`);
  if (!setup.guild?.id)
    list.push(problem('Aucun serveur Discord relié', 'Demande au gestionnaire d’Endurance Manager de relier ton serveur.', ''));
  else if (!setup.guild.botPresent && current !== 'bienvenue')
    list.push(
      problem(
        'Le bot n’est plus sur ton serveur',
        'Sans lui, personne ne peut entrer sur le site.',
        invite(setup.botInviteUrl, 'Inviter le bot') + again
      )
    );
  for (const change of settings.roleChanges || []) {
    const name = esc(change.name || 'Un rôle');
    const text: Record<string, [string, string]> = {
      renamed: [`« ${esc(change.from)} » s’appelle maintenant « ${name} »`, 'Ses droits n’ont pas bougé.'],
      deleted: [`Le rôle « ${name} » n’existe plus sur Discord`, 'Ceux qui l’avaient ont pu perdre leur accès.'],
      admin: [`« ${name} » est devenu administrateur sur Discord`, 'Il a maintenant tout sur le site, réglages compris.']
    };
    const [title, sub] = text[change.kind] || text.renamed;
    list.push(problem(title, sub, `<button type="button" class="sp-button" data-role-seen="${esc(change.id)}">C’est vu</button>`));
  }
  if (recap?.lastError)
    list.push(
      problem(
        'Le bot n’arrive plus à publier',
        esc(recap.lastError),
        discord('Voir') || '<button type="button" class="sp-button" data-discord-repair>Réparer</button>'
      )
    );
  if (recap?.missingRights?.length)
    list.push(
      problem(
        'Il manque un droit au bot',
        `${esc(recap.missingRights.map((right: string) => `« ${right} »`).join(', '))}. Réinvite-le, rien n’est retiré.`,
        invite(setup.recapBotInviteUrl, 'Réinviter le bot') + again
      )
    );
  else if (setup.recapSetupRequired && setup.guild?.botPresent && !['bienvenue', 'discord'].includes(current))
    list.push(problem('Discord attend son réglage', 'Choisis où le bot annonce tes courses.', discord('Régler')));
  if (settings.modules?.crewChannels === true && (crews.botReady !== true || crews.lastError))
    list.push(
      problem(
        'Les vocaux d’équipage ne marchent pas',
        esc(crews.botReady === true ? crews.lastError : crewProblem(crews)),
        discord('Voir') || (crews.botProblem === 'channel' ? '' : invite(crews.botInviteUrl, 'Donner les droits au bot')) + again
      )
    );
  return list;
}

function render() {
  const current = page(),
    issues = problems(current),
    {setup, settings} = state;
  const recap = setup.botRecap,
    broken = recap?.lastError || recap?.missingRights?.length;
  const cards: Record<string, [string, string, boolean]> = {
    acces: [
      'Rôles et membres',
      `${plural(accesses().filter(access => access.roles.length).length, 'accès', 'accès')} · ${memberCount()}`,
      false
    ],
    discord: ['Discord', broken ? 'À régler' : recap?.enabled ? '✓ Tout fonctionne' : 'Éteint', Boolean(broken)],
    modules: ['Modules', plural(modulesOn(), 'allumé'), false],
    apparence: ['Apparence', 'Nom, couleur, bannière', false]
  };
  const inviting = showcase() ? '' : '<button type="button" class="sp-button" data-invite>Inviter des membres</button>';
  const head = managedSite()
    ? `<h2 class="sp-name" translate="no">${esc(settings.community.name)}</h2><span class="sp-actions"><button type="button" class="sp-button" data-community-sheet>Fiche</button><button type="button" class="sp-button" data-view-as>Voir comme un pilote</button>${inviting}</span>`
    : `<h1 class="page-title">${current === 'bienvenue' ? 'BIENVENUE' : 'ADMINISTRATION'}</h1>${inviting}`;
  app.innerHTML = `${managedSite() ? '' : helpContext('admin')}<div class="sp-head">${head}</div>
    <nav class="sp-pages" aria-label="Administration">${pages()
      .map(key => {
        const [title, sub, warn] = cards[key];
        return `<a href="#${key}"${key === current ? ' aria-current="page"' : ''}><strong>${title}</strong><small class="${warn ? 'sp-warn' : ''}">${esc(sub)}</small></a>`;
      })
      .join('')}</nav>
    ${issues.length ? `<ul class="sp-lines sp-problems-list" data-problems>${issues.join('')}</ul>` : ''}
    <div class="sp-page" data-page="${current}">${PAGES[current]()}</div>`;
  if (current === 'discord') mountDiscord(app);
  if (current === 'bienvenue') void proposeChannels(app);
}
async function refresh() {
  await readState();
  render();
}

/* ---------- « Comment devenir SAFE » ---------- */
function openSafeGuide() {
  const sheet = openSheet(`${sheetHead('Comment devenir SAFE', 'Le salon Discord montré aux pilotes qui n’ont pas encore l’accès SAFE')}
    <form class="sp-form"><label><span>Lien du salon</span><input name="url" type="url" maxlength="200" placeholder="https://discord.com/channels/…" value="${esc(state.settings.modules.safeGuideUrl || '')}"></label>
      <p class="sp-status" data-sheet-status role="alert"></p><div class="sp-actions"><button type="button" class="sp-button" data-sheet-close>Annuler</button><button class="sp-button is-primary">Enregistrer</button></div></form>`);
  sheet.querySelector('form')!.addEventListener('submit', async (event: any) => {
    event.preventDefault();
    try {
      await api('/api/community/modules', 'PATCH', {safeGuideUrl: event.target!.elements.url.value});
      sheet.close();
      await refresh();
      say('Lien enregistré');
    } catch (error: any) {
      sheetError(error.message);
    }
  });
}

installRoleDrag(app, refresh);
installDiscordPage(app, refresh);
app.addEventListener('click', async (event: any) => {
  const button = event.target!.closest('button') as HTMLButtonElement | null;
  if (!button) return;
  const {dataset} = button;
  if (dataset.viewAs !== undefined) {
    const {slug, shortName, name, url} = state.session.community;
    const site = (state.session.communities || []).find((item: Row) => item.current)?.url;
    viewAs({slug, name: shortName || name, url: site || url || ''});
  } else if (dataset.role) openRole(dataset.role, refresh);
  else if (dataset.accessEdit !== undefined) openAccess(dataset.accessEdit, refresh);
  else if (dataset.member) openMember(dataset.member, refresh);
  else if (dataset.people !== undefined) {
    everyone = dataset.people === 'all';
    if (!everyone) query = '';
    render();
  } else if ('poolMore' in dataset) {
    showPool();
    render();
  } else if ('invite' in dataset) openInvite(refresh);
  else if ('membersRefresh' in dataset) await refreshMembers(button, refresh);
  else if ('iracingImport' in dataset) await importIracing(button);
  else if ('safeGuide' in dataset) openSafeGuide();
  else if ('reviews' in dataset) await openReviews();
  else if ('welcomeChannels' in dataset) await keepChannels(button, refresh);
  else if ('welcomeEdit' in dataset) useChannels();
  else if ('welcomeRoles' in dataset) await keepProposal(button, refresh);
  else if (dataset.lookView) chooseLookView(button);
  else if ('lookLinks' in dataset) openLinks();
  else if (dataset.imageRemove) await removeImage(button, refresh);
  else if ('lookCancel' in dataset) {
    cancelLook();
    render();
  } else if ('refresh' in dataset || 'setupRefresh' in dataset || dataset.modulesRefresh) {
    button.disabled = true;
    await refresh().catch(error => say(error.message));
  } else if (dataset.roleSeen) {
    button.disabled = true;
    try {
      await api(`/api/community/roles/${dataset.roleSeen}/seen`, 'POST', {});
      await refresh();
    } catch (error: any) {
      button.disabled = false;
      say(error.message);
    }
  }
});
app.addEventListener('input', (event: any) => {
  const field = event.target as HTMLInputElement;
  if (field.name === 'memberSearch') {
    query = field.value;
    app.querySelector('[data-people-list]')!.innerHTML = peopleList();
  } else lookInput(field);
});
app.addEventListener('change', event => {
  const field = event.target as HTMLInputElement;
  if (field.dataset.imageFile) void chooseImage(field, refresh);
  else if (field.dataset.module) void saveModule(field, refresh);
});
app.addEventListener('submit', event => {
  const form = event.target!.closest('form[data-appearance]') as HTMLFormElement | null;
  if (!form) return;
  event.preventDefault();
  void saveLook(form);
});
addEventListener('hashchange', () => {
  if (state.settings.modules) render();
});

async function start() {
  try {
    // In the manager's space, the session of the community shown.
    const session: Row = await (managedSite() ? api('/api/session') : pageSession());
    // The old tab « Plateforme » is a page of its own.
    if (session.manager && location.hash === '#platform') return location.replace('/gestionnaire.html');
    // A visitor who is not signed in goes to the welcome screen (Discord sign-in).
    if (!session.user) return location.replace('/');
    if (!(session.permissions || []).includes('admin')) throw new Error('Accès réservé aux administrateurs de la communauté.');
    state.session = session;
    if (managedSite()) {
      const {name, appearance} = session.community;
      applyAccent(appearance?.accent);
      applyBanner({name, ...appearance});
    }
    await refresh();
  } catch (error: any) {
    app.innerHTML = `<section class="sp-card"><h1 class="page-title">Accès impossible</h1><p>${esc(error.message)}</p><div class="sp-actions is-left"><a class="sp-button" href="/">Retour à l’accueil</a></div></section>`;
  }
}
void start();
