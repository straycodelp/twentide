// What the DM grants a character outside its species, background, classes and improvements: a feat, a feature or a trait
// that counts as the character's own until it is taken back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { characterFile, commandKey, createHandlers, createRulesCheck, packUses, readCharacterFile, sheetOf, srdEngine, STATE_SCHEMA_VERSION, toRules, type Character, type Command, type DerivedSheet, type RulesPacks } from '../src/index.ts';
import { alice, bob, campaign, create, HERO, packs, withHero, type Session } from './session.ts';

const ALERT = 'srd52:feat/alert';
const SKILLED = 'srd52:feat/skilled';
const BOON = 'srd52:feat/boon-of-fate';
const SURGE = 'srd52:feature/fighter-action-surge';
const WARLOCK = 'srd52:class/warlock';
const STONECUNNING = 'srd52:trait/stonecunning';

const hero = (s: Session, id = HERO): Character => s.state.characters[id] as Character;
const grant = (s: Session, entry: string, note?: string) => s.dm('grantEntry', { character: HERO, entry, ...(note !== undefined && { note }) });
const revoke = (s: Session, entry: string) => s.dm('revokeEntry', { character: HERO, entry });

describe('an entry the DM grants', () => {
  it('is on the sheet with its numbers, and uses up no improvement', () => {
    const s = withHero();
    const before = s.sheet(HERO);
    expect(grant(s, ALERT, 'for saving the Keep')).toMatchObject({ status: 'accepted' });
    expect(hero(s).granted).toEqual({ [ALERT]: { note: 'for saving the Keep' } });
    const sheet = s.sheet(HERO);
    expect(sheet.feats).toContain(ALERT);
    expect(sheet.initiative).toBe(before.initiative + before.proficiencyBonus);
    expect(sheet.improvements.used).toBe(before.improvements.used);
    expect(sheet.warnings).toEqual(before.warnings);
  });

  it('brings its choices and its uses, as an effect put on somebody does not', () => {
    const s = withHero();
    grant(s, SKILLED);
    const choice = s.sheet(HERO).choices.find((c) => c.source === SKILLED);
    expect(choice).toMatchObject({ choose: 3, remaining: 3 });
    const picks = choice?.options.slice(0, 3).map((o) => o.value);
    expect(s.dm('chooseFeature', { character: HERO, key: choice?.key, value: picks })).toMatchObject({ status: 'accepted' });

    grant(s, STONECUNNING);
    const uses = `uses:${STONECUNNING}`;
    expect(s.sheet(HERO).resources).toContainEqual(expect.objectContaining({ id: uses, max: 2 }));
    expect(s.dm('useResource', { character: HERO, resource: uses, amount: 1 })).toMatchObject({ status: 'accepted' });
  });

  it('of a class the character lacks counts the total level, as an exception, until the class gives it', () => {
    const s = withHero();
    const FIGHTER = 'srd52:class/fighter';
    const uses = () => s.sheet(HERO).resources.find((r) => r.entry === SURGE)?.max;
    const outside = () => s.sheet(HERO).warnings.filter((w) => w.code === 'grantedOutsideClass');
    expect(grant(s, SURGE)).toMatchObject({ status: 'accepted', exceptions: ['grantedOutsideClass'] });
    expect(s.sheet(HERO).features).toContain(SURGE);
    expect(s.sheet(HERO).traits).not.toContain(SURGE);
    expect(uses()).toBeUndefined();
    expect(s.dm('gainLevel', { character: HERO, class: WARLOCK }).exceptions).toBeUndefined();
    expect(uses()).toBe(1);
    for (let level = 3; level <= 17; level++) s.dm('gainLevel', { character: HERO, class: WARLOCK });
    expect(uses()).toBe(2);
    expect(outside()).toEqual([{ code: 'grantedOutsideClass', params: { id: SURGE } }]);
    s.dm('gainLevel', { character: HERO, class: FIGHTER });
    expect(uses()).toBe(2);
    s.dm('gainLevel', { character: HERO, class: FIGHTER });
    expect(uses()).toBe(1);
    expect(outside()).toEqual([]);
  });

  it('of a class, put on an ally, gives the numbers of the total level', () => {
    const s = withHero();
    const AURA = 'srd52:feature/paladin-aura-of-protection';
    grant(s, AURA);
    const rules = toRules(hero(s));
    const lent = srdEngine.given(AURA, rules, packs);
    expect(lent?.modifiers).toEqual({ cha: s.sheet(HERO).abilityModifiers.cha });
    for (const level of Object.values(lent?.classLevels ?? {})) expect(level).toBe(1);
  });

  it('still counts when a number is forced, as what was computed', () => {
    const s = withHero();
    grant(s, ALERT);
    const { initiative } = s.sheet(HERO);
    s.dm('setOverride', { character: HERO, key: 'initiative', value: 9 });
    expect(s.sheet(HERO).overridden['initiative']).toEqual({ value: 9, computed: initiative });
  });

  it('goes when it is taken back, with the picks made for it left harmless', () => {
    const s = withHero();
    const before = s.sheet(HERO);
    grant(s, SKILLED);
    const choice = s.sheet(HERO).choices.find((c) => c.source === SKILLED);
    s.dm('chooseFeature', { character: HERO, key: choice?.key, value: choice?.options.slice(0, 3).map((o) => o.value) });
    expect(revoke(s, SKILLED)).toMatchObject({ status: 'accepted' });
    expect(hero(s).granted).toEqual({});
    expect(s.sheet(HERO)).toEqual(before);
    expect(revoke(s, SKILLED).reasons).toEqual([{ code: 'notGranted' }]);
  });

  it('whose prerequisites are not met works, as an exception the sheet says', () => {
    const s = withHero();
    expect(grant(s, BOON)).toMatchObject({ status: 'accepted', exceptions: ['featPrerequisite'] });
    expect(s.sheet(HERO).warnings).toEqual([{ code: 'grantedPrerequisite', params: { id: BOON } }]);
    expect(s.sheet(HERO).feats).toContain(BOON);
  });

  it('is refused when it would do nothing or is no such entry', () => {
    const s = withHero();
    grant(s, ALERT);
    expect(grant(s, ALERT).reasons).toEqual([{ code: 'alreadyHeld' }]);
    const [feature] = s.sheet(HERO).features;
    expect(grant(s, feature as string).reasons).toEqual([{ code: 'alreadyHeld' }]);
    for (const entry of ['srd52:feat/nothing', 'srd52:spell/bless', 'srd52:class/wizard']) {
      expect(grant(s, entry).reasons, entry).toEqual([{ code: 'unknownContent' }]);
    }
  });

  it('is asked for by a player for their own character, and for no other', () => {
    const s = withHero();
    const args = { character: HERO, entry: ALERT };
    expect(s.send(alice, 'grantEntry', args).status).toBe('pending');
    expect(hero(s).granted).toEqual({});
    expect(s.send(bob, 'grantEntry', args).status).toBe('rejected');
    grant(s, ALERT);
    expect(s.send(alice, 'revokeEntry', args).status).toBe('pending');
  });

  it('is undone', () => {
    const s = withHero();
    const fact = grant(s, ALERT);
    expect(s.dm('undo', { command: commandKey(fact.command as Command) })).toMatchObject({ status: 'accepted' });
    expect(s.sheet(HERO).feats).not.toContain(ALERT);
  });

  it('travels with the character in a file, and holds its pack', () => {
    const s = withHero();
    grant(s, ALERT, 'a reward');
    const file = readCharacterFile(JSON.stringify(characterFile([hero(s)])));
    if (file.problem !== null) throw new Error(file.problem);
    const to = campaign();
    expect(to.dm('importCharacter', { id: 'chr_arrived01', sv: STATE_SCHEMA_VERSION, character: file.characters[0] })).toMatchObject({ status: 'accepted' });
    expect(hero(to, 'chr_arrived01').granted).toEqual({ [ALERT]: { note: 'a reward' } });
    expect(packUses(s.state, 'srd52')[0]?.ids).toContain(ALERT);
    const wrong = { ...file.characters[0], granted: { 'srd52:spell/bless': {} } };
    expect(to.dm('importCharacter', { id: 'chr_arrived02', sv: STATE_SCHEMA_VERSION, character: wrong }).reasons).toEqual([{ code: 'badFile' }]);
  });
});

type Table = Session & { readonly loaded: RulesPacks };

describe('a granted entry of another pack', () => {
  const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));
  const extra = (aliases: Record<string, string>, entries: Record<string, unknown>) => ({
    kind: 'pack', format: 2, id: 'extra', version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'],
    requires: [{ id: 'srd52', version: '1.0.0' }], aliases, entries,
  });
  const feat = (data?: object) => ({ kind: 'feat', text: { en: { name: 'Test' } }, ...(data && { data, effects: [{ type: 'modifier', target: 'initiative', value: 3 }] }) });
  const at = (...added: unknown[]): Table => {
    const loaded = srdEngine.loadPacks([srd, ...added]);
    const s = campaign(createHandlers(srdEngine, loaded), createRulesCheck(srdEngine, loaded));
    return Object.assign(s, { loaded });
  };
  const sheetAt = (s: Table): DerivedSheet => sheetOf(srdEngine, s.loaded, hero(s)) as DerivedSheet;

  it('that is only text is shown, and warns of nothing', () => {
    const s = at(extra({}, { 'extra:feat/told': feat() }));
    s.dm('createCharacter', create());
    expect(grant(s, 'extra:feat/told')).toMatchObject({ status: 'accepted' });
    expect(sheetAt(s).feats).toContain('extra:feat/told');
    expect(sheetAt(s).warnings.filter((w) => w.code === 'unknownEntry')).toEqual([]);
  });

  it('follows a retired id, to count, to be refused twice and to be taken back', () => {
    const s = at(extra({}, { 'extra:feat/old': feat({ category: 'general' }) }));
    s.dm('createCharacter', create());
    const { initiative } = sheetAt(s);
    grant(s, 'extra:feat/old');
    expect(sheetAt(s).initiative).toBe(initiative + 3);
    const later = at(extra({ 'extra:feat/old': 'extra:feat/new' }, { 'extra:feat/new': feat({ category: 'general' }) }));
    later.state = s.state;
    expect(sheetAt(later).initiative).toBe(initiative + 3);
    expect(grant(later, 'extra:feat/new').reasons).toEqual([{ code: 'alreadyHeld' }]);
    expect(revoke(later, 'extra:feat/new')).toMatchObject({ status: 'accepted' });
    expect(hero(later).granted).toEqual({});
  });

  it('whose pack is gone leaves the rest of the sheet, says so, and can be taken back', () => {
    const s = at(extra({}, { 'extra:feat/old': feat({ category: 'general' }) }));
    s.dm('createCharacter', create());
    const before = sheetAt(s);
    grant(s, 'extra:feat/old');
    const without = at();
    without.state = s.state;
    expect(sheetAt(without)).toMatchObject({ initiative: before.initiative, feats: before.feats, traits: before.traits });
    expect(sheetAt(without).warnings).toContainEqual({ code: 'unknownEntry', params: { id: 'extra:feat/old' } });
    expect(without.dm('applyDamage', { character: HERO, amount: 1 })).toMatchObject({ status: 'accepted' });
    expect(revoke(without, 'extra:feat/old')).toMatchObject({ status: 'accepted' });
  });
});
