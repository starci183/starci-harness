# The branches of an app

An app repository has two long-lived branches and one way between them (PROJECT-BRANCH-1, PROJECT-BRANCH-2); the harness repository
itself has the same two lines under its own rule (PROJECT-BRANCH-3). This file owns the rules; every other page links to it.

## PROJECT-BRANCH-1 An app has exactly two long-lived branches, `main` and `dev`

1. An app repository must have exactly two long-lived branches: `main` and `dev`, plus at most one integration branch its lanes land into
   instead of `dev` (PROJECT-BRANCH-4).
2. `main` is what is released on git. It moves only by a release (the annotated `v*` tag through `release push`), and only by
   fast-forward to a commit that is on `dev`.
3. `dev` is the working branch, forked from `main`, and always at or ahead of `main`: `main` is always an ancestor of `dev`, and
   the two never diverge. `starci app scaffold` makes the app the first commit of `main` and checks out `dev` at it
   (`settleScaffoldBranches`, `packages/hfs/scaffold/app.mts`); when git refuses the commit (no identity), it leaves every file staged on
   unborn `main` and its output names the two steps left.
4. Lane and feature branches fork from `dev` and merge back into `dev`. Nobody commits on `main` directly.
5. Promoting `dev` to `main` passes the full `starci app check` gate. The branch profile of `dev`
   ([lint.md](lint.md) PROJECT-LINT-2) never applies to `main` (the gates an app switches off for the whole app, [lint.md](lint.md) PROJECT-LINT-4, are off on `main` too): a push of `main` or of a release tag is judged as `main` whatever branch
   is checked out, and a merge of `dev` into `main` cannot skip `app check`.
6. The release runs by itself, with no human step (owner 2026-12-20: "ý là auto hết, push cũng auto, publish npm cũng auto"; [harness/rules.md](../harness/rules.md)
   rule 5). What is released is data: `dev`'s `package.json` version, once no release tag (`release.tagPrefix`, default `v`, and the version) names it;
   a lane that raises the version asks for its release, and a `dev` whose version is released already releases nothing. When the GitHub CI of the
   `dev` commit a landing pushed is green, the dev CI watcher (`lane ci-watch`, started by every landing) runs `starci app auto-release --sha <that
   commit> --execute` on this machine: a `dev` that moved past the commit waits for the CI of its newer tip; else, under the app's release lock
   (`<lanes>/_app-release-<repo>.lock`, one release of an app at a time), a worktree at `dev`'s tip, installed and prepared as a lane is, runs under a
   gate slot the two steps an app session ran by hand with the app's own pinned CLI, `starci app check --release --execute` (the cache warm round,
   every row of the release, the L4 record and the annotated tag) and `starci app release push --execute` (main and the tag in one atomic push through
   the managed pre-push hook, never forced, never `--no-verify`). Its tag CI then builds the images and deploys every `deploy.auto` environment. A red
   step refuses `APP_RELEASE_AUTO_RED`, pushes nothing past itself and is recorded under `<lanes>/_land-status/_release/`, which the owner's channel
   tells as a failure to fix (.config.example/telegram.yaml `release`), never a question. `starci app auto-release` without `--execute` says what it would release.

**Enforced by** (R388):

- the managed `.husky/pre-push` hook (`packages/hfs/templates/app/hooks/husky/pre-push`, a managed template) through the bundled
  push gate (`scripts/guards/release-push-gate.mts`): a push of `main` is refused unless the pushed commit is reachable from `dev`,
  the local one and the remote-tracking one (or the dev pushed with it): `BRANCH_MAIN_NOT_ON_DEV`; unless it is the checked-out
  `HEAD`, the tree the hook's check judges: `BRANCH_MAIN_NOT_CHECKED_OUT`; and a push of `dev` is refused when it deletes `dev` or when
  `main` (local, remote-tracking or pushed with it) is not its ancestor: `BRANCH_DEV_NOT_ON_MAIN`. The one bootstrap path is the first push into
  an empty remote: it must push `main` and `dev` together, both at the same commit (`git push origin main dev`), and the scaffold's first commit passes the hook as it is
  (it carries no check cache, [check-cache.md](check-cache.md) "Scaffold"); `main` alone into an
  empty remote is refused `BRANCH_MAIN_NOT_ON_DEV`.
- the same hook runs `starci app check --env prod` with `STARCI_JUDGED_BRANCH=main` for a push of `main` or of a `v*` tag, so the full gate
  runs and the profile of the checked-out branch is ignored ([lint.md](lint.md) PROJECT-LINT-2 "Which profile a run is under").
- CI: a pull request into `main` and every push of `main` run the full gate ([cicd.md](cicd.md) "Triggers and what runs").
- a whole `starci app check` fails with the error `HFS_DEV_BRANCH_MISSING`, in `--env local` and `--env prod` alike, when the repository has no `dev` branch,
  locally or on `origin`: an app must keep both branches.

## PROJECT-BRANCH-2 A lane lands on `dev` itself: one squashed commit, right after its gate

1. A lane merges `origin/dev` into its branch and runs its own gate until it is green: `starci lane gate --push --land` runs it under the
   machine-wide slots ([authority/lanes.md](../authority/lanes.md)) and pushes the lane's branch (the app's `app push`, whose pre-push hook runs
   the fast level once; a hook cannot add a commit to the push under way, so the check cache records its run wrote stay in the lane's tree).
2. Green and pushed, the lane lands at once. Under the repository's dev lock (`<lanes>/_dev-push.lock`; the harness's `_dev-push-harness.lock`),
   it first commits the check cache records the gate's runs left in the lane's tree (`chore(cache): check records (lane gate)`, `commitCacheRecords`
   of `cli/src/core/landing/lane-generated.ts`), so they land with the code they judged and the merge never stops on a file the gate wrote, then
   fetches and merges the newest `origin/dev` into the lane. When dev moved since the gate's merge, the merged tree is re-checked fast: the
   app's own `starci app check --gate types --env prod` (codegen and the tsc programs; the harness: the CLI's typecheck under the heavy governor);
   the whole gate never runs twice, and the records the re-check wrote are committed with the lane the same way. When dev did not move, nothing is re-checked.
3. The lane is squashed into ONE commit on `dev`: the lane's merged tree with `origin/dev` as its parent, its message naming the lane with its
   branch and sha and carrying one `Landed-lane: <lane> <sha>` trailer. It is pushed as a fast-forward of `dev` (an app's through `app push`, the
   harness's with `git push`), never forced; the lock is released whatever happens. The push of the lane branch before it (`lane gate --push`, `app push`) refuses
   `LANE_PUSH_NOT_FAST_FORWARD` up front when the remote `lane/<lane>` is not an ancestor of the commit pushed, which is the state a follow-up commit on top of a
   squashed landing leaves; the refusal names the fix (`git merge -s ours origin/lane/<lane>`, or a new lane name), never a force.
4. A conflict with the newest dev refuses `LANE_LAND_CONFLICT` with its files and lands nothing: the lane merges `origin/dev`, resolves, commits
   and runs the verb again. A red re-check refuses `LANE_LAND_RED`, both landing nothing. A push dev refused because it moved meanwhile (a push that
   holds no dev lock of this machine, such as CI's back-merge of the harness) goes round again: the newest `origin/dev` merged, re-checked, squashed
   and pushed, `LAND_PUSH_TRIES` (3) pushes at most; a push refused while dev did not move, or after the last try, refuses `LANE_LAND_PUSH` and lands nothing.
5. The lane's status (`<lanes>/_land-status/<lane>.json`, `starci lane status`) reads `landed` with `sha`, the dev commit, and `migrations`, the
   files under `db/migrations/` it added, applied by the dev sync. The landing then marks the app's dev checkout (`devSync.repos` of
   `.config/settings.yaml`) for its debounced sync ([cicd.md](cicd.md) "The debounced dev sync"); a repository with sync turned off
   says so in the verb's output.
6. Local first: a lane that needs a harness change installs its local-registry build (`starci npm install-local`) and
   commits those pins when the app declares `deps.devAllowsLocalRegistry`; it lands on `dev` without waiting for npm. Only main and a
   prod cut need npm pins (`starci npm install-local --restore`, then each pin bumped to its npm version, once per release).

**Enforced by** `starci lane gate --land` (`cli/src/core/lane/land-direct.ts`, proven by `land-direct.test.ts`: the squash on the dev it landed on,
the re-check only after dev moved, the conflict that lands nothing, the lock released) and the dev lock (`takeDevLock`). That a lane ran its gate before `--land` is the verb's own order: `--land` runs only after a green `--push`.

PROJECT-BRANCH-1, PROJECT-BRANCH-2 and PROJECT-BRANCH-4 are an app's: the harness repository has no managed app hook, and its own `dev` and `main` follow PROJECT-BRANCH-3.

## PROJECT-BRANCH-4 An app's lanes may land into an integration branch; `dev` moves to it only when the owner asks

The owner's words are quoted in [authority/lanes.md](../authority/lanes.md) "Landing into an integration branch".

1. An app whose dev stack must hold still (a demo being filmed, say) names an integration branch for its lanes: `landInto` of its
   `devSync.repos` entry in this machine's `.config/settings.yaml` ([cicd.md](cicd.md) "The debounced dev sync"; `starci lane into` prints it), or
   `lane gate --land --into <branch>` for one landing. Absent, the lanes land on `dev`. It is never `main` or a `lane/` branch, and the branch exists on
   origin before the first landing (`git push origin origin/dev:refs/heads/<branch>`; else `LANE_LAND_NO_BRANCH`).
2. With it set, `lane gate` merges `origin/<branch>` instead of `origin/dev`, and `--land` lands exactly as PROJECT-BRANCH-2 says, on that branch: under its
   own lock (`<lanes>/_dev-push-into-<branch>.lock`), the newest `origin/<branch>` merged, the fast re-check only when it moved, ONE squashed commit with the
   `Landed-lane:` trailer pushed without force, the lane's status (`into` names the branch) and the CI watch. It marks no dev sync and publishes no harness dev
   line: `dev` is what the app's dev stack runs and what the dev sync follows, so nothing restarts.
3. A push of the integration branch lands on a dev line: the managed pre-push hook reads `starci lane into` and judges it at the fast level as a push of
   `dev`, and its deps gate accepts the local-registry pins `dev` accepts; a CLI without the verb leaves such a push at the full level.
4. `dev` moves only by `starci dev promote --dir <app> [--from <branch>] --execute`, run when the owner asks. Under the repository's dev lock it
   fast-forwards `dev` to `origin/<branch>`, or, when `dev` holds commits the branch lacks (a hotfix, a back-merge), makes ONE merge commit of the two
   (`git merge-tree`, no checkout moved; a conflict refuses `DEV_PROMOTE_CONFLICT` with its files and pushes nothing); never forced. An app's push is
   `app push` from a worktree at the pushed commit (installed and prepared as a lane is, removed after), so the hook judges the tree `dev` receives. Then the
   dev sync is marked once. Without `--execute` it prints the lanes (`Landed-lane:` trailers) that would arrive on `dev`, as `starci lane status` lists the
   lanes on the branch that are not on `dev` yet.

**Enforced by** `starci lane gate --land` with `--into` or `landInto` (`cli/src/core/lane/land-direct.ts`, proven by `land-direct.test.ts`: the landing on
the branch, its own lock, no dev sync), `starci dev promote` (`cli/src/core/dev/promote.ts`, `promote.test.ts`: the fast-forward, the one merge commit, the
conflict that pushes nothing, the dry run), the hook (`packages/hfs/src/pre-push-branches.spec.mts`) and `landsOnDev` (`cli/src/core/deps/dev-local.ts`).

## PROJECT-BRANCH-3 The harness repository itself has `dev` and `main` too

1. The harness repository has two long-lived branches: `dev`, where finished harness work lands at once and is used locally, and `main`, what is
   released to npm. `main` is always an ancestor of `dev`. Which branch the harness checkout (`D:/.claude`) has checked out is the owner's choice;
   today it runs on `dev`. No verb switches it.
2. Harness lanes fork from `origin/dev` and land with `starci lane gate --push --land` exactly as an app's lanes do (PROJECT-BRANCH-2: one
   squashed commit per lane, a newer push cancels the running gate, the same status files), under the **harness profile** (`cli/src/core/landing/land-profile.ts`), picked when the repository is the harness checkout (cli/,
   contexts/README.md and packages/, the marker `release push` reads) or by `--profile harness`:
   - before the gate, seconds in, a public package the lane changed under a number already taken is refused `RELEASE_VERSION_NOT_BUMPED`
     ([authority/lanes.md](../authority/lanes.md) "A harness lane that changes a published package");
   - the gate is the harness FAST gate, `starci check --level dev --base <dev commit>`: the install, build and typecheck of the packages the
     batch changed and of every package that needs one of them (`release affected`, CI's plan), the CLI when affected, and the
     cheap checks a publish needs (built declarations name `.js` only; `bundles:check` where a package has it), then the **package tests**: the
     `npm test` of each of those packages that declares one, the same packages and the same command as CI's `package (...)` jobs on the push to
     `dev`, each on a heavy `test` slot. A package spec the lane breaks is red in the gate, which refuses with the failing test names and the run's
     last lines (`HARNESS_GATE_TEST`), and never first in dev's CI. The scope is the lane's diff and the packages that need a touched one, never every
     package; a package without a `test` script is built and typechecked only, and a package's `test` script is its whole CI test command (the
     Grammar's is its static checks, with no specs and no Storybook plays). **CI's light gates** run first,
     once the tree's own CLI is installed and built (whatever the lane changed): the list is the `gates` job of `.github/workflows/ci.yml` itself, so a gate CI runs on
     `dev` is red here first, and a red one skips the rest (`HARNESS_GATE_CHECK`). `check esm-dist` is not in that list and needs every back-end package built,
     so only the full level runs it, and the gate says so. The CLI's own suite, lint and sonar stay at the train
     (item 4): dev only reaches the local registry, and the CLI suite takes gigabytes under the RAM governor. Hotfix has no gate at all
     ([authority/lanes.md](../authority/lanes.md) "Hotfix"), so it runs no package test. Every step that keeps a verdict (build, declarations,
     typecheck, bundles, lint, test) reuses a green record of the harness check cache whose key the tree computes now and runs only what changed; the
     records the gate writes are committed with the lane before its push ([harness/check-cache.md](../harness/check-cache.md));
   - the push of the squashed commit is `git push origin <sha>:dev` (there is no app hook);
   - one lanes folder serves every repository of the machine (its slots bound the machine), and each repository has its own dev lock (the harness's
     `_dev-push-harness.lock`).
3. After each landing that changed a published package, `lane gate --land` publishes the **dev line** to the
   local registry (`starci npm publish-dev --execute`, also run by hand, dry until `--execute`, idempotent): every package changed since the last dev
   publish and every package that pins one of them in `dependencies`, `peerDependencies` or `optionalDependencies` (the Grammar family, gallery,
   eslint-grammar-*, jest-preset, hfs, the CLI: the real graph of the package.json files) as `X.Y.Z-dev.N`, X.Y.Z the package's next release and N
   one more than any dev build of it the registry lists or the machine counted. The publish copies carry those versions and pin each other exactly;
   no committed file changes, so `dev` never holds a `-dev` pin. Then `devSync.local` names exactly those versions (exact versions, since the `local`
   dist-tag moves), a dev build whose release npm now serves is dropped from it, and every app's dev checkout of `devSync.repos` is marked for its
   debounced sync, which installs them.
4. A release train is a `dev` -> `main` move with the FULL gate, and it runs by itself, with no human step (owner 2026-12-20: "ý là auto hết, push cũng
   auto, publish npm cũng auto"; [harness/rules.md](../harness/rules.md) rule 5). A `ci` run of a push to `dev` that succeeded starts
   `.github/workflows/promote.yml`, which runs `starci release promote --execute --sha <that commit>` in a checkout of it:
   - a `dev` that moved past the commit releases nothing (the run of its newer tip does), so a red `dev` tip is never released;
   - a `main` holding commits `dev` lacks (a release record or cli-follow commit not back yet) is brought back into `dev` first (`release back-merge`),
     and the green `ci` of that `dev` starts the next train;
   - a `dev` holding nothing `main` lacks beyond check records releases nothing;
   - else `starci check --release` (the same as `--level full`) on the dev tip (every package and the CLI with lint and their test suites, then CI's light
     gates; each step with a committed green record under its key is reused while the nightly `cache-verify.yml` is green,
     [harness/check-cache.md](../harness/check-cache.md)); a red check refuses `RELEASE_PROMOTE_RED` and pushes nothing. The records it wrote are committed
     as the release record (`check: release record for <sha>`), and `release push`'s judgements (a clean tree, a fast-forward, no secret, the publish
     plan: `RELEASE_VERSION_NOT_BUMPED`, `RELEASE_DEPENDENCY_SKEW`, `RELEASE_PIN_UNPUBLISHED`, the peer ranges, the anchors) run before `main` is pushed,
     never forced.

   The push is made with `HARNESS_BOT_TOKEN`, so `main`'s `ci` (the FULL level) runs and publish.yml publishes the plain versions it tested
   (`release publish`, never a `-dev` version). publish.yml's back-merge job then runs `starci release back-merge --execute`, which brings `main` back
   into `dev`, the release record and the cli-follow commit included: a fast-forward when dev is behind, else a merge commit, pushed without force (under
   the harness's dev lock when run on a workstation; a push refused because dev moved is judged again, and a landing that loses its push to it merges
   the new dev and pushes again, `LAND_PUSH_TRIES`). One train runs at a time (concurrency group `promote-main`, never cancelled; a waiting run is
   replaced by a newer one, whose dev holds it), so a train batches whatever landed while the previous one ran. A failed train, publication or
   back-merge fails its run and reaches the owner's channel as a failure to fix (.config.example/telegram.yaml `release`), never a question; it is fixed in a lane on
   `dev`, and the next green `dev` releases. `release promote` without `--execute` says what the train would do, and `release push --execute` on a
   workstation stays the step when CI cannot run the train.
5. CI (`.github/workflows/ci.yml`) runs on pushes of and pull requests into both branches: the FAST level on `dev` (no sonar, no Grammar theme
   proof, no CLI lint), the FULL level on `main`; a newer push cancels the older run. publish.yml listens to the runs of `main` only, and a run
   that publishes is never cancelled.

**Enforced by** the harness profile of `starci lane gate` (`cli/src/core/landing/land-profile.ts`, proven by
`land-profile.test.ts`), `starci check` (`cli/src/core/release/gate.ts`, `gate.test.ts`, `check-rename.test.ts`; `starci release gate` is its deprecated spelling, which prints `renamed: use starci check [--release]` and runs the same check), `starci npm publish-dev`
(`cli/src/command/npm/publish-dev.ts`, `publish-dev.test.ts`), `starci release promote` (`cli/src/core/release/promote.ts`, `promote.test.ts`, which also
holds promote.yml's trigger and concurrency), `starci release back-merge` (`back-merge.test.ts`), ci.yml, promote.yml and publish.yml. That `main` moves
only by a train is held by review and by the ruleset of `main` (no force push, no deletion): the harness has no pre-push hook.
