// Aide à la vérification TypeScript (npm run typecheck), jamais envoyé au navigateur.
// Le site lit ses propres pages : un élément trouvé par sélecteur est accepté tel quel, sans préciser son type.
interface ParentNode {
  querySelector(selectors: string): any;
  querySelectorAll(selectors: string): NodeListOf<any>;
}
interface Document {
  getElementById(elementId: string): any;
}
interface Element {
  closest(selectors: string): any;
}
// La cible d'un événement est toujours, ici, un élément de la page.
interface EventTarget {
  append?: any;
  checked?: any;
  closest?: any;
  dataset?: any;
  disabled?: any;
  elements?: any;
  files?: any;
  form?: any;
  getAttribute?: any;
  id?: any;
  isConnected?: any;
  matches?: any;
  name?: any;
  open?: any;
  querySelector?: any;
  remove?: any;
  selectionStart?: any;
  setCustomValidity?: any;
  setSelectionRange?: any;
  tagName?: any;
  type?: any;
  validity?: any;
  value?: any;
}
// Les champs d'un formulaire se lisent par leur nom : form.elements.eventName.
interface HTMLFormControlsCollection {
  [name: string]: any;
}
// Annonces entre les modules du site (front/app/core).
interface DocumentEventMap {
  'endurance:render': CustomEvent<{page?: string; eventId?: string | null; list?: string}>;
  'endurance:nav': CustomEvent<undefined>;
}
