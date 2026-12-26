// What can pay for something, one to pick: a spell slot, a use, nothing.
import type { Character, DerivedSheet } from '@twentide/core';
import type { Translate } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';

const MAX_LEVEL = 9;

export interface Way {
  readonly key: string
  readonly label: string
  readonly pay: Record<string, unknown> | null
}

/** The slots left of level `least` or higher, and the Pact slot. */
export function slotWays(character: Character, sheet: DerivedSheet, least: number, t: Translate): Way[] {
  const ways: Way[] = [];
  for (let level = least; level <= MAX_LEVEL; level++) {
    const left = (sheet.spellSlots[level - 1] ?? 0) - (character.slots.used[String(level)] ?? 0);
    if (left > 0) ways.push({ key: `slot:${level}`, label: t('cast.slot', { level: String(level), left: String(left) }), pay: { slot: level } });
  }
  const pact = sheet.pactSlots;
  if (pact && pact.level >= least && pact.count - character.slots.pactUsed > 0) {
    ways.push({ key: 'pact', label: t('cast.pact', { level: String(pact.level), left: String(pact.count - character.slots.pactUsed) }), pay: { pact: true } });
  }
  return ways;
}

/** The level of the slot a way takes; null for one that takes none. */
export function slotOf(sheet: DerivedSheet, way: Way | undefined): number | null {
  if (!way?.pay) return null;
  if ('slot' in way.pay) return Number(way.pay['slot']);
  return 'pact' in way.pay ? (sheet.pactSlots?.level ?? null) : null;
}

export function PayWays({ name, title, ways, picked, onPick }: {
  readonly name: string
  readonly title: string
  readonly ways: readonly Way[]
  readonly picked: string | undefined
  readonly onPick: (key: string) => void
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-semibold text-foreground">{title}</legend>
      {ways.map((w) => (
        <label key={w.key} className={cn('m-0 flex min-h-12 cursor-pointer flex-row items-center gap-3 rounded-md border px-3 text-base', w.key === picked ? 'border-primary bg-primary/10' : 'border-border')}>
          <input type="radio" className="size-5 min-h-0 accent-primary" name={`pay-${name}`} checked={w.key === picked} onChange={() => onPick(w.key)} />
          {w.label}
        </label>
      ))}
    </fieldset>
  );
}
