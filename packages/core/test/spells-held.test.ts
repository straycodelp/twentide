// The spells a picker leaves out, because the character has them from somewhere else.
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '../src/index.ts';
import { packs } from './session.ts';

const spell = (slug: string): string => `srd52:spell/${slug}`;
const cls = (slug: string): string => `srd52:class/${slug}`;
const INITIATE = 'srd52:feat/magic-initiate-cleric';
type RulesSpells = NonNullable<RulesCharacter['spells']>[string];
const list = (part: Partial<RulesSpells>): RulesSpells => ({ cantrips: [], known: [], prepared: [], ...part });

const make = (classes: Readonly<Record<string, number>>, extra: Partial<RulesCharacter> = {}): RulesCharacter => ({
  id: 'chr_1',
  species: 'srd52:species/dwarf',
  background: 'srd52:background/acolyte',
  abilities: { str: 10, dex: 14, con: 12, int: 16, wis: 16, cha: 16 },
  classes: Object.entries(classes).map(([slug, levels]) => ({ class: cls(slug), subclass: null, levels, hpRolls: Array.from({ length: levels }, () => 5) })),
  choices: { [`${INITIATE}/cantrips`]: [spell('sacred-flame')], [`${INITIATE}/level-1-spell`]: [spell('bless')] },
  ...extra,
});

const derive = (c: RulesCharacter) => srdEngine.derive(c, packs);
function caster(c: RulesCharacter, slug: string) {
  const found = derive(c).spellcasting.find((s) => s.class === cls(slug));
  if (!found) throw new Error(`no caster ${slug}`);
  return found;
}

describe('the spells held from elsewhere', () => {
  it('are named on the lists of the class, and stay in its pool', () => {
    const { cantrips, prepared } = caster(make({ cleric: 1 }), 'cleric');
    expect(cantrips?.held).toEqual([spell('sacred-flame')]);
    expect(prepared?.held).toEqual([spell('bless')]);
    expect(cantrips?.pool).toContain(spell('sacred-flame'));
  });

  it('do not name a pick made before, so it can still be seen and taken back', () => {
    const { cantrips } = caster(make({ cleric: 1 }, { spells: { [cls('cleric')]: list({ cantrips: [spell('sacred-flame')] }) } }), 'cleric');
    expect(cantrips?.chosen).toEqual([spell('sacred-flame')]);
    expect(cantrips?.held).toEqual([]);
  });

  it('are named on the choice of a feat when the class has them, its own picks apart', () => {
    const sheet = derive(make({ cleric: 1 }, { spells: { [cls('cleric')]: list({ cantrips: [spell('guidance')] }) } }));
    const choice = sheet.choices.find((c) => c.key === `${INITIATE}/cantrips`);
    expect(choice?.selected).toEqual([spell('sacred-flame')]);
    expect(choice?.held).toEqual([spell('guidance')]);
  });

  it('count between two classes, but never limit a spellbook', () => {
    const c = make({ sorcerer: 3, wizard: 3 }, { choices: {}, spells: { [cls('sorcerer')]: list({ cantrips: [spell('light')], prepared: [spell('shield')] }) } });
    const wizard = caster(c, 'wizard');
    expect(wizard.cantrips?.held).toEqual([spell('light')]);
    expect(wizard.prepared?.held).not.toContain(spell('light'));
    expect(wizard.known?.pool).toContain(spell('shield'));
    expect(wizard.known?.held).toEqual([]);
  });

  it('are empty on a choice that gives no spell', () => {
    const others = derive(make({ cleric: 1 })).choices.filter((c) => c.grants !== 'spell');
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((c) => c.held.length === 0)).toBe(true);
  });
});
