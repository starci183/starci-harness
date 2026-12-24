# StarCi contexts

Read this file first, in this repository or in any app the harness drives. It names what to read for the task in hand;
every fact lives in one file of this tree (or in the code that owns it), and this file points at it.

The harness is one TypeScript CLI (`cli/`, the `starci` command) plus the data it reads: `infra/` (what is put on a machine),
`ops/` (check presets and limits), `.config.example/` (host and resource defaults), `policy/` (gates and profiles), `contexts/` (this tree: the harness's own rules and how app code is
written), `packages/` (the canon packages apps install) and `skills/starci/` (the agent entry for operating the
harness). [README.md](../README.md) is the overview and says how it works.

## Which folder answers which question

| folder | the question | read by |
|---|---|---|
| [harness/](harness/README.md) | how do the harness and the machines it runs on work? | every role |
| [authority/](authority/README.md) | who may edit, commit, merge, push and publish, and which checks does each role run? | every role |
| [project/](project/README.md) | what is an app made of, and how does it run and ship? | an agent working in an app; [anatomy](project/anatomy.md) and its slices |
| [hfs/](hfs/README.md) | which file may lie where? [slots.yaml](hfs/slots.yaml) (tree, tiers, budgets, rule parameters), [rules.yaml](hfs/rules.yaml) (one-sentence laws) | the app checks, canon lint factories, architecture machine, templates; an agent resolving `R<n>` |
| [code/](code/README.md) | how is this piece of code written? [fe](code/fe/README.md), [be](code/be/README.md) | an agent before coding a slot; a generator reads the front matter (`slots`, `files`) |
| [ui/](ui/README.md) | what is on this screen, and how is it arranged? [think.md](ui/think.md) is the way in, [audit.md](ui/audit.md) how a picture is judged, [pick/](ui/pick/index.yaml) one file per choice between components | spec, drawing and implementing agents, the auditor; [ui/proof/thresholds.yaml](ui/proof/thresholds.yaml) by the proof gate |
| [grammars/](grammars/README.md) | how does a grammar draw it? Per grammar its choices (`pick.md`), its model pages (`layout.md`) and why it looks as it does; [contract.yaml](grammars/contract.yaml) as data | authoring agent, grammar author; the conformance gate |
| [vendor/](vendor/README.md) | what does HeroUI ship, and what must a grammar keep? [parity.yaml](vendor/parity.yaml), [wrappers.yaml](vendor/wrappers.yaml) | grammar author; the parity gate |
| [stack/](stack/README.md) | which library, at which version? [fe.yaml](stack/fe.yaml), [pins.yaml](stack/pins.yaml) | canon lint, pin gate, scaffolder |
| [media/](media/film.md) | how is a film about a product made? | whoever films a demo |

Machine-read data uses the exact identifier `schema: starci/<name>`. A suffix fails validation. This applies to
`grammars/contract.yaml`, `vendor/parity.yaml`,
`vendor/wrappers.yaml`, `ui/proof/thresholds.yaml`, `hfs/slots.yaml`, `hfs/rules.yaml`, `stack/fe.yaml`,
`stack/pins.yaml`, `vendor/pins.yaml`, and the front matter of the code topics. Everything else is Markdown
reasoning for an agent.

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
| edit the harness itself (`cli/`, `infra/`, `ops/`, `policy/`, these documents) | [CONTRIBUTING.md](../CONTRIBUTING.md), then the owner of your surface: for `cli/` [harness/cli.md](harness/cli.md), where a command goes and what it may do, and [cli/README.md](../cli/README.md) (long: find the section with `starci contexts search` and open it with `starci contexts anchor <anchor>`, never the whole file), [policy/README.md](../policy/README.md), and the header of the `infra/` or `ops/` file you change |
| draw an app's design board (every screen and state at 1440 and 390, from the real operations, in Grammar code) | [project/gallery.md](project/gallery.md) PROJECT-GALLERY-9 and PROJECT-GALLERY-7, the app's `.starcistacks/brand/` ([project/brand.md](project/brand.md) PROJECT-BRAND-3), then the UI reading order of `skills/starci/references/ui-on-grammar.md` |
| draw an app's canvas before code, in an app without a board (every page and state at 1440 and 390, each note its explain.md, from the real operations and the Grammar) | `skills/claude-design/SKILL.md` (`/claude-design`), then the app's `.starcistacks/brand/` ([project/brand.md](project/brand.md) PROJECT-BRAND-3), then [project/gallery.md](project/gallery.md) PROJECT-GALLERY-6, the skill's references and the UI reading order of `skills/starci/references/ui-on-grammar.md` |
| draw a picture of a project (an illustration, a character, a page's art, a social image) | [project/brand.md](project/brand.md) PROJECT-BRAND-2 and PROJECT-BRAND-6, the app's `.starcistacks/brand/`, then `starci app draw`: the one way a picture is made |
| author app code or UI | "Reading order by task" below and the files it routes you to (and [CONTRIBUTING.md](../CONTRIBUTING.md) CONTRIB-22 before introducing any new general runtime capability); a change a user can see starts with its approved board section, or canvas page in an app without a board ([project/gallery.md](project/gallery.md) PROJECT-GALLERY-7); the app's own `hfs.json` and `.starcistacks/`, its `concepts/` before any design ([project/work.md](project/work.md) PROJECT-WORK-7) |
| install or repair a VPS (the harness stacks on a server, beside whatever else runs there) | `skills/install-vps/SKILL.md` (`/install-vps <id>`), then [harness/managed-vps.md](harness/managed-vps.md) "Install from one file" |
| change a gate, a profile, a banned marker or the secret scan | [policy/README.md](../policy/README.md) and the file it names; the code of the gate is under `cli/src/core/check/` |
| write or change an app's docs site (`docs/<site>/`, Nextra or Docusaurus, Vietnamese and English) | [project/docs.md](project/docs.md) PROJECT-DOCS-1..6, then the sources each page documents (the app's packages and their READMEs, each command line's README and `--help`, `.starcistacks/concepts`) |
| birth a new `@starci/*` package or change an existing canon/runtime package | [CONTRIBUTING.md](../CONTRIBUTING.md) CONTRIB-22, [authority/packages.md](authority/packages.md), [packages/README.md](../packages/README.md), then the package's own README |

The verbs available in the working directory, with flags, effect and json schema, come from `starci explain`
(`--json` for machines). It is generated from the verb definitions and is the one list of commands.

## Looking a rule up

Use `starci contexts search "<question>" [--scope ui,code,...]` in English, and open the hit's file before relying on it.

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
3. **The area's page.** Read your row of the load order or of "Reading order by task" and the folder's README (for the
   grammar contract, its generated [section index](grammars/contract-sections.md)), so a rule the ranking missed is still in view.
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

## Reading order by task

| Task | Order |
|---|---|
| FE screen on a grammar | [ui/think](ui/think.md), its answers written in the page's `shape.yaml` → the top of the grammar's layout page ([core](grammars/core/layout.md), [offset-pop](grammars/offset-pop/layout.md)), then only the one model page nearest the job → the choices of that grammar, read whole ([core](grammars/core/pick.md), [offset-pop](grammars/offset-pop/pick.md)), then one choice file per part → [code/fe/README](code/fe/README.md) (the app's limits, the status recipe) → [ui.md](code/fe/ui.md), [function.md](code/fe/function.md), the topics of the slots touched → lint. A long page ([composition](ui/composition.md), a [component](ui/components/README.md), the [contract](grammars/contract.md)) is opened at the section a row names |
| Code, back end or front end | [code/README "Read for a coding task"](code/README.md#read-for-a-coding-task); a screen reads the row above first |
| New dependency | [stack/fe.yaml](stack/fe.yaml) (or the be topic that owns the concern) → [stack/pins.yaml](stack/pins.yaml) |
| New pattern or rule | [CONTRIBUTING.md](../CONTRIBUTING.md#house-rules-for-editing-contexts) "House rules for editing contexts" → the topic that owns the concept (extend it, never add a sibling) → [hfs/rules.yaml](hfs/rules.yaml) only for a broad recurring class a machine can decide (CONTRIB-10) |
| New grammar | [grammars/contract](grammars/contract.md) → [vendor/parity.yaml](vendor/parity.yaml) → implement; nothing else changes |
| Film a product demo | [media/film.md](media/film.md) |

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
