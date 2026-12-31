import type {Registration} from './types.ts';

// An event has one server password. One confirmed round grants access, a skipped round never does.
export function confirmedRound(reg: Registration, index: number) {
  return reg.status !== 'unavailable' && !reg.waitlistPosition && !reg.roundWaitlist?.[index] && !reg.roundChoices?.[index]?.skip;
}

export function hasPlace(reg: Registration, rounds: unknown[] = []) {
  return rounds.length ? rounds.some((_, i) => confirmedRound(reg, i)) : confirmedRound(reg, 0);
}
