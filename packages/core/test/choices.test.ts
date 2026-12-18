// What is still to choose, as the engine lists it, and the picks through the pipeline.
import { describe, expect, it } from 'vitest';
import { srdEngine, type ChoiceSheet, type DerivedSheet, type RulesCharacter } from '../src/index.ts';
import { campaign, create, HERO, packs, withHero, alice, type Session } from './session.ts';

const level = (cls: string, levels: number, extra: Partial<RulesCharacter> = {}): RulesCharacter => ({
  id: 'chr_1',
  species: 'srd52:species/human',
  background: 'srd52:background/sage',
  abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
  classes: [{ class: `srd52:class/${cls}`, subclass: null, levels, hpRolls: Array.from({ length: levels }, () => 6) }],
  ...extra,
});

const derive = (c: RulesCharacter) => srdEngine.derive(c, packs);
const choice = (sheet: DerivedSheet, key: string): ChoiceSheet => {
  const found = sheet.choices.find((c) => c.key === key);
  if (!found) throw new Error(`no choice ${key}`);
  return found;
};

describe('the choices on the sheet', () => {
  it('lists a class’s skills with the entry that names each option', () => {
    const skills = choice(derive(level('rogue', 1)), 'srd52:class/rogue/rogue-proficiency-1');
    expect(skills).toMatchObject({ source: 'srd52:class/rogue', grants: 'proficiency', choose: 4, selected: [], remaining: 4 });
    expect(skills.options).toContainEqual({ value: 'skill:stealth', entry: 'srd52:skill/stealth', met: true });
  });

  it('counts a pick and names the skills of expertise and the languages by their entries', () => {
    const sheet = derive(level('rogue', 1, { choices: { 'srd52:class/rogue/rogue-proficiency-1': ['skill:stealth', 'skill:acrobatics', 'skill:insight', 'skill:perception'] } }));
    expect(choice(sheet, 'srd52:class/rogue/rogue-proficiency-1')).toMatchObject({ remaining: 0 });
    expect(choice(sheet, 'srd52:feature/rogue-expertise/expertise').options).toContainEqual({ value: 'stealth', entry: 'srd52:skill/stealth', met: true });
    expect(choice(sheet, 'srd52:rule/languages/standard').options).toContainEqual({ value: 'dwarvish', entry: 'srd52:language/dwarvish', met: true });
  });

  it('gives an ability bonus its value and no entry', () => {
    const sheet = derive(level('fighter', 1, { choices: { 'srd52:background/sage/ability-increase': ['srd52:trait/sage-ability-2-1'] } }));
    const plus2 = sheet.choices.find((c) => c.grants === 'abilityBonus' && c.value === 2);
    expect(plus2?.options.map((o) => o.entry)).toEqual(plus2?.options.map(() => null));
  });

  it('marks an invocation whose level is not reached', () => {
    const invocations = choice(derive(level('warlock', 1)), 'srd52:feature/warlock-eldritch-invocations/option');
    expect(invocations.options.find((o) => o.value === 'srd52:feature/invocation-armor-of-shadows')?.met).toBe(true);
    expect(invocations.options.some((o) => !o.met)).toBe(true);
  });

  it('counts the improvements and offers the feats whose prerequisites are met', () => {
    const weak = { str: 10, dex: 10, con: 13, int: 12, wis: 10, cha: 8 };
    const fighter = derive(level('fighter', 4, { abilities: weak }));
    expect(fighter.improvements).toMatchObject({ available: 1, used: 0 });
    expect(fighter.improvements.feats).toContain('srd52:feat/alert');
    expect(fighter.improvements.feats).not.toContain('srd52:feat/grappler');
    expect(fighter.improvements.feats).not.toContain('srd52:feat/ability-score-improvement');
    expect(fighter.improvements.feats).not.toContain('srd52:feat/boon-of-fate');
    expect(fighter.improvements.feats).toContain('srd52:feat/archery');
    expect(derive(level('wizard', 4, { abilities: weak })).improvements.feats).not.toContain('srd52:feat/archery');
    const strong = derive(level('fighter', 4, { choices: { feats: ['srd52:feat/alert'] } }));
    expect(strong.improvements).toMatchObject({ available: 1, used: 1 });
    expect(strong.improvements.feats).toContain('srd52:feat/grappler');
    expect(strong.improvements.feats).not.toContain('srd52:feat/alert');
  });

  it('says which classes are due a subclass', () => {
    expect(derive(level('fighter', 2)).subclassDue).toEqual([]);
    expect(derive(level('fighter', 3)).subclassDue).toEqual(['srd52:class/fighter']);
  });
});

const rogue = (): Session => {
  const s = campaign();
  s.dm('createCharacter', create({ class: 'srd52:class/rogue' }));
  return s;
};

describe('a pick the engine cannot use is refused', () => {
  const key = 'srd52:class/rogue/rogue-proficiency-1';

  it('an option the choice does not offer is a hard limit, for the DM too', () => {
    const s = rogue();
    expect(s.dm('chooseFeature', { character: HERO, key, value: ['skill:arcana'] })).toMatchObject({ status: 'rejected', reasons: [{ code: 'invalidChoice' }] });
  });

  it('more picks than the choice takes is a hard limit', () => {
    const s = rogue();
    const five = ['skill:stealth', 'skill:acrobatics', 'skill:insight', 'skill:perception', 'skill:deception'];
    expect(s.dm('chooseFeature', { character: HERO, key, value: five })).toMatchObject({ status: 'rejected', reasons: [{ code: 'tooManyChoices' }] });
  });

  it('an improvement that raises one ability twice is a hard limit', () => {
    const s = withHero();
    for (let i = 0; i < 3; i++) s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    expect(s.send(alice, 'chooseFeature', { character: HERO, key: 'asi', value: [['cha', 'cha']] })).toMatchObject({ status: 'rejected', reasons: [{ code: 'asiInvalid' }] });
  });

  it('a feat past the improvements is outside the rules, not refused', () => {
    const s = withHero();
    expect(s.send(alice, 'chooseFeature', { character: HERO, key: 'feats', value: ['srd52:feat/alert'] })).toMatchObject({ status: 'pending', exceptions: ['asiTooMany'] });
  });
});

const CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];
const SUBCLASS: Readonly<Record<string, string>> = {
  barbarian: 'path-of-the-berserker', bard: 'college-of-lore', cleric: 'life-domain', druid: 'circle-of-the-land', fighter: 'champion',
  monk: 'warrior-of-the-open-hand', paladin: 'oath-of-devotion', ranger: 'hunter', rogue: 'thief', sorcerer: 'draconic-sorcery',
  warlock: 'fiend-patron', wizard: 'evoker',
};

/** Picks every open choice with the first options it can, as the DM would, until none is left. */
function chooseAll(s: Session): void {
  for (let pass = 0; pass < 8; pass++) {
    const sheet = s.sheet(HERO);
    const open = sheet.choices.filter((c) => c.remaining > 0);
    const improvements = sheet.improvements.available - sheet.improvements.used;
    if (open.length === 0 && improvements === 0) return;
    for (const c of open) {
      const taken = new Set(sheet.choices.flatMap((x) => (x.key === c.key ? [] : x.selected)));
      const fresh = c.options.filter((o) => o.met && !c.selected.includes(o.value));
      const unused = fresh.filter((o) => !taken.has(o.value));
      const picks = (unused.length >= c.remaining ? unused : fresh).slice(0, c.remaining).map((o) => o.value);
      const fact = s.dm('chooseFeature', { character: HERO, key: c.key, value: [...c.selected, ...picks] });
      expect(fact, c.key).toMatchObject({ status: 'accepted' });
    }
    if (improvements > 0) {
      const asi = (s.state.characters[HERO]?.choices['asi'] as string[][] | undefined) ?? [];
      const lowest = (['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).toSorted((a, b) => sheet.abilities[a].score - sheet.abilities[b].score)[0];
      expect(s.dm('chooseFeature', { character: HERO, key: 'asi', value: [...asi, [lowest]] })).toMatchObject({ status: 'accepted' });
    }
  }
  throw new Error('choices still open after eight passes');
}

describe('every SRD class from level 1 to 20 with no choice left open', () => {
  it.each(CLASSES)('%s', (cls) => {
    const s = campaign();
    s.dm('createCharacter', create({ class: `srd52:class/${cls}`, abilities: { str: 13, dex: 13, con: 13, int: 13, wis: 13, cha: 13 } }));
    chooseAll(s);
    for (let lvl = 2; lvl <= 20; lvl++) {
      const due = s.sheet(HERO).subclassDue.length > 0;
      const fact = s.dm('gainLevel', { character: HERO, class: `srd52:class/${cls}`, ...(lvl === 3 && { subclass: `srd52:subclass/${SUBCLASS[cls]}` }) });
      expect(fact, `level ${lvl}`).toMatchObject({ status: 'accepted' });
      expect(due, `subclass due before level ${lvl}`).toBe(false);
      chooseAll(s);
      const sheet = s.sheet(HERO);
      expect(sheet.subclassDue, `level ${lvl}`).toEqual([]);
      expect(sheet.choices.filter((c) => c.remaining > 0), `level ${lvl}`).toEqual([]);
      expect(sheet.improvements.used, `level ${lvl}`).toBe(sheet.improvements.available);
    }
    expect(s.facts.filter((f) => f.status !== 'accepted' || f.exceptions)).toEqual([]);
  });
});
