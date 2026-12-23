// « Rôles et membres »: one card per access, its Discord roles inside. A role is dragged with the mouse, or touched and
// put in an access from the window. Saved at once, with « Annuler ».
import type {Row} from '../types.ts';
import {api, closeSheet, esc, openSheet, plural, say, sheetError, sheetHead} from '../space-ui.ts';
import {accesses, roleById, roles, RIGHTS, shownRights, state, type AccessGroup, type Refresh} from './state.ts';

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const POOL_SIZE = 12;
let poolOpen = false;

const everyone = (role: Row) => role.name === '@everyone';
const inRole = (role: Row) =>
  everyone(role) ? state.members.length : state.members.filter(member => member.roles.some((item: Row) => item.id === role.id)).length;
const changeOf = (id: string) => (state.settings.roleChanges || []).find((change: Row) => change.id === id);

function chip(role: Row) {
  const count = inRole(role);
  return `<button type="button" class="sp-role${changeOf(role.id) ? ' is-changed' : ''}" data-role="${esc(role.id)}"${role.color ? ` style="--sp-color:${esc(role.color)}"` : ''}><i aria-hidden="true"></i><span translate="no">${esc(role.name)}</span>${count ? `<small aria-label="${plural(count, 'membre')}">${count}</small>` : ''}</button>`;
}
const rightsList = (rights: string[]) =>
  `<ul class="sp-rights">${(rights.includes('admin') ? ['Tout, réglages compris'] : rights.map(right => RIGHTS[right]))
    .map(text => `<li>${CHECK}${text}</li>`)
    .join('')}</ul>`;

// The roles that give no entry; the administrators of Discord already have everything.
const freeRoles = () => {
  const placed = new Set(accesses().flatMap(access => access.roles));
  return roles()
    .filter(role => !role.administrator && !placed.has(role.id))
    .sort((a, b) => Number(everyone(b)) - Number(everyone(a)) || inRole(b) - inRole(a));
};
const membersOf = (access: AccessGroup) => {
  const admin = access.rights.includes('admin');
  return state.members.filter(
    member => (admin && member.permissions.includes('admin')) || member.roles.some((role: Row) => access.roles.includes(role.id))
  ).length;
};

function card(access: AccessGroup) {
  const admin = access.rights.includes('admin');
  const inside = access.roles.map(id => roleById(id)).filter(Boolean) as Row[];
  const locked = admin ? roles().filter(role => role.administrator) : [];
  const chips =
    inside.map(chip).join('') +
    locked
      .map(
        role => `<span class="sp-role is-locked" data-tip="Administrateur sur Discord : ce rôle a toujours tout.">${esc(role.name)}</span>`
      )
      .join('');
  const all = access.roles.some(id => everyone(roleById(id) || {}));
  return `<li class="sp-card sp-access" data-access="${esc(access.id)}"><div class="sp-card-title"><strong>${esc(access.name)}</strong><button type="button" class="sp-button is-quiet" data-access-edit="${esc(access.id)}" aria-label="Modifier l’accès ${esc(access.name)}">Modifier</button></div>
    ${rightsList(access.rights)}<div class="sp-roles">${chips || '<small>Aucun rôle pour l’instant.</small>'}</div>
    <small class="sp-access-count">${all ? 'Tout le serveur' : plural(membersOf(access), 'membre')}</small></li>`;
}

export function accessesMarkup() {
  if (!roles().length) return '<p class="sp-empty">Les rôles s’affichent dès que le bot est sur ton serveur Discord.</p>';
  const free = freeRoles(),
    shown = poolOpen ? free : free.slice(0, POOL_SIZE);
  return `<div class="sp-accesses"><aside class="sp-card sp-pool" data-access=""><div class="sp-card-title"><strong>Sans accès</strong><small>${free.length}</small></div>
      <p class="sp-muted"><span class="sp-mouse">Glisse un rôle Discord dans un accès, ou touche-le.</span><span class="sp-touch">Touche un rôle Discord pour choisir son accès.</span></p>
      <div class="sp-roles">${shown.map(chip).join('')}${free.length > shown.length ? `<button type="button" class="sp-role is-more" data-pool-more>+ ${plural(free.length - shown.length, 'rôle')}</button>` : ''}</div></aside>
    <ul class="sp-grid">${accesses().map(card).join('')}<li><button type="button" class="sp-new" data-access-edit="">＋ Nouvel accès<br><small>Choisis ce qu’il permet</small></button></li></ul></div>`;
}

/* ---------- A role changes access ---------- */
async function moveRole(role: Row, rights: string[], name: string, refresh: Refresh) {
  try {
    const {before} = await api(`/api/community/roles/${role.id}`, 'PUT', {rights});
    closeSheet();
    await refresh();
    say(`${role.name} : ${name}`, async () => {
      try {
        await api(`/api/community/roles/${role.id}`, 'PUT', {permissions: before});
        await refresh();
      } catch (error: any) {
        say(error.message);
      }
    });
  } catch (error: any) {
    sheetError(error.message);
  }
}
const CHANGES: Record<string, (change: Row) => string> = {
  renamed: change => `Il s’appelait « ${esc(change.from)} ». Ses droits n’ont pas bougé.`,
  admin: () => 'Il est devenu administrateur sur Discord : il a maintenant tout sur le site.'
};
export function openRole(id: string, refresh: Refresh) {
  const role = roleById(id);
  if (!role) return;
  const current = accesses().find(access => access.roles.includes(id)),
    change = changeOf(id),
    // Without the entry, a role can still add a right to those who come in with another one.
    adds = current ? [] : role.permissions.filter((right: string) => right !== 'access' && shownRights().includes(right));
  const choices = [...accesses(), {id: '', name: 'Sans accès', rights: [] as string[]}];
  const sheet =
    openSheet(`${sheetHead(role.name, everyone(role) ? 'Tous les membres de ton serveur' : plural(inRole(role), 'membre venu sur le site', 'membres venus sur le site'))}
    ${change ? `<p class="sp-warn">${CHANGES[change.kind]?.(change) || ''}</p>` : ''}
    ${adds.length ? `<p class="sp-muted">Il n’ouvre pas le site, mais ajoute à ceux qui entrent : ${adds.map((right: string) => RIGHTS[right].toLowerCase()).join(', ')}.</p>` : ''}
    <div class="sp-choices">${choices
      .map(
        access =>
          `<button type="button" class="sp-choice" data-put="${esc(access.id)}" aria-pressed="${access.id === (current?.id || '')}"><strong>${esc(access.name)}</strong><small>${access.rights.includes('admin') ? 'Tout, réglages compris' : access.rights.map(right => RIGHTS[right]).join(' · ') || 'Ne peut pas entrer sur le site'}</small></button>`
      )
      .join('')}</div><p class="sp-status" data-sheet-status role="alert"></p>`);
  sheet.querySelector('.sp-choices')!.addEventListener('click', (event: any) => {
    const button = event.target!.closest('[data-put]');
    if (!button) return;
    const target = choices.find(access => access.id === button.dataset.put)!;
    if (target.id === (current?.id || '')) return closeSheet();
    void moveRole(role, target.rights, target.name, refresh);
  });
}

/* ---------- An access: its name and what it allows ---------- */
export function openAccess(id: string, refresh: Refresh) {
  const access = accesses().find(item => item.id === id),
    rights = access?.rights || ['access', 'endurance'],
    admin = rights.includes('admin');
  const choices = shownRights().filter(right => right !== 'access');
  const line = (right: string) =>
    `<label class="sp-switch-row"><span>${RIGHTS[right]}${right === 'admin' ? '<small>Tout, réglages compris</small>' : ''}</span><span class="admin-switch"><input type="checkbox" role="switch" name="${right}" ${admin || rights.includes(right) ? 'checked' : ''}><i aria-hidden="true"></i></span></label>`;
  const sheet = openSheet(`${sheetHead(access?.name || 'Nouvel accès', access ? '' : 'Un groupe de droits, pour un ou plusieurs rôles')}
    <form class="sp-form"><label><span>Nom</span><input name="name" maxlength="40" required value="${esc(access?.name || '')}" placeholder="Organisateur"></label>
      <div class="sp-switches">${choices.map(line).join('')}</div><p class="sp-status" data-sheet-status role="alert"></p>
      <div class="sp-actions">${access?.custom && !access.roles.length ? '<button type="button" class="sp-button is-danger" data-access-delete>Supprimer</button>' : ''}<button type="button" class="sp-button" data-sheet-close>Annuler</button><button class="sp-button is-primary">${access ? 'Enregistrer' : 'Créer'}</button></div></form>`);
  const form = sheet.querySelector('form')!;
  const box = (right: string): HTMLInputElement | null => form.querySelector(`[name="${right}"]`);
  // « Administrer » brings everything, SAFE brings OPEN.
  const follow = () => {
    const all = box('admin')?.checked;
    for (const right of choices) {
      const input = box(right)!;
      input.disabled = right !== 'admin' && (Boolean(all) || (right === 'solo_open' && Boolean(box('solo_safe')?.checked)));
      if (input.disabled) input.checked = true;
    }
  };
  follow();
  form.addEventListener('change', follow);
  form.querySelector('[data-access-delete]')?.addEventListener('click', async () => {
    try {
      await api('/api/community/accesses', 'DELETE', {from: id});
      closeSheet();
      await refresh();
      say(`${access!.name} est supprimé`);
    } catch (error: any) {
      sheetError(error.message);
    }
  });
  form.addEventListener('submit', async (event: any) => {
    event.preventDefault();
    const name = form.elements.name.value.trim(),
      wanted = box('admin')?.checked ? ['access', 'admin'] : ['access', ...choices.filter(right => box(right)!.checked)];
    try {
      const saved = await api('/api/community/accesses', 'PUT', {...(access ? {from: access.id} : {}), name, rights: wanted});
      closeSheet();
      await refresh();
      say(
        access ? `${name} : enregistré` : `${name} est créé : glisse un rôle dedans`,
        access
          ? async () => {
              try {
                await api('/api/community/accesses', 'PUT', {from: saved.id, name: access.name, rights: access.rights});
                await refresh();
              } catch (error: any) {
                say(error.message);
              }
            }
          : null
      );
    } catch (error: any) {
      sheetError(error.message);
    }
  });
}
export const showPool = () => {
  poolOpen = true;
};

/* ---------- The mouse: a role follows the pointer to an access ---------- */
export function installRoleDrag(app: HTMLElement, refresh: Refresh) {
  let drag: {role: HTMLElement; x: number; y: number; moving: boolean} | null = null,
    dropped = false;
  const zoneAt = (event: PointerEvent): HTMLElement | null =>
    document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-access]') || null;
  const mark = (zone: HTMLElement | null) => {
    for (const item of app.querySelectorAll('[data-access]')) item.classList.toggle('is-target', item === zone);
  };
  const stop = () => {
    drag?.role.classList.remove('is-dragged');
    drag?.role.style.removeProperty('translate');
    drag = null;
    mark(null);
  };
  app.addEventListener('pointerdown', event => {
    const role = event.target!.closest('[data-role]');
    if (role && event.pointerType === 'mouse' && event.button === 0) drag = {role, x: event.clientX, y: event.clientY, moving: false};
  });
  addEventListener('pointermove', event => {
    if (!drag) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!drag.moving && Math.hypot(dx, dy) < 6) return;
    drag.moving = true;
    drag.role.classList.add('is-dragged');
    drag.role.style.translate = `${dx}px ${dy}px`;
    mark(zoneAt(event));
  });
  addEventListener('pointerup', event => {
    if (!drag) return;
    const {role: element, moving} = drag,
      zone = moving ? zoneAt(event) : null;
    stop();
    if (!moving) return;
    dropped = true;
    setTimeout(() => (dropped = false));
    const role = roleById(element.dataset.role),
      from = element.closest('[data-access]')?.dataset.access;
    if (!zone || !role || zone.dataset.access === from) return;
    const target = accesses().find(access => access.id === zone.dataset.access);
    void moveRole(role, target?.rights || [], target?.name || 'Sans accès', refresh);
  });
  addEventListener('pointercancel', stop);
  // The click that ends a move does not open the window.
  app.addEventListener(
    'click',
    event => {
      if (dropped) event.stopImmediatePropagation();
    },
    true
  );
}
