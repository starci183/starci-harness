import { basename } from "node:path"
import { installWorktree, devSyncCheckoutOf } from "../../shared/lane/lane-install.js"
import type { InstallSource } from "../../shared/lane/lane-install.js"
import { lanesRoot } from "../../shared/config/lanes.js"
import { landIntoForRepo } from "../../shared/config/machines.js"
import { assertNotRemoving } from "../../shared/worktree/remove-lock.js"
import { EXIT_TIMEOUT } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { TIMED_OUT } from "../../shared/heavy/index.js"
import type { RunResult } from "../../shared/heavy/index.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { installRoot, recoverAside, setAside } from "./detach.js"
import { ownModules } from "../../shared/packages/install-cache.js"
import { assertPrivate, npmPorts } from "./install.js"
import type { NpmPorts } from "./install.js"
import { handedOn, outcomeOf } from "../../shared/outcome.js"
import type { HandedOn } from "../../shared/outcome.js"

/** Runs one npm command of a clean install and returns its exit code and output. */
export type NpmRunner = (args: readonly string[], label: string) => Promise<ToolRun>

/** What a clean install did: where node_modules came from, null when it failed. */
export interface CleanInstall {
    readonly source: InstallSource | null
    readonly result: RunResult | null
}

/**
 * Makes the install of the lockfile folder `root` anew. The old node_modules is set aside whole (npm would delete it, and through a link that is another
 * checkout's), then `install` fills it: from the install cache when the lockfile is one it holds, else by `npm ci`. A failure puts the old one back.
 */
export const cleanInstall = async (given: { readonly root: string; readonly lane?: string | undefined } & HandedOn, ports: NpmPorts, install: (npm: NpmRunner) => Promise<InstallSource>): Promise<CleanInstall> => {
    const { root, ...asked } = given
    // Refused at once, not after a wait for the lock; and again under it, since another worktree may have linked here meanwhile.
    assertPrivate(root)
    return ports.lock(root, async () => {
        assertNotRemoving(root)
        if (recoverAside(root)) ports.say("an install that was killed here left the old node_modules aside: it is put back")
        assertPrivate(root)
        const old = setAside(root, ownModules(root))
        let last: RunResult | null = null
        const npm: NpmRunner = async (args) => {
            // The label keys the measured figure, so it names the command alone and never the lane.
            last = await ports.run({ ...asked, kind: "install", label: args[0] === "ci" ? "npm ci" : `npm run ${String(args[1])}`, cwd: root, argv: ["npm", ...args] })
            return { exitCode: last.exitCode ?? EXIT_TIMEOUT, stdout: last.stdout, stderr: last.stderr, timedOut: last.reason === TIMED_OUT }
        }
        const ended = (): RunResult | null => last
        let source: InstallSource
        try {
            source = await install(npm)
        } catch (error: unknown) {
            old.restore()
            // npm ran and failed: the caller gets its own exit code and output. Anything else is a refusal of the harness.
            const failed = ended()
            if (failed !== null && failed.state !== "passed") return { source: null, result: failed }
            throw error
        }
        try {
            old.discard()
        } catch (error: unknown) {
            ports.say(`the old node_modules is not all deleted yet (${error instanceof Error ? error.message : String(error)}); the next install here finishes it`)
        }
        return { source, result: ended() }
    })
}

/** `starci npm ci`: the clean install of the lockfile, from the shared install cache when it holds one (shared/lane/lane-install.ts). */
export const npmCiVerb = defineVerb({
    path: ["npm", "ci"],
    summary: "install the lockfile's packages from scratch: from this host's shared install cache when it holds that lockfile, else npm ci; the old node_modules comes back when it fails; a second install of the same folder waits for the first",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/npm-ci",
    flags: {
        "ignore-scripts": { kind: "boolean", summary: "run no lifecycle script of any package; such an install neither comes from the shared cache nor fills it" },
        timeout: { kind: "string", summary: "seconds npm may go without working (no processor time, no output) before it is stopped" },
    },
    run: async (context, flags) => {
        const ports = await npmPorts(context)
        const root = installRoot(context.cwd)
        const done = await cleanInstall({ root, lane: ports.lane, ...handedOn(context, flags.timeout) }, ports, (npm) =>
            installWorktree({ root, holder: ports.lane ?? basename(root), slots: lanesRoot(undefined), wait: undefined, ref: `origin/${landIntoForRepo(root)}`, force: false, scripts: !flags["ignore-scripts"], devSyncCheckout: devSyncCheckoutOf(root), say: ports.say, npm }),
        )
        // A hit of the cache runs no `npm ci`; its last command, if any, is a lifecycle script of the package.
        const result = done.result ?? { id: null, state: "passed" as const, exitCode: 0, stdout: "", stderr: "", peakMb: null, startedAt: null, endedAt: null }
        const outcome = outcomeOf(context, "npm ci", "install", result)
        return { ...outcome, data: { ...outcome.data, source: done.source } }
    },
})
