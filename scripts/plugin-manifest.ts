// Signed update manifest of the SimHub plugin (manifeste.json, written by the plugin CI once Nathan has a signing key).
// Returns the text to serve next to the DLL, unchanged: the plugin checks the signature itself with its public key.
// Refused here when it does not describe exactly the DLL served, e.g. one left over from an older version.
const MAX_MANIFEST = 64 * 1024; // UpdateTrust.MaxManifest in the plugin
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function refuse(reason: string): never {
  throw new Error(`connectors/simhub-plugin/v0/manifeste.json : ${reason}.`);
}

function parse(text: string, reason: string): Record<string, any> {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    refuse(reason);
  }
  if (!value || typeof value !== 'object') refuse(reason);
  return value;
}

export function checkedPluginManifest(source: string, {version, size, sha256}: {version: string; size: number; sha256: string}): string {
  if (Buffer.byteLength(source) > MAX_MANIFEST) refuse('fichier trop gros pour le plugin (64 Ko au plus)');
  const text = source.replace(/^\uFEFF/, '');
  const {payload, signature, cle} = parse(text, 'fichier illisible');
  if (typeof cle !== 'string' || !cle) refuse('clé de signature non indiquée');
  if (![payload, signature].every(value => typeof value === 'string' && value && BASE64.test(value)))
    refuse('contenu ou signature illisible');
  if (Buffer.from(signature, 'base64').length !== 64) refuse('signature de mauvaise longueur');
  const signed = parse(Buffer.from(payload, 'base64').toString('utf8'), 'contenu signé illisible');
  if (signed.product !== 'EnduranceManager.SimHub' || signed.channel !== 'stable') refuse('signé pour un autre produit ou un autre canal');
  if (signed.version !== version) refuse(`signé pour la version ${signed.version}, la DLL est en ${version}`);
  if (signed.size !== size || String(signed.sha256).toLowerCase() !== sha256.toLowerCase())
    refuse('ne correspond pas à la DLL (taille ou empreinte)');
  return text;
}
