/**
 * What `vps up` and `vps restart` change on a machine: they hand one placement to its deployer, roll it back when it never turns healthy, and hold the
 * one-writer lock of the server while they do (command/vps/up.ts, restart.ts). Reading the machine is shared/services/machine.ts.
 */
import { resolve } from "node:path"
import { run, stackToggles, stackWanted } from "../../shared/services/machine.js"
import type { Reach } from "../../shared/services/machine.js"
import { prepareBackup } from "../../shared/services/backup-plan.js"
import { deployRunners } from "../../shared/services/runners.js"
import { runSteps } from "../../shared/infra/fleet.js"
import { resolvePins } from "../../shared/infra/policy.js"
import { RUNNER_SERVICE } from "../../shared/infra/app-placement.js"
import { runnerStopScript } from "../../shared/infra/runner.js"
import { shellQuote } from "../../shared/infra/ssh.js"
import { BACKUP_SERVICE } from "../../shared/services/backup-pull.js"
import { HOST_COMPOSE_ADAPTERS } from "../../shared/services/host-compose.js"
import { lockOwner, remoteLockScript, remoteUnlockScript, withLocalLock } from "../../shared/infra/host-machine.js"
import type { MachineScope, ServiceState, UpStep } from "../../shared/infra/host-machine.js"
import type { Placement } from "../../shared/infra/host-roles.js"
import { hostDown, hostUp, selectServices } from "../../shared/services/host.js"
import type { HostConfig } from "../../shared/services/host.js"
import { installJob, removeJob } from "../../shared/services/host-schedule.js"
import { readMachines, writeMachine } from "../../shared/config/machines.js"
import { Refusal } from "../../shared/errors.js"
import { headline } from "../../shared/exec.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import { upCi } from "./up-ci.js"
import { upEdge } from "./up-edge.js"
import { stackUp } from "./up-monitor.js"
import { monitorRunFor } from "../../shared/infra/monitor-desired.js"
import { serviceScope, upService } from "./up-services.js"
import type { ServiceFlags } from "./up-services.js"
import { upUi } from "./up-ui.js"

/** What a run of `vps up --service <name>` adds to a deploy: the shared service's flags and the app checkouts whose alert bots the monitor reads. */
export interface DeployExtras extends ServiceFlags {
    readonly apps: readonly string[]
}

export const NO_EXTRAS: DeployExtras = { acknowledgeReindex: false, keyFromHost: undefined, apps: [] }

/** The deployer of a placement that runs on a server from this repository's own definitions; with `execute` false it prints its plan and changes nothing. */
export const serverDeploy = (scope: MachineScope, reach: Reach, placement: Placement, context: VerbContext, extras: DeployExtras, execute: boolean): Promise<VerbResult<unknown>> | undefined => {
    const id = scope.name
    if (placement.via === "vps-service") return upService(serviceScope(id, placement.name), extras, execute, context.progress)
    if (placement.via === "vps-monitor") {
        // The monitor components of every monitor service the machine hosts deploy as one stack, once, rendered and compared as a whole.
        const toggles = stackToggles(reach.policy, scope.infraDir, stackWanted(scope, "monitor"), "monitor")
        const apps = extras.apps.map((dir) => resolve(context.cwd, dir))
        return stackUp(monitorRunFor(scope.infraDir, id, { with: toggles.with, without: toggles.without, apps }, "monitor"), "monitor", execute, context.progress)
    }
    if (placement.via === "vps-ci") return upCi(scope.infraDir, id, execute, context.progress)
    if (placement.via === "vps-ui") return upUi(id, execute, context.progress)
    if (placement.via === "vps-edge") return upEdge(id, execute, context.progress)
    return undefined
}

/** Hands one placement (missing, or owned and drifted) to its deployer; true when the deployer reported no failure. */
export const deploy = async (scope: MachineScope, reach: Reach | null, step: UpStep, placement: Placement, context: VerbContext, host: HostConfig, extras: DeployExtras): Promise<{ readonly ok: boolean; readonly detail: string }> => {
    if (placement.via === "host-stack") {
        const outcomes = await hostUp(host, selectServices(host, placement.ids), context.cwd, context.progress)
        const bad = outcomes.filter((outcome) => outcome.outcome === "still down" || outcome.outcome === "blocked" || outcome.outcome === "not startable")
        return { ok: bad.length === 0, detail: outcomes.map((outcome) => `${outcome.id} ${outcome.outcome}`).join(", ") }
    }
    if (placement.via === "host-schedule") {
        if (step.id === BACKUP_SERVICE) await prepareBackup(scope)
        return { ok: true, detail: await installJob(step.id, placement, context.cwd) }
    }
    if (reach === null) return { ok: false, detail: `${placement.via} runs on a server, not on local` }
    const result = await (async (): Promise<VerbResult<unknown>> => {
        const own = serverDeploy(scope, reach, placement, context, extras, true)
        if (own !== undefined) return own
        if (placement.via === "gh-runners") {
            const deployed = await deployRunners(reach, scope.catalog, scope.machine, resolvePins(reach.policy, scope.infraDir).docker, context.progress)
            return { data: {}, message: deployed.detail, ...(deployed.ok ? {} : { exitCode: 1 }) }
        }
        const adapter = placement.via === "host-compose" ? HOST_COMPOSE_ADAPTERS.get(placement.project) : undefined
        if (adapter === undefined) throw new Refusal("HOST_SERVICE_UNBUILT", `no host-compose adapter for ${step.id}`)
        const plan = adapter.up(reach.policy, reach.server, scope.infraDir)
        const outcomes = await runSteps(reach.policy, reach.session, plan.steps, {}, context.progress)
        return { data: {}, message: outcomes.map((outcome) => `${outcome.id}: ${outcome.outcome}`).join(", "), ...(outcomes.some((outcome) => outcome.outcome === "failed") ? { exitCode: 1 } : {}) }
    })()
    return { ok: result.exitCode === undefined || result.exitCode === 0, detail: result.message.split("\n").slice(-3).join(" | ") }
}

/** Rolls one deployed placement back: a stop of its infra/host/services.yaml services, `docker stack rm`, or its adapter's `compose down`; volumes stay. */
export const rollback = async (scope: MachineScope, reach: Reach | null, step: UpStep, placement: Placement, context: VerbContext, host: HostConfig): Promise<string> => {
    if (placement.via === "host-stack") {
        const outcomes = await hostDown(host, selectServices(host, placement.ids.filter((one) => one !== "docker")), context.cwd, context.progress)
        return outcomes.map((outcome) => `${outcome.id} ${outcome.outcome}`).join(", ")
    }
    if (placement.via === "host-schedule") return removeJob(step.id, placement, context.cwd)
    if (reach === null) return "nothing to roll back"
    if (placement.via === "gh-runners") {
        const answer = await run(reach, runnerStopScript(reach.policy.runner))
        return `runner units stopped and disabled (${RUNNER_SERVICE}): ${answer.exitCode === 0 ? "done" : headline(answer.stderr)}`
    }
    if (placement.via === "host-compose") {
        const adapter = HOST_COMPOSE_ADAPTERS.get(placement.project)
        if (adapter === undefined) return "no adapter"
        const outcomes = await runSteps(reach.policy, reach.session, adapter.down(reach.policy, reach.server).steps, {}, context.progress)
        return outcomes.map((outcome) => `${outcome.id}: ${outcome.outcome}`).join(", ")
    }
    const answer = await run(reach, `docker stack ls --format '{{.Name}}' | grep -qx ${shellQuote(placement.stack)} || { echo unchanged; exit 0; }\ndocker stack rm ${shellQuote(placement.stack)} >/dev/null\necho changed`)
    return `docker stack rm ${placement.stack}: ${answer.exitCode === 0 ? answer.stdout.trim().split("\n").at(-1) ?? "" : headline(answer.stderr)}`
}

/** Rolls an update that never turned healthy back: each Swarm service it found to its previous spec; a compose project keeps none. */
export const rollbackUpdate = async (reach: Reach | null, placement: Placement, state: ServiceState | undefined): Promise<string> => {
    if (reach === null || placement.kind === "host-compose" || placement.kind === "host-units") return `nothing rolled back: ${placement.stack} keeps no previous version; it stays for inspection`
    const services = (state?.found ?? []).map((item) => item.as)
    if (services.length === 0) return "nothing rolled back: no Swarm service was found"
    const script = [...services.map((service) => ["docker service rollback --quiet", shellQuote(service), ">/dev/null || echo", shellQuote(`failed ${service}`)].join(" ")), "echo changed"].join("\n")
    const answer = await run(reach, script)
    return `docker service rollback ${services.join(", ")}: ${answer.exitCode === 0 ? answer.stdout.trim().split("\n").join(", ") : headline(answer.stderr)}`
}

/** Records the adopted services in settings.yaml (what runs, as what, since when); nothing else of the entry changes. */
export const recordAdopted = (scope: MachineScope, states: readonly ServiceState[]): void => {
    const adopted = states.filter((state) => state.state === "adopted")
    if (adopted.length === 0) return
    const read = readMachines()
    const machine = read.doc.machines[scope.name] ?? { ...scope.machine }
    const at = new Date().toISOString()
    const next = { ...machine.adopted, ...Object.fromEntries(adopted.map((state) => [state.id, { as: state.found.map((item) => item.as).join(", "), image: state.found[0]?.image ?? "", at: machine.adopted[state.id]?.at ?? at }])) }
    writeMachine(read.file, scope.name, { ...machine, adopted: next })
}

/** Runs `work` as the one writer of a machine: the local lock, and on a server the lock on the server itself, whatever machine drives it (HOST_BUSY names the holder). */
export const withMachineLock = async <T>(name: string, reach: Reach | null, work: () => Promise<T>): Promise<T> =>
    withLocalLock(name, async () => {
        if (reach === null) return work()
        const owner = lockOwner()
        const answer = await run(reach, remoteLockScript(owner, 6))
        const last = answer.stdout.trim().split("\n").at(-1) ?? ""
        if (answer.exitCode !== 0 || last !== "acquired") throw new Refusal("HOST_BUSY", `${reach.server.id} is being changed by another writer (${last || headline(answer.stderr) || "no answer"}); one writer per host`)
        try {
            return await work()
        } finally {
            await run(reach, remoteUnlockScript(owner)).catch(() => undefined)
        }
    })
