# Work: the product context of a project

`.starcistacks/` at the app root holds the product's Work beside its stacks: the concepts the owner ruled, the Master Plan, the
brand, and how the app's agents write its content. It is product content, committed with the app; harness state never lives there
([contexts/harness/state.md](../harness/state.md)). Which paths the tree may hold is the slots `app.starcistacks`, `app.starcistacks.concepts`,
`app.starcistacks.brand` and `app.starcistacks.writing` of [hfs/slots.yaml](../hfs/slots.yaml); what the one edition keeps is in [production.md](production.md).
This file owns the tree, the concepts and who writes what.

## The tree

```
.starcistacks/
  application-stacks.yaml                      the stacks (stacks.md)
  master-plan.yaml                             what the project decided and why
  concepts/                                    what the owner ruled, one page a topic
  brand/                                       how the app LOOKS and SOUNDS
  writing/                                     how the app's agents WRITE its content (only an app that writes content)
  canvas/ images/ hosts/ seeds/ dev/ staging/ prod/
```

Every folder name that is not an environment is reserved, so no environment can take it.

| path | schema | holds |
|---|---|---|
| `master-plan.yaml` | `starci/master-plan` | the project's Master Plan: nine layers of decisions, a reason and always/never rules (PROJECT-MASTER-PLAN-1 below) |
| `concepts/README.md` | Markdown, no schema | the concept catalog: one table row per concept, with the folders it is read for (PROJECT-WORK-7) |
| `concepts/<topic>.md` | Markdown, no schema | one concept: a topic of the product's persistent shared context (PROJECT-WORK-7) |
| `writing/**/*.md` | Markdown, no schema | optional, only in an app that writes content: how its agents write that content (the parts of an item, its words, diagrams and sources). The harness loads none of them (the Work readers skip the folder) and no harness rule names them; an agent reads them only when its brief names them, after the harness rules and the concepts, and they never loosen either |
| `brand/index.yaml`, `brand/assets/**` | `work/brand` | the product's brand direction over its grammar's token names, in an app that keeps the record; the sheet beside it is [brand.md](brand.md) |

The project's name and its sides are `hfs.json`'s (`project`, `sides`); no file here repeats them. Shots of a running app
(`starci app look`) are output, not Work: they land in `reports/look/`, which git ignores.

**The voice has one home.** `brand/` says how the app looks and sounds: its voice and tone, short, in `brand/brand.md`. `writing/` says how content is
written in that voice, and links to `brand/brand.md` for the voice itself. A rule both would hold stands in `brand/` once; `writing/` keeps what
only a writer of content needs (the shape of a paragraph, the words to avoid, worked examples). Two copies drift, and the reader of one never
learns that the other changed.

The tree keeps no per-feature documents and no catalog of features: what stays true across the product is a concept,
what one task must do is its contract ([README.md](README.md) PROJECT-2), and what was built is the code and its git
history. `.starcistacks/` admits no `features/` and no root `index.yaml`; an app that keeps
one is refused `HFS_STACKS_SHAPE` (R10).

**The retired Work folder.** An app that still keeps its Work in `.starciwork/` is refused once, `HFS_STARCIWORK_FORBIDDEN` (R212), and is edited by hand
([harness/rules.md](../harness/rules.md) rule 15):

| in `.starciwork/` | what is done |
|---|---|
| `concepts/**` | moves to `.starcistacks/concepts/**`, names kept; a link to `../prompts/` becomes `../writing/` |
| `brand/**` | moves to `.starcistacks/brand/**`, names kept; where a file is there already with other content, the two are merged by reading both |
| `master-plan.yaml` | moves to `.starcistacks/master-plan.yaml` |
| `prompts/**` | moves to `.starcistacks/writing/**` |
| `workspace.yaml` | is deleted: `hfs.json` holds the project (`project`) and its sides (`sides`); what else it says goes into the README or a concept first |
| `.gitignore` | is deleted: the root `.gitignore` admits `.starcistacks/master-plan.yaml`, `concepts/**/*.md`, `concepts/**/index.yaml` and `writing/**/*.md` |
| `evidence/look/**` | is output and is deleted; new shots land in `reports/look/` |
| anything else | has no place in the tree: what is still true becomes a concept, the rest is deleted |

Then every path that names the old folder is corrected: the README ("Repository layout", "Work"), code, scripts, comments, `.dockerignore` and
`.prettierignore` (their line for it goes). A landed migration under `db/migrations/` that names it in a comment is immutable and stays. Last, `.starciwork/` is deleted.

## PROJECT-WORK-4 An integration is designed from the provider's current documentation

Before an integration (BE-INFRA-3) is designed, its author reads the provider's current official documentation for the
intended use: the authentication, account, scope and lifecycle limits the provider supports, the callback or webhook
setup it needs (BE-WEBHOOK-1 … 4 build it), which prerequisites only the owner can provide, and the live verification
plan that proves the integration against the provider itself. What stays true of the provider goes into its concept
(PROJECT-WORK-7); the primary sources and the date they were read go into the contract of the task that builds it and
into that task's result. Missing research sends the work back to its author, never to the owner as a bare credential
request, and a credential that exists proves nothing about the provider; the live proof runs only when it is asked for
or before a release.

Why: a provider's behaviour changes under its own release cycle; a design from memory or an old example fails where
the current limits differ, and only a dated source shows when the design must be read again.

## PROJECT-WORK-5 Each writer writes only its part

| writer | writes |
|---|---|
| app session | record owner decisions in the concept and catalog, implement and check the change |
| designer | drawings and images cited by the brand record |
| owner | decisions and taste |

The harness writes no runtime state in `.starcistacks`. Scope edits to the affected records.

## PROJECT-WORK-7 A product's concepts hold its persistent shared context and are read before its code

A concept is one topic of what stays true across the whole source of a product: the words it defines, the shapes of its data, how
its things are named, the business rules it keeps, and the folders that hold them. It holds across the whole product.
Every app keeps them, as Markdown with no schema, in `.starcistacks/concepts/`:

- `README.md` is the catalog: a table `| Concept | Read when you touch (folders) | One line |`, one row per concept. Every app's catalog
  lists a `conventions` concept, `conventions.md`: the app's own naming, keys and foreign key names, error classes and how it proves
  behaviour, the part of the generic rules it narrows (BE-PERSISTENCE-20, BE-RESILIENCE-2) in its own words. The scaffold renders it,
  and R433 (`HFS_CONCEPT_CONVENTIONS_MISSING`) refuses an app whose tree lacks it or whose catalog does not link it. A concept no
  row links, or a row whose concept is not tracked, is `HFS_CONCEPT_UNCATALOGUED` (R433; reported in `--env local`, blocking in
  `--env prod`): a reader finds concepts through the catalog, so an unlisted concept is never read. A passing catalog has one row per
  `<topic>.md`; a violating one leaves `payments.md` tracked with no row, or keeps the row of a deleted `billing.md`.
- `<topic>.md` is one concept, at most about sixty lines, under fixed headings in this order:

| heading | holds |
|---|---|
| `# <name>` | the topic's name and a summary of one or two lines |
| `## Terms` | each term and its one meaning, with *not to confuse with* where a nearby word misleads |
| `## Data` | the shapes, keys and life cycle of the things the topic defines, by name (when it has any) |
| `## Naming` | the patterns names follow, each with examples (when it has any) |
| `## Rules` | numbered: what must hold, and *why* |
| `## Example` | a few lines: an input and its result |
| `## Don't / Instead` | what is not done, and what is done in its place |
| `## Where` | the FOLDERS that hold the topic, never files |
| `Related:` | links to the concepts it reads |

- **Read first.** Before a requirement, a design, a contract, a plan or code of the product is written or changed, its author reads
  `.starcistacks/application-stacks.yaml` whole and the `.starcistacks/<env>/<stack>/README.md` of each unit the work touches, then
  `concepts/README.md`, the `conventions` concept and the concept of every folder the work touches, then the code.
  A task that contradicts a declaration stops and asks the owner.
- **Only what persists.** A concept holds no history, decision log, progress, status or file path: those go stale with every commit
  and bury what stays true. History lives in git, a question that awaits the owner in the
  task's result until the owner rules.
- **Edited to the current truth.** When that shared context changes (a term gains a meaning, a shape a key, a rule a new must), the
  concept is edited to say what holds now, in the change that makes it so; nothing is appended beside the old sentence.
- **A contradiction is raised.** A request, a design, a note or code that contradicts a concept is put to the owner with the
  concept's name and both statements, and the contradicting part waits for the answer; nobody applies it silently.

Why: an agent that opens the code first rebuilds the product's words and rules from whatever files it happened to read, and two
agents rebuild them differently; a short page per topic, read first, gives every reader the same frame, and it stays short only
while it holds nothing that changes with each commit. The paths are admitted by slot `app.starcistacks.concepts` (R10 holds the
boundary). No gate reads a concept's content: it and the reading before code are held by review; R433 checks only that the
`conventions` concept exists, the catalog links it and the catalog has one row per tracked concept. A `work/concept` record
(`concepts/index.yaml`, `concepts/<name>/index.yaml`) an app still keeps stays admitted; the app rewrites it as Markdown itself.

## Lanes

Decide the brand once. Deliver and review each environment, reusing valid evidence recorded for it.

## The Master Plan: the decisions, reasons and rules of a project

A project's Master Plan is the one record of what it decided, why, and the rules every task holds, kept as data in
`.starcistacks/master-plan.yaml` at the app root. It is product content, committed with the app, written by the owner's rulings
like the concepts (PROJECT-WORK-5, PROJECT-WORK-7): the concepts say what the product's words, data and
names are; the Master Plan says which choices bind every layer of the build. This section and the three rules below own its shape, which layers to read
and how its rules map to the gates.

## PROJECT-MASTER-PLAN-1 A project keeps its Master Plan as nine layers of data

`.starcistacks/master-plan.yaml`, schema `starci/master-plan`, holds `layers`, exactly these nine in this order, and an
optional `project` name:

| id | holds |
|---|---|
| `business` | what the product is for, who acts in it and how work moves |
| `tech` | the stack: frameworks, data stores, AI, infrastructure, repository |
| `patterns` | the design patterns every flow follows |
| `ui` | the interface: the component set, typography, viewports |
| `data` | the schema, the stores, the naming and data conventions |
| `testing` | what counts as proof and when suites run |
| `security` | custody of secrets and keys, access, isolation |
| `observability` | run logs, retries, parking, alerts, recovery |
| `domains` | the boundaries of the code and how the work is split |

Each layer holds `decisions[]` (what was chosen, one text each), `reason` (why, `""` while undecided), `rules[]` and an
optional `roadmap[]` (what is planned and not decided now, never built ahead), plus an optional `title` in the product's
language. A rule is `{ id, kind, text, enforcedBy? }`: `id` is unique across the plan (`DATA-3`), `kind` is `always` or
`never`, `text` is the rule in the plan's own words, and `enforcedBy` names what holds it, one name or a list: an hfs rule id
(`R431`) of [hfs/rules.yaml](../hfs/rules.yaml), a check preset of [ops/checks.yaml](../../ops/checks.yaml), or `review`.
A later layer never contradicts an earlier one, and a decision changes in this file first, then in the code.

The paths are admitted by slot `app.starcistacks` ([hfs/slots.yaml](../hfs/slots.yaml)); `starci app scaffold` writes the
skeleton (the nine layers with nothing decided) from the template `packages/hfs/templates/app/skeleton/.starcistacks/master-plan.yaml`.
The app check judges the file (R449): a file that is not this shape, repeats a rule id or names in `enforcedBy` an hfs rule the
installed catalog does not hold is `HFS_MASTER_PLAN_INVALID`, an error; an app that tracks none yet is the warning
`HFS_MASTER_PLAN_MISSING`, never blocking. The check reads the shape and the ids, never whether a decision is right, which is
held by review. Known gap: a check preset named in `enforcedBy` is not resolved by the app check, which has no harness checkout;
`starci app master-plan` (PROJECT-MASTER-PLAN-3) resolves it.

Why: a decision kept only in chat or in a person's head is rebuilt differently by every agent; nine fixed layers make the same
questions answered in the same place, and a rule as data can be handed to the task it binds and matched to the gate that holds it.

## PROJECT-MASTER-PLAN-2 Read the relevant layers and stop on a contradiction

Read patterns, data, UI and domains for code, UI for design, testing for proof, tech, security and observability for delivery,
business and domains for documentation, and all nine layers for review.
If a change contradicts the plan, stop and ask the owner. Name the rule or decision, explain the conflict and propose the
plan change. The owner changes the plan first. Reviewers check compliance.

## PROJECT-MASTER-PLAN-3 Each rule's enforcement is reported, so the plan shows what the harness holds

`starci app master-plan` (`--json` for machines) lists every rule of the plan with its status:

| status | means |
|---|---|
| `enforced` | it names machines only, each an hfs rule of the app's installed catalog with a built enforcer or a check preset |
| `partial` | a named machine holds a part of it and the `review` beside it holds the rest |
| `planned` | it names an hfs rule whose enforcers are all still owed (`status: planned`) |
| `review` | only a reviewer holds it |
| `unenforced` | it names nothing |
| `unknown` | a name resolves to no hfs rule and no check preset; the verb exits 1 |

A rule is mapped to an hfs rule only where that rule truly judges it, or a named part of it, and a part no machine reads is
written as `review` beside it (`partial`), so `enforced` never reads as more than the gate holds. A rule that stays `review` or `unenforced`
and that a machine could decide is a gap to close as a gate ([lint.md](lint.md) PROJECT-LINT-1).

## Read with

[README.md](README.md) (the life cycle this Work feeds), [anatomy.md](anatomy.md) (where `.starcistacks` sits in the
tree), [stacks.md](stacks.md) (the stacks beside the Work), [brand.md](brand.md) (the brand sheet), [production.md](production.md)
(how much of the tree the edition keeps), [lint.md](lint.md) (which of these facts a machine checks).
