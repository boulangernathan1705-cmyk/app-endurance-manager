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

// `forced`: the first time, only « J'ai compris » closes it; reopened from the menu, Escape and a click outside too.
export function showCommunityIntro({forced = false, communityName = ''} = {}) {
  document.querySelector('[data-community-intro]')?.remove();
  const here = communityName ? `<strong>${esc(communityName)}</strong>` : 'ta communauté';
  const overlay = document.createElement('div');
  overlay.className = 'community-intro-overlay';
  overlay.dataset.communityIntro = 'true';
  overlay.innerHTML = `<section class="community-intro" role="dialog" aria-modal="true" aria-labelledby="community-intro-title">
    <h2 id="community-intro-title">Comment fonctionnent les communautés</h2>
    <ul>
      <li><span aria-hidden="true">🔒</span><p><strong>Chaque communauté est privée.</strong> Les courses, les inscriptions et les équipages de ${here} ne sont vus que par ses membres : les autres communautés n’en voient rien.</p></li>
      <li><span aria-hidden="true">🏁</span><p><strong>Les courses officielles sont communes</strong> (endurances iRacing, courses LMU officielles). Tu t’y inscris avec l’une de tes communautés, et tu n’y vois que les pilotes des communautés dont tu fais partie.</p></li>
      <li><span aria-hidden="true">👥</span><p><strong>Un équipage réunit les pilotes d’une seule communauté.</strong> Le logo devant chaque pilote et chaque équipage indique la sienne.</p></li>
      <li><span aria-hidden="true">↔</span><p><strong>Tu es dans plusieurs communautés :</strong> passe de l’une à l’autre depuis ton menu, rubrique « Mes communautés ».</p></li>
    </ul>
    <p class="community-intro-foot">Tu retrouves ce message à tout moment dans ton menu (clic sur ton nom), « Les communautés ».</p>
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
export function introduceCommunitiesOnce(communityName = '', communityCount = 0, seenByAccount = false) {
  if (communityCount < 2) return;
  if (seenByAccount) {
    markSeen({account: false});
    return;
  }
  if (seen()) {
    markSeen();
    return;
  }
  showCommunityIntro({forced: true, communityName});
}

// Vision pilote: the first time a pilot of several communities signs in, he chooses his main community (its banner and
// its colour on every address). Asked until he chooses; he changes it later with ★ in his account menu.
export function askHomeCommunity(communities: Community[] = []) {
  const list = communities.filter(item => item.id && item.member !== false);
  if (list.length < 2 || document.querySelector('[data-home-choice]')) return;
  const mark = (item: Row) =>
    item.logoUrl
      ? `<img class="account-community-logo" src="${esc(item.logoUrl)}" alt="">`
      : `<span class="account-community-logo is-short">${esc(String(item.shortName || item.name).slice(0, 4))}</span>`;
  const overlay = document.createElement('div');
  overlay.className = 'community-intro-overlay';
  overlay.dataset.homeChoice = 'true';
  overlay.innerHTML = `<section class="community-intro home-choice" role="dialog" aria-modal="true" aria-labelledby="home-choice-title">
    <h2 id="home-choice-title">Ta communauté principale</h2>
    <p>Sa bannière et sa couleur sur tout le site. Ton calendrier montre toujours toutes tes communautés.</p>
    <div class="home-choice-list">${list.map(item => `<button type="button" class="home-choice-button" data-home-pick="${esc(item.id)}">${mark(item)}<strong>${esc(item.name)}</strong></button>`).join('')}</div>
    <p class="community-intro-foot">Modifiable à tout moment : menu du compte, ★ à côté d’une communauté.</p>
  </section>`;
  overlay.addEventListener('click', async event => {
    const pick = event.target!.closest('[data-home-pick]');
    if (!pick) return;
    overlay.querySelectorAll('button').forEach(button => {
      button.disabled = true;
    });
    try {
      const response = await fetch('/api/me/home-community', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({communityId: pick.dataset.homePick})
      });
      if (response.ok) {
        location.reload();
        return;
      }
    } catch {}
    overlay.querySelectorAll('button').forEach(button => {
      button.disabled = false;
    });
  });
  // A choice is needed: Escape does not close it.
  overlay.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  document.body.append(overlay);
  overlay.querySelector('[data-home-pick]')?.focus();
}
