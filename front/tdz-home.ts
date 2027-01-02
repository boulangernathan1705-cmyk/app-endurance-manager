// L'accueil des visiteurs de TDZ (tdz.html), d'après la maquette de La Praline : chaque univers s'ouvre au survol, au
// toucher ou au clavier. Les textes et les liens sont dans la page.
const cloud = document.getElementById('cloud') as HTMLElement;
const toast = document.getElementById('toast') as HTMLElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const mouse = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1000px)');
const phone = matchMedia('(max-width: 480px)');
const part = (node: HTMLElement, selector: string) => node.querySelector(selector) as HTMLElement;

let active: HTMLElement | null = null,
  // Ouvert d'un clic : le survol d'un autre univers ne le ferme plus.
  pinned = false,
  turning = 0,
  toastTimer = 0;

function showSlide(node: HTMLElement, index: number) {
  node.dataset.index = String(index);
  node.querySelectorAll<HTMLElement>('.slide').forEach((slide, i) => (slide.hidden = i !== index));
  node.querySelectorAll('.dots button').forEach((dot, i) => dot.setAttribute('aria-current', String(i === index)));
}
function close() {
  if (!active) return;
  const node = active,
    details = part(node, '.details'),
    cover = part(node, '.cover');
  clearInterval(turning);
  const inside = details.contains(document.activeElement);
  node.classList.remove('active');
  cloud.classList.remove('is-active');
  cover.setAttribute('aria-expanded', 'false');
  details.inert = true;
  active = null;
  pinned = false;
  if (inside) cover.focus({preventScroll: true});
}
function open(node: HTMLElement, lock: boolean) {
  if (active === node) {
    pinned ||= lock;
    return;
  }
  close();
  active = node;
  pinned = lock;
  node.classList.add('active');
  cloud.classList.add('is-active');
  part(node, '.cover').setAttribute('aria-expanded', 'true');
  part(node, '.details').inert = false;
  showSlide(node, 0);
  const slides = node.querySelectorAll('.slide').length;
  if (slides > 1 && !calm.matches)
    turning = window.setInterval(() => {
      if (!part(node, '.details').contains(document.activeElement)) showSlide(node, (Number(node.dataset.index) + 1) % slides);
    }, 6700);
}
function say(text: string) {
  toast.textContent = text;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3500);
}

for (const node of cloud.querySelectorAll<HTMLElement>('.node')) {
  node.addEventListener('pointerenter', event => {
    if (mouse.matches && event.pointerType !== 'touch' && !pinned) open(node, false);
  });
  node.addEventListener('pointerleave', () => {
    if (active === node && !pinned && !part(node, '.details').contains(document.activeElement)) close();
  });
  part(node, '.cover').addEventListener('click', event => {
    if (active === node && pinned) return close();
    open(node, true);
    // Au clavier, la lecture continue dans la carte ouverte.
    if (event.detail === 0) part(node, '.close-card').focus({preventScroll: true});
    if (phone.matches) requestAnimationFrame(() => node.scrollIntoView({block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth'}));
  });
  part(node, '.details').addEventListener('click', event => {
    if (active === node && !(event.target as Element).closest('.close-card')) pinned = true;
  });
  part(node, '.close-card').addEventListener('click', close);
  node.querySelectorAll<HTMLElement>('[data-slide]').forEach(dot =>
    dot.addEventListener('click', () => {
      clearInterval(turning);
      pinned = true;
      showSlide(node, Number(dot.dataset.slide));
    })
  );
}
document.addEventListener('click', event => {
  if (active && !(event.target as Element).closest('.node')) close();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') close();
});
document.querySelectorAll<HTMLElement>('[data-copy]').forEach(button =>
  button.addEventListener('click', async () => {
    const code = button.dataset.copy!;
    try {
      await navigator.clipboard.writeText(code);
      say(`Code ${code} copié !`);
    } catch {
      say(`Code promo : ${code}`);
    }
  })
);

const menu = document.querySelector('.menu-toggle') as HTMLElement,
  nav = document.getElementById('tdz-nav') as HTMLElement;
menu.addEventListener('click', () => menu.setAttribute('aria-expanded', String(nav.classList.toggle('open'))));

// Un ancien lien (« /#solo », « /#event=… ») ouvre toujours sa page : ce qui suit le # n'arrive pas au serveur.
if (location.pathname === '/' && location.hash.length > 1) location.replace('/lmu/' + location.search + location.hash);

export {};
