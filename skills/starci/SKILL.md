---
name: starci
description: >-
  Drive the StarCi harness only through an explicit /starci request or explicit native skill selection.
  Resolve the runtime root and the product repository, draft and define workflows with the owner's OK,
  run and watch them (orca or inline), work an inline task, author UI on a grammar, read routing and
  providers, debug a stuck workflow, and release authorized work.
disable-model-invocation: true
triggers: [user]
---

# StarCi

Invocation selects these instructions. It approves nothing: no workflow, task, seat, amend, stop, budget
raise, push or publish. Act only within the owner's recorded scope. A plain chat request that says
workflow, task or debug does not enroll into StarCi.

## Resolve once, carry everywhere

- **Runtime root**: the harness checkout that holds this skill, two folders up from this file (it holds
  `cli/`, `ops/`, `policy/`, `contexts/`). Shared policy and templates live in `ops/` (git-tracked); installation-private
  overrides for the defaults in `.config.example/`, settings and sealed envelopes live in `<runtime root>/.config/` (git-ignored: `settings.yaml`, `vps/<id>.yaml`,
  `vps/servers/<id>.yaml`, `vps/servers/<id>.enc.yaml`, `vps/cloudflare.enc.yaml`); disposable runtime state lives in
  `<runtime root>/.runtime/` (git-ignored: `machine.sqlite`, `projects/<ledger_id>/`, caches, locks, logs).
- **CLI**: `starci` in these files means `node <runtime root>/cli/dist/main.js`. If `cli/dist` is missing,
  build it in `<runtime root>/cli` with `npm ci` then `npm run build`. This CLI is the npm package `starci-harness`
  and carries `starci app`; a product pins it as its devDependency, so inside that product `npx --no-install starci app ...` runs its
  pinned copy (outside one, `npx starci-harness <verb>`). A CLI that is not the app's pinned version prints `HFS_CLI_HFS_SKEW` and refuses `sync --execute` and `check --fix` (cli/README.md "The starci CLI"): run the app's own. `@starci/cli` is retired (a machine may still hold its 1.7.x, which has no `starci-harness` bin), and a
  PATH copy serves only when it resolves to this root. The state base follows
  the CLI's location, so a CLI built in another worktree reads another ledger: always run the runtime root's.
- **Product repository**: the git repository the work lands in. Its ledger is found from its git common dir,
  so every worktree of it shares one ledger. Run verbs from inside it, or pass `--cwd <repo>`.
- **Product content** (specs, architecture, `features/...`) lives in the app's `.starciwork/` and is
  committed. Never put harness state there; never put product content under `.runtime/`.
- **Runner.** The runner (`orca` or `inline`) says how a workflow runs its tasks and is chosen per workflow.
- When you delegate or change directory, pass the absolute runtime root, the absolute product repository,
  the workflow id and the task id. A task opened elsewhere gets them explicitly. A brief you write cites the rule id and
  path of every constraint it states and tells its reader to look up as `contexts/README.md` "Looking a rule up" says.

Run `starci explain` (or `starci explain <word>`) for the exact flags of a verb. Add `--json` to any
verb for one `{schema, ok, data}` envelope. Exit 0 is done, 1 is refused or red (nothing moved), 2 is bad
usage. Read every refusal code; never retry blindly.

## Seats and the chat

The host: owner runs `starci host install --execute` once (without it, a dry run printing the schedules), `starci host status` to check ([ops/host.yaml](../../ops/host.yaml)).
The owner starts a project's Supervisor once (`starci supervisor start` from any checkout of the project, or a scheduled
`starci supervisor tick --execute` for every project) and then talks to its `[Supervisor] <project>` terminal, hands it a request
from anywhere with `starci supervisor ask "<request>"`, or answers on Telegram once the bridge runs (`starci connect
telegram`, `starci connect telegram bridge run`; [cli/README.md](../../cli/README.md) "The owner's Telegram channel"): it turns a request
into a workflow of its project, starts it from its own terminal, or hands a one-off job to a `[Worker]` under it
(`starci supervisor dispatch`), reads each worker's result and accepts it, and answers its Kernels' escalations; it never
works hands-on. Each orca workflow's `[Kernel]` plans (every contract and the workflow file) and drives
it with `kernel next` / `kernel submit`; Ops run their label's op file ([ops/ops/](../../ops/ops/README.md)) on one
contract. [cli/README.md](../../cli/README.md) "Seats as a tree", "Coordinators and their drivers" and "Supervisor dispatch" own the verbs, "Coordinator commands" the command file.

A chat agent outside Orca is Debug: it diagnoses the harness and works the ticket queue (`starci ticket list --status open`,
then `ticket take` and `ticket close --fixed-by <sha>`), changes nothing but a harness setting (`starci config set`),
hands the Supervisor the owner's words (`starci supervisor ask`), and alone lands work: it merges the
workflows' and workers' branches into dev, from where the harness reaches main and npm by itself (promote.yml's train after a green dev, then CI publishes; `starci release push --execute` when CI cannot, routine once the checks are green: rule 5); it
never starts an orca workflow (that refuses `SUPERVISOR_REQUIRED`). Under the `inline` runner the chat is the Kernel and
the worker, one task at a time, without seats.

## Approvals

Get the owner's OK on the exact artefact before each effect, and reuse it only while scope stays the same. A question
with a shape (UI options, a flow, an architecture, a before/after, a comparison) is drawn with `show_widget` or an
Artifact, the options side by side and the recommended one marked, then one short question ([rule 12](../../contexts/harness/rules.md)):

| Effect | The owner approves |
| --- | --- |
| `workflow define`, `workflow start` | the workflow file: goal, runner, tasks, allowPaths, checks, risk |
| `task send`, `seat start --execute` outside a workflow | the contract |
| `workflow amend` that adds, removes or widens work | the `plan diff` output |
| `workflow stop`, `task cancel`, `budget raise` | the target and the reason |
| `config set` | the key and the value |
| `release publish --execute` from a workstation (the fallback when CI cannot publish) | every package and version in the plan, each time (npm is public) |
| `os exec --script <file> --execute` | the dry-run output (runtime, sha256, script body) before executing on the local host |

A release, a publish through CI and a deploy of green checks are routine and need no OK ([rule 5](../../contexts/harness/rules.md)):
the harness's train runs by itself after a green dev (promote.yml), and `release push --execute`, `release cut --execute`, `app release push --execute`
and a deploy run once the gate and CI are green.
Silence, a question or "handle it" is not an OK. A retry or a contract fix inside an accepted goal is the
Kernel's own call; report it. Never decide for the owner, enter a credential or print a secret.

## Load only the reference you need

| Request | Read |
| --- | --- |
| Turn an owner goal into a workflow and define it | [references/define-workflow.md](references/define-workflow.md) |
| Start, step, watch, amend or stop a workflow | [references/run-workflow.md](references/run-workflow.md) |
| Do one task yourself in this chat (inline runner) | [references/inline-task.md](references/inline-task.md) |
| Know what an Orca worker sees and does | [references/worker.md](references/worker.md) |
| Write or review front-end UI on a grammar (every UI change starts with its approved canvas page, `/claude-design`) | [references/ui-on-grammar.md](references/ui-on-grammar.md) |
| Walk screens in a browser with evidence (an `audit` task's `uat run`) | [references/uat.md](references/uat.md) |
| Router picks, provider circuits, budgets | [references/routing-and-providers.md](references/routing-and-providers.md) |
| Push, cut, publish, read CI | [references/release.md](references/release.md) |
| A workflow or task is stuck | [references/debug.md](references/debug.md) |
| Operate or diagnose the local host (disk, orphans, slots, stack, `os exec`) | [contexts/harness/host.md#host-operations-facts-to-primitives](../../contexts/harness/host.md#host-operations-facts-to-primitives) |

Load order: [contexts/README.md](../../contexts/README.md); roles and open questions: [contexts/harness/roles.md](../../contexts/harness/roles.md) and [questions.md](../../contexts/harness/questions.md). Gates and profiles: [policy/](../../policy/quality.yaml).
