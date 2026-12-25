import { createHash, randomBytes } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { parse, stringify } from "yaml"
import { z } from "zod"
import { Refusal } from "../errors.js"
import { captureTool, headline } from "../exec.js"
import { asToolRun, run as runHeavy } from "../heavy/index.js"
import { heavyRules } from "../heavy/host.js"
import type { ToolRun } from "../exec.js"
import { locateContexts, locateLaneData } from "../config/policy.js"
import { truthData } from "../truth-data.js"
import { WORK_DIR } from "../state/work.js"

const uatSchema = z.object({
    image: z.strictObject({ image: z.string().min(1), pin: z.string().min(1) }),
    timeoutMs: z.number().int().positive(),
    prepareTimeoutMs: z.number().int().positive(),
    shmSize: z.string().regex(/^\d+[bkmg]?$/i),
    tailLines: z.number().int().positive(),
    keepRuns: z.number().int().positive(),
})

const pinsSchema = z.object({ images: z.record(z.string(), z.object({ version: z.string().min(1) })) })

/** contexts/lane/data/uat.yaml, validated, with its image resolved to `<repository>:<tag>@<digest>` by contexts/package/stack/pins.yaml. */
export type UatConfig = Omit<z.infer<typeof uatSchema>, "image"> & { readonly image: string }

const readData = <T>(file: string, schema: z.ZodType<T>): T => {
    let raw: unknown
    try {
        raw = parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("INFRA_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    return parsed.data
}

/** Loads and validates contexts/lane/data/uat.yaml from `dir`. */
export const loadUat = (dir: string = locateLaneData()): UatConfig => {
    const config = readData(join(dir, "uat.yaml"), truthData(uatSchema))
    const pins = join(locateContexts(), "package", "stack", "pins.yaml")
    const version = readData(pins, pinsSchema).images[config.image.pin]?.version
    if (version === undefined) throw new Refusal("INFRA_INVALID", `${pins} holds no image pin ${config.image.pin}`)
    return { ...config, image: `${config.image.image}:${version}` }
}

/** The Playwright version an official image's tag pins (`...:v1.64.1-noble` is 1.64.1); the npm package installed beside its browsers takes it. */
export const playwrightVersionOf = (image: string): string => {
    const version = /:v(\d+\.\d+\.\d+)(?:-[a-z0-9.]+)?(?:@sha256:[0-9a-f]{64})?$/i.exec(image)?.[1]
    if (version === undefined) throw new Refusal("UAT_IMAGE_UNVERSIONED", `${image} does not name a Playwright version in its tag (expected <repo>:v<x.y.z>-<distro>)`)
    return version
}

// The script's folder, the evidence folder and the entrypoint live at fixed paths inside the container.
const SCRIPT_DIR = "/uat"
const EVIDENCE_DIR = "/evidence"
const PREAMBLE = "/opt/starci-uat/preamble.mjs"

// The playwright package goes to /node_modules: ESM resolution walks up from /uat/<script> to it, which NODE_PATH cannot do.
const dockerfileOf = (image: string, version: string): string =>
    [
        `FROM ${image}`,
        `RUN npm install --prefix /opt/starci-uat/pkg --no-audit --no-fund --loglevel=error playwright@${version} \\`,
        " && mv /opt/starci-uat/pkg/node_modules /node_modules \\",
        " && rm -rf /opt/starci-uat/pkg",
        `COPY preamble.mjs ${PREAMBLE}`,
        `WORKDIR ${EVIDENCE_DIR}`,
        `ENTRYPOINT ["node", "${PREAMBLE}"]`,
        "",
    ].join("\n")

/** The docker client every uat call runs: docker on PATH. */
export const dockerBin = (): string => "docker"

const preambleFile = (): string => join(dirname(fileURLToPath(import.meta.url)), "uat-preamble.js")

/** How the run image was obtained: already on the host, or built now (with the base pulled when it was missing). */
export interface Prepared {
    readonly runImage: string
    readonly state: "cached" | "built"
    readonly pulledBase: boolean
    readonly durationMs: number
}

const imageExists = async (image: string, cwd: string): Promise<boolean> => (await captureTool(dockerBin(), ["image", "inspect", "--format", "{{.Id}}", image], cwd)).exitCode === 0

/**
 * The local run image: the pinned base plus the matching playwright package and the forwarding preamble, tagged by a hash of
 * all three, so it is built once per host and rebuilt only when one of them changes. A failed build tags nothing.
 */
export const prepareImage = async (config: UatConfig, image: string, cwd: string, progress: (line: string) => void): Promise<Prepared> => {
    const started = Date.now()
    const version = playwrightVersionOf(image)
    const preamble = readFileSync(preambleFile(), "utf8")
    const dockerfile = dockerfileOf(image, version)
    const hash = createHash("sha256").update(dockerfile).update(preamble).digest("hex").slice(0, 12)
    const runImage = `starci-uat:${version}-${hash}`
    if (await imageExists(runImage, cwd)) return { runImage, state: "cached", pulledBase: false, durationMs: Date.now() - started }
    const pulledBase = !(await imageExists(image, cwd))
    const pulling = pulledBase ? "pulling " + image + ", " : ""
    progress(`preparing ${runImage} once: ${pulling}installing playwright@${version}`)
    const context = mkdtempSync(join(tmpdir(), "starci-uat-image-"))
    try {
        writeFileSync(join(context, "Dockerfile"), dockerfile)
        copyFileSync(preambleFile(), join(context, "preamble.mjs"))
        const labels = ["--label", "starci.uat=1", "--label", `starci.uat.base=${image}`, "--label", `starci.uat.playwright=${version}`]
        const build = asToolRun(await runHeavy({ kind: "uat", label: "docker build (uat image)", cwd, argv: [dockerBin(), "build", "--tag", runImage, ...labels, context], timeoutMs: config.prepareTimeoutMs }))
        if (build.exitCode !== 0) {
            const failure = headline(build.stderr) || "exit " + String(build.exitCode)
            const why = build.timedOut ? "timed out after " + String(config.prepareTimeoutMs) + " ms" : failure
            throw new Refusal("UAT_PREPARE_FAILED", `building ${runImage} from ${image} failed: ${why}`)
        }
    } finally {
        rmSync(context, { recursive: true, force: true })
    }
    return { runImage, state: "built", pulledBase, durationMs: Date.now() - started }
}

/** Refuses unless a Linux Docker engine answers; returns its server version. */
export const dockerServer = async (cwd: string): Promise<string> => {
    const info = await captureTool(dockerBin(), ["info", "--format", "{{.OSType}} {{.ServerVersion}}"], cwd, { timeoutMs: 30_000 })
    if (info.exitCode !== 0) {
        const why = headline(info.stderr) || "exit " + String(info.exitCode)
        throw new Refusal("UAT_DOCKER_UNREACHABLE", `no Docker engine answers: ${why}`)
    }
    const [os, version] = info.stdout.split(" ")
    if (os !== "linux") throw new Refusal("UAT_DOCKER_NOT_LINUX", `the Docker engine runs ${os ?? "an unknown OS"} containers; the uat image needs Linux containers`)
    return version ?? ""
}

/** Every file under a folder, as sorted forward-slash paths relative to it. */
export const filesIn = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        .sort((left, right) => left.localeCompare(right))

/** The last `count` lines of a tool's output. */
export const tailOf = (text: string, count: number): string => text.split("\n").slice(-count).join("\n")

/** What one container run did: its exit code (EXIT_TIMEOUT when the deadline killed it), its output and whether the container is gone. */
export interface UatRun {
    readonly removed: boolean
    readonly exitCode: number
    readonly timedOut: boolean
    readonly stdout: string
    readonly stderr: string
    readonly durationMs: number
}

/** A fresh container name, `starci-uat-<random>`; `docker ps -a --filter name=starci-uat-` lists any left behind. */
export const containerName = (): string => `starci-uat-${randomBytes(4).toString("hex")}`

/**
 * One container run of a script: its name, its folder, its evidence folder, the ports to forward, the deadline, the names of
 * the harness environment variables handed in (`env`) and the script's own arguments (`args`).
 */
export interface UatRunSpec {
    readonly container: string
    readonly runImage: string
    readonly scriptDir: string
    readonly scriptName: string
    readonly outDir: string
    readonly forwards: readonly number[]
    readonly timeoutMs: number
    readonly shmSize: string
    readonly env: readonly string[]
    /** The values of those `env` names this process's environment does not hold: they stand in the environment of the docker client only. */
    readonly opened: Readonly<Record<string, string>>
    /** Takes the values handed in out of a text the run printed or left. */
    readonly clean: (text: string) => string
    readonly args: readonly string[]
}

/** The line in which the container's preamble tells the peak of its own cgroup. */
const PEAK_LINE = /^starci-uat-peak (\d+)\r?(?:\n|$)/mu

const containerPeak = (stderr: string): number | null => {
    const mb = Number(PEAK_LINE.exec(stderr)?.[1])
    return Number.isSafeInteger(mb) && mb > 0 ? mb : null
}

/** The prefix of the variables the harness itself sets in the container; a script's --env may not name one. */
export const RESERVED_ENV_PREFIX = "STARCI_UAT_"

// Docker answers 125 when the run itself could not start (a bad mount, a missing image): that is the harness's failure,
// not the script's verdict.
const DOCKER_RUN_FAILED = 125

/**
 * Runs the script in a fresh container (`--rm`) with its folder read-only at /uat and the evidence
 * folder read-write at /evidence (the working directory). Each `env` variable is passed by name only (`--env NAME`): docker
 * reads its value from its own environment, which is this process's with `opened`, so a secret never reaches argv; what the run prints is returned clean of
 * them, and is kept out of the log of the run. `args` follow the image
 * and reach the script as process.argv. At the deadline the docker client is killed and the container force-removed; the
 * container is removed in every case.
 */
export const runContainer = async (spec: UatRunSpec, cwd: string): Promise<UatRun> => {
    const container = spec.container
    const user = typeof process.getuid === "function" && typeof process.getgid === "function" ? ["--user", `${String(process.getuid())}:${String(process.getgid())}`, "--env", "HOME=/tmp"] : []
    // Docker Desktop resolves host.docker.internal itself; a Linux engine needs it mapped to the host gateway.
    const host = process.platform === "linux" ? ["--add-host", "host.docker.internal:host-gateway"] : []
    const args = [
        "run",
        "--rm",
        "--init",
        "--name",
        container,
        "--label",
        "starci.uat=1",
        "--shm-size",
        spec.shmSize,
        // The container's memory cap is the uat kind's of the heavy-command rules (.config/heavy.yaml caps).
        "--memory",
        `${String(heavyRules().caps.uat.capMb)}m`,
        ...host,
        ...user,
        "--mount",
        `type=bind,src=${spec.scriptDir},dst=${SCRIPT_DIR},readonly`,
        "--mount",
        `type=bind,src=${spec.outDir},dst=${EVIDENCE_DIR}`,
        "--env",
        `STARCI_UAT_SCRIPT=${SCRIPT_DIR}/${spec.scriptName}`,
        "--env",
        `STARCI_UAT_FORWARD=${spec.forwards.join(",")}`,
        "--env",
        `STARCI_UAT_EVIDENCE=${EVIDENCE_DIR}`,
        ...spec.env.flatMap((name) => ["--env", name]),
        spec.runImage,
        ...spec.args,
    ]
    const started = Date.now()
    let run: ToolRun
    let told = ""
    try {
        const ran = await runHeavy({
            kind: "uat", label: "playwright (test uat)", cwd, argv: [dockerBin(), ...args], timeoutMs: spec.timeoutMs,
            env: spec.opened, privateOutput: spec.env.length > 0,
            onOutput: (chunk, stream) => { if (stream === "stderr") told += chunk.toString() },
            containerPeakMb: () => Promise.resolve(containerPeak(told)),
        })
        run = { ...asToolRun(ran), stdout: spec.clean(ran.stdout), stderr: spec.clean(ran.stderr.replace(PEAK_LINE, "")) }
    } finally {
        // Killing the client leaves the container running; a finished --rm container is already gone and this answers "no such container".
        await captureTool(dockerBin(), ["rm", "--force", "--volumes", container], cwd, { timeoutMs: 60_000 })
    }
    const durationMs = Date.now() - started
    const removed = (await captureTool(dockerBin(), ["container", "inspect", "--format", "{{.Id}}", container], cwd, { timeoutMs: 60_000 })).exitCode !== 0
    if (run.exitCode === DOCKER_RUN_FAILED && !run.timedOut) throw new Refusal("UAT_DOCKER_FAILED", `docker run could not start ${container}: ${headline(run.stderr)}`)
    return { exitCode: run.exitCode, timedOut: run.timedOut, stdout: run.stdout, stderr: run.stderr, durationMs, removed }
}

/** The name of a journey: the file `<name>.yaml` of `.starcistacks/uat/`. */
const JOURNEY_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** A journey as an app writes it down (contexts/project/work/journey.yaml). */
const journeySchema = z.strictObject({
    name: z.string().min(1),
    who: z.string().min(1),
    account: z.array(z.string().regex(/^[A-Za-z_]\w*$/)).default([]),
    before: z.array(z.string().min(1)).default([]),
    steps: z.array(z.strictObject({ do: z.string().min(1), see: z.string().min(1).optional() })).min(1),
    widths: z.array(z.number().int().min(200).max(4000)).min(1).default([390, 1440]),
    never: z.array(z.string().min(1)).default([]),
})

/** A journey of an app. */
export type Journey = z.infer<typeof journeySchema>

/** Reads the journey `name` of the app at `root`; one that is not there or not of the form is refused. */
export const readJourney = (root: string, name: string): Journey => {
    const folder = join(root, WORK_DIR, "uat")
    const file = join(folder, `${name}.yaml`)
    if (!JOURNEY_NAME.test(name) || !existsSync(file)) {
        const there = existsSync(folder) ? readdirSync(folder).filter((each) => each.endsWith(".yaml")).map((each) => each.slice(0, -".yaml".length)) : []
        throw new Refusal("UAT_JOURNEY_UNKNOWN", `${WORK_DIR}/uat/${name}.yaml is no journey of ${root}; it has ${there.join(", ") || "none"}. Write the journey first (contexts/project/work/journey.yaml)`)
    }
    let raw: unknown
    try {
        raw = parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("UAT_JOURNEY_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = journeySchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("UAT_JOURNEY_INVALID", `${file} is not a journey (contexts/project/work/journey.yaml): ${z.prettifyError(parsed.error)}`)
    return parsed.data
}

/** The file a walk leaves in its folder beside the pictures; its keys are said in contexts/harness/state/walk.yaml. */
export const RESULT_FILE = "result.yaml"

/** What the harness itself saw of the script it ran; null in the result of a walk made by hand. */
export interface WalkReceipt {
    readonly script: string
    readonly container: string
    readonly exitCode: number
    readonly timedOut: boolean
    /** The pages the walk opened (responses to a browser's document requests, redirects aside) and how many answered 5xx; null when the run printed no tally. */
    readonly pages: WalkPages | null
}

/** The facts of a run the result begins with. */
export interface WalkFacts {
    readonly project: string
    /** The file name of the journey, null for a script that walks none. */
    readonly journey: string | null
    readonly version: string | null
    readonly commit: string | null
    /** The environment `--env` named, null when it named none. */
    readonly env: string | null
    /** Whether the script reached the app through ports of this computer. */
    readonly forwarded: boolean
    readonly started: string
    readonly ended: string
    readonly receipt: WalkReceipt
}

/** The number of a step as the files of a run carry it: 01, 02. */
const stepNumber = (index: number): string => String(index + 1).padStart(2, "0")

/**
 * The result of a run as the command can know it: the words of the journey as they stood, each step at each width with its picture when the script took one. What only an eye
 * can judge is left to the one who walked: `by`, and per step `verdict` (skipped until somebody has looked) and `seen`.
 */
export const walkResult = (facts: WalkFacts, journey: Journey | undefined, files: readonly string[]): string => {
    const { project, version, commit, started, ended, receipt } = facts
    const steps = (journey?.steps ?? []).map((step, index) => ({
        do: step.do,
        ...(step.see === undefined ? {} : { see: step.see }),
        at: (journey?.widths ?? []).map((width) => {
            const picture = `${stepNumber(index)}-${String(width)}.png`
            return { width, verdict: "skipped", seen: null, picture: files.includes(picture) ? picture : null }
        }),
    }))
    const byExit = receipt.exitCode === 0 ? "passed" : "failed"
    return stringify(
        {
            project,
            journey: facts.journey,
            version,
            commit,
            env: facts.env ?? (facts.forwarded ? "dev" : null),
            base: facts.forwarded ? "local" : null,
            account: journey?.account ?? [],
            widths: journey?.widths ?? [],
            by: null,
            started,
            ended,
            verdict: journey === undefined ? byExit : "skipped",
            steps,
            receipt,
        },
        { lineWidth: 0 },
    )
}

/** The name of a run's folder: its start, UTC to the second (command/test/look.ts lookStamp). */
const RUN_NAME = /^\d{8}T\d{6}Z$/

/**
 * The runs of one journey a new run drops: all but the newest `keep`, and never one made on the commit of a release. Pure; `released` is asked only of a run that would go.
 */
export const runsToDrop = async (names: readonly string[], keep: number, released: (name: string) => Promise<boolean>): Promise<string[]> => {
    const older = names.filter((name) => RUN_NAME.test(name)).sort((left, right) => right.localeCompare(left)).slice(keep)
    const kept = await Promise.all(older.map(released))
    return older.filter((_, index) => kept[index] === false)
}

const commitSchema = z.object({ commit: z.string().regex(/^[0-9a-f]{40}$/) })

/** The commit a kept run walked, undefined when its result names none. */
export const commitOfRun = (run: string): string | undefined => {
    try {
        const parsed = commitSchema.safeParse(parse(readFileSync(join(run, RESULT_FILE), "utf8")))
        return parsed.success ? parsed.data.commit : undefined
    } catch {
        return undefined
    }
}

/** Makes the folder of a new run; the second run of a journey within one second is refused. */
export const makeRunFolder = (folder: string): void => {
    mkdirSync(dirname(folder), { recursive: true })
    try {
        mkdirSync(folder)
    } catch {
        throw new Refusal("UAT_RUN_EXISTS", `${folder} holds another run of this second; run the command again`)
    }
}

/** What a run leaves that is no text; everything else in its folder is read and cleaned. */
const PICTURE = /\.(?:png|jpe?g|webp)$/i

/** Takes the values handed to a script out of the files it left (`clean`), and out of their names; a picture's own pixels are not read. */
export const cleanRun = (folder: string, clean: (text: string) => string): void => {
    const entries = readdirSync(folder, { recursive: true, withFileTypes: true }).map((entry) => ({ path: join(entry.parentPath, entry.name), name: entry.name, file: entry.isFile() }))
    // The deepest first, so the path of an entry still stands when its folder is renamed.
    for (const { path, name, file } of entries.sort((left, right) => right.path.length - left.path.length)) {
        if (file && !PICTURE.test(name)) {
            const text = readFileSync(path, "utf8")
            const kept = clean(text)
            if (kept !== text) writeFileSync(path, kept)
        }
        const kept = clean(name)
        if (kept !== name) renameSync(path, join(dirname(path), kept.replaceAll(/[^\w.-]+/g, "_")))
    }
}

/** Writes the result of a run into its folder and returns its path. */
export const writeResult = (folder: string, text: string): string => {
    const file = join(folder, RESULT_FILE)
    writeFileSync(file, text)
    return file
}

/** The pages of a run: how many it opened, how many of them answered 5xx. */
const pagesSchema = z.strictObject({ opened: z.number().int().min(0), serverErrors: z.number().int().min(0) })

/** The pages of a run. */
export type WalkPages = z.infer<typeof pagesSchema>

/** The line prefix of the page tally the container's relay prints on stderr at exit (shared/testing/uat-preamble.ts). */
const PAGES_LINE = /^starci-uat-pages (\{.*\})\s*$/

/** The pages a run's stderr tallied (its last tally line), or undefined when it printed none. */
export const pagesOf = (stderr: string): WalkPages | undefined => {
    const line = stderr.split("\n").map((each) => PAGES_LINE.exec(each)?.[1]).findLast((each): each is string => each !== undefined)
    if (line === undefined) return undefined
    try {
        const parsed = pagesSchema.safeParse(JSON.parse(line))
        return parsed.success ? parsed.data : undefined
    } catch {
        return undefined
    }
}

/** A run's stderr without the relay's tally lines, which the result carries instead. */
export const withoutPages = (stderr: string): string => stderr.split("\n").filter((line) => !PAGES_LINE.test(line)).join("\n")

/** The refusal of a walk where every page the app was asked for answered 5xx: the app was not served, nothing of it was judged. */
export const UAT_APP_UNSERVED = "UAT_APP_UNSERVED"

/** True when a run opened pages and every one of them answered 5xx: the walk met no app, an environment failure, never a finding. */
export const appUnserved = (pages: WalkPages | undefined): boolean => pages !== undefined && pages.opened > 0 && pages.serverErrors === pages.opened
