# Contributing to the harness

For a person and for an agent. It says only what you would get wrong without it: what a type, a lint or a check refuses is not here, nor what you know already.
What an app does to take a new version stands in [contexts/work/package.md](contexts/work/package.md).

Three parts, one job each: `contexts/` is read, `cli/` is called, `packages/` enforce. What a part of code can hold is never written in a page.

## Set up

Node 24 and Git.

```sh
cd cli && npm ci && cd ..                 # installs and builds the CLI into cli/dist, which git never tracks
node cli/dist/main.js check loosening     # nothing weakens a check
node cli/dist/main.js check secrets       # nothing secret lies in the tree
```

## One way, in one home, placed on purpose

The harness does not teach how to code. Three principles hold all of it.

**n → 1.** Where a job has several right ways, the harness writes down **one**, and everybody takes it. What is plainly wrong is never written: no page, no rule and no check of ours says it.

| | Several right ways: write the one | Plainly wrong: say nothing |
| --- | --- | --- |
| Reading a row | a repository, a query builder or the entity manager: **the entity manager** | SQL glued together from input |
| A button | a `<button>` with classes or the component: **the Grammar's `Button`** | a button that does nothing |
| Where a command is handled | a service, a controller or a handler: **`<name>.handler.ts` with one `process`** | a handler that computes the wrong sum |
| What lies sunken and what is raised | a card for everything, one flat sheet, or both: **what is only read lies bare on the ground, what is worked on is a raised surface** | text nobody can read on its ground |

The test: could a good engineer or designer argue for the other way? Then choose, once, and give the form to write, not the reasons. Nobody could? Then it is a fault: `tsc`, oxlint and the tests of the app find it, or whoever wrote it mends it.

**Unique.** A choice has exactly one home, and inside that home one place:

| The choice is about | Its home | One place |
| --- | --- | --- |
| folders, names, class form, imports | hfs | one check function, one code |
| a pattern of the code inside a file | `eslint-canon-be`, `eslint-canon-fe` | one rule |
| what is drawn: elements, classes, colours, sizes | the Grammar, `eslint-grammar` | a type of the component, else one rule |
| anything no machine can hold | `contexts/` | one sentence on one page; another page links to it |

What a machine holds is not said again in `contexts/`, and what a type refuses gets no rule. The same line of an app is never reported twice for one fact. A new choice looks for its home first: what stands there already is changed, not joined by a second.

**Placed on purpose.** A folder is a domain. What belongs to a domain lies in its folder, and nothing of another domain does: `contexts/`, `cli/` and every package alike.

| | Several right ways: ours in bold |
| --- | --- |
| Grouping | by kind of file (all judges, all YAML, all specs), or **by domain: `db/` holds what judges a database, its data and its spec** |
| A name | what a file is made of (`utils`, `helpers`, `rules`), what it once was, or **the domain it serves today** |
| The same domain in two parts | a name of its own in each, or **one name everywhere: `db` in the catalog, in the judges and in the codes (`DB_`)** |
| What two domains use | in the first that needed it, or **in `shared/` of the folder that holds both, and only once a second one uses it** |

Before you add a file, say its domain in one word. The folder of that name takes it; none has it, it is a new folder and never the nearest one. A folder whose files answer two questions is two folders, and one that lost its purpose changes its name or goes in the same change.

## Why is it needed?

Ask it of every component, prop, sentence, rule, check, command, flag, package and page before you add it. The first row that holds decides.

| | |
| --- | --- |
| It exists, or something that exists can take it as one more option | use that, or widen it |
| A type, a component or a check refuses the wrong form already | add nothing |
| It is plainly wrong, any good model knows it, or it says how to think or what is beautiful | add nothing |
| It answers one fault, seen once | mend the place that made it |
| No app needs it now | add nothing |
| Several ways are right, and people took different ones | choose one, in its one home |
| None of these | add it, and take out what it replaces |

Your report names, for each thing added, what you searched and the other right way it settles. The same question is asked of what stands already: you cannot name the other way, it goes.

## Ask the owner first

- a new check or lint rule: only to hold one chosen way, taken differently in more than one place, that no check there can be widened to hold
- another structure of the CLI, a new dependency, a slot or a budget of the app manifest
- a removal that takes from an app something it does today
- of the Grammar, with a picture: a base colour, a typeface, a corner, a new component

## Every change

- Change the one place that owns the fact. Search every spelling of it first, here and, only to look, in the apps.
- Nothing here has versions side by side: what replaces a thing takes its name, and the old form goes in the same change. No `v2`, no alias, no `deprecated`, no word on what it was called before. Only a package's own release number counts up.
- Nothing here names an app, its business or its providers (`nivoos`, an SDK, may be named). A mechanism a second, unrelated app could use unchanged is a package from its first line; anything else stays in the app.
- No command edits an app. The check says what is wrong and what is expected, and the app follows in a lane of its own. A rule that is wrong for an app is mended here, never excepted there.
- Say "refused" only of what code refuses. A gap a gate leaves is written where the rule lives and opens with "Known gap".

## By kind

### The CLI

A command does one thing; a flag carries only what differs from call to call, in the spelling the flag dictionary of [cli/README.md](cli/README.md) has. A refusal says by itself what to do next. A command only wraps `git` or `npm` when it adds an order, a lock or a refusal. A command no page names is never used: name it there, or take it out.

### A rule or a check

It holds one chosen way in a pattern of the code, never business and never a plain fault. Its message is for the agent that meets it: the file, what is wrong, what is expected. Before it lands, judge a clean copy of each app's `dev`, and say in the commit which codes turn red.

### What running copies share

Other copies of the CLI run beside yours, and you cannot change them.

- A new setting: the code lands first, the key goes into the real `.config/` when every copy knows it, for one unknown key makes an older copy refuse. A key that goes leaves the real file first.
- A cache whose content changes gets a new key. A setting never gets a second meaning.
- Never edit `.config/` or the state database by hand, and never delete a file another copy may hold.

### Contexts

One page for each job, named in the table of [AGENTS.md](AGENTS.md), and no other file. An agent reads the page whole before it works.

- A sentence stands there only when several ways are right and nothing else holds the one we chose. Say the way, not how to think.
- A page has an order only where the order matters. What loses data, money or a customer when it is done out of order is refused by the command as well.
- 700 words at most, 900 for release and server. At the limit something goes out before something comes in.
- A rule was there and was missed: rewrite that sentence, or let code hold it. Never a second sentence, never a note of lessons.
- In doubt, give the same job to two agents, one without the page. The same result: the page goes.

### The Grammar

- In this order: compose; a context when only the place differs; one optional prop for a fact the caller knows; a component only for a job none does.
- It limits, the page chooses. Refuse what is wrong in every layout, offer steps for the rest, and never settle one size or place for all.
- A prop says a fact (`isDisabled`), never a look (`big`). What almost everybody sets is a wrong default.
- Core is HeroUI: only the accent and the font are set, and no paint is added. What is true in both families is Common; a family changes paint, never a prop, an element or a role.
- A look stands in the component's own CSS section. A child that differs inside a parent reads a context; the parent only places it.
- The doc comment says in one line when to take it, and which neighbour when not.
- A fault met on a page is mended here, once, in the default; never hidden on the page.

## Prove it

- A spec beside the code that fails without the change. Run only that one while you edit; the gate and CI run the rest. One of 5 s or more is `*.heavy.spec.mts`.
- A change of the CLI that touches processes or files is also run once, built, against a scratch repository with `STARCI_LOCAL_ROOT` at a temporary folder.
- The Grammar has no specs and no pictures: its stories draw every state the change adds or moves. Look at both families, light and dark, 390 and wide.

## Release it

- In the last commit raise each package you changed, with its lockfile, its rows in `cli/data/pins.yaml` and `packages/hfs/runtime/knowledge/hfs/canon-pins.yaml`, and one CHANGELOG section. It ends with `App follow-up:`, the old form, the new form and the edit, or `none`.
- The Grammar's section opens with `Look:`, what moved, at which width, family and mode, and every component that draws it. It is a patch; a minor only when it must not be mixed with the lint package of the line before, and then `@starci/hfs`, the canons and the CLI go with it.
- Leave another lane's section where it stands; in a merge keep both.
- Landing a file of `infra/` or an image pin applies nothing: say what still has to be applied.

It lands on `dev` the way of [work/lane](contexts/work/lane.md); who may not push opens a pull request against `dev`. `main` and npm are CI's work ([how](contexts/work/release.md#the-harness)). Never commit a secret. A vulnerability goes the way of [SECURITY.md](SECURITY.md); be kind, as [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) says.
