import { runtimeConfig } from "../config/runtime-config.js"
import { readHostSettings } from "../config/host-settings.js"
import type { HostSettings } from "../config/host-settings.js"
import { assertNotRemoving } from "../worktree/remove-lock.js"
import { connectHeavy } from "../../shared/heavy/host.js"
import { parseHeavyRules } from "../../shared/heavy/rules.js"
import type { HeavyRules } from "../../shared/heavy/rules.js"
import type { Kind } from "../../shared/heavy/types.js"

/** What the CLI hands the one door for heavy work (shared/heavy, which imports nothing of core/): the merged rules and the guard of a worktree being removed. */

/**
 * The rules of heavy work as they stand now: `.config/heavy.yaml` over the shipped defaults, with the disk marks of settings.yaml `host`, the one machine-level
 * place every CLI copy reads, over both. Read fresh at each call, so what the owner changes reaches a command already in the queue.
 */
export const readHeavyRules = (settings: () => Pick<HostSettings, "diskFloorMb" | "diskWarnMb" | "source"> = readHostSettings): HeavyRules => {
    const rules = parseHeavyRules(runtimeConfig("heavy.yaml"))
    const { diskFloorMb, diskWarnMb, source } = settings()
    return { ...rules, diskWarnMb: diskWarnMb ?? rules.diskWarnMb, ...(diskFloorMb === undefined ? {} : { diskFloorMb, diskFloorSource: `host.diskFloorMb (${source})` }) }
}

/** The kinds that write node_modules, its links or a build into the worktree they run in. */
const WRITES: ReadonlySet<Kind> = new Set<Kind>(["install", "build", "appBuild"])

/** Connects the door, once per process, before any verb runs. Never in a worktree `lane remove` is unlinking (core/worktree/remove-lock.ts). */
export const connectHeavyWork = (silent: boolean): void => {
    connectHeavy({
        rules: () => readHeavyRules(),
        guard: (kind, cwd) => { if (WRITES.has(kind)) assertNotRemoving(cwd) },
        silent: () => silent,
    })
}
