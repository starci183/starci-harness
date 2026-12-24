import { runPlan } from "../../shared/infra/fleet.js"
import { swarmInitPlan } from "../../shared/infra/plan.js"
import { ownerStore } from "../../shared/infra/sealed.js"
import { planResult, scopeOf } from "./shared.js"
import type { VerbResult } from "../../shared/verb.js"

/** A one-manager Docker swarm on the server, advertised on its address, with the shared overlay network: the step `vps up` takes before any swarm stack. */
export const upSwarm = async (id: string, execute: boolean, progress: (line: string) => void): Promise<VerbResult<unknown>> => {
    const scope = scopeOf(id)
    const plan = swarmInitPlan(scope.policy, scope.server)
    if (!execute) return planResult(plan, undefined)
    return planResult(plan, await runPlan(scope.policy, scope.server, await ownerStore(), plan, {}, progress))
}
