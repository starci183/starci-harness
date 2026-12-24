import { awaitHealthy, machineStatus, openReach } from "../../core/host/machine.js"
import type { MachineStatus } from "../../core/host/machine.js"
import { edgeAddressOf, loadVpsPolicy, locateFleetInfra } from "../../core/infra/policy.js"
import { serviceNames } from "../../core/infra/services.js"
import { loadHost } from "../../core/services/host.js"
import { machineScope, planUp, removeStep, runUpPlan } from "../../core/services/host-machine.js"
import type { MachineScope, ServiceState, UpHooks, UpOutcome, UpStep } from "../../core/services/host-machine.js"
import { canonicalService, loadHostRoles, placementOf, roleService, serviceIds } from "../../core/services/host-roles.js"
import type { HostRoles, Placement, Site } from "../../core/services/host-roles.js"
import { LOCAL, siteOf } from "../../core/services/machines.js"
import { ensureWslReclaim } from "../../core/services/wsl-config.js"
import { EXECUTE, OWNER } from "../../core/vps/shared.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import { deploy, NO_EXTRAS, recordAdopted, rollback, rollbackUpdate, serverDeploy, withMachineLock } from "./apply.js"
import type { DeployExtras } from "./apply.js"
import { upCi } from "./up-ci.js"
import { checkEdgeAddress, setEdgeAddress } from "./up-edge.js"
import { monitorRunFor, stackUp } from "./up-monitor.js"
import { serviceScope, upService } from "./up-services.js"
import { upSwarm } from "./up-swarm.js"

/** The step that makes a server a swarm before any swarm stack goes up; no service of the catalog. */
export const SWARM_STEP = "engine.swarm"

/** What a plan is made from: the judged services, the jobs to remove and the swarm state the server answered. */
export type Judged = Pick<MachineStatus, "services" | "leftovers" | "swarm">

/** One service a run names: the only one it plans; `force` runs its deployer again although it runs as rendered. */
export interface Named {
    readonly id: string
    readonly force: string | undefined
}

/** The step of a named service: a stack that runs without its components gets them (naming it is the owner's choice), and `force` redeploys a kept one. */
const namedStep = (scope: MachineScope, state: ServiceState, force: string | undefined): UpStep | undefined => {
    const [step] = planUp(scope, [state.state === "partial" ? { ...state, state: "missing" } : state])
    if (step?.action === "keep" && force !== undefined) return { id: step.id, action: "update", detail: `${force}: its deployer runs again`, rollback: null }
    return step
}

/** The swarm step of a server: planned when its Docker is no active swarm and the machine hosts app stacks or a step deploys a swarm stack. */
const swarmStep = (scope: MachineScope, swarm: string | null, steps: readonly UpStep[]): UpStep[] => {
    if (scope.site === "local" || swarm === null || swarm === "active") return []
    const appHost = scope.machine.roles.includes("app-host") && (scope.catalog.roles["app-host"]?.engine ?? "swarm") === "swarm"
    const stacks = steps.some((step) => (step.action === "deploy" || step.action === "update") && placementOf(scope.catalog, step.id, scope.site)?.kind === "swarm-stack")
    if (!appHost && !stacks) return []
    const unknown = swarm === "unknown" ? ` (Docker did not answer: starci vps bootstrap ${scope.name} first)` : ""
    return [{ id: SWARM_STEP, action: "deploy", detail: `the server's swarm is ${swarm}: a one-manager swarm and the shared overlay network${unknown}`, rollback: null }]
}

/** The plan of `vps up`: the swarm when it is needed, then each service of the machine's roles (or the named one) and the jobs no role turns on any more. */
export const planMachine = (scope: MachineScope, judged: Judged, named?: Named): UpStep[] => {
    const states = named === undefined ? judged.services : judged.services.filter((state) => state.id === named.id)
    const services = named === undefined ? planUp(scope, states) : states.flatMap((state) => namedStep(scope, state, named.force) ?? [])
    const steps = [...services, ...judged.leftovers.filter((id) => named === undefined || id === named.id).map((id) => removeStep(scope, id))]
    return [...swarmStep(scope, judged.swarm, steps), ...steps]
}

/** Runs a plan: the swarm step first, and nothing after it when it fails; then every service step through its deployer, health wait and rollback. */
export const applyPlan = async (scope: MachineScope, plan: readonly UpStep[], hooks: UpHooks & { readonly swarm: () => Promise<{ readonly ok: boolean; readonly detail: string }> }, options: { readonly rollback: boolean }): Promise<UpOutcome[]> => {
    const rest = plan.filter((step) => step.id !== SWARM_STEP)
    if (rest.length === plan.length) return runUpPlan(scope, rest, hooks, options)
    const swarm = await hooks.swarm()
    const first: UpOutcome = { id: SWARM_STEP, action: "deploy", outcome: swarm.ok ? "deployed" : "failed", detail: swarm.detail }
    if (!swarm.ok) return [first, ...rest.map((step): UpOutcome => ({ id: step.id, action: step.action, outcome: "skipped", detail: "the swarm did not come up" }))]
    return [first, ...(await runUpPlan(scope, rest, hooks, options))]
}

/** A swarm stack of a server that this machine's own swarm can run too: a shared service, the monitoring stack or the CI stack. */
export type LocalStack = { readonly kind: "service"; readonly name: string } | { readonly kind: "monitor" | "ci" }

/** What `--service <name>` means: a service of the machine's roles, or on local a swarm stack of this machine. */
export type Target = { readonly id: string } | { readonly stack: LocalStack }

/** Reads `--service`: `<role>.<service>`, a bare service name, or the name of a shared service (infra/vps/services). On local a server-only stack names this machine's swarm. */
export const targetOf = (catalog: HostRoles, shared: readonly string[], site: Site, name: string): Target => {
    const role = serviceIds(catalog).find((id) => roleService(catalog, id).on.remote?.via === "vps-service" && remoteName(catalog, id) === name)
    if (role !== undefined && site === "local") return { stack: { kind: "service", name } }
    if (role === undefined && shared.includes(name)) throw new Refusal("HOST_SERVICE_UNKNOWN", `${name} is a shared service no role of infra/roles.yaml runs`)
    const id = role ?? canonicalService(catalog, name)
    const remote = roleService(catalog, id).on.remote
    if (site === "local" && placementOf(catalog, id, "local") === undefined) {
        if (remote?.via === "vps-monitor") return { stack: { kind: "monitor" } }
        if (remote?.via === "vps-ci") return { stack: { kind: "ci" } }
    }
    return { id }
}

const remoteName = (catalog: HostRoles, id: string): string | undefined => {
    const remote = roleService(catalog, id).on.remote
    return remote?.via === "vps-service" ? remote.name : undefined
}

/** The flags that reach one deployer only, refused when `--service` names another. */
export const checkFlags = (flags: { readonly service: string | undefined; readonly "acknowledge-reindex": boolean; readonly "key-from-host": string | undefined; readonly app: readonly string[]; readonly ip: string | undefined }, via: Placement["via"] | undefined): void => {
    const given: readonly [boolean, string, Placement["via"]][] = [
        [flags["acknowledge-reindex"], "--acknowledge-reindex", "vps-service"],
        [flags["key-from-host"] !== undefined, "--key-from-host", "vps-service"],
        [flags.app.length > 0, "--app", "vps-monitor"],
        [flags.ip !== undefined, "--ip", "vps-edge"],
    ]
    for (const [used, flag, needs] of given) {
        if (used && via !== needs) throw new UsageError(`${flag} belongs to --service naming ${needs === "vps-service" ? "a shared service (embed)" : needs === "vps-monitor" ? "a monitoring service (monitor.prometheus)" : "the edge (edge.traefik)"}`)
    }
}

/** What `vps up` did or would do with a machine. */
export interface MachineUp {
    readonly machine: string
    readonly execute: boolean
    readonly plan: readonly UpStep[]
    readonly outcomes: readonly UpOutcome[]
    readonly status: MachineStatus
}

/**
 * Plans the union of the machine's role services, or the one named; with `execute` it adopts what runs under another name, deploys each missing service
 * and updates each owned running one whose deployer would render it otherwise (config drift) or whose pinned images moved, waits for its health and rolls
 * it back when it never turns healthy, all under the host's lock. An adopted service is never redeployed or restarted (its drift is reported only), and no
 * app stack is touched. A job of this machine whose service no role turns on any more is removed.
 */
export const machineUp = async (name: string, context: VerbContext, options: { readonly execute: boolean; readonly rollback: boolean; readonly named?: Named | undefined; readonly extras: DeployExtras }): Promise<MachineUp> => {
    const status = await machineStatus(name, context.cwd)
    if (!status.reached && options.execute) throw new Refusal("HOST_UNREACHABLE", `${name} could not be observed (${status.error ?? "no answer"}); nothing is deployed blind`)
    const scope = machineScope(name)
    const plan = planMachine(scope, status, options.named)
    if (!options.execute) return { machine: name, execute: false, plan, outcomes: plan.map((step) => ({ id: step.id, action: step.action, outcome: "planned" as const, detail: step.detail })), status }
    const host = loadHost(scope.infraDir)
    const reach = await openReach(scope)
    try {
        const outcomes = await withMachineLock(name, reach, async () => {
            recordAdopted(scope, status.services.filter((state) => options.named === undefined || state.id === options.named.id))
            return applyPlan(
                scope,
                plan,
                {
                    swarm: async () => {
                        const done = await upSwarm(name, true, context.progress)
                        return { ok: done.exitCode === undefined, detail: done.message.split("\n").slice(-3).join(" | ") }
                    },
                    deploy: async (step, placement) => deploy(scope, reach, step, placement, context, host, options.extras),
                    awaitHealthy: async (step, placement) => awaitHealthy(scope, reach, step.id, host, context.cwd, placement.waitSeconds ?? scope.catalog.waitSeconds),
                    rollback: async (step, placement) => (step.action === "update" ? rollbackUpdate(reach, placement, status.services.find((state) => state.id === step.id)) : rollback(scope, reach, step, placement, context, host)),
                    progress: context.progress,
                },
                { rollback: options.rollback },
            )
        })
        return { machine: name, execute: true, plan, outcomes, status: await machineStatus(name, context.cwd) }
    } finally {
        reach?.session.close()
    }
}

const describeUp = (up: MachineUp): string => {
    const head = `vps up ${up.machine} (${up.status.roles.join(", ")})${up.execute ? "" : ": dry run (add --execute to apply)"}`
    const engine = up.status.engine === null ? [] : [`  ${up.status.engine}`]
    const unreached = up.status.reached ? [] : [`  NOT REACHED: ${up.status.error ?? "no answer"}`]
    const lines = up.plan.map((step, index) => {
        const outcome = up.outcomes[index]
        const done = up.execute && outcome !== undefined ? ` -> ${outcome.outcome}${outcome.detail === step.detail ? "" : `: ${outcome.detail}`}` : ""
        return `  ${step.id}: ${step.action} (${step.detail})${step.rollback === null || up.execute ? "" : `\n      rollback: ${step.rollback}`}${done}`
    })
    return [head, ...engine, ...unreached, ...lines].join("\n")
}

/** A server-only stack on this machine's swarm (Docker Desktop): the same files and the same capacity check as on a server, its doors on localhost. */
const localStack = async (stack: LocalStack, extras: DeployExtras, execute: boolean, progress: (line: string) => void): Promise<VerbResult<unknown>> => {
    if (stack.kind === "service") return upService(serviceScope(undefined, stack.name), extras, execute, progress)
    const infraDir = locateFleetInfra()
    if (stack.kind === "ci") return upCi(infraDir, undefined, execute, progress)
    return stackUp(monitorRunFor(infraDir, undefined, { with: [], without: [], apps: [] }, "monitor"), "monitor", execute, progress)
}

export const vpsUpVerb = defineVerb({
    path: ["vps", "up"],
    summary: "bring a machine of settings.yaml (local, or a server `starci vps add` registered) to the roles it declares: judges each service of those roles and prints what is missing or drifted; with --execute a server that is no swarm yet is made one, each missing service is deployed and each owned one that drifted is updated, through its deployer, its health is awaited and it is rolled back when it never turns healthy; a service running under another name is adopted, never redeployed or restarted; no app stack is touched and nothing is removed but a job of this machine no role turns on any more; one writer per host (HOST_BUSY). --service <name> does that for one service of the roles, and also adds the components its running stack lacks. `vps up local` also merges [experimental] autoMemoryReclaim=dropcache into %UserProfile%/.wslconfig (other keys kept; effective after the next WSL restart); on local, --service naming a server stack (a shared service, a monitoring or CI service) runs it on this machine's swarm. A dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-up",
    flags: {
        id: { kind: "string", summary: "a machine of settings.yaml: local, or one `starci vps add` registered", required: true, positional: true },
        service: { kind: "string", summary: "only this service of the machine's roles: <role>.<service>, a bare name (buildkit) or a shared service (embeddings)" },
        execute: EXECUTE,
        "no-rollback": { kind: "boolean", summary: "with --execute: keep a deployed service that never turned healthy, for inspection, instead of rolling it back" },
        "acknowledge-reindex": { kind: "boolean", summary: "with --service <shared service>: accept a model variant the server file chooses instead of the pinned default, which forces every app to re-embed its index" },
        "key-from-host": { kind: "string", summary: "with --service <shared service>: take the gate's key once from this harness secret (EMBEDDINGS_API_KEY) instead of generating it; a sealed key is never replaced" },
        app: { kind: "list", summary: "with --service <monitoring service>: an app checkout whose alert bots (environments.<env>/<stack>.monitoring.alerts) the server's Alertmanager reads, beside the checkouts registered with this harness (repeat)" },
        ip: { kind: "string", summary: "with --service edge.traefik: the address Traefik answers 80/443 on, written as ingress.edgeAddress of the server's file; refused when Traefik does not answer there" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const catalog = loadHostRoles()
        const infraDir = locateFleetInfra()
        const site = siteOf(flags.id)
        const target = flags.service === undefined ? undefined : targetOf(catalog, serviceNames(loadVpsPolicy(infraDir), infraDir), site, flags.service)
        const extras: DeployExtras = { ...NO_EXTRAS, acknowledgeReindex: flags["acknowledge-reindex"], keyFromHost: flags["key-from-host"], apps: flags.app }
        if (target !== undefined && "stack" in target) {
            checkFlags(flags, target.stack.kind === "service" ? "vps-service" : target.stack.kind === "ci" ? "vps-ci" : undefined)
            return localStack(target.stack, extras, flags.execute, context.progress)
        }
        const placement = target === undefined ? undefined : placementOf(catalog, target.id, site)
        checkFlags(flags, placement?.via)
        let named: Named | undefined
        const scope = machineScope(flags.id)
        if (target !== undefined) {
            if (!scope.services.includes(target.id) && flags.id !== LOCAL) throw new Refusal("HOST_SERVICE_NOT_ENABLED", `${target.id} is not turned on for ${flags.id} (its roles turn on ${scope.services.join(", ")}); nothing was changed. Turn it on with starci vps set ${flags.id} --roles +${target.id}`)
            const forcing = [...(flags["acknowledge-reindex"] ? ["--acknowledge-reindex"] : []), ...(flags["key-from-host"] === undefined ? [] : ["--key-from-host"]), ...(flags.app.length === 0 ? [] : ["--app"])]
            named = { id: target.id, force: forcing.length === 0 ? undefined : forcing.join(" ") }
        }
        if (flags.ip !== undefined) checkEdgeAddress(flags.id, flags.ip)
        const up = await machineUp(flags.id, context, { execute: flags.execute, rollback: !flags["no-rollback"], named, extras })
        let red = up.outcomes.some((outcome) => outcome.outcome === "failed" || outcome.outcome === "rolled back") || (up.execute && !up.status.reached)
        const lines = [describeUp(up)]
        const changes = up.plan.find((step) => step.id === named?.id && (step.action === "deploy" || step.action === "update"))
        // The named service's own deployer says in a dry run what it would write: its steps, budget and notes.
        if (!flags.execute && changes !== undefined && placement !== undefined) {
            const reach = await openReach(scope)
            try {
                const preview = reach === null ? undefined : serverDeploy(scope, reach, placement, context, extras, false)
                if (preview !== undefined) lines.push((await preview).message)
            } finally {
                reach?.session.close()
            }
        }
        if (flags.ip !== undefined && !red) {
            // Traefik answers nowhere before it runs: the address of an edge still to be deployed is checked by the run that sets it.
            if (!flags.execute && changes !== undefined) lines.push(`  then: the edge address becomes ${flags.ip}, refused unless Traefik answers there (now ${edgeAddressOf(checkEdgeAddress(flags.id, flags.ip).server)})`)
            else {
                const address = await setEdgeAddress(flags.id, flags.ip, flags.execute)
                lines.push(address.message)
                red = address.exitCode !== undefined
            }
        }
        // This machine's WSL gives its page cache back (core/services/wsl-config.ts); it applies after the next WSL restart, which the owner runs.
        const wsl = flags.id === LOCAL ? ensureWslReclaim(flags.execute) : undefined
        if (wsl !== undefined && wsl.state !== "not windows") lines.push(`  wsl: ${wsl.note}`)
        return { data: { ...up, ...(wsl === undefined ? {} : { wsl }) }, message: lines.join("\n"), ...(red ? { exitCode: 1 } : {}) }
    },
})
