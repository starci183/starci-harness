import { existsSync } from "node:fs"
import { createConnection } from "node:net"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { Refusal, UsageError } from "../../shared/errors.js"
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

/** Resolves `@starci/gallery/shooter-cli` from `gallery/node_modules` or repo `node_modules`. */
export const resolveShooterCli = (root: string): string | null => {
    const candidates = [
        join(root, "gallery", "node_modules", "@starci", "gallery", "dist", "shooter", "cli.js"),
        join(root, "node_modules", "@starci", "gallery", "dist", "shooter", "cli.js"),
    ]
    for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate
    }
    return null
}

export interface ShootArgvOptions {
    readonly command: readonly string[]
    readonly port?: number | undefined
    readonly screens?: string | undefined
    readonly shapes?: string | undefined
    readonly skeletons?: boolean | undefined
    readonly member?: string | undefined
    readonly widths?: string | undefined
    readonly localWeb?: string | undefined
    readonly out?: string | undefined
}

/** The shooter's arguments for the shapes of a gallery (`all`, or filters `<kind>s`, `<kind>s/<Name>`, `<kind>s/<Name>/<shape>`); none when no shape is asked for. */
const shapeArgs = ({ screens, shapes, skeletons }: ShootArgvOptions): readonly string[] => {
    if (shapes === undefined) {
        if (skeletons === true) throw new UsageError("--skeletons goes with --shapes: it shoots their skeletons in their place")
        return []
    }
    if (screens !== undefined) throw new UsageError("pass one of --shapes and --screens: a run shoots the shapes of a gallery or its screens")
    const filters = shapes.split(",").map((part) => part.trim()).filter((part) => part !== "")
    if (filters.length === 0 || filters.some((filter) => filter.startsWith("-"))) throw new UsageError("--shapes takes all or a comma list of <kind>s, <kind>s/<Name> and <kind>s/<Name>/<shape>")
    return ["--shapes", ...(skeletons === true ? ["--skeletons"] : []), ...(filters.includes("all") ? [] : filters)]
}

/** Builds the capture command argv: explicit `-- <command...>` when provided, else `@starci/gallery/shooter-cli` when `gallery/shoot.json` exists. */
export const buildShootArgv = (root: string, options: ShootArgvOptions): readonly string[] => {
    const fill = (text: string): string =>
        options.port === undefined ? text : text.replaceAll("{port}", String(options.port)).replaceAll("{url}", `http://localhost:${String(options.port)}`)
    if (options.command.length > 0) return options.command.map(fill)
    if (!existsSync(join(root, "gallery", "shoot.json"))) {
        throw new Refusal(
            "TEST_SHOOT_NO_COMMAND",
            "no capture command passed after -- and no gallery/shoot.json found: pass -- <capture command...> or declare gallery/shoot.json",
        )
    }
    const cliPath = resolveShooterCli(root)
    if (cliPath === null) {
        throw new Refusal(
            "TEST_SHOOT_NO_CLI",
            "gallery/shoot.json exists, but @starci/gallery/shooter-cli was not found in gallery/node_modules or node_modules (install @starci/gallery >= 0.1.30)",
        )
    }
    const argv: string[] = [process.execPath, cliPath, ...shapeArgs(options)]
    if (options.screens !== undefined) argv.push("--screens", options.screens)
    if (options.member !== undefined) argv.push("--member", options.member)
    if (options.widths !== undefined) argv.push("--widths", options.widths)
    if (options.localWeb !== undefined) argv.push("--local-web", options.localWeb)
    if (options.out !== undefined) argv.push("--json", options.out)
    return argv
}

/**
 * `starci test shoot [-- <capture command...>]`: shoot the gallery at 1440 and 390 against the app's ONE running
 * web server, the shared dev stack's (contexts/lane/stack/servers.yaml): a lane never starts a web or api server of its own to shoot or look.
 * When `gallery/shoot.json` exists and no `-- <command...>` is passed, runs `@starci/gallery/shooter-cli` automatically with optional `--screens`,
 * `--shapes`, `--skeletons`, `--member`, `--widths`, `--local-web`, and `--out` flags forwarded. Otherwise runs the app's own capture command with `{port}` and `{url}` filled in.
 * That command may instead draw a draft module (the shooter's `--draft`), which needs no running stack.
 */
export const testShootVerb = defineVerb({
    path: ["test", "shoot"],
    summary: "shoot the gallery against the app's one running web server, the shared dev stack's: wait for --ready-url, refuse when nothing listens on --port (a lane never starts its own web or api server), run the app's capture command ({port}, {url} filled in) or @starci/gallery/shooter-cli when gallery/shoot.json exists; a command may also draw a draft module, with no running stack; a shoot whose caller died is stopped by the reaper",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-shoot",
    flags: {
        command: { kind: "rest", summary: "the app's capture command and its arguments, after -- ({port} and {url} are replaced); optional when gallery/shoot.json exists" },
        screens: { kind: "string", summary: "comma-separated screen ids or areas forwarded to @starci/gallery/shooter-cli (--screens)" },
        shapes: { kind: "string", summary: "shoot the shapes of gallery/shapes in place of the screens: all, or a comma list of <kind>s, <kind>s/<Name>, <kind>s/<Name>/<shape>" },
        skeletons: { kind: "boolean", summary: "with --shapes: shoot their skeletons in their place, to check them" },
        member: { kind: "string", summary: "seeded member seat forwarded to @starci/gallery/shooter-cli (--member)" },
        widths: { kind: "string", summary: "comma-separated widths forwarded to @starci/gallery/shooter-cli (--widths)" },
        "local-web": { kind: "string", summary: "local web origin forwarded to @starci/gallery/shooter-cli (--local-web)" },
        out: { kind: "string", summary: "JSON report file path forwarded to @starci/gallery/shooter-cli (--json)" },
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
        const capture = buildShootArgv(root, {
            command: flags.command,
            port,
            screens: flags.screens,
            shapes: flags.shapes,
            skeletons: flags.skeletons,
            member: flags.member,
            widths: flags.widths,
            localWeb: flags["local-web"],
            out: flags.out,
        })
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
