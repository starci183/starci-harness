import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { z } from "zod"
import { appUnserved, cleanRun, commitOfRun, containerName, dockerServer, filesIn, loadUat, makeRunFolder, pagesOf, prepareImage, readJourney, RESERVED_ENV_PREFIX, runContainer, runsToDrop, tailOf, UAT_APP_UNSERVED, walkResult, withoutPages, writeResult } from "../../shared/testing/uat.js"
import type { Prepared, UatRun, UatRunSpec, WalkPages } from "../../shared/testing/uat.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { git, mainCheckout, repositoryRoot } from "../../shared/git.js"
import { projectOf } from "../../shared/infra/alerts.js"
import { levelOf } from "../../shared/stack-units.js"
import { walksPath } from "../../shared/state/ledger.js"
import { defineVerb } from "../../shared/verb.js"
import { openPassword } from "./account.js"
import type { OpenMember, SealedPassword } from "./account.js"
import { scrubbed } from "./custody.js"
import { devShaOf, lookEnvOf, lookFileOf, lookStamp, unitOf } from "./look.js"
import { prepareWorkspace } from "./workspace-deps.js"
import type { StepResult } from "./workspace-deps.js"

/** What one uat run did: the image, the forwards, the variables handed in (names only), the script's arguments, the folder of the run and how the script ended. */
interface UatRunData {
    /** The workspace dependencies the walk's checkout was given before the run (command/test/workspace-deps.ts prepareWorkspace). */
    readonly workspace: readonly StepResult[]
    /** The pages the walk opened and how many answered 5xx, as the relay tallied them; null when it printed no tally. */
    readonly pages: WalkPages | null
    readonly image: string
    readonly prepared: Prepared
    readonly docker: string
    readonly container: string
    readonly script: string
    readonly forwards: readonly number[]
    readonly env: readonly string[]
    readonly args: readonly string[]
    readonly out: string
    readonly files: readonly string[]
    readonly result: string
    /** The older runs of the journey this one dropped, by the name of their folder. */
    readonly dropped: readonly string[]
    readonly exitCode: number
    readonly timedOut: boolean
    readonly removed: boolean
    readonly durationMs: number
    readonly stdoutTail: string
    readonly stderrTail: string
}

const portsOf = (value: string | undefined): number[] => {
    const entries = (value ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry !== "")
    const ports = entries.map((entry) => {
        const port = Number(entry)
        if (!/^\d+$/.test(entry) || port < 1 || port > 65535) throw new UsageError(`--forward takes ports 1-65535 as port,port,...; "${entry}" is not one`)
        return port
    })
    return [...new Set(ports)]
}

const ENV_NAME = /^[A-Za-z_]\w*$/

/** What a walk is handed: the names of its variables, the values of those opened from custody, and what takes every value out of a text. */
export interface Handed {
    readonly names: readonly string[]
    readonly opened: Readonly<Record<string, string>>
    readonly clean: (text: string) => string
}

/** The names of --pass-env and those of the journey's account: each a variable name, none the harness's own. */
const namesOf = (value: string | undefined, account: readonly string[]): string[] => {
    const names = [...new Set([...account, ...(value ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry !== "")])]
    for (const name of names) {
        if (!ENV_NAME.test(name)) throw new UsageError(`--pass-env takes variable names as NAME,NAME,...; "${name}" is not one`)
        if (name.startsWith(RESERVED_ENV_PREFIX)) throw new UsageError(`${name}: ${RESERVED_ENV_PREFIX}* variables are the harness's own in the container`)
    }
    return names
}

/** Where the app seals the password of its seeded account in `unit`; undefined when it declares none there. */
const sealedOf = (root: string, unit: string): SealedPassword | undefined => {
    const file = join(root, lookFileOf(root))
    try {
        return lookEnvOf(existsSync(file) ? readFileSync(file, "utf8") : null, unit).signIn.password
    } catch (error: unknown) {
        if (error instanceof Refusal && error.code === "LOOK_NOT_DECLARED") return undefined
        throw error
    }
}

/** The forms a value takes in what a page or a script prints: as it is, in JSON and in a URL; the longest first, so that none leaves a rest of another. */
const formsOf = (value: string): string[] =>
    [...new Set([value, value.trim(), JSON.stringify(value).slice(1, -1), encodeURIComponent(value), new URLSearchParams({ v: value }).toString().slice(2)])]

/**
 * What a walk gets of the variables `names`: each from this process's environment, or, for one of the journey's `account` that is not set there, the password the
 * app seals under that name for its seeded account, opened as `test look` does (command/test/account.ts). One that is neither refuses UAT_ENV_MISSING by its name.
 */
export const handedOf = async (root: string, unit: () => string, account: readonly string[], names: readonly string[], open?: OpenMember): Promise<Handed> => {
    const opened: Record<string, string> = {}
    let missing = names.filter((name) => process.env[name] === undefined)
    if (missing.some((name) => account.includes(name)) && existsSync(join(root, lookFileOf(root)))) {
        const sealed = sealedOf(root, unit())
        if (sealed !== undefined && account.includes(sealed.key) && missing.includes(sealed.key)) {
            opened[sealed.key] = await openPassword(root, unit(), sealed, open)
            missing = missing.filter((name) => name !== sealed.key)
        }
    }
    if (missing.length > 0) {
        const [is, them] = missing.length === 1 ? ["is", "it"] : ["are", "them"]
        throw new Refusal("UAT_ENV_MISSING", `the walk needs ${missing.join(", ")}, which ${is} not set in this process's environment and ${is} not the password ${lookFileOf(root)} seals for a dev unit; set ${them} in the shell that runs starci`)
    }
    const values = names.map((name) => opened[name] ?? process.env[name] ?? "")
    const forms = values.flatMap(formsOf).sort((left, right) => right.length - left.length)
    return { names, opened, clean: (text) => scrubbed(text, forms) }
}

const timeoutOf = (value: string | undefined, fallback: number): number => {
    if (value === undefined) return fallback
    const ms = Math.round(Number(value) * 1000)
    if (value.trim() === "" || !Number.isFinite(ms) || ms < 1) throw new UsageError(`--timeout takes a positive number of seconds, not "${value}"`)
    return ms
}

// docker --mount splits on commas, so a path holding one cannot be mounted faithfully.
const mountable = (path: string, what: string): string => {
    if (path.includes(",")) throw new Refusal("UAT_PATH_UNMOUNTABLE", `the ${what} path ${path} holds a comma, which docker --mount cannot take`)
    return path
}

// A folder outside git is a project of its own (contexts/harness/state/project.yaml), so the app is the working directory.
const repositoryOrCwd = async (cwd: string): Promise<string> => {
    try {
        return resolve(await repositoryRoot(cwd))
    } catch (error: unknown) {
        if (error instanceof Refusal && error.code === "GIT_NOT_A_REPOSITORY") return cwd
        throw error
    }
}

const versionSchema = z.object({ version: z.string().min(1) })

/** What the walked app is: its project, and the version and commit of the checkout the running stack is built from (null outside git, or without a version). */
const walkedApp = async (root: string): Promise<{ readonly project: string; readonly version: string | null; readonly commit: string | null }> => {
    let main = root
    try {
        main = await mainCheckout(root)
    } catch {
        // a folder outside git is its own checkout
    }
    const manifest = join(main, "package.json")
    const parsed = existsSync(manifest) ? versionSchema.safeParse(JSON.parse(readFileSync(manifest, "utf8"))) : undefined
    return { project: (projectOf(root) ?? basename(main)).replaceAll(/[^\w.-]+/g, "-"), version: parsed?.success === true ? parsed.data.version : null, commit: await devShaOf(root) }
}

/** The folder name of the runs of a script that walks no journey; no journey can carry it. */
const NO_JOURNEY = "_look"

/** Drops the older runs of the journey (contexts/harness/state/walk.yaml), a run on the commit of a tag never, and none git cannot answer for; returns what went. */
const dropOlder = async (root: string, runs: string, keep: number): Promise<string[]> => {
    const released = async (name: string): Promise<boolean> => {
        const commit = commitOfRun(join(runs, name))
        if (commit === undefined) return false
        try {
            return (await git(root, ["tag", "--points-at", commit])).trim() !== ""
        } catch {
            return true
        }
    }
    const gone = await runsToDrop(readdirSync(runs), keep, released)
    for (const name of gone) rmSync(join(runs, name), { recursive: true, force: true })
    return gone
}

/** Runs the script into a new folder, and takes the values it was handed out of what it left there; a run that could not start, or that met no app, leaves none. */
const runInto = async (spec: UatRunSpec, cwd: string): Promise<UatRun & { readonly pages: WalkPages | undefined }> => {
    makeRunFolder(spec.outDir)
    let judged = false
    try {
        const run = await runContainer(spec, cwd)
        cleanRun(spec.outDir, spec.clean)
        const pages = pagesOf(run.stderr)
        judged = !appUnserved(pages)
        return { ...run, pages }
    } finally {
        if (!judged) rmSync(spec.outDir, { recursive: true, force: true })
    }
}

/** The progress note naming the forwarded ports, empty when none. */
const forwardNote = (forwards: readonly number[]): string => (forwards.length === 0 ? "" : ", forwarding " + forwards.join(", ") + " to the host")

/** The line naming how the image was made ready. */
const imageNote = (data: UatRunData): string => {
    const { prepared } = data
    if (prepared.state === "cached") return "cached as " + prepared.runImage
    const pulled = prepared.pulledBase ? " after pulling the base" : ""
    return `built ${prepared.runImage}${pulled} in ${(prepared.durationMs / 1000).toFixed(1)} s`
}

/** The verdict line of a run: the deadline it hit, or its exit code. */
const verdictOf = (data: UatRunData, timeoutMs: number): string => {
    if (data.timedOut) return `timed out after ${String(timeoutMs)} ms; ${data.container} was killed`
    return `exit ${String(data.exitCode)} (${data.exitCode === 0 ? "green" : "red"}) in ${(data.durationMs / 1000).toFixed(1)} s`
}

/** The line naming what the walk's checkout was given before the run. */
const workspaceNote = (steps: readonly StepResult[]): string => {
    if (steps.length === 0) return "workspace: every workspace dependency the app imports is built"
    const stepsText = steps.map((one) => `${one.package} ${one.status} (${one.reason})`).join("; ")
    return `workspace: ${stepsText}`
}

/** The line naming the pages the walk opened. */
const pagesNote = (pages: UatRunData["pages"]): string =>
    pages === null ? "pages: no tally (the run printed none)" : `pages: ${String(pages.opened)} opened, ${String(pages.serverErrors)} answered 5xx`

/** The human lines of a run, before the tails of its streams. */
const describeRun = (data: UatRunData, timeoutMs: number): string[] => {
    const forwards = data.forwards.length === 0 ? "none" : data.forwards.map((port) => `127.0.0.1:${String(port)}`).join(", ")
    const env = data.env.length === 0 ? "none" : data.env.join(", ") + " (by name)"
    const args = data.args.length === 0 ? "none" : JSON.stringify(data.args)
    const files = data.files.length === 0 ? "no files written" : data.files.join(", ")
    return [
        workspaceNote(data.workspace),
        `image ${data.image} (${imageNote(data)})`,
        `forwards ${forwards}`,
        `env ${env}; args ${args}`,
        `run ${data.out}: ${files}`,
        `result ${data.result}: open every picture, then write what you saw and the verdict of each step into it (contexts/harness/state/walk.yaml)`,
        ...(data.dropped.length === 0 ? [] : [`dropped older runs: ${data.dropped.join(", ")}`]),
        pagesNote(data.pages),
        verdictOf(data, timeoutMs),
        `container ${data.container} ${data.removed ? "removed" : "STILL PRESENT (docker rm --force it)"}`,
    ]
}

/**
 * Gives the checkout the walk serves the app from what a wave gives the checkout it judges (command/test/workspace-deps.ts
 * prepareWorkspace: the install, then its workspace dependencies, each under the heavy
 * governor), before any container runs; an install or a dependency that cannot be given refuses UAT_APP_SETUP_FAILED, the walk's
 * environment failing, never a finding of the screens.
 */
const prepareApp = async (root: string, timeoutMs: number, progress: (line: string) => void): Promise<readonly StepResult[]> => {
    const steps = await prepareWorkspace(root, { timeoutMs })
    for (const one of steps) progress(`workspace: ${one.package} ${one.status} (${one.reason})`)
    const red = steps.filter((one) => one.status !== "green")
    if (red.length > 0) {
        const redText = red.map((one) => {
            const outputSuffix = one.output === "" ? "" : `\n${one.output}`
            return `${one.package}: ${one.reason}${outputSuffix}`
        }).join("\n")
        throw new Refusal("UAT_APP_SETUP_FAILED", `the app's workspace could not be prepared, so the walk would meet no app (an environment failure, not a finding): ${redText}`)
    }
    return steps
}

/** `starci test uat <script>`: runs a Playwright script in the pinned Playwright image, with host ports forwarded on 127.0.0.1, into a run folder of its own. */
export const testUatVerb = defineVerb({
    path: ["test", "uat"],
    summary: "run a Playwright ESM script in the pinned Playwright image (contexts/lane/data/uat.yaml), after giving the checkout its install and the workspace dependencies its app imports (UAT_APP_SETUP_FAILED when one cannot be given): host ports forwarded on 127.0.0.1, named variables and -- arguments handed to it, whose values are taken out of all it prints and leaves. The run gets a folder of its own in the harness state, at /evidence in the container, and leaves its pictures and result.yaml there (contexts/harness/state/walk.yaml), with --journey every step of it to be judged; older runs of the journey go. Exit 0 is a script that ran through; a walk whose every page answered 5xx refuses UAT_APP_UNSERVED and leaves no run",
    effect: "host",
    roles: ["worker", "agent", "owner"],
    schema: "starci/test-uat",
    flags: {
        script: { kind: "string", summary: "the script (.mjs): `import { chromium } from \"playwright\"`, work at top level, relative paths land in the run folder", required: true, positional: true },
        journey: { kind: "string", summary: "the journey the script walks, by the name of its file in .starcistacks/uat/; the variables of its account are handed over as --pass-env does, and the password fe/gallery/look.json seals for the seeded account of a dev unit is opened when the shell does not set it" },
        forward: { kind: "string", summary: "host ports the browser reaches on 127.0.0.1 inside the container (port,port,...)" },
        timeout: { kind: "string", summary: "seconds to the deadline of the run; the container is killed and removed at it (default contexts/lane/data/uat.yaml timeoutMs)" },
        image: { kind: "string", summary: "another official Playwright image (<repo>:v<x.y.z>-<distro>) instead of the pinned one" },
        env: { kind: "string", summary: "the unit (<env>/<stack>) that is walked; a bare environment holding one stack names it (default dev). The sealed account is opened for a dev unit only, and prod is not walked" },
        "pass-env": { kind: "string", summary: "variables of this process's environment handed to the script by name only (NAME,NAME,...); the values never reach argv or the output" },
        args: { kind: "rest", summary: "after --: arguments handed to the script as process.argv" },
    },
    run: async (context, flags) => {
        const config = loadUat()
        const root = await repositoryOrCwd(context.cwd)
        const journey = flags.journey === undefined ? undefined : readJourney(root, flags.journey)
        const forwards = portsOf(flags.forward)
        const level = flags.env === undefined ? null : levelOf(unitOf(root, flags.env))
        if (level === "prod") throw new Refusal("UAT_PROD_REFUSED", `${String(flags.env)} is production, which no journey touches (contexts/project/work/journey.yaml); walk a dev or a staging unit`)
        const account = journey?.account ?? []
        const handed = await handedOf(root, () => unitOf(root, flags.env ?? "dev"), account, namesOf(flags["pass-env"], account))
        const timeoutMs = timeoutOf(flags.timeout, config.timeoutMs)
        const image = flags.image ?? config.image
        const script = resolve(context.cwd, flags.script)
        if (!existsSync(script) || !statSync(script).isFile()) throw new Refusal("UAT_SCRIPT_MISSING", `${script} is not a file`)
        const scriptDir = mountable(dirname(script), "script folder")
        const container = containerName()
        const app = await walkedApp(root)
        const runs = mountable(walksPath(app.project, flags.journey ?? NO_JOURNEY), "run folder")
        const workspace = await prepareApp(root, config.prepareTimeoutMs, context.progress)
        const docker = await dockerServer(context.cwd)
        const prepared = await prepareImage(config, image, context.cwd, context.progress)
        context.progress(`running ${basename(script)} as ${container} in ${prepared.runImage}${forwardNote(forwards)}`)
        const startedAt = new Date()
        const out = join(runs, lookStamp(startedAt))
        const run = await runInto({ container, runImage: prepared.runImage, scriptDir, scriptName: basename(script), outDir: out, forwards, timeoutMs, shmSize: config.shmSize, env: handed.names, opened: handed.opened, clean: handed.clean, args: flags.args }, context.cwd)
        const stderrTail = tailOf(withoutPages(run.stderr), config.tailLines)
        if (appUnserved(run.pages)) {
            throw new Refusal(
                UAT_APP_UNSERVED,
                `every page the walk opened answered 5xx (${String(run.pages?.opened ?? 0)} of ${String(run.pages?.opened ?? 0)}): the app was not served, so nothing of it was judged and no run is kept. This is an environment failure, never a finding of the screens: see that the stack runs, then walk again\n--- stderr (tail)\n${stderrTail}`,
            )
        }
        const files = filesIn(out)
        const receipt = { script: script.replaceAll("\\", "/"), container, exitCode: run.exitCode, timedOut: run.timedOut, pages: run.pages ?? null }
        const result = writeResult(out, walkResult({ ...app, journey: flags.journey ?? null, env: level, forwarded: forwards.length > 0, started: startedAt.toISOString(), ended: new Date().toISOString(), receipt }, journey, files))
        const data: UatRunData = {
            workspace,
            pages: receipt.pages,
            image,
            prepared,
            docker,
            container,
            script,
            forwards,
            env: handed.names,
            args: flags.args.map(handed.clean),
            out: out.replaceAll("\\", "/"),
            files,
            result: result.replaceAll("\\", "/"),
            dropped: await dropOlder(root, runs, config.keepRuns),
            exitCode: run.exitCode,
            timedOut: run.timedOut,
            removed: run.removed,
            durationMs: run.durationMs,
            stdoutTail: tailOf(run.stdout, config.tailLines),
            stderrTail,
        }
        const lines = describeRun(data, timeoutMs)
        if (data.stdoutTail !== "") lines.push("--- stdout (tail)", data.stdoutTail)
        if (data.stderrTail !== "") lines.push("--- stderr (tail)", data.stderrTail)
        return { data, message: lines.join("\n"), ...(run.exitCode === 0 && run.removed ? {} : { exitCode: 1 }) }
    },
})
