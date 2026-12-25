import { appendFileSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"

/**
 * The Docker sweep of the host janitor (`starci lane prune-installs`): Docker Desktop keeps its store in one WSL data disk (a vhdx) that only grows,
 * and the throwaway containers of checks, specs and probes left thousands of anonymous volumes and days of build cache in it (contexts/machine/host-stack/what.yaml
 * "Docker's disk"). The sweep removes three things and nothing else: build cache not used for `buildCacheHours` (`docker builder prune --filter
 * until=<h>h -f`), dangling images (untagged; `docker image rm` without force, so an image a container still uses is refused and kept), and unused
 * ANONYMOUS volumes (a 64-hex name and `dangling=true`: attached to no container, running or stopped), removed `batch` at a time so one call never
 * outlasts the Docker Desktop API (a single prune of two thousand volumes answered 502 and stopped the engine). A named volume, a container and a
 * tagged image are never touched. A dry run lists; `execute` removes and logs every removal in `<lanes>/_docker-janitor.log`.
 */

/** janitor.docker of .config/lanes.yaml. */
export interface DockerJanitorRules {
    /** Build cache unused this many hours is pruned. */
    readonly buildCacheHours: number
    /** How many images or volumes one `docker ... rm` call removes. */
    readonly batch: number
}

/** The seam the sweep calls docker through; the specs hand in a scripted one. */
export type DockerRunner = (args: readonly string[], timeoutMs: number) => Promise<ToolRun>

/** What the sweep did with one kind of object. */
export interface SweepPart {
    readonly candidates: readonly string[]
    readonly removed: readonly string[]
    /** One line per refusal docker gave (an image in use, a volume taken meanwhile), kept and reported. */
    readonly refused: readonly string[]
}

/** The result of one Docker sweep. */
export interface DockerSweep {
    readonly reachable: boolean
    /** Why the sweep did not run (docker missing or its engine down). */
    readonly reason: string | null
    readonly execute: boolean
    readonly buildCache: { readonly untilHours: number; readonly reclaimed: string | null; readonly error: string | null }
    readonly images: SweepPart
    readonly volumes: SweepPart
}

/** An anonymous volume's name: what Docker generates for a volume nobody named. */
const ANONYMOUS = /^[0-9a-f]{64}$/u

const SHORT_MS = 60_000
const PRUNE_MS = 600_000

/** The docker calls the sweep makes, as `<command> <subcommand>`: all light (a listing, a removal, a prune, the engine probe), none a build or a run. */
const JANITOR_DOCKER = new Set(["info", "image ls", "image rm", "volume ls", "volume rm", "builder prune"])

/**
 * The argv of a docker call the sweep may make, returned unchanged; any other call (`docker build`, `docker run`, `docker image build`,
 * `docker builder build`, compose) throws, so the janitor never spawns a heavy command outside the governor (`starci check heavy-sites`).
 */
export const janitorDockerArgs = (args: readonly string[]): readonly string[] => {
    const call = args[0] === "info" ? "info" : args.slice(0, 2).join(" ")
    if (!JANITOR_DOCKER.has(call)) throw new Error(`the docker janitor runs only light docker calls (${[...JANITOR_DOCKER].join(", ")}), not docker ${call}`)
    return args
}

const real: DockerRunner = (args, timeoutMs) => captureTool("docker", janitorDockerArgs(args), process.cwd(), { timeoutMs })

const lines = (text: string): string[] =>
    text
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line !== "")

const headline = (run: ToolRun): string => (run.timedOut ? "timed out" : (lines(run.stderr).at(-1) ?? lines(run.stdout).at(-1) ?? `exit ${String(run.exitCode)}`))

/** Splits a list into chunks of `size`. Pure. */
export const batches = <T>(items: readonly T[], size: number): T[][] => {
    const out: T[][] = []
    for (let at = 0; at < items.length; at += Math.max(1, size)) out.push(items.slice(at, at + Math.max(1, size)))
    return out
}

/** The unused anonymous volumes of a `docker volume ls --filter dangling=true` listing: a name that is not 64 hex is someone's named volume. Pure. */
export const anonymousVolumes = (listing: string): string[] => lines(listing).filter((name) => ANONYMOUS.test(name))

/** The space `docker builder prune` reports it reclaimed (`Total: 1.2GB`), or null when it printed none. Pure. */
export const reclaimedOf = (output: string): string | null => /^Total:\s*(\S+)/mu.exec(output)?.[1] ?? null

const remove = async (docker: DockerRunner, kind: "image" | "volume", names: readonly string[], batch: number, log: (line: string) => void): Promise<Pick<SweepPart, "removed" | "refused">> => {
    const removed: string[] = []
    const refused: string[] = []
    for (const part of batches(names, batch)) {
        const run = await docker([kind, "rm", ...part], SHORT_MS)
        // Each name docker removed is echoed on stdout (an image also prints its untagged and deleted layers); every other name of the batch stays.
        const echoed = new Set(lines(run.stdout).map((line) => line.replace(/^(Deleted|Untagged):\s*/u, "").replace(/^sha256:/u, "")))
        for (const name of part) {
            if (echoed.has(name)) {
                removed.push(name)
                log(`removed ${kind} ${name}`)
            }
        }
        for (const line of lines(run.stderr)) {
            refused.push(line)
            log(`kept ${kind}: ${line}`)
        }
        if (run.timedOut) {
            refused.push(`${kind} rm of ${String(part.length)} timed out; the sweep stopped there`)
            log(`stopped: ${kind} rm of ${String(part.length)} timed out`)
            break
        }
    }
    return { removed, refused }
}

/**
 * Sweeps the Docker store: a dry run (the default) lists what would go, `execute` removes it, each removal appended to `logFile`. Docker missing or its
 * engine down is no error: the sweep answers unreachable and changes nothing.
 */
export const sweepDocker = async (rules: DockerJanitorRules, execute: boolean, logFile: string | null, docker: DockerRunner = real): Promise<DockerSweep> => {
    const empty: SweepPart = { candidates: [], removed: [], refused: [] }
    const untilHours = rules.buildCacheHours
    const skipped = (reason: string): DockerSweep => ({ reachable: false, reason, execute, buildCache: { untilHours, reclaimed: null, error: null }, images: empty, volumes: empty })
    let probe: ToolRun
    try {
        probe = await docker(["info", "--format", "{{.ServerVersion}}"], SHORT_MS)
    } catch (error: unknown) {
        return skipped(`docker did not start: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (probe.exitCode !== 0) return skipped(`the docker engine does not answer: ${headline(probe)}`)
    const log = (line: string): void => {
        if (logFile === null || !execute) return
        mkdirSync(dirname(logFile), { recursive: true })
        appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`)
    }
    const images = await docker(["image", "ls", "--quiet", "--no-trunc", "--filter", "dangling=true"], SHORT_MS)
    const imageIds = images.exitCode === 0 ? [...new Set(lines(images.stdout).map((id) => id.replace(/^sha256:/u, "")))] : []
    const volumes = await docker(["volume", "ls", "--quiet", "--filter", "dangling=true"], SHORT_MS)
    const volumeNames = volumes.exitCode === 0 ? anonymousVolumes(volumes.stdout) : []
    const listErrors = (run: ToolRun, what: string): string[] => (run.exitCode === 0 ? [] : [`${what} could not be listed: ${headline(run)}`])
    if (!execute) {
        return {
            reachable: true,
            reason: null,
            execute,
            buildCache: { untilHours, reclaimed: null, error: null },
            images: { candidates: imageIds, removed: [], refused: listErrors(images, "dangling images") },
            volumes: { candidates: volumeNames, removed: [], refused: listErrors(volumes, "dangling volumes") },
        }
    }
    const pruned = await docker(["builder", "prune", "--force", "--filter", `until=${String(untilHours)}h`], PRUNE_MS)
    const reclaimed = pruned.exitCode === 0 ? (reclaimedOf(pruned.stdout) ?? "0B") : null
    log(pruned.exitCode === 0 ? `pruned build cache unused for ${String(untilHours)} h: ${String(reclaimed)} reclaimed` : `build cache prune failed: ${headline(pruned)}`)
    const imagePart = await remove(docker, "image", imageIds, rules.batch, log)
    const volumePart = await remove(docker, "volume", volumeNames, rules.batch, log)
    return {
        reachable: true,
        reason: null,
        execute,
        buildCache: { untilHours, reclaimed, error: pruned.exitCode === 0 ? null : headline(pruned) },
        images: { candidates: imageIds, removed: imagePart.removed, refused: [...listErrors(images, "dangling images"), ...imagePart.refused] },
        volumes: { candidates: volumeNames, removed: volumePart.removed, refused: [...listErrors(volumes, "dangling volumes"), ...volumePart.refused] },
    }
}

/** The report lines of a sweep. Pure. */
export const sweepLines = (sweep: DockerSweep): string[] => {
    if (!sweep.reachable) return [`docker: not swept (${String(sweep.reason)})`]
    const refused = [...sweep.images.refused, ...sweep.volumes.refused].map((line) => `docker: kept: ${line}`)
    if (!sweep.execute) {
        return [
            `docker: would prune build cache unused for ${String(sweep.buildCache.untilHours)} h, ${String(sweep.images.candidates.length)} dangling image(s) and ${String(sweep.volumes.candidates.length)} unused anonymous volume(s); dry run: pass --execute`,
            ...refused,
        ]
    }
    return [
        sweep.buildCache.error === null ? `docker: build cache unused for ${String(sweep.buildCache.untilHours)} h pruned, ${String(sweep.buildCache.reclaimed)} reclaimed` : `docker: build cache prune failed: ${sweep.buildCache.error}`,
        `docker: ${String(sweep.images.removed.length)} of ${String(sweep.images.candidates.length)} dangling image(s) and ${String(sweep.volumes.removed.length)} of ${String(sweep.volumes.candidates.length)} unused anonymous volume(s) removed`,
        ...refused,
    ]
}
