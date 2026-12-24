# StarCi contexts

Read this file first, in this repository or in any app the harness drives. It names what to read for the task in hand;
every fact lives in one file of this tree (or in the code that owns it), and this file points at it.

The harness is one TypeScript CLI (`cli/`, the `starci` command) plus the data it reads: `ops/` (host services and check
presets), `.config.example/` (host and resource defaults), `policy/` (gates and profiles), `contexts/` (this tree: the harness's own rules and how app code is
written), `packages/` (the canon packages apps install) and `skills/starci/` (the agent entry for operating the
harness). [README.md](../README.md) is the overview and says how it works.

## Load order

Read the files of your task's row, in order, before planning or editing. A task that spans rows reads each row. Every
row starts with [harness/rules.md](harness/rules.md), the rules no task may bend, then
[authority/README.md](authority/README.md), what your role may edit, commit, merge, push and publish and which tier of
checks it runs. Then, in the repository the task changes and before its code: its `.starcistacks/application-stacks.yaml`
whole and the `.starcistacks/<env>/<stack>/README.md` of each unit the task touches, then its `.starcistacks/concepts` (the catalog
`concepts/README.md`, the `conventions` concept and the concept of every folder the task touches), once per repository the task edits; a
task that contradicts a declaration stops and asks ([harness/rules.md](harness/rules.md) rule 10).

| task | read |
|---|---|
| operate the harness, check a change or land a lane | [StarCi](../skills/starci/SKILL.md), then `starci explain <group>` for the verbs you call |
| draw, build or change a screen (its first request) | [ui/think.md](ui/think.md) first, then the row "FE screen on a grammar" of "Reading order by task" |
| audit a screen somebody else built | [ui/audit.md](ui/audit.md), before any rule |
| edit the harness itself (`cli/`, `ops/`, `policy/`, these documents) | [CONTRIBUTING.md](../CONTRIBUTING.md), then the owner of your surface: for `cli/` [harness/cli.md](harness/cli.md), where a command goes and what it may do, and [cli/README.md](../cli/README.md) through [harness/cli-sections.md](harness/cli-sections.md) (generated: its sections with anchor, size and first sentence; open a section with `starci contexts anchor <anchor>`, never the whole file), [policy/README.md](../policy/README.md), and the header of the `ops/` file you change |
| draw an app's design board (every screen and state at 1440 and 390, from the real operations, in Grammar code) | [project/gallery.md](project/gallery.md) PROJECT-GALLERY-9 and PROJECT-GALLERY-7, the app's `.starcistacks/brand/` ([project/brand.md](project/brand.md) PROJECT-BRAND-3), then the UI reading order of `skills/starci/references/ui-on-grammar.md` |
| draw an app's canvas before code, in an app without a board (every page and state at 1440 and 390, each note its explain.md, from the real operations and the Grammar) | `skills/claude-design/SKILL.md` (`/claude-design`), then the app's `.starcistacks/brand/` ([project/brand.md](project/brand.md) PROJECT-BRAND-3), then [project/gallery.md](project/gallery.md) PROJECT-GALLERY-6, the skill's references and the UI reading order of `skills/starci/references/ui-on-grammar.md` |
| draw a picture of a project (an illustration, a character, a page's art, a social image) | [project/brand.md](project/brand.md) PROJECT-BRAND-2 and PROJECT-BRAND-6, the app's `.starcistacks/brand/`, then `starci app brand draw`: the one way a picture is made |
| author app code or UI | "Reading order by task" below and the files it routes you to (and [CONTRIBUTING.md](../CONTRIBUTING.md) CONTRIB-22 before introducing any new general runtime capability); a change a user can see starts with its approved board section, or canvas page in an app without a board ([project/gallery.md](project/gallery.md) PROJECT-GALLERY-7); the app's own `hfs.json` and `.starcistacks/`, its `concepts/` before any design ([project/work.md](project/work.md) PROJECT-WORK-7) |
| install or repair a VPS (the harness stacks on a server, beside whatever else runs there) | `skills/install-vps/SKILL.md` (`/install-vps <id>`), then [harness/managed-vps.md](harness/managed-vps.md) "Install from one file" |
| change a gate, a profile, a banned marker or the secret scan | [policy/README.md](../policy/README.md) and the file it names; the code of the gate is under `cli/src/core/check/` |
| write or change an app's docs site (`docs/<site>/`, Nextra or Docusaurus, Vietnamese and English) | [project/docs.md](project/docs.md) PROJECT-DOCS-1..6, then the sources each page documents (the app's packages and their READMEs, each command line's README and `--help`, `.starcistacks/concepts`) |
| birth a new `@starci/*` package or change an existing canon/runtime package | [CONTRIBUTING.md](../CONTRIBUTING.md) CONTRIB-22, [authority/packages.md](authority/packages.md), [packages/README.md](../packages/README.md), then the package's own README |

The verbs available in the working directory, with flags, effect and json schema, come from `starci explain`
(`--json` for machines). It is generated from the verb definitions and is the one list of commands.

## Two layers of context

First read the files in your row above. Consult the [project index](project/index.md) and the generated
`*-sections.md` files to find additional sections as needed. Open a section with `starci contexts anchor <anchor>`.
Use `starci contexts search "<question>" [--scope ui,code,...]` in English. Open the hit's file before relying on it.

### Looking a rule up

A rule an agent breaks is almost always a rule it did not find, so a lookup follows these steps before every answer, plan,
brief or refusal ([harness/rules.md](harness/rules.md) rule 7), and again after a context compaction or a resumed session,
which keep nothing that was read:

1. **Several phrasings.** Ask the request in English, then the action it takes ("link a local build", "remove a worktree"),
   then the artifact or rule id it touches (`PaneGrid`, `node_modules`, `CONTRIB-20`), in one call:
   `starci contexts search "<request>" --also "<action>" --also "<artifact>"` fuses the rankings and says how many phrasings
   found each hit. One phrasing ranks one wording; a rule written in other words sits below the top 5.
2. **The right scope, deeper when it matters.** `--scope harness` for how the harness works and is changed,
   `ui,grammars` for a screen, `code,hfs,stack` for code; with `--limit 10` whenever the answer decides a brief, a plan, a
   constraint or a refusal.
3. **The area's index.** Read your row of the load order or of "Reading order by task", and the section index
   (`*-sections.md`) of a document too large to load, so a rule the ranking missed is still in view.
4. **Open, then cite.** A hit counts once its file is open; cite its id and path. A hit that contradicts what you remembered
   wins.

A brief to a subagent states each constraint with its rule id and path and in the rule's own
words, never from memory, and tells its reader to look up the same way before acting: a subagent knows only its brief.
Before you send a brief, a plan or an answer, check it:

- every "never", "must", "only" or "wait for" names a rule id and path you opened in this session;
- the lookup ran in English, in at least two phrasings, and no hit contradicts what you wrote;
- a package-edit brief names the consuming app checkout and the immediate publish and install commands of the
  local registry (`starci npm publish-local`, `starci npm install-local`) from [authority/packages.md](authority/packages.md);
- every constraint names its enforcer (a hard rule's gate, an `R<n>` lint rule of [hfs/rules.yaml](hfs/rules.yaml), a CLI
  refusal) or is held by review, and this check is that review.

## Harness

| file | holds |
|---|---|
| [harness/rules.md](harness/rules.md) | the hard rules every role and task holds |
| [harness/cli.md](harness/cli.md) | the structure of the CLI: where a command lies, tool or orchestrator, who imports whom, no command that only reads, how a command is added (HARNESS-CLI-1..9) |
| [harness/state.md](harness/state.md) | where harness state and product Work live, how a project is found, the bootstrap an app carries |
| [harness/run-ledger.md](harness/run-ledger.md) | what a monitor reads of the heavy runs: the table `runs`, its states, how a true `running` is told from a stale one, queries, the log file of a run, and what never reaches a public page |
| [harness/host.md](harness/host.md) | the host environment: how a process is spawned on Windows and from Devin, the host stack, the host services every app reaches (embeddings), Docker's disk (anonymous volumes, the sweep, compacting the WSL vhdx), and the file tools that bite |
| [harness/managed-vps.md](harness/managed-vps.md) | the owner's managed VPS fleet (`starci vps`, ops/vps.yaml): only the stacks it installs, bootstrap beside a panel, the managed layer and a project's deploy access, keys never passwords, the gitignored inventory, doors under the owner's domain (tunnel, Traefik) |
| [harness/host-config.md](harness/host-config.md) | the host file of an app (`.starcistacks/hosts/<host>.yaml`): platforms and addons, `starci host plan|apply|status <host>`, validation codes, secrets made on the host, the providers |
| [harness/cli-sections.md](harness/cli-sections.md) | generated by `starci contexts anatomy --execute`: every section of cli/README.md with its anchor, the index a harness task reads instead of the whole file |
| [harness/questions.md](harness/questions.md) | the open questions awaiting the owner |
| [harness/check-cache.md](harness/check-cache.md) | the harness repository's own committed check cache (`.cache/check/`): its key, who reuses it (lane gate, full gate, CI), forged records and the nightly verify |
| [harness/presence-audit.md](harness/presence-audit.md) | every hfs rule and contexts law that requires something to exist, classified by whether a check refuses its absence |
| [harness/capabilities.yaml](harness/capabilities.yaml) | each capability of the harness (checking, git, install, publish, cache) with its one owner module and the reimplementations still to fold in (PROJECT-LINT-7) |

## Authority

| file | holds |
|---|---|
| [authority/README.md](authority/README.md) | role permissions, check tiers and worktree safety |
| [authority/branch.md](authority/branch.md) | tier 1: what any branch or worktree runs, and never runs |
| [authority/wave.md](authority/wave.md) | tier 2: one scoped round on a merged tree, the scope decision first, reuse and repair |
| [authority/ci.md](authority/ci.md) | tier 3: CI's full suite, the npm publish of new versions, a red CI |
| [authority/packages.md](authority/packages.md) | package edits by apps, and Grammar edits as content only |
| [authority/lanes.md](authority/lanes.md) | a lane of many on one host: its name, the machine-wide slots and their evidence-only reclaim, the shared stack, gate and land, shots, processes; the verbs a lane brief names |

## The boundary model: four owners, one app

How app code is written: what an agent needs to decide how an app is built, and the data the gates and generators read
to hold it. It is product-agnostic and English only; a product's own records (requirements, brand direction, screen
records, worked examples) live in that product's `.starcistacks`. Policy (which gates run, loosening, secrets, coverage)
is `policy/`, not this tree.

```
grammar package     a package that implements the grammar contract (grammars/contract.*): components, props,
  (code)            anatomy, variants, sizes, tokens and their values, the four Button looks, root and overlay
                    mechanics. Grammars: `core` and `offset-pop`; an app picks one in hfs.json (sides.fe.grammar).
contexts            decision rules: WHEN and WHY. ui/ decides which component, rank, step, state; code/ decides
  (this tree)       where code lives and how it is shaped; hfs/ and stack/ are the shape and library data.
lint and gates      enforcement: the canon lint (universal), the grammar lint (the contract's API), the HFS checks,
  (code)            the parity gate. A context file cites a rule id; it never restates what a rule flags.
the app             product facts, data, copy keys, routes, and layout CSS on the boundaries it owns. Nothing else.
```

Every app is built from the grammar package plus this tree and must come out the same in structure. A structural choice
an app could make two ways is a gap: it is closed by a grammar API, a ui rule or a lint rule, never left to the app.
Adding a grammar means implementing the contract; nothing in `code/` or `ui/` changes.

## Three layers decide an interface

Every interface decision belongs to exactly one of three layers, and no layer does another's job:

1. **DNA, by the machine.** The grammar package gives the components and the constraints that make a grammar what it
   is (a label outside its card, a full-bleed divider, no surface inside a surface, the control height, chip padding
   equal to the vendor's), and the gates refuse a violation. These are constraints, never judgement; which constraints
   a grammar holds and which gate enforces each is owned by [grammars/README.md](grammars/README.md).
2. **Choice, by the authoring model.** Which component, variant and spacing step goes where follows from the reader's question ([ui/think.md](ui/think.md)) and the
   grammar's choices. The rows suggest: a choice names the row it took, or the fact that made it do otherwise.
3. **Taste, by a different reviewer.** Someone who did not build the screen judges its picture by [ui/audit.md](ui/audit.md) and returns findings. All required gates still run.

A choice that the machine could decide moves down to layer 1 as a gate ([project/lint.md](project/lint.md)
PROJECT-LINT-1); a choice only taste can settle stays out of layer 2 rules.

An agent never re-derives what lint enforces and never invents an API the grammar lacks.

## Map

| Folder / file | Holds | Read by |
|---|---|---|
| [project/](project/README.md) | the map of one StarCi project: app root and sides, Work life cycle, [anatomy](project/anatomy.md) generated from slots, where lint applies, `.starcistacks`, what the one app edition runs | authors using [project/index.md](project/index.md); `starci contexts anatomy` (its dry run, exit 1 on drift) keeps the anatomy in step |
| [ui/](ui/README.md) | universal interface decisions: [think.md](ui/think.md), the way in; [audit.md](ui/audit.md), how a picture is judged; [pick/](ui/pick/index.yaml), one file per choice between components; composition, presentation, the size scale, one page per component role, proof | authoring agent (spec, draw, implement), auditor; [ui/proof/thresholds.yaml](ui/proof/thresholds.yaml) by the proof gate |
| [grammars/](grammars/README.md) | the grammar contract; per grammar its choices (`pick.md`), its model pages (`layout.md`) and why it looks as it does; [contract.yaml](grammars/contract.yaml) as data | authoring agent, grammar author; the conformance gate reads `contract.yaml` |
| [vendor/](vendor/README.md) | what HeroUI ships and what a grammar must keep; [parity.yaml](vendor/parity.yaml), [wrappers.yaml](vendor/wrappers.yaml) | grammar author; the parity gate reads both |
| [code/](code/README.md) | code patterns per side: [fe](code/fe/README.md), [be](code/be/README.md) | authoring agent before coding a slot; a generator reads the front matter (`slots`, `files`) |
| [hfs/](hfs/README.md) | the app shape: [slots.yaml](hfs/slots.yaml) (tree, tiers, budgets, rule parameters), [rules.yaml](hfs/rules.yaml) (one-sentence laws) | the app checks, canon lint factories, architecture machine, templates; an agent resolving `R<n>` |
| [stack/](stack/README.md) | [fe.yaml](stack/fe.yaml) one library per front-end concern, [pins.yaml](stack/pins.yaml) exact versions | canon lint, pin gate, scaffolder |

Machine-read data uses the exact identifier `schema: starci/<name>`. A suffix fails validation. This applies to
`grammars/contract.yaml`, `vendor/parity.yaml`,
`vendor/wrappers.yaml`, `ui/proof/thresholds.yaml`, `hfs/slots.yaml`, `hfs/rules.yaml`, `stack/fe.yaml`,
`stack/pins.yaml`, `vendor/pins.yaml`, and the front matter of the code topics. Everything else is Markdown
reasoning for an agent.

## Reading order by task

| Task | Order |
|---|---|
| FE screen on a grammar | [ui/think](ui/think.md), its answers written in the page's `shape.yaml` → the top of the grammar's layout page ([core](grammars/core/layout.md), [offset-pop](grammars/offset-pop/layout.md)), then only the one model page nearest the job → the choices of that grammar, read whole ([core](grammars/core/pick.md), [offset-pop](grammars/offset-pop/pick.md)), then one choice file per part → [code/fe/README](code/fe/README.md) (the app's limits, the status recipe) → [ui.md](code/fe/ui.md), [function.md](code/fe/function.md), the topics of the slots touched → lint. A long page ([composition](ui/composition.md), a [component](ui/components/README.md), the [contract](grammars/contract.md)) is opened at the section a row names |
| Code, back end or front end | [code/README "Read for a coding task"](code/README.md#read-for-a-coding-task); a screen reads the row above first |
| New dependency | [stack/fe.yaml](stack/fe.yaml) (or the be topic that owns the concern) → [stack/pins.yaml](stack/pins.yaml) |
| New pattern or rule | this file's house rules → the topic that owns the concept (extend it, never add a sibling) → [hfs/rules.yaml](hfs/rules.yaml) only for a broad recurring class a machine can decide (CONTRIB-10) |
| New grammar | [grammars/contract](grammars/contract.md) → [vendor/parity.yaml](vendor/parity.yaml) → implement; nothing else changes |

## Feedback is fixed at its root

A feedback is absorbed by fixing its root cause, never by a check for that one case: [CONTRIBUTING.md](../CONTRIBUTING.md) CONTRIB-7 states
the rule and its order of preference, and CONTRIB-10 is the only way a check is added. Every rule therefore has exactly one place where a
correction lands: its own section (ui, patterns), its contract role, or its threshold key.

### When a rule was missed

A miss is a brief, plan, answer or change that went against a rule the tree holds. Whoever finds it closes it in one loop,
in the change that fixes the damage:

1. **Record it** as a question of the search eval (`cli/src/core/contexts/search-eval.json`): the question the agent should
   have asked, the anchors that answer it, and `miss` with the date, what happened, the causes and the anchors of the fix.
   `starci contexts search --eval` scores every recorded miss with the rest and is red while an expected or fix anchor is
   not in the index, so a miss stays measured after it is fixed.
2. **Name its causes**: `not-looked-up` (no lookup ran, or a compaction dropped the step), `ranked-low` (the lookup ran and
   the answer sat below the top 5), `not-in-core` (the initial reading lacked a rule it cannot act without),
   `no-enforcer` (no check refused the mistake) or `brief-paraphrase` (a brief restated a rule from memory, wrongly).
3. **Fix each cause where it lives.** `ranked-low`: rewrite the owning section so its heading and opening sentence carry the
   words the question used, until the eval ranks it in the top 5 (CONTRIB-6); `not-in-core`: promote the rule into the
   fixed core in AGENTS.md. For `no-enforcer`, ask
   whether an existing general check should have caught it and widen that one; a new check only under CONTRIB-10, else the rule
   stays held by review; `not-looked-up` and `brief-paraphrase`: the lookup steps and the
   brief check of "Looking a rule up", or the brief that left them out. The record is the eval question; the fix is in
   its owner, never a lessons note (CONTRIB-7).

## House rules for editing contexts

Editing this tree follows [CONTRIBUTING.md](../CONTRIBUTING.md): one owner per fact (CONTRIB-4), present tense with no
ghosts (CONTRIB-5), and every change rewritten where its concept lives, never appended beside it (CONTRIB-6). What is
specific to contexts:

1. **Cite the code owner.** A value code owns (a token, a size, a lint rule, a component) is named by its owner
   (`owner: @starci/grammar src/common/spacing.ts`), never restated. A rule cites other rules by their rule ids and never
   a decision of the owner by its id, a decision log or a date: the rule says what holds now, and its history lives in git.
2. **Product-agnostic, English only.** No product names, locales as examples, or product records; those belong to the
   product's `.starcistacks`. The law for every source of the harness is [harness/rules.md](harness/rules.md) rule 9.
3. **Shortest wording that keeps the reasoning.** State the rule, then why. No generated census copies, no prose
   that restates a lint rule (link its id).
4. **Markdown for reasoning, YAML for data.** YAML only when a machine reads it, with a `schema`. Every folder has a
   short README: what it holds, who reads it, reading order.
5. **How an owner decision enters.** The owner decides; the decision is written once, as plain present-tense law in the
   file that owns the concept, and nowhere else: there is one rule book, these files and CONTRIBUTING.md. A choice that
   awaits the owner is a question of [harness/questions.md](harness/questions.md), with the alternatives; once the owner
   answers, the answer is written into its owner and the question is deleted.
6. **Open gaps are listed.** Grammars and knowledge are under test; an open gap is listed where its concept lives, never
   papered over. A gate that cannot enforce something an app relies on is such a gap: the rule that owns the gate says, in a
   sentence opening with "Known gap", what the gate reads and what it leaves unread, so `starci contexts search "known gap"`
   lists them all. Use [PROJECT-LINT-7 and PROJECT-LINT-8](project/lint.md) to assign the missing evidence to
   the right engine or suite. For a project extension, follow PROJECT-LINT-3. A green gate proves only what it checked.
