// « Apparence » (front/admin/look.ts) shows the real calendar in a frame, with the look being chosen. The draft goes
// through this tab's sessionStorage, shared by the page and its frame: nothing is sent before « Enregistrer ».
import type {Row, Session} from './types.ts';

const DRAFT = 'em-look-draft';
// '' on the real site; « membre » or « visiteur » in the frame.
export const previewView =
  typeof window === 'undefined' || window.parent === window ? '' : new URLSearchParams(location.search).get('apercu') || '';

export function saveDraft(draft: Row) {
  try {
    sessionStorage.setItem(DRAFT, JSON.stringify(draft));
  } catch {
    // Without storage the frame shows the saved look.
  }
}
function readDraft(): Row {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT) || '{}');
  } catch {
    return {};
  }
}
export function withDraft(community: Row): any {
  const {name, shortName, ...look} = readDraft();
  if (!name) return community;
  return {...community, name, shortName, appearance: {...community.appearance, ...look}};
}
// The frame shows this community alone, never the admin's main one; a visitor has no account.
export function previewSession(session: Session): Session {
  if (!previewView) return session;
  const shown = {...session, home: null, askHome: false, community: withDraft(session.community)};
  return (
    previewView === 'visiteur' ? {...shown, access: 'anonymous', user: null, permissions: [], communities: [], manager: false} : shown
  ) as Session;
}
export function onDraft(change: () => void) {
  if (previewView)
    addEventListener('storage', event => {
      if (event.key === DRAFT) change();
    });
}
