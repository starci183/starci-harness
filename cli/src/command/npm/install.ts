import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { installHazard } from "../../core/dependencies/install-guard.js"
import { EXACT_VERSION } from "../../core/deps/dev-local.js"
import { readManifest } from "../../core/deps/packages.js"
import { loadSlotRules, slotRoot, withSlot } from "../../core/resources/slots.js"
import { laneHolder } from "../../core/slot/holder.js"
import { assertNotRemoving } from "../../core/worktree/remove-lock.js"
import { run } from "../../shared/heavy/index.js"
import type { RunResult } from "../../shared/heavy/index.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import type { VerbContext } from "../../shared/verb.js"
import { installRoot, ownModules, recoverAside, setAside, sharedWith } from "./detach.js"
import { outcomeOf, passThrough, timeoutMsOf } from "../../shared/outcome.js"

/** What the install commands run through, so a spec drives them without a queue. */
export interface NpmPorts {
    readonly run: typeof run
    /** Holds one of the machine's npm slots (`.config/slots.yaml` kinds.npm) while `work` runs. */
    readonly slot: <T>(work: () => Promise<T>) => Promise<T>
    readonly say: (line: string) => void
}

/** The lane, and the machine's npm slots, of the caller's folder. */
export const npmPorts = async (context: VerbContext): Promise<NpmPorts & { readonly lane: string }> => {
    const rules = loadSlotRules()
    const lane = await laneHolder(context.cwd, undefined)
    const say = (line: string): void => { if (!context.json) process.stderr.write(`${line}\n`) }
    return { lane, run, say, slot: (work) => withSlot(slotRoot(undefined, rules), rules, "npm", lane, { say }, work) }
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
export const installPackages = async (given: { readonly dir: string; readonly packages: readonly string[]; readonly dev: boolean; readonly lane?: string | undefined; readonly timeoutMs?: number | undefined } & ReturnType<typeof passThrough>, ports: NpmPorts): Promise<Installed> => {
    const { dir, packages, dev, lane, timeoutMs, onOutput } = given
    const bad = packages.filter((spec) => !PACKAGE.test(spec))
    if (bad.length > 0) throw new UsageError(`${bad.join(", ")}: name packages of the registry (left-pad, @scope/name, either with @<version>), never an option, a path or a URL`)
    if (!existsSync(join(dir, "package.json"))) throw new Refusal("NPM_NO_MANIFEST", `${dir} has no package.json: run it in the folder of the package, or name it with --cwd`)
    const root = installRoot(dir)
    // Refused at once, not after a wait for a slot; and again inside it, since another worktree may have linked here meanwhile.
    assertPrivate(root)
    return ports.slot(async () => {
        assertNotRemoving(root)
        if (recoverAside(root)) ports.say("an install that was killed here left the old node_modules aside: it is put back")
        assertPrivate(root)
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
            const result = await ports.run({ kind: "install", label: "npm install", cwd: dir, lane, timeoutMs, onOutput, argv: ["npm", "install", "--save-exact", ...(dev ? ["--save-dev"] : []), "--no-audit", "--no-fund", "--", ...packages] })
            if (result.state !== "passed") {
                undo()
                return { result, saved: [], detached: detached ?? null }
            }
            const saved = exactPins(dir, packages.map(nameOf))
            try {
                old.discard()
            } catch (error: unknown) {
                ports.say(`the old node_modules is not all deleted yet (${error instanceof Error ? error.message : String(error)}); the next install here finishes it`)
            }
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
    summary: "add packages to package.json and the lockfile at exact versions; a node_modules linked to a shared install is detached first, so no other checkout's packages change (a failed install puts everything back); waits for an npm slot",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/npm-install",
    flags: {
        packages: { kind: "rest", required: true, summary: "the packages, each with an optional @<version> (without one npm picks the latest and its exact number is written)" },
        dev: { kind: "boolean", summary: "add them to devDependencies" },
        timeout: { kind: "string", summary: "seconds from its start before the install is stopped" },
    },
    run: async (context, flags) => {
        const ports = await npmPorts(context)
        const { result, saved, detached } = await installPackages({ dir: context.cwd, packages: flags.packages, dev: flags.dev, lane: ports.lane, timeoutMs: timeoutMsOf(flags.timeout), ...passThrough(context) }, ports)
        if (saved.length > 0) ports.say(`saved ${saved.join(", ")}`)
        const outcome = outcomeOf(context, "npm install", "install", result)
        return { ...outcome, data: { ...outcome.data, saved, detached } }
    },
})
