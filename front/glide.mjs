// Survol qui glisse (Fluid Functionalism's « fluid hover »): in a menu or a row of tabs, one highlight follows the
// mouse from item to item instead of each item lighting up on its own. Mouse only (a finger has no hover), and the
// lists are re-rendered freely: the highlight is created on demand inside each container. Styles: account-menu.css.
const GROUPS = [
  ['.site-nav-shell #navigation > .nav-sections', ':scope > .nav-section-button'],
  ['.account-popover', '.account-menu-item'],
  ['.planning-quick-menu', '.planning-quick-item']
];

function groupOf(target) {
  for (const [containerSelector, itemSelector] of GROUPS) {
    const container = target.closest?.(containerSelector);
    if (!container) continue;
    const item = [...container.querySelectorAll(itemSelector)].find(node => node.contains(target));
    return {container, item};
  }
  return null;
}

function highlightOf(container) {
  let glide = container.querySelector(':scope > .em-glide');
  if (!glide) {
    glide = document.createElement('span');
    glide.className = 'em-glide';
    glide.setAttribute('aria-hidden', 'true');
    container.prepend(glide);
  }
  return glide;
}

function place(glide, container, item) {
  const box = container.getBoundingClientRect(), rect = item.getBoundingClientRect();
  glide.style.width = `${rect.width}px`;
  glide.style.height = `${rect.height}px`;
  glide.style.transform = `translate(${rect.left - box.left - container.clientLeft + container.scrollLeft}px, ${rect.top - box.top - container.clientTop + container.scrollTop}px)`;
}

export function installGlide(root = document) {
  if (root.documentElement?.classList.contains('em-glide-ready')) return;
  root.documentElement?.classList.add('em-glide-ready');
  root.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    const group = groupOf(event.target);
    if (!group?.item) return;
    const glide = highlightOf(group.container);
    if (!glide.classList.contains('is-on')) {
      // Appear where the mouse enters, then glide from there.
      glide.classList.add('is-placing');
      place(glide, group.container, group.item);
      void glide.offsetWidth;
      glide.classList.remove('is-placing');
    }
    place(glide, group.container, group.item);
    glide.classList.add('is-on');
  });
  root.addEventListener('pointerout', event => {
    const group = groupOf(event.target);
    if (!group || group.container.contains(event.relatedTarget)) return;
    group.container.querySelector(':scope > .em-glide')?.classList.remove('is-on');
  });
}
