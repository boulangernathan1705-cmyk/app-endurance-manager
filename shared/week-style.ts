// The two styles of the picture of the week (front/app/share-week.ts), one per community (Administration → Apparence).
export const WEEK_STYLES = {bandes: 'Bandes', mosaique: 'Mosaïque'};
export type WeekStyle = keyof typeof WEEK_STYLES;
export const isWeekStyle = (value: unknown): value is WeekStyle => typeof value === 'string' && Object.hasOwn(WEEK_STYLES, value);
export const weekStyle = (value: unknown): WeekStyle => (isWeekStyle(value) ? value : 'bandes');
