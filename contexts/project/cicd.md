# The delivery pipeline of an app

Every StarCi app gets one delivery pipeline in its `.github/`, rendered by @starci/hfs from the `@starci/hfs`
templates: a release push builds the release's images and pushes them to the registry the app declares, and once every
required check of that commit is green it deploys them to the app's units (`<env>/<stack>`: a Docker Swarm stack or a k3s release; [stacks.md](stacks.md) PROJECT-STACKS-1), verifies the release and
rolls it back by itself when the verification fails. It builds on the committed check cache of [check-cache.md](check-cache.md) and
on the Swarm verbs of `starci app stack`, and it changes neither: it adds the order they run in.

## Dev and prod

An app has two delivery flows, and neither waits for the other. The owner's rules, verbatim:

> ".claude nói rõ tách biệt quy trình dev (đưa lên cloudflare) và prod riêng biệt ko đợi nhau. npm cũng vào local và dev server mở thẳng lun"

> "prod tối cũng dc, tập trung dev cho thầy trc!!!"

> "dev thì chạy trên nhánh dev, code xong cứ merge vào dev, mở server local ra test (build từ code dev hiện tại và chạy để tránh hot-reload), trong quá trình làm có thể upgrade grammars,hfs,... nhưng mà đơn giản là publish local nên dev trơn tru. và cứ từ từ đưa lên .claude các bản vá, đưa lên code, check kĩ, build docker, app check,.. để dần dần lên prod sau dev"

> "merge hết vô local dc không? pin 1 lần prod phát hành ntn kệ nó, và update .claude để tối đa hóa thời gian code local"

Dev is the fast path and comes first; prod is the slow, careful path and may run later the same day. They share no
checkout and no lock: prod work never moves the dev checkout, and a dev batch never waits for a release.

| | dev | prod |
|---|---|---|
| source | each lane lands itself: `lane gate --push --land` -> `dev` ([branches.md](branches.md) PROJECT-BRANCH-2) | one fixed release sha on `main` |
| harness packages | local first: every harness change goes to the local registry at once (`starci npm publish-local --execute` in the harness); the app adopts it on dev at once (`starci npm install-local` in a lane, `devSync.local` on the dev checkout); a lane never waits for npm | npm, published once per release train for prod only (the train CI runs after a green dev: promote.yml, then CI publish); the cut pins npm versions ONCE: `starci npm install-local --restore`, then each local pin bumped to its npm version |
| local pins | committed on `dev` and lane branches when `hfs.json` declares `deps.devAllowsLocalRegistry` (the default for an app on local-first dev) (the deps gate accepts the local-registry codes there, [authority/packages.md](../authority/packages.md) "Dev-only local pins") | refused: `release push`, `release cut`, `app release`, a prod deploy and a push of main hold npm versions |
| checks | the lane's own fast gate, and a fast re-check (codegen, typecheck) when dev moved before it landed | the full checks, docker images built, `app check --env prod`, staging, the tag, CI (below) |
| runs on | the app's main dev checkout and its dev stack (`starci app stack up --env dev/<stack>`), exposed through the dev tunnel (Cloudflare, PROJECT-STACKS-15) | `staging/<stack>`, then `prod/<stack>` (Docker Swarm or k3s, "Promotion" below) |
| moves by | `starci dev sync --execute`: by its debounced runner after a landing (`dev sync-runner`), or by hand | `starci release cut --from <sha> --execute`, then the tag's CI and deploy |

**`starci dev sync [--local <pkg>]... [--dir <checkout>] [--env <env>] [--no-restart] --execute`** brings an app's main dev checkout
to `origin/dev` and its running dev stack onto that code:

1. It refuses a tracked change that is not a local overlay's (`DEV_SYNC_DIRTY`) and a checkout that is not on `dev` (`DEV_SYNC_NOT_DEV`);
   a checkout holding commits `origin/dev` lacks is `DEV_SYNC_DIVERGED`. Work reaches dev through a lane, never through this checkout.
2. A recorded overlay (`starci npm install-local`) is put back to the committed pins first, so the overlay never survives a sync
   that does not name it again; then the checkout fast-forwards to `origin/dev` and `npm ci` runs (skipped when the lockfile did
   not change and no overlay was dropped). A sync that names exactly the overlay already installed (each package at the same
   version), whose commits move no pinned manifest and no lockfile and which no failed swap marked, keeps it: nothing is restored, installed,
   stopped or restarted for it, so the web the owner has open keeps running and only the side a commit changed restarts. Every sync that
   installs `node_modules` again installs the overlay `devSync.local` names with it, so the overlay stays in effect while the setting names it.
   **The pins always match the install.** The manifests and lockfiles in the checkout name exactly what its `node_modules` holds, with the overlay
   or without it: a swapped install brings its own (below), and an install that fails before the new `node_modules` is in place keeps the
   previous commit with the previous overlay's manifests, lockfiles and record.
3. Each `--local <pkg>` is installed from the local registry through the `starci npm install-local` machinery.
   **Build first.** When the sync installs, the new tree is installed and built before anything stops (`core/dev/stage.ts`): a staging
   worktree of the checkout's repository at the new commit, `<parent>/.<checkout>.starci-next`, gets the `npm ci`, the `--local` packages and the
   app's `codegen` and `build:modules`, each under the heavy governor, while the running api and web keep serving the old tree. A failure there is
   `DEV_SYNC_BUILD` with nothing stopped or moved. The staged install is then smoke-checked where it was made (`cli/src/core/dev/smoke.ts`): from the
   root and each workspace, a few declared packages and `next`, `postcss`, `picocolors`, and the dependencies of each down three levels, resolved
   by file the way Node does. A miss is `DEV_SYNC_SMOKE` with nothing stopped or moved. A miss counts only when `package-lock.json` installs that
   package where Node looks for it; a dependency the lockfile itself places nowhere on that chain (npm left a peer cycle's package out of it) is a
   lockfile gap, the same in every `npm ci` of that lockfile, staged or in place: it is said once, with "fix the lockfile on a lane", and never
   reinstalled for. Then the processes stop, the checkout fast-forwards, and the staged outputs (git's ignored
   entries of the staging tree, each folder whole and nothing inside a listed folder: every `node_modules`, every `dist`, generated files such as husky's `.husky/_`) are moved in by rename on the same volume, the workspace
   links npm made into the staging tree (absolute junctions on Windows) are re-pointed at the checkout, the staging tree's manifests and lockfiles
   are copied (each one its install changed and each one the previous overlay had changed), and what they replaced is left aside as
   `<entry>.starci-old`, deleted without blocking only once the stack runs again (a `node_modules` delete takes many minutes on Windows and is no part of the
   downtime); an entry still held then is deleted by the next sync before it stops anything. A move that fails puts every move back (`DEV_SYNC_SWAP`), and the checkout goes back to the commit it was on with
   the previous overlay, so the stopped processes restart on the code and the install that belong together; only when git cannot move it back is
   it marked (`<git dir>/starci-dev-sync-unswapped`) so the next sync installs, builds, migrates and restarts whole. The runner retries a refused
   swap once after 20 s. The swapped install is smoke-checked again; a repairable miss there, though the staged one resolved, replaces it with a clean
   `npm ci` in place (the overlay and the prepare scripts again) before anything restarts, under the mark; when that install fails, the swapped
   install of the new commit, which came with its own pins, is put back and runs. After any failed sync the runner checks every declared process
   and runs `app stack up` for those nothing listens for. So the downtime of a sync is the swap and the restart. The in-place install below is the
   fallback for a copy an interrupted in-place sync left aside.
   Before anything writes `node_modules` (steps 2 and 3), before the checkout moves, the dev stack processes the environment's
   local state records (read through the app's pinned CLI, `starci --json app stack status --env <env>`) are ended with their
   children and seen gone: on Windows a running process that loaded a `.node` file makes `npm ci` die halfway with EPERM. A
   stop that fails, or a record that cannot be read, is `DEV_SYNC_STOP`, and nothing installs or moves. `npm ci` runs with every
   `node_modules` it replaces (the root's and each workspace's) renamed aside first, on the same volume: a folder a process still
   holds refuses the rename at once, one retry follows a short pause, then `DEV_SYNC_BUSY` with nothing deleted. A failed
   install puts every copy back and keeps the previous commit, as a refused swap does: new code never runs on an old install. The
   copies are removed only once it passed, and a copy left aside by a sync that died is moved back by the next sync, which installs again.
   A failed `npm ci` says on the first line of its refusal how it ended and why (`DEPS_INSTALL_FAILED`: the exit code, a kill past
   the install budget of `heavy.timeoutMinutes`, npm's first error line, or that it printed nothing), then the tail of its output and
   the error lines of npm's debug log, secrets redacted; the runner's status keeps that line and its log the whole refusal. Then the tree is prepared as the lane gate and the
   lane gate prepares its own (`core/dependencies/prepare-tree.ts`): the app's `codegen` and `build:modules` (its workspace packages, whose `main`
   is their `dist`), each it declares, whenever the sync installed or a running process reads a changed file. A step that fails is
   `DEV_SYNC_BUILD` with its output; the next sync builds again and restarts both sides though the checkout has not moved. The
   stopped processes restart after the install and the build, with the changed ones, even under `--no-restart`, and alone when the
   install or the build failed (after a failed install, on the previous commit).
4. When the fast-forward brought files under `db/migrations/` (`MIGRATIONS_FOLDER`), the database is migrated before anything restarts
   on that code, by the stack's own migrate step and its receipt: `starci app stack up --env <env> --execute` with the app's pinned
   CLI (idempotent: what runs is kept, and the processes stopped for the install start again on the new code). A migration that
   fails is `DEV_SYNC_MIGRATE` with its output: no process restarts on the new code (only the stopped ones come back), and the next
   sync migrates again and restarts both sides though the checkout has not moved. The same `stack up` runs when the fast-forward brought a
   repo path a service of the environment's compose consumes (`declaredImageInputs` of `core/dev/declared.ts`: a relative bind mount in `volumes` such as
   `statics/` on `storage-init`, or a custom service's `build` folder under `PROJECT-STACKS-11`), which no process restart updates. A path outside `be/` and
   `fe/` that only a compose service reads restarts no api or web; a failed `stack up` is `DEV_SYNC_MIGRATE` too, and the next sync brings the stack up again.
5. The changed side restarts: a change under `be/` restarts the api, under `fe/` the web, anything else a process reads (the root
   manifests, `packages/`, `db/`, the stack declaration, an overlay) both; docs and cache records restart nothing. It runs the app's
   own pinned CLI: `starci app stack restart --env <env> --process <names> --execute`, which **builds** each process from the
   checkout's code and runs the built artifact (the process's `serve` block: `next build` then `next start`, the api build then
   `node dist/...`), never a watcher, while the running copy keeps serving, waits for its health on the loopback and over each tunnel
   hostname that routes its port (each process's `--timeout` counted from its own start, so a build waiting in the heavy-command queue
   is reported as waiting and never fails the restart), and keeps the database, the storage, their volumes and the tunnel up ([stacks.md](stacks.md)
   PROJECT-STACKS-6). A web the tunnel publishes runs behind its edge: a restart starts the new web beside the old one and the edge
   keeps serving the old one until the new web's page and its Grammar CSS answer, then the old one ends; only when the sync stopped the
   processes for an install does the edge answer with a page saying the app is updating (reloading itself) until the new web is whole,
   so the owner never loads a page with no Grammar CSS; and a start first ends any earlier tree of the same command from the checkout, so one api watcher runs per checkout
   ([stacks.md](stacks.md) "The edge of a dev web").
6. It prints the local overlay in effect (or "none"). Without `--execute` it fetches and prints the plan.

Hot reload is opt-in for live coding: `starci app stack up --env dev --execute --watch` (or `stack restart --watch`) runs the
process's own watcher argv.

**The debounced dev sync.** A landing never syncs by itself: `lane gate --land` marks its app's dev checkout as wanting a sync, and one runner per
checkout (`starci dev sync-runner`, started through a relay so that no terminal tab or agent owns it) waits until no landing marked it for
`debounceSeconds` (120 s), stops the checkout's stray dev servers (a process run from inside the checkout that is a dev server or listens on a port
the environment declares, and that its stack does not record: neither a recorded process, one of its children, nor a web's edge; an earlier hand
run, or a copy a moved checkout left, which `stack up` refuses as STACK_LOCAL_SECOND_COPY; nothing else), runs `dev sync
--execute` once to the newest `origin/dev`, brings the stack up (`app stack up --execute`) when a declared process has nothing listening after it,
and syncs again only when a landing marked the checkout during that sync. `npm ci` that dies on a held file (ENOTEMPTY, EPERM, EBUSY: an antivirus
scanning a large file) runs again up to four times, its `node_modules` removed with retries before each try. Its files are in the checkout's git folder, the same for every CLI copy of the machine: `<git common dir>/starci-dev-sync/` holds the mark
(`wanted.json`), the status (`status.json`: `waiting`, `syncing`, `synced`, or `failed` with the refusal's code and message), the runner's lock
(its pid) and its log. `starci dev sync-runner --status --dir <checkout>` prints the status and the pending mark; `--request` marks and starts it
by hand. The runner's lock and the sync's own lock per checkout keep two syncs of a checkout from ever running at once. **The watchdog.** While a sync holds
stack processes stopped, no line said for `devSync.stallMinutes` (20) ends it as `failed` with `DEV_SYNC_STALLED` and the step that stalled; the runner then
brings the stack up as after any failed sync, marks the checkout to sync whole (the unswapped and unmigrated marks) and exits, so the stuck step never runs on beside
the next sync, which `--request` or the next landing starts. A wait outside that window (the heavy queue while the stack still serves) is never judged.

**Warming the cache after a pin move (a design, not built).** A pin or lockfile move that changes a part of the check cache fingerprint
([check-cache.md](check-cache.md) "The fingerprint") leaves the committed records cold, and the next gate pays for the full run (NIVO's: `hfs structure reused 0 checked 12868`,
8m25s). The one data file such a move touched without cause, `canon-pins.yaml`, is now a part of its own and costs nothing. For the moves that do invalidate (an hfs rule change,
a lint package, Jest, TypeScript), the sync-runner could warm the cache once, and lanes.md permits only this shape of it:
1. **Never in the dev checkout.** It is sync-owned, and its overlay (`devSync.local`) installs local dev builds, whose fingerprint is unportable
   (`HFS_CHECK_CACHE_UNPORTABLE`: the run writes no record), so a run there warms nothing and leaves the checkout dirty for the next sync. The run belongs to a lane worktree
   cut from the new `origin/dev`, installed from the committed lockfile (the shared install of `lane gate`), where the fingerprint is the portable one CI judges.
2. **The trigger** is the runner's own sync result: it already knows whether the sync moved the lockfile, a manifest or an `@starci` pin (the `npm ci` decision). Only then
   does it start the warm lane, once per sync, detached (the relay that started the runner), never waiting on it.
3. **The lane** runs `app check --env prod --level full` in its worktree (no `--fresh`); when records changed, `app push` commits them as `chore(cache): warm the check cache for <sha>`
   (the round [check-cache.md](check-cache.md) "The operating procedure" describes) and `lane gate --push --land` lands that one commit on dev under the dev lock like any lane,
   so dev never receives a hand commit. A run that wrote nothing lands nothing and removes its worktree.
4. **It terminates:** the landing marks the checkout for a sync, but a `chore(cache)` commit moves no pin and no lockfile, so that sync starts no warm lane. A lane that is
   already landing waits on the same dev lock; a conflict in the cache folder is resolved by discarding the lane's records and running again, never by merging them (a record is a function of its key).
5. **What is not settled and keeps it unbuilt:** the lanes rules define no unattended lane (who owns its slot, what notifies the coordinator when its full run is red, how it
   yields to a coordinator hotfix or a train that holds the dev lock), a full run takes 8 minutes and 2 of the 16 heavy slots at the moment two apps deploy, and a warm commit lands
   on every sync that moves a pin, so the coordinator's release trains would race it. The owner decides those, by CONTRIB-21, before the sync-runner starts lanes of its own.
Until then the warm commit is made by the lane that needs it (`lane gate --push` runs the `app push` round, above) or by `starci app push` on a branch.

Its settings are this machine's alone, in `.config/settings.yaml` (git-ignored; resolved through `STARCI_LOCAL_ROOT/.config`,
`STARCI_CONFIG_DIR`, or the harness home's `.config/`, [harness/host.md](../harness/host.md#host-settings)), schema `starci/machines`:

```yaml
schema: starci/machines
devSync:
  afterLand: true
  checkout: D:/Repositories/<app>
  env: dev
  debounceSeconds: 120
  local: []
  processes:
    be: [api]
    fe: [web]
```

**One entry per app.** The file is machine-wide but a landing marks only its own repository's dev checkout: `devSync.repos` maps the repository
a lane lands in to its checkout (and optional `afterLand`, `landInto`, `env`, `debounceSeconds`, `processes`; `landInto` names the integration branch
its lanes land into instead of dev, which marks no sync until `starci dev promote` moves dev, [branches.md](branches.md) PROJECT-BRANCH-4). With any entry listed, a repository without one syncs
nothing; with none listed the top-level `checkout` is a one-app machine's. And two syncs of one checkout never run together: `dev sync --execute` takes
a lock per checkout (temp folder, by path) and a second one waits for the first (`DEV_SYNC_BUSY` after 30 minutes; a dead holder is reclaimed).

```yaml
schema: starci/machines
devSync:
  afterLand: true
  repos:
    D:/Repositories/nivoos-lite:
      checkout: D:/Repositories/nivoos-lite
    D:/Repositories/starci-next-app:
      checkout: D:/starci-lanes/_next/devstack
```

`devSync.local` is this machine's standing overlay and the default way dev runs harness builds: the builds that dev keeps running from the
local registry (e.g. `["grammar@X.Y.Z-dev.N", "eslint-grammar-core@X.Y.Z-dev.N"]`). Every sync installs it, the debounced runner's and a
plain `starci dev sync` alike, until the setting is emptied, so dev runs the newest harness without waiting for npm. An app without
`deps.devAllowsLocalRegistry` keeps its committed pins on npm (its push gate refuses `DEPS_LOCAL_REGISTRY_COMMITTED`); with it, `dev` and lane
branches carry the local pins too. `--local` on the verb overrides it for one sync.

A harness landing that changed a published package runs `starci npm publish-dev --execute` in the lane's worktree (the changed packages and every
package that pins one of them, as `X.Y.Z-dev.N`, their publish copies pinning each other exactly), sets `local` to exactly those versions and marks
every app checkout of `devSync.repos` for its sync ([branches.md](branches.md) PROJECT-BRANCH-3).

`afterLand` (default `true` in a `repos` entry, `false` at the top level) lets a landing mark `checkout` (default: the repository's main checkout);
landings inside `debounceSeconds` of each other give one sync after the last. `local` keeps those packages on the local registry across syncs;
empty restores the registry versions. `processes` names the stack processes of each side; a sync restarts the processes the app declares
(`environments.<env>/<stack>.local.processes` of its application-stacks.yaml, each by the side its `cwd` is under, `core/dev/declared.ts`) whenever the
setting names one the app does not declare, so the default `api`/`web` never reaches an app whose processes are `core`, `app`, `landing`. A sync
that is refused or fails is written to the runner's status with its reason, and the next landing (or `--request`) tries again.

### Batch landing

Batch landing is a merge queue over the lanes that passed their own gate: `starci lane batch --push --land [--dir <lanes>] [--lanes a,b,c]`
(`cli/src/core/lane/batch.ts`, owner 2026-12-18). It is **off unless this machine's settings turn it on**, in `devSync.laneBatch` of
`.config/settings.yaml` (never pushed); a missing key is off, and the verb then refuses `LANE_BATCH_OFF` naming the setting:

```yaml
devSync:
  laneBatch:
    enabled: false        # true turns `starci lane batch` on; `lane gate --push --land` never reads it and is unchanged either way
    maxLanes: 10          # the most ready lanes one batch takes, oldest first
    maxParallelGates: 2   # the most gates of one batch at once while it halves a red batch
```

The key sits under `devSync`, whose reader keeps keys it does not know, so a CLI older than the verb (an app's pinned `starci-harness`, an older
`_cli-<sha>` build) still reads the file; an older CLI that rewrites the file (`starci npm publish-dev` setting `local`) drops the key, which then reads as off.

1. **Collect.** The repository's worktrees in the lanes folder (not a `_` folder) whose branch origin holds at HEAD (`lane gate --push` pushes it only
   after a green gate), with no uncommitted tracked change and not landed yet; `--lanes` narrows them; at most `maxLanes`. With `--ungated` origin
   need not hold the HEAD: every committed lane with no uncommitted tracked change, not landed and ahead of the land branch is taken, pushed or not
   (`--lanes` and `maxLanes` still apply). Without it a lane skipped only for want of its own gate is listed with "lane batch --ungated takes it".
2. **Integrate.** A branch `<prefix>batch-<n>` from `origin/<land branch>` (dev, or `landInto`, the target of `lane into`) in its own worktree
   `<lanes>/_<branch>`; each lane merged with `git merge --no-ff`, one merge commit per lane with its `Landed-lane` trailer, so each lane reverts alone
   (`git revert -m 1 <merge>`). A lane that does not merge is left out and reported.
3. **Bump once.** Each published package (`cli`, `packages/<name>`) the batch changes gets ONE version step above the land branch's version (a
   prerelease's next number, else the next patch), whatever the lanes raised it to. In the same commit every exact pin of it is raised by the one pin
   raise (`cli/src/core/lane/raise-pins.ts`): its rows of `contexts/stack/pins.yaml` and of each `canon-pins.yaml` (hfs bundles one) take that version
   and `range` `~<version>`; a manifest that pins it exactly and installs it from its folder (a local devDependency: gallery pins the Grammar), or whose
   pin a lane raised, takes it too, while a pin installed from npm (the CLI's `@starci/hfs`) waits for npm; and a published package whose pin or pin data
   moved steps once itself, its own pins following, until nothing more moves. The lanes' changelog sections, merged by the union merge of
   `.gitattributes`, fold into one section of that version. A lane gate has no version logic of its own (two lanes' identical bumps merge and share the
   version, different ones conflict for the lane to resolve); the batch keeps that at its landing.
4. **Gate once.** `starci lane gate <batch> [--push]` runs on the batch branch: the same gate at the same level a lane runs. Green lands the batch as it
   is, a fast-forward of the land branch under the dev lock, then the dev publish, dev sync, CI watch and each lane's status and worktree cleanup.
   **Dev moved while it gated.** A gate takes about half an hour, and other landings move dev meanwhile. Whether it moved is judged by ancestry (the
   newest `origin/<land branch>` is not in the batch's history), never by a remote ref read after the gate, which any fetch on the machine moves. The
   group is then rebuilt on the newest dev in its own worktree: the lanes merged again (one merge commit each with its `Landed-lane` trailer), the
   version step recomputed against that dev (a version dev took meanwhile is never reused: dev at 1.0.1 makes the batch 1.0.2) and the generated
   contexts files regenerated. Then it gets the fast re-check of a lane landing (`recheckMoved` in `cli/src/core/lane/land-direct.ts`, the same
   function `lane gate --land` runs, never the whole gate again), and is pushed. A push refused because dev moved again repeats this,
   `LAND_PUSH_TRIES` (3) pushes at most. A lane that no longer merges with the newest dev is dropped from that landing alone: its merge is aborted,
   it is reported `conflict` with `LANE_LAND_CONFLICT`, the files git stopped on and that the gate was green, and the rest of the group is rebuilt
   without it the same way (each lane merged with its trailer, the version step recomputed once by the pin raise over the lanes that stay, the
   contexts regenerated), re-checked by `recheckMoved` and pushed. Only when every lane conflicts does nothing land: the group is reported
   `not-landed` with `LANE_LAND_CONFLICT` naming each lane and its files, never dropped in silence. A dropped lane stays pushed for the next batch
   once it has merged dev and passed `lane gate --push` again. Red splits the batch in halves, each on its own branch and gate, at most
   `maxParallelGates` at once, until each red is one lane: those are reported and not landed, the rest land. A parent red only together (both halves
   green) lands its first half and holds the second for the next batch; a gate with no verdict blames no lane. No check is dropped to make a batch pass.
5. **Clean as it goes.** Each group's worktree is removed as soon as nothing needs it, never all at the end: a red or unjudged group right after its
   gate (its halves are merged and gated in worktrees of their own), a green group the search holds once the search ends, a green group once it has
   landed (or did not land, or was only gated). So a red batch that halves holds a full checkout only for each group still to gate or land, not one per
   group of the search; the branches stay. A removal that fails, or any worktree an error leaves, is removed by the batch's final sweep.

**Ungated.** `starci lane batch --ungated --push --land` skips each lane's own gate (about 25 minutes and 3 machine slots per lane) and lets the
batch gate be the only one: for a well-checked wave, where a red lane is rare. Integrate merges each lane's local HEAD, never `origin/<lane>`, so an
unpushed lane needs no push first, and nothing after Collect changes: one batch gate at the full level, the halving of a red batch, the one version
step of `raisePins`, the rebuild and `recheckMoved` of a moved dev, the dropping of a lane that conflicts. A lane red alone after the halving is
reported and not landed with the failing group's findings; its branch is untouched and its worker fixes it. A landed lane is marked as a gated one is
(its `_land-status` entry, the CI watch, the worktree cleanup); no step after the landing reads `origin/<lane>`, so the lane branch is not pushed.
The invariant holds with or without the flag: **a landed lane has been inside a green gate**, the batch's own (or, when dev moved, its rebuilt tree's
`recheckMoved`); `--ungated` drops only the lane's earlier gate alone, never the batch's.

**The harness's own dev and main.** The harness repository has the same two lines ([branches.md](branches.md) PROJECT-BRANCH-3; owner:
"bản thân .claude cũng tách thành dev main được không? dev code xong merge nhanh để xài local"). Harness lanes land on its `dev` with
`lane gate --push --land` under the harness profile (the FAST gate `starci check --level dev`: builds, typechecks, publish checks and the
`npm test` of each affected package, as CI's package jobs, never the CLI's suite; then the squashed commit with `git push`), and each landing that changed a published package goes to the local registry as the dev line and
into the apps' dev checkouts by their debounced syncs. npm sees only the
train, which runs by itself after every green `ci` of `dev` (promote.yml): the dev tip passes `starci check --release`, `main` moves to it through
`release push`'s judgements, publish.yml publishes the plain versions, and its back-merge job brings `main` (the release record, the cli-follow commit)
back into `dev`. CI runs the FAST level on `dev` and the FULL level on
`main`. The harness checkout's branch (`D:/.claude`, on `dev` today) is the owner's choice.

**Prod** is slow and careful, in this order: harness fixes go to npm (the harness's own release), then the app code is pushed
with its full checks, the docker images are built, `app check --env prod`, staging, the tag, CI, prod (the sections below).
`starci release cut --from <sha>` cuts the release from that fixed sha in a temporary worktree of its own, removed after the cut,
so the release never checks out, moves or dirties the dev checkout; without `--from` it cuts the clean checkout's HEAD.

## Triggers and what runs

Every push to an app's `main` already carries a release tag: the canon pre-push hook lets `main` and `v*` through only
for a commit on `dev` that is the checked-out HEAD, with its annotated tag, judged as `main` by the full gate
([branches.md](branches.md) PROJECT-BRANCH-1), and `release push` sends both in one atomic push. So "on push" means
on the release tag; the tag run is the release run, and the pipeline keys every decision on the commit sha.

| event | checks | images | deploy |
|---|---|---|---|
| `pull_request` to `main` (Dependabot, an owner branch) | diff-only against the merge-base cache | built, not pushed (proves the Dockerfiles) | never |
| push of `main` whose sha a `v*` tag points at | skipped: the `plan` job sees the tag and defers to the tag run | none | none |
| push of `main` with no tag (only when the hook was bypassed) | the plan refuses a commit that is not on `origin/dev` (PROJECT-BRANCH-1); then diff-only against the first parent, the full gate | none | none |
| push of a branch with a branch profile (`dev`, [lint.md](lint.md) PROJECT-LINT-2) | the checks under the profile: a reported lint lists its findings and fails only on `LINT_RATCHET_RAISED`; a reported Sonar analysis and Codecov upload run, and no quality gate judges them | none | none |
| push of `release/candidate-<version>` (apps with `release.requireCi: true`) | the release checks, diff-only against the cache at its merge-base with `main` | built and pushed under `sha-<sha>` | none; the candidate verdict is reused by the tag run |
| push of tag `v<version>` | the release checks, diff-only against the cache at its merge-base with `main` (check-cache.md "Trust"), or reused from a green candidate run of the same sha | built once, pushed with SBOM and provenance | every unit with `deploy.auto: true`, in declared order, after every required job is green; a unit pending its cutover is neither preflighted nor deployed, and the run names it ([stacks.md](stacks.md) PROJECT-STACKS-20) |
| push of tag `v<version>` whose annotation carries `Starci-Urgent:` | the release checks: this run is the back-fill | built and pushed | skipped when the unit's accepted release already has this sha (the urgent deploy did it); otherwise as a normal tag |
| schedule (nightly, `main`) and `workflow_dispatch` of `cache-verify.yml` on any branch | one job per family, each `app check --fresh --gate <family>`: the family recomputed, red when the committed records differ; red makes the release check (`app check --release`) run fresh instead of reusing the cache, a green run for the release's sha clears it | none | none |
| `workflow_dispatch` of `stack-deploy.yml` | none; it requires a tag whose CI run is green (or an urgent annotation) | reused by digest from that run | `deploy`, `redeploy` or `rollback` of one unit (inputs `environment`: dev, staging or prod, and `stack`) |

`pull_request` is a new trigger for app workflows (R251 admits only tags, candidate branches, `main` and the
branches with a branch profile for `ci.yml`, and dispatch); a pull request targets `main` alone, so it always runs the full gate. It runs with read-only permissions, no environment and no secret; a fork's or Dependabot's run
gets none anyway. `pull_request_target`, `workflow_run` and path filters stay refused, and so does every schedule but the nightly `cache-verify.yml`.

**Integration and e2e run on request only, and are no part of CI (R12, CI standard item `no-world-layers`).** The integration,
e2e and contract specs need the test world, so they run only when a person asks for them, on a local machine: by hand
(`npm run test:integration`, `npm run test:e2e`, `npm run test:contract`). Nothing starts them on its own: no workflow, no
husky hook, no coverage run, no default row of the release gate and no agent or lane (an agent proves its change by the
typecheck and the gates its contract declares, and runs a world suite only when its task or the owner names it). No job or
step of any workflow runs them, under any trigger, a manual dispatch included, and `starci app check` runs none of them: its `test` family is the unit specs. The boot proof CI keeps is the wiring gate (`app check --gate wiring`,
R272), never the e2e suite. An app tracks no `.github/workflows/e2e.yml`: slot `app.ci-e2e` is forbidden, so a tracked
one is deleted. `HFS_E2E_IN_AUTOMATIC_GATE` refuses a hook, a coverage run or a workflow that runs one, and R301
`CI_STANDARD` refuses a `run` step that does (jest `--selectProjects integration|e2e|contract`, a `*.integration-spec` or
`*.e2e-spec` path, `test:e2e`, `test:integration`, `test:contract` or an `e2e` npm script).
When a person asks for one, it runs on the world slots `.starcistacks/application-stacks.yaml` declares (`tests.<kind>.workers`, one file at a time when absent), exclusive
specs alone, and skips a file whose inputs are unchanged since its last green run (`starci test integration|e2e`, `--full` ignores the cache;
[code/be/test.md](../code/be/test.md) BE-TEST-17): the records are committed under `.starcistacks/cache/test/` and are no part of any gate.

**One sha is judged once.** The first job, `plan`, reads the event and the refs and decides: `full` (the release checks of a
candidate or tag, Sonar included, still diff-only against the trusted cache), `diff` (with its trusted base, per check-cache.md "Trust"), `defer` (main push of a tagged sha) or `reuse` (a successful `ci.yml` run of
the same sha on its candidate branch, found through the API, whose run id becomes the evidence). Its outputs drive every
other job's `if:`; a skipped check job never means a green one, because the deploy gate below reads the evidence, not
the job graph.

**Concurrency.** A newer commit cancels the run it supersedes (many changes are gathered into one commit, and a newer push cancels the older run). The run is grouped `ci-${{ github.ref }}` with
`cancel-in-progress: ${{ !startsWith(github.ref, 'refs/tags/') }}`: a pull request, main, dev, every profile branch and a
release candidate cancel their older run; `cache-verify.yml` does the same. The one exception is a run that deploys or
publishes, because a half-done deploy or publish is worse than a stale run: a release tag run carries the deploy jobs and
GitHub cancels a whole run (a job's own group cannot shield it from the workflow's), so a tag run is never cancelled; a tag
takes no new commit, so no newer run supersedes it anyway. `stack-deploy.yml`,
`desktop-release.yml` and the harness's `publish.yml` keep `cancel-in-progress: false`. `images.yml` has no trigger of its
own and is cancelled with the `ci.yml` run that calls it. Each deploy job has its own group `deploy-<app>-<env>-<stack>`,
`cancel-in-progress: false`: at most one deploy runs per unit, and a newer waiting release replaces an older
waiting one, which is the behaviour a deploy wants (the latest green release wins; [concurrency]). The Actions group
does not cover the owner's urgent deploy from his machine, so the deploy verb also takes a lock on the manager (below).

## The runner

Managed jobs restore the npm download archive only on GitHub-hosted runners. Self-hosted jobs use npm's on-disk cache.
A clean runner downloads missing packages during the install. The workspace and build caches keep their own keys.
The decision follows the actual runner so pull requests retain the hosted cache.

On a self-hosted runner whose system libraries cannot run the coverage uploader, set `ci.runner.containerizedCoverage: true`.
The coverage job uses the same digest-pinned Node image as the optional frontend compiler. The test shards still run on the
declared runners. Coverage merges their repository-relative paths inside the job container, checks the result, and uploads it
with the existing job-scoped identity. The choice is independent of `containerizedFrontend`.

Where the jobs of the managed workflows (`ci.yml`, `images.yml`, `stack-deploy.yml`, `cache-verify.yml`) run is one declaration, `ci.runner` of
`.starcistacks/application-stacks.yaml`, and the managed templates render every `runs-on` from it (`@starci/hfs` `sync/ci-runner.mts`). The workflows
themselves are the same text whatever it says.

```yaml
ci:
  runner: {use: variable, labels: [starci]}
```

| `use` | every `runs-on` | to switch |
|---|---|---|
| `github` (default, also when `ci.runner` is absent) | `ubuntu-latest`, the GitHub-hosted image | |
| `self-hosted` | `[self-hosted, linux, x64, <labels>]`, the app's own runner, always | a change of the declaration, synced and released |
| `variable` | an expression: the same labels when the repository variable `STARCI_CI_RUNNER` is `self-hosted` as the run starts, else `ubuntu-latest` | `gh variable set STARCI_CI_RUNNER --repo <owner>/<repo> --body self-hosted`; back with `--body github` |

- **`variable` is the switch for an app whose included minutes may run out.** It is declared once; from then on the owner moves the next run to the
  app's own runner, and back, with one command and no commit. A run already queued for a hosted runner is cancelled and started again after the
  switch. `STARCI_CI_RUNNER` is a variable the managed workflows read themselves, so the app declares it nowhere (R298 admits it as it admits
  `STARCI_DEPLOY_PAUSED`).
- **`labels`** (default `[starci]`) are the custom labels the runner is registered with. A job asks `self-hosted`, `linux` and `x64` beside them and
  a runner takes it only when it has every one, so a job never lands on a runner registered for something else or on another system.
- **A pull request never runs on the app's own runner.** In `ci.yml` and the `images.yml` it calls, the own runner takes a job only when the event is
  not `pull_request`; a pull request (a fork's, the dependency bot's) keeps the hosted image under every `use`, with no secret and a read-only token
  as before. Its code therefore never executes on a machine the owner keeps, and while the hosted minutes are out a pull request's run waits for
  them. `stack-deploy.yml` and `cache-verify.yml` have no pull request trigger and render the labels plainly.
- **A public repository stays on GitHub-hosted runners.** When the declaration says `ci.github.visibility: public`, the render is `ubuntu-latest`
  whatever `ci.runner` says. Known gap: the render reads the declared visibility, never GitHub's; an app that leaves it out and declares its own
  runner is held by review to be private.
- **`desktop-release.yml` is not the runner's.** It builds on each system's hosted image (its matrix) and keeps them.

**What the app's own runner must have.** The hosted image brings these; the owner's machine provides them:

- Linux on x64, with `bash`, `git`, `curl`, `tar`, `sha256sum`, `jq`, an `ssh` client and the GitHub CLI `gh` on the runner's PATH;
- a Docker with the buildx plugin that the runner's user reaches (the image jobs build, and the build jobs call `docker`): a rootless Docker of that user alone, never the host's `docker` group (below);
- outbound HTTPS to github.com, ghcr.io, the npm registry and the release downloads of the pinned tools (Node comes from `actions/setup-node`,
  SOPS and age from their pinned steps), and ssh to each environment's manager for a deploy;
- disk for the checkout, `node_modules`, the jest and build caches and the BuildKit layers, and memory for the lint job's heap (`heap.minMiB` of
  the CI standard);
- one runner process per job that runs at once: `ci.yml` fans out (the lint sides, the test shards, the images), and one process takes one job at a
  time, so a single process runs them in turn. Several processes on the host, each registered in a folder of its own, run them side by side.

**What changes on a machine the owner keeps.** A hosted runner is discarded after each job; the owner's is not. The runner's user is a dedicated
account with nothing else in its home: the deploy step writes a token rewrite into that user's global git config and removes it on exit, the
transport and the remote builder write under its `~/.ssh`, and `docker login` holds the job's registry token until the job's post step logs out.
Membership of the host's `docker` group is root on that host, so **an own runner is never in the host's `docker` group**: its jobs reach a rootless
Docker of the runner's user alone. In that mode, and only in it, a runner may share a server with an environment's stack, its user's processes
capped in a slice of their own beside the apps. Deploy jobs read the environment's `SOPS_AGE_KEY` there, as they do on a hosted runner, and reach
the environment's manager over ssh as its deploy user.

**The runners live on a managed server**, as the service `ci.gh-runners` of the role `ci`, deployed and kept by the harness
([harness/managed-vps.md](../harness/managed-vps.md) "GitHub Actions runners": the rootless Docker, the slice caps, the disk image, the pinned
release, the token on stdin, the refusals). Registering them changes the repository's settings and needs repository admin, so it is the owner's
step, on the harness host where `gh` is signed in:

1. Once per server: `starci vps bootstrap <name> --execute` (Docker's repository and pin) and `starci vps set <name> --roles +ci`.
2. `starci vps set <name> --setting ci.gh-runners.repos=<owner>/<repo>` (and `ci.gh-runners.count=<n>`, `ci.gh-runners.labels=<labels>` when the
   defaults, 6 runners and `[starci]`, do not fit), then `starci host up --host <name> --execute`: it registers `<name>-1` .. `<name>-<n>` with a
   registration token read at that moment and handed over ssh on stdin, never printed or stored, and starts each as a user unit.
3. `starci host doctor --host <name>`: GitHub lists every runner online with `self-hosted`, `linux`, `x64` and the labels.
4. Switch (`use: variable`): `gh variable set STARCI_CI_RUNNER --repo <owner>/<repo> --body self-hosted`; back with `--body github`. A job that asks
   the own runner while none is online waits in the queue: start the runner, or switch back and start the run again.

`count=0` and `host up` retire the runners (each removed from GitHub with a remove token, its folder deleted); a repository taken out of `repos`
is retired the same way.

**The fallback: a runner on the owner's workstation.** A Windows workstation runs a runner inside a WSL2 Linux distribution with Docker reachable
there (a runner installed on Windows itself lacks the `linux` label and takes no job). It is offline whenever the distribution sleeps, so it stands in
only while no server runs `ci.gh-runners`; it is registered by hand, as the runner's own user and in a folder of its own: the release and sha256 of
the repository's Settings > Actions > Runners > "New self-hosted runner" page for Linux x64, checked before unpacking; `./config.sh --unattended
--url https://github.com/<owner>/<repo> --labels <labels> --name <host>-1` with the registration token piped from `gh api -X POST
repos/<owner>/<repo>/actions/runners/registration-token --jq .token` and never printed; `./run.sh` when the distribution has no systemd; Node 22 on
PATH. To remove it: `./config.sh remove` with a remove token read the same way.

## The pipeline graph

```text
plan ──► fast ─┐
     ├─► lint (be, fe) ─┐
     ├─► test (shards) ─► coverage ─┐
     ├─► build ─────────────────────┼─► sonar ─┐
     ├─► images (matrix, push) ─────┘          ├─► verdict ─► deploy <env 1> ─► deploy <env 2> ...
     └───────────────────────────────────────────┘
```

**Checks.** The jobs stay the CI standard's shape (`fast`, `lint`, `test`, `coverage`, `build`, `sonar`; ci-standard.yaml
`jobs`). Every run judges `app check` (the `lint` job: `--gate lint` per side) against the trusted base cache, never with
a cold run, and the test shards run only the specs whose closure changed; under the `plan` job's `full` mode (the release
checks; which check families then run in full and which diff-only is [check-cache.md](check-cache.md#when-a-run-is-full)'s)
the units are sharded (`--gate test --shard <i>/<n>`) and the coverage job judges the merged report with `--coverage-from`. Sonar and the
Codecov upload run on every `full` run, so a release is analysed before it ships rather than only on tags after the fact,
and the quality gate's verdict, never the scanner's exit, is the job's result (PROJECT-STACKS-8). In the verdicts,
`app check` is green only with zero error findings; typecheck, build,
tests, coverage and the Sonar gate are binary.

**Root packages are built before they are read.** An app's root workspace packages (`packages/*`) are imported by their package name, which resolves into their `dist`. Every job that reads their
types or compiles code importing them builds them first with the app's managed `build:modules` script (`npm run
build:modules`): the `fast` job before its boot proof, every side of the `lint` matrix in its "build the lint inputs"
step, a multi-front-end build, the `sonar` job before its scan and the nightly `cache-verify`;
the managed `typecheck`, `lint`, `test`, `build:be` and `build:fe` scripts already run it first. A check that finds a
package unbuilt reads each import as nothing: the boot proof cannot compile the modules (`BE_APP_BOOT_PROOF_MISSING`), the
typed lint reads them as `any` (`no-unsafe-*`), and both disagree with the cache records made with the packages built
(`HFS_CHECK_CACHE_FORGED`). The managed ci.yml builds the root packages before it checks; an
app without root packages renders no such step.

**Images.** One job per declared image (`deploy.images` of every environment, merged by app), in parallel with the
checks, so the deploy waits for `max(checks, images)` instead of their sum. Each builds with `docker/setup-buildx-action`
and a bash `docker buildx build` (see "Image concurrency and transient failures" below) and pushes to the declared registry (`services.registry`, GHCR by default, logged in
with the job's `GITHUB_TOKEN` and `packages: write`):

- tags `sha-<40 hex>` always, `v<version>` on a tag run; no mutable environment tag is ever deployed or written (the
  release record holds the digests, and a moving `production` tag would be a second, unverified source of truth);
- `sbom: true` and `provenance: mode=max`, pushed as the image's attestations, so the deployed digest is the attested one
  and `images.yml`'s OCI tarballs go away; build arguments are public values only (secret build inputs are BuildKit
  `secrets:` mounts and never reach the provenance);
- platforms from `deploy.platforms` (default `[linux/amd64]`, the VPS's architecture); a multi-architecture build (QEMU
  or a native arm runner) only when an environment declares a node of another architecture; the release record keeps
  the index digest and each platform's;
- cache `type=gha,scope=<image>,mode=max` per image ([buildx gha]), and `type=registry,ref=<repo>:buildcache,mode=max` when
  the manifest says `ci.imageCache: registry` (several large Next.js images can exceed the repository's Actions cache);
- the builder is the hosted runner's own, unless the manifest says `ci.imageBuilder: remote`: then each image job first tries the
  rootless BuildKit of a managed VPS over ssh with the repository secrets `starci vps build-key add` sets, and builds on the runner
  when they are absent or it does not answer within 60 s ([harness/managed-vps.md](../harness/managed-vps.md#remote-buildkit));
  `ci.imageBuilder: buildkit-host` (an app on its own runner, `ci.runner` self-hosted or variable; owner 2026-12-11) builds through the BuildKit
  daemon the runner names in its environment variable `BUILDKIT_HOST` (`docker buildx create --driver remote`), with no fallback: a runner
  without it fails the job by name; on the hosted image the runner's own builder stays;
- at most `ci.imageMaxParallel` image jobs run at once (default 4, see below);
- the job's outputs are `<service>=<repo>@sha256:<digest>` per image, the only form the deploy accepts.

**Image concurrency and transient failures** (owner 2026-12-13; NIVO v0.0.29 ran its 13 image jobs at once against the remote BuildKit on sv-hk-1: three failed at connection
setup, `context deadline exceeded`, `error reading server preface: EOF`, `failed to list workers`, one at `npm ci` with `ECONNRESET`, on an idle machine).

- *The cap.* `ci.imageMaxParallel` in `.starcistacks/application-stacks.yaml`, beside `ci.imageBuilder` and `ci.imageCache`: a positive integer, default **4**, rendered as
  `strategy.max-parallel` of the `image` and `image-sealed` matrices of `images.yml`; `fail-fast` stays `false`, so one failed image cancels no other. The schema refuses `0`, a negative
  number, a fraction and a non-number. The other matrices open no builder connection (`image-verify` is one job on the runner's builder; the chart job pushes charts), so they carry no cap.
- *The retry.* The image jobs retry only a **transient** failure, generated bash and no third-party action: the `npm ci` (the job also sets `npm_config_fetch_retries=5`,
  `npm_config_fetch_retry_mintimeout=20000`, `npm_config_fetch_retry_maxtimeout=120000`), the source key, the registry lookups and `imagetools create` calls (reuse, the other names,
  the release retag, the collect job) and the build. A failed attempt's output goes to a log (`tee`, so the job log shows it as before); if the last 200 lines match one of the patterns below the step prints
  `::warning::<what>: attempt N of 3 failed on a transient failure (<pattern>), waiting S s before attempt N+1`, waits 30 s, then 60 s, and runs again, at most **two extra
  attempts**. The loop is bounded and literal (`for delay in 0 30 60`), never `while true` with a sleep, which `HFS_DEPLOY_SCHEDULER` refuses in a deployment source; `stack-workflows-rules.spec.mts` runs every hfs rule over the rendered workflows. Anything else (a compile or type error, a failing test, a Dockerfile error, a missing tag) fails the step at the first attempt. The step keeps `set -euo pipefail` and its outputs.
- *The list.* One constant, `TRANSIENT_FAILURE_PATTERNS` in `packages/hfs/sync/stack-images.mts` (extended regular expressions for `grep -E`):
  network `ECONNRESET`, `ETIMEDOUT`, `EAI_AGAIN`, `socket hang up`, `Connection reset by peer`, `Connection timed out`; the builder connection
  `context deadline exceeded`, `error reading server preface`, `failed to list workers`, `ssh: connect to host`, `kex_exchange_identification`, `Connection refused`, `Connection closed by`;
  the registry `HTTP status: 50[234]`, `50[234] (Bad Gateway|Service Unavailable|Gateway Time-?out)`, `toomanyrequests`, `429 Too Many Requests`. A new transient message is added to that constant and to this list (a spec checks both).
- *Why the build is bash.* A `uses:` step cannot be looped and its output cannot be read, so a retry that retried only transient failures could not be written around `docker/build-push-action`. The build is
  `docker buildx build` with every input of the action as a flag (`--file`, `--build-arg`, `--platform`, `--tag`, `--label`, `--sbom=true`, `--provenance=mode=max`, `--cache-from/--cache-to`, `--push`). R269
  (SBOM and provenance) already reads that form, and `HFS_RELEASE_TAG_MISMATCH` (release-provenance) now judges its `--tag` flags like the action's `tags`: a commit name or the key step's `in_tag`, never a release name. With
  `ci.imageCache: gha` a bash build has no cache token, so the job first runs the pinned `crazy-max/ghaction-github-runtime`, which exports the job's runtime to the later steps; a registry cache (also every remote build) needs none.

**Image source keys: nothing unchanged is built again** (owner 2026-12-13, master plan `_handoff/2026-12-13-master-plan-build-cache.md`).
An image is a function of what its Dockerfile reads, so the images job names each build by that content and builds a content only once:

- *The key.* `starci app artifact key --kind image --name <image> --file <Dockerfile> --build-args-file <file> --part platforms=<list> --part builder=<kind>`
  prints one sha256 (`@starci/hfs` `cache/artifact-key.mts` `artifactKey`, one function for every kind of artifact; `--kind chart --path <folder>` keys a chart the same way).
  It is made of the git blob id of every input, so a Windows checkout and a Linux runner agree whatever the line endings: the Dockerfile, every file a
  `COPY`, `ADD` or `RUN --mount=type=bind` reads from the build context (derived from the Dockerfile, globs and folders expanded over the tracked files, `.dockerignore`
  respected, `COPY --from` left out; never a hand list; a lockfile is an input exactly when one of those reads it, since a context file reaches a build no other way, so
  an image that installs nothing from the app is not rebuilt by a pin; the root `package.json` and its npm lockfile are keyed without the release number, below),
  the `.dockerignore`, the digest of every
  `FROM` (a base that is not `name@sha256:<digest>` is refused `ARTIFACT_KEY_BASE_UNPINNED`; an `ADD` of a URL is refused `ARTIFACT_KEY_REMOTE_ADD`; the verb exits 1 and
  the workflow then builds without a key and says so), the build arguments (their hash, never their values), the platforms and the builder kind. `--json` adds the file count and
  the folders the Dockerfile reads, so a key that moves too often is traced to the `COPY` behind it: an image that copies `fe` whole is keyed by all of `fe`.
- *The release number is no input.* A release cut raises `version` in the root `package.json` and its lockfile (`version`, `packages[""].version`) and nothing
  else an image reads, so those two files are keyed by their JSON without it (`versionlessId` of `cache/image-inputs.mts`); every other change of them (a script,
  a dependency, a pin) still moves the key. A release that changes only charts, values, sealed secrets or documents therefore builds nothing: every image is
  reused by digest under the new release name. The cost: an image no longer carries its own release number in the root manifest, so an app that shows its
  version (a metrics label, a `/version` route) takes it from the deploy (an env value its chart sets from the release), never from the root `package.json`
  baked into the image. Known gap: no check refuses an image that reads the root manifest's `version`; review holds it.
- *The inputs.* A tight COPY list keeps the key still across commits that touch nothing the image reads, and R461 (`HFS_IMAGE_INPUT_MISSING`, `starci app check`,
  `packages/hfs/runtime/scripts/hfs/rules/image-inputs.mts`) proves that it still holds what the build reads, so a file left out is a finding, never a failed build or a broken
  container. It reads every tracked Dockerfile with the COPY set the key reads (`contextReads`, the same derivation) and derives what the build needs from the repository: the
  install's manifests, all the files of each workspace the image builds (its sources copied, a turbo filter, an import by package name) and of the workspaces those depend on,
  turbo.json, the files the npm scripts, `tsc -p` and `node` of its RUN lines read, each relative or tsconfig `paths` import of a copied source, each relative `extends` of a
  copied tsconfig, and hfs.json and statics/brand (R187) when it builds a workspace. Each finding names the Dockerfile, the input and why the build reads it. A file the
  `.dockerignore` leaves out of a folder or an import counts as one the image never reads (tests, an excluded entry's fixtures), and tests are not followed. An image that
  copies sources only to delete them (a manifests stage that copies `fe` whole) is taken to build them: copy the manifests one line each instead, which the key wants anyway.
- *The lookup.* A run that pushes (a candidate or a release tag run, never a pull request or a manual run) first asks the registry for `<repo>:in-<key>`
  (`docker buildx imagetools inspect`). **Hit**: no build; `imagetools create` tags `sha-<sha>` onto that digest and the job is done in seconds. **Miss** (or no key, or
  `force_rebuild`): build, then push `sha-<sha>`, the tag `in-<key>` and the label `org.starci.source-key=<key>`, so the provenance of an image says what content it is.
  Each image logs one line, in its job and the run summary: `<repo>: reused <digest> (fingerprint match: source <key>), not rebuilt`, `<repo>: rebuilt (no build of the
  source <key> yet)`, or, when no lookup ran, `<repo>: rebuilt (no fingerprint lookup: ...)`.
  The collect job reads `sha-<sha>` as before. A registry that mirrors to ghcr.io hits only when both hold the tag.
- *The release.* The candidate run built the images; the release tag run of the same commit finds every `in-<key>` and only retags `v<version>` (the images whose
  build values are sealed build once, on the first release run, and are reused by the next release of the same content). Nothing rebuilds a digest the candidate run made.
- *One build for several names.* Published names of one Dockerfile whose declared build values are the same (or that have none) are one matrix entry that builds once and tags
  `sha-<sha>` and `in-<key>` in every repository (`aliases`). Names whose build values differ (nivoos `admin` and `admin-control`: `NEXT_PUBLIC_ADMIN_MODE`) are two images, as their keys differ.
- *force_rebuild.* A manual run of `ci.yml` on a `release/candidate-*` ref with `force_rebuild` builds and pushes every image again, ignoring every `in-<key>`, and runs no check.
- *Safety.* Only the images workflow pushes an `in-<key>` tag (`HFS_RELEASE_TAG_MISMATCH` admits it as a source name, never a release name), and it runs only on push events of
  the app's own branches and tags, with the registry's push login; a pull request has none. The list of inputs is derived from the Dockerfile, a base must be pinned by digest
  (the docker rules), and the nightly `cache-verify.yml` job `image-verify` picks one deployed image at random, builds its source again with `--no-cache --pull` and compares it with the
  build the registry holds under its key (the file paths of the two root filesystems and the layer count; a build is not repeatable bit for bit); a difference means the key misses an input
  (an unlisted file, a base that moved, a step that reads the network) and fails that job, which is not part of the check cache's verdict. A key that a base or a lockfile changes is
  a new key: a rebuild is the cost of a change, never of a run.
- *Charts.* The chart job of a release tag run keeps its shape: the chart version is the release version (the deploy ships the chart from the repository; the registry copy is for
  customers), so a release always publishes a new chart version. The key of a chart exists (`--kind chart`) but the job does not use it: what a key could skip is `helm dependency build` and
  `helm package`, a few seconds inside a job whose time is the runner start, the checkout and the push, so no skip is worth a second registry call.

**One image per sha, configured at runtime.** The digest a release record names is the same in `staging/<stack>` and `prod/<stack>`; only the
unit differs. The rule, the `runtimePublicEnv` declaration and the browser read are [stacks.md](stacks.md) PROJECT-STACKS-22.

Pushing before the checks are green is deliberate (the owner's order: build, push, all pass, deploy): an image under
`sha-<sha>` is immutable and inert until a release record names it. On a pull request the images build with
`--push` left out and the SBOM and provenance not attached to a pushed digest.

**Verdict.** One job, `verdict`, needs every check job and the images and fails unless each required job succeeded or
`plan` reused a green run. It is the single check name branch protection requires and the only job a deploy needs.

**Deploy.** One `deploy-<env>-<stack>` job per unit with `deploy.auto`, `needs: verdict`, calling the reusable `stack-deploy.yml`
(`workflow_call`, which also keeps its `workflow_dispatch` for the owner's manual operations) with the inputs `environment` (`dev`, `staging` or `prod`) and `stack`;
a k3s unit calls `k3s-deploy.yml` with the same two inputs, and its control gate holds: `workflow_dispatch` only, one actor, `v*` tags ([edition.md](edition.md) "Deploy targets"). A job that calls a reusable
workflow cannot bind a GitHub Environment, so the called job binds the unit's GitHub Environment `<env>-<stack>` (restricted to `v*` tags), reads that environment's `SOPS_AGE_KEY` and
opens the transport; R251 judges both halves. The deployment record sets no environment URL. The job assembles arguments only; the verb does the work:

```text
starci app stack deploy --env <env> --image <svc>=<ref>@sha256:<digest> ... --sha <sha> --ci-run <run id> --execute
```

`--ci-run` replaces the `requireCi` lookup inside a run that is still in progress: the CLI reads that run's jobs through
the API with the job's token and accepts only when every job the CI standard requires concluded `success` for this sha
(or the reused run named by `plan` is green), so editing the workflow to skip a check gains nothing. A job the app's own declaration idles is not required: the commit's
`.starcistacks/application-stacks.yaml` `gates` block, with `{run: off, reason}` for every gate of the job (`lint`, `test`, `coverage` with
`codecov`), is the same table the renderer idles the job by, so an app that declares those gates off is deployable from its own CI run. An
idled job that is in the run may not be red. A gate declared on stays required (missing or red blocks), and the floor stays
required whatever the declaration says: `plan`, `fast`, `build`, `verdict` (the harness's own gates hfs, secrets and db are never
switchable), and every job of `images` (the reusable workflow that pushes the digests: one skipped, red or missing refuses). The run's own
conclusion is never read, nor the `deploy-<env>-<stack>` jobs and the `rollback`: they come after the verdict, so a failed auto-deploy turns the run red
without saying anything about the commit, and a manual `stack deploy --ci-run <that run>` that repairs it is accepted. An empty `--ci-run` names
no run: the CLI lists the `ci.yml` runs of the sha, judges each the same way and forwards the newest accepted one; a production deploy without
`--ci-run` whose `requireCi` reading is red falls back to the same search. The verb then runs
its phases, each one a recorded step:

| phase | does | on failure |
|---|---|---|
| lock | takes `/srv/<stack>/deploy.lock` on the manager (flock, held for the run; the owner's urgent deploy takes the same) | waits up to 10 minutes, then refuses `STACK_DEPLOY_LOCKED`; nothing changed |
| preflight | render and inspect locally, provision, store the release, pre-pull its images, and confirm the rollback target's images still pull | refuses; services untouched |
| idempotence | when the accepted release already has this `sourceSha`, prints `already current` and ends green | none |
| backup | when the migrate preview has pending migrations (always under the urgent floor): a fresh encrypted dump of the database, receipt verified, a test decrypt on the manager with its own identity (as root, over passwordless sudo where the login has it, else, for a deploy user with the docker group and no sudo, in a one-off container of the database image that sees only the identity, the archive and age, read-only and with no network: `manager-backup.mts` `decryptCommand`); the urgent path takes the same step in the same place | refuses; services untouched |
| migrate | `app db migrate` preview, then execute, inside the database service's own container through the Docker transport (expand migrations only) | refuses; services untouched; the applied part stays and the backup is its way back |
| deploy | `docker stack deploy` of the stored bytes; Swarm's `update_config` rolls a failing service back on its own | stack rollback |
| converge | desired against running, update state `completed`, no failed task of the new spec, twice | stack rollback |
| post-deploy | the declared idempotent release tasks | stack rollback |
| verify | the declared HTTP journeys and in-task checks (`deploy.verify`), health and readiness first | stack rollback |
| accept | moves `current`, keeps `previous`, prunes superseded secrets and configs | none (verified already) |
| contract | the release's `*_contract_*` migrations, only after accept (below) | red job, the release stays accepted; the owner decides |

**Rollback.** Two layers, because each catches what the other cannot. Swarm's own (`update_config: {failure_action:
rollback, monitor, max_failure_ratio: 0}`, required on every service by R266 and R294) acts within a service's monitor
window when a new task fails to start or its healthcheck fails ([deploy spec], [swarm services]); it restores only that
service's previous spec, one service at a time. The stack rollback restores consistency across services: it redeploys
the previous accepted release from its stored `stack.yaml` (with the secret and config versions it named), converges and
verifies it; a failure in functional verification, where every container is healthy but the journey is wrong, is caught
only here. The job ends red either way, and the record says `rolled-back` or `rollback-failed`.

**Rollback target.** The accepted release at the start of the deploy (the `current` pointer, never moved for a release
that did not verify). Preflight proves its images still pull, so a registry clean-up cannot strand a rollback. A manual
`rollback --release <id>` to an older one is refused when the database has applied a contract migration after that
release was accepted (the record knows both), unless the owner passes `--data-acknowledged`. Each attempt document carries `contract`, the
contract migrations that attempt applied; `stack rollback` (also as a dry run) refuses `STACK_ROLLBACK_CONTRACT` for a target older than the
previous release of an attempt that applied one, or that the journal never saw once any is recorded. The workflow's `rollback` dispatch has no
such input, so that case runs from the owner's machine.

**Notification.** The deploy job writes the outcome to the run's summary (release id, digests, each phase with its
verdict and time, rollback) and uploads `release.json` as an artifact. GitHub's own notification of a failed run reaches
the pusher. `deploy.notify` is per unit: `notify: {webhook: {member, key}, on?: [...]}` names a key of a sealed member holding an https
URL, and is off unless declared. After the journal closes it sends one JSON message (`text`, `content` and the facts as fields: outcome,
environment, stack, commit, tag, release, attempt, CI run URL, failure code) for `accepted`, `rolled-back`, `rollback-failed` and `failed` by
default (`refused` only when listed). A failing webhook is a line of the result, never a failed deploy, and the URL is never printed.
**The brake is a step.** An environment variable is not readable in a job's `if` before the job is bound to its environment, so
`STARCI_DEPLOY_PAUSED` is read by the first step of the bound deploy job; the later steps wait for it and the job ends green with a
notice in the run summary.
A red run is a red CI for the harness, which opens the fix ([checks/README.md](../checks/README.md#tier-3-ci)).

**Strategy.** Rolling, health-gated, `start-first` for stateless services and `stop-first` for a service that mounts a
single-host volume, exactly as the stacks declare today. Blue/green is not adopted: Swarm has no native traffic switch,
and on a single VPS it doubles memory for the whole stack; `start-first` already gives an overlap with no dropped
requests for stateless services, and the stack rollback is the fast way back.

## Promotion

A release is one image per tag, promoted unit by unit: `staging/<stack>` deploys first, `starci app stack verify` and the declared journeys
judge it, and only then `prod/<stack>` deploys **the same image sha**, never a rebuild. Promotion holds per stack: `control` goes
staging then prod on its own, and a stack that exists in some environments only (a dev-only `self-hosted`) is deployed where it is declared and is
never promoted past them. Where a stack has no `staging` unit the step is skipped, not replaced by another stack's. The GitHub Environment
of a unit is `<env>-<stack>`; the order, the pause (`STARCI_DEPLOY_PAUSED`) and the verdict gate are the ones of "The pipeline graph", per
unit. The reasons: a build that differs between staging and prod proves nothing about prod
([stacks.md](stacks.md) PROJECT-STACKS-22), and a stack is promoted alone because its units are the blast radius of one deploy.

## Database migrations

The migration moves into the deploy, before the services update, under three rules.

- **Expand before deploy, contract after accept.** A release's ordinary migrations only add (tables, nullable or
  defaulted columns, indexes built concurrently, new functions): the previous release keeps working on the expanded
  schema, so a stack rollback after a migration is safe. Destructive DDL already lives only in `*_contract_*`
  migrations after the code stops using the target (BE-PERSISTENCE-19); the deploy applies them in the `contract` phase,
  after accept, and only when the previous accepted release's code no longer uses the target, which `app check --gate db`
  proves by refusing a contract migration that lands in the same release as the code change it depends on (a new
  migration finding, so an error finding).
- **No down migration runs by default.** A rollback restores service specs, never data (PROJECT-STACKS-6). An app has no
  down migrations. The backup taken before the migration, with its receipt, is the
  way back for data, and restoring it waits for the owner's yes, given with its loss window.
- **Backup only when something will change.** The preview runs first; with nothing pending there is no backup and the
  record says so. With something pending, the backup, its verified receipt and its test decrypt run under the
  `STACK_DEPLOY_BACKUP_*` codes. The archive stays on the manager, encrypted to the `.sops.yaml` recipients; copying it off
  the host remains the owner's job.
- **The safety steps run where the data is, whichever path triggered the deploy.** The urgent path runs these same
  database phases, the seed step and the contract pass, in the same place and under the same codes: a `stack` database is
  previewed and migrated inside its container and backed up, receipted and test-decrypted on the manager through the
  deploy's own ssh runner, so the operator's machine needs nothing beyond what the stack tooling already needs (no
  PostgreSQL client, no route to the database, no `DATABASE_URL`, no `SOPS_AGE_KEY_FILE`). Its one difference is the
  floor: the backup is taken even when nothing is pending. An `external` database is backed up where the deploy runs on
  either path.

The migration runs inside the database service's container through the Docker transport, the way the first start already
does (`inContainer`), so the database never listens beyond its stack network and CI never holds a `DATABASE_URL`. An app
whose database is outside the stack declares `database.target: external` and keeps `--db-url-env` with a sealed URL.

**First start.** A deploy of a `database.target: stack` database runs the first start when the database is empty: no
release was ever accepted, or the running database holds no migration history and no table in `public`, whatever release
was accepted before (`firstStartReason` in `stack/db-phases.mts`). The stack is deployed with every service but the database
at 0 replicas (a global-mode service held off every node), so no app service starts against the empty schema; the database
is proved empty again and migrated inside its own container (`db/bootstrap.sql` first); when the `database:` block names
`appPassword: { member, key }`, the app role of the database (hfs.json `databases.<name>.roles.app`, default `<name>_app`), which the roles bootstrap creates without a
password, gets that sealed value through psql on stdin inside the container, never in argv, a file or a printed line
(`STACK_FIRST_START_APP_ROLE` when it cannot, the value redacted); then the real stack is deployed and converged, with the
record, the rollback target, the readiness verify and the automatic rollback holding. A database that is not empty with no
accepted release is refused (`STACK_FIRST_START_NOT_EMPTY`), and a database whose recorded history the app's migration chain
does not explain, such as the chain an app replaced by a declared `db.baselineReset`, is refused at the preview
(`STACK_DEPLOY_DB_FOREIGN_CHAIN`). Emptying a database is the app's own operation, never a harness verb: an app may run
several databases, and the owner confirms it holds no data to keep; the next deploy then takes the first start.

## Secrets and access

- **Server key.** Each unit's server identity is the `SOPS_AGE_KEY` of its GitHub Environment `<env>-<stack>` (PROJECT-STACKS-5);
  only jobs bound to that Environment read it. A GitHub Environment is named by the slug of its unit, and renaming one drops its secrets: they are set again by name (`starci app stacks migrate` lists them). The images and check jobs read no secret beyond the Sonar token.
- **Transport.** The CI transport lives in one place, the sealed member of the unit
  `.starcistacks/<env>/<stack>/secrets/vps-ci.enc.yaml` (`VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `VPS_HOST`, `VPS_USER`), opened with the server
  key the job already holds; GitHub keeps only `SOPS_AGE_KEY`, and the pinned host keys are reviewed in git. It is a key of its
  own and a member of its own, never the operator's `deploy.remote.sealed` member (`vps`) and never the owner's ops key: the two
  are separate SSH identities by design, and one member would hand the CI key the owner's. Both carry the SSH group keys
  (`VPS_HOST`, `VPS_USER`), which is no duplicate: transport members never reach an app container, so `ENV_DUPLICATE` judges app
  env only and exempts exactly those keys in exactly those two members (R248). The CI key is named by its comment so it can be
  revoked alone. `StrictHostKeyChecking yes` always; CI never accepts a new host key. `stack connect` masks the host, the account and the
  releases root in the log, and a missing member is refused `STACK_CONNECT_MISSING`.
- **Least privilege, honestly.** Access to the Docker socket is root on that host, so the CI key's line in
  `authorized_keys` is `restrict` plus a forced command, the managed `starci-ssh-gate`, that admits only
  `docker system dial-stdio` and the harness's named operations. That narrows what a stolen key can run without a
  shell; it does not make Docker access less than root, and the runbook says so. Key creation and rotation stay
  owner-run steps. Every docker command of a deploy, rollback, accept, verify, seed, post-deploy task, `stack jobs` and `stack task` (inspect,
  ps, exec, service, stack) runs on the runner through `DOCKER_HOST=ssh://<alias>`, whose transport is that dial-stdio; nothing a deploy sends
  over ssh is a shell command. What must run on the host itself is a named operation (`stack/ssh-gate.mts`), each with arguments of a closed
  alphabet: the release store's (`pointer`, `list`, `read`, `store`, `accept`, `lock-acquire`, `lock-refresh`, `lock-release`, `journal-write`,
  `journal-index`, `journal-read`) and the manager backup of a `database.target: stack` database (`stack/backup-ops.mts`: `db-dump`,
  `db-receipt`, `db-measure`, `db-decrypt`, each confined to `<backup dir>/<project>-<stamp>.tar.age` and its receipt). The
  key's line is `restrict,command="starci-ssh-gate",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-user-rc <key>`; the gate admits
  `docker system dial-stdio` and `starci-op <name> <args>` and refuses everything else with exit 126 and no echo. The owner's key runs the same
  bodies through `sh -c`, so the gate admits no script the harness does not run. `starci app stack ci-key --env <env>` prints the owner-run steps,
  `--print-gate` the gate text and `--public-key <file> --print-authorized-keys` the line; a harness release that changes an operation changes the
  printed gate, which the owner installs again. The gate is used only when the sealed `vps-ci` member says `VPS_GATE: "1"` (`connect` then
  exports `STARCI_SSH_GATE=1`). Known gap: `stack-ssh-gate-deploy.spec` proves that deploy, rollback, verify, seed, jobs and task send only
  admitted operations in one simulated run; an owner verb (prepare, backup, server-key, ingress, standby, volume, db-upgrade) still runs its
  scripts over the owner's ungated key, and the gate does not admit them.
- **Public repository.** GitHub-hosted runners only, never self-hosted (a declared `ci.runner` renders the hosted image there, "The runner"). A sealed `.enc` is public ciphertext: the age keys and the CI private key
  never enter the repository. No secret is baked into an image (build arguments are public values), `main` is protected, the `v*` tags are
  protected and never moved or deleted, and `pull_request_target` never runs a pull request's code.
- **Registry.** Pushes use the job's `GITHUB_TOKEN` with `packages: write` on the images job only; the manager pulls
  with `--with-registry-auth`, which forwards the deploy job's short-lived login, so no registry credential lives on the
  server. A private registry other than GHCR is a declared service with its credential as a CI secret of the environment.
- **Nothing is printed.** Every value reaches a step through `env:`, members are materialized into a private temporary
  directory removed on exit, post-deploy and verify output carries names and counts only; the existing R251, R296 to
  R298 checks keep holding.
- **GitHub Environments.** Each deployed unit (`<env>-<stack>`) restricts its deployment refs to tags `v*`. Required reviewers are
  not part of the default: the deploy follows the green pipeline, and on the Free, Pro and Team plans
  a private repository cannot have required reviewers or a wait timer at all ([environments]). An environment variable
  `STARCI_DEPLOY_PAUSED=true` stops automatic deploys of that unit without a code change, and the dispatch still
  works; an app that wants a human gate sets `deploy.approval: reviewers` and the environment's reviewers.

## Gates

### Gate levels

A bug a file read can find surfaces at the first gate, in seconds, never after an hour of CI: the levels split by COST, never by moment. Every gate declares its
cost in one table (`packages/hfs/cache/gate-cost.mts`): a **static** gate only reads files and settles in seconds against the committed cache (the hfs rules, the
plaintext secret scan, the managed-file sync, the declaration schemas, the docs paths, Prettier, the database rules, the ui-audit list), a **heavy** gate builds,
boots, analyses the whole program or runs a suite. Every static gate runs at every level: the staged level of the commit for the rules a file alone decides (the
secret scan and the bypass markers of `app check --staged`, `STAGED_FILE_RULES` of `sync/hygiene.mts`), the fast level of a landing on dev and its pre-push hook,
and the main cut. Heavy gates run once at the main cut, except the two a red one of breaks dev for everyone at once, which the fast level runs scoped to the lane:
types and the lane's own tests. The law: a release check that finds a finding of a static gate the fast level would not have run is a harness defect, fixed by
declaring that gate's cost, never by a check for the one case; `check-static-level.spec.mts` asserts every static family is in the fast level, every step of the
check graph declares its cost and every per-file rule has its staged judgement. `app check --level dev|full` (default full) picks the level; the target decides
which one a push gets.

| Level | Runs on | Gates | Skips |
|---|---|---|---|
| staged | the managed pre-commit hook (`app check --staged`) | the per-file static rules over the staged files: the plaintext secret scan and the bypass markers; the data and spec guards; the managed files against their templates | everything that reads more than one file |
| dev (fast) | a push whose every ref is `dev` or `lane/*` (the managed pre-push hook), `app push` of such a target, `lane gate` (and its `--land` re-check after dev moved: codegen and typecheck only) | every static gate (the hfs rules, the secret scan, format, db, the ui-audit list), the deps gate (dev-local pins allowed where declared), types with its package builds and codegen, the lane's own tests (the changed specs and those whose closure reaches a changed file) | the heavy hfs parts (the contract emit, the architecture machine, the unused-symbol analysis: their committed record is served while the side they key on is unchanged, and the run names what it left), the project and nivoos package checks, the whole test suite and coverage, lint, wiring, sonar, the CI build and the audit |
| full | a push of `main` or a `v*` tag, any other branch, `release cut`, `release push`, `app release` (its `app-check` row) | every gate: every hfs rule, the first audits of every screen changed since the last main, the full test suite and coverage, sonar, the CI parity families | nothing |

The fast level prints one line first naming what it skips and that those gates run at the main cut. One pass per push: a green
fast run on a clean tree is remembered by its content (outside `.starcistacks/cache`), the env, the harness version and
`origin/dev`, beside the repository's git objects, so the hook of the push that follows a gate (the lane's push, then its landing's push of dev) does not run it again.
The design approval stays at dev because it is a product decision. screen.yaml and audit records may be completed at the main cut.

Each landing is ONE commit on dev, and a newer push of a lane cancels the lane's
running local gate (the new gate prints `superseded by <sha>`).

- **Branch and tag rules.** `main`: no force push, no deletion, updates only by the owner and the release push; a pull
  request needs the `verdict` check. Tags `v*`: creation only by the same, never moved or deleted. The canon pre-push hook
  stays the local guard; the rules are the server's.
- **Required to deploy.** The `verdict` job: every required check job green for the sha (or the reused candidate run),
  the images pushed, and `--ci-run` evidence accepted by the CLI. Any error finding (plaintext secret, boot proof, migration
  finding, a forged cache record) fails its job.
- **The urgent path.** `starci app stack deploy --env <env> --urgent --reason "<text>" --execute` from the owner's machine
  is the urgent release, a feature: no CI, only the checks that can break production, and a safety floor that is never
  skipped. With no `--image` and no `--sha` it releases HEAD, adopting a tag already on it, unless HEAD already has a pushed
  urgent record: it runs typecheck and the build (the release gates `typecheck`, `build`, `build-be`, `build-fe` the
  app declares; a green row already recorded for the commit is reused), and only once they pass tags, pushes and writes the
  URGENT record (the role, the reason, each check's verdict, the commit); a tag pushed by hand carries none, and a record is
  never written by hand. It builds and pushes the images on the operator's machine before the transport reaches the server
  and deploys their digests. `app check`, lint and the tests wait for the back-fill. The record satisfies `requireCi` for
  `deploy.prod` and `release.cut` when the caller passes `--urgent`; the floor still runs and refuses with its own code when
  a step fails: the rollback target, then the deploy's own database phases (Database migrations below) with a fresh
  encrypted backup taken always, made, receipted and test-decrypted on the manager for a `stack` database (or, on an
  empty database or under `--first-start`, the first start: the proof that the database is empty, every migration and the
  app role's sealed password), the expand migrations, the seed step after convergence (PROJECT-STACKS-12), the readiness
  verify, the automatic rollback and the contract migrations after the accept. It is auditable on the server side too: the tag annotation carries `Starci-Urgent: <role>` and
  `Starci-Urgent-Reason: <text>` trailers (written by `release push --urgent`), the manager's deploy record carries the
  same, and the back-fill runs the full gate on the same commit, as the tag's CI run or `starci app check --release --backfill
  <tag>`: green promotes the record to a normal L4 with no re-release, red opens a `verify` ticket (a red CI the harness
  fixes) and changes nothing on production, and the tag run's deploy job finds the sha already current and does nothing.
  The manager lock serialises the urgent deploy with any CI deploy.
- **No human step.** Deploying a green release is routine (hard rule 5): an environment with `deploy.auto: true` deploys
  each release tag whose CI turns green by itself (a k3s one with `deploy.dispatch.actors` only a tag one of those logins
  pushed), and a manual deploy of a green tag needs no one's yes. The pause variable `STARCI_DEPLOY_PAUSED` stops it.

## Records

Today the manager holds `releases/<id>/{stack.yaml,release.json}` and the `current` and `previous` pointers, and nothing
else: a failed deploy leaves no trace there, a service that Swarm rolled back by itself still reads as the new release,
and a manual `docker service update` is invisible. The fix:

- **A deploy journal.** `/srv/<stack>/deploys/<attempt>.json`, one per attempt (time, trigger `ci|dispatch|urgent`,
  sha, tag, CI run URL or urgent role and reason, release id, previous, each phase with start, end and verdict, the
  backup receipt and migrations applied, outcome `accepted|rolled-back|rollback-failed|refused`), plus an append-only
  `deploys.jsonl` index. Written at every phase boundary, so a cancelled job still leaves its last phase.
- **What runs.** After converge, after a rollback and on accept, the verb snapshots `docker service inspect` of every
  service of the stack (spec image digest, update state, task template hash) into the attempt, and `release.json` gains
  `observed`. `starci app stack status --env <env>` (read-only) compares the live services with the accepted release and
  prints drift per service (`rolled back by swarm`, `updated outside a release`), which `stack verify` also fails on.
- **Pinned digests.** The release record and its stored `stack.yaml` name every image by digest, the third-party ones from
  the stack file and the built ones from the images job; the tracked `release/images.lock.yaml` keeps listing which are
  bound per release.
- **Retention.** The manager keeps the last 10 attempts' releases and every accepted one in the last 30 days; the registry
  keeps every digest a kept release names (a managed clean-up job deletes other `sha-*` versions older than 30 days).

## Sources

- [deploy spec]: Compose deploy specification, `update_config` and `rollback_config`, https://docs.docker.com/reference/compose-file/deploy/
- [swarm services]: Deploy services to a swarm, rolling updates and rollback, https://docs.docker.com/engine/swarm/services/
- [buildx gha]: GitHub Actions cache backend, https://docs.docker.com/build/cache/backends/gha/
- [environments]: Deployments and environments, https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
- [concurrency]: Control the concurrency of workflows and jobs, https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency

## Read with

[check-cache.md](check-cache.md) (which run is diff-only and which full, and the trusted base), [stacks.md](stacks.md)
(environments, custody, the operations and their safety rules), [checks/README.md](../checks/README.md#tier-3-ci), the `app stack`
and `app release` usage of `@starci/hfs`, and [contexts/checks/quality.yaml](../checks/quality.yaml) (`requireCi`).
