import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ownModules } from "../../shared/packages/install-cache.js"
import { installHazard } from "../../shared/packages/install-guard.js"
import { EXACT_VERSION } from "../../shared/packages/dev-local.js"
import { readManifest } from "../../shared/packages/packages.js"
import { installLock, withLock } from "../../shared/state/locks.js"
import { lanesRoot } from "../../shared/config/lanes.js"
import { laneIfAny } from "../../shared/lane/holder.js"
import { assertNotRemoving } from "../../shared/worktree/remove-lock.js"
import { run } from "../../shared/process/index.js"
import type { RunResult } from "../../shared/process/index.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { VerbContext } from "../../shared/verb.js"
import { installRoot, recoverAside, setAside, sharedWith } from "./detach.js"
import { sweepTrash } from "../../shared/packages/install-trash.js"
import type { Left } from "../../shared/packages/install-trash.js"
import { handedOn, outcomeOf } from "../../shared/outcome.js"
import type { HandedOn } from "../../shared/outcome.js"

/** What the install commands run through, so a spec drives them without a queue. */
export interface NpmPorts {
    readonly run: typeof run
    /** Holds the lock of the install of the folder `root` while `work` runs: two installs there would undo each other. */
    readonly lock: <T>(root: string, work: () => Promise<T>) => Promise<T>
    readonly say: (line: string) => void
}

/** The lane of the caller's folder, if it is in one, and what its installs run through. */
export const npmPorts = async (context: VerbContext): Promise<NpmPorts & { readonly lane: string | undefined }> => {
    const lane = await laneIfAny(context.cwd)
    const say = (line: string): void => { if (!context.json) process.stderr.write(`${line}\n`) }
    return { lane, run, say, lock: (root, work) => withLock(lanesRoot(undefined), installLock(root), { lane, say }, work) }
}

/** A package of the registry by name, with an optional version, range or tag: never an option, a path, a URL or an alias. */
const PACKAGE = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*(?:@[\w.^~<>=*+-]+)?$/iu

/** The name in a package argument, without its version. */
const nameOf = (spec: string): string => {
    const at = spec.indexOf("@", 1)
    return at < 0 ? spec : spec.slice(0, at)
}

const FIELDS = ["dependencies", "devDependencies", "optionalDependencies"] as const

/** What the manifest in `dir` pins each package to; refuses NPM_NOT_EXACT when one is not an exact version. */
const exactPins = (dir: string, names: readonly string[]): string[] => {
    const manifest = readManifest(join(dir, "package.json"))
    return names.map((name) => {
        const spec = FIELDS.map((field) => manifest[field]?.[name]).find((value) => value !== undefined)
        if (typeof spec === "string" && EXACT_VERSION.test(spec)) return `${name}@${spec}`
        throw new Refusal("NPM_NOT_EXACT", `${join(dir, "package.json")} holds ${name} as ${String(spec)}, not as an exact version`)
    })
}

/** What an install says of an old copy it could not delete. */
export const heldLine = (left: Left): string => `the old node_modules is not all deleted (${left.reason}): it waits in ${left.at}, outside the package, and a later install here deletes it`

/** What an install did. */
export interface Installed {
    readonly result: RunResult
    readonly saved: readonly string[]
    /** Why the install the folder had was set aside, when it was shared. */
    readonly detached: string | null
}

/** Refuses an install whose folder another worktree links to: npm would change that worktree's packages. */
export const assertPrivate = (root: string): void => {
    const hazard = installHazard(root)
    if (hazard?.reason === "shared") throw new Refusal("NPM_INSTALL_SHARED", hazard.message)
}

/**
 * Adds packages to the manifest in `dir` and to the lockfile, as exact versions. An install the folder shares with another checkout is set aside before npm runs
 * (detach.ts); when npm fails, the old install, the manifest and the lockfile are put back as they were.
 */
export const installPackages = async (given: { readonly dir: string; readonly packages: readonly string[]; readonly dev: boolean; readonly lane?: string | undefined } & HandedOn, ports: NpmPorts): Promise<Installed> => {
    const { dir, packages, dev, ...asked } = given
    const bad = packages.filter((spec) => !PACKAGE.test(spec))
    if (bad.length > 0) throw new UsageError(`${bad.join(", ")}: name packages of the registry (left-pad, @scope/name, either with @<version>), never an option, a path or a URL`)
    if (!existsSync(join(dir, "package.json"))) throw new Refusal("NPM_NO_MANIFEST", `${dir} has no package.json: run it in the folder of the package, or name it with --cwd`)
    const root = installRoot(dir)
    // Refused at once, not after a wait for the lock; and again under it, since another worktree may have linked here meanwhile.
    assertPrivate(root)
    return ports.lock(root, async () => {
        assertNotRemoving(root)
        if (recoverAside(root)) ports.say("an install that was killed here left the old node_modules aside: it is put back")
        assertPrivate(root)
        await sweepTrash(root)
        const folders = ownModules(root)
        const detached = sharedWith(root, folders)
        const files = [join(dir, "package.json"), join(root, "package-lock.json"), join(root, "npm-shrinkwrap.json")].filter((file) => existsSync(file)).map((file) => ({ file, bytes: readFileSync(file) }))
        if (detached !== undefined) ports.say(`node_modules is shared (${detached}): this checkout gets its own, the shared one is not touched`)
        const old = setAside(root, detached === undefined ? [] : folders)
        const undo = (): void => {
            old.restore()
            for (const { file, bytes } of files) writeFileSync(file, bytes)
        }
        try {
            const result = await ports.run({ ...asked, kind: "install", label: "npm install", cwd: dir, argv: ["npm", "install", "--save-exact", ...(dev ? ["--save-dev"] : []), "--no-audit", "--no-fund", "--", ...packages] })
            if (result.state !== "passed") {
                undo()
                return { result, saved: [], detached: detached ?? null }
            }
            const saved = exactPins(dir, packages.map(nameOf))
            for (const left of old.discard()) ports.say(heldLine(left))
            return { result, saved, detached: detached ?? null }
        } catch (error: unknown) {
            undo()
            throw error
        }
    })
}

/** `starci npm install <pkg...>`: adds packages at exact versions, in an install of the checkout's own. */
export const npmInstallVerb = defineVerb({
    path: ["npm", "install"],
    summary: "add packages to package.json and the lockfile at exact versions; a node_modules linked to a shared install is detached first, so no other checkout's packages change (a failed install puts everything back); a second install of the same folder waits for the first",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/npm-install",
    flags: {
        packages: { kind: "rest", required: true, summary: "the packages, each with an optional @<version> (without one npm picks the latest and its exact number is written)" },
        dev: { kind: "boolean", summary: "add them to devDependencies" },
        timeout: { kind: "string", summary: "seconds the install may go without working (no processor time, no output) before it is stopped" },
    },
    run: async (context, flags) => {
        const ports = await npmPorts(context)
        const { result, saved, detached } = await installPackages({ dir: context.cwd, packages: flags.packages, dev: flags.dev, lane: ports.lane, ...handedOn(context, flags.timeout) }, ports)
        if (saved.length > 0) ports.say(`saved ${saved.join(", ")}`)
        const outcome = outcomeOf(context, "npm install", "install", result)
        return { ...outcome, data: { ...outcome.data, saved, detached } }
    },
})
