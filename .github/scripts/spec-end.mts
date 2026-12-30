// spec-end.mts - loaded by spec-temp.mts into each spec process of a run (node loads no preload into the run itself): a file that did not come to its end is red.
// Node takes a spec process that ended with code 0 for a passed file, whatever became of its tests. Four things are lost that way without a word:
//   - the results still waiting in the output pipe when a process is ended by process.exit(), which `--test-force-exit` calls: on Linux a pipe is written in the
//     background. So the pipe is written at once here, as node does on Windows by itself;
//   - a test registered after an `await` at the top of its file, under `--test-force-exit`: the process ends before it is known (SPEC_ENDED_EARLY);
//   - a file without a test, which node passes (SPEC_ENDED_EARLY);
//   - every test after a call that ended the process with code 0, in a test or in the code it runs (SPEC_ENDED_EARLY).
// A runner that is a process of its own (packages/hfs/scripts/node-test.mts) names a ledger in STARCI_SPEC_ENDS: each spec process writes to it a line at its
// start and one at its end, each with its process id, the path of its spec and the time. The runner compares the ends with the files it was given, and watches
// for a process that does not end (packages/hfs/scripts/spec-watch.mts).
import { appendFileSync, realpathSync, writeSync } from "node:fs"
import { registerHooks } from "node:module"
import { after, beforeEach } from "node:test"
import { pathToFileURL } from "node:url"
import { isMainThread } from "node:worker_threads"

/** The two calls of node's own pipe handle this needs; node gives no public name for either. */
interface PipeHandle {
    readonly setBlocking: (blocking: boolean) => number
    readonly writeQueueSize: number
}

const isPipe = (handle: unknown): handle is PipeHandle => typeof handle === "object" && handle !== null && "setBlocking" in handle && "writeQueueSize" in handle

const pipeOf = (stream: NodeJS.WriteStream): PipeHandle | undefined => {
    const handle: unknown = Reflect.get(stream, "_handle")
    return isPipe(handle) ? handle : undefined
}

const pipes = [pipeOf(process.stdout), pipeOf(process.stderr)].filter((pipe) => pipe !== undefined)
for (const pipe of pipes) pipe.setBlocking(true)

const READ = Symbol.for("starci.spec.read")
const LEDGER = "STARCI_SPEC_ENDS"
const PARENT = "STARCI_SPEC_PARENT"
const entry = process.argv[1]

const say = (file: string, why: string): void => {
    writeSync(2, `SPEC_ENDED_EARLY ${file}: ${why}\n`)
    process.exitCode = 1
}

/** In a spec process: what is wrong with the way it ends; nothing of a process that fails already, which node reports by itself. */
const judgeSpec = (file: string): void => {
    const real = realpathSync(file)
    const url = pathToFileURL(real).href
    const tell = (at: "start" | "end"): void => {
        const ledger = process.env[LEDGER]
        if (ledger !== undefined) appendFileSync(ledger, `${JSON.stringify({ at, pid: process.pid, file: real, time: Date.now() })}\n`)
    }
    tell("start")
    let finished = false
    // The last line of the spec file says that everything above it, each top-level `await` included, has run.
    registerHooks({
        load: (asked, context, next) => {
            const loaded = next(asked, context)
            if (asked !== url || loaded.source === undefined || loaded.source === null) return loaded
            const text = typeof loaded.source === "string" ? loaded.source : new TextDecoder().decode(loaded.source)
            return { ...loaded, source: `${text}\n;globalThis[Symbol.for("${READ.description ?? ""}")] = true\n` }
        },
    })
    // Node's own exit comes after its root hooks; a call of process.exit() inside a test comes before them.
    // With no test in the file the hooks come after node's first `beforeExit` instead, and under `--test-force-exit` node then turns in a circle until its heap is full.
    let begun = false
    let idle = false
    beforeEach(() => { begun = true })
    process.once("beforeExit", () => { idle = true })
    after(() => {
        finished = true
        if (!idle || begun) return
        say(file, "it holds no test, so it proves nothing: write one, or delete the file")
        process.exit(1)
    })
    // The way out that tells nobody: with no `exit` event the judgement below would never run.
    const leave = Reflect.get(process, "reallyExit") as (code?: number) => never
    let told = false
    Object.defineProperty(process, "reallyExit", {
        configurable: true,
        writable: true,
        value: (code?: number) => {
            if (!told) process.emit("exit", code ?? 0)
            return Reflect.apply(leave, process, [told && process.exitCode !== undefined ? Number(process.exitCode) : (code ?? 0)])
        },
    })
    process.on("exit", (code) => {
        told = true
        if (code === 0 && Reflect.get(globalThis, READ) !== true) say(file, "the process ended before the file was read to its end, so a test after a top-level `await` never ran: register every test before the first one, or put the await into a test")
        else if (code === 0 && !finished) say(file, "a test, or the code it runs, ended the process with code 0, so the tests after it never ran: run that code in a child process")
        if (pipes.some((pipe) => pipe.writeQueueSize > 0)) say(file, "its last results did not reach the run")
        tell("end")
    })
}

// A process a spec forks inherits this preload and the run's environment, and is no spec: its parent is a process that loaded this file, a spec's parent is the run.
if (isMainThread) {
    const forked = process.env[PARENT] === String(process.ppid)
    process.env[PARENT] = String(process.pid)
    if (!forked && process.env.NODE_TEST_CONTEXT?.startsWith("child") === true && entry !== undefined) judgeSpec(entry)
}
