// Main navigation: same ordering and access predicates for SPA and standalone pages.
import type {Session} from './types.ts';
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
  // The calendar is the same for every sim: after an iRacing race the entry stays, as a link to the LMU pages.
  if (session.lmuWeeklySolo === true)
    items.push({href: '/solo', label: 'Courses Solo', css: 'nav-lmu-solo-button', action: sim === 'lmu' ? 'lmu-solo' : undefined});
  // The menu is the one of the community shown (Nathan 2026-12-25); the calendar keeps the races of all of his.
  const can = (permission: string) => (session.permissions || []).includes(permission);
  if (session.timeAttackPreview === true)
    items.push({href: '/time-attack', label: 'Time Attack', css: 'nav-time-attack-button', action: 'time-attack'});
  // Those who create the races prepare them on their own page (plan-page.ts).
  if (can('create_race')) items.push({href: base + '#planning', label: 'Planning', css: 'nav-planning-button', action: 'planning'});
  if (can('crews')) items.push({href: base + '#equipages', label: 'Équipages', css: 'nav-crews-button', action: 'crews-page'});
  if (session.combos === true) items.push({href: '/simhub.html', label: 'Espace pilote', css: 'nav-plugin-button'});
  return items;
}
