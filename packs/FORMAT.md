# Pack format

A pack is one JSON file (UTF-8, at most 32 MiB) that adds content to a campaign: spells, items, monsters, classes, rules.
This is format 2. The schemas are in [`packages/core/src/packs/v2`](../packages/core/src/packs/v2); where this page and
the code differ, the code is right.

The program reads the content of the file, not its name. By convention it is `<id>-<version>.twentide.json`.

To check a file without opening a campaign, in a copy of this repository after `npm ci`:

```
npm run check-pack -- my-pack.twentide.json
```

It names the mistakes: first those in the shape of the file, five at a time, then every name that leads nowhere. It also names the
entries with an effect that is not applied yet. After the file, add the packs it requires, if any
besides the SRD's.

## What to put in a pack

Your own creations: the spells, items, monsters and classes of your table. If you own a book that is not in the SRD, you can also write
what you use from it into a pack for your own table. The program does not provide such content. A pack added to a campaign stays with it: on
the PC or the server that keeps the campaign and, unless it is a `dm` pack, on the devices of its players.

Before you share a pack with anybody else, make sure that everything in it is yours to share, or under a licence that allows it: owning a book does not
give the right to distribute its text. Say the licence in `licence`, and in `attribution` the notice it asks for.

An entry can start as `text` alone, which is enough to read it at the table. Add `data` to have it counted, then `effects`.

## Example

```json
{
  "kind": "pack",
  "format": 2,
  "id": "example",
  "version": "1.0.0",
  "title": { "en": "Example pack" },
  "licence": "CC-BY-4.0",
  "visibility": "players",
  "languages": ["en"],
  "requires": [{ "id": "srd52", "version": "5.2.1" }],
  "entries": {
    "example:spell/ember-dart": {
      "kind": "spell",
      "text": { "en": { "name": "Ember Dart", "desc": "A dart of embers flies at one creature.", "range": "60 feet" } },
      "data": {
        "level": 1,
        "school": "evocation",
        "classes": ["srd52:class/wizard"],
        "attackType": "ranged",
        "damage": [{ "damageType": { "index": "fire" }, "damageAtSlotLevel": { "1": "2d8", "2": "3d8" } }]
      }
    },
    "example:feat/stone-skin": {
      "kind": "feat",
      "text": { "en": { "name": "Stone Skin", "desc": "You are hard to hurt." } },
      "data": { "category": "general", "requires": { "all": [{ "level": 4 }, { "ability": { "ability": "con", "score": 13 } }] } },
      "effects": [
        { "type": "modifier", "target": "ac", "value": 1, "when": "unarmored" },
        { "type": "when", "requires": { "level": 10 }, "effects": [{ "type": "defense", "kind": "resistance", "damage": "cold" }] }
      ]
    }
  },
  "extends": {
    "srd52:species/dwarf": { "effects": [{ "type": "proficiency", "category": "tool", "target": "smiths-tools" }] }
  }
}
```

## The file

| Field | | Value |
|---|---|---|
| `kind` | required | `"pack"` |
| `format` | required | `2` |
| `id` | required | lowercase letters and digits, no hyphens. Unique among the packs of a campaign: choose one nobody else would, because a file with the same id updates the pack |
| `version` | required | `x.y.z`, or `x.y.z-suffix`, which `requires` accepts as `x.y.z` |
| `title` | required | text by [language](#languages) |
| `licence` | required | an SPDX identifier, or `private`. Not checked |
| `attribution` | | the notice the licence asks for |
| `authors` | | names of who wrote it, up to 20 |
| `url` | | where it is published: an `https://` address, shown as text |
| `description` | | what it holds, by [language](#languages), up to 2,000 characters |
| `visibility` | required | `players`, or `dm`: the pack is never sent to players |
| `languages` | required | the codes of the [languages](#languages) its texts are in |
| `requires` | | other packs, each `{ id, version }`, at that version or later |
| `entries` | required | entries by id |
| `extends` | | additions to entries of other packs, by id |
| `aliases` | | retired ids of this pack, each with the id that replaces it |

**Ids** are `pack:kind/slug`, such as `srd52:spell/fireball`: the id of the pack, the entry's `kind`, and a slug of lowercase
letters, digits and hyphens. Those of the SRD are in [`srd/ids.snapshot.txt`](srd/ids.snapshot.txt), and
[its pack](srd/srd52-5.2.1-twentide.17.twentide.json) has an example of nearly everything: look for an entry like yours.

**Unknown fields are errors**, everywhere but in the keys of `text`.

### Languages

A text is given by language, under a code such as `en`, `it`, `es` or `pt-BR`. The app itself is in English and Italian. Whoever reads
the app in a language the entry does not have sees it in English, or else in the first language it has; the search finds its name in all of them.

Casting times, durations and the rolls a text speaks of are read from the words only in English and Italian.

## Entries

| Field | | Value |
|---|---|---|
| `kind` | required | one of the [kinds](#kinds) |
| `text` | required | by language, then by key. May be `{}`: the slug is shown as the name |
| `parent` | | the id it belongs to: the class of a subclass, the feature of an option |
| `visibility` | | `dm`: players are not offered it. In a `players` pack it still reaches their devices, so it is no secret |
| `data` | | the facts of its [kind](#kinds) |
| `effects` | | what it changes on whoever has it ([effects](#effects)) |
| `use` | | how it is used in play ([use](#use)) |

An entry with none of `data`, `effects` and `use` is shown and not computed.

Text keys are flat. `name` and `desc` are used by every kind; a spell also has `castingTime`, `range`, `duration`, `material`
and `higherLevel`, a feat `prerequisite`, a language `note`, a monster `alignment`, `languages`, `immunities`,
`resistances`, `vulnerabilities` and the texts of its [actions](#monsters). The program shows them, in another [language](#languages)
when theirs is missing. A key it does not know is kept and not shown.

### Extending another pack's entry

`extends` takes the fields of an entry, all optional, under the id of the other pack's entry. The other pack must be in
`requires`. An extension only adds: what the other pack says, its texts included, cannot be corrected.

- `data` and `use`: only keys the entry does not have yet. `classes` of an SRD spell cannot be extended, for example: offer the spell
  with a [`spellList`](#effects) effect instead. The whole must be valid once put together.
- `effects`: added after the entry's own.
- `parent` and `kind`, when given, must be those of the entry.
- `text` and `visibility` cannot be given: nothing reads them yet.

### Retiring an id

Characters keep the ids they were saved with. A new version of a pack must keep every id of the one before, as an entry or as
an alias: `"aliases": { "example:spell/old-name": "example:spell/new-name" }`. An alias keeps the kind. If it points inside the
pack, it points to an entry and not to another alias.

The `id` of a `choice` and the `key` of a monster's action must not change either: what a player picked is saved under them. The program
does not check this. Two choices of one entry need different ids.

## Kinds

Fields followed by `?` are optional; the others are required, as `[]` when there is nothing to say. *Ability* is `str`, `dex`, `con`, `int`, `wis` or `cha`; *rest* is `short` or `long`;
*dice* is `2d6+3`; *size* is `tiny`, `small`, `medium`, `large`, `huge` or `gargantuan`; *damage type* is one of the thirteen, in
lowercase; *proficiency* is `skill:`, `save:`, `weapon:`, `armor:` or `tool:` and a slug (`skill:stealth`).

| Kind | `data` |
|---|---|
| `spell` | all optional: `level` (0-9), `school` (slug), `classes` (ids), `ritual`, `concentration`, `components` (`V`, `S`, `M`), `attackType` (`ranged`, `melee`), `attacksAtSlotLevel`, `attacksAtCharacterLevel`, `hitsAtSlotLevel`, `damage`, `dc`, `areaOfEffect`, `healAtSlotLevel` |
| `item` | all optional: `category`, `cost` `{ amount, unit }`, `weight` (pounds), `attunement`, `enhancement` (1 to 3, on a weapon), `copyOf` (id of the plain weapon, on a weapon), `rarity`, `slot`, and one of `gear`, `tool`, `poison`, `vehicle`, `weapon`, `armor` |
| `class` | [below](#classes): `hitDie`, `primaryAbility`, `startingChoices`, `multiclassing`, `spellcasting?`, `levels` `[{ level, abilityScoreImprovements, features, cantripsKnown?, spellsKnown?, spellSlots?, classSpecific }]` |
| `subclass` | `levels` `[{ level, features, cantripsKnown?, spellsKnown?, spellSlots? }]`; `spellcasting?` ([below](#spells-from-a-subclass)); `spells` always prepared `[{ classLevel, spell }]`; `expanded`, ids of spells added to the list the class chooses from |
| `feature` | `level?`, `class?`, `subclass?`, `activation?` (`action`, `bonus`, `reaction`), `requires?` (a [condition](#conditions), checked when the feature is an option of a choice, not when a class gives it), `replaces?` (ids of features; not used yet). Give `class` or `subclass` to a feature that one of them gives: `minLevel` and `table` read the levels of that class, or else of the character |
| `trait` | `class?`, `activation?`, `traitSpecific?` (a breath weapon) |
| `option` | `{}`. A choice within its `parent` feature |
| `feat` | `category` (`origin`, `general`, `fighting-style`, `epic-boon`), `requires?` (a [condition](#conditions)), `builtIn?` (`true`: never offered for an ability score improvement), `featureNamed?` (the English name of a feature the character must have), `variantOf?` (id of the feat it is a version of) |
| `species` | `size?`, `speed` (feet) |
| `subspecies` | `{}`. Nobody can pick one yet: offer lineages as a `choice` of traits of the species |
| `background` | `abilityScores?`, shown when the entry is read, and `startingChoices?`, not used yet. The ability increases are `effects` ([example](#backgrounds)) |
| `monster` | see [monsters](#monsters) |
| `condition` | `incapacitates?`: `true` when it leaves a creature Incapacitated |
| `reserve` | a pool of points several entries share: `recharge` (rest), `fills?` (`rest`, the default, or `play`: it starts empty), `livesWith?` (with `play`: the id of a feature; it empties when the last mode of that feature ends) |
| `skill` | `ability`. The sheet lists only the skills of the SRD |
| `language` | `type` (`standard`, `exotic`, `secret`) |
| `proficiency` | `category` (`skill`, `save`, `weapon`, `armor`, `tool`), `target` (slug) |
| `property` | of a weapon: `mastery?` |
| `ability`, `alignment`, `school` | `{}` |
| `deity`, `damage`, `component`, `resource`, `rule`, `sound`, `scene` | none: text only |

The exact shapes of the other nested fields are in [`data.ts`](../packages/core/src/packs/v2/data.ts).

### Spells

The effects of a spell count while it is in effect on a character, not for who knows it. These shapes are not those of a monster's
actions:

```
"damage": [{ "damageType": { "index": "fire" }, "damageAtSlotLevel": { "3": "8d6" } }]     or "damageAtCharacterLevel" for a cantrip
"attacksAtSlotLevel": { "2": 3, "3": 4 }                                                   or "attacksAtCharacterLevel" for a cantrip: several attacks, `damage` is of each
"hitsAtSlotLevel": { "1": 3, "2": 4 }                                                      no roll to hit: how many times `damage` strikes
"dc": { "dcType": { "index": "dex" }, "dcSuccess": "half" }                                or "none", "other"
"areaOfEffect": { "size": 20, "type": "sphere" }                                           or cube, emanation, line, cone, cylinder
"healAtSlotLevel": { "1": "2d8 + MOD" }
```

### Items

`category` is `adventuring-gear`, `magic-items`, `mounts-and-vehicles`, `tools`, `weapon` or `armor`; `rarity` is `common`,
`uncommon`, `rare`, `very-rare`, `legendary` or `artifact`; `slot` is `body`, `oneHand`, `twoHands`, `neck`, `shield`, `waist`, `feet`,
`arms`, `shoulders`, `head`, `hands` or `ring`; the `unit` of a cost is `cp`, `sp` or `gp`. The effects of an item count while it is equipped, and also attuned when `attunement` is
`true`; until then a weapon or an armor is a plain one, with no `enhancement` or effects. A `weapon` and an `armor` need `category` and `cost`:

```json
{
  "example:item/ring-of-calm": {
    "kind": "item",
    "text": { "en": { "name": "Ring of Calm", "desc": "Nothing startles you." } },
    "data": { "category": "magic-items", "rarity": "uncommon", "slot": "ring", "attunement": true },
    "effects": [{ "type": "modifier", "target": "initiative", "value": 1 }]
  },
  "example:item/reed-blade": {
    "kind": "item",
    "text": { "en": { "name": "Reed Blade" } },
    "data": {
      "category": "weapon", "cost": { "amount": 20, "unit": "gp" }, "weight": 3,
      "weapon": {
        "category": "martial", "kind": "melee", "damage": { "dice": "1d8", "type": "slashing" }, "range": { "normal": 5 },
        "properties": ["srd52:property/finesse"], "mastery": "srd52:property/mastery-sap", "proficiency": ["weapon:martial-weapons"]
      }
    }
  },
  "example:item/reed-coat": {
    "kind": "item",
    "text": { "en": { "name": "Reed Coat" } },
    "data": {
      "category": "armor", "cost": { "amount": 60, "unit": "gp" }, "weight": 15,
      "armor": {
        "category": "light", "base": 12, "dexBonus": true, "stealthDisadvantage": false, "strengthMinimum": 0,
        "proficiency": ["armor:light-armor", "armor:all-armor"]
      }
    }
  }
}
```

Any one of the proficiencies listed is enough. A magic weapon has `enhancement`, 1 to 3, added to the attack and damage rolls made with that
weapon alone; an `attack` or `damage` modifier counts for every weapon attack. A magic longsword names the plain one in `copyOf`
(`srd52:item/longsword`), so that who has mastered longswords can use its `mastery`; it still needs a whole `weapon` of its own. A magic armor, shield or ring gives its bonus with a `modifier` on `ac`.
The charges of an item are a counter on the sheet, spent by hand or by the spells in `casts`. Those spent are kept with the item, so they go with it
to whoever receives it.

### Classes

```json
{
  "example:class/warden": {
    "kind": "class",
    "text": { "en": { "name": "Warden", "desc": "You keep watch." } },
    "data": {
      "hitDie": 8, "primaryAbility": ["wis"], "startingChoices": [],
      "multiclassing": { "prerequisites": [{ "ability": "wis", "minimum": 13 }], "proficiencies": ["armor:light-armor"] },
      "spellcasting": { "ability": "wis", "startsAtLevel": 1, "preparation": { "type": "prepared", "levelDivisor": 1, "fromTable": true } },
      "levels": [
        {
          "level": 1, "abilityScoreImprovements": 0, "features": ["example:feature/watch"],
          "cantripsKnown": 2, "spellsKnown": 4, "spellSlots": [2, 0, 0, 0, 0, 0, 0, 0, 0], "classSpecific": { "watches": 2 }
        }
      ]
    },
    "effects": [
      { "type": "proficiency", "category": "save", "target": "wis" },
      { "type": "proficiency", "category": "armor", "target": "light-armor" },
      { "type": "choice", "id": "skills", "choose": 2, "grants": "proficiency", "from": ["skill:insight", "skill:perception", "skill:stealth"] }
    ]
  },
  "example:feature/watch": {
    "kind": "feature",
    "text": { "en": { "name": "Watch", "desc": "Nobody surprises you." } },
    "data": { "level": 1, "class": "example:class/warden" },
    "effects": [{ "type": "uses", "term": { "table": "watches" }, "recharge": "long" }]
  }
}
```

The example shows the first row alone: `levels` needs one for each level from 1 to 20, or the pack is refused. It is refused too when, from the level the class
casts at, a row has no `spellSlots` (or no `spellsKnown`, when that is what counts them), and when a feature reads a column that a row does not have. `features` are those gained at that level; every
other number is the total at that level. `classSpecific` holds the other columns of the class's table, by name. Saving throws,
armor, weapons and skills are effects of the class.

`preparation` is `{ "type": "known" }`, `{ "type": "prepared", "levelDivisor": 1 }` or
`{ "type": "spellbook", "initial": 6, "perLevel": 2 }` (spells in the book at level 1 and at each level after it). With
`"fromTable": true`, `spellsKnown` is how many are prepared.

`"pact": true` in `spellcasting` is Pact Magic: the slots of a level are all of one spell level (`[0, 2]`), a short rest gives them back, and they
stay apart from those of other classes.

#### Spells from a subclass

A subclass can give spells to a class that has no `spellcasting`. The spells are known, and picked from the list of another class:

```
"spellcasting": { "ability": "int", "list": "srd52:class/wizard", "schools": ["illusion"], "startsAtLevel": 3, "kind": "third" },
"levels": [
  { "level": 3, "features": ["example:feature/veil"], "cantripsKnown": 2, "spellsKnown": 3, "spellSlots": [2] },
  { "level": 4, "features": [], "cantripsKnown": 2, "spellsKnown": 4, "spellSlots": [3] }
]
```

`schools`, when given, are those the spells known come from. `kind` says how the levels count for the slots of a character of several classes: `full`,
`half`, `third` or `pact`. A row counts until the next one, so only the levels where something changes are needed; one that changes the
spells has `spellSlots` and `spellsKnown` both.

### Backgrounds

```json
{
  "example:background/lamplighter": {
    "kind": "background",
    "text": { "en": { "name": "Lamplighter", "desc": "You kept the lamps of a harbour." } },
    "data": {},
    "effects": [
      { "type": "choice", "id": "plus-2", "choose": 1, "grants": "abilityBonus", "value": 2, "from": ["str", "con", "wis"] },
      { "type": "choice", "id": "plus-1", "choose": 1, "grants": "abilityBonus", "value": 1, "from": ["str", "con", "wis"] },
      { "type": "proficiency", "category": "skill", "target": "perception" }
    ]
  }
}
```

### Monsters

The shape of a monster's data is checked, not whether its numbers agree. The DM reads all of it as a stat block. A fight
uses the armor class, the hit points, the initiative, the damage types of attacks and saves, and what the monster resists.

Required: `type`, `size` (also `medium or small`), `armorClass` `[{ value, armor? }]`, `hitPoints`, `hitDice`, `hitPointsRoll`, `speed` (`walk`, and `climb`,
`swim`, `fly`, `burrow`, `hover`), `abilities`, `senses`, `passivePerception`, `challenge` (a number: `0.25`), `xp`,
`proficiencyBonus`, `conditionImmunities`. `senses` gives feet by name: `{ "darkvision": 60 }`.

Optional: `swarm`, `saves`, `skills`, `initiative` `{ bonus, score }`, `legendaryUses` `{ uses, inLair? }`, `damageImmunities`,
`damageResistances`, `damageVulnerabilities`, `forms` (ids of monsters), and the lists of actions `special`, `actions`,
`bonusActions`, `reactions`, `legendary`. A missing `initiative` or `legendaryUses` means "not known", not zero.

An action has a `key`, a slug unique in its list, and may have `attack`, `save`, `usage` and `spellcasting`; one in `actions`
may also have `multiattack`. Its texts are `<list>.<key>.name` and `<list>.<key>.desc`, such as `actions.bite.desc`. The
shapes are in [`monster.ts`](../packages/core/src/packs/v2/monster.ts).

`attack` and `save` say in numbers what the text says in words, and an action without them is only text. An action whose hit
asks for a save has both. Distances are in feet.

| Field | Contents |
|---|---|
| `attack` | `bonus`, `reach?`, `range?`, `longRange?`, and what a hit does |
| `save` | `ability`, `dc`, `range?`, `area?` `{ shape, size, width?, height? }` (`cone`, `cube`, `cylinder`, `emanation`, `line`, `sphere`), `half?` (`true`: a success halves the damage; without it a success takes none), and what a failure does |

What a hit or a failure does at once; what happens in later turns stays in the text:

- `damage?`: a list of `{ dice, type, conditional? }`. `conditional` is for damage dealt only when something in the text holds: `extra`
  is added to the rest, `instead` takes the place of the first of the list.
- `conditions?`: a list of `{ condition, escape?, maxSize?, until?, minutes?, saveEnds?, conditional? }`. `escape` is the DC to escape a
  grapple, `maxSize` the largest target it works on, `saveEnds` a save repeated at the end of the target's turns,
  `conditional` (`true`) a condition given only when something in the text holds. With no `until`, `minutes` or `saveEnds`,
  the text says when it ends.

`attackBonus`, `damage` and `dc` on the action itself, as earlier packs have them, are refused in a pack being added: nothing reads them.

```
"attack": { "bonus": 4, "reach": 5, "damage": [{ "dice": "1d6+2", "type": "piercing" }],
            "conditions": [{ "condition": "prone", "maxSize": "medium" }] }
"save": { "ability": "dex", "dc": 21, "area": { "shape": "cone", "size": 60 }, "half": true,
          "damage": [{ "dice": "17d6", "type": "fire" }] }
"conditions": [{ "condition": "stunned", "until": { "turnOf": "monster", "at": "end" } }]
"usage": { "type": "recharge on roll", "dice": "1d6", "minValue": 5 }
         { "type": "per day", "times": 3 }
         { "type": "recharge after rest", "restTypes": ["short", "long"] }
"multiattack": [{ "action": "bite", "count": 2 }]
```

## Conditions

What a feat, an option of a choice or a [`when`](#effects) asks for:

| Condition | Holds when |
|---|---|
| `{ "all": [...] }`, `{ "any": [...] }`, `{ "not": ... }` | all, at least one, or not |
| `{ "level": 4 }` | the character has that level |
| `{ "classLevel": { "class": id, "level": 3 } }` | the character has that level in the class |
| `{ "ability": { "ability": "con", "score": 13 } }` | the score is at least that. Not in a `when`, where it never holds |
| `{ "has": id }` | the character has that class, subclass, background, feature, trait or feat, or has equipped that item and the item has effects |
| `{ "flag": "name" }` | a `flag` effect with that name is in force |

## Effects

Each effect has a `type`. `minLevel` is the level from which it applies: of the class that gives it, or of the character.
`when`, on an effect that has it, is what is worn or held: `wearingArmor`, `heavyArmor`, `unarmored`, `noHeavyArmor`,
`lightOrNoArmor`, `unarmoredNoShield`, `noShield`, `wearingShield`, `ranged`, `melee`, `dueling`.

Write an effect that is put on somebody else (an aura, a spell) in the words of who gives it, as the rules do. On an ally:

- `plus` of `modifier` and `damageReduction`, `minLevel`, and a `when` that asks only for `level` or `classLevel` read **who gives it**, as
  they were when it was put. With no character behind it they count as zero, so `min` still holds;
- a `when` that asks for anything else gives nothing, and neither do the `uses`, `spends` and `choice` of a feature, a trait or a feat;
- the rest reads **who has it**: what is worn, the abilities of `unarmoredDefense`, the terms of `featureValue`.

The same entry from two givers counts once, with the highest number. Who holds the entry keeps their own.

A *term* is a number, or `{ text }`, `{ of: "proficiency" | "level" }`, `{ mod: ability }`, `{ score: ability }`,
`{ classLevel: id }`, `{ table: column }` (a column of `classSpecific`).

The ranges the numbers must be in are in [`effects.ts`](../packages/core/src/packs/v2/effects.ts).

These are accepted and not applied or shown yet, so say in `desc` what they do. Whoever adds the pack is told which entries have them: `carryingCapacity`, `d20Floor`, `rollDie`, `extraDamage`,
`damageReduction`, `spellDamage`, `spellHealing`, `selfHeal`, `checkBoost`.

**Numbers of the sheet**

| Type | Fields | What it does |
|---|---|---|
| `modifier` | `target`, `value`, `plus?`, `skill?`, `when?`, `minLevel?`, `min?` | adds `value`, and with `plus` an ability modifier or the proficiency bonus, to `ac`, `speed`, `initiative`, `attack`, `damage`, `hpPerLevel`, `hp`, `save`, `skill`, `spellAttack` or `spellDc`; at least `min` |
| `abilityBonus` | `ability`, `value`, `max?` | raises a score, up to `max` (20) |
| `abilityFloor` | `ability`, `value` | the score is at least `value` |
| `unarmoredDefense` | `base`, `add`, `shield`, `noDex?` | armor class without armor: `base`, Dexterity unless `noDex`, and the abilities in `add`; `shield` says whether one is allowed |
| `armorClassFloor` | `value` | the armor class is at least `value`, before other bonuses |
| `movement` | `mode`, `feet`, `when?` | a speed (`climb`, `swim`, `fly`, `burrow`) in feet, or `"walk"` for the walking speed |
| `speedMultiplier` | `value` | multiplies every speed |
| `sense` | `sense`, `range`, `when?` | `darkvision`, `blindsight`, `tremorsense` or `truesight`, in feet. The longest counts |
| `attunementMax` | `value` | how many items can be attuned |
| `carryingCapacity` | `value` | multiplies the carrying capacity |
| `halfProficiency` | `round`, `abilities?`, `skillsOnly?` | half the proficiency bonus on checks that do not use it |
| `d20Floor` | `value`, `on` | a lower die counts as `value`; `on` is `proficientSkills` |
| `rollAdvantage` | `on`, `skill?` | advantage on `initiative` or on the checks of a `skill` (every skill without one). On Perception, passive Perception is 5 higher |
| `rollDie` | `die`, `on`, `once?` | a die added to `check`, `attack` or `save`; `once`: it is spent by the first roll |

**Attack and defence**

| Type | Fields | What it does |
|---|---|---|
| `extraAttack` | `attacks`, `minLevel?` | attacks in one Attack action, in all: `2` for two. The most counts |
| `extraDamage` | `damageType`, `steps`, `note` | dice added to attacks, from `steps` `[{ minLevel, dice }]`; `note` is `oncePerTurn` |
| `unarmedStrike` | `dice`, `damageType` | what the unarmed strike deals |
| `critRange` | `min` | the lowest die that is a critical hit |
| `defense` | `kind`, `damage`, `when?` | `resistance`, `immunity` or `vulnerability` to a damage type |
| `damageReduction` | `value`, `plus?`, `damage?`, `when?`, `note?` | an amount off each hit |
| `conditionImmunity` | `condition` | the slug of a condition |

**What a character gains**

| Type | Fields | What it does |
|---|---|---|
| `proficiency` | `category`, `target`, `orExpertise?` | a proficiency; for a skill with `orExpertise`, expertise in it when the character is proficient from elsewhere. Or a language with `category: "language"`. A species whose own effects give a language loses the usual Common and two of choice: give those too, or put the language on a trait |
| `trait` | `id`, `minLevel?` | another entry: a trait, feature, feat or option |
| `choice` | `id`, `choose`, `grants`, `from`, and [more](#choices) | lets the player choose |
| `flag` | `id` | a name that conditions can ask for |
| `featureValue` | `name`, `term`, `minLevel?`, `bonus?` | a number shown with the feature. Terms of one `name` add up; of those with the same `bonus` only the highest counts |

**Spells**

| Type | Fields | What it does |
|---|---|---|
| `grantSpell` | `spell`, `minLevel?`, `free?`, `rest?`, `atWill?` | gives a spell; `free`: once per `rest` (long) without a slot; `atWill`: always without one |
| `spellAbility` | `ability` | the ability the spells of this entry are cast with |
| `spellList` | `spells`, `classes?`, `fromClasses?`, `noCantrips?` | spells added to the list to choose from, for `classes` or for all |
| `spellbookSchool` | `school`, `count`, `level?` | free spells of a school in the spellbook |
| `spellDamage` | `plus`, `spell?`, `school?`, `damageType?`, `once?` | an ability modifier added to the damage of spells |
| `spellHealing` | `plusSlotLevel?`, `maxDice?`, `selfPlusSlotLevel?` | changes the healing of spells |

**Counters**

| Type | Fields | What it does |
|---|---|---|
| `uses` | `term`, `recharge`, `minLevel?`, `pool?`, `min?`, `shortRegain?`, `regains?`, `fills?`, `livesWith?`, `casts?`, `reserve?` | a counter of `term` uses that a rest gives back, or points added to a `reserve` (then without `recharge`, `shortRegain`, `regains`, `fills` and `livesWith`). `pool`: an amount instead of single uses. `shortRegain`: uses a short rest gives back too. `regains`: on an item with `recharge: "long"`, what a long rest gives back, as dice or a number (`"1d6+4"`), instead of all. `fills: "play"`: it starts empty. `livesWith`: it empties when the last mode of that feature ends. `casts`: spells one use casts without a slot. Several `uses` of one entry add up into one counter: give them the same `recharge` |
| `spends` | one of `pool`, `reserve`, `entry`; `cost?`, `own?` | what using the entry costs (1): from a class's pool (`focus`, `channelDivinity`, `bardicInspiration`, `sorceryPoints`, `wildShape`), a reserve, or another entry's counter. `own: "first"`: its own uses first; `"too"`: one of them as well |
| `selfHeal` | `dice?`, `perLevel?`, `martialArts?`, `plus?`, `minimum?` | hit points regained by using it |
| `checkBoost` | `dice`, `spends` | dice added to a failed check, for a use of the entry `spends` |

**Under a condition**: `{ "type": "when", "requires": condition, "effects": [...] }`. Its effects apply while the
[condition](#conditions) holds.

### Choices

`grants` says what is chosen, and `from` lists what is offered:

| `grants` | `from` |
|---|---|
| `proficiency` | proficiencies |
| `language`, `expertise` | slugs of languages, of skills. Empty with `language`: every one that is not secret |
| `spell` | ids of spells |
| `trait`, `feat` | ids of traits, features, feats or options. Empty with `feat`: every feat |
| `mastery` | ids of items |
| `abilityBonus`, `spellAbility` | abilities |
| `size` | sizes |

Optional fields: `value` (the bonus of each `abilityBonus`); `chooseBy` (a column of `classSpecific` that gives the number;
`choose` is still required, and is not used then); `featCategory` (feats of this category from other packs are offered too). For spells: `spellLevel`, `spellUpTo`,
`spellClass`, `spellClasses` and `ritual` say what is offered when `from` is empty, and one of the first two is needed (`spellLevel` is that level, `spellUpTo` that level and below); `free`, `rest` and `atWill` are those of
`grantSpell`; `countsAsKnown` counts the picks among the spells the class knows.

## Use

| Field | Value |
|---|---|
| `modes` | the entry's `option` children can be switched on: `max?` at once (1), `duration?` `{ rounds, at: "start" \| "end" }`, `lasts?` until `shortRest`, `longRest` (the default) or `removed`, `pays?`, `freeChangeWith?` |
| `withSpell` | `true`: used while casting a spell, with its cost. Not together with `modes` |
| `makes` | the entry puts items in the inventory of whoever has it: `items` (ids), `lasts?` until the `longRest` (the default) or `shortRest` of who made them, `slot?` (1-9: a spell slot of that level or higher makes one too). Not together with `modes` or `withSpell` |
| `inspiration` | gives Heroic Inspiration at a `longRest` or at `turnStart` |

`pays` says when the cost is due: `always` (the default), `start` (changing mode is free) or `change` (only changing is paid).
With `freeChangeWith`, changing is free for a character that has that entry.

Each item made takes the entry's cost once: a use of its counter, or what it `spends`. So a feature that prepares three potions a day has `uses`
with a `term` of 3. The items left go at that rest of who made them, whoever carries them.

## When a pack is refused

Adding a pack to a campaign checks it whole, and the first mistakes are shown. Besides the rules above, it is refused when:

- a name leads nowhere: an id, a proficiency, a flag, a column, or a slug of a skill, language, condition or school;
- it uses a name of a pack that is not in `requires`;
- a `players` pack requires a `dm` one;
- a class has the same slug as a class already loaded;
- the table of a class has holes ([classes](#classes)), or a field is there that nothing reads;
- it has the id of a pack that comes with the program.

Once accepted, a pack keeps loading even if another pack changes: what no longer leads anywhere is skipped and listed for the DM.
The campaign records the hash of each pack: SHA-256 of `pack/hash/1`, a zero byte and the file as canonical JSON
([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)), in base64url.
