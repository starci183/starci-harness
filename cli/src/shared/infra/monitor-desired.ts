import { join } from "node:path"
import { stateBase } from "../state/ledger.js"
import { heldLine, registeredRoots, routableAlerts, serverAlerts, serverRecipientOf } from "../../core/infra/alerts.js"
import type { ServerAlerts } from "../../core/infra/alerts.js"
import { loadMonitorComponents, monitorBudget, monitorDir, monitorImages, monitorUpPlan, renderMonitor, selectComponents } from "../../core/infra/monitor.js"
import type { MonitorRender, MonitorTarget, StackName } from "../../core/infra/monitor.js"
import type { VpsPlan } from "../../core/infra/plan.js"
import { inventoryDir, loadServer, loadVpsPolicy } from "../../core/infra/policy.js"
import type { ManagedServer, VpsPolicy } from "../../core/infra/policy.js"

/** What `vps up` renders for a server (or the local swarm): the components, their budget, the alert bots, the files and the plan. */
export interface MonitorRun {
    readonly policy: VpsPolicy
    readonly server: ManagedServer | undefined
    readonly selected: readonly string[]
    readonly budget: ReturnType<typeof monitorBudget>
    readonly alerts: ServerAlerts
    readonly held: readonly string[]
    readonly render: MonitorRender
    readonly base: string
    readonly plan: VpsPlan
}

/**
 * Renders the monitoring stack exactly as `vps up` deploys it, writing nothing: the server file's components with the run's toggles, the
 * alert bots of the registered checkouts (and `apps`), the files under /opt/starci/monitor (the local swarm: the state base). `vps up`
 * reads its files for the config drift (vps/drift.ts) and hands an update to stackUp. `kind` names the stack: the CI stack (up-ci.ts)
 * renders its own components file under /opt/starci/ci, reads no server-file toggle and no alert bot.
 */
export const monitorRunFor = (infraDir: string, id: string | undefined, toggled: { readonly with: readonly string[]; readonly without: readonly string[]; readonly apps: readonly string[] }, kind: StackName = "monitor"): MonitorRun => {
    const policy = loadVpsPolicy(infraDir)
    const server = id === undefined ? undefined : loadServer(policy, id, inventoryDir(policy))
    const target: MonitorTarget = server === undefined ? { kind: "local" } : { kind: "server", server }
    const components = loadMonitorComponents(policy, infraDir, kind)
    const toggles = { ...(kind === "monitor" ? (server?.monitor?.components ?? {}) : {}), ...Object.fromEntries(toggled.with.map((name) => [name, true])), ...Object.fromEntries(toggled.without.map((name) => [name, false])) }
    // The alert bots are read first: the monitor bot runs by default only when an app on the server has one ready.
    const found: ServerAlerts = server === undefined || kind !== "monitor" ? { bots: [], lacking: [] } : serverAlerts(server.projects, [...toggled.apps, ...registeredRoots()], serverRecipientOf(server.id, infraDir))
    const selected = selectComponents(components, toggles, found.bots.length > 0)
    const budget = monitorBudget(components, selected)
    const alerting = selected.includes("alertmanager") && server !== undefined
    // A bot that has only its owner username is connected by the monitor bot; with it off, that bot is held by name.
    const alerts: ServerAlerts = alerting ? routableAlerts(found, selected.includes("monitor-bot")) : { bots: [], lacking: [] }
    const heldText = alerting ? heldLine(alerts) : null
    const held = heldText === null ? [] : [`  note: ${heldText}`]
    const render = renderMonitor(policy, monitorDir(policy, infraDir, kind), components, selected, monitorImages(components, selected, infraDir), { target, alertBots: alerts.bots }, kind)
    const base = target.kind === "local" ? join(stateBase(), kind, "stack").replaceAll("\\", "/") : `/opt/starci/${kind}`
    return { policy, server, selected, budget, alerts, held, render, base, plan: monitorUpPlan(policy, target, render, budget, base, kind) }
}
