import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { RunOptions, ToolRun } from "../../shared/exec.js"
import { TIMED_OUT, run } from "../../shared/heavy/index.js"
import type { RunResult } from "../../shared/heavy/index.js"
import { dockerBin } from "../../shared/testing/uat.js"
import type { HandedOn, Outcome } from "../../shared/outcome.js"
import { containerMeter, mayBuild } from "./peak.js"
import type { DockerRead, Pace } from "./peak.js"
import { dockerArgv } from "./words.js"
import type { DockerWords } from "./words.js"

/** What the docker commands run through, so a spec drives them with a client of its own and no container is touched. */
export interface DockerPorts {
    readonly run: typeof run
    /** Runs the docker client outside the pool: a read, or a `down`. */
    readonly client: (args: readonly string[], cwd: string, options: RunOptions) => Promise<ToolRun>
    readonly pace?: Pace | undefined
}

/** What may run outside the pool: a read, and the `down` that gives memory back. A project's options are all of the form `--name=value`, so the first other word is the command. */
const OUTSIDE = new Set(["config", "ps", "down"])

/** The args of a client call, unless they start work that belongs in the pool (`up`, `build`, `run`). */
export const outsidePool = (args: readonly string[]): readonly string[] => {
    const [first, ...rest] = args
    if (first === "stats" || (first === "compose" && OUTSIDE.has(rest.find((word) => !word.startsWith("--")) ?? ""))) return args
    throw new Refusal("DOCKER_OUTSIDE_POOL", `docker ${args.join(" ")} starts work outside the machine's memory pool`)
}

export const dockerPorts: DockerPorts = { run, client: (args, cwd, options) => captureTool(dockerBin(), outsidePool(args), cwd, options) }

/** Who asks and how the output is handed on. */
export interface DockerCall extends HandedOn {
    readonly cwd: string
    readonly lane?: string | undefined
}

/** A read may not hold a command up: docker answers these in a second or two. */
const READ_TIMEOUT_MS = 20_000

const reader = (cwd: string, ports: DockerPorts): DockerRead => async (args) => {
    try {
        const answer = await ports.client(args, cwd, { timeoutMs: READ_TIMEOUT_MS })
        return answer.exitCode === 0 ? answer.stdout : null
    } catch {
        return null
    }
}

/** `docker build`, in the pool. Its peak stays unmeasured: BuildKit does the work in the daemon or in a builder container, where the builds of others run too. It books what the app builds of this host take (`demandFor`). */
export const dockerBuild = (words: DockerWords, call: DockerCall, ports: DockerPorts): Promise<RunResult> =>
    ports.run({ kind: "appBuild", label: "docker build", ...call, argv: dockerArgv(words), restartable: false, containerPeakMb: () => Promise.resolve(null) })

/** `docker compose up`, in the pool, measured from the project's containers (peak.ts). */
export const dockerUp = async (words: DockerWords, call: DockerCall, ports: DockerPorts): Promise<RunResult> => {
    const compose = ["compose", ...words.project]
    const read = reader(call.cwd, ports)
    // No container runs after --no-start, and a build's memory is in none of them.
    const measurable = !words.has("no-start") && !(await mayBuild(compose, words.has, read))
    const meter = containerMeter(compose, read, ports.pace)
    try {
        return await ports.run({
            kind: "appBuild", label: "docker compose up", ...call, argv: dockerArgv(words), restartable: false,
            onStart: () => { if (measurable) meter.start() },
            containerPeakMb: () => (measurable ? meter.peak() : Promise.resolve(null)),
        })
    } finally {
        meter.stop()
    }
}

/** What a client that ended says of its command. */
const endOf = (ended: { readonly timedOut: boolean; readonly exitCode: number }): Pick<Outcome, "state" | "exitCode"> & { readonly reason?: string } => {
    if (ended.timedOut) return { state: "stopped", exitCode: null, reason: TIMED_OUT }
    return ended.exitCode === 0 ? { state: "passed", exitCode: 0 } : { state: "failed", exitCode: ended.exitCode, reason: `exit ${String(ended.exitCode)}` }
}

/** `docker compose down`, outside the pool: it gives memory back, and a full machine is when it is needed most. */
export const dockerDown = async (words: DockerWords, call: DockerCall, ports: DockerPorts): Promise<Outcome> => {
    const [, ...args] = dockerArgv(words)
    const { env, baseEnv, maxOutputBytes, timeoutMs, onOutput } = call
    const startedAt = new Date().toISOString()
    const ended = await ports.client(args, call.cwd, { ...(env === undefined ? {} : { env }), ...(baseEnv === undefined ? {} : { baseEnv }), ...(maxOutputBytes === undefined ? {} : { captureBytes: maxOutputBytes }), ...(timeoutMs === undefined ? {} : { timeoutMs }), ...(onOutput === undefined ? {} : { onData: onOutput }) })
    return { id: null, ...endOf(ended), peakMb: null, startedAt, endedAt: new Date().toISOString(), stdout: ended.stdout, stderr: ended.stderr }
}
