// From 0.4.7 the plugin CI marks the checked PUBLIC package. Older releases predate the split.
export function assertPublicPlugin(info: any) {
  if (!info || !/^\d+\.\d+\.\d+$/.test(info.version || '')) throw new Error('Version de plugin invalide');
  const [major, minor, patch] = info.version.split('.').map(Number);
  const split = major > 0 || minor > 4 || (minor === 4 && patch >= 7);
  if ((split || info.edition !== undefined) && info.edition !== 'PUBLIC')
    throw new Error('Publication refusée : seule l’édition PUBLIC du plugin est autorisée sur le site.');
}
