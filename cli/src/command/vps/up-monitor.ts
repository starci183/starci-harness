import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { stateBase } from "../../shared/state/ledger.js"
import { configDir } from "../../core/services/machines.js"
import { heldLine, registeredRoots, routableAlerts, serverAlerts, serverRecipientOf } from "../../core/infra/alerts.js"
import type { ServerAlerts } from "../../core/infra/alerts.js"
import { runPlan, runSteps } from "../../core/infra/fleet.js"
import { loadMonitorComponents, monitorBudget, monitorDir, monitorImages, monitorUpPlan, MONITOR_SECRETS, renderMonitor, selectComponents } from "../../core/infra/monitor.js"
import type { MonitorRender, MonitorSecret, MonitorTarget, StackName } from "../../core/infra/monitor.js"
import type { VpsPlan } from "../../core/infra/plan.js"
import { inventoryDir, loadServer, loadVpsPolicy, locateFleetInfra } from "../../core/infra/policy.js"
import type { ManagedServer, VpsPolicy } from "../../core/infra/policy.js"
import { ownerStore } from "../../core/infra/sealed.js"
import type { SealedStore } from "../../core/infra/sealed.js"
import { remoteInput } from "../../core/infra/ssh.js"
import type { SshSession } from "../../core/infra/ssh.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { EXECUTE, OWNER, planResult, requireAction } from "../../core/vps/shared.js"
import type { VpsData } from "../../core/vps/shared.js"

/** The keys of the sealed file (the server's <id>.enc.yaml, or the local one) that hold the generated secrets of the monitoring and CI stacks. */
const SEALED_KEYS: Readonly<Record<MonitorSecret, string>> = {
    grafana: "monitorGrafanaAdminPassword",
    glitchtipDb: "monitorGlitchtipDbPassword",
    glitchtipKey: "monitorGlitchtipSecretKey",
    jenkins: "ciJenkinsAdminPassword",
}

/** The sealed file of the local swarm's generated secrets of a stack: `.config/vps/<kind>/local.enc.yaml`, never tracked. */
const localSealedFile = (kind: StackName): string => join(configDir(), "vps", kind, "local.enc.yaml")

/** The bash of this machine for the local swarm: Git for Windows' on win32 (never WSL's), bash elsewhere. */
export const localBash = (): string => {
    if (process.platform !== "win32") return "bash"
    const git = join(process.env.ProgramFiles ?? "C:/Program Files", "Git", "bin", "bash.exe")
    if (!existsSync(git)) throw new Refusal("VPS_MONITOR_LOCAL_BASH", `the local swarm's steps run in Git for Windows' bash, not found at ${git}`)
    return git
}

/** The steps of the local swarm run as a local bash, the same scripts as on a server. */
export const localSession = (): SshSession => {
    const bash = localBash()
    return {
        run: (remote) => captureTool(bash, ["-s"], process.cwd(), { input: remoteInput(remote), timeoutMs: remote.timeoutMs }),
        close: () => undefined,
    }
}

/** Opens the generated secrets of a sealed file, making and sealing each one the stack reads for the first time. */
const generatedSecrets = (store: SealedStore, file: string, kinds: readonly MonitorSecret[]): Partial<Record<string, string>> => {
    const sealed = existsSync(file) ? store.open(file) : {}
    const out: Record<string, string> = {}
    const made: Record<string, string> = {}
    for (const kind of kinds) {
        const key = SEALED_KEYS[kind]
        const value = sealed[key] ?? ""
        out[MONITOR_SECRETS[kind]] = value === "" ? (made[key] = randomBytes(24).toString("base64url")) : value
    }
    if (Object.keys(made).length > 0) {
        mkdirSync(dirname(file), { recursive: true })
        store.write(file, made)
    }
    return out
}

/** What `vps monitor up` (or `vps ci up`) renders for a server (or the local swarm): the components, their budget, the alert bots, the files and the plan. */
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
 * Renders the monitoring stack exactly as `vps monitor up` deploys it, writing nothing: the server file's components with the run's toggles, the
 * alert bots of the registered checkouts (and `apps`), the files under /opt/starci/monitor (the local swarm: the state base). `host up --host`
 * reads its files for the config drift (vps/drift.ts) and hands an update to the verb itself. `kind` names the stack: the CI stack (vps/ci.ts)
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

/**
 * Runs a rendered stack's plan: a dry run prints it; with `execute` the secrets it reads are opened (each made and sealed the first time), then
 * the steps run on the server over its login, or on this machine's swarm. The one run of `vps monitor up` and `vps ci up`.
 */
export const stackUp = async (run: MonitorRun, kind: StackName, execute: boolean, progress: (line: string) => void): Promise<VerbResult<VpsData>> => {
    const { policy, server, selected, budget, alerts, held, render, plan } = run
    const data = { budget, components: selected, alerts: { bots: alerts.bots.map((bot) => `${bot.project}/${bot.env}`), held: alerts.lacking } }
    if (!execute) {
        const result = planResult(plan, undefined, held)
        return { ...result, data: { ...result.data, ...data } }
    }
    const store = await ownerStore()
    const secrets: Partial<Record<string, string>> = generatedSecrets(store, server?.sealedFile ?? localSealedFile(kind), render.secrets)
    const outcomes = server === undefined ? await runSteps(policy, localSession(), plan.steps, secrets, progress) : await runPlan(policy, server, store, plan, secrets, progress)
    const result = planResult(plan, outcomes, held)
    return { ...result, data: { ...result.data, ...data } }
}

/**
 * `starci vps monitor up <id> [--with <component>] [--without <component>] [--execute]`, or `up --local`: the shared monitoring stack of a
 * managed server (or of this machine's swarm) with the components its file turns on; a dry run prints the plan and the memory budget.
 */
export const vpsMonitorVerb = defineVerb({
    path: ["vps", "monitor"],
    summary: "`monitor up <id>` (or `up --local`): deploy the shared monitoring stack of a managed server (infra/vps/monitor/components.yaml: Prometheus, Alertmanager to each app's own Telegram bot (monitoring.alerts; held behind a null receiver until one is ready), the two-way monitor bot when an app has a bot ready, Grafana, Loki, Alloy, node-exporter, cAdvisor, a read-only socket proxy, and the optional components its file turns on), digests pinned, with its memory budget; a dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-monitor",
    flags: {
        action: { kind: "string", summary: "up", required: true, positional: true },
        id: { kind: "string", summary: "the server id (its .config/vps/servers/<id>.yaml); omitted with --local", positional: true },
        local: { kind: "boolean", summary: "the swarm of this machine (Docker Desktop) instead of a server: the same components, doors on localhost, no alert sent" },
        with: { kind: "list", summary: "a component to turn on for this run, beside the server file's monitor.components (repeat)" },
        without: { kind: "list", summary: "a component to turn off for this run (repeat)" },
        app: { kind: "list", summary: "an app checkout whose alert bots (environments.<env>/<stack>.monitoring.alerts) this server's Alertmanager reads, beside the checkouts registered with this harness (repeat)" },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        requireAction(flags.action, ["up"], "monitor")
        if (flags.local === (flags.id !== undefined)) throw new UsageError("starci vps monitor up takes a server id or --local, one of them")
        return stackUp(monitorRunFor(locateFleetInfra(), flags.id, { with: flags.with, without: flags.without, apps: flags.app.map((dir) => resolve(context.cwd, dir)) }), "monitor", flags.execute, context.progress)
    },
})
