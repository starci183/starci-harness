import { join } from "node:path"
import { stateBase } from "../state/ledger.js"
import type { DesiredFile } from "./drift.js"
import { inventoryDir, loadServer, loadVpsPolicy } from "./policy.js"
import type { ManagedServer, VpsPolicy } from "./policy.js"
import { chooseModel, loadService, renderService, selectServiceComponents, serviceBudget, serviceDesiredFiles, serviceImages, serviceUpPlan } from "./services.js"
import type { ChosenModel, ServiceBudget, ServiceRender, ServiceTarget, SharedService } from "./services.js"
import type { VpsPlan } from "./plan.js"

/** The policy, the catalog entry and where it runs, for one run of the verb. */
export interface Scope {
    readonly infraDir: string
    readonly policy: VpsPolicy
    readonly service: SharedService
    readonly server: ManagedServer | undefined
    readonly target: ServiceTarget
}

/** The rendered service of one run, and the plan that puts it up. */
export interface RenderedUp {
    readonly selected: readonly string[]
    readonly model: ChosenModel | null
    readonly budget: ServiceBudget
    readonly images: Readonly<Record<string, string>>
    readonly render: ServiceRender
    readonly base: string
    readonly plan: VpsPlan
}

/** What a run renders: the components the server file turns on, the model, the budget, the images, the files under `base` and the plan; nothing is written. */
export const renderUp = (scope: Scope, acknowledgeReindex: boolean): RenderedUp => {
    const { service, server, target } = scope
    const choice = server?.services?.[service.name]
    const selected = selectServiceComponents(service, choice?.components ?? {})
    const model = chooseModel(service, choice?.model, acknowledgeReindex)
    const budget = serviceBudget(service, selected, model)
    const images = serviceImages(service, selected, scope.infraDir)
    const render = renderService(service, selected, images, model)
    const base = target.kind === "local" ? join(stateBase(), "services", service.name, "stack").replaceAll("\\", "/") : `/opt/starci/services/${service.name}`
    return { selected, model, budget, images, render, base, plan: serviceUpPlan(service, target, render, budget, model, base) }
}

/**
 * The files a run of the shared service writes on the server before it redeploys, rendered and never written: `vps up` compares them with the
 * server's for its config drift (shared/infra/drift.ts).
 */
export const serviceDesired = (infraDir: string, id: string, name: string, acknowledgeReindex = false): DesiredFile[] => {
    const policy = loadVpsPolicy(infraDir)
    const server = loadServer(policy, id, inventoryDir(policy))
    const scope: Scope = { infraDir, policy, service: loadService(policy, infraDir, name), server, target: { kind: "server", server } }
    const { render, base } = renderUp(scope, acknowledgeReindex)
    return serviceDesiredFiles(scope.service, render, base)
}
