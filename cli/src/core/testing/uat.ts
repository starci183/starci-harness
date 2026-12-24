import { createHash, randomBytes } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { captureTool, headline } from "../../shared/exec.js"
import { asToolRun, run as runHeavy } from "../../shared/heavy/index.js"
import { heavyRules } from "../../shared/heavy/host.js"
import type { ToolRun } from "../../shared/exec.js"
import { stateBase } from "../../shared/state/ledger.js"
import { locateContexts, locateLaneData } from "../config/policy.js"
import { truthData } from "../../shared/truth-data.js"
import { trimEndChars } from "../../shared/trim.js"

const uatSchema = z.object({
    image: z.strictObject({ image: z.string().min(1), pin: z.string().min(1) }),
    timeoutMs: z.number().int().positive(),
    prepareTimeoutMs: z.number().int().positive(),
    shmSize: z.string().regex(/^\d+[bkmg]?$/i),
    tailLines: z.number().int().positive(),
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

/** Every file under a folder with its size and mtime, keyed by its forward-slash path relative to the folder. */
export const fileStamps = (dir: string): Map<string, string> => {
    const stamps = new Map<string, string>()
    if (!existsSync(dir)) return stamps
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue
        const path = join(entry.parentPath, entry.name)
        const stat = statSync(path)
        stamps.set(relative(dir, path).replaceAll("\\", "/"), `${String(stat.size)}:${String(stat.mtimeMs)}`)
    }
    return stamps
}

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
 * reads its value from its own environment, which is this process's, so a secret never reaches argv. `args` follow the image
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
            onOutput: (chunk, stream) => { if (stream === "stderr") told += chunk.toString() },
            containerPeakMb: () => Promise.resolve(containerPeak(told)),
        })
        run = { ...asToolRun(ran), stderr: ran.stderr.replace(PEAK_LINE, "") }
    } finally {
        // Killing the client leaves the container running; a finished --rm container is already gone and this answers "no such container".
        await captureTool(dockerBin(), ["rm", "--force", "--volumes", container], cwd, { timeoutMs: 60_000 })
    }
    const durationMs = Date.now() - started
    const removed = (await captureTool(dockerBin(), ["container", "inspect", "--format", "{{.Id}}", container], cwd, { timeoutMs: 60_000 })).exitCode !== 0
    if (run.exitCode === DOCKER_RUN_FAILED && !run.timedOut) throw new Refusal("UAT_DOCKER_FAILED", `docker run could not start ${container}: ${headline(run.stderr)}`)
    return { exitCode: run.exitCode, timedOut: run.timedOut, stdout: run.stdout, stderr: run.stderr, durationMs, removed }
}

/** The copy of its receipt `starci test uat` leaves in the run folder, so a settle that digests the folder cites the receipt. */
export const RECEIPT_FILE = "starci-receipt.json"

/** The sha256 of a file's bytes, hex. */
export const fileSha256 = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex")

/** Where the harness store keeps the blob of a digest: `<state base>/blobs/sha256/<first two>/<digest>`, outside every repository. */
export const blobPath = (digest: string): string => join(stateBase(), "blobs", "sha256", digest.slice(0, 2), digest)

/**
 * Copies a file into the content-addressed store under its sha256 (once: a blob already there is the same bytes) and returns
 * the digest, so evidence that cites the digest outlives the git-ignored folder the file came from.
 */
export const storeBlob = (path: string): string => {
    const digest = fileSha256(path)
    const target = blobPath(digest)
    if (!existsSync(target)) {
        mkdirSync(dirname(target), { recursive: true })
        const partial = `${target}.${randomBytes(4).toString("hex")}.partial`
        copyFileSync(path, partial)
        renameSync(partial, target)
    }
    return digest
}

const receiptFileSchema = z.strictObject({
    path: z.string().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    size: z.number().int().min(0),
    mtimeMs: z.number(),
    // written: the run created or changed it (its size or mtime differ from before the container started).
    written: z.boolean(),
})

/** The harness's own record of one `starci test uat`: what ran, in which image, when, how it ended, and every file of its folder by digest. */
export const uatReceiptSchema = z.strictObject({
    schema: z.literal("starci/uat-receipt"),
    folder: z.string().min(1),
    script: z.strictObject({ path: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
    image: z.string().min(1),
    runImage: z.string().min(1),
    container: z.string().min(1),
    exitCode: z.number().int(),
    timedOut: z.boolean(),
    startedAt: z.string().min(1),
    endedAt: z.string().min(1),
    files: z.array(receiptFileSchema),
    // The pages the walk opened (responses to a browser's document requests, redirects aside) and how many answered 5xx, as the
    // container's relay tallied them; absent when the run printed no tally (killed at its deadline, or an older run image).
    pages: z.strictObject({ opened: z.number().int().min(0), serverErrors: z.number().int().min(0) }).optional(),
})

/** A uat run receipt. */
export type UatReceipt = z.infer<typeof uatReceiptSchema>

/** A folder as receipts key it: absolute, forward slashes, case-folded on Windows. */
const folderKey = (folder: string): string => {
    const full = resolve(folder).replaceAll("\\", "/")
    return createHash("sha256")
        .update(process.platform === "win32" ? full.toLowerCase() : full)
        .digest("hex")
}

/** Where the harness keeps the receipt of the latest run into `folder`: `<state base>/uat/receipts/<folder key>.json`. */
export const receiptPath = (folder: string): string => join(stateBase(), "uat", "receipts", `${folderKey(folder)}.json`)

/** The files of the run folder after a run, each stored by digest; `before` holds their stamps from before the container started. */
export const receiptFiles = (folder: string, before: ReadonlyMap<string, string>): UatReceipt["files"] =>
    [...fileStamps(folder)]
        .filter(([path]) => path !== RECEIPT_FILE)
        .sort(([left], [right]) => Number(left > right) - Number(left < right))
        .map(([path, stamp]) => {
            const file = join(folder, path)
            const stat = statSync(file)
            return { path, sha256: storeBlob(file), size: stat.size, mtimeMs: stat.mtimeMs, written: before.get(path) !== stamp }
        })

/** Writes the receipt where the harness keeps it and its copy into the run folder (stored as a blob too); returns the receipt's digest. */
export const writeReceipt = (receipt: UatReceipt): string => {
    const text = `${JSON.stringify(uatReceiptSchema.parse(receipt), null, 2)}\n`
    const kept = receiptPath(receipt.folder)
    mkdirSync(dirname(kept), { recursive: true })
    writeFileSync(kept, text)
    const copy = join(receipt.folder, RECEIPT_FILE)
    writeFileSync(copy, text)
    return storeBlob(copy)
}

/** The line prefix of the page tally the container's relay prints on stderr at exit (core/testing/uat-preamble.ts). */
const PAGES_LINE = /^starci-uat-pages (\{.*\})\s*$/

/** The pages a run's stderr tallied (its last tally line), or undefined when it printed none. */
export const pagesOf = (stderr: string): UatReceipt["pages"] => {
    const line = stderr.split("\n").map((each) => PAGES_LINE.exec(each)?.[1]).findLast((each): each is string => each !== undefined)
    if (line === undefined) return undefined
    try {
        const parsed = uatReceiptSchema.shape.pages.safeParse(JSON.parse(line))
        return parsed.success ? parsed.data : undefined
    } catch {
        return undefined
    }
}

/** A run's stderr without the relay's tally lines, which the receipt carries instead. */
export const withoutPages = (stderr: string): string => stderr.split("\n").filter((line) => !PAGES_LINE.test(line)).join("\n")

/** The refusal of a walk where every page the app was asked for answered 5xx: the app was not served, nothing of it was judged. */
export const UAT_APP_UNSERVED = "UAT_APP_UNSERVED"

/** True when a run opened pages and every one of them answered 5xx: the walk met no app, an environment failure, never a finding. */
export const appUnserved = (receipt: UatReceipt): boolean => receipt.pages !== undefined && receipt.pages.opened > 0 && receipt.pages.serverErrors === receipt.pages.opened

const underFolder = (folder: string, parent: string): boolean => {
    const fold = (path: string): string => {
        const full = trimEndChars(resolve(path).replaceAll("\\", "/"), "/")
        return process.platform === "win32" ? full.toLowerCase() : full
    }
    const child = fold(folder)
    const above = fold(parent)
    return child === above || child.startsWith(`${above}/`)
}

/**
 * The latest walk into a folder under `folders` (a task's checkout joined with its allowPaths) that started at or after `since`,
 * read from the receipts the harness keeps (never the copies in the run folders), when that walk met no app (appUnserved).
 * Undefined when no such walk ran, or the latest one opened a page that answered.
 */
export const unservedWalk = (folders: readonly string[], since: string): UatReceipt | undefined => {
    const dir = join(stateBase(), "uat", "receipts")
    if (!existsSync(dir) || folders.length === 0) return undefined
    const walks = readdirSync(dir)
        .filter((name) => name.endsWith(".json"))
        .flatMap((name) => {
            try {
                const parsed = uatReceiptSchema.safeParse(JSON.parse(readFileSync(join(dir, name), "utf8")))
                return parsed.success ? [parsed.data] : []
            } catch {
                return []
            }
        })
        .filter((receipt) => receipt.startedAt >= since && folders.some((folder) => underFolder(receipt.folder, folder)))
        .sort((left, right) => left.endedAt.localeCompare(right.endedAt))
    const latest = walks.at(-1)
    return latest !== undefined && appUnserved(latest) ? latest : undefined
}
