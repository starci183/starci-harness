import { existsSync, realpathSync } from "node:fs"
import { isAbsolute, join, relative, resolve } from "node:path"
import { captureTool, pidAlive } from "../../shared/exec.js"
import type { HostProcess } from "../../shared/process-table.js"

const contains = (folder: string, path: string): boolean => {
    const rel = relative(folder, path)
    return !isAbsolute(rel) && rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\")
}

/** A live holder blocks collection; process arguments are inspected internally and are never included in the result. */
export const processBlockReason = (path: string, processes: readonly HostProcess[], callerPid = process.pid): string | undefined => {
    const table = new Map(processes.map((one) => [one.pid, one]))
    const own = new Set<number>([callerPid])
    let at = table.get(callerPid)
    while (at !== undefined && !own.has(at.ppid)) {
        own.add(at.ppid)
        at = table.get(at.ppid)
    }
    const spelling = (value: string): string => value.replaceAll("\\", "/").toLowerCase()
    const holder = processes.find((one) => {
        if (own.has(one.pid)) return false
        if (one.cwd !== null) {
            try {
                if (contains(path, existsSync(one.cwd) ? realpathSync(one.cwd) : resolve(one.cwd))) return true
            } catch {
                return true
            }
        }
        return spelling(one.commandLine).includes(spelling(path))
    })
    return holder === undefined ? undefined : `live or ambiguous holder pid ${String(holder.pid)}; finish its work before collecting`
}

/** How long ended processes get to exit on SIGTERM before SIGKILL (POSIX), and how long a reap waits for them to be gone. */
const GRACE_MS = 3_000

const pause = async (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** Waits in 100 ms pauses, up to the grace period, while any of `pids` is still alive. */
const waitGone = async (pids: readonly number[], waited = 0): Promise<void> => {
    if (waited >= GRACE_MS || !pids.some(pidAlive)) return
    await pause(100)
    await waitGone(pids, waited + 100)
}

/** Ends each pid, never its tree by parent id (a reused parent id would take strangers): taskkill /F on Windows, SIGTERM then SIGKILL elsewhere. */
export const endAll = async (pids: readonly number[]): Promise<void> => {
    if (pids.length === 0) return
    if (process.platform === "win32") {
        const taskkill = join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "taskkill.exe")
        await captureTool(taskkill, [...pids.flatMap((pid) => ["/PID", String(pid)]), "/F"], process.cwd(), { timeoutMs: 30_000 }).catch(() => undefined)
    } else {
        const signal = (name: NodeJS.Signals): void => {
            for (const pid of pids) {
                try {
                    process.kill(pid, name)
                } catch {
                    // Gone already, or not this user's: the look after the kill says which.
                }
            }
        }
        signal("SIGTERM")
        await waitGone(pids)
        signal("SIGKILL")
    }
    await waitGone(pids)
}
