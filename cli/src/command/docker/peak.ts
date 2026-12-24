import { setTimeout as delay } from "node:timers/promises"
import { z } from "zod"

/**
 * The memory a `docker compose up` takes, read from its containers: the docker client only talks to the daemon, so its own size says nothing. A figure too small
 * would let the pool admit what the machine cannot hold, so every doubt gives null (unmeasured), never the part that could be read.
 */

/** Runs a read of docker and returns its output, or null when it failed. */
export type DockerRead = (args: readonly string[]) => Promise<string | null>

const UNITS: Readonly<Record<string, number>> = { b: 1 / 1024 ** 2, kib: 1 / 1024, mib: 1, gib: 1024, tib: 1024 ** 2, kb: 1000 / 1024 ** 2, mb: 1000 ** 2 / 1024 ** 2, gb: 1000 ** 3 / 1024 ** 2 }

/** The MiB in use of a `docker stats` MemUsage (`12.5MiB / 7.6GiB`), or null when it is not one. */
export const usageMb = (text: string): number | null => {
    const match = /^\s*([\d.]+)\s*([kmgt]?i?b)\s*\//iu.exec(text)
    const unit = UNITS[(match?.[2] ?? "").toLowerCase()]
    const value = Number(match?.[1])
    return unit === undefined || !Number.isFinite(value) ? null : value * unit
}

const configSchema = z.object({ services: z.record(z.string(), z.looseObject({ build: z.unknown().optional() })) })

/** Whether `up` may build an image. BuildKit builds in the daemon or in a container of its own, so no container of the project shows that memory. */
export const mayBuild = async (compose: readonly string[], has: (name: string) => boolean, read: DockerRead): Promise<boolean> => {
    if (has("no-build")) return false
    if (has("build")) return true
    const text = await read([...compose, "config", "--format", "json"])
    if (text === null) return true
    try {
        return Object.values(configSchema.parse(JSON.parse(text)).services).some((service) => service.build !== undefined)
    } catch {
        return true
    }
}

/** The time between two samples, how many in a row must show no growth, and how long the containers get to reach that. */
export interface Pace {
    readonly everyMs: number
    readonly steady: number
    readonly settleMs: number
}

const PACE: Pace = { everyMs: 1000, steady: 3, settleMs: 60_000 }

/** Growth between two samples that still counts as steady. */
const STEADY_SHARE = 0.05

/** Watches the containers of one compose project while it comes up. */
export interface Meter {
    /** Samples from now until `peak` is read. */
    readonly start: () => void
    /**
     * The most the project's containers held together, in MiB. It waits until they stop growing, since a container that has only just started shows a fraction of
     * what it takes. Null when a read failed, a container is gone or not running at the end, one never showed memory, or they still grew when the time was up.
     */
    readonly peak: () => Promise<number | null>
    /** Ends the sampling without an answer. */
    readonly stop: () => void
}

/** One look at the project: every container it has, and the MiB of each that runs. */
interface Sample {
    readonly ids: readonly string[]
    readonly mb: ReadonlyMap<string, number>
}

export const containerMeter = (compose: readonly string[], read: DockerRead, pace: Pace = PACE): Meter => {
    const seen = new Set<string>()
    let most = 0
    // The wait between two samples holds the process, since `peak` waits for the sampling to end; so ending it wakes the wait.
    const ended = new AbortController()
    let sampling: Promise<void> = Promise.resolve()

    const sample = async (): Promise<Sample | null> => {
        const list = await read([...compose, "ps", "--all", "--quiet", "--no-trunc"])
        if (list === null) return null
        const ids = list.split(/\s+/u).filter((id) => id !== "")
        for (const id of ids) seen.add(id)
        if (ids.length === 0) return { ids, mb: new Map() }
        const stats = await read(["stats", "--no-stream", "--no-trunc", "--format", "{{.ID}}\t{{.MemUsage}}", ...ids])
        if (stats === null) return null
        const mb = new Map<string, number>()
        for (const line of stats.split("\n")) {
            const [id = "", usage = ""] = line.trim().split("\t")
            const used = usageMb(usage)
            if (used !== null && used > 0) mb.set(id, used)
        }
        most = Math.max(most, total(mb))
        return { ids, mb }
    }

    return {
        start: () => {
            sampling = (async () => {
                for (;;) {
                    await sample()
                    if (ended.signal.aborted) return
                    await delay(pace.everyMs, undefined, { signal: ended.signal }).catch(() => undefined)
                }
            })()
        },
        stop: () => { ended.abort() },
        peak: async () => {
            ended.abort()
            await sampling
            const deadline = Date.now() + pace.settleMs
            let before = 0
            let steady = 0
            for (;;) {
                const now = await sample()
                // Every container seen since the start must be there and running: one that ended took an amount nobody read.
                if (now === null || seen.size === 0 || [...seen].some((id) => !now.mb.has(id))) return null
                const sum = total(now.mb)
                steady = sum <= before * (1 + STEADY_SHARE) ? steady + 1 : 0
                before = Math.max(before, sum)
                if (steady >= pace.steady) return Math.ceil(most)
                if (Date.now() >= deadline) return null
                await delay(pace.everyMs)
            }
        },
    }
}

const total = (mb: ReadonlyMap<string, number>): number => [...mb.values()].reduce((sum, value) => sum + value, 0)
