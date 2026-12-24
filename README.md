# Twentide

A companion app for people who play fifth edition around a table. The DM runs the program on a PC, and the players open their
characters in the browser of their phones, over the local network. It needs no internet, no account and no server of ours.

It is not a virtual tabletop: there are no maps or tokens, and everyone is on the same network. It is for a table that keeps its dice
and miniatures, and wants the sheets, the spells and the order of a fight to take care of themselves.

- **Sheets that explain themselves.** Every number is computed from the 2024 rules and says where it comes from. The DM can correct any
  of them by hand.
- **The DM decides.** What players may do is set by kind of action: allowed, to be approved, or denied. The DM sees the history and can
  undo.
- **Players see only what they may.** Hidden monsters and other players' private data never leave the DM's PC.
- **Play:** hit points, spell slots, features and their uses, conditions, effects with a duration, concentration, inventory,
  encounters prepared in advance, initiative and turns.
- **Content:** the whole SRD 5.2.1 in English and Italian, and your own content as [packs](packs/FORMAT.md).

**It is in development.** It runs on Windows, has had no release yet, and the files it saves can still change. Spells do not show their
range and duration yet, and of a monster a fight uses only the hit points.

## At the table

1. **Create a campaign** in the program.
2. **Add the players.** Under **Players** there is a QR code: they scan it from the same network. Admit each device only if the code on
   the phone is the one you see.
3. **Make the characters** and assign them. Players edit their own as far as the permissions let them.

**Choose a backup folder** under **Backups**: until then there are no automatic backups. Keep it on another disk or in a synced
folder: if the PC is lost, a backup opens on another one, where the players scan the QR code again and you admit them again.

**If a phone cannot connect,** it is usually the firewall. The installer adds a rule for the local network; from the source, Windows may ask
for it or block the program. The table listens on port 8787, or on the one in the `TWENTIDE_PORT` variable.

Campaigns are in `%APPDATA%\Twentide\campaigns`; the program run from the source keeps its own in `Twentide-dev`. **To update,** run the
new installer: it closes the program and keeps the campaigns. Uninstalling keeps them too: to remove them, delete that folder.

## Running it from the source

You need Node 24 or later and Git.

```sh
git clone --recurse-submodules <address of this repository>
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
| `packages/server` | the table on Node: network, storage, backups |
| `packages/desktop` | the DM's program, in Electron |
| `packages/app` | the screens of the DM and of the players, in React |
| `packs/srd` | the SRD as a pack, and how it is built |
| `vendor/srd-rules-engine` | the [rules engine](https://github.com/straycodelp/srd-rules-engine), a submodule |

To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md); to report a vulnerability, [SECURITY.md](SECURITY.md).

## Licence

Copyright (C) 2026 straycodelp. Twentide is free software under the [GNU Affero General Public License](LICENSE), version 3 only.

Some parts have licences of their own: the [rules engine](https://github.com/straycodelp/srd-rules-engine) (MIT), the SRD pack in
`packs/srd` (CC BY 4.0) and the test vectors in `packages/core/test/vectors`, from other projects.

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at
https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available
at https://creativecommons.org/licenses/by/4.0/legalcode. The material was modified: how is in [packs/srd](packs/srd/README.md#licence).

Twentide is compatible with fifth edition. It is not affiliated with, or endorsed by, Wizards of the Coast.
