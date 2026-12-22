import type {RaceEvent} from '../types.ts';

// An official race is named as the game names it (Nathan 2026-12-22): « Special Event » in red, « Championnat » in orange
// for the races of a season (LMU championships, iRacing series).
export const officialBadge = (event: RaceEvent, css = 'official-badge') => {
  if (!event?.official) return '';
  const special = event.eventType === 'special';
  return `<span class="${css} is-official ${special ? 'is-special' : 'is-series'}" data-tip="${special ? 'Special Event du jeu, commun' : 'Course d’un championnat du jeu, commune'} à toutes les communautés : tu y vois les inscrits de toutes les tiennes.">${special ? 'Special Event' : 'Championnat'}</span>`;
};
