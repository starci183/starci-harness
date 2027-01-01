import { createConnection } from "node:net"
import { setTimeout as sleep } from "node:timers/promises"
import { Refusal } from "../../shared/errors.js"
import { repositoryRoot } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { lanesRoot } from "../../shared/config/lanes.js"
import { registerRun } from "../../shared/state/runs.js"
import { laneIfAny, positiveInt } from "../../shared/lane/holder.js"
import { runArgv } from "../../shared/lane/run-argv.js"

/** How long --ready-url has to answer, by default. */
const SERVE_TIMEOUT_S = 180

/** Whether something listens on 127.0.0.1:`port`. */
const listening = (port: number): Promise<boolean> =>
    new Promise((settle) => {
        const socket = createConnection({ host: "127.0.0.1", port })
        socket.setTimeout(2000)
        socket.once("connect", () => {
            socket.destroy()
            settle(true)
        })
        socket.once("error", () => {
            settle(false)
        })
        socket.once("timeout", () => {
            socket.destroy()
            settle(false)
        })
    })

/** Whether `url` answers 200. */
const answers = async (url: string): Promise<boolean> => {
    try {
        return (await fetch(url, { signal: AbortSignal.timeout(5000) })).status === 200
    } catch {
        return false
    }
}

/** Polls `test` every 3 s for `seconds`; true once it holds. */
const waitFor = async (test: () => Promise<boolean>, seconds: number): Promise<boolean> => {
    const until = Date.now() + seconds * 1000
    for (;;) {
        if (await test()) return true
        if (Date.now() >= until) return false
        await sleep(3000)
    }
}

export interface ShootArgvOptions {
    readonly command: readonly string[]
    readonly port?: number | undefined
}

/** The capture command argv, `-- <command...>` with `{port}` and `{url}` filled in; refused when none is passed. */
export const buildShootArgv = (options: ShootArgvOptions): readonly string[] => {
    const fill = (text: string): string =>
        options.port === undefined ? text : text.replaceAll("{port}", String(options.port)).replaceAll("{url}", `http://localhost:${String(options.port)}`)
    if (options.command.length === 0) throw new Refusal("TEST_SHOOT_NO_COMMAND", "no capture command passed after --: pass -- <capture command...>")
    return options.command.map(fill)
}

/**
 * `starci test shoot -- <capture command...>`: shoot the app at 1440 and 390 against the app's ONE running
 * web server, the shared dev stack's (contexts/app/stack.md): a lane never starts a web or api server of its own to shoot or look.
 * It runs the app's own capture command with `{port}` and `{url}` filled in.
 * That command may instead draw a draft module (the shooter's `--draft`), which needs no running stack.
 */
export const testShootVerb = defineVerb({
    path: ["test", "shoot"],
    summary: "shoot the app against the app's one running web server, the shared dev stack's: wait for --ready-url, refuse when nothing listens on --port (a lane never starts its own web or api server), run the capture command passed after -- ({port}, {url} filled in); it may also draw a draft module, with no running stack; a shoot whose caller died is stopped by the reaper",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-shoot",
    flags: {
        command: { kind: "rest", summary: "the capture command and its arguments, after -- ({port} and {url} are replaced)" },
        port: { kind: "string", summary: "the port the shared dev stack's web server listens on ({port}; {url} is http://localhost:<port>)" },
        "ready-url": { kind: "string", summary: "a URL that must answer 200 before anything is shot (the api the screens read)" },
        timeout: { kind: "string", summary: "seconds --ready-url has to answer (default 180)" },
        dir: { kind: "string", summary: "the lanes folder, where the run is recorded for starci lane reap (default: STARCI_LANES_DIR, else lanes.root of .config/lanes.yaml, else <harness state>/lanes)" },
    },
    run: async (context, flags) => {
        const say = context.progress
        const root = await repositoryRoot(context.cwd)
        const port = positiveInt("port", flags.port)
        const timeout = positiveInt("timeout", flags.timeout) ?? SERVE_TIMEOUT_S
        const capture = buildShootArgv({ command: flags.command, port })
        if (flags["ready-url"] !== undefined) {
            say(`waiting for ${flags["ready-url"]}`)
            if (!(await waitFor(() => answers(flags["ready-url"] ?? ""), timeout))) throw new Refusal("TEST_SHOOT_NOT_READY", `${flags["ready-url"]} did not answer 200 within ${String(timeout)} s: the shoot needs the shared dev stack up and never starts it`)
        }
        if (port !== undefined && !(await listening(port))) throw new Refusal("TEST_SHOOT_NO_SERVER", `nothing listens on ${String(port)}: a shoot targets the app's one running web server, the shared dev stack's (land, then starci lane pull); a lane never starts its own`)
        const lane = await laneIfAny(root)
        const recorded = await registerRun(lanesRoot(flags.dir), "test shoot", root)
        const run = await runArgv(capture, root, "test shoot").finally(recorded.done)
        for (const text of [run.stdout, run.stderr]) if (text !== "") say(text)
        return {
            data: { lane: lane ?? null, capture, exitCode: run.exitCode, stdout: run.stdout.slice(-4000), stderr: run.stderr.slice(-4000) },
            message: `${capture.join(" ")} exited ${String(run.exitCode)}`,
            exitCode: run.exitCode === 0 ? 0 : 1,
        }
    },
})
