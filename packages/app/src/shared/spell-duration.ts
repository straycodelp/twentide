// How long a spell lasts, read from the duration its text gives, in English or Italian.
import type { Lasts } from './EffectFields.tsx';

export interface SpellDuration {
  /** Null for hours and more: a rest or a hand ends them. */
  readonly rounds: number | null
  readonly at: 'start' | 'end'
  readonly lasts: Lasts
}

const ROUNDS_A_MINUTE = 10;
/** A short rest is an hour long, a long one eight. */
const SHORT_REST = 1;
const LONG_REST = 8;

const TIMED = /^(?:(?:concentration|concentrazione), *)?(?:(?:up to|fino a) +)?(\d+) +(rounds?|minut[eosi]|minutes|hours?|or[ae]|days?|giorn[oi])$/i;
const UNTIL_ENDED = /^(until dispelled|finch[eé] non viene dissolto|fino a (che non viene )?dissolto)/i;
const END_OF_TURN = /(the end of your next turn|(fine|termine) del (suo |tuo )?(turno successivo|prossimo turno))/i;

/** What the text says, or null when it does not last or cannot be read. `desc` says at which end of a turn one round stops. */
export function readDuration(duration: string | undefined, desc = ''): SpellDuration | null {
  const text = duration?.trim() ?? '';
  if (UNTIL_ENDED.test(text)) return { rounds: null, at: 'start', lasts: 'removed' };
  const [, count, unit = ''] = TIMED.exec(text) ?? [];
  const n = Number(count);
  if (!(n > 0)) return null;
  if (/^round/i.test(unit)) return { rounds: n, at: n === 1 && END_OF_TURN.test(desc) ? 'end' : 'start', lasts: 'shortRest' };
  if (/^minut/i.test(unit)) return { rounds: n * ROUNDS_A_MINUTE, at: 'start', lasts: 'shortRest' };
  const hours = /^(hour|or)/i.test(unit) ? n : Infinity;
  return { rounds: null, at: 'start', lasts: hours <= SHORT_REST ? 'shortRest' : hours <= LONG_REST ? 'longRest' : 'removed' };
}
