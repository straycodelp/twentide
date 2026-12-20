// A multiattack counts the attacks its first sentence names. The vendor's data take off the one an action may replace
// ("makes three Rend attacks. It can replace one attack…" counts two) and drop an attack of a list; this puts them back.
import type { Draft } from './from-engine.ts';

const NUMBERS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const ATTACKS = /\b(one|two|three|four|five|six|seven|eight) ([A-Z][\w' -]*?) attacks?\b/g;

interface Counted {
  readonly action?: string;
  readonly name?: string;
  readonly count: number | string;
}

const slugOf = (name: string): string => name.toLowerCase().replaceAll("'", '').replaceAll(' ', '-');

/** The counts only grow, and only for an action the monster has. */
export function withTextCounts(draft: Draft): Draft {
  const actions = draft.data['actions'] as readonly ({ key: string; multiattack?: readonly Counted[] } & Record<string, unknown>)[] | undefined;
  const text = draft.text['en']?.['actions.multiattack.desc'];
  const own = actions?.find((a) => a.multiattack !== undefined);
  if (!actions || !own || text === undefined) return draft;
  const first = text.split('. ')[0] ?? '';
  const named = [...first.matchAll(ATTACKS)].flatMap((m) => {
    const key = slugOf(m[2] ?? '');
    return actions.some((a) => a.key === key) ? [{ key, count: NUMBERS[m[1] ?? ''] ?? 0 }] : [];
  });
  let counted: readonly Counted[] = own.multiattack ?? [];
  for (const { key, count } of named) {
    const at = counted.findIndex((c) => c.action === key);
    if (at < 0) counted = [...counted, { action: key, count }];
    else if (typeof counted[at]?.count === 'number' && (counted[at]?.count as number) < count) {
      counted = counted.map((c, i) => (i === at ? { ...c, count } : c));
    }
  }
  if (counted === own.multiattack) return draft;
  return { ...draft, data: { ...draft.data, actions: actions.map((a) => (a === own ? { ...a, multiattack: counted } : a)) } };
}
