import { runSteps, sessionFor } from "../../core/infra/fleet.js"
import { locateFleetInfra, loadVpsPolicy } from "../../core/infra/policy.js"
import { serviceDownPlan, serviceNames } from "../../core/infra/services.js"
import { ownerStore } from "../../core/infra/sealed.js"
import { canonicalService, loadHostRoles, roleService } from "../../core/services/host-roles.js"
import { LOCAL } from "../../core/services/machines.js"
import { EXECUTE, OWNER, planResult } from "../../core/vps/shared.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { localSession } from "./up-monitor.js"
import { serviceScope } from "./up-services.js"

/** The shared service (infra/vps/services) a name means: its own name, or the role service that runs it. Anything else is not removed by a command. */
export const sharedName = (name: string): string => {
    const infraDir = locateFleetInfra()
    if (serviceNames(loadVpsPolicy(infraDir), infraDir).includes(name)) return name
    const catalog = loadHostRoles()
    const id = canonicalService(catalog, name)
    const remote = roleService(catalog, id).on.remote
    if (remote?.via !== "vps-service") throw new Refusal("VPS_DOWN_NOT_SHARED", `${id} is no shared service (${remote?.via ?? "no placement"}): vps down removes one stack of infra/vps/services and nothing else; nothing was changed`)
    return remote.name
}

export const vpsDownVerb = defineVerb({
    path: ["vps", "down"],
    summary: "remove one shared service (infra/vps/services) from a server, or with the id local from this machine's swarm: its stack goes, its model volume, its network and its key's secrets stay, so `vps up` serves again at once; no other stack is removed; a dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-down",
    flags: {
        id: { kind: "string", summary: "the server id (its .config/vps/servers/<id>.yaml), or local", required: true, positional: true },
        service: { kind: "string", summary: "the shared service (embeddings, or the role service that runs it: starci.embed)", required: true },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const scope = serviceScope(flags.id === LOCAL ? undefined : flags.id, sharedName(flags.service))
        const plan = serviceDownPlan(scope.service, scope.target)
        if (!flags.execute) return planResult(plan, undefined)
        const session = scope.server === undefined ? localSession() : await sessionFor(scope.policy, scope.server, await ownerStore())
        try {
            return planResult(plan, await runSteps(scope.policy, session, plan.steps, {}, context.progress))
        } finally {
            session.close()
        }
    },
})
