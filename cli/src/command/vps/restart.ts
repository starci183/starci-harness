import { awaitHealthy, judgeAll, observe, openReach, run, withConfigDrifts } from "../../shared/services/machine.js"
import { contentDigest } from "../../shared/infra/drift.js"
import type { DesiredFile } from "../../shared/infra/drift.js"
import { megabytes } from "../../shared/infra/services.js"
import { shellQuote } from "../../shared/infra/ssh.js"
import { HOST_COMPOSE_ADAPTERS } from "../../shared/services/host-compose.js"
import { machineScope, planUp, runUpPlan } from "../../shared/infra/host-machine.js"
import type { MachineScope, ServiceState, UpOutcome, UpStep } from "../../shared/infra/host-machine.js"
import { canonicalService, placementOf } from "../../shared/infra/host-roles.js"
import type { Placement } from "../../shared/infra/host-roles.js"
import { loadHost } from "../../shared/services/host.js"
import { EXECUTE, OWNER } from "./shared.js"
import { Refusal } from "../../shared/errors.js"
import { headline } from "../../shared/exec.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import { deploy, NO_EXTRAS, rollbackUpdate, withMachineLock } from "./apply.js"
import { machineSettingCall } from "../../shared/config/machines.js"

/**
 * `starci vps restart <id> --service <name>`. First its pure half, which reaches no server: which one service of a machine it names, whether that
 * service may be restarted, what it would change and how the change reads.
 */

/**
 * The one service a restart names: `<role>.<service>` or the bare name the catalog holds once (`buildkit`), which must be turned on for the
 * machine by its roles. A service the machine does not run is refused HOST_RESTART_NOT_ENABLED, never planned.
 */
export const restartTarget = (scope: MachineScope, name: string): string => {
    const id = canonicalService(scope.catalog, name)
    if (!scope.services.includes(id)) {
        throw new Refusal("HOST_RESTART_NOT_ENABLED", `${id} is not turned on for ${scope.name} (its roles turn on ${scope.services.join(", ")}); nothing was changed. Turn it on with ${machineSettingCall(scope.name, "roles", `+${id}`)}`)
    }
    return id
}

/** What a restart of a judged service is: its step (an owned running compose project whose rendered files or images differ), or none when it already runs as rendered. */
export interface RestartJudgement {
    readonly placement: Placement
    /** Undefined when the service already runs as its deployer would render it: there is nothing to restart. */
    readonly step: UpStep | undefined
}

/**
 * Judges one service for a restart. Only an owned, running host-compose project is restarted: an adopted service (it runs under another name,
 * the harness never redeploys it) is HOST_RESTART_ADOPTED, a service that is not running is HOST_RESTART_NOT_RUNNING (`vps up` deploys
 * what is missing), and any other deployer (a stack shared with other services) is HOST_RESTART_UNSUPPORTED.
 */
export const judgeRestart = (scope: MachineScope, state: ServiceState): RestartJudgement => {
    if (state.state === "adopted") throw new Refusal("HOST_RESTART_ADOPTED", `${state.id} runs under another name on ${scope.name} (${state.found.map((item) => item.as).join(", ")}) and is adopted: the harness never redeploys or restarts it; nothing was changed`)
    const placement = placementOf(scope.catalog, state.id, scope.site)
    if (placement?.via !== "host-compose") throw new Refusal("HOST_RESTART_UNSUPPORTED", `${state.id} is not a host-compose project on ${scope.name} (${placement?.via ?? "no placement"}): restart takes one compose project, which shares no stack with another service; nothing was changed`)
    if (state.state !== "running") throw new Refusal("HOST_RESTART_NOT_RUNNING", `${state.id} is ${state.state} on ${scope.name} (${state.evidence}): a restart takes a running service; starci vps up ${scope.name} deploys what is missing. Nothing was changed`)
    const step = planUp(scope, [state]).find((one) => one.id === state.id)
    return { placement, step: step?.action === "update" ? step : undefined }
}

/** A line-by-line change from `current` to `desired`: the lines only one side holds, removed first (`- `), then added (`+ `); trailing whitespace is not a change. */
export const lineDiff = (current: string, desired: string): string[] => {
    const lines = (text: string): string[] => text.trimEnd().split(/\r?\n/)
    const had = lines(current)
    const want = lines(desired)
    const count = (items: readonly string[]): Map<string, number> => items.reduce((seen, line) => seen.set(line, (seen.get(line) ?? 0) + 1), new Map<string, number>())
    const wanted = count(want)
    const held = count(had)
    const take = (pool: Map<string, number>, line: string): boolean => {
        const left = pool.get(line) ?? 0
        if (left === 0) return false
        pool.set(line, left - 1)
        return true
    }
    const removed = had.filter((line) => !take(wanted, line))
    const added = want.filter((line) => !take(held, line))
    return [...removed.map((line) => `- ${line.trim()}`), ...added.map((line) => `+ ${line.trim()}`)]
}

/** The memory limits a rendered compose file sets for its service (`mem_limit`, `memswap_limit`), as the file writes them, or undefined. */
export const composeLimits = (compose: string): { readonly memLimit: string | undefined; readonly memswapLimit: string | undefined } => {
    const limitOf = (key: string): string | undefined => {
        const line = compose.split("\n").map((one) => one.trim()).find((one) => one.startsWith(`${key}:`))
        const value = line?.slice(key.length + 1).trim().replaceAll('"', "")
        return value !== undefined && /^[\d.]+[MG]$/.test(value) ? value : undefined
    }
    return { memLimit: limitOf("mem_limit"), memswapLimit: limitOf("memswap_limit") }
}

/** A byte count as Docker's limit reads: 0 is no limit, else whole GiB or MiB (`8G`, `512M`), else the bytes. */
export const bytesLabel = (bytes: number): string => {
    if (bytes === 0) return "none"
    if (bytes % 1024 ** 3 === 0) return `${String(bytes / 1024 ** 3)}G`
    if (bytes % 1024 ** 2 === 0) return `${String(bytes / 1024 ** 2)}M`
    return `${String(bytes)} bytes`
}

/** A compose size (`32G`) in bytes, for comparing with what a container runs with. */
export const sizeBytes = (size: string): number => megabytes(size) * 1024 ** 2

/** A running container of the project, read from `docker inspect` (memory and swap in bytes, 0 for none). */
export interface RunningContainer {
    readonly name: string
    readonly memory: number
    readonly swap: number
    readonly status: string
}

/** The script that reads the project's containers: one `ctr <name> <memory> <memory+swap> <status>` line each (read-only). */
export const containersScript = (project: string): string => {
    const label = shellQuote(`label=com.docker.compose.project=${project}`)
    return `for C in $(docker ps -a --filter ${label} --format '{{.Names}}'); do docker inspect --format 'ctr {{.Name}} {{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.State.Status}}' "$C"; done`
}

/** Reads the containers script's lines. */
export const readContainers = (stdout: string): RunningContainer[] =>
    stdout.split(/\r?\n/).flatMap((line) => {
        const match = /^ctr \/?(\S+) (-?\d+) (-?\d+) (\S+)$/.exec(line.trim())
        return match === null ? [] : [{ name: match[1] ?? "", memory: Number(match[2]), swap: Number(match[3]), status: match[4] ?? "" }]
    })

/** The line that says what the restart does to one container's memory limits: current against the rendered ones. */
export const limitsLine = (container: RunningContainer, desired: ReturnType<typeof composeLimits>): string => {
    // Docker reports MemorySwap as memory + swap: equal to the memory limit when the file sets memswap_limit to mem_limit (no swap at all), -1 for unlimited.
    const swap = container.swap === -1 ? "unlimited" : bytesLabel(container.swap)
    const next = desired.memLimit ?? "not set by the file"
    const nextSwap = desired.memswapLimit ?? "not set by the file"
    return `container ${container.name} (${container.status}): mem_limit ${bytesLabel(container.memory)} -> ${next}, memswap_limit ${swap} -> ${nextSwap}`
}

/** What `vps restart` found and did for one service. */
export interface MachineRestart {
    readonly machine: string
    readonly service: string
    readonly execute: boolean
    /** The state of the service now, with its config and image drift. */
    readonly state: ServiceState
    /** The step the restart runs: an update when the service drifted, else a restart of its containers as they are. */
    readonly step: UpStep
    /** Per drifted file: its label and the lines that change (`- ` the server's, `+ ` the rendered). */
    readonly files: readonly { readonly label: string; readonly changes: readonly string[] }[]
    /** One line per container of the project: its memory limits now against the rendered ones. */
    readonly limits: readonly string[]
    readonly outcome: UpOutcome | null
}

/** The restart of a service that already runs as its deployer renders it: its containers are stopped and started, nothing is rendered or recreated. */
export const restartStep = (id: string, project: string): UpStep => ({ id, action: "restart", detail: `runs as rendered: docker compose -p ${project} restart, then wait for its health`, rollback: null })

/** Marker lines of the read-only file probe: `@@file <index> present|absent`, then the file's content up to the next marker. */
const fileProbeScript = (files: readonly DesiredFile[]): string =>
    files.map((file, index) => `if [ -f ${shellQuote(file.path)} ]; then echo '@@file ${String(index)} present'; cat ${shellQuote(file.path)}; echo; else echo '@@file ${String(index)} absent'; fi`).join("\n")

/** Splits the file probe's output into the content of each file (undefined when absent). */
const readFileProbe = (stdout: string, count: number): (string | undefined)[] => {
    const held: (string | undefined)[] = Array.from({ length: count }, () => undefined)
    let at = -1
    let present = false
    let body: string[] = []
    const close = (): void => {
        if (at >= 0 && present) held[at] = body.join("\n")
    }
    for (const line of stdout.split(/\r?\n/)) {
        const marker = /^@@file (\d+) (present|absent)$/.exec(line)
        if (marker === null) {
            body.push(line)
            continue
        }
        close()
        at = Number(marker[1])
        present = marker[2] === "present"
        body = []
    }
    close()
    return held
}

const notAServer = (): Refusal => new Refusal("HOST_RESTART_LOCAL", "vps restart restarts a service of a server; local is not one")

/**
 * Restarts ONE service of the machine, a host-compose project its roles turn on and the harness owns. It judges that service alone (never the machine's
 * other services) and refuses one that is not enabled, adopted, not running or not a compose project of its own. Without `execute` it reads the server
 * (read-only) and says what would change: the files that differ with their changed lines and each container's memory limits now against the rendered ones.
 * With `execute` it takes the host's lock (one writer per host); a drifted service goes to its deployer's normal up (`compose up -d --wait`) and is rolled
 * back the way `vps up` does, one that runs as rendered has its containers restarted.
 */
export const machineRestart = async (name: string, service: string, context: VerbContext, options: { readonly execute: boolean }): Promise<MachineRestart> => {
    const scope = machineScope(name)
    if (scope.site === "local") throw notAServer()
    const id = restartTarget(scope, service)
    const only: MachineScope = { ...scope, services: [id] }
    const host = loadHost(scope.infraDir)
    const reach = await openReach(scope)
    if (reach === null) throw notAServer()
    try {
        const observed = await observe(reach)
        const [state] = await withConfigDrifts(only, reach, await judgeAll(only, observed, host, context.cwd))
        if (state === undefined) throw new Refusal("HOST_RESTART_NOT_ENABLED", `${id} was not judged on ${name}`)
        const judged = judgeRestart(only, state)
        const { placement } = judged
        const adapter = placement.via === "host-compose" ? HOST_COMPOSE_ADAPTERS.get(placement.project) : undefined
        if (adapter === undefined || placement.via !== "host-compose") throw new Refusal("HOST_SERVICE_UNBUILT", `no host-compose adapter for ${id}`)
        const step = judged.step ?? restartStep(id, placement.project)
        const desired = adapter.files(reach.policy, reach.server, scope.infraDir)
        const held = readFileProbe((await run(reach, fileProbeScript(desired))).stdout, desired.length)
        const files = desired.flatMap((file, index) => {
            const there = held[index]
            if (there !== undefined && contentDigest(there) === contentDigest(file.content)) return []
            return [{ label: file.label, changes: there === undefined ? ["(not on the server)"] : lineDiff(there, file.content) }]
        })
        const compose = desired.find((file) => file.label.endsWith("compose.yaml"))
        const rendered = composeLimits(compose?.content ?? "")
        const limits = readContainers((await run(reach, containersScript(placement.project))).stdout).map((container) => limitsLine(container, rendered))
        if (!options.execute) return { machine: name, service: id, execute: false, state, step, files, limits, outcome: null }
        const wait = placement.waitSeconds ?? only.catalog.waitSeconds
        const outcome = await withMachineLock(name, reach, async (): Promise<UpOutcome | null> => {
            if (step.action === "restart") {
                const answer = await run(reach, `docker compose -p ${shellQuote(placement.project)} restart`)
                const health = answer.exitCode === 0 ? await awaitHealthy(only, reach, id, host, context.cwd, wait) : { ok: false, evidence: headline(answer.stderr) || `exit ${String(answer.exitCode)}` }
                return { id, action: step.action, outcome: health.ok === true ? "restarted" : "failed", detail: health.ok === true ? `healthy: ${health.evidence}` : `never healthy (${health.evidence})` }
            }
            const [done] = await runUpPlan(
                only,
                [step],
                {
                    deploy: async (one, two) => deploy(only, reach, one, two, context, host, NO_EXTRAS),
                    awaitHealthy: async (one) => awaitHealthy(only, reach, one.id, host, context.cwd, wait),
                    rollback: async (_one, two) => rollbackUpdate(reach, two, state),
                    progress: context.progress,
                },
                { rollback: true },
            )
            return done ?? null
        })
        return { machine: name, service: id, execute: true, state, step, files, limits, outcome }
    } finally {
        reach.session.close()
    }
}

/** The lines `vps restart` prints: the state, each file that differs with its changed lines, each container's limits, the step and what it touches. */
const restartLines = (done: MachineRestart): string[] => {
    const { state, step } = done
    return [
        `vps restart ${done.machine} ${done.service}: ${done.execute ? "executed" : "dry run (add --execute to apply)"}`,
        `  state: ${state.state} (${state.evidence})`,
        ...(state.configDrift.length === 0 && state.drift.length === 0 ? [] : [`  drift: ${[...state.configDrift, ...state.drift].join("; ")}`]),
        ...done.files.flatMap((file) => [`  ${file.label}:`, ...file.changes.map((line) => `    ${line}`)]),
        ...done.limits.map((line) => `  ${line}`),
        `  step: ${step.detail}`,
        `  rollback: ${step.rollback ?? "none"}`,
        "  a build running through the service is killed; the cache volume is kept",
        `  touches only ${done.service}: no other service, app stack, firewall or Docker setting`,
        ...(done.outcome === null ? [] : [`  outcome: ${done.outcome.outcome} (${done.outcome.detail})`]),
    ]
}

export const vpsRestartVerb = defineVerb({
    path: ["vps", "restart"],
    summary: "restart exactly ONE service of a server, a host-compose project its roles turn on and the harness owns (buildkit): it judges that service alone and refuses one that is not enabled, adopted, not running or not a compose project of its own; a dry run until --execute that reads the server read-only and prints the files that differ with their changed lines and each container's memory limits now against the rendered ones; --execute takes the host lock (one writer per host) and either runs its deployer for a drifted service (`compose up -d --wait`, rolled back when never healthy) or restarts the containers of one that runs as rendered; a build in flight is killed, the cache volume stays, no other service is touched",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-restart",
    flags: {
        id: { kind: "string", summary: "the server: a machine of settings.yaml", required: true, positional: true },
        service: { kind: "string", summary: "the service of the machine's roles (buildkit or starci.buildkit)", required: true },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const done = await machineRestart(flags.id, flags.service, context, { execute: flags.execute })
        const failed = done.outcome !== null && done.outcome.outcome !== "updated" && done.outcome.outcome !== "restarted"
        return { data: { ...done }, message: restartLines(done).join("\n"), ...(failed ? { exitCode: 1 } : {}) }
    },
})
