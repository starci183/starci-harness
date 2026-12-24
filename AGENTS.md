# StarCi harness bootstrap

Before planning, reading source or running a verb, read [contexts/README.md](contexts/README.md) and follow its load order. It names
what to read for your task, where state lives, how a project is found and the hard rules.

This checkout is the runtime root: the `starci` CLI is `node cli/dist/main.js` after `npm ci` in `cli/`. Tracked policy and
templates live in `ops/`, installation-private configuration and sealed envelopes live in `.config/` (git-ignored), and
disposable runtime state lives in `.runtime/` (git-ignored), never in a product repository ([contexts/harness/state.md](contexts/harness/state.md)).
When you delegate or change directory, pass this checkout's path and the project root on explicitly.

## Where the rules are

- Before you change anything in the harness, or take a new harness version into an app: [contexts/update/README.md](contexts/update/README.md). Its table names the
  one short page for your moment (a command, a flag, a removal, a rule, a setting, shared state, other code, the Grammar, an app's new version), then the laws of every
  change and the short list of what you ask the owner.
- Before adding, moving or splitting a `starci` command: [contexts/harness/cli.md](contexts/harness/cli.md) (HARNESS-CLI-1..10: its folder, tool or orchestrator,
  no command that only reads; the structure changes only on the owner's word).
- Whenever a new general, product-agnostic runtime concept arises (a transport/protocol adapter, NestJS runtime capability, or shared FE/BE primitive usable across apps): birth it directly in `packages/<name>` as `@starci/<name>`, never duplicated inside an app: [CONTRIBUTING.md](CONTRIBUTING.md) CONTRIB-22 and [contexts/authority/packages.md](contexts/authority/packages.md).
- Look a rule up before you act, in English and in several phrasings, and after every context compaction:
  [contexts/harness/rules.md](contexts/harness/rules.md) rule 7, as [contexts/README.md](contexts/README.md) "Looking a rule up" says.
- Before changing anything in a repository, read its `.starcistacks/application-stacks.yaml` WHOLE (gates declared off with
  their reasons, components, environments, ports, tunnel, secret members, backing services) and the `.starcistacks/<env>/<stack>/README.md`
  of each unit the task touches; then its `.starciwork/concepts` (`concepts/README.md`, the `conventions` concept, then
  the concept of every folder the task touches); only then its code. They hold its persistent shared context (terms, data model,
  naming, business rules), and a task across repositories reads each one's. A task that contradicts a declaration stops and asks:
  [contexts/harness/rules.md](contexts/harness/rules.md) rule 10. The harness itself holds no app's business: rule 9.
- Every reply to the owner states what you believe after checking, grounded in the code, the data or the settled
  decisions; no alternative directions, "later we could switch" asides or objections you do not hold; name the real cost
  of what you recommend, and change a position only for a new argument or fact: [contexts/harness/rules.md](contexts/harness/rules.md) rule 11.
- A question to the owner that has a shape (UI options, a flow, an architecture, a before/after, a comparison) is drawn: in
  Claude `show_widget` or an Artifact, in Codex or ChatGPT an attached image or small HTML page; options side by side, the
  recommended one marked, then one short question. A plain yes/no or a credential step needs none:
  [contexts/harness/rules.md](contexts/harness/rules.md) rule 12.
- What your role may edit, commit, merge and push: [contexts/authority/README.md](contexts/authority/README.md); a branch:
  [contexts/authority/branch.md](contexts/authority/branch.md); a package edit and its local build:
  [contexts/authority/packages.md](contexts/authority/packages.md); removing a worktree: [contexts/authority/README.md](contexts/authority/README.md) "Worktrees".
- Integration and e2e suites run on request only (a `starci` verb or npm script the person invokes, `npm run test:e2e`), never in CI, a
  hook or a default gate row: an agent proves a change by the typecheck and the gates its contract declares, and runs a suite only
  when asked: [contexts/project/cicd.md](contexts/project/cicd.md) "Triggers and what runs" (R12).
- Run `starci app check` (`--env local`, the default) while you work; it is the one check command. The pre-push hook, CI and the release
  (`starci app check --release`, reusing the trusted cache) run `--env prod`
  ([contexts/project/check-cache.md](contexts/project/check-cache.md) "The operating procedure").
- An app's branches, `main` and `dev`: [contexts/project/branches.md](contexts/project/branches.md) PROJECT-BRANCH-1; the `dev` branch profile: [contexts/project/lint.md](contexts/project/lint.md) PROJECT-LINT-2.
- The host environment (Windows shims, Devin's `ACP_BACKEND`, `robocopy`, PowerShell encodings):
  [contexts/harness/host.md](contexts/harness/host.md).

## Skills: procedures that need the harness and ops

The default skill is `/starci`. A procedure that needs the harness together with ops (installing or repairing a VPS, the remote BuildKit and
its build keys, the GitHub runners, the harness release train, an app release and its deploy) lives in a skill of its own under
[skills/](skills/); an agent follows that skill and never improvises its steps.
A procedure that has no skill yet is written as one, in a lane, before it is run.

| skill | for | where |
|---|---|---|
| `/starci` (default) | all coding work: lanes, gates, land, `app check` | [skills/starci](skills/starci/SKILL.md) |
| `/design` | drawing a canvas or a design board, published as an Artifact | [skills/design](skills/design/SKILL.md), which runs [skills/claude-design](skills/claude-design/SKILL.md) |
| `/install-vps <id>` | installing or repairing a VPS from its file `.config/vps/<id>.yaml` (Traefik, monitoring, BuildKit and build keys, runners): the agent reads the file and `starci vps scan <id>` and calls the `starci vps` primitives (`vps bootstrap`, `vps install <component>`, `vps swarm init`, `host up --host`), each a dry run, then `--execute` with the owner's yes, and ends with `vps verify <id>` green ([contexts/harness/managed-vps.md](contexts/harness/managed-vps.md) "Install from one file") | [skills/install-vps](skills/install-vps/SKILL.md) |
| `/release` | release an app from a fixed commit or follow the harness release train | [skills/release](skills/release/SKILL.md) |
| `/deploy` | deploy one unit and verify its workloads, migrations and domains | [skills/deploy](skills/deploy/SKILL.md) |

`starci vps` is the only way to run anything on a server: a primitive when one exists, otherwise `starci vps exec <id> --script <file>`
(the sealed login, logged); never raw ssh and never an ad-hoc script outside the harness. On the local host, prefer the host CLI
primitives first ([contexts/harness/host.md](contexts/harness/host.md#host-operations-facts-to-primitives)), and use
`starci os exec --script <file>` (dry run first, `--execute` with owner OK, audited in `.runtime/os-exec.log`) when no primitive fits.
A custom script that repeats becomes a primitive in a lane ([contexts/harness/managed-vps.md](contexts/harness/managed-vps.md) "Install from one file").

## Misc work: read misc/ first

Work that is not code and not the harness (filming, cutting and voicing a demo video, a recording, a pitch asset) has its
know-how in [misc/](misc/README.md), a folder beside `contexts/`. Before doing such a job, read the file its row names:

- Film, record, cut, zoom or voice a product demo (screen clips of an app, mocked "before" scenes, the phone scenes, the
  automatic camera, the voice-over): [misc/film.md](misc/film.md) — the tech stack and the rules of a shoot.

## Dev and prod: two flows that never wait for each other

Dev is the fast path and comes first; prod is the slow, careful path and may run later. Neither waits for the other and neither moves the
other's checkout ([contexts/project/cicd.md](contexts/project/cicd.md) "Dev and prod").

- **Dev.** A lane lands itself: `starci lane gate --push --land` gates the lane, then under the repository's dev lock squashes it into one
  commit on `dev` and pushes it ([contexts/project/branches.md](contexts/project/branches.md) PROJECT-BRANCH-2). The app's dev checkout syncs by
  its debounced runner and runs built artifacts, never a watcher; it is the one web and the one api of the app, and a lane looks at it, never starts its own
  ([contexts/authority/lanes.md](contexts/authority/lanes.md) "Gate and land", "Shots and looks"). A harness change reaches apps through the local registry at once.
- **Hotfix.** A small coordinator-only fix (the limits of `ops/hotfix.yaml`) goes straight to `dev` with `starci hotfix land` and no lane
  ([contexts/authority/lanes.md](contexts/authority/lanes.md) "Hotfix").
- **Prod.** A release is cut from one fixed sha on `main` with the full checks, npm pins, docker images, staging, the tag and CI
  ([contexts/project/cicd.md](contexts/project/cicd.md)).
- **The harness repository** has `dev` and `main` too ([contexts/project/branches.md](contexts/project/branches.md) PROJECT-BRANCH-3).
