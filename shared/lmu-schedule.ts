// Starts of one round of an LMU Online Championship, from the forum's « Sessions start (UTC) » rules.
// A round opens at the season start hour (« 1400 UTC ») on its first day and lasts seven days: a start before that hour
// on the first day is the night at the end of the week, e.g. « Thursday & Tuesday (next day UTC): 0100 » after Monday
// (Nathan, 21/12/2026).
export interface StartRule {days?: number[]; times?: {h: number; min: number}[]}
export interface WeeklyRace {starts?: number[]; cadence?: string; scheduleSummary?: string; scheduleDays?: number[]}

const DAY = 86_400_000;
export const LMU_ROUND_OPENS_MINUTES = 14 * 60;
export function roundStartsFromRules(rules: StartRule[] | null | undefined, weekStart: number | string | null | undefined, opensMinutes = LMU_ROUND_OPENS_MINUTES): number[] {
  const anchor = typeof weekStart === 'number' ? weekStart : Date.parse(`${weekStart || ''}T00:00:00Z`);
  if (!Number.isFinite(anchor) || !Array.isArray(rules)) return [];
  const opens = anchor + (Number.isFinite(opensMinutes) ? opensMinutes : LMU_ROUND_OPENS_MINUTES) * 60_000;
  const starts = new Set<number>();
  for (let i = 0; i <= 7; i++) {
    const day = anchor + i * DAY, dow = new Date(day).getUTCDay();
    for (const rule of rules) {
      if (!(rule?.days || []).includes(dow)) continue;
      for (const time of rule.times || []) {
        if (!Number.isInteger(time?.h) || !Number.isInteger(time?.min)) continue;
        const at = day + (time.h * 60 + time.min) * 60_000;
        if (at >= opens && at < opens + 7 * DAY) starts.add(at);
      }
    }
  }
  return [...starts].sort((a, b) => a - b);
}
// The starts of an « Hebdo » race over its week: those the forum gives, else « every 3h from 0100 UTC » on its days. A race
// that starts every hour or more often has no start worth choosing: its frequency is enough.
export function weeklyRaceStarts(race: WeeklyRace | null | undefined, weekStart: number | string | null | undefined): number[] {
  const dated = (race?.starts || []).filter(Number.isFinite);
  if (dated.length) return [...dated].sort((a, b) => a - b);
  const every = String(race?.cadence || race?.scheduleSummary || '').match(/every\s+(\d+)\s*h\s+from\s+(\d{2}):?(\d{2})/i);
  if (!every || Number(every[1]) < 2 || !race?.scheduleDays?.length) return [];
  const times = [];
  for (let h = Number(every[2]); h < 24; h += Number(every[1])) times.push({h, min:Number(every[3])});
  // The Solo week turns at 10:00 UTC on Tuesday (docs/DECISIONS.md).
  return roundStartsFromRules([{days:race.scheduleDays, times}], weekStart, 600);
}
