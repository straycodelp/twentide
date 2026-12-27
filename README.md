# Twentide

A companion app for D&D tables that play fifth edition with the 2024 rules. The DM runs the program on a PC, and the players open their
characters in the browser of their phones, over the local network. It needs no internet, no account and no server of ours. For a
table that is not all in one place, the same program [runs on a server of your own](deploy/README.md).

**It is in development, and there is no download yet.** To try it today, [build it from the source](#running-it-from-the-source). The
DM's program runs on Windows, the server on Linux. The files it saves can still change.

It is not a virtual tabletop: there are no maps or tokens. It is for a table that keeps its dice and miniatures, and wants the sheets,
the spells and the order of a fight to take care of themselves.

<img src=".github/images/fight.webp" width="800" alt="The DM's screen during a fight, in its second round: nine combatants in order of initiative, each with armor class and hit points. It is Vex's turn, Kara is poisoned, Brom concentrates on Bless, and a bugbear is marked as hidden.">

- **Sheets that explain themselves.** Every number is computed from the 2024 rules and says where it comes from. The DM can correct any
  of them by hand.
- **The DM decides.** What players may do is set by kind of action: allowed, to be approved, or denied. The DM sees the history and can
  undo.
- **Players see only what they may.** Hidden monsters and other players' private data never reach their phones.
- **Play:** hit points, spell slots, features and their uses, conditions, effects with a duration, concentration, inventory,
  encounters prepared in advance, initiative and turns.
- **Monsters:** the DM reads the whole stat block during the fight. The damage panel takes the types from the monster's attack and
  counts what each target resists. Attacks and damage are rolled with the dice on the table.
- **Content:** the SRD 5.2.1 in English and Italian, with [a few gaps](packs/srd/README.md#known-gaps), and your own content as [packs](packs/FORMAT.md): files you write, in any
  language, and add to a campaign. `npm run check-pack` names the mistakes in one before you add it.

On the players' phones:

<p>
  <img src=".github/images/sheet.webp" width="260" alt="Vex's sheet on a phone: an elf wizard of level 5 with 28 of 37 hit points, armor class, initiative and speed, buttons for damage, healing and rests, and the hit dice. A banner says it is Vex's turn.">
  <img src=".github/images/turn.webp" width="260" alt="The same fight on Vex's phone, during Vex's turn: hit points, armor class, speed and spell slots, and the actions, each with what to roll. The Goblin Boss shows only its name.">
  <img src=".github/images/explain.webp" width="260" alt="What Vex's Arcana bonus is made of: Intelligence +5, proficiency +3, expertise +3, total +11. Below it, the player can ask the DM to correct it.">
</p>

## At the table

1. **Create a campaign** in the program.
2. **Add the players.** Under **Players** there is a QR code: they scan it from the same network. Admit each device only if the code on
   the phone is the one you see.
3. **Make the characters** and assign them. Players edit their own as far as the permissions let them.

**Choose a backup folder** under **Backups**: until then there are no automatic backups. Keep it on another disk or in a synced
folder: if the PC is lost, a backup opens on another one, where the players scan the QR code again and you admit them again.

**If a phone cannot connect,** it is usually the firewall. The installer adds a rule for the local network; from the source, Windows may ask
for it or block the program. The table listens on port 8787, or on the one in the `TWENTIDE_PORT` variable.

Campaigns are in `%APPDATA%\Twentide\campaigns`; the program run from the source keeps its own in `Twentide-dev`. **To update,** build the
installer again and run it: it closes the program and keeps the campaigns. Uninstalling keeps them too: to remove them, delete that folder.

## On a server of your own

One container holds many campaigns: DMs sign in with a code sent by email and run them in the browser, and the players join from
anywhere with a link. The backups of the whole service are encrypted, the one a DM downloads is not, and a campaign moves there from
the PC program and back.
[How to set it up](deploy/README.md).

## Running it from the source

You need Node 24 or later and Git.

```sh
git clone --recurse-submodules https://github.com/straycodelp/twentide.git
cd twentide
npm ci
npm start
```

The first start downloads Electron. Warnings during `npm ci` are expected. macOS and Linux are untested.

In a clone made without `--recurse-submodules`, run `git submodule update --init` first. `npm run installer -w @twentide/desktop`
makes the Windows installer in `packages/desktop/release`.

## How it is made

| Folder | What |
|---|---|
| `packages/core` | rules, commands, permissions and state, with no access to a browser or to Node |
| `packages/table` | the table: receives commands, records them and sends each device its own view |
| `packages/server` | the table on Node: network, storage, backups, and the service of many campaigns |
| `packages/desktop` | the DM's program, in Electron |
| `packages/app` | the screens of the DM and of the players, in React |
| `packs/srd` | the SRD as a pack, and how it is built |
| `deploy` | what runs the service on a server, and [how](deploy/README.md) |
| `vendor/srd-rules-engine` | the [rules engine](https://github.com/straycodelp/srd-rules-engine), a submodule |

Questions, bugs and ideas are welcome as [issues](https://github.com/straycodelp/twentide/issues). To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md); to report a vulnerability, [SECURITY.md](SECURITY.md).

## Licence

Copyright (C) 2026 straycodelp. Twentide is free software under the [GNU Affero General Public License](LICENSE), version 3 only.

Some parts have licences of their own: the [rules engine](https://github.com/straycodelp/srd-rules-engine) (MIT), the SRD pack in
`packs/srd` (CC BY 4.0) and the test vectors in `packages/core/test/vectors`, from other projects. The name Twentide and its logo identify this project.

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at
https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available
at https://creativecommons.org/licenses/by/4.0/legalcode. The material was modified: how is in [packs/srd](packs/srd/README.md#licence).

Twentide is compatible with fifth edition. It is not affiliated with, or endorsed by, Wizards of the Coast.
Dungeons & Dragons and D&D are trademarks of Wizards of the Coast.
