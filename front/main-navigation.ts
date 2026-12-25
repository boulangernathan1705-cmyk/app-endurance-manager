// Main navigation: same ordering and access predicates for SPA and standalone pages.
import type {Session} from './types.ts';
import {elsewhere, type CommunityPage} from './community-switch.ts';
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
  const items: NavItem[] = [{href: '/', label: 'Calendrier', css: 'nav-week-button', action: 'week'}];
  if (sim === 'lmu' && session.lmuWeeklySolo === true)
    items.push({href: '/solo', label: 'Courses Solo', css: 'nav-lmu-solo-button', action: 'lmu-solo'});
  // Vision pilote: his menu is the same on every address. A page he has here opens in place; one he only has in another
  // of his communities opens there.
  const section = (page: CommunityPage, here: boolean, item: NavItem) => {
    if (here) return items.push(item);
    const site = elsewhere(session.communities, page);
    if (site) items.push({href: site + item.href, label: item.label, css: item.css});
  };
  const can = (permission: string) => (session.permissions || []).includes(permission);
  section('timeAttack', session.timeAttackPreview === true, {
    href: '/time-attack',
    label: 'Time Attack',
    css: 'nav-time-attack-button',
    action: 'time-attack'
  });
  // Those who create the races prepare them on their own page (plan-page.ts).
  section('createRaces', can('create_race'), {href: base + '#planning', label: 'Planning', css: 'nav-planning-button', action: 'planning'});
  section('manageCrews', can('crews'), {href: base + '#equipages', label: 'Équipages', css: 'nav-crews-button', action: 'crews-page'});
  section('combos', session.combos === true, {href: '/simhub.html', label: 'Espace pilote', css: 'nav-plugin-button'});
  return items;
}
