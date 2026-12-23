import type {Row} from './types.ts';
import {esc, row, tip} from './admin/markup.ts';
import {
  MODE_NAMES,
  closeDiscordSheet,
  discordInput,
  discordPage,
  discordRefresh,
  discordTabMarkup,
  loadDiscordDestinations,
  openDiscordSheet,
  recapPreviewMarkup,
  rightsRow
} from './admin/discord-settings.ts';
import {diagWhen, installCommunityDiagnostics} from './admin/discord-diagnostics.ts';
import {bannerImage, botImage, closeCropper, cropCanvas, openCropper, resetCropper, setZoom} from './admin/image-cropper.ts';
import {helpContext} from './context-help.ts';
import {todoItems} from './admin-todo.ts';
import {scrollBehavior} from './motion.ts';
const app = document.getElementById('members-app');

async function api(path: string, method = 'GET', data?: unknown) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: method === 'GET' ? {} : {'Content-Type': 'application/json'},
    body: method === 'GET' ? undefined : JSON.stringify(data || {})
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Cette action a échoué.');
  return result;
}

installCommunityDiagnostics(app, {api, esc});

function renderError(message: string) {
  app.innerHTML = `<section class="members-panel members-error"><h1>Accès impossible</h1><p>${esc(message)}</p><a class="secondary-button" href="/">Retour à l’accueil</a></section>`;
}

// What each permission means (server/access.ts, PERMISSIONS).
const PERMISSION_LABELS: Record<string, string> = {
  access: 'Accès Endurance Manager',
  endurance: 'Endurances',
  solo_open: 'Événements OPEN',
  solo_safe: 'Événements SAFE',
  crews: 'Équipages',
  combos: 'Plugin SimHub',
  time_attack: 'Gestionnaire Time Attack',
  admin: 'Administrer'
};
const PERMISSION_HELP: Record<string, string> = {
  access:
    'Accéder au site de la communauté. Sans cette autorisation sur au moins un rôle, le membre ne peut pas consulter les courses ni utiliser le site.',
  endurance: 'S’inscrire aux endurances (et rejoindre un équipage existant).',
  solo_open: 'S’inscrire aux événements OPEN.',
  solo_safe: 'S’inscrire aux événements SAFE (et OPEN).',
  crews: 'Créer et gérer les équipages.',
  combos: 'Voir l’onglet Plugin SimHub de l’équipe et y envoyer ses séances avec le plugin.',
  time_attack: 'Préparer les combos du Time Attack TDZ sans accès aux réglages administratifs.',
  admin: 'Administrer le site : réglages, rôles, créer et gérer les courses et les événements, inscrire n’importe quel pilote.'
};

// Members of the community: found on its Discord server by the bot. Roles are managed on Discord; this page
// shows them with what they allow here (and in « Rôles », what each role allows).
const initials = (name: string) =>
  esc(
    String(name || '?')
      .trim()
      .slice(0, 2)
      .toLocaleUpperCase('fr-FR')
  );
function memberCard(member: Row, allPermissions: string[]) {
  const search = esc(
    `${member.name} ${member.nickname} ${member.id} ${member.roles.map((role: Row) => role.name).join(' ')}`.toLocaleLowerCase('fr-FR')
  );
  const badge = member.manager
    ? '<span class="crews-chip is-ask">Gestionnaire</span>'
    : member.discordAdmin
      ? '<span class="crews-chip is-ask">Admin Discord</span>'
      : '';
  const roles = member.roles.length
    ? member.roles.map((role: Row) => `<span class="adm-role-pill">${esc(role.name)}</span>`).join('')
    : '<span class="adm-role-pill is-empty">Aucun rôle</span>';
  const allowed = allPermissions.filter((permission: string) => member.permissions.includes(permission));
  const access = member.permissions.includes('access') || member.permissions.includes('admin');
  const rights = !access
    ? '<span class="adm-rights is-none">Pas d’accès au site</span>'
    : allowed.length === allPermissions.length && allowed.length
      ? '<span class="adm-rights">Tout</span>'
      : `<span class="adm-rights">${
          allowed
            .filter((permission: string) => permission !== 'access')
            .map((permission: string) => esc(PERMISSION_LABELS[permission] || permission))
            .join(' · ') || 'Voir les courses'
        }</span>`;
  const group = !access ? 'none' : member.permissions.includes('admin') ? 'admin' : 'access';
  return `<article class="members-row adm-member" data-search="${search}" data-group="${group}">
    <span class="adm-avatar" aria-hidden="true">${initials(member.nickname || member.name)}</span>
    <div class="adm-member-name"><strong>${esc(member.nickname || member.name)}</strong>${member.nickname && member.nickname !== member.name ? `<small>${esc(member.name)}</small>` : ''}</div>
    <div class="adm-member-roles">${roles}</div>${rights}${badge}
  </article>`;
}

// The administration of a community, in four sections (rail on the left, chips on a phone):
// - « Vue d'ensemble »: how the community stands, the steps to set it up while some are left, what needs a look;
// - « Membres et rôles »: the members, and what each Discord role allows (a table);
// - « Modules »: everything that can be turned on or off, each with its own settings;
// - « Apparence »: name, colour, banner, with a preview of the site.
// The managers of Endurance Manager have a page of their own (front/manager-page.ts). Every setting is in one place only.
const ICONS: Record<string, string> = {
  eventReviews: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/>',
  overview: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  people:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c2 .6 3.2 2.4 3.6 5.4"/>',
  modules:
    '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  look: '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2 0-1.6-1.3-2-1.3-3.3 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4c0-3.9-4-7-9-7Z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7.5" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
  platform: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 13 9 5 9-5"/>',
  discord: '<path d="M4 5h16v10H9l-5 4V5Z"/><path d="M14 19h1l4 3v-3"/>',
  iracingImport: '<path d="M4 21V4M4 4h13l-2 4 2 4H4"/>',
  lmuWeeklySolo: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  grindfest: '<path d="M4 21V4M4 4h13l-2 4 2 4H4"/>',
  soloRaces: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  categoryEntry: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="m15 17 2 2 4-4"/>',
  combos: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5"/>'
};
const icon = (key: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[key]}</svg>`;
const copyButton = (target: any) => `<button type="button" class="secondary-button setup-copy" data-copy="${target}">Copier</button>`;

// What is on, for the overview and the modules.
function moduleStates(settings: Row, setup: Row): Record<string, boolean> {
  return {
    discord: Boolean(setup.botRecap?.enabled),
    iracingImport: settings.modules.iracingImport === true,
    lmuWeeklySolo: settings.modules.lmuWeeklySolo === true,
    soloRaces: settings.modules.soloRaces === true,
    grindfest: settings.modules.grindfest === true,
    categoryEntry: settings.modules.categoryEntry === true,
    combos: settings.modules.combos === true,
    eventReviews: settings.modules.eventReviews === true
  };
}

// A ⓘ that explains in a bubble (front/tooltip.ts).
// One line of a list: a coloured stripe for its state, a title, a short line, an action on the right.
const goTo = (tab: string, label: string, extra = '') =>
  `<button type="button" class="secondary-button" data-go-tab="${tab}" ${extra}>${label}</button>`;

// « Vue d'ensemble »: what needs fixing (only that), then the server and how to bring the members, as the home page.
function overviewMarkup(setup: Row, settings: Row, members: Row[]) {
  const guild = setup.guild || {},
    crews = settings.crews || {},
    recap = setup.botRecap;
  const voices = settings.modules.crewChannels === true;
  const problems = [];
  if (!guild.id)
    problems.push(row('bad', 'Aucun serveur Discord relié', 'Demande à un gestionnaire d’Endurance Manager de relier ton serveur.'));
  else if (!guild.botPresent)
    problems.push(
      row(
        'bad',
        'Le bot n’est pas sur ton serveur Discord',
        'Personne ne peut entrer sur le site tant qu’il n’y est pas.',
        `<span class="adm-actions">${setup.botInviteUrl ? `<a class="primary-button" href="${esc(setup.botInviteUrl)}" target="_blank" rel="noopener">Inviter le bot</a>` : ''}<button type="button" class="secondary-button" data-setup-refresh>Vérifier</button></span>`
      )
    );
  if (!setup.rolesConfigured)
    problems.push(
      row(
        'warn',
        'Aucun rôle n’ouvre le site',
        'Choisis quels rôles Discord peuvent entrer sur le site.',
        goTo('roles', 'Ouvrir les rôles')
      )
    );
  if (recap?.lastError) problems.push(row('bad', 'Discord : publication en erreur', esc(recap.lastError), goTo('discord', 'Voir')));
  if (recap?.missingRights?.length) problems.push(rightsRow(setup));
  else if (setup.recapSetupRequired)
    problems.push(
      row(
        'warn',
        'Discord attend son réglage',
        'Choisis comment le bot affiche tes courses sur ton serveur.',
        goTo('discord', 'Régler Discord')
      )
    );
  if (voices && crews.botReady !== true)
    problems.push(
      row('warn', 'Vocaux d’équipage : le bot n’a pas ses droits', 'Il ne peut pas créer les salons vocaux.', goTo('discord', 'Voir'))
    );
  else if (voices && crews.lastError)
    problems.push(row('warn', 'Vocaux d’équipage en échec', esc(crews.lastError), goTo('discord', 'Voir')));
  const states = moduleStates(settings, setup);
  const on = MODULE_NAMES.filter(([key]) => states[key]).map(([, name]) => name);
  const message = `🏁 Nos courses d’endurance s’organisent maintenant sur Endurance Manager !\n👉 ${setup.siteUrl}/\n\nConnecte-toi avec ton compte Discord : tu y retrouves les courses LMU et iRacing, tu t’inscris avec tes disponibilités et tu crées ou rejoins un équipage.`;
  const server = `<aside class="home-next-box adm-server">
      <h3 class="home-next-label">Ton serveur Discord</h3>
      <p class="home-next-name">${esc(guild.name || 'Aucun serveur')}</p>
      <p class="home-next-when ${guild.botPresent ? 'is-ok' : 'is-bad'}">${!guild.id ? 'Pas encore relié' : guild.botPresent ? '✓ Bot présent' : 'Bot absent'}</p>
      <dl class="home-next-rows">
        <div><dt>Membres venus sur le site</dt><dd>${members.length}</dd></div>
        <div><dt>Discord</dt><dd>${recap?.enabled ? esc(MODE_NAMES[recap.mode] || 'Actif') : 'Éteint'}</dd></div>
        <div><dt>Modules</dt><dd>${on.length ? esc(on.join(', ')) : 'Aucun'}</dd></div>
      </dl>
      <button type="button" class="home-next-go" data-go-tab="discord">Régler Discord →</button>
    </aside>`;
  const invite = `<section class="home-crews-box adm-invite">
      <h3 class="home-next-label">Faire venir tes membres ${tip('Partage l’adresse du site sur ton Discord et épingle le message dans ton salon d’annonces. Le lien d’invitation est montré aux visiteurs qui ne sont pas encore sur ton serveur.')}</h3>
      <div class="setup-inline"><input readonly id="setup-site-url" value="${esc(setup.siteUrl)}/" aria-label="Adresse du site">${copyButton('setup-site-url')}</div>
      <textarea id="setup-announce" class="adm-hidden-copy" readonly aria-hidden="true" tabindex="-1">${esc(message)}</textarea>
      <form class="admin-inline-form" data-invite><input name="invite" type="url" placeholder="Invitation : https://discord.gg/…" aria-label="Lien d’invitation de ton serveur Discord" value="${esc(setup.discordInviteUrl || '')}"><button class="secondary-button" type="submit">${setup.discordInviteUrl ? 'Modifier' : 'Ajouter'}</button><span class="settings-status" aria-live="polite"></span></form>
      <button type="button" class="home-next-go" data-copy="setup-announce">Copier le message d’annonce</button>
    </section>`;
  const list = `<section class="adm-block" aria-labelledby="adm-todo-title">
      <h2 class="adm-label" id="adm-todo-title">À régler <span data-todo-count>${problems.length ? `· ${problems.length}` : ''}</span></h2>
      <ul class="adm-rows" data-admin-todo data-problems="${problems.length}">${problems.join('') || row('ok', 'Tout fonctionne', 'Rien à régler pour le moment.')}</ul>
    </section>`;
  return {
    todo: problems.length,
    html: `<p class="adm-intro">Ce qui demande ton attention. Quand tout va bien, il n’y a rien à faire ici.</p>
    <div class="adm-overview"><div class="adm-main-col">${list}</div><div class="adm-side">${server}${invite}</div></div>`
  };
}

// « Rôles »: one card per Discord role, what it allows on the site in chips (checkboxes saved at once).
function rolesMarkup(settings: Row) {
  // The solo races permissions only matter with the solo races module, the fiches combo one with its module.
  const shown = settings.permissions.filter(
    (permission: string) =>
      ((settings.modules.soloRaces && settings.modules.eventTdzAvailable) || !permission.startsWith('solo_')) &&
      (permission !== 'combos' || settings.modules.combos) &&
      (permission !== 'time_attack' || (settings.modules.soloRaces && settings.modules.eventTdzAvailable))
  );
  // The site only looks at the roles listed here: those with at least one permission, and @everyone. The others
  // (often dozens on a big server) wait in « Ajouter un rôle »; a role removed loses its permissions.
  const everyone = (item: Row) => item.name === '@everyone';
  const admins = settings.roles.filter((item: Row) => item.administrator);
  const others = settings.roles.filter((item: Row) => !item.administrator);
  const followed = (item: Row) => everyone(item) || item.permissions.length > 0;
  const card = (
    item: Row
  ) => `<article class="adm-role" data-role="${esc(item.id)}" data-role-name="${esc(item.name)}" data-kept="${esc(JSON.stringify(item.permissions.filter((permission: string) => !shown.includes(permission))))}" ${followed(item) ? '' : 'hidden'}>
    <div class="adm-role-name"><strong>${esc(item.name)}</strong>${everyone(item) ? `<small>Tout le serveur ${tip('Ce que tout membre du serveur peut faire, même sans rôle.')}</small>` : ''}</div>
    <div class="adm-perms">${shown.map((permission: string) => `<label class="adm-perm"><input type="checkbox" data-permission="${permission}" aria-label="${esc(item.name)} : ${esc(PERMISSION_LABELS[permission] || permission)}" ${item.permissions.includes(permission) ? 'checked' : ''}><span>${esc(PERMISSION_SHORT[permission] || PERMISSION_LABELS[permission] || permission)}</span></label>`).join('')}</div>
    <div class="adm-role-end"><span class="settings-status" aria-live="polite"></span>${everyone(item) ? '' : '<button type="button" class="adm-role-remove" data-role-remove>Retirer</button>'}</div>
  </article>`;
  const option = (item: Row) => `<option value="${esc(item.id)}" ${followed(item) ? 'hidden disabled' : ''}>${esc(item.name)}</option>`;
  const legend = `<dl class="adm-legend">${shown.map((permission: string) => `<div><dt>${esc(PERMISSION_SHORT[permission] || PERMISSION_LABELS[permission])}</dt><dd>${esc(PERMISSION_HELP[permission])}</dd></div>`).join('')}</dl>`;
  if (!settings.roles.length)
    return (
      '<ul class="adm-rows">' +
      row('warn', 'Les rôles du serveur ne peuvent pas être lus', 'Vérifie que le bot est bien sur ton serveur Discord.') +
      '</ul>'
    );
  const sorted = [...others].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return `<p class="adm-intro">Le site ne regarde que les rôles listés ici. Coche ce que chacun permet : c’est enregistré tout de suite.</p>
    <details class="adm-help"><summary>Que permet chaque autorisation ?</summary>${legend}<p>Les autorisations de plusieurs rôles s’additionnent. Les rôles se donnent sur Discord.</p></details>
    <div class="adm-roles">${[...others.filter(everyone), ...sorted.filter(item => !everyone(item))].map(card).join('')}
    <div class="adm-role-add"><label for="adm-role-add">+ Ajouter un rôle ${tip('Les rôles de ton serveur Discord que le site ne regarde pas encore.')}</label>
      <select id="adm-role-add" data-role-add><option value="">Choisir un rôle du serveur…</option>${sorted
        .filter(item => !everyone(item))
        .map(option)
        .join('')}</select>
      <small data-role-left>${sorted.filter(item => !followed(item)).length} autres rôles sur le serveur</small></div></div>
    ${admins.length ? `<p class="adm-admins">Ont déjà tout, car « Administrateur » sur Discord : <b>${admins.map((item: Row) => esc(item.name)).join(', ')}</b> ${tip('Le propriétaire du serveur et les rôles « Administrateur » sur Discord ont toutes les autorisations du site, sans rien cocher.')}</p>` : ''}`;
}

// « Membres »: the members of the server who came to the site, with what their roles allow.
function membersMarkup(result: any, settings: Row) {
  const members = Array.isArray(result.members) ? result.members : [];
  const permissions = result.permissions || [];
  const count = (group: string) =>
    members.filter((member: Row) => {
      const access = member.permissions.includes('access') || member.permissions.includes('admin');
      return group === 'none' ? !access : group === 'admin' ? member.permissions.includes('admin') : true;
    }).length;
  const chip = (group: string, label: string) =>
    `<button type="button" class="event-filter-button crews-filter${group === 'all' ? ' is-on' : ''}" data-member-filter="${group}" aria-pressed="${group === 'all'}">${label} · ${count(group)}</button>`;
  return `<p class="adm-intro">Les membres de ton serveur venus sur le site. Leurs rôles se donnent sur Discord ; ce qu’ils permettent se règle dans « Rôles ».</p>
    <div class="adm-toolbar"><label class="members-search"><span class="sr-only">Rechercher un membre</span><input type="search" name="memberSearch" placeholder="Rechercher un pilote ou un rôle…" autocomplete="off"></label>
      <button type="button" class="secondary-button" data-members-refresh data-tip="Relit tout de suite sur Discord les rôles de chaque membre. Sinon, c’est fait chaque jour.">Relire sur Discord</button></div>
    <div class="event-filter crews-filters" role="group" aria-label="Filtrer les membres">${chip('all', 'Tous')}${chip('none', 'Sans accès')}${chip('admin', 'Admins')}</div>
    <div class="members-list adm-members">${members
      .map((member: Row) =>
        memberCard(
          member,
          permissions.filter(
            (permission: string) =>
              (permission !== 'combos' || settings.modules.combos) &&
              (permission !== 'time_attack' || (settings.modules.soloRaces && settings.modules.eventTdzAvailable))
          )
        )
      )
      .join('')}</div>
    <p class="members-empty adm-empty" hidden>Aucun membre ne correspond.</p>`;
}

// Short names of the permissions (the chips) and of the modules (overview).
const PERMISSION_SHORT: Record<string, string> = {
  access: 'Accès au site',
  endurance: 'Endurances',
  solo_open: 'Events OPEN',
  solo_safe: 'Events SAFE',
  crews: 'Équipages',
  combos: 'Plugin SimHub',
  time_attack: 'Gestionnaire Time Attack',
  admin: 'Administrer'
};
const MODULE_NAMES = [
  ['iracingImport', 'iRacing officiel'],
  ['lmuWeeklySolo', 'Courses Solo LMU'],
  ['soloRaces', 'Events'],
  ['categoryEntry', 'Inscription par catégorie'],
  ['combos', 'Plugin SimHub'],
  ['grindfest', 'Gridfest'],
  ['eventReviews', 'Avis et discussions']
];

// « Modules »: one line each, its switch on the right (saved at once), its settings below when it has some.
function modulesMarkup(settings: Row, setup: Row) {
  const states = moduleStates(settings, setup);
  const toggle = (key: string, label: string, locked = false) =>
    `<label class="admin-switch"><input type="checkbox" role="switch" data-module="${key}" aria-label="${label}" ${states[key] ? 'checked' : ''} ${locked ? 'disabled' : ''}><i aria-hidden="true"></i></label>`;
  const tdz = settings.modules.eventTdzAvailable === true;
  const items = [
    {
      key: 'iracingImport',
      name: 'Endurances iRacing officielles',
      sub: 'Importées toutes seules dans ton calendrier.',
      tip: tdz
        ? 'Les séries en équipe et les événements spéciaux d’iRacing arrivent seuls, avec leurs horaires.'
        : 'Les séries en équipe et les événements spéciaux d’iRacing arrivent seuls, avec leurs horaires. Avec EVENT SOLO activé, les endurances solo apparaissent aussi dans son calendrier.',
      settings:
        '<div class="settings-actions"><button type="button" class="secondary-button" data-iracing-import>Mettre à jour maintenant</button><span class="settings-status" aria-live="polite"></span></div>'
    },
    ...(settings.modules.lmuSoloAvailable
      ? [
          {
            key: 'lmuWeeklySolo',
            name: 'Courses Solo LMU',
            sub: 'Onglet dédié sur LMU : courses de la semaine (Daily / Hebdo) et championnats de la saison complète.',
            tip: 'Active l’onglet d’information « Courses Solo » sur Le Mans Ultimate (en lecture seule, sans inscription ni encart dans le calendrier). Désactivé par défaut.'
          }
        ]
      : []),
    tdz
      ? {
          key: 'soloRaces',
          name: 'EVENT TDZ',
          sub: 'Un calendrier d’events : places limitées, liste d’attente, OPEN ou SAFE.',
          tip: 'Les events de toutes les simus. L’accès OPEN ou SAFE se donne par rôle, dans « Rôles ».',
          settings: `<form class="settings-safe-guide" data-safe-guide><label>Salon Discord « Comment devenir SAFE » ${tip('Lien du salon où les pilotes apprennent à passer SAFE. Il s’affiche aux pilotes qui n’ont que l’accès OPEN.')}<input name="url" type="url" maxlength="200" placeholder="https://discord.com/channels/…" value="${esc(settings.modules.safeGuideUrl || '')}"></label>
        <div class="settings-actions"><button class="primary-button" type="submit">Enregistrer</button><span class="settings-status" aria-live="polite"></span></div></form>`
        }
      : {
          key: 'soloRaces',
          name: 'EVENT SOLO',
          sub: 'Un calendrier d’events : inscription en un clic, liste d’attente.',
          tip: 'Les events de toutes les simus, avec des places limitées si besoin et une liste d’attente.'
        },
    {
      key: 'categoryEntry',
      name: 'Inscription par catégorie',
      sub: 'Le pilote choisit ses catégories, les responsables forment les équipages.',
      tip: 'Sur une course à plusieurs départs, le pilote coche ses catégories et ses départs possibles. Seuls les responsables d’équipage (autorisation « Équipages ») forment les équipages.'
    },
    {
      key: 'eventReviews',
      name: 'Rappels d’avis',
      sub: 'Les discussions sont disponibles dans toutes les communautés.',
      tip: 'Les échanges restent privés à la communauté. Ce réglage active les anciens rappels de notation, non les commentaires.'
    },
    ...(settings.modules.grindfestAvailable
      ? [
          {
            key: 'grindfest',
            name: 'Gridfest',
            sub: 'Inscription par streamer.',
            tip: 'Le pilote choisit le streamer qu’il représente et donne son nom en jeu ; le mot de passe arrive par message privé Discord.'
          }
        ]
      : [])
  ];
  const line = (item: Row) => `<article class="adm-module${states[item.key] ? ' is-on' : ''}" data-module-tile="${item.key}">
    <div class="adm-module-line"><span class="admin-module-icon">${icon(item.key)}</span>
      <span class="adm-module-text"><strong>${item.name} ${tip(item.tip)}</strong><small>${item.sub}</small></span>
      ${item.settings && states[item.key] ? `<button type="button" class="link-button" data-module-open="${item.key}" aria-expanded="false">Régler</button>` : ''}${toggle(item.key, item.name, item.locked)}</div>
    ${item.settings ? `<div class="admin-module-settings" hidden>${item.settings}</div>` : ''}</article>`;
  return `<p class="adm-intro">Allume ce que ta communauté utilise. Chaque interrupteur s’enregistre tout de suite. Discord a son propre onglet.</p>
    <div class="adm-modules">${items.map(line).join('')}</div>`;
}

// « Apparence »: the form on the left, the preview of the site on the right.
function lookMarkup(settings: Row) {
  const look = settings.community;
  const accent = look.accent || '#52d3d8';
  return `<p class="adm-intro">Le nom, la couleur et la bannière que voient tes membres. L’aperçu à droite change pendant que tu écris ; rien n’est gardé avant « Enregistrer ».</p>
    <div class="admin-look">
      <div class="admin-stack">
        <section class="adm-card"><form class="settings-appearance" data-appearance>
          <label>Nom de la communauté ${tip('Affiché en haut du site et dans les messages du bot.')}<input name="name" maxlength="80" required value="${esc(look.name)}"></label>
          <label><span>Nom court ${tip('Quelques lettres, affichées dans l’onglet du navigateur.')}</span><input name="shortName" maxlength="12" required value="${esc(look.shortName)}"></label>
          <div class="settings-accent"><label><span>Couleur ${tip('Couleur des boutons, des traits et des repères sur le site de ta communauté.')}</span><input name="accent" type="color" value="${esc(accent)}"></label>
            <label class="role-pill"><input type="checkbox" name="defaultAccent" ${look.accent ? '' : 'checked'}><span>Couleur d’Endurance Manager</span></label></div>
          <p class="members-help">Le logo est l’icône du serveur Discord${look.discordServer ? ` « ${esc(look.discordServer)} »` : ''} : il se change sur Discord.${look.logoUrl ? '' : ' Le serveur n’a pas d’icône : le logo du site est utilisé.'}</p>
          <div class="settings-actions"><button class="primary-button" type="submit">Enregistrer</button><span class="settings-status" aria-live="polite"></span></div></form></section>
        <section class="adm-card settings-banner-card"><h3 class="adm-label">Bannière ${tip('Image en haut du site, 2048 × 512 conseillé (4 fois plus large que haute). Tu la cadres et la zoomes avant de l’enregistrer ; elle est allégée automatiquement.')}</h3><div class="settings-banner">
          <img class="settings-banner-preview" src="${esc(look.bannerUrl || '/images/endurance-manager-banner.webp')}" alt="Bannière actuelle">
          <div class="settings-actions"><label class="secondary-button settings-banner-pick">Choisir une image<input type="file" accept="image/png,image/jpeg,image/webp" data-banner-file hidden></label>
            ${look.bannerUrl ? '<button type="button" class="secondary-button" data-banner-remove>Remettre la bannière du site</button>' : ''}<span class="settings-status" aria-live="polite"></span></div></div></section>
      </div>
      <div class="admin-preview-wrap"><p class="adm-label">Aperçu</p>
        <div class="admin-preview" data-look-preview style="--preview-accent:${esc(accent)}">
          <div class="admin-preview-banner"><img src="${esc(look.bannerUrl || '/images/endurance-manager-banner.webp')}" alt=""></div>
          <div class="admin-preview-nav">${look.logoUrl ? `<img class="admin-preview-badge" src="${esc(look.logoUrl)}" alt="">` : `<b class="admin-preview-badge" data-preview-short>${esc(String(look.shortName || look.name).slice(0, 4))}</b>`}<span>Accueil</span><span class="is-active">ENDURANCES</span><span>Mes inscriptions</span></div>
          <div class="admin-preview-body">
            <div class="admin-preview-race"><span><b>6h de Spa</b><small>samedi 20:00 · LMU</small></span><span class="admin-preview-button">M’inscrire</span></div>
            <div class="admin-preview-race"><span><b>Daytona 24h</b><small>dimanche 14:00 · iRacing</small></span><span class="admin-preview-button">M’inscrire</span></div>
          </div></div></div>
    </div>`;
}

let openTab = '',
  openView = '',
  openModule = '';
// The tabs, also in the address (#roles, #discord…) so a link or a reload opens the same one.
const SECTIONS = [
  ['overview', 'Vue d’ensemble'],
  ['roles', 'Rôles'],
  ['members', 'Membres'],
  ['discord', 'Discord'],
  ['modules', 'Modules'],
  ['look', 'Apparence']
];
const TAB_ALIASES: Record<string, string> = {people: 'roles'};
async function load() {
  try {
    const session = await api('/api/session');
    // The old tab « Plateforme » is a page of its own.
    if (session.manager && location.hash === '#platform') {
      location.replace('/gestionnaire.html');
      return;
    }
    // A visitor who is not signed in goes to the welcome screen (Discord sign-in).
    if (!session.user) {
      location.replace('/');
      return;
    }
    if (!(session.permissions || []).includes('admin')) throw new Error('Accès réservé aux administrateurs de la communauté.');
    const [result, settings, setup] = await Promise.all([api('/api/members'), api('/api/community/settings'), api('/api/community/setup')]);
    const members = Array.isArray(result.members) ? result.members : [];
    const overview = overviewMarkup(setup, settings, members);
    // The showcase (main address) has no Discord server and nobody real: only modules and appearance there.
    const sections = SECTIONS.filter(([key]) => !session.openSite || !['overview', 'roles', 'members', 'discord'].includes(key));
    if (!session.openSite) sections.push(['eventReviews', 'Avis et discussions']);
    const panels: Record<string, string> = {
      overview: overview.html,
      roles: rolesMarkup(settings),
      members: membersMarkup(result, settings),
      discord: discordTabMarkup(setup, settings, settings.community),
      eventReviews: '<div data-event-review-admin></div>',
      modules: modulesMarkup(settings, setup),
      look: lookMarkup(settings)
    };
    const wanted = TAB_ALIASES[openTab || location.hash.slice(1)] || openTab || location.hash.slice(1);
    const current = sections.some(([key]) => key === wanted) ? wanted : sections[0][0];
    app.innerHTML = `<div class="crews-head adm-head"><h1 class="page-title">ADMINISTRATION</h1><p class="crews-lead">${esc(settings.community?.name || '')} · les réglages du site et du bot Discord.</p></div>
      <div class="event-filter crews-filters adm-tabs" role="tablist" aria-label="Administration">
        ${sections.map(([key, label]) => `<button type="button" role="tab" id="adm-tab-${key}" aria-controls="adm-panel-${key}" class="event-filter-button crews-filter adm-tab${key === current ? ' is-on' : ''}" data-tab="${key}" aria-selected="${key === current}" tabindex="${key === current ? 0 : -1}">${label}${key === 'overview' && overview.todo ? ` <b class="nav-count" data-todo-badge>${overview.todo}</b>` : ''}</button>`).join('')}
      </div>
      ${sections.map(([key]) => `<section class="adm-panel" id="adm-panel-${key}" data-panel="${key}" role="tabpanel" aria-labelledby="adm-tab-${key}" ${key === current ? '' : 'hidden'}>${helpContext('admin-' + key)}${panels[key]}</section>`).join('')}`;
    openTab = current;
    if (current === 'eventReviews') void loadEventReviewAdmin();
    for (const form of app.querySelectorAll('[data-discord-form]')) discordRefresh(form);
    void fillTodo(session.community?.id);
    if (openModule === 'discord') openDiscordSheet(app, api, true);
    else if (openModule) openModuleSettings(openModule);
    openView = '';
    openModule = '';
  } catch (error: any) {
    renderError(error.message || String(error));
  }
}
// The endurances of both simulators: pilots without a crew, empty crews and times to confirm, one line each
// in « À régler » (the details are on the « Équipages » page).
async function fillTodo(communityId: string) {
  const box = app.querySelector('[data-admin-todo]');
  if (!box) return;
  try {
    const lists = await Promise.all(
      ['lmu', 'iracing'].map(game =>
        api(`/api/races?game=${game}&scope=upcoming`).then(result =>
          todoItems(
            (result.events || []).filter((event: any) => String(event.circuit || '').startsWith('iracing-') === (game === 'iracing')),
            game,
            Date.now(),
            undefined,
            communityId
          )
        )
      )
    );
    const items = lists.flat();
    const names = (list: any[]) => [...new Set(list.map((item: Row) => item.name))];
    const kinds = [
      ['bad', 'sans équipage', 'Des pilotes inscrits attendent un équipage', 'Les responsables les placent depuis la page Équipages.'],
      ['warn', 'sans pilote', 'Des équipages n’ont aucun pilote', 'À compléter ou à supprimer depuis la page Équipages.'],
      ['warn', 'Horaires', 'Des courses ont leurs horaires à confirmer', 'Ajoute les horaires en modifiant la course.']
    ];
    const lines = kinds
      .map(([tone, match, title, sub]) => {
        const found = items.filter(item => item.text.includes(match));
        if (!found.length) return '';
        const race = found[0],
          link = match === 'Horaires' ? `/${race.game}/#event=${esc(race.eventId)}` : `/${race.game}/#equipages`;
        return row(
          tone,
          `${title} · ${names(found).length} course${names(found).length > 1 ? 's' : ''}`,
          `${esc(names(found).slice(0, 3).join(', '))}${names(found).length > 3 ? '…' : ''}. ${sub}`,
          `<a class="secondary-button" href="${link}">${match === 'Horaires' ? 'Ouvrir la course' : 'Ouvrir Équipages'}</a>`
        );
      })
      .filter(Boolean);
    if (!lines.length) return;
    const problems = Number(box.dataset.problems || 0),
      total = problems + lines.length;
    box.innerHTML = (problems ? box.innerHTML : '') + lines.join('');
    app.querySelector('[data-todo-count]').textContent = `· ${total}`;
    const tab = app.querySelector('[data-tab="overview"]');
    const badge = tab.querySelector('[data-todo-badge]');
    if (badge) badge.textContent = total;
    else tab.insertAdjacentHTML('beforeend', ` <b class="nav-count" data-todo-badge>${total}</b>`);
  } catch {
    /* the races could not be read: « À régler » keeps what it has */
  }
}
function openModuleSettings(key: string, open = true) {
  const tile = app.querySelector(`[data-module-tile="${key}"]`),
    settings = tile?.querySelector('.admin-module-settings');
  if (!settings) return;
  settings.hidden = !open;
  tile.classList.toggle('is-open', open);
  const button = tile.querySelector('[data-module-open]');
  if (button) {
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Fermer' : 'Régler';
  }
}
function selectTab(key: string, focus = false) {
  for (const button of app.querySelectorAll('[data-tab]')) {
    const on = button.dataset.tab === key;
    button.setAttribute('aria-selected', String(on));
    button.classList.toggle('is-on', on);
    button.tabIndex = on ? 0 : -1;
    if (on && focus) button.focus();
  }
  for (const panel of app.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== key;
  openTab = key;
  if (key === 'eventReviews') void loadEventReviewAdmin();
  history.replaceState(null, '', key === 'overview' ? location.pathname : `#${key}`);
}

async function loadEventReviewAdmin() {
  const root = app.querySelector('[data-event-review-admin]');
  if (!root || root.dataset.loaded) return;
  root.dataset.loaded = '1';
  const base = '/api/event-reviews/admin';
  async function show(offset = 0, eventId = '', name = '') {
    root.textContent = 'Chargement…';
    try {
      const data = await api(base + '?offset=' + offset + (eventId ? '&event=' + encodeURIComponent(eventId) : ''));
      if (!root.isConnected) return;
      root.innerHTML =
        '<h2>' +
        (eventId ? esc(name) : 'Avis et discussions') +
        '</h2>' +
        (eventId
          ? '<button class="secondary-button" type="button" data-review-back>Retour aux événements</button>'
          : '<p class="adm-intro">Notes, avis nominatifs et anciens avis anonymes. Les discussions sont sur la fiche de chaque événement.</p>' +
            (data.devRun
              ? '<div class="settings-actions"><button class="secondary-button" type="button" data-review-dev-run>Lancer le passage des avis (dev)</button><span class="settings-status" role="status" data-review-dev-status></span></div>'
              : '')) +
        (eventId
          ? data.reviews.length
            ? data.reviews
                .map(
                  (r: Row) =>
                    '<article class="admin-review-item"><strong>' +
                    esc(r.author) +
                    (r.rating == null ? '' : ' · ' + Number(r.rating).toLocaleString('fr-FR', {maximumFractionDigits: 1}) + '/5 ★') +
                    '</strong><p>' +
                    esc(r.comment || 'Aucun commentaire') +
                    '</p>' +
                    (r.comment
                      ? '<button class="link-button" type="button" data-review-remove="' +
                        esc(r.key) +
                        '">Supprimer le commentaire</button>'
                      : '') +
                    '</article>'
                )
                .join('')
            : '<p>Aucun avis.</p>'
          : data.events.length
            ? data.events
                .map(
                  (e: any) =>
                    '<article class="admin-review-item"><strong>' +
                    esc(e.name) +
                    '</strong><p>' +
                    (e.average == null ? 'Aucune note' : Number(e.average).toFixed(1).replace('.', ',') + '/5 ★') +
                    ' · ' +
                    e.count +
                    ' avis</p><button class="secondary-button" type="button" data-review-event="' +
                    esc(e.id) +
                    '" data-review-name="' +
                    esc(e.name) +
                    '">Voir les avis</button></article>'
                )
                .join('')
            : '<p>Aucun événement évalué pour le moment.</p>') +
        '<div class="settings-actions">' +
        (offset ? '<button class="secondary-button" type="button" data-review-prev>Précédent</button>' : '') +
        (data.more ? '<button class="secondary-button" type="button" data-review-next>Suivant</button>' : '') +
        '</div>';
      root.querySelectorAll('[data-review-remove]').forEach((b: Row) =>
        b.addEventListener('click', async () => {
          if (!confirm('Supprimer le commentaire ? La note et les réponses sont conservées.')) return;
          try {
            await api(
              '/api/events/' + encodeURIComponent(eventId) + '/review/messages/' + encodeURIComponent(b.dataset.reviewRemove),
              'DELETE'
            );
            await show(offset, eventId, name);
          } catch (error: any) {
            alert(error.message);
          }
        })
      );
      root
        .querySelectorAll('[data-review-event]')
        .forEach((b: Row) => b.addEventListener('click', () => show(0, b.dataset.reviewEvent, b.dataset.reviewName)));
      root.querySelector('[data-review-back]')?.addEventListener('click', () => show());
      root.querySelector('[data-review-dev-run]')?.addEventListener('click', async (e: any) => {
        const button = e.currentTarget,
          status = root.querySelector('[data-review-dev-status]');
        button.disabled = true;
        try {
          const r = await api('/api/event-reviews/dev-run', 'POST', {});
          status.textContent = r.opened + ' événement(s) ouvert(s), ' + r.archived + ' discussion(s) archivée(s).';
          if (r.opened || r.archived) await show();
        } catch (error: any) {
          status.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      });
      root
        .querySelector('[data-review-prev]')
        ?.addEventListener('click', () => show(Math.max(0, offset - (eventId ? 50 : 20)), eventId, name));
      root.querySelector('[data-review-next]')?.addEventListener('click', () => show(offset + (eventId ? 50 : 20), eventId, name));
    } catch (error: any) {
      root.textContent = error.message;
      delete root.dataset.loaded;
    }
  }
  await show();
}

// Reloads the page content and comes back to the same tab.
async function reload(tab: string, {view = '', module = ''} = {}) {
  openTab = tab;
  openView = view;
  openModule = module;
  await load();
}

app.addEventListener('click', async (event: any) => {
  const roleRemove = event.target.closest('[data-role-remove]');
  if (roleRemove) {
    // Asked once more on the button itself: the role loses all its permissions.
    if (!roleRemove.dataset.confirm) {
      roleRemove.dataset.confirm = '1';
      roleRemove.textContent = 'Confirmer';
      roleRemove.classList.add('is-danger');
      return;
    }
    const card = roleRemove.closest('[data-role]'),
      status = card.querySelector('.settings-status');
    roleRemove.disabled = true;
    try {
      await api(`/api/community/roles/${card.dataset.role}`, 'PUT', {permissions: []});
      for (const input of card.querySelectorAll('input[data-permission]')) input.checked = false;
      card.dataset.kept = '[]';
      card.hidden = true;
      roleOption(card.dataset.role, true);
    } catch (error: any) {
      status.textContent = error.message;
    } finally {
      roleRemove.disabled = false;
      delete roleRemove.dataset.confirm;
      roleRemove.textContent = 'Retirer';
      roleRemove.classList.remove('is-danger');
    }
    return;
  }
  const go = event.target.closest('[data-go-tab]');
  if (go) {
    selectTab(go.dataset.goTab);
    scrollTo({top: 0, behavior: scrollBehavior()});
    return;
  }
  if (event.target.closest('[data-discord-open]')) {
    openDiscordSheet(app, api);
    return;
  }
  if (event.target.closest('[data-discord-close]')) {
    closeDiscordSheet(app);
    return;
  }
  const filter = event.target.closest('[data-member-filter]');
  if (filter) {
    for (const chip of app.querySelectorAll('[data-member-filter]')) {
      const on = chip === filter;
      chip.setAttribute('aria-pressed', String(on));
      chip.classList.toggle('is-on', on);
    }
    filterMembers();
    return;
  }
  if (event.target.closest('[data-setup-refresh]')) {
    await reload('overview');
    return;
  }
  const modulesRefresh = event.target.closest('[data-modules-refresh]');
  if (modulesRefresh) {
    const discord = modulesRefresh.dataset.modulesRefresh === 'discord';
    await reload(discord ? 'discord' : 'modules', {module: discord ? '' : modulesRefresh.dataset.modulesRefresh});
    return;
  }
  // The official iRacing calendars at once (they also come by themselves).
  const iracingImport = event.target.closest('[data-iracing-import]');
  if (iracingImport) {
    const status = iracingImport.parentElement.querySelector('.settings-status'),
      several = (count: number) => (count > 1 ? 's' : '');
    iracingImport.disabled = true;
    status.textContent = 'Mise à jour…';
    try {
      const {created, completed, repaired, updated, disabled, partial} = await api('/api/admin/iracing-import', 'POST', {});
      const parts = [
        created && `${created} course${several(created)} ajoutée${several(created)}`,
        updated && `${updated} course${several(updated)} mise${several(updated)} à jour`,
        completed && `${completed} horaire${several(completed)} complété${several(completed)}`,
        repaired && `${repaired} circuit${several(repaired)} complété${several(repaired)}`
      ].filter(Boolean);
      status.textContent = disabled
        ? 'La synchronisation iRacing est désactivée.'
        : `${partial ? 'Mis à jour en partie' : parts.length ? '✓ Mis à jour' : '✓ Déjà à jour'}${parts.length ? ` : ${parts.join(', ')}` : ''}.`;
    } catch (error: any) {
      status.textContent = error.message;
    }
    iracingImport.disabled = false;
    return;
  }
  const moduleOpen = event.target.closest('[data-module-open]');
  if (moduleOpen) {
    openModuleSettings(moduleOpen.dataset.moduleOpen, moduleOpen.getAttribute('aria-expanded') !== 'true');
    return;
  }
  const refresh = event.target.closest('[data-members-refresh]');
  if (refresh) {
    refresh.disabled = true;
    refresh.textContent = 'Actualisation…';
    try {
      await api('/api/members/refresh', 'POST', {});
      await reload('members');
    } catch (error: any) {
      refresh.disabled = false;
      refresh.textContent = 'Actualiser depuis Discord';
      alert(error.message);
    }
    return;
  }
  const copy = event.target.closest('[data-copy]');
  if (copy) {
    const field = document.getElementById(copy.dataset.copy);
    try {
      await navigator.clipboard.writeText(field.value);
      copy.textContent = '✓ Copié';
    } catch {
      field.select();
    }
    setTimeout(() => {
      copy.textContent = 'Copier';
    }, 2000);
    return;
  }
  if (event.target.closest('[data-banner-cancel]')) {
    closeCropper(event.target.closest('.settings-banner'));
    return;
  }
  const canvas = cropCanvas();
  if (event.target.closest('[data-banner-save]') && canvas) {
    const container = event.target.closest('.settings-banner'),
      status = container.querySelector('.settings-status');
    status.textContent = 'Envoi…';
    if (container.dataset.imageKind === 'bot') {
      try {
        const image = await botImage(canvas);
        const response = await fetch('/api/community/bot-avatar', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: {'Content-Type': image.type},
          body: image
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'L’envoi a échoué.');
        resetCropper();
        await reload('look');
      } catch (error: any) {
        status.textContent = error.message;
      }
      return;
    }
    try {
      const image = await bannerImage(canvas);
      const response = await fetch('/api/community/banner', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {'Content-Type': image.type},
        body: image
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'L’envoi a échoué.');
      for (const img of document.querySelectorAll('.hero-banner, .settings-banner-preview')) {
        img.removeAttribute('srcset');
        img.src = result.bannerUrl;
      }
      resetCropper();
      await reload('look');
    } catch (error: any) {
      status.textContent = error.message;
    }
    return;
  }
  if (event.target.closest('[data-bot-avatar-remove]')) {
    if (!confirm('Remettre le logo d’Endurance Manager sur ton serveur Discord ?')) return;
    try {
      await api('/api/community/bot-avatar', 'DELETE', {});
      await reload('look');
    } catch (error: any) {
      alert(error.message);
    }
    return;
  }
  if (event.target.closest('[data-banner-remove]')) {
    if (!confirm('Remettre la bannière du site ?')) return;
    try {
      await api('/api/community/banner', 'DELETE', {});
      await reload('look');
    } catch (error: any) {
      alert(error.message);
    }
    return;
  }
  const discordButton = event.target.closest('[data-discord-form] button[type="button"]');
  // Phone: the previous or next question.
  if (discordButton?.matches('[data-discord-step]')) {
    const form = discordButton.closest('[data-discord-form]');
    form._step = Math.max(0, (form._step || 0) + Number(discordButton.dataset.discordStep));
    discordPage(form);
    form.scrollIntoView({block: 'start'});
    return;
  }
  if (discordButton && !discordButton.matches('[data-modules-refresh]')) {
    const form = discordButton.closest('[data-discord-form]'),
      status = form.querySelector('.setup-actions .settings-status');
    discordButton.disabled = true;
    status.textContent = '';
    try {
      if (discordButton.matches('[data-discord-destinations]')) {
        await loadDiscordDestinations(form, api);
        status.textContent = '✓';
      } else if (discordButton.matches('[data-discord-announcement-test]')) {
        const channel = form.elements.announcementTestChannel.value.trim();
        if (!channel) throw new Error('Indique le salon de test.');
        status.textContent = 'Envoi de l’aperçu…';
        const sent = await api('/api/community/discord/announcement-test', 'POST', {channel});
        status.textContent = sent?.poster
          ? '✓ Affiche envoyée dans le salon choisi, sans mention.'
          : '✓ Aperçu envoyé en texte : l’affiche n’a pas pu être créée (navigateur Cloudflare non réglé).';
      } else if (discordButton.matches('[data-discord-preview]')) {
        const preview = form.querySelector('[data-recap-preview]'),
          input = discordInput(form);
        preview.textContent = 'Chargement de l’aperçu…';
        const result = await api('/api/community/recap/preview', 'POST', input);
        // A late answer never replaces a newer choice.
        if (JSON.stringify(discordInput(form)) === JSON.stringify(input)) preview.innerHTML = recapPreviewMarkup(result.previews);
      } else if (discordButton.matches('[data-discord-repair]')) {
        status.textContent = 'Réparation…';
        const result = await api('/api/community/recap/repair', 'POST', {});
        await reload('discord', {module: 'discord'});
        app.querySelector('[data-discord-form] .setup-actions .settings-status').textContent = result.queued
          ? 'Une synchronisation est en cours. Réessaie dans un instant.'
          : '✓ Salons et messages vérifiés, réglages conservés.';
      } else if (discordButton.matches('[data-discord-remove]')) {
        // Asked twice, on the button itself.
        if (!discordButton.dataset.confirm) {
          discordButton.dataset.confirm = '1';
          discordButton.textContent = 'Confirmer : tout retirer';
          status.textContent = 'Le bot supprime ses messages, salons, catégories et vocaux. Tes réponses restent pour la prochaine fois.';
          return;
        }
        status.textContent = 'Retrait…';
        const result = await api('/api/community/discord', 'DELETE', {});
        await reload('discord', {module: 'discord'});
        app.querySelector('[data-discord-form] .setup-actions .settings-status').textContent = result.done
          ? '✓ Tout est retiré.'
          : 'Retrait commencé : le bot finit dans quelques minutes (les vocaux occupés attendent d’être vides).';
      }
    } catch (error: any) {
      status.textContent = error.message;
    } finally {
      discordButton.disabled = false;
    }
    return;
  }
  const tab = event.target.closest('[data-tab]');
  if (tab) selectTab(tab.dataset.tab);
});

app.addEventListener('input', (event: any) => {
  if (event.target.matches?.('[data-banner-zoom]') && cropCanvas()) {
    setZoom(Number(event.target.value));
    return;
  }
  const look = event.target.closest?.('form[data-appearance]');
  if (look) {
    updatePreview(look);
    return;
  }
  if (event.target.name === 'memberSearch') filterMembers();
});
// Members: the search and the chosen chip (all, without access, admins) together.
function filterMembers() {
  const query = (app.querySelector('input[name="memberSearch"]')?.value || '').trim().toLocaleLowerCase('fr-FR');
  const group = app.querySelector('[data-member-filter][aria-pressed="true"]')?.dataset.memberFilter || 'all';
  let visible = 0;
  for (const row of app.querySelectorAll('.members-row')) {
    const match =
      (!query || row.dataset.search.includes(query)) &&
      (group === 'all' || row.dataset.group === group || (group === 'admin' && row.dataset.group === 'admin'));
    row.hidden = !match;
    if (match) visible += 1;
  }
  const empty = app.querySelector('.members-empty');
  if (empty) empty.hidden = visible > 0;
}

app.addEventListener('submit', async (event: any) => {
  const discord = event.target.closest('form[data-discord-form]');
  if (discord) {
    event.preventDefault();
    const status = discord.querySelector('.setup-actions .settings-status'),
      button = discord.querySelector('[type="submit"]');
    button.disabled = true;
    status.textContent = 'Enregistrement…';
    try {
      const result = await api('/api/community/discord', 'PUT', discordInput(discord));
      await reload('discord');
      app.querySelector('[data-discord-saved]').textContent = result.published
        ? '✓ Enregistré.'
        : result.error || 'Enregistré ; la publication sera réessayée.';
    } catch (error: any) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
    return;
  }
  const safeGuide = event.target.closest('form[data-safe-guide]');
  if (safeGuide) {
    event.preventDefault();
    const status = safeGuide.querySelector('.settings-status');
    status.textContent = 'Enregistrement…';
    try {
      await api('/api/community/modules', 'PATCH', {safeGuideUrl: safeGuide.elements.url.value});
      await reload('modules', {module: 'soloRaces'});
    } catch (error: any) {
      status.textContent = error.message;
    }
    return;
  }
  const invite = event.target.closest('form[data-invite]');
  if (invite) {
    event.preventDefault();
    const status = invite.querySelector('.settings-actions .settings-status, .setup-actions .settings-status, :scope > .settings-status');
    if (status) status.textContent = 'Enregistrement…';
    try {
      await api('/api/community/invite', 'PATCH', {url: invite.elements.invite.value.trim() || null});
      await reload('overview');
    } catch (error: any) {
      if (status) status.textContent = error.message;
    }
    return;
  }
  const form = event.target.closest('form[data-appearance]');
  if (!form) return;
  event.preventDefault();
  const status = form.querySelector('.settings-status');
  status.textContent = 'Enregistrement…';
  try {
    await api('/api/community/appearance', 'PATCH', {
      name: form.elements.name.value,
      shortName: form.elements.shortName.value,
      accent: form.elements.defaultAccent.checked ? null : form.elements.accent.value
    });
    status.textContent = '✓ Enregistré. Recharge la page pour voir le résultat.';
  } catch (error: any) {
    status.textContent = error.message;
  }
});

// The preview of « Apparence » follows the form before it is saved.
function updatePreview(form: HTMLFormElement) {
  const preview = app.querySelector('[data-look-preview]');
  if (!preview) return;
  const short = preview.querySelector('[data-preview-short]');
  if (short) short.textContent = (form.elements.shortName.value || form.elements.name.value || 'MC').slice(0, 4);
  preview.style.setProperty('--preview-accent', form.elements.defaultAccent.checked ? '#52d3d8' : form.elements.accent.value);
}

app.addEventListener('change', async (event: any) => {
  const box = event.target;
  if (box.matches('[data-role-add]')) {
    const card = box.value && app.querySelector(`.adm-role[data-role="${CSS.escape(box.value)}"]`);
    box.value = '';
    if (!card) return;
    card.hidden = false;
    roleOption(card.dataset.role, false);
    card.querySelector('.settings-status').textContent = '';
    card.querySelector('.adm-role-name strong').insertAdjacentHTML('afterend', '<small data-role-new>Coche ce que ce rôle permet</small>');
    card.scrollIntoView({block: 'nearest', behavior: scrollBehavior()});
    card.querySelector('input[data-permission]')?.focus({preventScroll: true});
    return;
  }
  const look = box.closest('form[data-appearance]');
  if (look) {
    if (box.name === 'accent') look.elements.defaultAccent.checked = false;
    updatePreview(look);
    return;
  }
  if (box.matches('[data-banner-file]') && box.files?.[0]) {
    const container = box.closest('.settings-banner'),
      status = container.querySelector('.settings-status');
    status.textContent = '';
    try {
      await openCropper(box.files[0], container);
    } catch {
      status.textContent = 'Cette image ne peut pas être lue : essaie un fichier PNG, JPEG ou WebP.';
    }
    box.value = '';
    return;
  }
  if (box.matches('[data-banner-zoom]') && cropCanvas()) {
    setZoom(Number(box.value));
    return;
  }
  // Discord: the rows and the sketch follow the choices; nothing is saved before « Activer ».
  const discord = box.closest('form[data-discord-form]');
  if (discord) {
    discord.querySelector('[data-recap-preview]').innerHTML = '';
    discordRefresh(discord);
    return;
  }
  if (box.dataset.module) {
    box.disabled = true;
    try {
      await api('/api/community/modules', 'PATCH', {[box.dataset.module]: box.checked});
      // The solo races permissions appear or disappear with the module.
      await reload('modules');
      return;
    } catch (error: any) {
      box.checked = !box.checked;
      alert(error.message);
    } finally {
      box.disabled = false;
    }
    return;
  }
  const row = box.closest('[data-role]');
  if (!row || !box.dataset.permission) return;
  const status = row.querySelector('.settings-status');
  // Permissions not shown (solo races module off) are kept as they are.
  const permissions = [
    ...JSON.parse(row.dataset.kept || '[]'),
    ...[...row.querySelectorAll('input[data-permission]:checked')].map(input => input.dataset.permission)
  ];
  status.textContent = 'Enregistrement…';
  try {
    await api(`/api/community/roles/${row.dataset.role}`, 'PUT', {permissions});
    status.textContent = '✓';
  } catch (error: any) {
    box.checked = !box.checked;
    status.textContent = error.message;
  }
});

// A role listed or taken back off the list: its line in « Ajouter un rôle » follows, with the count of the others.
function roleOption(id: string, available: boolean) {
  const select = app.querySelector('[data-role-add]');
  const option = select?.querySelector(`option[value="${CSS.escape(id)}"]`);
  if (!option) return;
  option.hidden = !available;
  option.disabled = !available;
  const left = [...select.options].filter(item => item.value && !item.disabled).length;
  app.querySelector('[data-role-left]').textContent = `${left} autre${left > 1 ? 's' : ''} rôle${left > 1 ? 's' : ''} sur le serveur`;
}

// Tabs with the keyboard: arrows move along them; Escape closes the Discord window.
app.addEventListener('keydown', (event: any) => {
  if (event.key === 'Escape' && app.querySelector('.adm-sheet')) {
    closeDiscordSheet(app);
    return;
  }
  const tab = event.target.closest?.('[role="tab"]');
  if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...app.querySelectorAll('[role="tab"]')],
    index = tabs.indexOf(tab);
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault();
  selectTab(tabs[next].dataset.tab, true);
});
addEventListener('hashchange', () => {
  const key = TAB_ALIASES[location.hash.slice(1)] || location.hash.slice(1) || 'overview';
  if (app.querySelector(`[data-tab="${key}"]`)) selectTab(key);
});

void load();
