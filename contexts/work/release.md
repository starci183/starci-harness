# Release, deploy, rollback

Releasing and deploying a green release is your job where your role holds it. A tag's own deploy needs no yes. What needs the owner's: every `--execute` you type on a server that serves customers, anything that loses or restores data, publishing from a computer.

First name the repository, version, commit and unit `<env>/<stack>`, and read the unit's declaration, runbook and key list as they are at that tag. `git fetch origin --tags`, `gh run list --commit <sha>`: follow what already runs or is done; start neither twice.

## An app

A lane asks for a release by raising the root `package.json` version and lockfile, and does nothing else for it. Run the app's `starci test integration`, `e2e` and `contract` suites before: nothing starts them for you.

The release is the full check, the record, the tag, then `main` and the tag in one push; the tag's CI builds and deploys every unit with `deploy.auto`.

- Where `land.unchecked` is off the watcher releases after a green `dev`. `starci app auto-release` says what it would release.
- Where the owner has it on, on their word for a release: `starci app auto-release --prepare-main`, then add `--execute`.
- Only if neither can: a detached worktree at the commit; read the diff from `origin/main`, the pins, that the tag is free; `starci npm ci`, the app's `codegen` and `build:modules`; `npx --no-install starci app check --release --execute`; `npx --no-install starci app release push --execute`.

## The harness

`gh workflow run ci.yml --ref dev -R starci183/starci-harness` starts the whole train: green goes to `main` and on to npm with nobody between. npm is permanent, so start it only on the owner's word.

Only when CI cannot run it, in a clean detached checkout of `dev`'s tip: `starci release promote` (add `--ci-run <id>` of a green run of that tip), then `--execute`; wait for every run; `starci release publish` shows the plan, the owner says yes to those versions, `--execute`; `starci release back-merge --execute`.

## Deploy

A unit with `deploy.auto` is deployed by the tag's run. Any other needs first: the tag green, the images there, staging proven. Read every plan, then add `--execute`.

- Swarm: `starci app stack deploy --env <env>/<stack> --image <service>=<repo>@sha256:<digest> --sha <sha>`, one `--image` a service.
- k3s by hand: `starci app stack preflight --env <env>/<stack> --tag <tag> --execute`, then `starci app stack deploy --env <env>/<stack> --tag <tag> --rollback-on-fail`.
- k3s with `deploy.dispatch`: deploy, rollback, rotate-login and run-command go only through `gh workflow run k3s-deploy.yml --ref <tag> -f environment=<env> -f stack=<stack> -f tag=<tag> -f operation=<operation>`, started by one of its `actors`, which your login is not. **No command refuses the plain verb on such a unit: do not run it.**

**Holding a release back.** `STARCI_DEPLOY_PAUSED=true` (or the repository variable `STARCI_DEPLOY_PAUSED_<ENV>_<STACK>`) holds Swarm only. k3s ignores it: `gh run cancel <id>` before its deploy job begins.

**Roll back.** `starci app stack rollback --env <env>/<stack>`, read it, `--execute`. Services come back, data never does. On k3s nothing looks at migrations: find out first whether one since then dropped what the old release reads. On Swarm `--data-acknowledged` passes that refusal and is the owner's yes to the loss.

**Urgent**, Swarm only, production down and CI cannot be waited for. The owner runs `starci app stack deploy --env <env>/<stack> --urgent --reason "<what is broken>" --execute`. Then run the full gate on that commit: its tag's CI, or `starci app check --release --backfill <tag> --execute`.

## Data and one-off jobs

Restore, on the owner's yes with the time span of data it loses: stop what writes; keep what stands now with `starci app db dump --passphrase-env <NAME> --out <folder>`; then `starci app db restore <file> --passphrase-env <NAME>`, then `--execute`. `--replace` drops what is there. Several databases are restored one by one, so a failure leaves the earlier ones restored.

No deploy on k3s takes a copy, and `stack backup` is Swarm's: before a risky migration run the backup command the unit declares, or take the copy yourself with `db dump`.

Jobs: `starci app stack task <name>` (Swarm), `run-command --command <name>` (k3s), `seed`, `jobs failed` and `jobs retry <id>`, each with `--env`; only declared commands.

## Prove it

`git ls-remote origin main "refs/tags/<tag>^{}"` prints your commit twice. Follow the tag's run to its end. On every unit `starci app stack status` and `starci app stack verify`; read the migration and seed steps and each workload's version (an empty list proves nothing). Harness: `npm view <package> version`, and `main` is back in `dev`.

A customer's own server changes only when they upgrade: a release mends nothing there.

Red: first read what runs now and which migrations ran, then mend on `dev` in a lane and release the newer commit.

An integration branch reaches `dev` only when the owner asks: `starci lane promote --dir <app> --from <branch>`, then `--execute`.
