// Campaign commands. The pipeline requires act-as-dm; handlers check only consistency.
import * as v from 'valibot';
import { keyId } from '../trust/keys.ts';
import type { Handler } from '../pipeline/types.ts';
import type { RulesPacks } from '../rules/types.ts';
import { packUses } from '../state/pack-uses.ts';
import type { CampaignState, Category, PermissionCells, PermissionRow } from '../state/types.ts';
import { characterId, key, name, parseArgs } from './args.ts';
import { done, drop, own, put, refuse, set } from './effects.ts';

const CATEGORIES = ['play', 'inventory', 'acquire', 'override', 'spells', 'build', 'advance', 'text', 'combat', 'world', 'homebrew'] as const satisfies readonly Category[];
const ruleId = v.pipe(v.string(), v.regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/));

const handler = (resolve: Handler['resolve']): Handler => ({ category: 'campaign', version: 1, resolve });

const packHashes = v.record(v.pipe(v.string(), v.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)), v.string());

const createSchema = v.strictObject({
  name,
  dmName: name,
  packs: packHashes,
  engine: v.string(),
  roomSecret: v.string(),
});

const createCampaign = handler((state, args, _dice, by) => {
  const a = parseArgs(createSchema, args);
  if (state.campaign.name !== '') return refuse('campaignExists');
  const { campaign } = state;
  return done(
    set(['campaign', 'name'], a.name, campaign.name),
    set(['campaign', 'packs'], a.packs, campaign.packs),
    set(['campaign', 'engine'], a.engine, campaign.engine),
    set(['campaign', 'roomSecret'], a.roomSecret, campaign.roomSecret),
    put(['members', by.person], { name: a.dmName, role: 'dm' }, own(state.members, by.person)),
  );
});

const closeTable = handler((_state, args) => {
  parseArgs(v.strictObject({}), args);
  return done();
});

const renameCampaign = handler((state, args) => {
  const a = parseArgs(v.strictObject({ name }), args);
  return done(set(['campaign', 'name'], a.name, state.campaign.name));
});

const settingSchema = v.variant('key', [
  v.strictObject({ key: v.literal('visibility.during'), value: v.picklist(['none', 'summary', 'summary+resources']) }),
  v.strictObject({ key: v.literal('visibility.outside'), value: v.picklist(['none', 'summary']) }),
  v.strictObject({ key: v.literal('conflictWinner'), value: v.picklist(['player', 'dm', 'ask']) }),
  v.strictObject({ key: v.literal('monsterReveal'), value: v.picklist(['hidden', 'name', 'band']) }),
  v.strictObject({ key: v.literal('advancement'), value: v.picklist(['levels', 'experience']) }),
]);

const setSetting = handler((state, args) => {
  const a = parseArgs(settingSchema, args);
  const { settings } = state.campaign;
  if (a.key === 'conflictWinner') return done(set(['campaign', 'settings', 'conflictWinner'], a.value, settings.conflictWinner));
  if (a.key === 'monsterReveal') {
    // Absent means `name`, so a campaign that never chose keeps no field.
    const path = ['campaign', 'settings', 'monsterReveal'];
    const now = settings.monsterReveal;
    if ((now ?? 'name') === a.value) return done();
    return done(a.value === 'name' ? drop(path, now) : put(path, a.value, now));
  }
  if (a.key === 'advancement') {
    const path = ['campaign', 'settings', 'advancement'];
    const now = settings.advancement;
    if ((now ?? 'levels') === a.value) return done();
    return done(a.value === 'levels' ? drop(path, now) : put(path, a.value, now));
  }
  const part = a.key === 'visibility.during' ? 'during' : 'outside';
  return done(set(['campaign', 'settings', 'visibility', part], a.value, settings.visibility[part]));
});

/** A cell of the matrix, or whether a `no` on one's own character is a request; null follows everyone, else the default. */
const permissionSchema = v.union([
  v.strictObject({
    player: v.optional(key),
    category: v.picklist(CATEGORIES),
    scope: v.picklist(['mine', 'others', 'table']),
    value: v.nullable(v.picklist(['yes', 'no', 'approval'])),
  }),
  v.strictObject({
    player: v.optional(key),
    category: v.picklist(CATEGORIES),
    requests: v.nullable(v.picklist(['on', 'off'])),
  }),
]);

type Entry = keyof PermissionCells;

/** `row` with one entry set, or removed when `value` is null; a category with no entry left is removed too. */
function withEntry(row: PermissionRow, category: Category, entry: Entry, value: string | null): PermissionRow {
  const { [entry]: _old, ...cells } = row[category] ?? {};
  const next = value === null ? cells : { ...cells, [entry]: value };
  const { [category]: _row, ...others } = row;
  return Object.keys(next).length === 0 ? others : { ...others, [category]: next };
}

const setPermissions = handler((state, args) => {
  const a = parseArgs(permissionSchema, args);
  const [entry, value]: [Entry, string | null] = 'requests' in a ? ['requests', a.requests] : [a.scope, a.value];
  const { table, players } = state.permissions;
  if (a.player === undefined) return done(set(['permissions', 'table'], withEntry(table, a.category, entry, value), table));
  if (!own(state.members, a.player)) return refuse('notAMember');
  const before = own(players, a.player);
  const after = withEntry(before ?? {}, a.category, entry, value);
  if (Object.keys(after).length === 0) return before ? done(drop(['permissions', 'players', a.player], before)) : done();
  return done(put(['permissions', 'players', a.player], after, before));
});

const setHouseRule = handler((state, args) => {
  const a = parseArgs(v.strictObject({ rule: ruleId, allow: v.boolean() }), args);
  const before = own(state.campaign.houseRules, a.rule);
  if (a.allow) return done(put(['campaign', 'houseRules', a.rule], true, before));
  return before === undefined ? done() : done(drop(['campaign', 'houseRules', a.rule], before));
});

const admitDevice = handler((state, args) => {
  // `via`: the server knew whose it is by their account, and nobody was asked.
  const a = parseArgs(v.strictObject({ device: key, person: key, via: v.optional(v.literal('account')) }), args);
  const id = keyId(a.device);
  if (id === null) return refuse('invalidArgs');
  const entry = own(state.devices, id);
  if (entry?.revoked) return refuse('revoked');
  if (entry) return refuse('exists');
  if (!own(state.members, a.person)) return refuse('notAMember');
  return done(put(['devices', id], { person: a.person }, undefined));
});

const revokeDevice = handler((state, args) => {
  const a = parseArgs(v.strictObject({ device: key }), args);
  const id = keyId(a.device);
  if (id === null) return refuse('invalidArgs');
  const entry = own(state.devices, id);
  if (!entry) return refuse('notAdmitted');
  if (entry.revoked) return refuse('revoked');
  return done(set(['devices', id], { ...entry, revoked: true }, entry));
});

const addMember = handler((state, args) => {
  const a = parseArgs(v.strictObject({ person: key, name }), args);
  if (own(state.members, a.person)) return refuse('exists');
  return done(put(['members', a.person], { name: a.name, role: 'player' }, undefined));
});

/** The characters of a member who leaves stay in the campaign, with no owner. */
const unassign = (state: CampaignState, person: string) =>
  Object.values(state.characters)
    .filter((c) => c.owner === person)
    .map((c) => set(['characters', c.id, 'owner'], null, person));

const removeMember = handler((state, args) => {
  const a = parseArgs(v.strictObject({ person: key }), args);
  const member = own(state.members, a.person);
  if (!member) return refuse('notAMember');
  if (member.role === 'dm') return refuse('isDm');
  const devices = Object.entries(state.devices)
    .filter(([, d]) => d.person === a.person && !d.revoked)
    .map(([id, d]) => set(['devices', id], { ...d, revoked: true }, d));
  return done(...unassign(state, a.person), ...devices, drop(['members', a.person], member));
});

const assignCharacter = handler((state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId, person: v.nullable(key) }), args);
  const character = own(state.characters, a.character);
  if (!character) return refuse('noCharacter');
  if (a.person !== null && !own(state.members, a.person)) return refuse('notAMember');
  const at = ['characters', a.character];
  const played = a.person !== null && character.npc ? [set([...at, 'npc'], false, true)] : [];
  return done(set([...at, 'owner'], a.person, character.owner), ...played);
});

/** Marks a character as one nobody is to play, or takes the mark back. */
const setNpc = handler((state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId, npc: v.boolean() }), args);
  const character = own(state.characters, a.character);
  if (!character) return refuse('noCharacter');
  if (a.npc && character.owner !== null) return refuse('played');
  return character.npc === a.npc ? done() : done(set(['characters', a.character, 'npc'], a.npc, character.npc));
});

/** Absent while a character is played, `true` while it rests in the archive: no format of the state changes. */
const archiveCharacter = handler((state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId }), args);
  const character = own(state.characters, a.character);
  if (!character) return refuse('noCharacter');
  if (character.archived) return refuse('alreadyArchived');
  if (Object.values(state.combat?.combatants ?? {}).some((c) => c.kind === 'character' && c.character === a.character)) return refuse('inCombat');
  return done(put(['characters', a.character, 'archived'], true, undefined));
});

const restoreCharacter = handler((state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId }), args);
  const character = own(state.characters, a.character);
  if (!character) return refuse('noCharacter');
  if (!character.archived) return refuse('notArchived');
  return done(drop(['characters', a.character, 'archived'], true));
});

/**
 * The packs of the campaign from its next epoch on. The program's own stays, and so does one whose content the
 * campaign refers to.
 */
const setPacks = (packs: RulesPacks): Handler => handler((state, args) => {
  const a = parseArgs(v.strictObject({ packs: packHashes }), args);
  const before = state.campaign.packs;
  const removed = Object.keys(before).filter((id) => own(a.packs, id) === undefined);
  if (removed.includes('srd52')) return refuse('invalidArgs');
  if (removed.some((id) => packUses(state, id, (content) => packs.resolve(content)).length > 0)) return refuse('packInUse');
  return done(set(['campaign', 'packs'], a.packs, before));
});

/** The campaign commands that need the campaign's packs. */
export const packHandlers = (packs: RulesPacks): Readonly<Record<string, Handler>> => ({ setPacks: setPacks(packs) });

export const campaignHandlers: Readonly<Record<string, Handler>> = {
  createCampaign,
  closeTable,
  renameCampaign,
  setSetting,
  setPermissions,
  setHouseRule,
  admitDevice,
  revokeDevice,
  addMember,
  removeMember,
  assignCharacter,
  setNpc,
  archiveCharacter,
  restoreCharacter,
};
