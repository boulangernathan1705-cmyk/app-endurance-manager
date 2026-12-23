// « Tous les membres »: who came to the site; a member opens on what he can do, thanks to which role, and what he lacks.
import type {Row} from '../types.ts';
import {api, esc, openSheet, plural, say, sheetError, sheetHead, stamp} from '../space-ui.ts';
import {accesses, roles, RIGHTS, shownRights, state, type Refresh} from './state.ts';

const shownName = (member: Row) => member.nickname || member.name;
const initials = (name: string) =>
  esc(
    String(name || '?')
      .trim()
      .slice(0, 2)
      .toLocaleUpperCase('fr-FR')
  );
const enters = (member: Row) => member.permissions.includes('access') || member.permissions.includes('admin');
// Every right comes from one of these: the role @everyone, the member's roles, the title of administrator.
const giving = (member: Row, right: string) =>
  roles().filter(
    role =>
      (role.name === '@everyone' || member.roles.some((item: Row) => item.id === role.id)) &&
      (role.administrator ||
        role.permissions.includes('admin') ||
        role.permissions.includes(right) ||
        (right === 'solo_open' && role.permissions.includes('solo_safe')))
  );
function accessOf(member: Row) {
  if (!enters(member)) return 'Sans accès';
  if (member.permissions.includes('admin')) return accesses().find(access => access.rights.includes('admin'))?.name || 'Admin';
  // The access of his that allows the most.
  const his = accesses().filter(
    access =>
      !access.rights.includes('admin') &&
      access.roles.some(
        id => roles().find(role => role.id === id)?.name === '@everyone' || member.roles.some((role: Row) => role.id === id)
      )
  );
  return his.sort((a, b) => b.rights.length - a.rights.length)[0]?.name || 'Pilote';
}

export function membersMarkup(query: string) {
  const wanted = query.trim().toLocaleLowerCase('fr-FR');
  const found = state.members.filter(
    member =>
      !wanted ||
      [member.name, member.nickname, member.id, accessOf(member), ...member.roles.map((role: Row) => role.name)]
        .join(' ')
        .toLocaleLowerCase('fr-FR')
        .includes(wanted)
  );
  if (!found.length) return `<p class="sp-empty">${wanted ? 'Aucun membre ne correspond.' : 'Personne n’est encore venu sur le site.'}</p>`;
  return `<ul class="sp-lines sp-members">${found
    .map(
      member =>
        `<li><button type="button" class="sp-line" data-member="${esc(member.id)}"><b class="sp-avatar" aria-hidden="true">${initials(shownName(member))}</b><span><strong translate="no">${esc(shownName(member))}</strong><small translate="no">${esc(member.roles.map((role: Row) => role.name).join(', ')) || 'Aucun rôle'}</small></span><span class="${enters(member) ? '' : 'sp-warn'}">${esc(accessOf(member))}</span></button></li>`
    )
    .join('')}</ul>
    <div class="sp-actions is-left"><button type="button" class="sp-button" data-members-refresh>Relire tous les rôles sur Discord</button></div>`;
}
export const memberCount = () => plural(state.members.length, 'membre');

export function openMember(id: string, refresh: Refresh) {
  const member = state.members.find(item => item.id === id);
  if (!member) return;
  const whole = member.manager ? 'Gestionnaire du site' : member.discordAdmin ? 'Administrateur sur Discord' : '';
  const line = (right: string) => {
    const has = member.permissions.includes(right) || member.permissions.includes('admin');
    const thanks = giving(member, right).map(role => role.name);
    const needed = roles()
      .filter(role => !role.administrator && role.name !== '@everyone' && role.permissions.includes(right))
      .map(role => role.name);
    return `<tr${has ? '' : ' class="sp-muted"'}><td>${has ? '<span class="sp-ok" aria-hidden="true">✓</span> ' : ''}${RIGHTS[right]}</td><td translate="no">${
      has
        ? esc(thanks.slice(0, 3).join(', ') || whole)
        : needed.length
          ? `Il faut le rôle ${esc(needed.slice(0, 3).join(' ou '))}`
          : 'Aucun rôle ne le permet'
    }</td></tr>`;
  };
  const sheet = openSheet(`${sheetHead(shownName(member), member.checkedAt ? `Rôles lus ${stamp(member.checkedAt)}` : '')}
    <table class="sp-table"><thead><tr><th>Il peut</th><th>Grâce à</th></tr></thead><tbody>${shownRights().map(line).join('')}</tbody></table>
    <small>Les rôles se donnent sur Discord. Le site suit tout seul.</small><p class="sp-status" data-sheet-status role="alert"></p>
    <div class="sp-actions"><button type="button" class="sp-button" data-member-refresh>Relire ses rôles</button></div>`);
  sheet.querySelector('[data-member-refresh]')!.addEventListener('click', async (event: any) => {
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    try {
      await api(`/api/members/${id}/refresh`, 'POST', {});
      await refresh();
      if (state.members.some(item => item.id === id)) openMember(id, refresh);
      else sheet.close();
      say('Rôles relus sur Discord');
    } catch (error: any) {
      button.disabled = false;
      sheetError(error.message);
    }
  });
}
export async function refreshMembers(button: HTMLButtonElement, refresh: Refresh) {
  button.disabled = true;
  button.textContent = 'Lecture…';
  try {
    const {checked} = await api('/api/members/refresh', 'POST', {});
    await refresh();
    say(`${plural(checked, 'membre relu', 'membres relus')} sur Discord`);
  } catch (error: any) {
    button.disabled = false;
    say(error.message);
  }
}
