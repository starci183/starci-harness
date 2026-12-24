import { randomInt, randomUUID } from "node:crypto"
import { existsSync, readFileSync, unlinkSync } from "node:fs"
import { hostname } from "node:os"
import { join } from "node:path"
import { pidAlive } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { captureGit } from "../../shared/git.js"
import { readHolder, takeLiveLock } from "../resources/lanes.js"
import { processStartMs } from "../../shared/process-start.js"

/**
 * The one way the CLI runs `git worktree add`, `remove` and `prune`: one at a time per repository, whatever process or checkout asks. Git reads and
 * deletes the folders of `<common dir>/worktrees` without a lock of its own, so two at once fail on one the other is still writing or removing ("failed to
 * read .git/worktrees/<name>/commondir", "failed to delete '.git/worktrees/<name>': Directory not empty"). The lock is a pid lock in the git common dir,
 * which every checkout of the repository shares, held only while the git command runs: never over an install or a build. A holder that is gone is taken
 * over. A git typed by hand takes no lock.
 */

/** How long a command waits for the others of its repository before it fails (one add of a large repository takes well under a minute). */
export const WORKTREE_TURN_WAIT_MS = 10 * 60_000

/** How long one unchanged holder is waited for before its process start is read (a reused pid), and how long a lock that cannot be written is tried. */
const JUDGE_AFTER_MS = 5000

/** How far the recorded and the read start of one process may differ. */
const START_TOLERANCE_MS = 5000

/** The start of the message of a command that never got its turn: git did not run. */
export const WORKTREE_TURN_BUSY = "WORKTREE_TURN_BUSY"

/** The lock of the repository whose git common dir is `common`. Pure. */
export const worktreeTurnFile = (common: string): string => join(common, "starci-worktree-turn.lock")

/** Whether a run is one that never got its turn, so nothing was changed. Pure. */
export const missedTurn = (run: ToolRun): boolean => run.exitCode !== 0 && run.stderr.startsWith(WORKTREE_TURN_BUSY)

/** How a turn waits; the real values by default. */
export interface WorktreeTurnOptions {
    readonly waitMs?: number
    readonly pollMs?: number
    readonly judgeAfterMs?: number
}

const pause = (ms: number): Promise<void> => new Promise((settle) => setTimeout(settle, ms))

const failed = (reason: string): ToolRun => ({ exitCode: 1, timedOut: false, stdout: "", stderr: `${WORKTREE_TURN_BUSY}: ${reason}` })

/** Removes the lock while it is still ours; Windows may refuse for a moment while another process reads it. */
const release = async (file: string, mine: string): Promise<void> => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
        try {
            if (readFileSync(file, "utf8") === mine) unlinkSync(file)
            return
        } catch {
            if (!existsSync(file)) return
            await pause(50)
        }
    }
}

/** Runs `git worktree <args>` in `cwd` in the repository's turn. It answers as captureGit does; a command that never got its turn answers a failed run that names the holder. */
export const worktreeGit = async (cwd: string, args: readonly string[], options: WorktreeTurnOptions = {}): Promise<ToolRun> => {
    const { waitMs = WORKTREE_TURN_WAIT_MS, pollMs = 100, judgeAfterMs = JUDGE_AFTER_MS } = options
    const command = `git worktree ${args.join(" ")}`
    const read = await captureGit(["rev-parse", "--path-format=absolute", "--git-common-dir"], cwd)
    if (read.exitCode !== 0) return read
    const file = worktreeTurnFile(read.stdout.trim())
    const start = new Date(Date.now() - process.uptime() * 1000).toISOString()
    const mine = `worktree-${args[0] ?? ""} ${new Date().toISOString()} pid=${String(process.pid)} start=${start} host=${hostname()} turn=${randomUUID()}`
    const began = Date.now()
    let seen = { content: "", since: began, judged: false }
    let reused: string | undefined
    let refusedSince: number | undefined
    for (;;) {
        const held = readHolder(file)
        if (held !== undefined && held.content !== seen.content) seen = { content: held.content, since: Date.now(), judged: false }
        if (held?.pid != null && held.startMs !== null && held.host === hostname() && !seen.judged && Date.now() - seen.since >= judgeAfterMs) {
            seen.judged = true
            const runs = processStartMs(held.pid)
            if (runs !== null && Math.abs(runs - held.startMs) > START_TOLERANCE_MS) reused = held.content
        }
        let refusal = ""
        try {
            if (takeLiveLock(file, mine, () => undefined, (pid) => pidAlive(pid) && (reused === undefined || readHolder(file)?.content !== reused))) break
            refusedSince = undefined
        } catch (error) {
            // Windows answers EPERM while a released lock is still being deleted; one that lasts is a folder this process cannot write.
            refusal = error instanceof Error ? error.message : String(error)
            refusedSince ??= Date.now()
            if (Date.now() - refusedSince > JUDGE_AFTER_MS) return failed(`${command} did not run: the lock ${file} cannot be written: ${refusal}`)
        }
        if (Date.now() - began >= waitMs) {
            const holder = readHolder(file)?.content.trim()
            return failed(`${command} did not run: after ${String(Math.round(waitMs / 1000))} s another worktree command of this repository still holds ${file} (${holder ?? (refusal || "released just now")}); run it again when that one ends`)
        }
        await pause(pollMs + randomInt(Math.max(1, Math.floor(pollMs))))
    }
    try {
        return await captureGit(["worktree", ...args], cwd)
    } finally {
        await release(file, mine)
    }
}
