// What is still to choose, as the engine lists it, and the picks through the pipeline.
import { describe, expect, it } from 'vitest';
import { characterFile, readCharacterFile, srdEngine, STATE_SCHEMA_VERSION, type ChoiceSheet, type DerivedSheet, type RulesCharacter } from '../src/index.ts';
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

  it('offers the rare and secret languages too, marked as outside the rules, and takes one', () => {
    const KEY = 'srd52:rule/languages/standard';
    const offered = choice(derive(level('fighter', 1)), KEY).options;
    expect(offered).toContainEqual({ value: 'celestial', entry: 'srd52:language/celestial', met: false });
    expect(offered).toContainEqual({ value: 'druidic', entry: 'srd52:language/druidic', met: false });
    expect(offered).toContainEqual({ value: 'elvish', entry: 'srd52:language/elvish', met: true });
    expect(offered.map((o) => o.value)).not.toContain('common');
    const taken = derive(level('fighter', 1, { choices: { [KEY]: ['celestial'] } }));
    expect(taken.proficiencies.language).toContain('srd52:language/celestial');
    expect(choice(taken, KEY)).toMatchObject({ selected: ['celestial'], remaining: 1 });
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

const sub = (cls: string, subclass: string, levels: number, choices: Record<string, unknown> = {}): RulesCharacter => {
  const base = level(cls, levels, { choices });
  return { ...base, classes: base.classes.map((c) => ({ ...c, subclass: `srd52:subclass/${subclass}` })) };
};
const values = (c: ChoiceSheet): string[] => c.options.map((o) => o.value);

describe('the choices the SRD describes only in its text (vendor/srd-rules-engine/PATCHES.md)', () => {
  it.each([
    ['cleric', 'srd52:feature/cleric-blessed-strikes/option', ['srd52:feature/blessed-strikes-divine-strike', 'srd52:feature/blessed-strikes-potent-spellcasting']],
    ['druid', 'srd52:feature/druid-elemental-fury/option', ['srd52:feature/elemental-fury-potent-spellcasting', 'srd52:feature/elemental-fury-primal-strike']],
  ])('a %s of level 7 picks one of two options, held as a feature once picked', (cls, key, options) => {
    expect(values(choice(derive(level(cls, 7)), key))).toEqual(options);
    expect(derive(level(cls, 7, { choices: { [key]: [options[0]] } })).traits).toContain(options[0]);
  });

  it('the Hunter picks its prey at level 3 and its tactics at level 7', () => {
    const sheet = derive(sub('ranger', 'hunter', 7));
    expect(values(choice(sheet, 'srd52:feature/hunter-hunters-prey/option'))).toEqual(['srd52:feature/hunters-prey-colossus-slayer', 'srd52:feature/hunters-prey-horde-breaker']);
    expect(values(choice(sheet, 'srd52:feature/hunter-defensive-tactics/option'))).toEqual(['srd52:feature/defensive-tactics-escape-the-horde', 'srd52:feature/defensive-tactics-multiattack-defense']);
    expect(sheet.choices.some((c) => c.key === 'srd52:feature/hunter-defensive-tactics/option' && c.remaining === 1)).toBe(true);
  });

  it('a paladin may take Blessed Warrior for a Fighting Style feat and learns two Cleric cantrips cast with Charisma', () => {
    const style = 'srd52:feature/paladin-fighting-style/fighting-style';
    expect(values(choice(derive(level('paladin', 2)), style))).toContain('srd52:feature/paladin-blessed-warrior');
    const cantrips = 'srd52:feature/paladin-blessed-warrior/cantrips';
    const sheet = derive(level('paladin', 2, { choices: { [style]: ['srd52:feature/paladin-blessed-warrior'], [cantrips]: ['srd52:spell/sacred-flame', 'srd52:spell/guidance'] } }));
    expect(sheet.feats).not.toContain('srd52:feature/paladin-blessed-warrior');
    expect(choice(sheet, cantrips)).toMatchObject({ choose: 2, remaining: 0 });
    const flame = sheet.grantedSpells.find((g) => g.spell === 'srd52:spell/sacred-flame');
    expect(flame?.casting?.ability).toBe('cha');
    expect(flame?.from).toEqual(['srd52:feature/paladin-blessed-warrior']);
  });

  it('a ranger may take Druidic Warrior and the Champion’s second style does not offer it', () => {
    expect(values(choice(derive(level('ranger', 2)), 'srd52:feature/ranger-fighting-style/fighting-style'))).toContain('srd52:feature/ranger-druidic-warrior');
    const champion = derive(sub('fighter', 'champion', 7));
    expect(values(choice(champion, 'srd52:feature/champion-additional-fighting-style/fighting-style'))).not.toContain('srd52:feature/ranger-druidic-warrior');
  });

  it('Magical Discoveries offers spells of the Cleric, Druid and Wizard lists and none only the Bard has', () => {
    const discoveries = choice(derive(sub('bard', 'college-of-lore', 6)), 'srd52:feature/college-of-lore-magical-discoveries/spells');
    expect(discoveries).toMatchObject({ grants: 'spell', choose: 2 });
    expect(values(discoveries)).toEqual(expect.arrayContaining(['srd52:spell/fireball', 'srd52:spell/cure-wounds', 'srd52:spell/sacred-flame']));
    expect(values(discoveries)).not.toContain('srd52:spell/vicious-mockery');
  });

  it('Fiendish Resilience gives resistance to the type picked, never Force', () => {
    const key = 'srd52:feature/fiend-patron-fiendish-resilience/damage-type';
    const open = choice(derive(sub('warlock', 'fiend-patron', 10)), key);
    expect(open.options).toHaveLength(12);
    expect(values(open)).not.toContain('srd52:trait/fiendish-resilience-force');
    expect(derive(sub('warlock', 'fiend-patron', 10, { [key]: ['srd52:trait/fiendish-resilience-fire'] })).defenses.resistance).toContain('fire');
  });

  it('a rogue knows Thieves’ Cant and picks one more language; a ranger picks two with Deft Explorer', () => {
    const rogueSheet = derive(level('rogue', 1));
    expect(rogueSheet.proficiencies.language).toContain('srd52:language/thieves-cant');
    expect(choice(rogueSheet, 'srd52:feature/rogue-thieves-cant/language')).toMatchObject({ grants: 'language', choose: 1 });
    expect(values(choice(rogueSheet, 'srd52:feature/rogue-thieves-cant/language'))).not.toContain('thieves-cant');
    expect(choice(derive(level('ranger', 2)), 'srd52:feature/ranger-deft-explorer/languages')).toMatchObject({ grants: 'language', choose: 2 });
    const druidic = { value: 'druidic', entry: 'srd52:language/druidic', met: true };
    expect(choice(rogueSheet, 'srd52:feature/rogue-thieves-cant/language').options).toContainEqual(druidic);
    expect(choice(derive(level('ranger', 2)), 'srd52:feature/ranger-deft-explorer/languages').options).toContainEqual(druidic);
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

describe('a subclass that is due', () => {
  const WARLOCK = 'srd52:class/warlock';
  const FIEND = 'srd52:subclass/fiend-patron';
  const pick = (s: Session, subclass = FIEND) => s.send(alice, 'chooseSubclass', { character: HERO, class: WARLOCK, subclass });
  /** Vex at level 3, due her patron. */
  const due = (): Session => {
    const s = withHero();
    for (let i = 0; i < 2; i++) s.dm('gainLevel', { character: HERO, class: WARLOCK });
    return s;
  };

  it('is chosen by its player without the DM', () => {
    const s = due();
    expect(pick(s).status).toBe('accepted');
    expect(s.state.characters[HERO]?.classes[0]?.subclass).toBe(FIEND);
    expect(s.sheet(HERO).subclassDue).toEqual([]);
  });

  it('is refused before its level and once the class has one: changing it is a correction, which waits for the DM', () => {
    const early = withHero();
    expect(pick(early).reasons).toEqual([{ code: 'notDue' }]);
    const s = due();
    pick(s);
    expect(pick(s, 'srd52:subclass/evoker').reasons).toEqual([{ code: 'notDue' }]);
    const change = s.send(alice, 'correct', { character: HERO, field: 'subclass', class: WARLOCK, subclass: 'srd52:subclass/evoker' });
    expect(change.status).toBe('pending');
  });

  it("follows the build row of the permissions, and another class's subclass still breaks a rule", () => {
    const s = due();
    s.dm('setPermissions', { category: 'build', scope: 'mine', value: 'approval' });
    expect(pick(s).status).toBe('pending');
    const other = due();
    expect(pick(other, 'srd52:subclass/evoker')).toMatchObject({ status: 'pending', exceptions: ['subclassMismatch'] });
    expect(pick(other, 'srd52:class/bard').reasons).toEqual([{ code: 'unknownContent' }]);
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

    // With every choice made, it goes to a file and comes back the same.
    const character = s.state.characters[HERO];
    const file = readCharacterFile(JSON.stringify(characterFile(character ? [character] : [])));
    if (file.problem !== null) throw new Error(file.problem);
    const back = s.dm('importCharacter', { id: 'chr_back0001', sv: STATE_SCHEMA_VERSION, character: file.characters[0] });
    expect(back.status).toBe('accepted');
    expect(back.exceptions).toBeUndefined();
    expect(s.sheet('chr_back0001')).toEqual(s.sheet(HERO));
  });
});
