# Release

A release of green checks is routine ([rules.md](../../../contexts/harness/rules.md) rule 5): resolve the repository,
the commit, the package and version from the state (the green dev tip, the bumped versions) and release without asking.
Only when the state cannot settle one of them (two candidate commits, a version no rule decides) is it put to the owner. Push main after a green wave round ([contexts/checks/README.md](../../../contexts/checks/README.md#tier-2-a-wave): the
scope decision first, then one scoped round); CI is the critic, runs the full suite on main and publishes new package
versions ([contexts/checks/README.md](../../../contexts/checks/README.md#tier-3-ci)).

## 1. Scoped check

```text
starci check run
```

The runtime tier of the repository's policy profile ([contexts/checks/quality.yaml](../../../contexts/checks/quality.yaml)):
secrets, loosening, canon, typecheck and lint, scoped to the diff against the branch base (`origin/main` on main, else the
fork point from main: `branchBase` of `cli/src/shared/git.ts`), the files your branch changed, committed or not; `--all`
judges every package in full. Run one step alone with `starci check lint` (lint my changed files), `starci check
secrets` or `starci check loosening`.
A red gate is fixed in the code. Never loosen a gate, add an inline disable or a policy exception to pass.

## 2. Push

```text
starci release push
starci release push --execute
```

The one way main moves, by hand or inside the harness's train (`starci release promote --execute`, which promote.yml runs after a green dev `ci`:
the release check of dev's tip, its release record, then these judgements and the push; `release promote` without `--execute` says what it would do).
Without `--execute` it is a dry run: every judgement, no push. It refuses unless the branch is main, the tree is clean, the push is a fast-forward
and the pushed range holds no secret; in the harness repository it also judges the publish plan against the base CI would use (a changed package whose version is on npm, a sibling skew) and the contexts anchors, then runs `git push` with the hooks. Never push by hand, force or skip
hooks.

## 3. Read CI

```text
starci check ci
starci check ci --sha <commit>
starci check ci --ref origin/main
```

`check ci` prints the verdict (green, red, pending, none) with the runs (`--json` for machines) and exits 0 only on
green, for a script or a deliver contract (preset `ci-green`). A red CI becomes a scoped `code` task for the red checks; it never
blocks the next push.

## 4. Cut

```text
starci release cut
starci release cut --execute
```

Without `--execute` it is a dry run. Tags `v<version>` of the package (`--package <p>` when there are several) on a commit already on the remote
main, with its finished CHANGELOG section as the notes, and pushes the tag alone. It runs no suite.
`starci release cut --from <sha> --execute` cuts that fixed sha in its own temporary worktree, removed after the cut: prod work
never moves the dev checkout and never waits for dev ([contexts/project/cicd.md](../../../contexts/project/cicd.md) "Dev and prod").

## 5. Publish

```text
starci release publish
starci release publish --execute
```

On the harness, CI publishes on every push to main (CONTRIBUTING.md CONTRIB-20); run it by hand only as Debug's fallback
when CI cannot. Without `--execute` it only prints the plan: every package version not yet on npm (`--package <p>`
narrows it). The plan is judged before anything is published: a due package requiring a sibling at another version than
the sibling's folder holds is `RELEASE_DEPENDENCY_SKEW` (the CLI, published last as committed, requires one npm serves, and each `@starci` package at
its `contexts/stack/pins.yaml` pin, else `CLI_PIN_SKEW`), one requiring a private sibling `RELEASE_DEPENDENCY_UNPUBLISHED`, a peer range that excludes the version its sibling is pinned or published at
`RELEASE_PEER_RANGE_EXCLUDES_PIN`,
and a package whose version is already on npm with other content (`starciContent`, the shipped files without the version, changelog and tests) is
`RELEASE_VERSION_NOT_BUMPED`: the message names the next version and the packages that require it and must follow. A new version whose content equals the newest on npm
is `unchanged` (finding `RELEASE_UNCHANGED_UNDER_NEW_VERSION`): it does not publish, the bump was unnecessary. A copy on npm without `starciContent` (published
before it existed) is still judged by its recorded commit, with `--base <commit>` (CI passes its plan's base). `--execute` publishes a dependency before its dependent.
npm is published once per release train, for prod only; lanes and app dev run on the local registry and never wait for it
(`starci npm publish-local`, contexts/project/cicd.md "Dev and prod"). npm is public and permanent: CI publishes the versions a green push raised, with no one's OK; a `--execute` from a
workstation (the fallback when CI cannot) shows the plan and gets the owner's OK for exactly those packages and versions every time,
then publishes. It publishes from a clean commit on the remote main and reads each version back; `PUBLISH_NOT_CONFIRMED`
means the registry does not show it yet.

## CI gate

`requireCi` in [contexts/checks/quality.yaml](../../../contexts/checks/quality.yaml) lists the actions that wait for a green CI
of their commit (`release.cut`, `release.publish`, `deploy.prod`; the file names which apply). They refuse `CI_NOT_GREEN`
until `check ci` of that commit is green. Wait for CI; never route around the gate.

Report the pushed commit, the tag, the published versions and the CI verdict, saying so when CI is still
pending. A local green check is not a CI verdict.
