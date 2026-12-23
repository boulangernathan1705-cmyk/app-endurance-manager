// Un script chargé à la demande porte une empreinte dans son nom : si une nouvelle version du site est en ligne, il
// n'existe plus. La page se recharge alors une fois pour prendre cette version (ajouté par scripts/bundle.ts).
export async function lazyLoad<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (await newVersionOnline()) {
      location.reload();
      return new Promise<T>(() => {});
    }
    throw error;
  }
}

async function newVersionOnline() {
  const build = document.querySelector('meta[name="em-build"]')?.content;
  if (!build) return false;
  try {
    const response = await fetch('/front/version.json', {cache: 'no-store'});
    const online = response.ok ? (await response.json()).build : build;
    if (typeof online !== 'string' || !online || online === build || sessionStorage.getItem('em_reloaded_for') === online) return false;
    sessionStorage.setItem('em_reloaded_for', online);
    return true;
  } catch {
    return false;
  }
}
