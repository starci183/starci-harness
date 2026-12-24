# Package edits

Whenever a new product-agnostic runtime concept arises across apps, birth it directly as a reusable `@starci/<name>` package in
`packages/<name>` (with its own `node:test` specs, exact stack pins, and a thin glue module in each app that parses settings and registers the module), following the same tier 1 branch and local-registry flow below — never write general runtime boilerplate inside one app first or duplicate it across app repositories ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-22).

Fix package defects in the package itself. Use a [tier 1 branch](../checks/README.md#tier-1-a-branch) in the harness repository.

1. Open a [harness lane](lanes.md) for the package edit.
2. Edit and commit there. Bump only the package you changed, in the lane's last commit; a
   package that requires it moves only when it needs the new API. Its CHANGELOG gets a `## <version>` section: one line for
   what changed, and `App follow-up:` with the edit an app has to make, or `none`.
3. Publish the changed package to the local registry, the one build a branch takes, and install it in the app (below).
4. Hand the lane and commit to the person responsible for landing it.

After a change to a package's dependencies, `starci check publish-shape`
refuses a `file:`, `link:` or `workspace:` specifier and a private sibling that would ship.

For package proof, run the package's own typecheck, lint and specs (`npm test`) in `packages/<name>` of the lane.
Use the [check tiers](../checks/README.md) to decide when to run it. The lane lands on dev, and the [CI train](../checks/README.md#tier-3-ci)
promotes and publishes the new version. Update the consumer's pin only for the edited package.

## The local registry: an urgent package change is used at once

An app uses an unreleased package edit (`@starci/hfs`, the CLI, a canon, the Grammar) at once, through one route: the npm
registry on 127.0.0.1:4873, installed like npm. There is no other way: nothing is linked or copied into an app's
`node_modules`, so every checkout, verify and walk runs the package its lockfile names. The registry is the service
`local-registry` of the host stack `starci` ([infra/host/services.yaml](../../infra/host/services.yaml); compose file and config in [infra/host/stack/](../../infra/host/stack/),
storage in the named volume `starci-local-registry-storage`, which outlives the container): `starci host up local-registry` starts it alone, `starci host up --stack starci` with the rest of the stack, `starci host doctor`
reports it, `starci host down local-registry` stops it, and `starci npm publish-local --execute` runs that same `host up` when it does
not answer. A registry that answers is left as it is ([cli/README.md](../../cli/README.md) "A local registry").

The flow, in order:

1. In the package edit's worktree, `starci npm publish-local --execute --cwd <worktree>` builds the packages the branch changed
   (or the ones `--package` names) and publishes each under the version committed in git (`1.2.3` stays `1.2.3`), so the pins, the
   peer ranges (a canon's `~6.2.0` of `@starci/hfs`) and the check-cache keys are the ones npm's build has. Two contents never share a
   version: a version npm does not serve is published, one npm serves is published only when npm's copy carries the same `starciSource`
   digest, and any other is refused `PUBLISH_LOCAL_VERSION_TAKEN` (raise the version, as every package edit
   does). A rebuild of the same version replaces the registry's copy (an unpublish, then the publish).
   A copy of the CLI pins each sibling at the version of the same run, else at the one the registry serves; it is published only after the packed copy, installed alone from the
   registry, runs `starci explain` and loads its late imports (`CLI_PACK_BROKEN`). So a CLI that needs a new `@starci/hfs` is published with it: `--package cli --package packages/hfs`.
   The publish also judges its peer line against what the registry lists (`core/deps/peer-line.ts`): a published version that a
   sibling peers (`@starci/hfs`, peered by both canons and the Grammar lint) with no release of that sibling admitting it, listed or
   published in the same run, is refused `PUBLISH_LOCAL_PEER_ORPHAN`, and so is a sibling published with it whose range excludes it;
   an app on that version would fail `npm ci` with ERESOLVE. A published range that excludes the newest release the registry lists
   of the package it peers (a Grammar patch cut on an older hfs minor) is warned `PUBLISH_LOCAL_PEER_LINE`. Every hfs minor cuts
   both canons and the Grammar family with it ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-20).
2. In the app, `starci npm install-local <package>... --execute` installs the version each named package was last published under, like npm:
   every requirement of it in the app's manifests is raised to that version (an `overrides` entry for a package only another
   package requires, hfs through `starci-harness`; the CLI is named `starci-harness`), the package's lock entries are dropped so npm
   resolves them again, and the command names the registry for `@starci` (and for `starci-harness`, the one unscoped package, an explicit
   `--registry`) alone, never as npm's default and never in an `.npmrc`. `install-local.json` in the untracked tool cache of the app
   (slot `app.tool-cache`) records the pins it replaced.
3. The app verifies the change with `starci app check` (`--env local`, the default). Each published build carries a source digest, so the
   check cache a run on it writes holds the keys of the npm build of the same source and survives step 4; the pins whose lock entry
   resolved from the registry are listed `LOCAL, REPORT ONLY` and the run ends `green for local (not pushable)`
   ([check-cache.md](../project/check-cache.md) "The operating procedure"). The pre-push hook, CI and the release check (`app check --release`) run `--env prod`,
   which blocks on them.
4. Before a commit to main or a prod cut (on `dev` and lane branches of an app declaring `deps.devAllowsLocalRegistry`, the local pins are
   committed as they are: local first, a lane never waits for npm), `starci npm install-local --restore` puts the recorded npm pins back, drops every lock entry resolved on this
   machine and reinstalls from npmjs with the registry named on the command, so the lockfile's `resolved` and `integrity` are npm's (a
   version the local build shared included). GitHub CI cannot reach 127.0.0.1 and installs npm's tarballs, so the push gate (`starci app check --push-refs`) refuses a
   lockfile or `.npmrc` that names the registry (`DEPS_LOCAL_REGISTRY_COMMITTED`), a lockfile that holds a `@starci` package or
   `starci-harness` at a version npm serves with another integrity (`DEPS_LOCK_INTEGRITY`), and a pin only the registry holds
   (`DEPS_PIN_UNPUBLISHED`). A pin on a workspace package of the app's own repository (a member of the root `workspaces` globs, named by its
   manifest) at exactly that member's version is not unpublished: `npm ci` links it (`"link": true` in the committed lockfile), so the
   workspace satisfies the pin and the urgent push can put the commit on main; the member still publishes through the normal release. A
   pin on a member at another version, a lock that installs the name from a registry, and a name that is no member and not on npm stay refused.
   **Dev-only local pins**: an app that
   declares `"deps": { "devAllowsLocalRegistry": true }` in its committed `hfs.json` may commit exact local-registry pins and their lockfile
   entries to `dev` and to lane branches (which land on dev). On such a push, `starci app check --push-refs "<the pre-push hook's stdin>"`
   accepts `DEPS_PIN_UNPUBLISHED` for an exact version the local registry (127.0.0.1:4873) serves, `DEPS_LOCAL_REGISTRY_COMMITTED` for
   references to that registry only, and `DEPS_LOCK_INTEGRITY`, and prints one `dev-local:` note naming them. A push with any other ref
   (main, a release branch, a tag), `release push`, `app release` and a prod deploy pass no dev target and keep refusing:
   a prod cut holds npm versions, so `starci npm install-local --restore` still comes before the release. No environment variable widens it.
   GitHub's runners cannot reach 127.0.0.1, so CI could only fail at `npm ci`: a landing on dev (a lane, a batch, a hotfix, `starci dev promote`) whose
   lockfile names a registry of this machine puts `[skip ci]` in its commit, says so and watches no run. The first landing with npm pins runs CI again.
5. CI publishes to npm once per release train, for prod only ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-20); it never gates the
   app's verification nor a lane. At the prod cut the app pins npm versions ONCE: each local pin is bumped to the version npm serves.

It is no publication: nothing in the registry reaches npm.

### An app's own packages

An app puts its own workspace packages on the same registry (the nivoos SDK, CLI and provider templates of a business repository, [project/business-repo.md](../project/business-repo.md)). It declares them in `hfs.json`, as
package folders relative to the app root: `"publishes": ["packages/nivoos-sdk", "packages/nivoos-cli", "packages/provider-templates"]` (validated by `@starci/hfs runtime/scripts/hfs/declaration-shape.mts`).
`starci npm publish-local --execute` in that app publishes exactly those packages, under the rules above: the committed version, the `starciSource` digest, `PUBLISH_LOCAL_VERSION_TAKEN` when npm
serves the version with other content, and the registry brought up by the same `host up local-registry`. Each is built in its dependency order (`npm run build` in its folder, after the app's one `npm ci` at its root,
`PUBLISH_LOCAL_NOT_INSTALLED` otherwise). `--package <folder|name>` narrows the run to declared packages; a package the app has but does not declare is refused `PUBLISH_LOCAL_UNDECLARED` by name, a declared folder that
is no package or is private `PUBLISH_LOCAL_DECLARATION_BAD`, and a repository that is neither the harness nor declares `publishes` `PUBLISH_LOCAL_NOT_HARNESS` (the message names the key). Their names are `@starci/*`, so a consumer
repository installs them as it installs a harness package: `starci npm install-local nivoos-sdk --execute` (and `--restore` before a commit). Each carries its source digest, so the consumer's check cache stays portable
(`localReasonOf` of `@starci/hfs cache/fingerprint.mts`: a package with a source digest that is not linked is portable). Publishing to npm stays `release publish` on remote main (`PUBLISH_NOT_ON_REMOTE_MAIN`); this is the local registry only.

## Grammar edits are content only

A Grammar edit changes content: a component, its CSS, its props, a story for a state it newly renders, the component's row in [contract.yaml](../grammar/contract.yaml) and its section in the family's context ([prove-and-review](../update/grammar/prove-and-review.md)). Its proof is
the package's `typecheck`, its static checks (`check:*`), its literal lint and `build` (`npm test` runs exactly those), and its stories and contract, read in review. The lint is ESLint and Stylelint config
(`eslint.config.ts`, `stylelint.config.ts`): a component or stylesheet holds no hardcoded colour, radius, type size, shadow,
motion, opacity or off-scale spacing, and reads a token or a ramp of `src/common/ramps.css`. It adds no spec, test, snapshot, test folder, test helper or test-runner config ([proof](../ui/proof.md) GRAMMAR-NO-TESTS; the shape gate slot `never.grammar-tests` refuses one) and no screenshot (`never.grammar-shots`);
it runs no DNA measurement locally; it bumps and re-pins only `@starci/grammar`. Its look is proven by its stories and contract, read by the reviewer and the
owner, never by a picture; the DNA gate is run on demand ([checks/README.md](../checks/README.md#tier-3-ci)), and a defect is fixed in the component, and the rule changes only if the rule was wrong. Apps on the Grammar keep no
front-end tests either (`SHARED-TEST-1`).

Other packages keep their specs ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-2, from which the Grammar alone is exempt): a rule change is written with the
spec that holds it, and CI runs it.
