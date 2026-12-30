import type { ChildProcess } from "node:child_process"
import { once } from "node:events"
import { copyFileSync, chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TestContext } from "node:test"

/** A program that stays running: what a dev server's native addon is to an install, a file Windows lets be renamed and never deleted. */
const PROGRAM = process.platform === "win32" ? { from: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE"), args: ["-n", "900", "127.0.0.1"] } : { from: "/bin/sleep", args: ["900"] }

/** How the spec starts the program: the start stays in the spec, for only a spec may start one past the door for heavy work. */
type Start = (program: string, args: readonly string[]) => ChildProcess

/** An app whose node_modules holds a running program, ended after the test. */
export const heldApp = async (t: TestContext, start: Start): Promise<{ readonly base: string; readonly app: string }> => {
    const base = mkdtempSync(join(tmpdir(), "starci-held-"))
    const app = join(base, "app")
    const program = join(app, "node_modules", "held", "held.exe")
    mkdirSync(join(app, "node_modules", "held"), { recursive: true })
    writeFileSync(join(app, "package.json"), "{}")
    copyFileSync(PROGRAM.from, program)
    chmodSync(program, 0o755)
    const child = start(program, PROGRAM.args)
    await once(child, "spawn")
    t.after(async () => {
        if (child.exitCode === null && child.signalCode === null) {
            const ended = once(child, "exit")
            child.kill()
            await ended
        }
        rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })
    return { base, app }
}

/** The set-aside copies left inside a package folder. */
export const copiesIn = (app: string): string[] => readdirSync(app).filter((name) => name.includes(".starci-"))
