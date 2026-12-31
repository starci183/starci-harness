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

## Why is it needed?

Ask it of every component, prop, sentence, rule, check, command, flag, package and page before you add it. The first row that holds decides.

| | |
| --- | --- |
| It exists, or something that exists can take it as one more option | use that, or widen it |
| A type, a component or a check refuses the wrong form already | add nothing |
| A sentence any good model knows, or one that says how to think or what is beautiful | add nothing |
| It answers one fault, seen once | mend the place that made it |
| No app needs it now | add nothing |
| Without it the wrong thing was chosen, and no check saw it | one sentence, in the one home of its subject |
| None of these | add it, and take out what it replaces |

Your report names, for each thing added, what you searched and the wrong choice it prevents. The same question is asked of what stands already: you cannot name its wrong choice, it goes.

## Ask the owner first

- a new check or lint rule: only for a broad class of bug, met in more than one place, that no check there can be widened to hold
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

It judges a pattern of the code, never business. Its message is for the agent that meets it: the file, what is wrong, what is expected. Before it lands, judge a clean copy of each app's `dev`, and say in the commit which codes turn red.

### What running copies share

Other copies of the CLI run beside yours, and you cannot change them.

- A new setting: the code lands first, the key goes into the real `.config/` when every copy knows it, for one unknown key makes an older copy refuse. A key that goes leaves the real file first.
- A cache whose content changes gets a new key. A setting never gets a second meaning.
- Never edit `.config/` or the state database by hand, and never delete a file another copy may hold.

### Contexts

One page for each job, named in the table of [AGENTS.md](AGENTS.md), and no other file. An agent reads the page whole before it works.

- A sentence stands there only when a good engineer would choose wrong without it and nothing refuses that choice. Say the choice and what it costs, not how to think.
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

Branch from `dev` and open the pull request against it; `main` and npm are CI's work ([how](contexts/work/release.md#the-harness)). Never commit a secret. A vulnerability goes the way of [SECURITY.md](SECURITY.md); be kind, as [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) says.
