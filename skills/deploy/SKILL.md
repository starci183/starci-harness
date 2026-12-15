---
name: deploy
description: Deploy an approved release tag to one declared application unit and verify the result.
disable-model-invocation: true
---

# Deploy one unit

1. Read [the load order](../../contexts/README.md), [StarCi](../starci/SKILL.md), the tag's whole stack declaration,
   the unit's declared runbook and its key roster. Confirm the owner's repository, tag, environment, stack and operation.
   Verify the tag commit, green CI verdict, image references, promotion prerequisites and pause state against
   [the pipeline](../../contexts/project/cicd.md#the-pipeline-graph). Check for an existing deployment before dispatch.
2. Follow [Deploy targets](../../contexts/project/edition.md#deploy-targets) and the unit's runbook. For automatic
   delivery follow the existing job. For manual k3s delivery notify the owner, check the active login against
   `deploy.dispatch.actors` and run from the app checkout with the approved inputs:

   ```sh
   gh workflow run k3s-deploy.yml --ref "$tag" -f environment="$env" -f stack="$stack" -f operation=deploy -f tag="$tag"
   ```

3. Match the run's actor, tag and SHA. Inspect preflight, migration and seed hooks, revision, rollout and every
   declared HTTP check. If a chart declares workloads, an empty readiness list proves nothing. Verify the expected
   names and versions using the unit's supported checks. Report missing evidence. On failure check the rollback
   result and migration state before retrying. Follow [Database migrations](../../contexts/project/cicd.md#database-migrations).
4. For approved follow-up operations use the app's own workflow and runbook. Review infrastructure plans before
   apply and enforce the approved limits on the exact plan applied. For credential changes use
   [managed VPS](../../contexts/harness/managed-vps.md) primitives and the declared member. Keep values on the server,
   land ciphertext through a lane, prove the new access works before retiring the old identity and report only
   non-secret evidence. Record run links, live revision, HTTP results and unresolved steps.
