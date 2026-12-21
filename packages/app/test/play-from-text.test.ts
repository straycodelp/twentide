import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activationsOf, castingActivation } from '../src/shared/activation.ts';
import { remindersOf, ROLLS } from '../src/shared/reminders.ts';
import { readBlocks, readSpans } from '../src/shared/rich-text.ts';

interface Text { readonly desc?: string, readonly castingTime?: string }
const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.15.twentide.json', import.meta.url), 'utf8')) as {
  entries: Record<string, { kind: string, data?: { activation?: string }, text: { en: Text, it?: Text } }>
};
const all = Object.entries(srd.entries);
const textOf = (id: string) => ({ en: srd.entries[id]?.text.en.desc, it: srd.entries[id]?.text.it?.desc });

const rolls = (id: string, locale: 'en' | 'it' = 'en') => ROLLS.filter((r) => remindersOf(textOf(id), locale, r).length > 0);

describe('an entry’s text as blocks', () => {
  it('reads bold and italic, and leaves a lone star alone', () => {
    expect(readSpans('**Rage.** You cast *Bless*.')).toEqual([
      { text: 'Rage.', bold: true, italic: false },
      { text: ' You cast ', bold: false, italic: false },
      { text: 'Bless', bold: false, italic: true },
      { text: '.', bold: false, italic: false },
    ]);
    expect(readSpans('2 * 3')).toEqual([{ text: '2 * 3', bold: false, italic: false }]);
  });

  it('gathers lists and tables, and goes on with a broken line', () => {
    const blocks = readBlocks('Roll until your next \nturn.\n- one\n- two\n1. first\n| d4 | What |\n|---|---|\n| 1 | **A** |\nEnd.');
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'list', 'list', 'table', 'paragraph']);
    expect(blocks[0]).toMatchObject({ spans: [{ text: 'Roll until your next turn.' }] });
    expect(blocks[1]).toMatchObject({ ordered: false, items: [[{ text: 'one' }], [{ text: 'two' }]] });
    expect(blocks[3]).toMatchObject({ head: [[{ text: 'd4' }], [{ text: 'What' }]], rows: [[[{ text: '1' }], [{ text: 'A', bold: true }]]] });
  });

  it('leaves no markup in any SRD text', () => {
    const left = all.flatMap(([id, { text }]) =>
      [text.en.desc, text.it?.desc].flatMap((desc) => (/\*\*|^\s*\||\|---/m.test(JSON.stringify(readBlocks(desc ?? '')).replaceAll('\\n', '\n')) ? [id] : [])),
    );
    expect(left).toEqual([]);
  });
});

describe('what a feature or a spell takes of a turn', () => {
  it('trusts the entry, then its text', () => {
    expect(activationsOf('reaction', 'As a Bonus Action, …')).toEqual(['reaction']);
    expect(activationsOf(undefined, 'As a Bonus Action, you can … As a Magic action, you …')).toEqual(['action', 'bonus']);
    expect(activationsOf(undefined, 'Quando subisce danni, può utilizzare una reazione per ottenere resistenza.')).toEqual(['reaction']);
  });

  it('does not take a mention for a use', () => {
    for (const id of ['srd52:feature/fighter-action-surge', 'srd52:feature/fighter-tactical-shift', 'srd52:feature/barbarian-instinctive-pounce', 'srd52:feature/warrior-of-the-open-hand-fleet-step', 'srd52:feature/rogue-devious-strikes']) {
      expect(activationsOf(undefined, textOf(id).en ?? '?'), id).toEqual([]);
    }
  });

  it('agrees with the entries that say it', () => {
    const differ = all.flatMap(([id, { data, text }]) => {
      const read = activationsOf(undefined, text.en.desc ?? '');
      return data?.activation !== undefined && read.length > 0 && !read.some((a) => a === data.activation) ? [id] : [];
    });
    expect(differ).toEqual([]);
  });

  it('reads the same casting time in both languages', () => {
    const differ = all.flatMap(([id, { kind, text }]) => (kind === 'spell' && castingActivation(text.en.castingTime ?? '') !== castingActivation(text.it?.castingTime ?? '') ? [id] : []));
    expect(differ).toEqual([]);
    expect(castingActivation(srd.entries['srd52:spell/shield']?.text.en.castingTime ?? '')).toBe('reaction');
    expect(castingActivation(srd.entries['srd52:spell/healing-word']?.text.it?.castingTime ?? '')).toBe('bonus');
    expect(castingActivation('1 minute')).toBeNull();
  });
});

describe('reminders beside the rolls', () => {
  it('tells the rolls a condition touches, in both languages', () => {
    for (const locale of ['en', 'it'] as const) {
      expect(rolls('srd52:condition/poisoned', locale)).toEqual(['attack', 'check']);
      expect(rolls('srd52:condition/restrained', locale)).toEqual(['attack', 'save']);
      expect(rolls('srd52:condition/paralyzed', locale)).toEqual(['save']);
      expect(rolls('srd52:condition/blinded', locale)).toEqual(['attack', 'check']);
    }
  });

  it('leaves out the rolls of others', () => {
    for (const id of ['srd52:condition/charmed', 'srd52:feature/rogue-elusive', 'srd52:feature/monk-stunning-strike', 'srd52:feature/rogue-sneak-attack', 'srd52:feature/hunter-defensive-tactics', 'srd52:feature/metamagic-heightened-spell']) {
      expect(rolls(id), id).toEqual([]);
      expect(rolls(id, 'it'), id).toEqual([]);
    }
  });

  it('keeps the sentence without its title, whole across a broken line', () => {
    expect(remindersOf(textOf('srd52:condition/poisoned'), 'en', 'attack')).toEqual(['You have Disadvantage on attack rolls and ability checks.']);
    expect(remindersOf(textOf('srd52:feature/barbarian-danger-sense'), 'it', 'save')[0]).toMatch(/^Dispone di vantaggio nei tiri salvezza su Destrezza/);
    expect(remindersOf(textOf('srd52:feature/barbarian-reckless-attack'), 'en', 'attack')[0]).toMatch(/until the start of your next turn/);
  });

  it('reads an entry that is only in Italian', () => {
    const italian = 'Il guerriero dispone di vantaggio alle prove di Forza. Il bersaglio non ha vantaggio ai tiri salvezza.';
    expect(remindersOf({ it: italian }, 'en', 'check')).toEqual(['Il guerriero dispone di vantaggio alle prove di Forza.']);
    expect(remindersOf({ it: italian }, 'it', 'save')).toEqual([]);
  });

  it('tells the reader from a target in an Italian text that says "tu"', () => {
    const italian = 'Quando colpisci, la creatura ha Svantaggio ai tiri per colpire contro chiunque non sia tu. Hai Vantaggio ai tiri salvezza su Forza.';
    expect(remindersOf({ it: italian }, 'it', 'attack')).toEqual([]);
    expect(remindersOf({ it: italian }, 'it', 'save')).toEqual(['Hai Vantaggio ai tiri salvezza su Forza.']);
    expect(remindersOf({ it: 'Hai Vantaggio alle prove e ai tiri salvezza contro la paura.' }, 'it', 'check')).toHaveLength(1);
  });
});
