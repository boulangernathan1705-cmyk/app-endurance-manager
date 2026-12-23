// Canonical identities shared by the read-only LMU catalogue and the feedback API.
const norm = (value: unknown) =>
  String(value ?? '')
    .trim()
    .normalize('NFC')
    .toLowerCase();
export const raceTopic = (week: unknown, rank: unknown, race: {name?: string; title?: string; circuit?: string}): string =>
  JSON.stringify(['lmu', week, rank, norm(race.name || race.title), norm(race.circuit)]);
export const roundTopic = (
  season: {season?: unknown; startDate?: unknown} | null | undefined,
  series: {name?: string},
  round: {weekNumber?: unknown; weekStart?: unknown}
): string =>
  JSON.stringify([
    'champ',
    String(season?.season ?? season?.startDate ?? ''),
    norm(series.name),
    String(round.weekNumber ?? round.weekStart)
  ]);
export const timeAttackTopic = (c: {month?: unknown; sim?: unknown}): string => JSON.stringify(['ta', c.month, c.sim]);
