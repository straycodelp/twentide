# SRD 5.2.1 pack

The System Reference Document 5.2.1 as a [content pack](../FORMAT.md),
in English and Italian: spells, classes, species, feats, items, monsters (the app shows them to the DM alone) and the reference entries the
rules engine needs. 1,888 entries, 114 of them weapons with a bonus (`Longsword +1`), which the document describes once for every weapon.

| File | What |
|---|---|
| `srd52-5.2.1-twentide.17.twentide.json` | the pack, canonical JSON, committed. Its hash is what campaigns pin |
| `ids.snapshot.txt` | every published id and the key of every monster's action; an id must stay an entry or become an alias, a key never changes |
| `src/convert.ts` | pure conversion from the engine's data and texts |
| `src/ours.ts` | what only our play reads, added to the vendor's entries |
| `src/actions.ts` | the actions anyone takes in a fight (Dash, Disengage…), from the official PDFs |
| `src/magic-items.ts` | the numbers of the magic items, read from their text, and the +1, +2 and +3 version of every weapon |
| `scripts/build.ts` | `npm run build -w @twentide/srd`: rewrites the pack from `vendor/srd-rules-engine` |
| `scripts/check-pdf.ts` | `npm run check:pdf -w @twentide/srd`: compares the pack with the official PDFs ([below](#checking-against-the-official-pdfs)) |
| `scripts/monster-facts.ts` | `npm run facts:pdf -w @twentide/srd`: rewrites `src/monster-facts.json`, the initiative and legendary uses of each monster, from the official English PDF |
| `scripts/update-ids.ts` | `npm run ids:update -w @twentide/srd`: adds new ids to the snapshot, never removes one |

## Checking against the official PDFs

- English: <https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf>
- Italian: <https://media.dndbeyond.com/compendium-images/srd/5.2/IT_SRD_CC_v5.2.1.pdf>

The check downloads them once into `.pdf/` (not committed) and writes `report-en.json` and `report-it.json` there:
names and sentences of the pack that the PDF lacks, spells and stat blocks the pack lacks, and monsters whose armor
class or hit points differ. It reports and never fails: some differences are expected, such as entries we split in
variants (`+1`, `+2`, `+3`; draconic ancestors; a creature's forms) and tables cut by a column. It does not look for
items, feats or class features that the pack lacks.

## Known gaps

The stat blocks of creatures that a spell or an item brings are not in the pack: Animated Object, Otherworldly Steed,
Giant Insect, Draconic Spirit, Giant Fly and Avatar of Death. Some of their numbers grow with
the spell's level ("AC 10 + 1 per spell level"), which a monster's data cannot say.

## Licence

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at
https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available
at https://creativecommons.org/licenses/by/4.0/legalcode.

The material was modified: it was converted to structured data, and some texts were split or corrected. The data is derived from
[5e-bits/5e-srd-api](https://github.com/5e-bits/5e-srd-api) (MIT) through [Heroquill](https://github.com/Mystikal91/heroquill) (MIT);
names, prices and weights of mounts and vehicles come from [open5e](https://github.com/open5e/open5e-api). The Italian texts come
from Heroquill's Italian locale, which its documentation describes as the official translations of the SRD, under the same licence.

## Updating

After updating `vendor/srd-rules-engine`: `npm run build -w @twentide/srd`, then `npm run ids:update -w @twentide/srd`, then
`npm run check`. A new version of the content gets a new `version` in `src/options.ts` and a new file name, which
replaces the old one everywhere: `git grep` finds where.
