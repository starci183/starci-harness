import { lstatSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { UsageError } from "../../shared/errors.js"
import { readRuns } from "../../shared/state/runs.js"

/** Default minimum age in minutes before a temp scratch entry is eligible for reaping. */
export const DEFAULT_TEMP_REAP_MINUTES = 60

/** Known harness and test scratch entry prefixes in the OS temp directory (matched case-insensitively). */
export const TEMP_SCRATCH_PREFIXES: readonly string[] = [
    "built-packages-",
    "starci-",
    "hfs-",
    "check-",
    "one-",
    "tw-",
    "terraform-",
    "mat-",
    "error-",
    "lint-",
    "jtr-",
    "ctxprobe-",
]

/** One scratch entry in the temp folder that matched a known prefix and exceeded the age threshold. */
export interface TempReapCandidate {
    readonly name: string
    readonly path: string
    readonly ageMinutes: number
}

/** Options for reaping stale scratch entries in a temp directory. */
export interface TempReapOptions {
    /** Temp directory to scan (default: `os.tmpdir()`). */
    readonly tempDir?: string | undefined
    /** Minimum age in minutes before an entry is eligible (default: 60). */
    readonly ageMinutes?: number | undefined
    /** Slot root holding `_runs/*.json` whose active `cwd` entries must be skipped. */
    readonly lanesRoot?: string | undefined
    /** Extra active working directories to protect (in addition to `<lanesRoot>/_runs/*.json`). */
    readonly activeCwds?: readonly string[] | undefined
    /** Current epoch ms (default: `Date.now()`). */
    readonly nowMs?: number | undefined
    /** When true, delete eligible entries; when false, dry-run only. */
    readonly execute: boolean
}

/** Result of a temp-reap pass (dry-run or `--execute`). */
export interface TempReapReport {
    readonly tempDir: string
    readonly ageMinutes: number
    readonly execute: boolean
    readonly candidates: readonly TempReapCandidate[]
    readonly removed: readonly string[]
    readonly skippedLocked: number
    readonly skippedActive: number
}

/** Validates `--temp-minutes` (whole non-negative integer, default 60). */
export const parseTempMinutes = (raw: string | undefined): number => {
    if (raw === undefined) return DEFAULT_TEMP_REAP_MINUTES
    if (!/^\d+$/.test(raw)) throw new UsageError("--temp-minutes takes a whole number of minutes (0 or greater)")
    return Number(raw)
}

/** True when `name` (case-insensitive) starts with a known harness/test scratch prefix. */
export const isTempScratchName = (name: string): boolean => {
    const lower = name.toLowerCase()
    return TEMP_SCRATCH_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

const normalizePath = (target: string): string => {
    let resolved = resolve(target)
    try {
        resolved = realpathSync.native(resolved)
    } catch {
        // Keep the resolved path when it cannot be realpath'd (e.g. broken symlink or missing target).
    }
    const slashed = resolved.replaceAll("\\", "/").replace(/\/+$/, "")
    return process.platform === "win32" ? slashed.toLowerCase() : slashed
}

const matchesOrContains = (entryKey: string, activeKey: string): boolean =>
    entryKey === activeKey || activeKey.startsWith(`${entryKey}/`)

/**
 * Unlinks a symlink or Windows directory junction as a link itself without touching its target (contexts/machine/computer/linked-install.yaml).
 */
const unlinkLink = (linkPath: string): void => {
    try {
        unlinkSync(linkPath)
    } catch {
        // On Windows, a directory junction may require rmdirSync to remove the reparse point itself.
        rmdirSync(linkPath)
    }
}

/**
 * Removes a file, symlink/junction, or directory tree safely, its links first:
 * symlinks and Windows directory junctions are unlinked as links FIRST and NEVER traversed.
 * Only real directories (`stat.isDirectory() && !stat.isSymbolicLink()`) are recursed into.
 */
export const unlinkSafeTree = (targetPath: string): void => {
    const stat = lstatSync(targetPath)
    if (stat.isSymbolicLink()) {
        unlinkLink(targetPath)
        return
    }
    if (stat.isDirectory()) {
        for (const child of readdirSync(targetPath)) {
            unlinkSafeTree(join(targetPath, child))
        }
        rmdirSync(targetPath)
        return
    }
    unlinkSync(targetPath)
}

/**
 * Scans `tempDir` for stale harness/test scratch entries older than `ageMinutes`, skipping any entry
 * matching or containing an active run's `cwd` from `<lanesRoot>/_runs/*.json`.
 * In dry-run mode (`execute: false`), reports candidates without deleting.
 * With `execute: true`, deletes each candidate via `unlinkSafeTree` and counts locked/busy errors in `skippedLocked`.
 */
export const reapTemp = (options: TempReapOptions): TempReapReport => {
    const tempDir = resolve(options.tempDir ?? tmpdir())
    const ageMinutes = options.ageMinutes ?? DEFAULT_TEMP_REAP_MINUTES
    const nowMs = options.nowMs ?? Date.now()
    const cutoffMs = ageMinutes * 60_000
    const activeKeys = [
        ...(options.lanesRoot === undefined ? [] : readRuns(options.lanesRoot).map((run) => run.cwd)),
        ...(options.activeCwds ?? []),
    ].map(normalizePath)

    let names: string[]
    try {
        names = readdirSync(tempDir).sort((left, right) => left.localeCompare(right))
    } catch {
        return { tempDir, ageMinutes, execute: options.execute, candidates: [], removed: [], skippedLocked: 0, skippedActive: 0 }
    }

    const candidates: TempReapCandidate[] = []
    const removed: string[] = []
    let skippedLocked = 0
    let skippedActive = 0

    for (const name of names) {
        if (!isTempScratchName(name)) continue
        const entryPath = join(tempDir, name)
        let stat
        try {
            stat = lstatSync(entryPath)
        } catch {
            continue
        }
        const entryKey = stat.isSymbolicLink()
            ? (process.platform === "win32" ? resolve(entryPath).replaceAll("\\", "/").toLowerCase() : resolve(entryPath).replaceAll("\\", "/"))
            : normalizePath(entryPath)
        if (activeKeys.some((activeKey) => matchesOrContains(entryKey, activeKey))) {
            skippedActive += 1
            continue
        }
        const lastMs = Math.max(stat.mtimeMs, stat.ctimeMs)
        const elapsedMs = nowMs - lastMs
        if (elapsedMs < cutoffMs) continue
        const entryAgeMinutes = Math.floor(elapsedMs / 60_000)
        candidates.push({ name, path: entryPath, ageMinutes: entryAgeMinutes })
        if (!options.execute) continue
        try {
            unlinkSafeTree(entryPath)
            removed.push(entryPath)
        } catch {
            skippedLocked += 1
        }
    }

    return {
        tempDir,
        ageMinutes,
        execute: options.execute,
        candidates,
        removed,
        skippedLocked,
        skippedActive,
    }
}

/** Human-readable report lines for a temp-reap pass. Pure. */
export const tempReapLines = (report: TempReapReport, execute: boolean): string[] => {
    const removedSet = new Set(report.removed)
    const entryLines = report.candidates.map((candidate) => {
        const verb = execute ? (removedSet.has(candidate.path) ? "REMOVED" : "SKIPPED (locked)") : "would remove"
        return `temp ${verb} ${candidate.name} (${String(candidate.ageMinutes)} min old)`
    })
    return [
        `temp dir ${report.tempDir}; threshold ${String(report.ageMinutes)} min`,
        ...entryLines,
        `temp: ${String(report.candidates.length)} candidate(s), ${String(report.removed.length)} removed, ${String(report.skippedActive)} skipped active, ${String(report.skippedLocked)} skipped locked${execute ? "" : " (dry run: pass --execute)"}`,
    ]
}
