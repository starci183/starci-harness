import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { hostname } from "node:os"
import { join, resolve } from "node:path"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { captureToolSync, pidAlive } from "../../shared/exec.js"
import { sharedStateBase } from "../../shared/state/ledger.js"
import { runtimeConfig } from "../config/runtime-config.js"

/**
 * `.config/lanes.yaml`: the folder lane worktrees live in, how long a run whose caller is gone is left alone, and what the janitor deletes; and the lock files that
 * are no row of the host store (the dev push's). What excludes two commands of a host is in locks.ts, and how many run is the pool's to say (shared/heavy/pool.ts).
 */

const lanesSchema = z.strictObject({
    schema: z.literal("starci/lanes"),
    root: z.string().min(1).nullable(),
    reap: z.strictObject({ graceMinutes: z.number().positive() }).optional(),
    janitor: z
        .strictObject({
            idleHours: z.number().positive(),
            touchedMinutes: z.number().nonnegative().optional(),
            dirs: z.array(z.string().regex(/^[A-Za-z0-9._-]+$/)).min(1),
            docker: z.strictObject({ buildCacheHours: z.number().positive(), batch: z.number().int().positive() }).optional(),
        })
        .optional(),
})

/** .config/lanes.yaml, validated. */
export type LaneRules = z.infer<typeof lanesSchema>

/** The schema of .config/lanes.yaml. */
export const LANES_SCHEMA = "starci/lanes"

/** Loads and validates .config/lanes.yaml over the built-in defaults. */
export const loadLaneRules = (): LaneRules => {
    const file = ".config/lanes.yaml"
    let raw: unknown
    try {
        raw = runtimeConfig("lanes.yaml")
    } catch (error: unknown) {
        throw new Refusal("INFRA_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = lanesSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    return parsed.data
}

/** The configured root alone: STARCI_LANES_DIR, else `root` of .config/lanes.yaml; undefined when neither names one. */
export const configuredLanesRoot = (rules?: LaneRules): string | undefined => {
    const env = process.env.STARCI_LANES_DIR
    if (env !== undefined && env !== "") return resolve(env)
    const root = (rules ?? loadLaneRules()).root
    return root === null ? undefined : resolve(root)
}

/** The lanes folder: the flag, else STARCI_LANES_DIR, else `root` of .config/lanes.yaml, else `<shared harness state>/lanes`. */
export const lanesRoot = (flag: string | undefined, rules?: LaneRules): string =>
    flag !== undefined && flag !== "" ? resolve(flag) : (configuredLanesRoot(rules) ?? join(sharedStateBase(), "lanes"))

/** A lane name the locks and lock files can carry: no blank, since the first word of a lock file is its holder. */
export const checkHolder = (holder: string): string => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(holder)) throw new Refusal("LANE_NAME_INVALID", `"${holder}" is not a lane name (letters, digits, dot, dash, underscore)`)
    return holder
}

/**
 * Takes a lock file whole and alone: the content goes to a temporary file that is hard-linked into place, and a link fails when the
 * lock exists, so only one taker wins and nobody reads an empty lock.
 */
export const takeLockFile = (file: string, content: string): boolean => {
    mkdirSync(join(file, ".."), { recursive: true })
    const temporary = `${file}.${String(process.pid)}.${String(Date.now())}.tmp`
    writeFileSync(temporary, content)
    try {
        linkSync(temporary, file)
        return true
    } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "EEXIST") return false
        throw error
    } finally {
        unlinkSync(temporary)
    }
}

/** What a pid lock says about its holder. */
interface LockHolder {
    readonly pid: number | null
    /** When the holder's process started, epoch ms, where the lock states it. */
    readonly startMs: number | null
    readonly host: string | null
    readonly content: string
}

/** Reads a pid lock (`<holder> <iso> pid=N [start=<iso>] [host=<host>]`); undefined when the file is gone. */
export const readHolder = (file: string): LockHolder | undefined => {
    let content: string
    try {
        content = readFileSync(file, "utf8")
    } catch {
        return undefined
    }
    const pid = Number(/\bpid[= ](\d+)/.exec(content)?.[1] ?? "0")
    const host = /\bhost=(\S+)/.exec(content)?.[1] ?? null
    const start = Date.parse(/\bstart=(\S+)/.exec(content)?.[1] ?? "")
    return { pid: pid > 0 ? pid : null, startMs: Number.isNaN(start) ? null : start, host, content }
}

/** A registered worktree of a repository found under the lanes folder. */
interface KnownWorktree {
    readonly path: string
    readonly branch: string | undefined
}

/**
 * The worktrees of every repository that has a checkout directly under `root` (`git worktree list --porcelain` once per repository),
 * without entering a link; undefined when no repository is found there, so nothing can be said about a lane.
 */
export const worktreesUnder = (root: string): { readonly repos: number; readonly worktrees: readonly KnownWorktree[] } | undefined => {
    let folders: string[]
    try {
        folders = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(root, entry.name))
    } catch {
        return undefined
    }
    const caseless = (path: string): string => (process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path))
    const seen = new Set<string>()
    const worktrees: KnownWorktree[] = []
    let repos = 0
    for (const folder of folders) {
        if (seen.has(caseless(folder)) || !existsSync(join(folder, ".git"))) continue
        const run = captureToolSync("git", ["worktree", "list", "--porcelain"], folder, 15_000)
        if (run.exitCode !== 0) continue
        repos += 1
        for (const block of run.stdout.split(/\r?\n\r?\n/)) {
            const lines = block.split(/\r?\n/)
            const path = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length)
            if (path === undefined || path === "") continue
            const branch = lines.find((line) => line.startsWith("branch "))?.slice("branch ".length).replace(/^refs\/heads\//, "")
            seen.add(caseless(path))
            worktrees.push({ path: resolve(path), branch })
        }
    }
    return repos === 0 ? undefined : { repos, worktrees }
}

/** Removes a lock file whose content is still `read`'s; false when it changed under the release. */
const releaseIfSame = (file: string, read: LockHolder): boolean => {
    const aside = `${file}.release.${String(process.pid)}.${String(Date.now())}`
    try {
        renameSync(file, aside)
    } catch {
        return false
    }
    const content = existsSync(aside) ? readFileSync(aside, "utf8") : ""
    if (content !== read.content) {
        try {
            linkSync(aside, file)
        } catch {
            // a new holder took the lock meanwhile; the aside copy is the old holder's and goes
        }
        unlinkSync(aside)
        return false
    }
    unlinkSync(aside)
    return true
}

/**
 * Takes a pid lock (the dev push's `_dev-push*.lock`): a lock whose pid does not run on this machine
 * is stale, so it is taken over and `say` gets one line naming the dead pid; a live pid, a lock with no pid or one written on another
 * host keeps it held (false). A lock that changed between the read and the takeover is left to its new holder.
 */
export const takeLiveLock = (file: string, content: string, say: (line: string) => void, alive: (pid: number) => boolean = pidAlive): boolean => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        if (takeLockFile(file, content)) return true
        const held = readHolder(file)
        if (held === undefined) continue
        if (held.pid === null || (held.host !== null && held.host !== hostname()) || alive(held.pid)) return false
        if (releaseIfSame(file, held)) say(`${file}: its holder pid ${String(held.pid)} is not alive on this machine; taking the stale lock over`)
    }
    return takeLockFile(file, content)
}
