// The reads of a page's opening, started by front/game-context.ts before the page's own scripts have arrived.
import {chosenSite} from '../app-site.ts';
declare global {
  var __EM_LAUNCH_READS__: Record<string, Promise<Response>> | undefined;
}

// Each answer serves once: a later read of the same address goes to the server again.
export function takeLaunchRead(path: string) {
  const reads = globalThis.__EM_LAUNCH_READS__,
    answer = reads?.[path];
  if (answer) delete reads![path];
  return answer;
}

// The page has opened: an answer nobody asked for would be out of date later.
export function dropLaunchReads() {
  globalThis.__EM_LAUNCH_READS__ = undefined;
}

// The addresses only, never the answers. A visitor without access keeps none.
export function rememberLaunchReads(game: string, reads: {always: string[]; home: string[]} | null) {
  const site = chosenSite();
  try {
    if (reads) localStorage.setItem(`em_launch_${game}${site && `_${site}`}`, JSON.stringify(reads));
    else localStorage.removeItem(`em_launch_${game}${site && `_${site}`}`);
  } catch {}
}
