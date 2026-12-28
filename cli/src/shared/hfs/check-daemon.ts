import type { main as hfsMain } from "@starci/hfs"
import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createConnection, createServer } from "node:net"
import type { Socket } from "node:net"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as delay } from "node:timers/promises"
import { packageVersion } from "../cli-package.js"
import { mainScript } from "../services/host.js"
import { killPidTree, startDetached } from "../exec.js"
import { toolCacheDir } from "@starci/hfs/tool-cache"
import { borrowHostReading, heavyRules, liveMachine } from "../heavy/host.js"
import { selfStartMs } from "../process-start.js"
import { testRunEnv, withHeap } from "../heavy/child.js"
import { heapFor, testRunSizing } from "../heavy/rules.js"
import type { LentReading } from "../host-reader.js"

const engines = ["types", "lint", "test", "hfs"] as const
export type Engine = typeof engines[number]
export const isEngine = (name: string): name is Engine => engines.some(gate => name === gate)
interface Report { checked: number; findings: unknown[]; expanded: string[]; reasons: string[] }
type Inspect = (files: string[], tracked: string[]) => Promise<Report>
type Launch = (channel: string, gate: Engine) => Promise<void>
interface Front { root: string; main: typeof hfsMain }
interface Output { stdout: string; stderr: string; exitCode: number }
interface Request { action: "stop" | "check" | "ping" | "install" | "files"; json?: boolean; held?: boolean; ask?: string; files?: string[]; tracked?: string[]; key?: string }
interface Reply { state: "ready" | "stop" | "reload" | "failed"; pid: number; output?: Output; install?: string | null; report?: Report; host?: LentReading | undefined; reason?: string }
/** `held`: a sibling asks, and is given a reading only by a worker that has a helper to take it with. */
type Lend = (held: boolean) => Promise<LentReading | undefined>
/** How long one request may be judged: past it the judge hangs, and a caller that waited for the answer ends the worker. */
const JUDGE_MS = 600_000
/** How far a process start may lie from the one a worker published and still be that process, as `lane kill` compares it. */
const START_MATCH_MS = 2000
/** How long a ping waits for the worker's reading of the host: a helper still starting is not waited for. */
const LEND_MS = 100
/** The kind of heavy work a gate's worker is weighed and capped as. */
export const heavyKind = (gate: Engine): "test" | "eslint" | "tsc" => {
    if (gate === "test") return "test"
    return gate === "lint" ? "eslint" : "tsc"
}

/** What a worker is started with: the heap of its kind, and for tests the sizing its jest workers inherit. No caller's parent runs hold it. */
const workerEnv = (gate: Engine, given: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
    const env = { ...given }
    delete env.STARCI_HEAVY_PARENTS
    const kind = heavyKind(gate)
    const inherited = env.NODE_OPTIONS ?? ""
    return kind === "test" ? { ...env, ...testRunEnv(testRunSizing(heavyRules(), undefined, 1), inherited) } : { ...env, NODE_OPTIONS: withHeap(inherited, heapFor(heavyRules(), kind)) }
}

const folderOf = (root: string) => join(toolCacheDir(root), "workers-v1")
const channelOf = (dir: string, gate: Engine) => join(dir, gate + ".json")
const address = (channel: string, id: string): string => {
    const tag = createHash("sha256").update(id).digest("hex").slice(0, 24)
    if (process.platform === "win32") return "\\\\.\\pipe\\starci-" + tag
    const file = join(dirname(channel), tag.slice(0, 12))
    if (Buffer.byteLength(file) > 103) throw new Error("Local IPC path too long")
    return file
}
const host = fileURLToPath(new URL("./check-host.js", import.meta.url))

const hfsPackage = fileURLToPath(import.meta.resolve("@starci/hfs/package.json"))
function runtimeIdentity(manifest: string): string {
    const table = join(dirname(manifest), "starci-files.json")
    const hash = createHash("sha256").update(manifest).update("\0").update(readFileSync(manifest))
    if (existsSync(table)) hash.update("\0").update(readFileSync(table))
    return hash.digest("hex")
}

/** Files are re-read by each engine. Changing the program, the installation or settings retires the process. */
export function engineKey(root: string, gate: Engine, tracked: string[], manifest = hfsPackage): string {
    const hash = createHash("sha256").update(JSON.stringify([realpathSync(root), process.execPath, process.version, gate, tracked, import.meta.url]))
    for (const file of [host, fileURLToPath(import.meta.url), fileURLToPath(import.meta.resolve("@starci/hfs")), join(root, "node_modules", ".package-lock.json")]) {
        const stat = statSync(file, { throwIfNoEntry: false })
        hash.update(JSON.stringify([file, stat?.mtimeMs, stat?.size]))
    }
    for (const file of tracked) {
        if (/(?:^|\/)(?:package(?:-lock)?\.json|hfs\.json|tsconfig(?:\.[^/]+)?\.json|(?:jest|eslint)\.config\.[^/]+|starci-files\.json)$/u.test(file)) hash.update(readFileSync(join(root, file)))
    }
    return runtimeIdentity(manifest) + "/" + hash.digest("hex")
}

/** A worker may parse a local file check only under the same runtime, Git view and branch policy. */
export function frontKey(root: string, gate: Engine, env = process.env): string {
    const names = ["CI", "GITHUB_ACTIONS", "GITHUB_REF", "GITHUB_HEAD_REF", "GITHUB_BASE_REF", "STARCI_DEFAULT_BRANCH",
        "STARCI_JUDGED_BRANCH", "STARCI_PUSH_GATE", "STARCI_PROFILE_BRANCHES", "STARCI_PROFILE_GATES", "STARCI_OPTIONAL_GATES",
        "STARCI_CACHE_HOME", ...Object.keys(env).filter(name => name.startsWith("GIT_")).sort((a, b) => a.localeCompare(b))]
    return createHash("sha256").update(engineKey(root, gate, [])).update(packageVersion())
        .update(JSON.stringify(names.map(name => [name, env[name]]))).digest("hex")
}

// The caller's real orchestrator already admitted this single judge. No worker
// accepts commands, environment values or a caller-provided CLI argument vector.
async function runFiles(front: Front, gate: Engine, files: string[], json: boolean, check: Inspect, install: () => string | null): Promise<Output> {
    let stdout = "", stderr = ""
    const resident = Object.assign((_gate: string, paths: string[], tracked: string[]) => check(paths, tracked), { install })
    const exitCode = await front.main(["check", "--gate", gate, ...files.map(file => "--files=" + file), ...(json ? ["--json"] : [])], {
        cwd: front.root, harness: { version: packageVersion() }, resident,
        stdout: text => { stdout += text }, stderr: text => { stderr += text },
        orchestrate: async steps => {
            const [step] = steps
            if (steps.length !== 1 || !step?.judge || step.id !== "file diagnostics") throw new Error("Expected one diagnostic")
            const output = await step.judge(() => Promise.reject(new Error("No commands in a resident check")))
            return [{ id: step.id, state: "passed", output }]
        },
    })
    return { stdout, stderr, exitCode }
}

/** Who serves a channel: the secret its requests carry, and the process, so that a caller can end that one and no other. */
interface Worker { readonly id: string; readonly pid: number; readonly startedMs: number }

const jsonIn = (file: string): unknown => {
    try {
        return JSON.parse(readFileSync(file, "utf8")) as unknown
    } catch { return undefined }
}

const readChannel = (file: string): Worker | undefined => {
    const read = jsonIn(file) as Partial<Worker> | undefined
    const { id, pid, startedMs } = read ?? {}
    return typeof id === "string" && /^[a-f0-9-]{36}$/u.test(id) && Number.isSafeInteger(pid) && Number.isSafeInteger(startedMs) ? { id, pid: Number(pid), startedMs: Number(startedMs) } : undefined
}

// What a worker judges now and since when, in a file of its own: written before the judge is entered, so a judge that never gives its thread back still says so.
const judgingFile = (channel: string, id: string): string => `${channel}.${id}.judging`

const judgingOf = (channel: string, id: string): { sinceMs: number; ask?: string } | undefined => {
    const read = jsonIn(judgingFile(channel, id)) as { sinceMs?: unknown; ask?: string } | undefined
    return typeof read?.sinceMs === "number" ? { ...read, sinceMs: read.sinceMs } : undefined
}

/** Removes the channel only while it still names `id`, and that worker's judging file. */
const forget = (channel: string, id: string): void => {
    if (readChannel(channel)?.id === id) rmSync(channel, { force: true })
    rmSync(judgingFile(channel, id), { force: true })
}

/**
 * Ends the hung worker of `channel` with its tree, once the host says its pid still runs the process that published it; a pid that is gone or runs another
 * one is left alone, and only the channel goes. True when the worker was ended. A host that cannot be asked proves nothing, and nothing changes.
 */
export const endHungWorker = async (channel: string, { id, pid, startedMs }: Worker): Promise<boolean> => {
    const starts = await liveMachine().startsOf([pid])
    if (starts === undefined) return false
    const started = starts.get(pid)
    const same = pid !== process.pid && started !== undefined && Math.abs(started - startedMs) <= START_MATCH_MS
    // A worker that was started detached leads its group; one served in a terminal does not.
    if (same && !killPidTree(pid)) process.kill(pid, "SIGKILL")
    forget(channel, id)
    return same
}

/**
 * What a caller whose wait ran out does. A worker that judges its request still within `judgeMs` of its start is waited for that long; one that judges
 * another's within it is healthy and has a queue, so the caller alone gives up; one that has judged one request past it hangs and is ended.
 */
const silence = async (channel: string, worker: Worker, ask: string, judgeMs: number): Promise<number | undefined> => {
    const judging = judgingOf(channel, worker.id)
    if (judging === undefined) return undefined
    const age = Date.now() - judging.sinceMs
    if (age < judgeMs) return judging.ask === ask ? judgeMs - age : undefined
    if (await endHungWorker(channel, worker)) process.stderr.write(`starci: the ${basename(channel, ".json")} check worker (pid ${String(worker.pid)}) judged one request for over ${String(Math.round(judgeMs / 1000))} s and was ended; the check goes on without it\n`)
    return undefined
}

function receive<T>(socket: Socket, ms: number, silent?: () => Promise<number | undefined>): Promise<T> {
    return new Promise((resolve, reject) => {
        let body = ""
        socket.setEncoding("utf8")
        const late = (): void => { socket.destroy(new Error("Check worker timed out")) }
        socket.setTimeout(ms)
        socket.on("timeout", () => {
            if (!silent) { late(); return }
            void silent().then(more => { if (more === undefined) late(); else socket.setTimeout(more) }, late)
        })
        socket.on("error", reject)
        socket.on("close", () => { reject(new Error("Worker closed")) })
        socket.on("data", (chunk: string) => {
            body += chunk
            if (body.length > 32 * 1024 * 1024) socket.destroy(new Error("Diagnostic too large"))
            if (!body.endsWith("\n")) return
            socket.setTimeout(0)
            try { resolve(JSON.parse(body) as T) } catch (error) { reject(error instanceof Error ? error : new Error("Worker communication failed")) }
        })
    })
}

const firstLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "unknown error"

/** A worker that gives no answer is not silent about it: the caller then runs the check itself, and this line says why. */
const unanswered = (gate: Engine, reason: string): void => { process.stderr.write(`starci: the ${gate} check worker gave no answer (${reason}); the check runs without it\n`) }

/** Local named pipe or Unix socket, never a TCP listener. Only the private per-user channel file names it. */
export async function serveChecks(channel: string, gate: Engine, inspect: Inspect, idleMs: number, done?: () => void, lowMemory?: () => boolean | Promise<boolean>, install?: () => string | null, front?: Front, lend?: Lend): Promise<void> {
    const id = randomUUID()
    const runtime = runtimeIdentity(hfsPackage)
    const identity = front && frontKey(front.root, gate)
    let busy = 0, last = Date.now(), key: string | undefined, count = 0
    let queue = Promise.resolve()
    let retiring = false
    const retire = () => {
        if (retiring) return
        retiring = true
        clearInterval(timer)
        forget(channel, id)
        server.close(() => done?.())
    }
    const inspectFiles: Inspect = async (files, tracked) => {
        const report = await inspect(files, tracked)
        count++
        report.reasons.push(`Local ${gate} worker ${String(process.pid)}, request ${String(count)}.`)
        return report
    }
    const handle = async (request: Omit<Request, "action"> & { action: string }): Promise<Reply> => {
        const pid = process.pid
        if (retiring) return { state: "failed", pid }
        if (request.action === "ping") {
            // A reading asked now; a worker that cannot give one still answers that it is ready.
            const host = lend && await Promise.race([lend(request.held === true).catch(() => undefined), delay(LEND_MS, undefined, { ref: false })])
            return { state: "ready", pid, host }
        }
        if (request.action === "stop") return { state: "stop", pid }
        if (request.action === "install" && install && request.key === runtime) return { state: "ready", pid, install: install() }
        if (request.action === "files" && front && install && (gate === "hfs" || gate === "lint")) {
            if (!identity || request.key !== identity) return { state: "failed", pid }
            if (!Array.isArray(request.files) || !request.files.length || !request.files.every(file => typeof file === "string" && !file.includes(",") && /\.[cm]?[jt]sx?$/u.test(file))) return { state: "failed", pid }
            const status = { stale: false }
            const output = await runFiles(front, gate, request.files, request.json === true, (files, tracked) => {
                const current = engineKey(front.root, gate, tracked)
                if (key && current !== key) {
                    status.stale = true
                    throw new Error("Worker inputs changed")
                }
                key = current
                return inspectFiles(files, tracked)
            }, install)
            return status.stale ? { state: "reload", pid } : { state: "ready", pid, output }
        }
        if (request.action !== "check" || !request.key || !Array.isArray(request.files) || !Array.isArray(request.tracked)) return { state: "failed", pid }
        if (!request.key.startsWith(runtime + "/") || (key && key !== request.key)) return { state: "reload", pid }
        key = request.key
        return { state: "ready", pid, report: await inspectFiles(request.files, request.tracked) }
    }
    const server = createServer(socket => {
        void receive<Request & { token: string }>(socket, 5000).then(request => {
            if (request.token !== id) { socket.destroy(); return }
            busy++
            const answer = async () => {
                const judged = request.action === "check" || request.action === "files"
                try {
                    if (judged) writeFileSync(judgingFile(channel, id), JSON.stringify({ sinceMs: Date.now(), ask: request.ask }), { mode: 0o600 })
                    const reply = await handle(request)
                    socket.end(JSON.stringify(reply) + "\n")
                    if (reply.state === "stop" || reply.state === "reload") retire()
                } catch (error) {
                    socket.end(JSON.stringify({ state: "failed", pid: process.pid, reason: firstLine(error) }) + "\n")
                    retire()
                } finally {
                    if (judged) rmSync(judgingFile(channel, id), { force: true })
                    busy--
                    last = Date.now()
                }
            }
            // A ping changes nothing and waits for no judge: it is answered out of turn.
            if (request.action === "ping") void answer()
            else queue = queue.then(answer)
        }, () => socket.destroy())
    })
    const timer = setInterval(() => {
        void (async () => {
            const low = await lowMemory?.()
            if (!busy && (Date.now() - last >= idleMs || low)) retire()
        })()
    }, Math.min(idleMs / 2, 5000))
    timer.unref()
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject)
        server.listen(address(channel, id), () => {
            try {
                writeFileSync(channel, JSON.stringify({ id, pid: process.pid, startedMs: selfStartMs() }), { flag: "wx", mode: 0o600 })
                resolve()
            } catch (error) { retire(); reject(error instanceof Error ? error : new Error("Worker communication failed")) }
        })
    })
}

async function send(channel: string, message: Request, judgeMs = JUDGE_MS): Promise<Reply | undefined> {
    const worker = readChannel(channel)
    if (!worker) return undefined
    const socket = createConnection(address(channel, worker.id))
    const ask = randomUUID()
    try {
        const wait = message.action === "check" || message.action === "files" ? judgeMs : Math.min(10000, judgeMs)
        const response = receive<Reply>(socket, wait, () => silence(channel, worker, ask, judgeMs))
        socket.write(JSON.stringify({ ...message, ask, token: worker.id }) + "\n")
        return await response
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== "ENOENT" && code !== "ECONNREFUSED") throw error
        forget(channel, worker.id)
        return undefined
    } finally { socket.destroy() }
}

const launchAt = (root: string): Launch => async (_channel, gate) => {
    await startDetached([process.execPath, mainScript(), "app", "daemon", "serve", "--gate", gate], root, workerEnv(gate, process.env))
}

async function start(channel: string, gate: Engine, launch: Launch): Promise<Reply> {
    address(channel, gate)
    mkdirSync(dirname(channel), { recursive: true, mode: 0o700 })
    // A channel that names no worker would keep the new one from writing its own.
    if (!readChannel(channel)) rmSync(channel, { force: true })
    await launch(channel, gate)
    for (let tries = 0; tries < 200; tries++) {
        if (existsSync(channel)) {
            const ready = await send(channel, { action: "ping" })
            if (ready) return ready
        }
        await delay(50)
    }
    throw new Error("Worker unavailable")
}

interface ResidentClient {
    (name: string, files: string[], tracked: string[]): Promise<Report | undefined>
    install(gates: string[]): Promise<string | null | undefined>
}

export function residentClient(root: string, dir = folderOf(root), launch = launchAt(root), judgeMs = JUDGE_MS): ResidentClient {
    const inspect = async (name: string, files: string[], tracked: string[]): Promise<Report | undefined> => {
        if (!isEngine(name)) return undefined
        const channel = channelOf(dir, name)
        try {
            const message: Request = { action: "check", key: engineKey(root, name, tracked), files, tracked }
            let answer = await send(channel, message, judgeMs)
            if (!answer || answer.state === "reload") {
                await start(channel, name, launch)
                answer = await send(channel, message, judgeMs)
            }
            if (answer && !answer.report) unanswered(name, answer.reason ?? answer.state)
            return answer?.report
        } catch (error) {
            unanswered(name, firstLine(error))
            return undefined
        }
    }
    // An already running worker can validate its own checkout. Missing or stale workers
    // return no answer so the caller performs the regular installation check.
    const install = async (gates: string[]): Promise<string | null | undefined> => {
        try {
            for (const gate of gates) {
                if (!isEngine(gate)) continue
                const channel = channelOf(dir, gate)
                if (!existsSync(channel)) continue
                const reply = await send(channel, { action: "install", key: runtimeIdentity(hfsPackage) })
                if (reply?.state === "ready" && (reply.install === null || typeof reply.install === "string")) return reply.install
            }
        } catch { return undefined }
        return undefined
    }
    return Object.assign(inspect, { install })
}

/** Reuse HFS already loaded by a matching worker. A missing or incompatible worker leaves the regular entry in charge. */
export async function warmFiles(root: string, gate: "hfs" | "lint", files: string[], json: boolean): Promise<Output | undefined> {
    try {
        const answer = await send(workerChannel(root, gate), { action: "files", files, json, key: frontKey(root, gate) })
        return answer?.state === "ready" ? answer.output : undefined
    } catch { return undefined }
}

/** One helper serves the workers of a checkout: the reading of a sibling that has one, taken when it answers within LEND_MS. A busy one is not waited for. */
export async function borrowFromSibling(root: string, self: Engine, borrow: (lent: unknown) => boolean = borrowHostReading): Promise<boolean> {
    const asked = engines.filter(gate => gate !== self && existsSync(workerChannel(root, gate))).map(gate => Promise.race([
        send(workerChannel(root, gate), { action: "ping", held: true }).then(reply => reply?.host, () => undefined),
        delay(LEND_MS, undefined, { ref: false }),
    ]))
    return (await Promise.all(asked)).some(lent => lent !== undefined && borrow(lent))
}

/** A stale channel must not select the lighter memory plan of a live client. The reading a live worker sends with its answer spares this process its own. */
export async function workerReady(root: string, gate: Engine, borrow: (lent: unknown) => boolean = borrowHostReading): Promise<boolean> {
    try {
        const reply = await send(workerChannel(root, gate), { action: "ping" })
        if (reply?.state !== "ready") return false
        borrow(reply.host)
        return true
    } catch { return false }
}

/** The private endpoint of this checkout and gate. */
export const workerChannel = (root: string, gate: Engine): string => channelOf(folderOf(root), gate)

/** Restart only previously loaded gates, without replaying a test or editing any app file. */
export async function manageChecks(root: string, action: "restart" | "stop"): Promise<{ gate: Engine; previous: number; current: number | undefined }[]> {
    const changed = []
    for (const gate of engines) {
        const channel = workerChannel(root, gate)
        const before = await send(channel, { action: "stop" })
        if (!before) continue
        const after = action === "restart" ? await start(channel, gate, launchAt(root)) : undefined
        changed.push({ gate, previous: before.pid, current: after?.pid })
    }
    return changed
}
