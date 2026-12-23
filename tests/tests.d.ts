// Réglages de types propres aux tests. Une réponse lue dans un test est acceptée telle quelle, sans préciser son contenu.
interface Response {
  json(): Promise<any>;
}
// Modules chargés dans le navigateur par leur adresse publique.
declare module '/front/*';
declare module '/shared/*';
