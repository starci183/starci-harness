import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { systemCodeOf } from "../errors.ts"
import type { MachineProcess } from "../journal.ts"
import type { MachineProcesses } from "../ports.ts"

/** The place of the start time among the fields after the name of the program in `/proc/<pid>/stat`, and of its state. */
const START_FIELD = 19
const STATE_FIELD = 0

const STOPPED_TWICE = 130

/** The fields after the name in `/proc/<pid>/stat`; the name itself may hold spaces and brackets. Null where the system has no such file or the program is gone. */
const statOf = (pid: number): readonly string[] | null => {
    try {
        const text = readFileSync(`/proc/${pid.toString()}/stat`, "utf8")
        return text.slice(text.lastIndexOf(")") + 2).split(" ")
    } catch {
        return null
    }
}

const bootOf = (): string => {
    try {
        return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()
    } catch {
        return ""
    }
}

const markOf = (pid: number): string | null => {
    const start = statOf(pid)?.[START_FIELD]
    return start === undefined ? null : `${bootOf()}:${start}`
}

const exists = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return true
    } catch (error) {
        // a program of somebody else is there as well
        return systemCodeOf(error) === "EPERM"
    }
}

/** True where the system names a program by the moment it started. There one without a mark was gone before it could be named. */
const hasMarks = (): boolean => statOf(process.pid) !== null

/** The programs of this system. On Linux a program is told from a later one with the same pid by the boot and the moment it started; elsewhere by its pid alone. */
export class SystemProcesses implements MachineProcesses {
    private readonly restart: readonly string[]

    /** `restart` starts this program again: its file, and the script when that file is Node itself. */
    constructor(restart: readonly string[]) {
        this.restart = restart
    }

    self(): MachineProcess {
        return this.mark(process.pid)
    }

    mark(pid: number): MachineProcess {
        return { pid, mark: markOf(pid) }
    }

    alive({ pid, mark }: MachineProcess): boolean {
        if (!exists(pid)) return false
        // a program that has ended and that nobody has asked about yet does no more work
        if (statOf(pid)?.[STATE_FIELD] === "Z") return false
        return mark === null ? !hasMarks() : markOf(pid) === mark
    }

    startDetached(args: readonly string[]): Promise<void> {
        const [program = process.execPath, ...before] = this.restart
        return new Promise((resolve, reject) => {
            const child = spawn(program, [...before, ...args], { detached: true, stdio: "ignore", windowsHide: true })
            child.once("error", reject)
            child.once("spawn", () => {
                child.unref()
                resolve()
            })
        })
    }

    onStop(callback: () => void): () => void {
        const asked = { once: false }
        const stop = (): void => {
            if (asked.once) process.exit(STOPPED_TWICE)
            asked.once = true
            callback()
        }
        const stay = (): void => undefined
        process.on("SIGINT", stop)
        process.on("SIGTERM", stop)
        // without a listener a lost terminal would end the program in the middle of a step
        process.on("SIGHUP", stay)
        return () => {
            process.off("SIGINT", stop)
            process.off("SIGTERM", stop)
            process.off("SIGHUP", stay)
        }
    }
}
