// Older browsers (Safari before 15.4, 2022) lack these: the site's modules use them, so add them first.
(() => {
  const add = (target: object, name: string, value: unknown) => {
    if (!(name in target)) Object.defineProperty(target, name, {value, writable: true, configurable: true});
  };
  function at(this: any, index: number) {
    const length = this.length >>> 0,
      i = Math.trunc(index) || 0,
      k = i < 0 ? length + i : i;
    return k < 0 || k >= length ? undefined : this[k];
  }
  function findLastIndex(this: any[], test: (...args: any[]) => unknown, self: unknown) {
    for (let i = (this.length >>> 0) - 1; i >= 0; i--) if (test.call(self, this[i], i, this)) return i;
    return -1;
  }
  function findLast(this: any[], test: (...args: any[]) => unknown, self: unknown) {
    const i = findLastIndex.call(this, test, self);
    return i < 0 ? undefined : this[i];
  }
  add(Array.prototype, 'at', at);
  add(String.prototype, 'at', function (this: string, index: number) {
    return at.call(String(this), index);
  });
  add(Array.prototype, 'findLast', findLast);
  add(Array.prototype, 'findLastIndex', findLastIndex);
  add(Object, 'hasOwn', (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key));
  add(String.prototype, 'replaceAll', function (this: string, search: string | RegExp, value: string) {
    return search instanceof RegExp ? this.replace(search, value) : this.split(search).join(value);
  });
  // The site only clones plain API data (no dates, maps or functions).
  add(globalThis, 'structuredClone', (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value))));
})();

// The site had an English version until December 2026: forget the language kept by the browser.
try {
  globalThis.localStorage?.removeItem('endurance_manager_locale');
} catch {}

// A navigation can overlap a deployment that removes the old fingerprinted
// CSS. The stable alias is intentionally not cached long-term. Listen before
// stylesheets are parsed; retry only these known same-origin assets, once.
globalThis.document?.addEventListener(
  'error',
  event => {
    const link = event.target as HTMLLinkElement | null;
    if (link?.tagName !== 'LINK' || link.rel !== 'stylesheet') return;
    const name = /^\/assets\/css\/([a-z-]+)-[a-f0-9]{24}\.css$/.exec(link.getAttribute('href') || '')?.[1];
    if (!name || link.getAttribute('data-em-css-fallback') !== `/${name}.css`) return;
    link.removeAttribute('data-em-css-fallback');
    link.href = `/${name}.css`;
  },
  true
);

// Même cas pour le script de la page (scripts/bundle.ts) : la recharger une fois donne celui de la nouvelle version.
globalThis.document?.addEventListener(
  'error',
  event => {
    const script = event.target as HTMLScriptElement | null;
    if (script?.tagName !== 'SCRIPT' || !(script.getAttribute('src') || '').startsWith('/assets/js/')) return;
    try {
      if (sessionStorage.getItem('em_reloaded_script') === script.src) return;
      sessionStorage.setItem('em_reloaded_script', script.src);
    } catch {
      return;
    }
    location.reload();
  },
  true
);
