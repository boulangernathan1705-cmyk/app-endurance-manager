// The mobile navigation mirrors only the current unified member sections.
const SECTIONS = [
  ['nav-week-button', 'Calendrier', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>'],
  ['nav-lmu-solo-button', 'Solo LMU', '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>'],
  ['nav-time-attack-button', 'Time Attack', '<circle cx="12" cy="13" r="8"/><path d="M12 5V2m-3 0h6m3 4 2-2m-8 9 3-3"/>'],
  ['nav-entries-button', 'Inscriptions', '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'],
  [
    'nav-planning-button',
    'Planning',
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M12 13v5m-2.5-2.5h5"/>'
  ],
  [
    'nav-crews-button',
    'Équipages',
    '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.4 5 2.8 5 5.8"/>'
  ],
  // Module Plugin SimHub (LMU), when it is open for the pilot (Nathan, 2026-11-24).
  ['nav-plugin-button', 'Pilote', '<path d="M4 19V5"/><path d="M4 19h16"/><path d="m7 14 4-4 3 3 5-6"/>']
];

const nav = document.getElementById('navigation');
let bar: HTMLElement | null = null,
  queued = false,
  lastMarkup: string | null = null;

function render() {
  queued = false;
  const found = SECTIONS.map(([css, label, icon]) => [nav.querySelector(`.nav-sections .${css}`), label, icon, css]).filter(
    ([item]) => item && !item.hidden
  );
  if (found.length < 2 || document.querySelector('.community-gate')) {
    bar?.remove();
    bar = null;
    lastMarkup = null;
    document.body.classList.remove('has-tab-bar');
    return;
  }
  if (!bar) {
    bar = document.createElement('nav');
    bar.className = 'tab-bar';
    bar.setAttribute('aria-label', 'Sections');
    bar.addEventListener('click', event => {
      const tab = event.target!.closest('[data-tab]');
      if (!tab) return;
      event.preventDefault();
      nav.querySelector(`.nav-sections .${tab.dataset.tab}`)?.click();
    });
    document.body.append(bar);
    document.body.classList.add('has-tab-bar');
  }
  const markup = found
    .map(([item, label, icon, css]) => {
      const count = item.querySelector('.nav-count')?.textContent.trim();
      const current = item.getAttribute('aria-current') === 'page';
      return (
        `<a href="${item.getAttribute('href') || '#'}" data-tab="${css}"${current ? ' aria-current="page"' : ''}>` +
        `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span>${label}</span>${count ? `<em aria-label="${count} à traiter">${count}</em>` : ''}</a>`
      );
    })
    .join('');
  // Compare the untranslated source: the language observer may have changed
  // the displayed text. Identical navigation must not replace focused links.
  if (markup !== lastMarkup) {
    bar.innerHTML = markup;
    lastMarkup = markup;
  }
}

function queue() {
  if (!queued) {
    queued = true;
    requestAnimationFrame(render);
  }
}

if (nav) {
  new MutationObserver(queue).observe(nav, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-current', 'class', 'hidden']
  });
  const app = document.getElementById('app');
  if (app) new MutationObserver(queue).observe(app, {childList: true});
  queue();
}
