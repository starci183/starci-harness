---
name: deploy
description: Deploy a green release tag to one declared application unit and verify the result.
disable-model-invocation: true
---

# Deploy one unit

1. Read [what a release needs](../../contexts/constraints/release.yaml), [StarCi](../starci/SKILL.md), the tag's whole stack declaration,
   the unit's declared runbook and its key roster. Resolve the repository, tag, environment, stack and operation from the
   request and the state; a deploy of a green tag is routine and waits for no one's yes ([rule 5](../../contexts/harness/rules.md)).
   Only an operation that is no deploy of a release (a data restore, a rollback over a loss window) waits for the owner.
   Verify the tag commit, green CI verdict, image references, promotion prerequisites and pause state against
   [the pipeline](../../contexts/project/cicd.md#the-pipeline-graph). Check for an existing deployment before dispatch.
2. Follow [Deploy targets](../../contexts/project/production.md#deploy-targets) and the unit's runbook. For automatic
   delivery follow the existing job. A Swarm unit deployed by hand is `starci app stack deploy --env <env> --tag <tag>`,
   a dry run until `--execute`. For manual k3s delivery check the active login against
   `deploy.dispatch.actors` and run from the app checkout with the resolved inputs (a unit that also declares `deploy.auto`
   needs no manual run: its tag run deploys it):

   ```sh
   gh workflow run k3s-deploy.yml --ref "$tag" -f environment="$env" -f stack="$stack" -f operation=deploy -f tag="$tag"
   ```

3. Match the run's actor, tag and SHA. Inspect preflight, migration and seed hooks, revision, rollout and every
   declared HTTP check, and the expected workload names and versions
   ([Deploy targets](../../contexts/project/production.md#deploy-targets)). Report missing evidence. On failure check the rollback
   result and migration state before retrying. Follow [Database migrations](../../contexts/project/cicd.md#database-migrations).
4. For approved follow-up operations use the app's own workflow and runbook. Review infrastructure plans before
   apply and enforce the approved limits on the exact plan applied. For a credential change follow
   [PROJECT-STACKS-5](../../contexts/project/secrets.md#project-stacks-5-secrets-are-sealed-granted-least-and-never-regenerated) with
   the [managed VPS](../../contexts/harness/managed-vps.md) primitives and the declared member. Record run links, live revision, HTTP results and unresolved steps.
