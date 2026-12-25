import { join } from "node:path"
import { stateBase } from "../state/ledger.js"
import { ciBudget, ciDir, ciImages, ciUpPlan, loadCiComponents, renderCi, selectComponents } from "./ci-stack.js"
import type { CiRender, CiTarget } from "./ci-stack.js"
import type { VpsPlan } from "./plan.js"
import { inventoryDir, loadServer, loadVpsPolicy } from "./policy.js"
import type { ManagedServer, VpsPolicy } from "./policy.js"

/** What `vps up` renders of the CI stack for a server (or the local swarm): the components, their budget, the files and the plan. */
export interface CiRun {
    readonly policy: VpsPolicy
    readonly server: ManagedServer | undefined
    readonly selected: readonly string[]
    readonly budget: ReturnType<typeof ciBudget>
    readonly render: CiRender
    readonly base: string
    readonly plan: VpsPlan
}

/**
 * Renders the CI stack exactly as `vps up` deploys it, writing nothing: the components with the run's toggles and the files under
 * /opt/starci/ci (the local swarm: the state base). `vps up` reads its files for the config drift (vps/drift.ts).
 */
export const ciRunFor = (infraDir: string, id: string | undefined, toggled: { readonly with: readonly string[]; readonly without: readonly string[] } = { with: [], without: [] }): CiRun => {
    const policy = loadVpsPolicy(infraDir)
    const server = id === undefined ? undefined : loadServer(policy, id, inventoryDir(policy))
    const target: CiTarget = server === undefined ? { kind: "local" } : { kind: "server", server }
    const components = loadCiComponents(policy, infraDir)
    const selected = selectComponents(components, { ...Object.fromEntries(toggled.with.map((name) => [name, true])), ...Object.fromEntries(toggled.without.map((name) => [name, false])) })
    const budget = ciBudget(components, selected)
    const render = renderCi(policy, ciDir(policy, infraDir), components, selected, ciImages(components, selected, infraDir), target)
    const base = target.kind === "local" ? join(stateBase(), "ci", "stack").replaceAll("\\", "/") : "/opt/starci/ci"
    return { policy, server, selected, budget, render, base, plan: ciUpPlan(policy, target, render, budget, base) }
}
