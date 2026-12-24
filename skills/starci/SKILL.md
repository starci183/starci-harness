---
name: starci
description: >-
  Drive the StarCi harness only through an explicit /starci request or explicit native skill selection.
  Resolve the runtime and repository, work in lanes, check code and UI, and release authorized work.
disable-model-invocation: true
triggers: [user]
---

# StarCi

Act only within the owner's recorded scope. Selecting this skill grants no additional permissions.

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
- **Product content** (specs, architecture, `features/...`) lives in the app's `.starcistacks/` (`concepts/`, `master-plan.yaml`, `brand/`, `writing/`) and is
  committed. Never put harness state there; never put product content under `.runtime/`.
- When delegating or changing directory, pass the absolute runtime and repository paths and the lane.
  Cite each constraint's rule id and path. Follow `contexts/README.md` "Looking a rule up" says.

Run `starci explain` (or `starci explain <word>`) for the exact flags of a verb. Add `--json` to any
verb for one `{schema, ok, data}` envelope. Exit 0 is done, 1 is refused or red (nothing moved), 2 is bad
usage. Read every refusal code; never retry blindly.

## Code changes

Follow [lane procedures](../../contexts/authority/lanes.md) to open an isolated lane and land it on dev.
Use `starci app check` during development. Run integration and e2e only on request.
A change of the CLI itself (a new command, a move) follows [the structure of the CLI](../../contexts/harness/cli.md).
Check [authority](../../contexts/authority/README.md) before committing or publishing.

## Approvals

Get the owner's OK on the exact artefact before each effect, and reuse it only while scope stays the same. A question
with a shape (UI options, a flow, an architecture, a before/after, a comparison) is drawn with `show_widget` or an
Artifact, the options side by side and the recommended one marked, then one short question ([rule 12](../../contexts/harness/rules.md)):

| Effect | The owner approves |
| --- | --- |
| `config set` | the key and the value |
| `release publish --execute` from a workstation (the fallback when CI cannot publish) | every package and version in the plan, each time (npm is public) |
| `os exec --script <file> --execute` | the dry-run output (runtime, sha256, script body) before executing on the local host |

A release, a publish through CI and a deploy of green checks are routine and need no OK ([rule 5](../../contexts/harness/rules.md)):
the harness's train runs by itself after a green dev (promote.yml), and `release push --execute`, `release cut --execute`, `app release push --execute`
and a deploy run once the gate and CI are green.
Silence and questions grant no approval. Never enter credentials or print secrets.

## Load only the reference you need

| Request | Read |
| --- | --- |
| Write or review front-end UI on a grammar (every UI change starts with its approved canvas page, `/claude-design`) | [references/ui-on-grammar.md](references/ui-on-grammar.md) |
| Walk screens in a browser with evidence | [references/uat.md](references/uat.md) |
| Push, cut, publish, read CI | [references/release.md](references/release.md) |
| Operate or diagnose the local host (disk, orphans, slots, stack, `os exec`) | [contexts/harness/host.md#host-operations-facts-to-primitives](../../contexts/harness/host.md#host-operations-facts-to-primitives) |

Read [contexts/README.md](../../contexts/README.md) in load order. See [open questions](../../contexts/harness/questions.md) and [gate profiles](../../policy/quality.yaml).
