// Un temps au tour, en millisecondes entières, avec l'identifiant de son auteur.
export interface Lap {
  id: string | number;
  ms: number;
}

// Simulators whose challenge can be split into categories, one ranking each. LMP2 is one category here: ELMS and WEC
// cars are not told apart in a Time Attack.
export const TIME_ATTACK_CATEGORIES: Record<string, string[]> = {
  lmu: ['Hypercar', 'LMP2', 'LMP3', 'GT3', 'GTE']
};

// Lap times are integer milliseconds, not decimal seconds.
// Six digits for M:SS.mmm, seven for MM:SS.mmm. Partial input is displayed progressively.
export function formatLapInput(value: unknown): string {
  const digits = String(value ?? '').replace(/[^0-9]/g, '');
  if (digits.length > 7) return digits; // Keep overlong input visible; validation must reject it, not truncate a lap.
  const minutes = digits.length === 7 ? 2 : 1;
  return (
    digits.slice(0, minutes) +
    (digits.length > minutes ? ':' + digits.slice(minutes, minutes + 2) : '') +
    (digits.length > minutes + 2 ? '.' + digits.slice(minutes + 2) : '')
  );
}
export function parseLap(value: unknown): number | null {
  const match = /^(\d{1,2}):([0-5]\d)[.,](\d{3})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const ms = Number(match[1]) * 60000 + Number(match[2]) * 1000 + Number(match[3]);
  return ms > 0 ? ms : null;
}
export function lapLabel(ms: number): string {
  return Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + '.' + String(ms % 1000).padStart(3, '0');
}
export function rankLaps<Entry extends Lap>(entries: Entry[]) {
  const sorted = [...entries].sort((a, b) => a.ms - b.ms || String(a.id).localeCompare(String(b.id)));
  return sorted.map((entry, index) => ({
    ...entry,
    rank: index && entry.ms === sorted[index - 1].ms ? sorted.findIndex(item => item.ms === entry.ms) + 1 : index + 1,
    gap: entry.ms - sorted[0].ms,
    relative: index ? entry.ms - sorted[index - 1].ms : null
  }));
}
