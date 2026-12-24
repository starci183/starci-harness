import { resolve4 } from "node:dns/promises"
import { captureTool } from "../../shared/exec.js"
import { Refusal } from "../../shared/errors.js"
import { locateInfra } from "../config/infra.js"
import { resolveImages } from "../infra/policy.js"
import { desiredRoutes, planEdge, probeNames } from "./edge.js"
import type { ApplyStep, Change, Health, Images, ProviderContext } from "./model.js"
import { observeHost, runOnHost, secretExports } from "./probe.js"
import type { Observed } from "./probe.js"
import { ADDON_PROVIDERS, platformProvider } from "./providers/index.js"
import { loadCatalog, pinsOf } from "./catalog.js"
import type { Catalog } from "./catalog.js"
import { categoryBudgets, reservations } from "./providers/catalog.js"
import type { CategoryBudget } from "./providers/catalog.js"
import { mebibytes } from "./schema.js"
import { planSso } from "./sso.js"
import type { HostConfig } from "./schema.js"

/**
 * `starci host plan|apply|status <host>` over a host file (contexts/harness/host-config.md). plan reads the host once and asks every provider
 * for its change; apply prints that plan and, only with --confirm, runs the steps of the changes that are not `none` or `blocked`, each
 * idempotent; status reads the host with usage and asks each domain over HTTPS. Nothing undeclared is ever removed; on a shared host it is
 * listed and left alone.
 */

/** The pinned images every provider renders. */
export const hostImages = (infraDir: string = locateInfra(), catalog: Catalog = loadCatalog(infraDir)): Images => ({
    ...resolveImages(
        {
            socat: { image: "alpine/socat", pin: "socat" },
            zot: { image: "ghcr.io/project-zot/zot-linux-amd64", pin: "zot" },
            runner: { image: "ghcr.io/actions/actions-runner", pin: "actions-runner" },
            buildkit: { image: "moby/buildkit", pin: "host-buildkit" },
            htpasswd: { image: "httpd", pin: "httpd" },
            alloy: { image: "grafana/alloy", pin: "alloy" },
            nodeExporter: { image: "prom/node-exporter", pin: "node-exporter" },
            cadvisor: { image: "gcr.io/cadvisor/cadvisor", pin: "cadvisor" },
            oauth2Proxy: { image: "quay.io/oauth2-proxy/oauth2-proxy", pin: "host-oauth2-proxy" },
        },
        infraDir,
    ),
    // Every pin a catalog entry names, keyed by the pin: a pin without a digest refuses here, before any plan.
    pins: resolveImages(Object.fromEntries(Object.values(catalog.entries).flatMap((entryValue) => pinsOf(entryValue)).map((ref) => [ref.pin, ref])), infraDir),
})

/** The whole plan: one change per platform, per addon and for the edge, and what runs on the host that no addon declares. */
export interface HostPlan {
    readonly host: string
    readonly file: string
    readonly shared: boolean
    readonly login: string
    readonly changes: readonly Change[]
    readonly undeclared: readonly string[]
    readonly summary: { readonly none: number; readonly create: number; readonly update: number; readonly move: number; readonly blocked: number }
    /** The host's memory now, what the plan newly reserves, what would stay available, and the floor apply keeps. */
    readonly memory: { readonly totalMib: number; readonly availableMib: number; readonly reservedMib: number; readonly afterMib: number; readonly floorMib: number }
    /** The limits of every category the host uses, on the host and inside each k3s VM, with the VMs' own reservation and the declared target. */
    readonly budget: { readonly categories: readonly CategoryBudget[]; readonly vmsMib: Readonly<Record<string, number>>; readonly daemons: readonly string[]; readonly hostMib: number; readonly totalMib: number; readonly targetMib: number | null }
}

/** What the host runs that no addon of the file declares: other stacks, other VMs, other k3s namespaces. Listed, never touched. */
export const undeclaredOf = (config: HostConfig, observed: Observed): string[] => {
    const owned = new Set<string>([
        ...config.addons.flatMap((addon) => [
            ...(addon.stacks ?? []),
            ...(addon.kind === "registry" ? [addon.name] : []),
            ...(addon.stack === undefined ? [] : [addon.stack]),
            ...(addon.kind === "monitor-agent" ? [addon.name] : []),
            // A catalog stack is the addon's; an adopted one or an owner verb's is judged here, so it is no stranger either.
            ...(addon.entry?.install.by === "stack" && addon.adopt === undefined ? [addon.name] : []),
            ...(addon.adopt === undefined ? [] : [addon.adopt.split("_")[0] ?? ""]),
            ...(addon.entry?.install.by === "owner-verb" ? [addon.entry.install.stack] : []),
            // The oauth2-proxy addon's stack is rendered by the sign-in layer.
            ...(addon.entry?.id === "oauth2-proxy" ? [addon.name] : []),
        ]),
        ...(config.edge === undefined ? [] : [config.edge.stack]),
    ])
    const vms = new Set<string>([
        ...config.addons.flatMap((addon) => Object.entries(addon.machines ?? {}).map(([name, machine]) => machine.domain ?? name)),
        ...Object.entries(config.platforms).flatMap(([name, p]) => (p.kind === "k3s" && p.vm !== undefined ? [p.vm.name ?? name] : [])),
    ])
    const namespaces = new Set([
        "kube-system",
        ...config.addons.flatMap((addon) => (addon.namespace === undefined ? [] : [addon.namespace])),
        ...config.addons.flatMap((addon) => (addon.entry === undefined || config.platforms[addon.on]?.kind !== "k3s" ? [] : [addon.name, ...(addon.entry.ui?.namespace === undefined ? [] : [addon.entry.ui.namespace])])),
        ...config.addons.flatMap((addon) => (addon.entry?.install.by === "manifest" ? (addon.entry.install.namespaces ?? []) : [])),
    ])
    return [
        ...observed.stacks.filter((stack) => !owned.has(stack)).map((stack) => `swarm stack ${stack}`),
        ...observed.vms.filter((vm) => !vms.has(vm.name)).map((vm) => `VM ${vm.name}`),
        ...observed.k3s.flatMap((k) => [...new Set(k.workloads.filter((w) => !namespaces.has(w.namespace)).map((w) => `k3s ${k.platform} namespace ${w.namespace} (${k.workloads.filter((x) => x.namespace === w.namespace).map((x) => x.name).join(", ")})`))]),
    ]
}

/** Every change of a host against one observation; pure. */
export const planHost = (config: HostConfig, observed: Observed, images: Images, dns?: Readonly<Record<string, readonly string[]>>): HostPlan => {
    const context: ProviderContext = { config, observed, images, ...(dns === undefined ? {} : { dns }) }
    const changes: Change[] = [
        ...Object.entries(config.platforms).map(([name, platform]) => platformProvider(platform).plan(name, platform, context)),
        ...config.addons.map((addon) => ADDON_PROVIDERS[addon.kind].plan(addon, context)),
        // Sign-in through Keycloak, only when the host picked it (sso.ts): the realm and its clients, then the proxies, before the edge routes to them.
        ...planSso(context),
        planEdge(context),
    ]
    const count = (action: Change["action"]): number => changes.filter((change) => change.action === action).length
    return {
        host: config.host,
        file: config.file,
        shared: config.shared,
        login: observed.login,
        changes,
        undeclared: undeclaredOf(config, observed),
        summary: { none: count("none"), create: count("create"), update: count("update"), move: count("move"), blocked: count("blocked") },
        memory: (() => {
            const reservedMib = changes.reduce((sum, change) => sum + (change.action === "blocked" ? 0 : (change.memoryMib ?? 0)), 0)
            return { totalMib: observed.memory.totalMib, availableMib: observed.memory.availableMib, reservedMib, afterMib: observed.memory.availableMib - reservedMib, floorMib: mebibytes(config.memoryFloor) }
        })(),
        budget: (() => {
            const categories = categoryBudgets(config, context)
            // Only a reserving platform that holds a catalog tool counts here (the product's own VM is not tooling).
            const holding = new Set(categories.flatMap((row) => Object.keys(row.vm)))
            const vmsMib = Object.fromEntries(Object.entries(reservations(config)).filter(([name]) => holding.has(name)))
            const hostMib = categories.reduce((sum, row) => sum + row.hostMib, 0)
            const daemons = Object.keys(vmsMib).filter((name) => config.platforms[name]?.kind === "docker")
            return { categories, vmsMib, daemons, hostMib, totalMib: hostMib + Object.values(vmsMib).reduce((sum, mib) => sum + mib, 0), targetMib: config.budgetTarget === undefined ? null : mebibytes(config.budgetTarget) }
        })(),
    }
}

const MARK: Readonly<Record<Change["action"], string>> = { none: "  =", create: "  +", update: "  ~", move: "  >", blocked: "  !" }

/** The human text of a plan: each change with its mark (= no change, + add, ~ change, > move, ! needs a hand), its evidence and its steps. */
export const describePlan = (plan: HostPlan, verbose = false): string => {
    const lines = [`host ${plan.host} (${plan.file}), login ${plan.login || "?"}${plan.shared ? ", shared: nothing undeclared is touched" : ""}`]
    for (const change of plan.changes) {
        lines.push(`${MARK[change.action]} ${change.subject}: ${change.action === "none" ? "no change" : change.action}`)
        if (verbose || change.action !== "none") for (const line of change.detail) lines.push(`      ${line}`)
        for (const step of change.steps) lines.push(`      step ${step.id}${step.root ? " (root)" : ""}: ${step.summary}`)
    }
    if (plan.undeclared.length > 0) lines.push(`  undeclared, left alone: ${plan.undeclared.join("; ")}`)
    const s = plan.summary
    const m = plan.memory
    const b = plan.budget
    if (b.categories.length > 0) {
        const gib = (mib: number): string => `${(mib / 1024).toFixed(mib >= 10240 ? 0 : 1)}G`
        lines.push("budget by category (limits; a k3s VM's and a capped daemon's tools count inside it, its whole memory reserved on the host):")
        for (const row of b.categories) {
            const vm = Object.entries(row.vm).map(([name, value]) => `${String(Math.round(value.cpus * 10) / 10)} CPU ${gib(value.mib)} in ${name}`)
            lines.push(`  ${row.category.padEnd(9)} host ${String(Math.round(row.hostCpus * 10) / 10).padStart(5)} CPU ${gib(row.hostMib).padStart(6)}${vm.length === 0 ? "" : `; ${vm.join("; ")}`}  (${row.tools.join(", ")})`)
        }
        for (const [name, mib] of Object.entries(b.vmsMib)) {
            const inside = b.categories.reduce((sum, row) => sum + (row.vm[name]?.mib ?? 0), 0)
            const daemon = plan.budget.daemons.includes(name)
            lines.push(`  ${name} reserves ${gib(mib)} on the host; its tools' limits are ${gib(inside)} of it${inside > mib ? (daemon ? " (they share the daemon's cap: jobs slow, the host is never short)" : " -- OVER") : ""}`)
        }
        lines.push(`  total ${gib(b.totalMib)} (host tools ${gib(b.hostMib)} + reserved ${gib(b.totalMib - b.hostMib)})${b.targetMib === null ? "" : ` against the target ${gib(b.targetMib)}${b.totalMib > b.targetMib ? " -- OVER" : ""}`}; the host keeps ${gib(m.floorMib)} free (memoryFloor)`)
    }
    lines.push(`memory: ${String(m.availableMib)} MiB available of ${String(m.totalMib)}; the plan reserves ${String(m.reservedMib)} MiB, leaving ${String(m.afterMib)} (floor ${String(m.floorMib)})${m.afterMib < m.floorMib ? ": apply refuses (HOST_MEMORY_FLOOR)" : ""}`)
    lines.push(`plan: ${String(s.create)} to add, ${String(s.update)} to change, ${String(s.move)} to move, ${String(s.blocked)} blocked, ${String(s.none)} unchanged`)
    return lines.join("\n")
}

/** Reads the host and plans it. */
/** The A records of every edge host name, as this machine resolves them (an unresolved name maps to no address). */
export const resolveEdgeNames = async (config: HostConfig): Promise<Record<string, string[]>> => {
    const names = [...new Set(desiredRoutes(config).flatMap((route) => probeNames(route)))]
    const answers = await Promise.all(names.map(async (name) => [name, await resolve4(name).catch(() => [] as string[])] as const))
    return Object.fromEntries(answers)
}

export const hostPlan = async (config: HostConfig, cwd: string, infraDir?: string): Promise<HostPlan> => {
    const [observed, dns] = await Promise.all([observeHost(config, cwd), resolveEdgeNames(config)])
    return planHost(config, observed, hostImages(infraDir), dns)
}

/** One step's outcome. */
export interface StepOutcome {
    readonly id: string
    /** needs-seal: an input only the owner can give is missing; that step is held and the rest of the plan still runs. */
    readonly outcome: "done" | "failed" | "skipped" | "needs-seal"
    readonly detail: string
}

/** Reads a value a step needs on this machine (a runner registration token from GitHub), never printed. */
/** Reads an input; undefined when only the owner can give it and it is not there (fail closed, never a crash). */
const readInput = async (input: NonNullable<ApplyStep["inputs"]>[number], cwd: string): Promise<string | undefined> => {
    const run = await captureTool("gh", ["api", "-X", "POST", `repos/${input.from.repo}/actions/runners/registration-token`, "--jq", ".token"], cwd, { timeoutMs: 60_000 }).catch(() => undefined)
    const token = run?.stdout.trim() ?? ""
    return run?.exitCode === 0 && token !== "" ? token : undefined
}

/** The owner's seal an input waits for, by name. */
export const sealOf = (input: NonNullable<ApplyStep["inputs"]>[number]): string => `gh-runner-token ${input.from.repo} (gh auth login with admin on ${input.from.repo})`

/** The text one step sends over ssh. A root step's inputs travel inside the heredoc sudo's bash reads (see runStep); any other step's are exported by runOnHost. */
export const stepScript = (step: ApplyStep, secrets: Readonly<Record<string, string>>): string => (step.root ? `exec sudo -n bash -s <<'STARCI_ROOT'\n${[...secretExports(secrets), step.script].join("\n")}\nSTARCI_ROOT` : step.script)

/** Runs one step on the host: root through sudo -n when it asks for it; its inputs reach it on stdin only. */
const runStep = async (config: HostConfig, step: ApplyStep, cwd: string): Promise<StepOutcome> => {
    const secrets: Record<string, string> = {}
    for (const input of step.inputs ?? []) {
        const value = await readInput(input, cwd)
        if (value === undefined) return { id: step.id, outcome: "needs-seal", detail: `needs owner seal: ${sealOf(input)}` }
        secrets[input.env] = value
    }
    // sudo resets the environment, so a root step's inputs cannot be exported outside it: they are the first lines of the text sudo's bash reads
    // on its stdin (ssh stdin -> quoted heredoc -> sudo -n bash -s), never an argv, a file of ours or a log; the answer is scrubbed of them.
    const script = stepScript(step, secrets)
    const run = await runOnHost(config, script, cwd, 30 * 60_000, secrets, !step.root)
    const tail = [run.stdout, run.stderr].join("\n").split("\n").map((line) => line.trim()).filter((line) => line !== "" && !/post-quantum|store now|openssh\.com\/pq/.test(line)).slice(-4).join(" | ")
    // A catalog step exits 4 naming HOST_NEEDS_SEAL when an owner input is not sealed yet: held, not failed.
    const sealLine = run.stdout.split("\n").find((line) => line.startsWith("HOST_NEEDS_SEAL: "))
    if (run.exitCode === 4 && sealLine !== undefined) return { id: step.id, outcome: "needs-seal", detail: `needs owner seal: ${sealLine.slice("HOST_NEEDS_SEAL: ".length).trim()}` }
    return { id: step.id, outcome: run.exitCode === 0 ? "done" : "failed", detail: tail || `exit ${String(run.exitCode)}` }
}

/** The steps an apply runs, in plan order: platforms first, then addons, the edge last; a blocked change runs nothing. */
export const applySteps = (plan: HostPlan): ApplyStep[] => plan.changes.filter((change) => change.action !== "none" && change.action !== "blocked").flatMap((change) => change.steps)

/** Applies a plan: refuses without the confirm; stops at the first failed step (the rest are skipped, nothing is rolled back). */
export const applyPlan = async (config: HostConfig, plan: HostPlan, cwd: string, confirm: boolean, progress: (line: string) => void): Promise<readonly StepOutcome[]> => {
    if (!confirm) return []
    if (plan.memory.afterMib < plan.memory.floorMib) throw new Refusal("HOST_MEMORY_FLOOR", `the plan reserves ${String(plan.memory.reservedMib)} MiB and would leave ${String(plan.memory.afterMib)} MiB available, under the host's floor of ${String(plan.memory.floorMib)} MiB (memoryFloor)`)
    const outcomes: StepOutcome[] = []
    let failed = false
    for (const step of applySteps(plan)) {
        if (failed) {
            outcomes.push({ id: step.id, outcome: "skipped", detail: "an earlier step failed" })
            continue
        }
        progress(`  ${step.id}: ${step.summary}`)
        const outcome = await runStep(config, step, cwd)
        outcomes.push(outcome)
        failed = outcome.outcome === "failed"
        if (outcome.outcome === "needs-seal") progress(`    ${outcome.detail}; the step is held, the rest goes on`)
    }
    return outcomes
}

/** One domain's HTTPS answer. */
export interface DomainStatus {
    readonly domain: string
    readonly probe: string
    readonly owner: string
    readonly status: number | null
    readonly error: string | null
}

/** Asks each domain once over HTTPS (a wildcard by its first certificate name, else `app.`), redirects not followed. */
export const probeDomains = async (config: HostConfig, timeoutMs = 8000): Promise<DomainStatus[]> => {
    const targets = desiredRoutes(config).flatMap((route) => route.domains.map((domain) => ({ domain, owner: route.owner, probe: domain.startsWith("*.") ? `${route.names[0] ?? "app"}${domain.slice(1)}` : domain })))
    return Promise.all(
        targets.map(async (target) => {
            try {
                const response = await fetch(`https://${target.probe}/`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) })
                return { ...target, status: response.status, error: null }
            } catch (error: unknown) {
                const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : error instanceof Error ? error.message : String(error)
                return { ...target, status: null, error: cause }
            }
        }),
    )
}

/** The status of a host: platforms and addons with health and usage against limits, and every domain's answer. */
export interface HostStatus {
    readonly host: string
    readonly health: readonly Health[]
    readonly domains: readonly DomainStatus[]
    readonly red: boolean
}

export const statusFrom = (config: HostConfig, observed: Observed, images: Images, domains: readonly DomainStatus[]): HostStatus => {
    const context: ProviderContext = { config, observed, images }
    const health: Health[] = [
        ...Object.entries(config.platforms).map(([name, platform]) => platformProvider(platform).status(name, platform, context)),
        ...config.addons.map((addon) => ADDON_PROVIDERS[addon.kind].status(addon, context)),
    ]
    const red = health.some((entry) => entry.up === false || (entry.parts ?? []).some((part) => part.up === false)) || domains.some((domain) => domain.status === null || domain.status >= 500)
    return { host: config.host, health, domains, red }
}

export const hostStatus = async (config: HostConfig, cwd: string, infraDir?: string): Promise<HostStatus> => {
    const [observed, domains] = await Promise.all([observeHost(config, cwd, true), probeDomains(config)])
    return statusFrom(config, observed, hostImages(infraDir), domains)
}

const usageText = (entry: Health): string => {
    if (entry.usage === null) return ""
    const mem = `${String(Math.round(entry.usage.memoryMib))} MiB`
    const cpu = `${entry.usage.cpuPercent.toFixed(1)}% CPU`
    if (entry.limits === null) return `, ${cpu}, ${mem}`
    return `, ${cpu} of ${String(entry.limits.cpus * 100)}%, ${mem} of ${entry.limits.memory}`
}

const mark = (entry: Health): string => (entry.up === null ? "?   " : entry.up ? "up  " : "DOWN")

export const describeStatus = (status: HostStatus): string =>
    [
        `host ${status.host}: ${status.red ? "red" : "green"}`,
        ...status.health.flatMap((entry) => [`  ${mark(entry)} ${entry.subject}: ${entry.detail}${usageText(entry)}`, ...(entry.parts ?? []).map((part) => `      ${mark(part)} ${part.subject}: ${part.detail}${usageText(part)}`)]),
        ...status.domains.map((domain) => `  ${domain.status === null ? "ERR " : String(domain.status).padEnd(4)} https://${domain.probe}/ (${domain.owner})${domain.error === null ? "" : `: ${domain.error}`}`),
    ].join("\n")

