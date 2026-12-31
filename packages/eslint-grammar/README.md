# @starci/eslint-grammar

ESLint rules for an app that draws with `@starci/grammar`: whatever judges an element, a class, a colour, a type size or a look. What judges code is in
`@starci/eslint-canon-fe`. The version follows `@starci/grammar`.

```js
import { loadHfs, starciFeConfig } from "@starci/eslint-canon-fe"
import { grammarConfig } from "@starci/eslint-grammar"

const hfs = loadHfs(import.meta.url)
export default [...starciFeConfig({ hfs }), ...grammarConfig({ hfs })]
```

The package has three parts. `common` holds every family; `core` and `offset-pop` only add what speaks of their own look, and never switch a common rule off.
`grammarConfig` runs the common rules and those of the family the `hfs.json` of the app selects. Every rule stands at `error`.

## What a rule here is

A rule holds one chosen way, where several ways are right and an app writes one. Right and wrong logic is for the tests, types are for the compiler,
bought rules are oxlint's, and where a file lies, what it is called and who imports whom is for `@starci/hfs`.

A rule judges **one file from that file alone**: its text, and its path, which names its slot. No TypeScript program is built and no second file is opened.
What a written name stands for is answered by `src/shared/names.ts`. The head of each rule says what it holds and what it lets through; its message says the
way to write it. The list of the rules is `Object.keys(rules)`.

## A new rule

1. Say the way in one sentence, and name the other right way it refuses. No other right way: it is no rule.
2. Write it in the folder of its subject, with its spec beside it: the chosen way passing, one other way refused, through `plainTester` of
   `fixtures/tester.ts`.
3. Run it over a real app and read each finding once.

## Source

| Path under `src/` | What it holds |
| --- | --- |
| `common/{control,layout,surface,type,row,art,boundary}/` | the rules of every family, by subject |
| `core/`, `offset-pop/` | what one family adds; empty today |
| `shared/` | the readers `@starci/eslint-canon-fe` imports too, exported as `./lib/*` |
| `lib/` | what the rules of this package share, and the Fragment inventory |
| `families.ts` | the names each family owns, exported as `./families` |

## Fragment

`<Fragment reason="...">` of `@starci/grammar` is the one region where an app writes any markup: no rule reports in it, but those that judge the region itself
(`docs/fragment.md`). `node node_modules/@starci/eslint-grammar/dist/lib/fragment-inventory-cli.js [root] [--json]` lists every use.
