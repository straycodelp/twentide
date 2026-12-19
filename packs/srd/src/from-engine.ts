// The vendor's entries in our content format. It only moves and renames: what the
// result may hold is checked by the pack schema, and whatever has no place there stops the build.
import { ACTION_LISTS, parseContentPack, type Condition, type ContentPack, type TwentidePack } from '@twentide/core/packs';
import type { SrdEntry } from './convert.ts';

type Json = Readonly<Record<string, unknown>>;
type Texts = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** An entry of ours before the pack schema has checked it. */
export interface Draft {
  readonly kind: string;
  readonly parent?: string;
  readonly text: Texts;
  readonly data: Json;
  readonly effects?: readonly unknown[];
  readonly use?: Json;
}

const CLASS_PACK = 'srd52';
const classId = (slug: string): string => `${CLASS_PACK}:class/${slug}`;

// --- requirements ---------------------------------------------------------------------------------------------------

const LEVEL = /^\[level:(\d+)\]$/;
const CLASS_LEVEL = /^\[level:([a-z0-9-]+):(\d+)\]$/;
const SCORE = /^\[(str|dex|con|int|wis|cha):(\d+)\]$/;
const TOKEN = /\s*(\|\||[,()!]|\[[^\]]*\]|[^,()|!\s]+)/y;

function word(text: string): Condition {
  const level = LEVEL.exec(text);
  if (level) return { level: Number(level[1]) };
  const inClass = CLASS_LEVEL.exec(text);
  if (inClass) return { classLevel: { class: classId(inClass[1] ?? ''), level: Number(inClass[2]) } };
  const score = SCORE.exec(text);
  if (score) return { ability: { ability: score[1] as 'str', score: Number(score[2]) } };
  if (text.startsWith('[')) throw new Error(`unknown requirement ${text}`);
  return text.includes(':') ? { has: text } : { flag: text };
}

function tokens(text: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.trimEnd().length) {
    const match = TOKEN.exec(text);
    if (!match?.[1]) throw new Error(`cannot read the requirement ${text}`);
    out.push(match[1]);
  }
  return out;
}

/** A group of one is that one. */
const only = (parts: Condition[], group: (parts: Condition[]) => Condition): Condition => (parts.length === 1 && parts[0] ? parts[0] : group(parts));

/** The engine's requirement as a condition: "and" (`,`) binds tighter than "or" (`||`), as the engine reads it. */
export function fromRequirement(text: string): Condition {
  const rest = tokens(text);
  const one = (): Condition => {
    const token = rest.shift();
    if (token === undefined || token === ',' || token === '||' || token === ')') throw new Error(`cannot read the requirement ${text}`);
    if (token === '!') return { not: one() };
    if (token !== '(') return word(token);
    const inside = either();
    if (rest.shift() !== ')') throw new Error(`cannot read the requirement ${text}`);
    return inside;
  };
  const joined = (next: () => Condition, separator: string): Condition[] => {
    const parts = [next()];
    while (rest[0] === separator) {
      rest.shift();
      parts.push(next());
    }
    return parts;
  };
  const both = (): Condition => only(joined(one, ','), (all) => ({ all }));
  const either = (): Condition => only(joined(both, '||'), (any) => ({ any }));
  const condition = either();
  if (rest.length > 0) throw new Error(`cannot read the requirement ${text}`);
  return condition;
}

interface Prerequisite {
  readonly type: string;
  readonly level?: number;
  readonly feature?: string;
  readonly spell?: string;
}

function fromPrerequisites(list: readonly Prerequisite[]): Condition {
  const all = list.map((p): Condition => {
    if (p.type === 'level' && p.level !== undefined) return { level: p.level };
    const has = p.type === 'feature' ? p.feature : p.type === 'spell' ? p.spell : undefined;
    if (has === undefined) throw new Error(`unknown prerequisite ${JSON.stringify(p)}`);
    return { has };
  });
  return only(all, (parts) => ({ all: parts }));
}

// --- effects --------------------------------------------------------------------------------------------------------

interface EngineEffect extends Json {
  readonly type: string;
}

function fromTerm(term: unknown): unknown {
  if (typeof term !== 'object' || term === null || !('classLevel' in term)) return term;
  return { classLevel: classId(String(term.classLevel)) };
}

function fromEffect(effect: EngineEffect): Json {
  if (effect.type === 'when') {
    return { ...effect, requires: fromRequirement(String(effect['requires'])), effects: (effect['effects'] as EngineEffect[]).map(fromEffect) };
  }
  if (effect['reserve'] !== undefined) throw new Error('a reserve named by a word');
  return 'term' in effect ? { ...effect, term: fromTerm(effect['term']) } : effect;
}

// --- monsters -------------------------------------------------------------------------------------------------------

interface EngineAttack {
  readonly action?: number;
  readonly count: string;
}

/** A slug of the action's English name, without what is in brackets. */
function keyOf(name: string | undefined, where: string): string {
  const key = (name ?? '')
    .normalize('NFD')
    .replace(/\([^)]*\)|['’]|\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (key === '') throw new Error(`${where}: an action with no English name`);
  return key;
}

const ACTION_TEXT = new RegExp(`^(${ACTION_LISTS.join('|')})\\.(\\d+)\\.(.+)$`);

function fromMonster(entry: SrdEntry, text: Texts): Pick<Draft, 'data' | 'text'> {
  const keys = new Map<string, string>(
    ACTION_LISTS.flatMap((list) =>
      ((entry.data[list] as readonly Json[] | undefined) ?? []).map((_, i) => [`${list}.${i + 1}`, keyOf(text['en']?.[`${list}.${i + 1}.name`], `${entry.id} ${list}.${i + 1}`)] as const),
    ),
  );
  const key = (list: string, position: number): string => {
    const found = keys.get(`${list}.${position}`);
    if (found === undefined) throw new Error(`${entry.id}: no ${list}.${position}`);
    return found;
  };
  const attack = ({ action, count, ...rest }: EngineAttack): Json => ({
    ...rest,
    ...(action === undefined ? {} : { action: key('actions', action) }),
    count: /^\d+$/.test(count) ? Number(count) : count,
  });
  const lists = ACTION_LISTS.flatMap((list) => {
    const actions = entry.data[list] as readonly Json[] | undefined;
    if (actions === undefined) return [];
    const keyed = actions.map(({ multiattack, ...rest }, i) => ({
      key: key(list, i + 1),
      ...rest,
      ...(multiattack === undefined ? {} : { multiattack: (multiattack as EngineAttack[]).map(attack) }),
    }));
    return [[list, keyed] as const];
  });
  const textKey = (name: string): string => {
    const match = ACTION_TEXT.exec(name);
    return match ? `${match[1]}.${key(match[1] ?? '', Number(match[2]))}.${match[3]}` : name;
  };
  return {
    data: { ...entry.data, ...Object.fromEntries(lists) },
    text: Object.fromEntries(Object.entries(text).map(([lang, own]) => [lang, Object.fromEntries(Object.entries(own).map(([name, value]) => [textKey(name), value]))])),
  };
}

// --- entries --------------------------------------------------------------------------------------------------------

/** An entry of the vendor's data, with its texts by language, in our format. */
export function fromEngine(entry: SrdEntry, text: Texts): Draft {
  const head = { kind: entry.kind, ...(entry.parent === undefined ? {} : { parent: entry.parent }) };
  if (entry.kind === 'monster') return { ...head, ...fromMonster(entry, text) };
  const { prerequisites, requires, heroicInspiration, withSpell, ...data } = entry.data;
  // Where both are written the engine reads `requires`, which says all of it (the Grappler's scores).
  const listed = prerequisites === undefined ? null : fromPrerequisites(prerequisites as Prerequisite[]);
  const condition = requires === undefined ? listed : fromRequirement(String(requires));
  const use = { ...(heroicInspiration === undefined ? {} : { inspiration: heroicInspiration }), ...(withSpell === undefined ? {} : { withSpell }) };
  return {
    ...head,
    text,
    data: { ...data, ...(condition === null ? {} : { requires: condition }) },
    ...(entry.effects.length > 0 ? { effects: entry.effects.map((e) => fromEffect(e as EngineEffect)) } : {}),
    ...(Object.keys(use).length > 0 ? { use } : {}),
  };
}

/** The SRD pack in the content format, from the one whose rules are in the engine's. Throws when an entry does not fit. */
export function toContentPack(pack: TwentidePack): ContentPack {
  const { engine: _engine, extends: _none, entries, ...head } = pack;
  const converted = Object.entries(entries).map(([id, e]) => {
    const { effects = [] } = (e.rules ?? {}) as { readonly effects?: readonly unknown[] };
    const draft = fromEngine({ id, kind: e.kind, ...(e.parent === undefined ? {} : { parent: e.parent }), effects, data: e.data }, e.text as Texts);
    return [id, { ...draft, ...(e.visibility === undefined ? {} : { visibility: e.visibility }) }] as const;
  });
  return parseContentPack({ ...head, format: 2, entries: Object.fromEntries(converted) });
}
