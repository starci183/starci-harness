---
paths: [package.json, "**/package-lock.json", hfs.json]
---
# An app takes a new version

In a lane of its own, from the local registry first, with the changelog as the work list and every edit made by hand.

**When** an app raises `starci-harness` or a `@starci/*` package, or its check is red after somebody did. For the Grammar read this page first, then [take-grammar-version](take-grammar-version.md).

**Do**

1. Open a lane of the app for this alone ([authority/lanes.md](../../authority/lanes.md)).
2. Read each CHANGELOG from the version the app has to the one it takes. The `App follow-up:` lines are your work list.
3. Install from the registry on this machine: `starci npm install-local <package>... --execute`. It raises every exact pin of the package. An app whose `hfs.json` declares `deps.devAllowsLocalRegistry` commits these pins and lockfiles on its lane and on `dev`; any other app waits for npm.
4. Generate before you judge: `npm run codegen`, when the app declares it, and only then `starci app check`. A fresh worktree has no generated types, and lint reports every use of a missing one as an error of the app.
5. Edit the code by hand until the check is green. Each finding says which file, what is wrong and what is expected ([harness/rules.md](../../harness/rules.md) rule 15). A file the app has to match, a git hook included, is copied by hand from the text its finding prints, in the commit that raises the version. Then `starci lane gate --push --land`.
6. Before `main` or a release, go back to npm: `starci npm install-local --restore` in the worktree that ran step 3, then raise each pin to the version npm serves. Another worktree has no record to restore: write the pins by hand, delete the lock entries that name the local registry, and install.
7. Let one app go first. An unclear message or a missing follow-up line it met is mended in the harness ([change-rule](../harness/change-rule.md)) before the next app starts.

**While `dev` holds local pins** GitHub cannot reach this machine's registry, so the landing marks its commit `[skip ci]` and waits for no run. Such a `dev` has no CI verdict and releases nothing by itself. The gate of the lane is the check until step 6.

**Never**

- a local version on `main`, under a tag or in production;
- a lane that edits the app and the harness at once, or a feature in the same lane;
- an exception in the app for a rule that is wrong ([repair the rule](../README.md#the-general-laws));
- a check record committed from a run made before the code was generated: run it again with `--fresh`.

**Held by** `HFS_CANON_PIN_DRIFT` (R15) for the pins; `starci app check --push-refs` on the way to `main` or a tag (`DEPS_PIN_UNPUBLISHED`, `DEPS_LOCAL_REGISTRY_COMMITTED`, `DEPS_LOCK_INTEGRITY`); `starci app check` for the code; review for the order of the steps. How the registry works: [authority/packages.md](../../authority/packages.md) "The local registry".
