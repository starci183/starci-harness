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

1. Record the scope per [wave](../../contexts/authority/wave.md). Check the diff from remote main through the chosen
   commit on dev, the root version, the published dependency pins and the absence of a conflicting tag. Use a clean
   release checkout detached at that commit, separate from the running app. Follow
   [Dev and prod](../../contexts/project/cicd.md#dev-and-prod) for the install and npm pins.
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

Follow PROJECT-BRANCH-3 for the fixed cut, checks and dev reconciliation, and
[the release reference](../starci/references/release.md) for push, CI and publication under
[CONTRIB-20](../../CONTRIBUTING.md#contrib-20-publishing-is-cis). The push and its publication are routine once the checks are green ([rule 5](../../contexts/harness/rules.md)): no one's OK is awaited.
