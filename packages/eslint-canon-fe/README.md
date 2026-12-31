# @starci/eslint-canon-fe

ESLint rules that hold a Next.js front end of StarCi to one way of being written. They judge code: components and their props, data and its states, translation,
server and client. Whatever judges an element, a class, a colour, a type size or a look belongs to `@starci/eslint-grammar`.

```js
import { loadHfs, starciFeConfig } from "@starci/eslint-canon-fe"
import { grammarConfig } from "@starci/eslint-grammar"

const hfs = loadHfs(import.meta.url)
export default [...starciFeConfig({ hfs }), ...grammarConfig({ hfs })]
```

This is the whole `eslint.config.mjs` of a front end; the managed templates write it. Every rule stands at `error`, with the rules of React Hooks that are not
oxlint's, and no comment switches one off.

## What a rule here is

A rule holds one chosen way, where several ways are right and an app writes one. Right and wrong logic is for the tests, types are for the compiler,
bought rules are oxlint's, and where a file lies, what it is called and who imports whom is for `@starci/hfs`.

A rule judges **one file from that file alone**: its text, and its path, which names its slot. No TypeScript program is built and no second file is opened.
What a written name stands for is answered by `names.ts` of `@starci/eslint-grammar`. The head of each rule says what it holds and what it lets through; its message says the
way to write it. The list of the rules is `Object.keys(rules)`.

## A new rule

1. Say the way in one sentence, and name the other right way it refuses. No other right way: it is no rule.
2. Write it in the folder of its subject, with its spec beside it: the chosen way passing, one other way refused, through `plainTester` of
   `fixtures/tester.ts`.
3. Run it over a real app and read each finding once.

## Source

| Folder of `src/` | What it holds |
| --- | --- |
| `boundary/` | client and server, environment, Next.js conventions, drawing apart from reading |
| `code/` | the form of any source file and its budgets |
| `data/` | transport, reads and loading |
| `i18n/` | translated copy and the served locale |
| `ui/` | the form of a component: props, slots, states |
| `lib/` | what the rules share; most of it is read from `@starci/eslint-grammar/lib/*` |

`npm run build` writes `dist/`; `npm test` runs the specs from the source.
