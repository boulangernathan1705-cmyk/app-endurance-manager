(() => {
  // The events calendar (/events/) is the same for every sim: it keeps the one the pilot chose, LMU otherwise.
  const events = /^\/events\/?$/i.test(location.pathname);
  const remembered = /(?:^|;\s*)em_sim=(lmu|iracing)(?:;|$)/.exec(document.cookie)?.[1];
  // A race's own address: the server says its simulator (server/link-preview.ts). « / » and Time Attack: the one chosen.
  const own = /^\/(?:c\/.*|time-attack\/?)?$/i.test(location.pathname);
  const given = document.documentElement.dataset.game;
  const game =
    events || own
      ? given === 'iracing' || given === 'lmu'
        ? given
        : remembered || 'lmu'
      : location.pathname.startsWith('/iracing')
        ? 'iracing'
        : 'lmu';
  const labels: Record<string, string> = {lmu: 'Le Mans Ultimate', iracing: 'iRacing'};
  (globalThis as any).__ENDURANCE_GAME__ = game;
  document.documentElement.dataset.game = game;
  // Remembers the simulator the pilot chose: next time, the home page sends them straight here
  // (the logo also leads there; the navigation bar switches between simulators).
  // The events calendar (every sim), the « Accueil » and a shared race are not a choice: « Endurance » asks for it then.
  const chosen = /(?:^|;\s*)em_sim=/.test(document.cookie);
  if (!events && (chosen || (!own && !/^#(solo|event=|accueil|time-attack)/i.test(location.hash)))) {
    try {
      document.cookie = `em_sim=${game}; path=/; max-age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
    } catch {}
  }

  // The installed app on another of his communities, the frame of « Apparence » (front/app-site.ts), or « Voir comme »
  // (front/view-as.ts).
  let site = '',
    role = '';
  try {
    if (parent !== window && /[?&]apercu=/.test(location.search))
      site = /[?&]commu=([a-z0-9-]{1,40})(?:&|$)/.exec(location.search)?.[1] || '';
    else if (sessionStorage.getItem('em_view') && !/[?&]dans=/.test(location.search)) {
      const view = JSON.parse(sessionStorage.getItem('em_view')!);
      site = view.slug;
      role = view.role;
    } else if ((navigator as Navigator & {standalone?: boolean}).standalone === true || matchMedia('(display-mode: standalone)').matches) {
      // Opened by a notification (sw.ts): its community is the one shown from now on.
      const opened = /[?&]dans=([a-z0-9-]{1,40})(?=&|$)/.exec(location.search);
      if (opened) {
        sessionStorage.removeItem('em_view');
        sessionStorage.setItem('em_site', opened[1]);
        history.replaceState(null, '', location.pathname + location.search.replace(opened[0], '').replace(/^&/, '?') + location.hash);
      }
      site = sessionStorage.getItem('em_site') || '';
    }
  } catch {}
  // What the page read when it last opened (front/app/launch-reads.ts) is asked right now, before its styles and scripts.
  const reads: Record<string, Promise<Response>> = {};
  const read = (path: string) => {
    if (!path.startsWith('/api/') || path in reads) return;
    reads[path] = fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {Accept: 'application/json', ...(site ? {'X-EM-Community': site} : {}), ...(role ? {'X-EM-View': role} : {})}
    });
    reads[path].catch(() => {});
  };
  globalThis.__EM_LAUNCH_READS__ = reads;
  read('/api/session?crewRequests=1');
  try {
    const saved = JSON.parse(localStorage.getItem(`em_launch_${game}${site && `_${site}`}`) || '{}');
    const home = /^(?:#accueil)?$/i.test(location.hash) && /^\/(?:(?:events|lmu|iracing)\/?)?$/i.test(location.pathname);
    for (const path of [...(saved.always || []), ...(home ? saved.home || [] : [])]) {
      if (path === '/api/participants') continue;
      read(String(path));
    }
  } catch {}

  const applyLabel = () => {
    const label = document.getElementById('game-context-label');
    if (label) label.textContent = labels[game];
    document.title = `${labels[game]} — ENDURANCE MANAGER`;
  };

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', applyLabel, {once: true});
  else applyLabel();
})();
