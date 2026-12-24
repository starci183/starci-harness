---
name: release
description: Cut an app release from green dev and follow tag CI, or run the harness release train.
disable-model-invocation: true
---

# Release

Read [the load order](../../contexts/README.md), [StarCi](../starci/SKILL.md) and
[the branch rules](../../contexts/project/branches.md). Identify the repository, scope, version and source commit; a release of green checks is routine and waits for no one's yes ([rule 5](../../contexts/harness/rules.md)).
Check remote refs and existing runs before resuming. Reuse a completed step only for the same commit.

## App

An app releases by itself (PROJECT-BRANCH-1 item 6): once the CI of a landed dev commit is green, the dev CI watcher runs
`starci app auto-release --execute`, which releases dev's untagged `package.json` version through the two steps below in a worktree at dev's tip, and its
tag CI deploys every `deploy.auto` environment. To release, a lane raises the version; following it is reading the watcher's log
(`<lanes>/_land-status/_dev-ci/<sha>.log`) and the tag CI. The steps below are that release by hand, for when the watcher cannot run it:

1. Record the scope per [wave](../../contexts/checks/README.md#tier-2-a-wave). Check the diff from remote main through the chosen
   commit on dev, the root version, the published dependency pins and the absence of a conflicting tag. Use a clean
   release checkout detached at that commit, separate from the running app. Follow
   [Dev and prod](../../contexts/project/cicd.md#dev-and-prod) for the install and npm pins.
   Prepare the clean checkout before the manual release check, as `inAppWorktree` does for auto-release. After installation,
   run the declared scripts in [prepareTree order](../../cli/src/core/dependencies/prepare-tree.ts), `codegen` then `build:modules`,
   each with the pinned CLI (`starci npm run <script>`, with `--kind` when the refusal asks for one; skip a script the package does not have). Stop on failure.
   Lint reads generated types during cache warm-up, before the typecheck can generate missing outputs.
2. From that checkout use its pinned CLI. Run `npx --no-install starci app check --release --execute`.
   Follow [the cache procedure](../../contexts/project/check-cache.md#the-operating-procedure). On refusal fix the
   cause in a lane and reselect the commit. Verify any cache commit contains only generated records and
   the annotated version tag resolves to the checked HEAD.
3. Check the ancestry required by PROJECT-BRANCH-1 and run `npx --no-install starci app release push --execute`.
   Verify remote main and the peeled tag against HEAD. Track the tag's CI run by SHA and ref through its verdict,
   including preflight and image publication where declared. Report the commit, tag, run and result.
4. An environment with `deploy.auto` deploys from the tag run itself: follow its deploy job to green. Any other unit
   is deployed by [deploy](../deploy/SKILL.md), also routine once the tag is green ([rule 5](../../contexts/harness/rules.md)).

## Harness

The train runs by itself (PROJECT-BRANCH-3 item 4): a green `ci` of dev starts promote.yml (`starci release promote --execute`: the release check,
the release record, `release push`'s judgements, main fast-forwarded), main's green `ci` publishes, and publish.yml's back-merge job brings main back
into dev; no one's OK is awaited ([rule 5](../../contexts/harness/rules.md)). Following it is reading its runs (`gh run list --workflow promote.yml`,
then `starci check ci --sha <main's commit>`), and a red one is a failure to fix in a lane on dev, never a step to take by hand. Only when CI cannot
run the train, follow [the release reference](../starci/references/release.md) for the push, CI and publication by hand under
[CONTRIB-20](../../CONTRIBUTING.md#contrib-20-publishing-is-cis).
