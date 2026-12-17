// The colours and pattern a character is recognised by.
import { describe, expect, it } from 'vitest';
import { COLOURS, commandKey, PATTERNS, type Command } from '../src/index.ts';
import { alice, aliceView, BOB, bob, campaign, create, HERO, withHero } from './session.ts';

const arms = { colour: 'teal', second: 'gold', pattern: 'chevron' } as const;
const set = (character: string, over: Record<string, unknown> = {}) => ({ character, ...arms, ...over });

describe('setArms', () => {
  it('a player changes their own character’s, as one step that undo takes back', () => {
    const s = withHero();
    const before = s.state.characters[HERO]?.arms;
    expect(s.send(alice, 'setArms', set(HERO))).toMatchObject({ status: 'accepted' });
    const changed = commandKey(s.facts.at(-1)?.command as Command);
    expect(s.state.characters[HERO]?.arms).toEqual(arms);
    expect(s.send(alice, 'undo', { command: changed })).toMatchObject({ status: 'accepted' });
    expect(s.state.characters[HERO]?.arms).toEqual(before);
  });

  it('the DM changes anyone’s; another player does not', () => {
    const s = withHero();
    expect(s.send(bob, 'setArms', set(HERO)).status).not.toBe('accepted');
    expect(s.dm('setArms', set(HERO))).toMatchObject({ status: 'accepted' });
  });

  it.each([
    ['a colour that does not exist', { colour: '#ff0000' }],
    ['white as the main colour', { colour: 'white' }],
    ['a pattern that does not exist', { pattern: 'skull' }],
    ['the same colour twice', { second: 'teal' }],
  ])('refuses %s', (_name, over) => {
    expect(withHero().dm('setArms', set(HERO, over))).toMatchObject({ status: 'rejected', reasons: [{ code: 'invalidArgs' }] });
  });
});

describe('a new character’s arms', () => {
  it('take a colour nobody has yet, while there is one', () => {
    const s = campaign();
    COLOURS.forEach((_, i) => s.dm('createCharacter', create({ id: `chr_party${i}xx` })));
    const made = Object.values(s.state.characters).map((c) => c.arms);
    expect(new Set(made.map((a) => a.colour)).size).toBe(COLOURS.length);
    expect(made.every((a) => PATTERNS.includes(a.pattern) && a.second !== a.colour)).toBe(true);
  });

  it('stay distinct past the last colour, by their pattern', () => {
    const s = campaign();
    for (let i = 0; i < 25; i++) s.dm('createCharacter', create({ id: `chr_many${i}xxx` }));
    const made = Object.values(s.state.characters).map((c) => JSON.stringify(c.arms));
    expect(new Set(made).size).toBe(25);
  });
});

it('the other players see them: they are how a character is recognised', () => {
  const s = withHero();
  s.dm('createCharacter', create({ id: 'chr_bobs0001' }));
  s.dm('assignCharacter', { character: 'chr_bobs0001', person: BOB });
  s.dm('setArms', set('chr_bobs0001'));
  const seen = aliceView(s).characters['chr_bobs0001'];
  expect(seen).not.toHaveProperty('text');
  expect(seen?.arms).toEqual(arms);
});
