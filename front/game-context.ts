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

  const applyLabel = () => {
    const label = document.getElementById('game-context-label');
    if (label) label.textContent = labels[game];
    document.title = `${labels[game]} — ENDURANCE MANAGER`;
  };

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', applyLabel, {once: true});
  else applyLabel();
})();
