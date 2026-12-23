// « Espace gestionnaire » (gestionnaire.html): what the managers of the platform watch, for every community. Three pages
// on one line, like the crews page: what asks for a decision, the communities, the official calendars.
import {api, esc, plural} from './manager/ui.ts';
import {readState, state} from './manager/state.ts';
import {openTodo, verifyMarkup} from './manager/verify.ts';
import {communitiesMarkup, openCommunity, openPastRequests, openRequest, refuseRequest} from './manager/communities.ts';
import {calendarsMarkup, openHistory, openPaste, openSources, syncCalendar} from './manager/calendars.ts';
import {openCompare} from './manager/compare.ts';
import {installDevTools} from './manager/dev-tools.ts';

const app: HTMLElement = document.getElementById('manager-app');
const PAGES: Record<string, () => string> = {verifier: verifyMarkup, communautes: communitiesMarkup, calendriers: calendarsMarkup};
const page = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'verifier');

function render() {
  const current = page(),
    points = state.todo.length,
    requests = state.todo.filter(item => item.type === 'request').length,
    conflicts = state.todo.filter(item => item.type === 'conflict').length,
    count = state.platform.communities.length;
  const cards = [
    ['verifier', 'À vérifier', points ? plural(points, 'point') : '✓ Tout va bien', points],
    ['communautes', 'Communautés', `${count}${requests ? ` · ${plural(requests, 'demande')}` : ''}`, requests],
    ['calendriers', 'Calendriers', conflicts ? `${conflicts} à comparer` : '✓ À jour', conflicts]
  ];
  app.innerHTML = `<h1 class="page-title">ESPACE GESTIONNAIRE</h1>
    <nav class="sp-pages" aria-label="Espace gestionnaire">${cards
      .map(
        ([key, title, sub, waiting]) =>
          `<a href="#${key}"${key === current ? ' aria-current="page"' : ''}><strong>${title}</strong><small class="${waiting ? 'sp-warn' : ''}">${esc(sub)}</small></a>`
      )
      .join('')}</nav>
    <div class="sp-page">${PAGES[current]()}</div>`;
  const tools = app.querySelector('[data-dev-tools]');
  if (tools) installDevTools(tools);
  // The number of the account menu follows (front/account-menu.ts).
  document.dispatchEvent(new CustomEvent('manager:todo', {detail: points}));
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
  else if ('paste' in dataset) openPaste(refresh);
  else if ('lmuSources' in dataset) openSources(refresh);
});
addEventListener('hashchange', render);

async function start() {
  try {
    const session = await api('/api/session');
    if (!session.user) location.replace('/');
    else if (!session.manager) throw new Error('Cette page est réservée au gestionnaire d’Endurance Manager.');
    else await refresh();
  } catch (error: any) {
    app.innerHTML = `<section class="sp-card"><h1 class="page-title">Accès impossible</h1><p>${esc(error.message)}</p><div class="sp-actions is-left"><a class="sp-button" href="/">Retour à l’accueil</a></div></section>`;
  }
}
void start();
