# Contributing

Bug reports and ideas are welcome as issues. Before a large change, open an issue first, so nobody works for nothing.

**Pull requests are not accepted yet:** the terms for contributions are still to be written. Until then, open an issue.

## Working on the code

[Set it up](README.md#running-it-from-the-source) first. Then:

| Command | What it does |
|---|---|
| `npm start` | builds and runs the program |
| `npm run dev` | the same, and changes to the screens show at once |
| `npm run demo` | runs it on a temporary campaign that is already filled |
| `npm run web` | runs the service on this machine, with the codes to sign in written in the console |
| `npm run check` | types, lint and tests: it must pass |
| `npm test -- <part of a file name>` | only some tests |
| `npm run shots` | end-to-end tests, with screenshots. Like the demo, it opens windows; with `BACKGROUND=1` they are moved out of sight |
| `npm run upgrade -- <commit>` | builds the program of that commit, then checks that its campaign opens in this one |

`npm start` and `npm run dev` keep their campaigns apart from those of the installed program, in `Twentide-dev` beside its data folder.

The commits before the rules engine became a submodule, on 19 December 2026, do not build.

## Rules

- Code, comments and commits are in English. Commits follow [Conventional Commits](https://www.conventionalcommits.org).
- Text on screen goes through `t()`, with a key in every language.
- `packages/core` and `packages/table` use neither the browser nor Node.
- A fix comes with a test that fails without it.
- The id of a published entry is never removed or changed: it becomes an [alias](packs/FORMAT.md#retiring-an-id).
- Do not add game content that is not in the SRD 5.2.1, nor images or sounds without a licence that allows it. That holds for
  issues and tests too.
- Fixes to the rules engine go to [its repository](https://github.com/straycodelp/srd-rules-engine).
