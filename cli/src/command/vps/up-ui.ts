import { runPlan } from "../../core/infra/fleet.js"
import { uiUpPlan } from "../../core/infra/plan.js"
import { ownerStore } from "../../core/infra/sealed.js"
import { pinsOf, planResult, scopeOf } from "../../core/vps/shared.js"
import type { VerbResult } from "../../shared/verb.js"

/** The Swarm UI (Portainer CE and its agent, digests pinned in contexts/package/stack/pins.yaml), published on no port; `vps domain add <id> <sub> --to ui` opens it. */
export const upUi = async (id: string, execute: boolean, progress: (line: string) => void): Promise<VerbResult<unknown>> => {
    const scope = scopeOf(id)
    const plan = uiUpPlan(scope.policy, scope.server, pinsOf(scope))
    if (!execute) return planResult(plan, undefined)
    return planResult(plan, await runPlan(scope.policy, scope.server, await ownerStore(), plan, {}, progress))
}
