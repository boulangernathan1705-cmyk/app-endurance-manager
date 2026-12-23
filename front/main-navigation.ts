// Main navigation: same ordering and access predicates for SPA and standalone pages.
import type {Row, Session} from './types.ts';
// action : page ouverte sur place par le site principal ; sans elle, un simple lien.
export interface NavItem {
  href: string;
  label: string;
  css: string;
  action?: string;
}
export function mainNavigation(session: Session, game = 'lmu'): NavItem[] {
  const sim = game === 'iracing' ? 'iracing' : 'lmu',
    base = '/' + sim + '/';
  if (session.access !== 'member') return [];
  const items: NavItem[] = [{href: base + '#accueil', label: 'Calendrier', css: 'nav-week-button', action: 'week'}];
  if (sim === 'lmu' && session.lmuWeeklySolo === true)
    items.push({href: base + '#courses-solo', label: 'Courses Solo', css: 'nav-lmu-solo-button', action: 'lmu-solo'});
  // Vision pilote: a module of one of his communities is in his menu on every address (its page opens on its address).
  const timeAttackSite =
    session.timeAttackPreview === true
      ? null
      : (session.communities || []).find((item: Row) => item.timeAttack === true && /^https:\/\//.test(item.url || ''));
  if (session.timeAttackPreview === true)
    items.push({href: base + '#time-attack', label: 'Time Attack', css: 'nav-time-attack-button', action: 'time-attack'});
  else if (timeAttackSite)
    items.push({href: timeAttackSite.url.replace(/\/$/, '') + base + '#time-attack', label: 'Time Attack', css: 'nav-time-attack-button'});
  items.push({href: base + '#inscriptions', label: 'Mes inscriptions', css: 'nav-entries-button', action: 'my-entries'});
  // Those who create the races prepare them on their own page (plan-page.mjs).
  if ((session.permissions || []).includes('create_race'))
    items.push({href: base + '#planning', label: 'Planning', css: 'nav-planning-button', action: 'planning'});
  if ((session.permissions || []).includes('crews'))
    items.push({href: base + '#equipages', label: 'Équipages', css: 'nav-crews-button', action: 'crews-page'});
  if (session.combos === true) items.push({href: '/simhub.html', label: 'Espace pilote', css: 'nav-plugin-button'});
  return items;
}
