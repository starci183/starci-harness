import { execa, execaSync } from "execa"
import type { Options, ResultPromise, SyncOptions, SyncResult } from "execa"

export { resolveExecutable } from "./command-paths.ts"

type Fixed = "shell" | "extendEnv" | "verbose" | "reject" | "cleanup" | "node" | "preferLocal"

/** Options for a child process. Pass env to supply the entire environment. */
export type RunOptions = Options & Partial<Record<Fixed, never>>

/** Options for a blocking command. */
export type RunSyncOptions = SyncOptions & Partial<Record<Fixed, never>>

function policy(options: RunOptions | RunSyncOptions) {
    if ("shell" in options && options.shell !== false) throw new TypeError("Pass a file and literal arguments without a shell")
    return {
        shell: false,
        verbose: "none",
        reject: false,
        preferLocal: false,
        node: false,
        extendEnv: options.env === undefined,
    } as const
}

/** Start a command with literal arguments and return a controllable child whose result includes failures. */
export function run<const T extends RunOptions = { readonly encoding?: "utf8" }>(file: string, args: readonly string[], options?: T): ResultPromise<T> {
    const given = options ?? {}
    return execa(file, args, { ...given, ...policy(given), cleanup: options?.detached !== true }) as unknown as ResultPromise<T>
}

/** Run a blocking command with the same environment and failure policy. */
export function runSync<const T extends RunSyncOptions = { readonly encoding?: "utf8" }>(file: string, args: readonly string[], options?: T): SyncResult<T> {
    const given = options ?? {}
    return execaSync(file, args, { ...given, ...policy(given) }) as unknown as SyncResult<T>
}
