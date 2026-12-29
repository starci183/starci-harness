import type { ChildProcess } from "node:child_process"
import { execa, execaSync } from "execa"
import type { Options, ResultPromise, SyncOptions, SyncResult } from "execa"

export { resolveExecutable } from "./command-paths.ts"

type Fixed = "shell" | "extendEnv" | "verbose" | "reject" | "cleanup" | "node" | "preferLocal"

/** Options for a child process. Pass env to supply the entire environment. */
export type RunOptions = Options & Partial<Record<Fixed, never>>

/** Options for a blocking command. */
export type RunSyncOptions = SyncOptions & Partial<Record<Fixed, never>>

// libuv fills these from the parent on Windows even when the child has an explicit env.
// Keep SystemRoot available to Windows itself. Node aborts at startup without it.
const windowsDefaults = "HOMEDRIVE HOMEPATH LOGONSERVER PATH SYSTEMDRIVE TEMP USERDOMAIN USERNAME USERPROFILE WINDIR".split(" ")

function launchEnvironment(env: RunOptions["env"]): { env?: NonNullable<RunOptions["env"]> } {
    if (process.platform !== "win32" || env === undefined) return {}
    const isolated = { ...env }
    const supplied = new Set(Object.keys(env).map(key => key.toUpperCase()))
    for (const name of windowsDefaults) {
        if (!supplied.has(name)) isolated[name] = ""
    }
    for (const key of Object.keys(env)) {
        if (env[key] === undefined && windowsDefaults.includes(key.toUpperCase())) isolated[key] = ""
    }
    return { env: isolated }
}

function policy(options: RunOptions | RunSyncOptions) {
    if ("shell" in options && options.shell !== false) throw new TypeError("Pass a file and literal arguments without a shell")
    return {
        shell: false,
        verbose: "none",
        reject: false,
        preferLocal: false,
        node: false,
        extendEnv: options.env === undefined,
        ...launchEnvironment(options.env),
    } as const
}

/** Start a command with literal arguments and return a controllable child whose result includes failures. */
export function run<const T extends RunOptions = { readonly encoding?: "utf8" }>(file: string, args: readonly string[], options?: T): ResultPromise<T> {
    const given = options ?? {}
    return execa(file, args, { ...given, ...policy(given), cleanup: options?.detached !== true }) as unknown as ResultPromise<T>
}

type Descriptor = "pipe" | "ignore" | "inherit" | number

/** Native handles for stream owners, including backup and lock descriptors beyond fd 9. */
export type StartProcessOptions = Omit<RunOptions, "buffer" | "stdio" | "stdin" | "stdout" | "stderr"> & {
    readonly stdio?: "pipe" | "ignore" | "inherit" | readonly [Descriptor, Descriptor, Descriptor, ...Descriptor[]]
}

/** Start an unbuffered command. The caller owns the returned Node streams and its original descriptors. */
export function startProcess(file: string, args: readonly string[], options: StartProcessOptions = {}): ChildProcess {
    const { stdio = "pipe", ...rest } = options
    if (typeof stdio !== "string") {
        for (const fd of stdio) {
            if (typeof fd === "number" && (!Number.isInteger(fd) || fd < 0 || fd > 0x7fff_ffff)) {
                throw new RangeError("Expected a non-negative signed 32-bit file descriptor")
            }
        }
    }
    // Execa's type lists numeric literals 0..9. Its runtime forwards the validated descriptor to Node.
    return run(file, args, { ...rest, stdio, buffer: false } as RunOptions).nodeChildProcess
}

/** Run a blocking command with the same environment and failure policy. */
export function runSync<const T extends RunSyncOptions = { readonly encoding?: "utf8" }>(file: string, args: readonly string[], options?: T): SyncResult<T> {
    const given = options ?? {}
    return execaSync(file, args, { ...given, ...policy(given) }) as unknown as SyncResult<T>
}
