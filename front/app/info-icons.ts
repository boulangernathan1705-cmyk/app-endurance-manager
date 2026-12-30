// The line icons of a race's settings (calendar, page of a race, shared picture), and the weathers of an event.
export const ICONS: Record<string, string> = {
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  format: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6M12 2v3"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/>',
  tyres: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v5.5M12 15.5V21M3 12h5.5M15.5 12H21"/>',
  car: '<path d="M3 16v-3l2.5-5h13l2.5 5v3"/><path d="M3 16h18"/><circle cx="7.5" cy="16.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'
};
export const TILE_ICONS = {
  practice: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 14v7M10.2 11 3.5 9.5M13.8 11l6.7-1.5"/>',
  qualifying: '<circle cx="12" cy="14" r="7"/><path d="M12 10.5V14l2 1.5M10 3h4M12 3v4M18.5 7.5l1.5-1.5"/>',
  race: '<path d="M5 21V3"/><path d="M5 4h14v10H5z" fill="none"/><path d="M5 4h3.5v3.33H5zM12 4h3.5v3.33H12zM8.5 7.33H12v3.33H8.5zM15.5 7.33H19v3.33h-3.5zM5 10.67h3.5V14H5zM12 10.67h3.5V14H12z" fill="currentColor" stroke="none"/>'
};
export const WEATHERS = [
  ['random', '❓', 'Aléatoire'],
  ['sun', '☀️', 'Soleil'],
  ['cloud', '⛅', 'Nuageux'],
  ['overcast', '☁️', 'Couvert'],
  ['rain', '🌧️', 'Pluie']
];
export const lineIcon = (body: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const RACE_INFO_ICONS: Record<string, string> = {
  trackLimits: lineIcon('<path d="M4 12c3-6 13-6 16 0"/><path d="M3 16h18M3 20h18M6 16l2 4M11 16l2 4M16 16l2 4"/>'),
  tyres: lineIcon(
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>'
  ),
  grid: lineIcon(
    '<rect x="4" y="3" width="6" height="5" rx="1"/><rect x="14" y="7" width="6" height="5" rx="1"/><rect x="4" y="12" width="6" height="5" rx="1"/><rect x="14" y="16" width="6" height="5" rx="1"/>'
  ),
  fairShare: lineIcon('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M3.5 10.5h6M14.5 10.5h6M12 14.5V21"/>'),
  dry: lineIcon(
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
  ),
  mixed: lineIcon(
    '<path d="M8 4.5a3.5 3.5 0 0 1 5.6 1.6"/><path d="M4 7.5h1M6 3.5l.7.7"/><path d="M7 20a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.5A3.5 3.5 0 1 1 17 20Z"/>'
  ),
  rain: lineIcon('<path d="M7 15a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.5A3.5 3.5 0 1 1 17 15Z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>'),
  cloud: lineIcon('<path d="M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.5A3.5 3.5 0 1 1 17 18Z"/>'),
  drizzle: lineIcon('<path d="M7 15a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.5A3.5 3.5 0 1 1 17 15Z"/><path d="M9 19v1M15 19v1"/>'),
  storm: lineIcon('<path d="M7 15a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.5A3.5 3.5 0 1 1 17 15Z"/><path d="M13 14l-3 4h4l-3 4"/>')
};
RACE_INFO_ICONS.weather = RACE_INFO_ICONS.mixed;
