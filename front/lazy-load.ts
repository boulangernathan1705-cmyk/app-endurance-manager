// Un script chargé à la demande porte une empreinte dans son nom : si une nouvelle version du site est en ligne, il
// n'existe plus. La page se recharge alors une fois pour prendre cette version (ajouté par scripts/bundle.ts), sauf si
// une saisie est en cours : un message le dit, rien n'est perdu.
export async function lazyLoad<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    const online = await newVersionOnline();
    if (!online) throw error;
    if (isBusy()) throw new Error('Une nouvelle version du site est en ligne. Termine ta saisie, puis recharge la page.', {cause: error});
    sessionStorage.setItem('em_reloaded_for', online);
    location.reload();
    return new Promise<T>(() => {});
  }
}

// Les champs modifiés encore à l'écran, et ce que la page elle-même sait en cours (front/app/auto-refresh.ts).
const edited = new Set<any>();
globalThis.document?.addEventListener('input', event => edited.add(event.target), true);
let pageIsBusy = () => false;
export const setBusyCheck = (check: () => boolean) => {
  pageIsBusy = check;
};
const isBusy = () => pageIsBusy() || [...edited].some(field => field.isConnected);

async function newVersionOnline() {
  const build = document.querySelector('meta[name="em-build"]')?.content;
  if (!build) return '';
  try {
    const response = await fetch('/front/version.json', {cache: 'no-store'});
    const online = response.ok ? (await response.json()).build : build;
    return typeof online === 'string' && online !== build && sessionStorage.getItem('em_reloaded_for') !== online ? online : '';
  } catch {
    return '';
  }
}
