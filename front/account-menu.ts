// First, so that a failure of the other modules is reported too.
import './error-watch.ts';
import {clearAppSite, managedSite, rememberSites} from './app-site.ts';
import {pageSession} from './page-session.ts';
import {installViewBar, quitView} from './view-as.ts';
import type {Community, Row, Session} from './types.ts';
import {avatarUrl} from './profile-avatar.ts';
import {installContextHelp} from './context-help.ts';
// Info bubbles on every page (data-tip).
import './tooltip.ts';
import {showCommunityIntro, askHomeCommunity} from './community-intro.ts';
import {installNotifications} from './notifications.ts';
import {mainNavigation} from './main-navigation.ts';
// On a phone, the main sections go to a bar at the bottom of the screen.
import './tab-bar.ts';
import './safari-resize.ts';
import {applyAccent, applyBanner, installCommunityCard, showBadge} from './community-look.ts';
import {onDraft, withDraft} from './look-preview.ts';
const root: HTMLElement = document.getElementById('account-menu-root');

const roleLabel = (role: string) =>
  (({admin: 'Administrateur', organizer: 'Organisateur', pilot: 'Pilote'}) as Record<string, string>)[role] || 'Pilote';
import {esc} from '../shared/html.ts';
const isHub = location.pathname === '/' || location.pathname.endsWith('/index.html');
const isMembers = location.pathname.endsWith('/members.html');
const isHelp = location.pathname.endsWith('/help.html');
let myCommunities: Community[] = [];
let currentLmuName = '';

function updateLmuNameMenu(name: string) {
  currentLmuName = name;
  document.querySelector('[data-lmu-entry]')?.remove();
  document.dispatchEvent(new CustomEvent('endurance:lmu-saved'));
  const item = root?.querySelector('[data-lmu-name-open]');
  if (!item) return;
  let badge = item.querySelector('small');
  if (name) {
    if (!badge) {
      badge = document.createElement('small');
      badge.setAttribute('translate', 'no');
      item.append(badge);
    }
    badge.textContent = name;
  } else badge?.remove();
}

function discordMark() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.5 5.3A16.3 16.3 0 0 0 15.4 4l-.5 1.1a14.6 14.6 0 0 0-5.8 0L8.6 4a16.1 16.1 0 0 0-4.1 1.3C1.9 9.2 1.2 13 1.6 16.8A16.8 16.8 0 0 0 6.7 19l1.2-1.7c-.7-.3-1.4-.7-2-1.2l.5-.4c3.8 1.8 7.8 1.8 11.6 0l.5.4c-.6.5-1.3.9-2 1.2l1.2 1.7a16.7 16.7 0 0 0 5.1-2.2c.5-4.4-.9-8.2-3.3-11.5ZM8.5 14.7c-1.2 0-2.1-1.1-2.1-2.4 0-1.4.9-2.4 2.1-2.4s2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Zm7 0c-1.2 0-2.1-1.1-2.1-2.4 0-1.4.9-2.4 2.1-2.4s2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Z"/></svg>`;
}

function avatarMarkup(user: Row) {
  const src = avatarUrl(user);
  if (src) return `<span class="account-avatar"><img src="${esc(src)}" alt="" referrerpolicy="no-referrer">${discordMark()}</span>`;
  return `<span class="account-avatar is-fallback">${discordMark()}</span>`;
}

function bindAvatarFallbacks() {
  root?.querySelectorAll('.account-avatar img').forEach(image =>
    image.addEventListener(
      'error',
      () => {
        const wrapper = image.parentElement;
        image.remove();
        wrapper?.classList.add('is-fallback');
      },
      {once: true}
    )
  );
}

function closeMenu() {
  const menu = root?.querySelector('.account-menu');
  const trigger = root?.querySelector('.account-trigger');
  const popover = root?.querySelector('.account-popover');
  if (!menu || !trigger || !popover) return;
  menu.classList.remove('is-open');
  trigger.setAttribute('aria-expanded', 'false');
  popover.hidden = true;
}

function renderDisconnected(discordReady: boolean) {
  root.innerHTML = `<div class="account-disconnected-wrap"><div class="account-disconnected-actions">
    ${
      discordReady
        ? `<a class="account-discord-login" href="/api/auth/discord">${discordMark()}<span class="login-long">Se connecter avec Discord</span><span class="login-short">Connexion</span></a>`
        : `<span class="account-discord-unavailable">${discordMark()}<span>Connexion Discord indisponible</span></span>`
    }
  </div>${discordReady ? '<p class="account-oauth-trust">Connexion via Discord OAuth · aucun mot de passe transmis à Endurance Manager. <a href="/privacy.html#connexion">En savoir plus</a></p>' : ''}</div>`;
}

// "Mes communautés" (a player of several communities): the site of each one, under "Aide"; the current one marked.
function communitiesMarkup(communities: Community[]) {
  const sites = communities.filter((item: Row) => item.current || /^https:\/\//.test(item.url || ''));
  if (sites.length < 2) return '';
  const mark = (item: Row) =>
    item.logoUrl
      ? `<img class="account-community-logo" src="${esc(item.logoUrl)}" alt="">`
      : `<span class="account-community-logo is-short">${esc(String(item.shortName || item.name).slice(0, 4))}</span>`;
  // How communities work (a pilot of several communities only), shown once on his first entry.
  // Vision pilote: ★ marks his main community (its banner on every address); one click on another moves it.
  const star = (item: Row) =>
    item.member === false
      ? ''
      : `<button type="button" class="account-home-toggle" data-home-community="${esc(item.id)}" aria-pressed="${item.home === true}" data-tip="${item.home ? 'Communauté principale' : 'Choisir comme communauté principale'}" aria-label="${esc(item.home ? `${item.name} : communauté principale` : `Choisir ${item.name} comme communauté principale`)}">${item.home ? '★' : '☆'}</button>`;
  return `<button type="button" class="account-menu-item" data-community-intro-open>Les communautés</button><span class="account-menu-separator" aria-hidden="true"></span><span class="account-menu-heading">Mes communautés</span>${sites
    .map(
      (item: Row) =>
        `<span class="account-community-row">${
          item.current
            ? `<span class="account-menu-item account-community is-current" aria-current="true">${mark(item)}<span translate="no">${esc(item.name)}</span><small>ici</small></span>`
            : `<a class="account-menu-item account-community" href="${esc(item.url)}">${mark(item)}<span translate="no">${esc(item.name)}</span></a>`
        }${star(item)}</span>`
    )
    .join('')}`;
}

function renderConnected(user: Row, communities: Community[] = [], manager = false) {
  // Several communities: one line for each he administers, named, wherever he is. The managers find them all in their space.
  const administered = communities.filter(item => item.administer && (item.current || /^https?:\/\//.test(item.url || ''))),
    manage = manager
      ? ''
      : communities.length
        ? administered
            .map(
              item =>
                `<a class="account-menu-item account-admin" href="${item.current ? '' : esc(item.url!.replace(/\/$/, ''))}/members.html"><span>Administration</span><small translate="no">${esc(item.shortName || item.name)}</small></a>`
            )
            .join('')
        : user.role === 'admin'
          ? `<a class="account-menu-item" href="/members.html">Administration</a>`
          : '';

  root.innerHTML = `<div class="account-menu">
    <button type="button" class="account-trigger" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(`Mon compte : ${user.name}`)}">
      ${avatarMarkup(user)}
      <span class="account-trigger-copy"><strong translate="no">${esc(user.name)}</strong><small>${roleLabel(user.role)}</small></span>
      <span class="account-chevron" aria-hidden="true">⌄</span>
    </button>
    <div class="account-popover" role="menu" hidden>
      <div class="account-popover-profile">${avatarMarkup(user)}<span><strong translate="no">${esc(user.name)}</strong><small>${roleLabel(user.role)}</small></span></div>
      <a class="account-menu-item" href="/#profil" data-pilot-profile-link>Mon profil</a>
      ${manage}${manager ? '<a class="account-menu-item" href="/gestionnaire.html">Espace gestionnaire <b class="nav-count" data-manager-count hidden></b></a>' : ''}<button type="button" class="account-menu-item" data-agenda-open>Synchroniser mon agenda</button><button type="button" class="account-menu-item account-lmu-item" data-lmu-name-open><span>Nom dans LMU</span>${user.lmuName ? `<small translate="no">${esc(user.lmuName)}</small>` : ''}</button>${communitiesMarkup(communities)}
      <span class="account-menu-separator" aria-hidden="true"></span>
      <button type="button" class="account-menu-item account-menu-logout" data-account-logout>Déconnexion</button>
    </div>
  </div>`;
  bindAvatarFallbacks();
}

// The points waiting in « Espace gestionnaire » (managers only); that page sends its own number when it changes.
function showManagerPoints(count: number) {
  const badge = root.querySelector('[data-manager-count]');
  if (!badge) return;
  badge.textContent = String(count);
  badge.hidden = !count;
}
async function countManagerPoints() {
  document.addEventListener('manager:todo', event => showManagerPoints((event as CustomEvent<number>).detail));
  if (location.pathname === '/gestionnaire.html') return;
  try {
    const response = await fetch('/api/platform/todo', {credentials: 'same-origin', cache: 'no-store'});
    if (response.ok) showManagerPoints((await response.json()).items.length);
  } catch {
    // Without its number the entry still opens the page.
  }
}

// Look of the community of this site (communities platform): its logo and short name next to the language flag, the
// short name before the page title, the icon and banner of its Discord server, its accent color.
function applyCommunity(community: Community, communities: Community[] = [], openSite = false, home: Row | null = null) {
  if (!community) return;
  // The main address keeps the look of the site, without community name ("Mes communautés" is in the account menu).
  if (openSite) return;
  // Vision pilote: his main community (account menu) gives the banner and the colour on every address; the logo and
  // the short name stay this address's (its administration, its crews).
  const look = community.appearance || {};
  document.documentElement.dataset.community = community.slug;
  applyAccent(home ? home.accent : look.accent);
  applyBanner(home || {name: community.name, ...look});
  if (community.shortName && !document.title.startsWith(`${community.shortName} · `))
    document.title = `${community.shortName} · ${document.title}`;
  if (look.logoUrl) {
    for (const image of document.querySelectorAll('.brand-mark')) image.src = look.logoUrl;
    const icon = document.querySelector('link[rel="icon"]');
    if (icon) {
      icon.href = look.logoUrl;
      icon.type = 'image/png';
    }
  }
  // The community of this site next to the language flag: its Discord logo and its short name (the other
  // communities are in the account menu).
  const place = document.querySelector('.site-nav-shell .game-space-bar');
  if (place) showBadge(place, community);
}

// Main address: a showcase with fictional races. Says so on every page, and where to go for a real community.
function showcaseBanner(platformDiscordUrl: string) {
  const bar = document.querySelector('.site-nav-shell');
  if (!bar || document.querySelector('.showcase-banner')) return;
  const banner = document.createElement('aside');
  banner.className = 'showcase-banner';
  const label = document.createElement('strong');
  label.textContent = 'Vitrine';
  const text = document.createElement('span');
  text.textContent = 'Tu regardes une démonstration d’Endurance Manager : les courses, les équipages et les pilotes sont fictifs.';
  banner.append(label, text);
  // The manager of a Discord server asks for the space of their community (demande-communaute.html).
  const request = document.createElement('a');
  request.href = '/demande-communaute.html';
  request.textContent = 'Demander un espace pour ta communauté';
  banner.append(request);
  if (/^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(platformDiscordUrl || '')) {
    const link = document.createElement('a');
    link.href = platformDiscordUrl;
    link.rel = 'noopener';
    link.textContent = 'Rejoindre le Discord d’Endurance Manager';
    banner.append(link);
  }
  bar.after(banner);
}

// A tab left by a previous navigation version must not survive alongside Accueil.
const legacySection = (item: Row) => item.matches('.nav-events-button,.nav-endurance-button,[data-list="endurance"],[data-list="solo"]');
function removeObsoleteMemberTabs(session: Session) {
  const nav = document.getElementById('navigation');
  if (!nav || session.access !== 'member') return;
  const clean = () => {
    if (!nav.querySelector('.nav-week-button')) return;
    for (const item of nav.querySelectorAll('.nav-sections .nav-section-button')) if (legacySection(item)) item.remove();
  };
  clean();
  new MutationObserver(clean).observe(nav, {childList: true, subtree: true});
}

// Standalone pages use the same unified navigation as Accueil. Keep only page-specific extra tabs.
function unifyNav(session: Session) {
  const nav = document.getElementById('navigation');
  if (!nav || document.documentElement.dataset.game || location.pathname === '/') return;
  if (session.access !== 'member') return;
  const sim = document.querySelector('[data-module-link]')
    ? 'lmu'
    : /(?:^|;\s*)em_sim=(lmu|iracing)(?:;|$)/.exec(document.cookie)?.[1] || 'lmu';
  const sectionsForMember = mainNavigation(session, sim);
  const own = [...nav.querySelectorAll('.nav-sections .nav-section-button')]
    .filter(
      item =>
        !item.hidden &&
        !legacySection(item) &&
        !sectionsForMember.some(section => item.classList.contains(section.css) || item.getAttribute('href') === section.href)
    )
    .map(item => item.outerHTML)
    .join('');
  nav.querySelector('.nav-game-switcher')?.remove();
  for (const group of nav.querySelectorAll('.nav-sections')) group.remove();
  const sections = document.createElement('div');
  sections.className = 'nav-sections';
  sections.setAttribute('role', 'group');
  sections.setAttribute('aria-label', 'Sections');
  sections.innerHTML =
    sectionsForMember
      .map(
        ({href, label, css}) =>
          `<a class="nav-section-button ${css}" href="${href}"${location.pathname === '/simhub.html' && css === 'nav-plugin-button' ? ' aria-current="page"' : ''}>${esc(label)}</a>`
      )
      .join('') + own;
  nav.append(sections);
}

// Installable app (home screen): the service worker only shows an offline page, it never caches the races.
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});

async function loadSession() {
  if (!root) return;
  try {
    // Only the shared game template has both startup consumers. If its
    // richer session read fails, retain the account's independent recovery.
    const session = document.body.hasAttribute('data-game-workspace')
      ? await import('./initial-session.ts').then(({readGameSession}) => readGameSession('account')).catch(pageSession)
      : await pageSession();
    rememberSites([...(session.communities || []), ...(session.elsewhere || [])]);
    installContextHelp();
    // The manager's space on a community: its administration gives the page its look (front/members-page.ts).
    if (!managedSite())
      applyCommunity(
        session.community,
        Array.isArray(session.communities) ? session.communities : [],
        session.openSite === true,
        session.access === 'member' ? session.home : null
      );
    onDraft(() => applyCommunity(withDraft(session.community), [], session.openSite === true));
    if (session.openSite) showcaseBanner(session.platformDiscordUrl);
    // The LMU module's own tab (Plugin SimHub: simhub.html, fiches-combo.html): only for the roles that see the fiches combo.
    for (const link of document.querySelectorAll('[data-module-link]'))
      link.hidden = link.dataset.moduleLink === 'combos' && session.combos !== true;
    // The administration's own tab: only for those who may open them.
    const admin = Array.isArray(session.permissions) && session.permissions.includes('admin');
    if (!admin) for (const link of document.querySelectorAll('.nav-sections a[href="/members.html"]')) link.remove();
    unifyNav(session);
    removeObsoleteMemberTabs(session);
    myCommunities = Array.isArray(session.communities) ? session.communities : [];
    if (session.user) {
      currentLmuName = String(session.user.lmuName || '');
      renderConnected(session.user, Array.isArray(session.communities) ? session.communities : [], session.manager === true);
      if (session.manager === true) void countManagerPoints();
      // The bell of the races the player is entered in, next to his account (members of the community only).
      if (session.access === 'member') installNotifications(root);
      const accountId = String(session.user.id);
      const nameOptions = {accountId, discord: String(session.user.name || ''), onSaved: updateLmuNameMenu};
      const editName = () => {
        closeMenu();
        void import('./lmu-name.ts').then(({openLmuNameDialog}) => openLmuNameDialog(currentLmuName, nameOptions));
      };
      document.addEventListener('click', event => {
        if ((event.target as Element).closest('[data-lmu-entry],[data-lmu-name-open]')) editName();
      });
      // One prompt per visit to a registered LMU endurance. A busy screen keeps the inline link.
      let seen = '';
      const onRace = () => {
        const marker = document.querySelector('[data-lmu-entry]');
        if (!marker) {
          seen = '';
          return;
        }
        const id = (document.querySelector('.event-header[data-event-id]') as HTMLElement | null)?.dataset.eventId;
        if (!id || seen === id || currentLmuName) return;
        seen = id;
        void import('./lmu-name.ts').then(({askLmuName}) => {
          if (marker.isConnected && !currentLmuName) askLmuName(nameOptions);
        });
      };
      document.addEventListener('endurance:render', onRace);
      if (session.askHome === true && Array.isArray(session.communities)) askHomeCommunity(session.communities);
      else if (session.askAlerts === true && !session.openSite) void import('./alerts.ts').then(({askAlerts}) => askAlerts(accountId));
      onRace();
    } else renderDisconnected(!!session.discordReady);
  } catch {
    root.innerHTML = '<span class="account-discord-unavailable">Compte indisponible</span>';
  }
}

function activateLegacyHashAction() {
  if (location.hash === '#members') {
    location.replace('/members.html');
    return;
  }
  if (location.hash === '#help') location.replace('/help.html');
}

// The address already names the open race (/c/…, or #event=… on an older link): Discord login brings the pilot back there.
function loginReturnPath() {
  if (/^\/(?:simhub|fiches-combo)(?:\.html)?$/.test(location.pathname)) return location.pathname + location.search + location.hash;
  return (
    location.pathname +
    (/^#(?:(?:event|departure|crew|registration|view)=[a-z0-9&=-]+|profil(?:=(?:me|[a-f0-9-]{36}))?|inscriptions)$/i.test(location.hash)
      ? location.hash
      : '')
  );
}

root?.addEventListener('click', async event => {
  const login = event.target!.closest('.account-discord-login');
  if (login) {
    login.href = `/api/auth/discord?return=${encodeURIComponent(loginReturnPath())}`;
    return;
  }
  const trigger = event.target!.closest('.account-trigger');
  if (trigger) {
    const menu = trigger.closest('.account-menu');
    const popover = menu.querySelector('.account-popover');
    const open = !menu.classList.contains('is-open');
    menu.classList.toggle('is-open', open);
    trigger.setAttribute('aria-expanded', String(open));
    popover.hidden = !open;
    return;
  }
  if (event.target!.closest('[data-pilot-profile-link]')) {
    closeMenu();
    return;
  }
  const homeToggle = event.target!.closest('[data-home-community]');
  if (homeToggle) {
    // Always one main community once chosen: ★ moves it, it is never left without one.
    if (homeToggle.getAttribute('aria-pressed') === 'true') return;
    homeToggle.disabled = true;
    const chosen = homeToggle.dataset.homeCommunity;
    try {
      const response = await fetch('/api/me/home-community', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({communityId: chosen})
      });
      if (response.ok) location.reload();
      else homeToggle.disabled = false;
    } catch {
      homeToggle.disabled = false;
    }
    return;
  }
  if (event.target!.closest('[data-agenda-open]')) {
    closeMenu();
    void import('./agenda.ts').then(({openAgenda}) => openAgenda());
    return;
  }
  if (event.target!.closest('[data-community-intro-open]')) {
    closeMenu();
    showCommunityIntro(myCommunities);
    return;
  }
  if (event.target!.closest('[data-account-logout]')) {
    const button = event.target!.closest('[data-account-logout]');
    button.disabled = true;
    quitView();
    clearAppSite();
    try {
      await import('./alerts.ts').then(({forgetDevice}) => forgetDevice()).catch(() => {});
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: '{}'
      });
      location.assign(isHub || isMembers || isHelp ? '/' : location.pathname);
    } catch {
      button.disabled = false;
    }
  }
});

document.addEventListener('click', event => {
  if (!root || root.contains(event.target as Node)) return;
  closeMenu();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMenu();
});

installViewBar();
installContextHelp();
installCommunityCard();

void loadSession();
activateLegacyHashAction();
