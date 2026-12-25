// How communities work, explained to the pilots of several communities only: the first time one of them opens an
// entry or a crew, a window he closes with « J'ai compris ». He finds it again in his account menu (« Les communautés »).
import type {Community, Row} from './types.ts';
const SEEN_KEY = 'em_community_intro_seen_v1';
const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[char]
  );

function seen() {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}
// Read: remembered in this browser and on the account (every device, migration 0041).
function markSeen({account = true} = {}) {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {}
  if (account)
    fetch('/api/me/community-intro', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: '{}'
    }).catch(() => {});
}

const mark = (item: Row) =>
  item.logoUrl
    ? `<img class="account-community-logo" src="${esc(item.logoUrl)}" alt="">`
    : `<span class="account-community-logo is-short">${esc(String(item.shortName || item.name).slice(0, 4))}</span>`;

// What each community opens to him, in the words of the menu and the calendar.
const MODULES: [string, string][] = [
  ['soloRaces', 'Events'],
  ['iracingImport', 'Courses iRacing'],
  ['lmuWeeklySolo', 'Courses Solo'],
  ['timeAttack', 'Time Attack'],
  ['combos', 'Espace pilote']
];
const opens = (item: Community) => ['Endurances', ...MODULES.filter(([key]) => item[key] === true).map(([, name]) => name)].join(' · ');

// `forced`: the first time, only « J'ai compris » closes it; reopened from the menu, Escape and a click outside too.
export function showCommunityIntro(communities: Community[], {forced = false} = {}) {
  document.querySelector('[data-community-intro]')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'community-intro-overlay';
  overlay.dataset.communityIntro = 'true';
  overlay.innerHTML = `<section class="community-intro" role="dialog" aria-modal="true" aria-labelledby="community-intro-title">
    <h2 id="community-intro-title">Tes communautés</h2>
    <p>Ton calendrier les réunit toutes. Le menu montre les modules de celle que tu ouvres.</p>
    <ul>${communities
      .filter(item => item.member !== false)
      .map(item => `<li>${mark(item)}<p><strong translate="no">${esc(item.name)}</strong>${esc(opens(item))}</p></li>`)
      .join('')}</ul>
    <p class="community-intro-foot">Course officielle : tu choisis ta communauté en t’inscrivant. Chaque communauté est privée : seuls ses membres voient ses courses et ses équipages.</p>
    <button type="button" class="primary-button" data-community-intro-ok>J’ai compris</button>
  </section>`;
  const close = () => {
    markSeen();
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !forced) close();
    if (event.key === 'Escape' && forced) event.stopPropagation();
  };
  overlay.addEventListener('click', event => {
    if (event.target!.closest('[data-community-intro-ok]') || (!forced && event.target === overlay)) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.append(overlay);
  overlay.querySelector('[data-community-intro-ok]').focus();
}

// The first entry or crew of a pilot of several communities (on any device): the explanation first.
export function introduceCommunitiesOnce(communities: Community[], seenByAccount = false) {
  if (communities.length < 2) return;
  if (seenByAccount) {
    markSeen({account: false});
    return;
  }
  if (seen()) {
    markSeen();
    return;
  }
  showCommunityIntro(communities, {forced: true});
}
