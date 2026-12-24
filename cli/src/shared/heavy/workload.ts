import { statSync } from "node:fs"
import { join, resolve } from "node:path"
import { captureGitSync } from "../git.js"
import type { HeavyRules } from "./rules.js"
import type { Kind } from "./types.js"

/** The size of what a command judges, from git's index only: never from the sources themselves, which may hold credentials. */
export interface Workload {
    readonly files: number
    readonly bytes: number
    readonly lockBytes: number
}

const NOTHING: Workload = { files: 0, bytes: 0, lockBytes: 0 }
const sourceTotals = new Map<string, Workload>()

/** The indexed sources under `cwd`, or the size of its lockfile alone. A changed index invalidates the kept answer. */
export const workloadAt = (cwd: string, lockOnly: boolean): Workload => {
    if (lockOnly) return { ...NOTHING, lockBytes: statSync(join(cwd, "package-lock.json"), { throwIfNoEntry: false })?.size ?? 0 }
    const index = captureGitSync(["rev-parse", "--git-path", "index"], cwd)
    const stamp = index.exitCode === 0 ? statSync(resolve(cwd, index.stdout.trim()), { throwIfNoEntry: false })?.mtimeMs : undefined
    const key = `${cwd}:${String(stamp)}`
    const known = sourceTotals.get(key)
    if (known !== undefined && stamp !== undefined) return known
    const result = captureGitSync(["ls-files", "--format=%(objectsize)", "--", "*.ts", "*.tsx", "*.js", "*.jsx", "*.mts", "*.mjs", "*.cts", "*.cjs"], cwd)
    const sizes = result.exitCode === 0 ? result.stdout.split(/\r?\n/u).filter((line) => /^\d+$/u.test(line)).map(Number) : []
    const sample = { files: sizes.length, bytes: sizes.reduce((sum, bytes) => sum + bytes, 0), lockBytes: 0 }
    if (stamp !== undefined) sourceTotals.set(key, sample)
    return sample
}

/** The counters a kind's cost reads. */
export const inputsOf = (rules: HeavyRules, kind: Kind, cwd: string): Workload => {
    const cost = kind === "test" ? undefined : rules.workload[kind]
    return cost?.perFileMb || cost?.perKlocMb || cost?.perLockMiB ? workloadAt(cwd, kind === "install") : NOTHING
}

/** The source-size estimate a sample carries beside its measured peak. Nothing books it. */
export const estimateMb = (rules: HeavyRules, kind: Exclude<Kind, "test">, inputs: Workload): number => {
    const cost = rules.workload[kind]
    const floor = rules.caps[kind].capMb
    if (cost === undefined) return floor
    const kloc = inputs.bytes / rules.bytesPerLine / 1000
    return Math.max(floor, Math.ceil(cost.baseMb + inputs.files * (cost.perFileMb ?? 0) + kloc * (cost.perKlocMb ?? 0) + inputs.lockBytes / 1_048_576 * (cost.perLockMiB ?? 0)))
}
