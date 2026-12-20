// The attacks and saves read from the monsters' texts, checked against the numbers the engine's data give apart from them.
import { describe, expect, it } from 'vitest';
import { ACTION_LISTS } from '@twentide/core/packs';
import { activitiesOf, type Attack, type Save } from '../src/activities.ts';
import { convertSrd } from '../src/convert.ts';
import { loadSource } from '../src/load.ts';
import { SRD_OPTIONS } from '../src/options.ts';
import { sourceEntries } from './format-1.ts';

interface Theirs {
  readonly attackBonus?: number;
  readonly damage?: readonly { readonly dice: string; readonly type: string }[];
  readonly dc?: { readonly ability: string; readonly onSave: string; readonly value?: number };
}
interface Ours {
  readonly key: string;
  readonly attack?: Attack;
  readonly save?: Save;
}

const source = loadSource();
const pack = convertSrd(source, SRD_OPTIONS);
const actions = sourceEntries(source)
  .filter((e) => e.kind === 'monster')
  .flatMap((e) =>
    ACTION_LISTS.flatMap((list) =>
      ((e.data[list] ?? []) as readonly Theirs[]).map((theirs, i) => {
        const entry = pack.entries[e.id];
        const ours = ((entry?.data?.[list] ?? []) as readonly Ours[])[i];
        if (!ours) throw new Error(`${e.id} ${list} ${i}: gone`);
        return { name: `${e.id.split('/')[1]} ${ours.key}`, ours, theirs, text: entry?.text.en?.[`${list}.${ours.key}.desc`] ?? '' };
      }),
    ),
  );
const find = (name: string): Ours => {
  const found = actions.find((a) => a.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found.ours;
};
const dice = (list: readonly { readonly dice: string; readonly type: string }[] | undefined): string[] => (list ?? []).map((d) => `${d.dice} ${d.type}`).toSorted();

describe('the attacks and saves of the SRD monsters', () => {
  it('are read wherever the text has one', () => {
    expect(actions.filter((a) => a.text.includes('Attack Roll:') !== (a.ours.attack !== undefined)).map((a) => a.name)).toEqual([]);
    // The save a Poisoned target of the otyugh makes at each long rest is not part of the bite.
    expect(actions.filter((a) => / Saving Throw: DC/.test(a.text) !== (a.ours.save !== undefined)).map((a) => a.name)).toEqual(['otyugh bite']);
    expect(actions.filter((a) => a.ours.attack).length).toBe(441);
    expect(actions.filter((a) => a.ours.save).length).toBe(204);
  });

  it("have the engine's bonus, ability, DC and half damage", () => {
    for (const { name, ours, theirs } of actions) {
      expect(ours.attack?.bonus, name).toBe(theirs.attackBonus);
      if (ours.save) expect([ours.save.ability, ours.save.dc, ours.save.half ? 'half' : 'none'], name).toEqual([theirs.dc?.ability, theirs.dc?.value, theirs.dc?.onSave]);
    }
  });

  it("have the engine's damage, but for the flat damage it lacks and what is dealt in later turns", () => {
    const differ = actions.filter(({ ours, theirs }) => {
      if (!ours.attack && !ours.save) return false;
      const rolled = [...(ours.attack?.damage ?? []), ...(ours.save?.damage ?? [])].filter((d) => d.dice.includes('d'));
      return dice(rolled).join() !== dice(theirs.damage).join();
    });
    expect(differ.map((a) => a.name)).toMatchInlineSnapshot(`
      [
        "aboleth mucus-cloud",
        "animated-rug-of-smothering smother",
        "behir swallow",
        "djinni create-whirlwind",
        "gelatinous-cube engulf",
        "incubus nightmare",
        "invisible-stalker vortex",
        "kraken swallow",
        "pit-fiend bite",
        "purple-worm swallow",
        "remorhaz swallow",
        "sea-hag death-glare",
        "shambling-mound engulf",
        "solar slaying-bow",
        "stirge proboscis",
        "tarrasque swallow",
        "vrock spores",
        "water-elemental whelm",
        "octopus tentacles",
      ]
    `);
  });

  it('say where they reach: every attack, and every area its save names', () => {
    expect(actions.filter(({ ours }) => ours.attack && ours.attack.reach === undefined && ours.attack.range === undefined).map((a) => a.name)).toEqual([]);
    const named = actions.filter(({ ours, text }) => ours.save && !ours.save.area && /Saving Throw: DC \d+[^.]*(?:Cone|Cube|Cylinder|Emanation|Line|Sphere)/.test(text));
    expect(named.map((a) => a.name)).toEqual([]);
  });
});

describe('an action of a monster', () => {
  it('has its attack, with what a hit adds and on whom', () => {
    expect(find('wolf bite')).toEqual({ key: 'bite', attack: { bonus: 4, reach: 5, damage: [{ dice: '1d6+2', type: 'piercing' }], conditions: [{ condition: 'prone', maxSize: 'medium' }] } });
    expect(find('assassin light-crossbow').attack).toMatchObject({ range: 80, longRange: 320 });
  });

  it('tells damage dealt only sometimes from the rest', () => {
    expect(find('goblin-warrior scimitar').attack?.damage).toEqual([{ dice: '1d6+2', type: 'slashing' }, { dice: '1d4', type: 'slashing', conditional: 'extra' }]);
    expect(find('blood-hawk beak').attack?.damage).toEqual([{ dice: '1d4+2', type: 'piercing' }, { dice: '1d8+2', type: 'piercing', conditional: 'instead' }]);
    expect(find('mimic bite').attack?.damage).toEqual([{ dice: '1d8+3', type: 'piercing' }, { dice: '2d8+3', type: 'piercing', conditional: 'instead' }, { dice: '1d8', type: 'acid' }]);
    expect(find('boar gore').attack).toMatchObject({ damage: [{ dice: '1d6+1' }, { dice: '1d6', conditional: 'extra' }], conditions: [{ condition: 'prone', conditional: true }] });
  });

  it('has the DC to escape on the grapple, not as a save', () => {
    const tentacle = find('aboleth tentacle');
    expect(tentacle.attack?.conditions).toEqual([{ condition: 'grappled', escape: 14, maxSize: 'large' }]);
    expect(tentacle.save).toBeUndefined();
  });

  it('has its area and what a failure does, until when', () => {
    expect(find('adult-red-dragon fire-breath').save).toEqual({ ability: 'dex', dc: 21, area: { shape: 'cone', size: 60 }, half: true, damage: [{ dice: '17d6', type: 'fire' }] });
    expect(find('adult-black-dragon acid-breath').save?.area).toEqual({ shape: 'line', size: 60, width: 5 });
    expect(find('adult-bronze-dragon thunderclap').save).toMatchObject({ range: 90, conditions: [{ condition: 'deafened', until: { turnOf: 'target', at: 'end' } }] });
    expect(find('lich paralyzing-touch').attack?.conditions).toEqual([{ condition: 'paralyzed', until: { turnOf: 'monster', at: 'start' } }]);
    expect(find('quasit scare').save?.conditions).toEqual([{ condition: 'frightened', saveEnds: true }]);
  });

  it('has both when a hit asks for a save', () => {
    const claw = find('ghoul claw');
    expect(claw.attack?.conditions).toBeUndefined();
    expect(claw.save).toMatchObject({ ability: 'con', dc: 10, conditions: [{ condition: 'paralyzed' }] });
  });

  it('leaves to the text what befalls who has been swallowed', () => {
    expect(find('behir swallow').save).toEqual({ ability: 'dex', dc: 18 });
  });

  it('stays text when it has neither', () => {
    expect(activitiesOf('The balor teleports up to 60 feet.')).toEqual({});
    expect(find('raven mimicry')).toEqual({ key: 'mimicry' });
  });
});
