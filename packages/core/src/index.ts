// Public API of @twentide/core.
export { EncodingError, type EncodingErrorCode } from './errors.ts';
export { utf8Decode, utf8Encode } from './encoding/utf8.ts';
export { fromBase64Url, toBase64Url } from './encoding/base64url.ts';
export { assertJson, canonicalBytes, canonicalJson, MAX_JSON_DEPTH, type Json } from './encoding/json.ts';
export { hashJson, sha256 } from './crypto/hash.ts';
export { DOMAINS, labelled, signedBodyDomain } from './crypto/domains.ts';
export {
  isValidPublicKey,
  PUBLIC_KEY_LENGTH,
  SEED_LENGTH,
  sign,
  SIGNATURE_LENGTH,
  signingKeyFromSeed,
  verify,
  type SigningKeyPair,
} from './crypto/ed25519.ts';
export { NoiseError, type NoiseErrorCode } from './noise/errors.ts';
export { deviceKeyId, noiseKeyPairFromSeed, noisePublicKey, sameKey, X25519_KEY_LENGTH, type NoiseKeyPair } from './noise/keys.ts';
export { IKHandshake, NOISE_MAX_MESSAGE, NOISE_PROTOCOL_NAME, NoiseTransport, type IKOptions } from './noise/ik.ts';
export { EffectError, LogError, type LogErrorCode } from './log/errors.ts';
export type {
  CampaignId,
  Command,
  CommandKey,
  DeviceId,
  Effect,
  EpochId,
  Fact,
  Key,
  LogPoint,
  Path,
  Reason,
  Roll,
  RuleId,
  SystemEvent,
  SystemFactType,
  UnsignedCommand,
  UnsignedFact,
} from './log/types.ts';
export { commandKey, newNonce, NONCE_BYTES, signCommand, verifyCommand } from './log/command.ts';
export { hashFact, signFact, verifyEpoch, type ChainFailure, type EpochCheck } from './log/fact.ts';
export { applyEffects, invertEffects } from './log/effects.ts';
export {
  RulesError,
  type AbilityKey,
  type AttackSheet,
  type CheckSheet,
  type ContentId,
  type DamageSheet,
  type DerivedSheet,
  type Explained,
  type ExplainTarget,
  type RulesCharacter,
  type RulesEngine,
  type RulesErrorCode,
  type RulesPacks,
  type RollSource,
  type RulesWarning,
  type SkillSheet,
  type GrantedSpellSheet,
  type ProficiencyLevel,
  type ResourceSheet,
  type SpellcastingSheet,
  type ChoiceGrant,
  type Given,
  type ChoiceOption,
  type ChoiceSheet,
  type ImprovementsSheet,
  type MakesFacts,
  type ModesFacts,
  type SpellFacts,
  type SpellPickSheet,
} from './rules/types.ts';
export { conditionRolls } from './rules/condition-rolls.ts';
export { srdEngine } from './rules/srd-engine.ts';
export { indexIds, LANGS, PackError, packBytes, packHash, packHashOfBytes, parseAnyPack, parsePack, toEnginePack, toEnginePacks } from './packs/index.ts';
export type { AnyPack, EnginePack, IdIndex, Lang, PackV1Entry, PackV1, PackErrorCode, Skipped } from './packs/index.ts';
export * from './state/types.ts';
export { encounterOf, encountersOf, type Encounter, type EncounterCharacter, type EncounterMonster } from './state/encounters.ts';
export { isNpc, revealOf } from './state/reveal.ts';
export { byDay, noteOf, notesOf, type Note, type NoteId, type NoteText, type StoredNote } from './state/journal.ts';
export { MAX_NAME, MAX_TEXT } from './commands/args.ts';
export { MAX_ENCOUNTER_MONSTERS, MAX_MONSTER_COPIES } from './commands/encounters.ts';
export { monsterInitiative, monsterNumbers, type MonsterNumbers } from './packs/monster-numbers.ts';
export { COLOURS, PATTERNS, SECOND_COLOURS, type Arms, type Colour, type Pattern, type SecondColour } from './state/arms.ts';
export { emptyStash, emptyState } from './state/initial.ts';
export { StateError, type StateErrorCode } from './state/errors.ts';
export { applyFact, replay, type Replayed } from './state/apply.ts';
export { convertFact } from './state/convert.ts';
export { logStart, migrateState, STATE_SCHEMA_VERSION } from './state/migrations.ts';
export { SNAPSHOT_EVERY, SNAPSHOT_LENGTH, snapshotDue, stateHash, takeSnapshot, type Snapshot } from './state/snapshot.ts';
export type { Clock, Connection, Log, Random, Storage, Transport } from './ports/types.ts';
export { ManualClock, MemoryStorage, MemoryTransport, SeededRandom } from './ports/memory.ts';
export { createDice, DICE_SEED_LENGTH, seededBytes, type Dice } from './rules/dice.ts';
export { ID_BYTES, newCampaignId, newEpochId, newId } from './log/ids.ts';
export type * from './trust/types.ts';
export { TrustError, type TrustErrorCode } from './trust/errors.ts';
export { signObject, verifySigned } from './trust/signed.ts';
export { deriveAuthority, keyId, sameHolder } from './trust/keys.ts';
export { parseRecoveryCode, personRoot, RECOVERY_BYTES, recoveryCode } from './trust/recovery.ts';
export {
  addRotation,
  canActAsDm,
  checkLease,
  checkTable,
  currentAuthority,
  hashGenesis,
  holds,
  makeGenesis,
  openTrust,
  revocableByDevice,
  type HistoryOptions,
  type LeaseCheck,
  type LeaseFailure,
  type TableFailure,
  type Trust,
} from './trust/trust.ts';
export { ArgsError, type Args, type Author, type DropCode, type Handler, type HandlerResult, type Outcome, type PermissionCheck, type PipelineInput, type Resolution, type RulesCheck } from './pipeline/types.ts';
export { decidedKey, DECISION_TYPES } from './log/decision.ts';
export { MAX_COMMAND_LENGTH, MAX_IMPORT_LENGTH, MAX_PENDING, MAX_PENDING_LENGTH, processCommand, relatedKeys, undoTarget, resolveCommand, scopesOf, type ResolveInput } from './pipeline/pipeline.ts';
export { DECIDE_TYPES, isUndoOf } from './pipeline/decide.ts';
export { asRequest, cellFor, DEFAULT_PERMISSIONS, matrixPermission, requestsFor, requestsOf } from './permissions/matrix.ts';
export { createHandlers } from './commands/index.ts';
export { GRANTED_KINDS } from './commands/granted.ts';
export { changeOf, costOf, modesOn, type Cost, type ModeChange, type ModeOn } from './commands/modes.ts';
export { usesLeft, usesRecord } from './commands/counters.ts';
export { concentrationDc } from './commands/concentration.ts';
export { concentrationDue } from './commands/concentration.ts';
export { rollRange } from './commands/recharge.ts';
export { damageTaken, type DamagePart, type DamageTaken, type Defences, type PartTaken } from './rules/damage.ts';
export { grantsInspiration } from './commands/inspiration.ts';
export { goesAt } from './commands/making.ts';
export { characterFile, characterFileName, MAX_EXPORT_BYTES, readCharacterFile, type CharacterFile, type CharacterFileProblem, type ReadCharacterFile } from './commands/character-file.ts';
export { MAX_CARRIED_LENGTH, type CarriedCharacter } from './commands/carried.ts';
export { missingContent } from './commands/import.ts';
export { CHARACTER_FIELDS, type CorrectField, type FieldRepair } from './commands/correct.ts';
export { createRulesCheck, createSheetDeriver, sheetOf, toRules } from './rules/check.ts';
export { EXPERIENCE_BY_LEVEL, experienceFloor, experienceOf, levelsDue, MAX_EXPERIENCE, nextLevelAt } from './rules/experience.ts';
export { isOverrideKey, overrideKeys, overrideRange, PROFICIENCY_LEVELS, valueOf } from './rules/overrides.ts';
export type { Band, CharacterInFight, CharacterSummary, CombatView, CommandResult, DmView, HistoryEntry, HistoryTarget, HistoryTurn, Life, MonsterView, PendingView, PlayerView, PlayerVisibleSettings, View, ViewContext, Viewer } from './views/types.ts';
export { authorPerson, bandOf, lifeOf, outsideView, view, visibilityNow } from './views/view.ts';
export { seenState } from './views/seen.ts';
export { filterReasons, history, historyEntry, NOT_POSSIBLE, resultFor, type ViewHistoryOptions } from './views/history.ts';
export { removedMonsters, type RemovedMonster } from './views/removed-monsters.ts';
export { HISTORY_PAGE, historyPage, inOrder, recentHistory, type HistoryPage, type PageAsked } from './views/history-pages.ts';
export { applyViewPatch, diffViews, type JsonPatchOp } from './views/patch.ts';
export { predict, type Prediction } from './views/predict.ts';
export { epochStartEvent, epochStartOf, leaseMismatch, ownLease, PROTOCOL_RANGE, type EpochStart } from './log/epoch.ts';
export { Assembler, FRAME_PAYLOAD, FrameError, MAX_ASSEMBLING, MAX_CLIENT_MESSAGE, MAX_TABLE_MESSAGE, split } from './protocol/frames.ts';
export { Channel, comparisonCode } from './protocol/channel.ts';
export { keepalive, MISSED_PINGS, PING_INTERVAL_MS, type Keepalive } from './protocol/keepalive.ts';
export {
  MAX_COMMANDS_PER_SUBMIT,
  MAX_PACK_PARTS,
  PACK_PART,
  PACK_WINDOW,
  parseClientMessage,
  parseHello,
  PROTOCOL_VERSION,
  ProtocolError,
  type ClientMessage,
  type Hello,
  type Refusal,
  type TableMessage,
  type ViewPatch,
  type Welcome,
} from './protocol/messages.ts';
export {
  ANSWER_TIMEOUT_MS,
  STALE_VIEW_MS,
  ClientError,
  newClientState,
  OUTBOX_MAX_AGE_MS,
  RATE_LIMITED_RETRY_MS,
  SUBMIT_PER_SECOND,
  TableClient,
  type ClientErrorCode,
  type ClientOptions,
  type ClientState,
  type OutboxEntry,
} from './client/client.ts';
export { packUses, type PackUse } from './state/pack-uses.ts';
export { packsOf, type PackStore, type PackTransfer } from './client/packs.ts';
export { shownView, type Predictor, type Shown, type ShownStatus } from './client/shown.ts';
