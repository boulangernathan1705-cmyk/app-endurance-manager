// « Voir comme »: from the tab of a community (gestionnaire.html?commu=tdz), the manager opens the real site with the
// rights of one of its roles. A bar at the top of every page says so, changes the role and leads back to the tab. The
// server gives the rights and refuses every change (server/access.ts, roleAccess); it lasts as long as this tab.
import {esc} from './admin/markup.ts';

// Also read by front/game-context.ts, before the modules.
const VIEW = 'em_view';
const ROLES = {pilote: 'Pilote', responsable: 'Responsable', admin: 'Admin'};
interface View {
  role: keyof typeof ROLES;
  slug: string;
  name: string;
  url: string;
}

function read(): View | null {
  try {
    return JSON.parse(sessionStorage.getItem(VIEW) || 'null');
  } catch {
    return null;
  }
}
let current = typeof sessionStorage === 'undefined' ? null : read();
export const viewed = () => current;
export const viewHeaders = (): Record<string, string> => (current ? {'X-EM-View': current.role} : {});
export function quitView() {
  current = null;
  sessionStorage.removeItem(VIEW);
}
// The manager's space is his own again, however he came back to it; a notification opens its page with his own rights.
if (current && (/^\/gestionnaire(?:\.html)?$/.test(location.pathname) || /[?&]dans=/.test(location.search))) quitView();

export function viewAs(community: Omit<View, 'role'>) {
  sessionStorage.setItem(VIEW, JSON.stringify({...community, role: 'pilote'}));
  location.assign('/lmu/#accueil');
}

export function installViewBar() {
  // The frame of « Apparence » is already under the bar of its page.
  if (!current || window.parent !== window) return;
  const {slug, name, role} = current;
  const bar = document.createElement('div');
  bar.className = 'view-as';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Voir comme');
  bar.innerHTML = `<span>Tu vois <b translate="no">${esc(name)}</b> comme</span><div>${Object.entries(ROLES)
    .map(([key, label]) => `<button type="button" data-view-role="${key}" aria-pressed="${key === role}">${label}</button>`)
    .join('')}</div><a href="/gestionnaire.html?commu=${slug}">Quitter</a>`;
  bar.addEventListener('click', event => {
    const chosen = (event.target as Element).closest<HTMLElement>('[data-view-role]')?.dataset.viewRole;
    if (!chosen || chosen === role) return;
    sessionStorage.setItem(VIEW, JSON.stringify({...current, role: chosen}));
    location.reload();
  });
  document.body.prepend(bar);
  document.documentElement.classList.add('is-viewing-as');
}
