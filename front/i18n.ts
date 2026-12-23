const STORAGE_KEY = 'endurance_manager_locale';
const SUPPORTED = new Set(['fr', 'en']);

const FR_NORMALIZE = new Map(
  Object.entries({
    'Special event': 'Événement spécial',
    'Ajouter un évènement': 'Ajouter un événement',
    'Autre pilote · pseudo manuel': 'Autre pilote · saisie manuelle',
    'Pilote souhaité': 'Coéquipier souhaité',
    'Pseudo du pilote souhaité': 'Pseudo du coéquipier souhaité',
    'Les dates et heures sont saisies en heure de Paris.': 'Les dates et heures sont saisies à l’heure de Paris.',
    'Vue réelle du bouton Ajouter un évènement': 'Vue réelle du bouton Ajouter un événement',
    'Commence par « Ajouter un évènement ».': 'Commence par « Ajouter un événement ».'
  })
);

const FR_PATTERNS: [RegExp, (found: string[]) => string][] = [
  [/^(\d+) pilote\(s\) disponible\(s\)$/u, ([, n]) => `${n} pilote${n === '1' ? '' : 's'} disponible${n === '1' ? '' : 's'}`]
];

type EnglishText = (core: string) => string;
let translateEnglish: EnglishText | null = null,
  englishPromise: Promise<EnglishText | null> | null = null;
function loadEnglish() {
  return (
    englishPromise ||
    (englishPromise = import('./i18n-en.ts')
      .then(mod => {
        translateEnglish = mod.translateEnglishCore;
        return translateEnglish;
      })
      .catch(error => {
        englishPromise = null;
        console.warn('English translation unavailable', error);
        return null;
      }))
  );
}
// Keep this module strictly synchronous (no top-level await: WebKit stalls shared async ES module graphs).
export function ensureEnglishLoaded() {
  return loadEnglish();
}

export function getLocale(): string {
  try {
    const value = globalThis.localStorage?.getItem(STORAGE_KEY);
    return value && SUPPORTED.has(value) ? value : 'fr';
  } catch {
    return 'fr';
  }
}
export function setLocale(locale: string) {
  const value = SUPPORTED.has(locale) ? locale : 'fr';
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, value);
  } catch {}
  return value;
}
export function localeTag(locale = getLocale()) {
  return locale === 'en' ? 'en-GB' : 'fr-FR';
}
function translateCore(core: string, locale: string): string {
  if (locale === 'fr') {
    const normal = FR_NORMALIZE.get(core);
    if (normal !== undefined) return normal;
    for (const [pattern, replacer] of FR_PATTERNS) {
      const found = core.match(pattern);
      if (found) return replacer(found);
    }
    return core;
  }
  return translateEnglish ? translateEnglish(core) : core;
}
export function translateTextForLocale(value: unknown, locale = getLocale()) {
  const source = String(value ?? '');
  if (!source.trim()) return source;
  const match = source.match(/^(\s*)([\s\S]*?)(\s*)$/u),
    leading = match?.[1] || '',
    core = match?.[2] || source,
    trailing = match?.[3] || '';
  const translated = translateCore(core, locale);
  return translated === core ? source : `${leading}${translated}${trailing}`;
}
function translateTextNode(node: any, locale: string) {
  const parent = node.parentElement;
  if (!parent || parent.closest('[data-i18n-ignore],.account-name,script,style,code,pre,textarea')) return;
  const translated = translateTextForLocale(node.nodeValue, locale);
  if (translated !== node.nodeValue) node.nodeValue = translated;
}
function translateAttributes(element: any, locale: string) {
  if (!(element instanceof Element) || element.closest('[data-i18n-ignore]')) return;
  for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
    if (!element.hasAttribute(name)) continue;
    const current = element.getAttribute(name),
      translated = translateTextForLocale(current, locale);
    if (translated !== current) element.setAttribute(name, translated);
  }
}
function translateTree(root: any, locale: string) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root, locale);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) translateAttributes(root, locale);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) translateTextNode(node, locale);
    else translateAttributes(node, locale);
    node = walker.nextNode();
  }
}
function installStyles() {
  if (document.getElementById('endurance-language-style')) return;
  const style = document.createElement('style');
  style.id = 'endurance-language-style';
  style.textContent =
    '.language-toggle{position:relative;z-index:120;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:40px;height:40px;padding:0;border:1px solid rgba(88,113,118,.72);border-radius:11px;background:rgba(12,18,21,.92);color:#f4f7f6;box-shadow:0 8px 22px rgba(0,0,0,.18);font-size:20px;line-height:1;cursor:pointer}.language-toggle:hover,.language-toggle:focus-visible{border-color:rgba(113,211,216,.9);transform:translateY(-1px)}.account-bar>.language-toggle{margin-right:8px}.legal-header>.language-toggle{position:absolute;top:16px;right:16px}body>.language-toggle{position:fixed;top:12px;right:12px}@media(max-width:700px){.language-toggle{width:36px;height:36px;border-radius:10px;font-size:18px}.account-bar>.language-toggle{margin-right:6px}.legal-header>.language-toggle{top:18px;right:12px}}';
  document.head.append(style);
}
function mountToggle(locale: string) {
  if (document.querySelector('[data-language-toggle]')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'language-toggle';
  button.dataset.languageToggle = 'true';
  button.dataset.i18nIgnore = 'true';
  button.textContent = locale === 'en' ? '🇫🇷' : '🇬🇧';
  button.setAttribute('aria-label', locale === 'en' ? 'Switch site to French' : 'Passer le site en anglais');
  button.title = locale === 'en' ? 'Français' : 'English';
  button.addEventListener('click', () => {
    setLocale(locale === 'en' ? 'fr' : 'en');
    location.reload();
  });
  const accountBar = document.querySelector('.account-bar');
  if (accountBar) accountBar.prepend(button);
  else {
    const legalHeader = document.querySelector('.legal-header');
    if (legalHeader) legalHeader.append(button);
    else document.body.append(button);
  }
}
function installNativeDialogTranslation(locale: string) {
  if (locale !== 'en' || typeof globalThis.confirm !== 'function' || (globalThis as any).__enduranceTranslatedConfirm) return;
  const nativeConfirm = globalThis.confirm.bind(globalThis);
  globalThis.confirm = message => nativeConfirm(translateTextForLocale(message, 'en'));
  (globalThis as any).__enduranceTranslatedConfirm = true;
}
function initialiseBrowserI18n() {
  const locale = getLocale();
  document.documentElement.lang = locale;
  installStyles();
  mountToggle(locale);
  installNativeDialogTranslation(locale);
  if (locale === 'en') void import('./i18n-content.ts').catch(error => console.warn('Extended translation unavailable', error));
  const apply = () => {
    document.title = translateTextForLocale(document.title, locale);
    translateTree(document.body, locale);
  };
  if (locale === 'en')
    void loadEnglish().then(ready => {
      if (ready) apply();
    });
  else apply();
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') translateTextNode(record.target, locale);
      else if (record.type === 'attributes') translateAttributes(record.target, locale);
      else for (const node of record.addedNodes) translateTree(node, locale);
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'title', 'placeholder', 'alt']
  });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialiseBrowserI18n, {once: true});
  else initialiseBrowserI18n();
}
