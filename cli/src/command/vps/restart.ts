import { Refusal } from "../../shared/errors.js"
import { canonicalService, placementOf } from "../../core/services/host-roles.js"
import type { Placement } from "../../core/services/host-roles.js"
import { planUp } from "../../core/services/host-machine.js"
import type { MachineScope, ServiceState, UpStep } from "../../core/services/host-machine.js"
import { megabytes } from "../../core/infra/services.js"
import { shellQuote } from "../../core/infra/ssh.js"

/**
 * The pure half of `starci vps service restart <id> --service <name>` (core/host/machine.ts machineRestart): which one service of a machine
 * it names, whether that service may be restarted, what it would change and how the change reads. Nothing here reaches a server.
 */

/**
 * The one service a restart names: `<role>.<service>` or the bare name the catalog holds once (`buildkit`), which must be turned on for the
 * machine by its roles. A service the machine does not run is refused HOST_RESTART_NOT_ENABLED, never planned.
 */
export const restartTarget = (scope: MachineScope, name: string): string => {
    const id = canonicalService(scope.catalog, name)
    if (!scope.services.includes(id)) {
        throw new Refusal("HOST_RESTART_NOT_ENABLED", `${id} is not turned on for ${scope.name} (its roles turn on ${scope.services.join(", ")}); nothing was changed. Turn it on with starci vps set ${scope.name} --roles +${id}`)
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
 * the harness never redeploys it) is HOST_RESTART_ADOPTED, a service that is not running is HOST_RESTART_NOT_RUNNING (`host up --host` deploys
 * what is missing), and any other deployer (a stack shared with other services) is HOST_RESTART_UNSUPPORTED.
 */
export const judgeRestart = (scope: MachineScope, state: ServiceState): RestartJudgement => {
    if (state.state === "adopted") throw new Refusal("HOST_RESTART_ADOPTED", `${state.id} runs under another name on ${scope.name} (${state.found.map((item) => item.as).join(", ")}) and is adopted: the harness never redeploys or restarts it; nothing was changed`)
    const placement = placementOf(scope.catalog, state.id, scope.site)
    if (placement?.via !== "host-compose") throw new Refusal("HOST_RESTART_UNSUPPORTED", `${state.id} is not a host-compose project on ${scope.name} (${placement?.via ?? "no placement"}): restart takes one compose project, which shares no stack with another service; nothing was changed`)
    if (state.state !== "running") throw new Refusal("HOST_RESTART_NOT_RUNNING", `${state.id} is ${state.state} on ${scope.name} (${state.evidence}): a restart updates a running service; starci host up --host ${scope.name} deploys what is missing. Nothing was changed`)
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
export const composeLimits = (compose: string): { readonly memLimit: string | undefined; readonly memswapLimit: string | undefined } => ({
    memLimit: /^\s*mem_limit:\s*"?([0-9.]+[MG])"?\s*$/m.exec(compose)?.[1],
    memswapLimit: /^\s*memswap_limit:\s*"?([0-9.]+[MG])"?\s*$/m.exec(compose)?.[1],
})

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
export const containersScript = (project: string): string =>
    `for C in $(docker ps -a --filter ${shellQuote(`label=com.docker.compose.project=${project}`)} --format '{{.Names}}'); do docker inspect --format 'ctr {{.Name}} {{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.State.Status}}' "$C"; done`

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
