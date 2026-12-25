// « Espace gestionnaire » (gestionnaire.html): what the managers of the platform watch, for every community: what asks for
// a decision, the communities, the official calendars, the modules. Then a tab per community, with its administration
// as its administrators see it (front/members-page.ts).
import {managedSite} from './app-site.ts';
import {pageSession} from './page-session.ts';
import {api, esc, say} from './space-ui.ts';
import {readState, state} from './manager/state.ts';
import {openTodo, verifyMarkup} from './manager/verify.ts';
import {communitiesMarkup, openCommunity, openPastRequests, openRequest, refuseRequest} from './manager/communities.ts';
import {calendarsMarkup, openHistory, openPaste, openSources, syncCalendar} from './manager/calendars.ts';
import {openCompare} from './manager/compare.ts';
import {installDevTools} from './manager/dev-tools.ts';
import {modulesMarkup, saveBox} from './manager/modules.ts';
import {drawTabs, keepTabs, keptTabs} from './manager/tabs.ts';

const app: HTMLElement = document.getElementById('manager-app'),
  tabs: HTMLElement = document.getElementById('manager-tabs'),
  administration: HTMLElement = document.getElementById('members-app');
const PAGES: Record<string, () => string> = {
  verifier: verifyMarkup,
  communautes: communitiesMarkup,
  calendriers: calendarsMarkup,
  modules: modulesMarkup
};
const page = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'verifier');

function render() {
  // The number of the account menu follows (front/account-menu.ts).
  document.dispatchEvent(new CustomEvent('manager:todo', {detail: state.todo.length}));
  drawTabs(tabs, keepTabs(), page());
  if (managedSite()) return;
  app.innerHTML = `<div class="sp-page">${PAGES[page()]()}</div>`;
  const tools = app.querySelector('[data-dev-tools]');
  if (tools) installDevTools(tools);
}
async function refresh() {
  await readState();
  render();
}

app.addEventListener('click', event => {
  const button = event.target!.closest('button');
  if (!button) return;
  const {dataset} = button;
  if (dataset.todo) openTodo(Number(dataset.todo), refresh);
  else if (dataset.community) openCommunity(dataset.community, refresh);
  else if ('communityNew' in dataset) openRequest(null, refresh);
  else if (dataset.requestOpen) openRequest(dataset.requestOpen, refresh);
  else if (dataset.requestRefuse) void refuseRequest(dataset.requestRefuse, refresh);
  else if ('requestsPast' in dataset) openPastRequests(refresh);
  else if (dataset.compare) openCompare(dataset.compare, dataset.key, refresh);
  else if (dataset.sync) void syncCalendar(dataset.sync, button, refresh);
  else if (dataset.history) openHistory(dataset.history);
  else if (dataset.box) saveBox(button);
  else if ('paste' in dataset) openPaste(refresh);
  else if ('lmuSources' in dataset) openSources(refresh);
});
addEventListener('hashchange', () => {
  if (state.platform.communities.length) render();
});

const refused = (error: Error) => {
  app.hidden = false;
  app.innerHTML = `<section class="sp-card"><h2 class="sp-title">Accès impossible</h2><p>${esc(error.message)}</p><div class="sp-actions is-left"><a class="sp-button" href="/">Retour à l’accueil</a></div></section>`;
};
// A community: its administration does not wait for the platform, only « Fiche » does.
async function openAdministration() {
  const slug = managedSite(),
    kept = keptTabs();
  if (kept) drawTabs(tabs, kept, '');
  app.hidden = true;
  administration.hidden = false;
  administration.innerHTML = '<p class="members-loading" role="status">Chargement…</p>';
  const platform = refresh();
  administration.addEventListener('click', event => {
    if (event.target!.closest('[data-community-sheet]'))
      platform.then(
        () => openCommunity(slug, async () => location.assign(`${location.pathname}#communautes`)),
        (error: Error) => say(error.message)
      );
  });
  await Promise.all([platform, import('./members-page.ts')]);
}
async function start() {
  try {
    // Asked at this address: the rights of a manager are the same everywhere.
    const session = await pageSession();
    if (!session.user) location.replace('/');
    else if (!session.manager) throw new Error('Cette page est réservée au gestionnaire d’Endurance Manager.');
    else if (managedSite()) await openAdministration();
    else await refresh();
  } catch (error: any) {
    refused(error);
  }
}
void start();
