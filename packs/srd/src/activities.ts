// The attack and the saving throw of a monster's action, read from its English text. The vendor's data give one list of
// damage and one DC for both, conditional damage and the DC to escape a grapple included, with nothing to tell them
// apart. Only what is written in the stat blocks' fixed wording is read: the rest stays in the text.
import { ACTION_LISTS } from '@twentide/core/packs';
import type { Draft } from './from-engine.ts';

export interface Damage {
  readonly dice: string;
  readonly type: string;
  readonly conditional?: 'extra' | 'instead';
}

export interface Inflicted {
  readonly condition: string;
  readonly escape?: number;
  readonly maxSize?: string;
  readonly until?: { readonly turnOf: 'target' | 'monster'; readonly at: 'start' | 'end' };
  readonly minutes?: number;
  readonly saveEnds?: true;
  readonly conditional?: true;
}

interface Outcome {
  readonly damage?: readonly Damage[];
  readonly conditions?: readonly Inflicted[];
}

export interface Attack extends Outcome {
  readonly bonus: number;
  readonly reach?: number;
  readonly range?: number;
  readonly longRange?: number;
}

export interface Area {
  readonly shape: string;
  readonly size: number;
  readonly width?: number;
  readonly height?: number;
}

export interface Save extends Outcome {
  readonly ability: string;
  readonly dc: number;
  readonly range?: number;
  readonly area?: Area;
  readonly half?: true;
}

export interface Activities {
  readonly attack?: Attack;
  readonly save?: Save;
}

const TYPES = 'Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder';
const DAMAGE = new RegExp(`(\\d+)(?: \\((\\d+d\\d+(?: [+-] \\d+)?)\\))? (${TYPES}) damage`, 'g');
const CONDITIONS = /(?:has|have|it) the ([A-Z][\w, ]*?) conditions?\b/g;
const SAVE = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw: DC (\d+)/;
const ATTACK = /Attack Roll: ([+-]\d+)([\s\S]*?)Hit(?: or Miss)?: /;

/** Present only when there is something in it. */
const listed = <K extends string, T>(name: K, list: readonly T[]): Partial<Record<K, readonly T[]>> => (list.length === 0 ? {} : ({ [name]: list } as Record<K, readonly T[]>));

const plain = (text: string): string => text.replace(/[−–](?= ?\d)/g, '-').replaceAll('’', "'");
const sentences = (text: string): string[] => text.split(/(?<=\.\)?)\s+(?=[A-Z])/);

function damageIn(sentence: string, first: boolean): Damage[] {
  const matches = [...sentence.matchAll(DAMAGE)];
  return matches.flatMap((m, i): Damage[] => {
    const before = sentence.slice(0, m.index);
    const after = sentence.slice(m.index + m[0].length, matches[i + 1]?.index);
    const one = { dice: (m[2] ?? m[1] ?? '').replaceAll(' ', ''), type: (m[3] ?? '').toLowerCase() };
    if (before.endsWith('takes an extra ')) return [{ ...one, conditional: 'extra' }];
    // Damage of a later sentence is dealt in later turns.
    if (!first) return [];
    if (!after.startsWith(' if ')) return [one];
    return [{ ...one, conditional: /\bor $/.test(before) ? 'instead' : 'extra' }];
  });
}

const SAVE_ENDS = /repeats the save at the end of (?:each of )?its|^At the end of each of its turns, the target repeats the save/;

function duration(after: string): Pick<Inflicted, 'until' | 'minutes' | 'saveEnds'> {
  const turn = /^[^.;]*?\buntil the (start|end) of (its|the target's|the [\w ]+'s) next turn/.exec(after);
  const time = /^ for (\d+) (minute|hour)/.exec(after);
  return {
    ...(turn ? { until: { turnOf: turn[2] === 'its' || turn[2] === "the target's" ? 'target' : 'monster', at: turn[1] as 'start' | 'end' } } : {}),
    ...(time ? { minutes: Number(time[1]) * (time[2] === 'hour' ? 60 : 1) } : {}),
    ...(SAVE_ENDS.test(after) ? { saveEnds: true as const } : {}),
  };
}

/** "While Poisoned, the target has the Paralyzed condition": what comes with the condition before it. */
const WITH_THE_LAST = /^(?:While (?:Grappled|Poisoned|Charmed|it has the \w+ condition)|Until the (?:grapple|curse) ends), (?=the target (?:also )?has )/;

function conditionsIn(whole: string, last: Inflicted | undefined): Inflicted[] {
  const follows = WITH_THE_LAST.test(whole);
  const sentence = whole.replace(WITH_THE_LAST, '');
  // Later turns, and what befalls who has been swallowed.
  if (!follows && /^(?:While|Until|An?|After) |^If (?!(?:the )?target |this damage )/.test(sentence)) return [];
  const asked = /^If (?:the )?target is (?:an? )?(?:(Tiny|Small|Medium|Large|Huge) or smaller(?: creature)?)?([^,]*),/.exec(sentence);
  const limits = {
    ...(asked?.[1] ? { maxSize: asked[1].toLowerCase() } : {}),
    ...(sentence.startsWith('If ') && (!asked?.[1] || asked[2] !== '') ? { conditional: true as const } : {}),
  };
  const { condition: _condition, escape: _escape, ...shared } = last ?? { condition: '' };
  return [...sentence.matchAll(CONDITIONS)].flatMap((m) => {
    const after = sentence.slice(m.index + m[0].length);
    const escape = /^ \(escape DC (\d+)\)/.exec(after);
    return (m[1] ?? '').split(/,? and |, /).map((name) => ({
      condition: name.toLowerCase(),
      ...(escape ? { escape: Number(escape[1]) } : {}),
      ...(follows ? shared : { ...limits, ...duration(after) }),
    }));
  });
}

function outcome(text: string): Outcome {
  const all = sentences(text);
  const conditions = all.reduce<readonly Inflicted[]>((found, s) => {
    const added = conditionsIn(s, found.at(-1));
    const ends = added.length === 0 && SAVE_ENDS.test(s);
    return [...(ends ? found.map((c) => ({ ...c, saveEnds: true as const })) : found), ...added];
  }, []);
  return { ...listed('damage', all.flatMap((s, i) => damageIn(s, i === 0))), ...listed('conditions', conditions) };
}

function attackIn(text: string): Attack | undefined {
  const head = ATTACK.exec(text);
  if (!head) return undefined;
  const where = head[2] ?? '';
  const reach = /reach (\d+) f/.exec(where);
  const range = /range (\d+)(?:\/(\d+))? f/.exec(where);
  return {
    bonus: Number(head[1]),
    ...(reach ? { reach: Number(reach[1]) } : {}),
    ...(range ? { range: Number(range[1]), ...(range[2] === undefined ? {} : { longRange: Number(range[2]) }) } : {}),
    ...outcome(text.slice(head.index + head[0].length).split(SAVE)[0] ?? ''),
  };
}

function areaIn(target: string): Area | undefined {
  const line = /(\d+)-foot-long, (\d+)-foot-?wide Line/.exec(target);
  if (line) return { shape: 'line', size: Number(line[1]), width: Number(line[2]) };
  const cylinder = /(\d+)-foot-radius, (\d+)-foot-high Cylinder/.exec(target);
  if (cylinder) return { shape: 'cylinder', size: Number(cylinder[1]), height: Number(cylinder[2]) };
  const other = /(\d+)-?foot(?:-radius)? (Cone|Emanation|Sphere|Cube)/.exec(target);
  return other ? { shape: (other[2] ?? '').toLowerCase(), size: Number(other[1]) } : undefined;
}

function saveIn(text: string): Save | undefined {
  const head = SAVE.exec(text);
  // A save "whenever" something happens later is not part of the attack before it.
  if (!head || (ATTACK.test(text) && /\bWhenever [^.]*\. $/.test(text.slice(0, head.index)))) return undefined;
  const rest = text.slice(head.index + head[0].length);
  const failure = /(?:First )?Failure: ([\s\S]*?)(?=\b(?:Success|Second Failure|Failure by 5 or More|Failure or Success|First or Second Failure|Third Failure): |$)/.exec(rest);
  const target = rest.slice(0, failure?.index).split(/\. |\.$/)[0] ?? '';
  const area = areaIn(target);
  const range = /within (\d+) feet/.exec(target);
  return {
    ability: (head[1] ?? '').slice(0, 3).toLowerCase(),
    dc: Number(head[2]),
    ...(range ? { range: Number(range[1]) } : {}),
    ...(area ? { area } : {}),
    ...(/\bSuccess: Half damage/.test(rest) ? { half: true as const } : {}),
    ...outcome(failure?.[1] ?? ''),
  };
}

/** What the text of an action says in the stat blocks' wording. */
export function activitiesOf(text: string): Activities {
  const said = plain(text);
  const attack = attackIn(said);
  const save = saveIn(said);
  return { ...(attack ? { attack } : {}), ...(save ? { save } : {}) };
}

type Action = { readonly key: string } & Readonly<Record<string, unknown>>;

/** The monster with the attacks and saves of its texts in place of the vendor's numbers. */
export function withActivities(draft: Draft): Draft {
  const lists = ACTION_LISTS.flatMap((list) => {
    const actions = draft.data[list] as readonly Action[] | undefined;
    if (actions === undefined) return [];
    const typed = actions.map(({ attackBonus: _bonus, damage: _damage, dc: _dc, ...rest }) => ({
      ...rest,
      ...activitiesOf(draft.text['en']?.[`${list}.${rest.key}.desc`] ?? ''),
    }));
    return [[list, typed] as const];
  });
  return { ...draft, data: { ...draft.data, ...Object.fromEntries(lists) } };
}
