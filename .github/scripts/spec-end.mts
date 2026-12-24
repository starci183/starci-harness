// spec-end.mts - loaded ahead of a spec run that ends with `--test-force-exit` (packages/hfs/scripts/node-test.mts), into the run and each of its spec
// processes. That flag calls process.exit() as soon as every test known so far has run, which loses two things without a word:
//   - what still waits in the output pipe: on Linux a pipe is written in the background, so the results of the last tests of a file never reach the run;
//   - a test registered after an `await` at the top of its file: it does not run at all, and the run stays green even when that test would fail.
// So the pipe is written at once here, as node does on Windows by itself, and a spec process that ends early all the same is red and says why. Each spec
// process that ends writes the path of its file to the file STARCI_SPEC_ENDS names, for the run to compare with the files it was given.
import { appendFileSync, realpathSync, writeSync } from "node:fs"
import { registerHooks } from "node:module"
import { pathToFileURL } from "node:url"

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
const entry = process.argv[1]

if (process.env.NODE_TEST_CONTEXT?.startsWith("child") === true && entry !== undefined) {
    const url = pathToFileURL(realpathSync(entry)).href
    // The last line of the spec file says that everything above it, each top-level `await` included, has run.
    registerHooks({
        load: (asked, context, next) => {
            const loaded = next(asked, context)
            if (asked !== url || loaded.source === undefined || loaded.source === null) return loaded
            const text = typeof loaded.source === "string" ? loaded.source : new TextDecoder().decode(loaded.source)
            return { ...loaded, source: `${text}\n;globalThis[Symbol.for("${READ.description ?? ""}")] = true\n` }
        },
    })
    process.on("exit", (code) => {
        const faults = [
            ...(code === 0 && Reflect.get(globalThis, READ) !== true ? ["the tests known so far were done before the file was read to its end, so a test after a top-level `await` never ran: register every test before the first one, or put the await into a test"] : []),
            ...(pipes.some((pipe) => pipe.writeQueueSize > 0) ? ["its last results did not reach the run"] : []),
        ]
        for (const fault of faults) writeSync(2, `SPEC_ENDED_EARLY ${entry}: ${fault}\n`)
        if (faults.length > 0) process.exitCode = 1
        if (process.env.STARCI_SPEC_ENDS !== undefined) appendFileSync(process.env.STARCI_SPEC_ENDS, `${realpathSync(entry)}\n`)
    })
}
