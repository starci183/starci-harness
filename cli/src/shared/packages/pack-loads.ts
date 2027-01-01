import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { asToolRun, run as runHeavy, TIMED_OUT } from "../heavy/index.js"
import type { RunRequest, RunResult } from "../heavy/index.js"
import { Refusal } from "../errors.js"
import { captureTool } from "../exec.js"
import { tail } from "./packages.js"

/** The folder of the CLI in the harness checkout: the one package that is a program, whose copy is started before it is published. */
export const CLI_DIR = "cli"

/** The code of a CLI copy that does not start on the packages its manifest pins. */
export const CLI_PACK_BROKEN = "CLI_PACK_BROKEN"

/** Loads each module of the @starci packages that the CLI's own files import only when a verb needs it, which `starci explain` therefore does not reach. */
const LOAD_LATE = `
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
const dist = process.argv[2]
const late = new Set()
for (const file of readdirSync(dist, { recursive: true, encoding: "utf8" })) if (file.endsWith(".js")) for (const [, name] of readFileSync(join(dist, file), "utf8").matchAll(/\\bimport\\("(@starci\\/[^"]+)"\\)/gu)) late.add(name)
const from = pathToFileURL(join(dist, "main.js")).href
for (const name of late) {
    try { await import(import.meta.resolve(name, from)) } catch (error) { console.error(name + ": " + (error instanceof Error ? error.message : String(error))); process.exitCode = 1 }
}
`

/** What npm says of a version it does not serve. npm takes a publication minutes before every copy of the registry shows it. */
const NOT_SERVED = /\bE404\b|\bETARGET\b/u
const SERVED_TRIES = 10
const SERVED_WAIT_MS = 30_000

/** What the install asks of the world: the door for heavy work, a line of the log and a wait. The specs replace it. */
export interface LoadsIo {
    readonly run: (request: RunRequest) => Promise<RunResult>
    readonly say: (line: string) => void
    readonly wait: (ms: number) => Promise<void>
}

const realLoadsIo: LoadsIo = { run: runHeavy, say: (line) => { process.stderr.write(`${line}\n`) }, wait: (ms) => sleep(ms) }

/** A folder that holds only the manifest npm installs into. */
const emptyProject = (folder: string): void => {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, "package.json"), '{ "private": true }\n')
}

/**
 * Proves a packed CLI before it is published: the tarball is installed alone in an empty folder from the registry it goes to, so with the very siblings its manifest
 * pins there, and has to start (`starci explain` loads every verb) and to load what it imports late. A CLI whose siblings on that registry lack what it imports is
 * refused CLI_PACK_BROKEN, so nobody can install one. The sibling goes first, then the CLI with the pin of it.
 *
 * npm may finish its work and never exit, and the queue ends it for not working. The folder is this function's own, so an install ended for that reason
 * (the run's `TIMED_OUT`, which `asToolRun` keeps only as a flag) is started once more in the emptied folder; a second one is refused. A sibling published
 * moments ago may not be served yet: the install is tried again every half minute, five minutes at most. Any other failure is refused at once.
 */
export const assertCliLoads = async (given: { readonly tarball: string; readonly name: string; readonly dir: string; readonly registry: readonly string[] }, io: LoadsIo = realLoadsIo): Promise<void> => {
    const { tarball, name, dir, registry } = given
    const folder = mkdtempSync(join(tmpdir(), "starci-pack-loads-"))
    const refused = (what: string, run: { readonly stdout: string; readonly stderr: string }): Refusal =>
        new Refusal(CLI_PACK_BROKEN, `the packed ${name} is not published: ${what} (publish the package it needs first, in the same run or before it, so that the CLI is packed with its pin):\n${tail(run.stdout, run.stderr)}`)
    try {
        const install = (): Promise<RunResult> => {
            emptyProject(folder)
            return io.run({ kind: "install", label: `install the packed ${name}`, cwd: folder, workloadDir: dir, argv: ["npm", "install", tarball, "--no-save", "--no-audit", "--no-fund", "--prefer-online", ...registry], restartable: false })
        }
        let ran = await install()
        if (ran.reason === TIMED_OUT) {
            io.say(`the install of the packed ${name} was ended for not working (${TIMED_OUT}): starting it once more in an emptied folder`)
            ran = await install()
        }
        for (let tried = 1; tried < SERVED_TRIES && ran.exitCode !== 0 && NOT_SERVED.test(`${ran.stdout}\n${ran.stderr}`); tried += 1) {
            io.say(`the registry does not serve every package ${name} pins yet: trying the install again in ${String(SERVED_WAIT_MS / 1000)} s`)
            await io.wait(SERVED_WAIT_MS)
            ran = await install()
        }
        const installed = asToolRun(ran)
        if (installed.exitCode !== 0) throw refused(installed.timedOut ? `its install was ended twice for not working (${TIMED_OUT})` : "it does not install with the packages it pins", installed)
        const dist = join(folder, "node_modules", name, "dist")
        const started = await captureTool(process.execPath, [join(dist, "main.js"), "explain"], folder)
        if (started.exitCode !== 0) throw refused("it does not start on the packages it pins", started)
        const script = join(folder, "load-late.mjs")
        writeFileSync(script, LOAD_LATE)
        const late = await captureTool(process.execPath, ["--experimental-import-meta-resolve", script, dist], folder)
        if (late.exitCode !== 0) throw refused("it imports modules the packages it pins do not have", late)
    } finally {
        rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
}
