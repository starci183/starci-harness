# @starci/eslint-canon-be

ESLint rules that hold a NestJS back end of StarCi to one way of being written.

```js
import { loadHfs, starciBeConfig } from "@starci/eslint-canon-be"

export default starciBeConfig({ hfs: loadHfs(import.meta.url) })
```

This is the whole `eslint.config.mjs` of a back end; the managed templates write it. `loadHfs` reads the `hfs.json` of the app and gives each rule the slot of
the file it judges. The factory takes no globs, ignores or overrides, and no comment switches a rule off. Every rule stands at `error` but the four of `STYLE`
(`src/lib/config.ts`), which warn. `starciBePackagesConfig` holds the same rules over the root packages of an app; a package written with the nivoos SDK is
judged by them less what it cannot satisfy (`src/lib/nivoos-profile.ts`).

## What a rule here is

A rule holds one chosen way, where several ways are right and an app writes one. Right and wrong logic is for the tests, types are for the compiler,
bought rules are oxlint's, and where a file lies, what it is called and who imports whom is for `@starci/hfs`.

A rule judges **one file from that file alone**: its text, and its path, which names its slot. No TypeScript program is built and no second file is opened.
What a written name stands for is answered by `src/lib/names.ts`. The head of each rule says what it holds and what it lets through; its message says the
way to write it. The list of the rules is `Object.keys(rules)`.

## A new rule

1. Say the way in one sentence, and name the other right way it refuses. No other right way: it is no rule.
2. Write it in the folder of its subject, with its spec beside it: the chosen way passing, one other way refused, through `plainTester` of
   `fixtures/tester.ts`.
3. Run it over a real app and read each finding once.

## Source

| Folder of `src/` | What it holds |
| --- | --- |
| `api/`, `auth/` | the doors, their data and who may enter |
| `architecture/`, `background/` | how an app is put together; events, jobs and workers |
| `code/` | the form of any source file |
| `data/`, `ops/` | the database; logs, health and outbound calls |
| `testing/` | specs, builders and the test world |
| `lib/` | what the rules share |

`npm run build` writes `dist/`; `npm run typecheck` holds source and specs strict; `npm test` runs the specs from the source.
