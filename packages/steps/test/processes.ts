import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

/** How a program ended and what it printed. */
export interface ProgramEnd {
    readonly code: number | null
    readonly killed: boolean
    readonly out: string
    readonly err: string
}

const here = fileURLToPath(new URL(".", import.meta.url))

/** One shop in a folder of its own, with a lock of its own. */
export class RealShop {
    readonly folder: string
    private readonly lock = `steps-proof-${process.pid.toString()}-${Math.random().toString(36).slice(2)}`

    constructor(folder = mkdtempSync(join(tmpdir(), "steps-proof-"))) {
        this.folder = folder
    }

    /** Starts the program. */
    begin(args: readonly string[], env: Readonly<Record<string, string>> = {}, script = "shop.process.ts"): { readonly child: ChildProcess; readonly end: Promise<ProgramEnd> } {
        const child = spawn(process.execPath, [join(here, script), ...args], { env: { ...process.env, SHOP_FOLDER: this.folder, SHOP_LOCK: this.lock, ...env }, stdio: ["ignore", "pipe", "pipe"] })
        const said = { out: "", err: "" }
        child.stdout.on("data", (chunk: Buffer) => (said.out += chunk.toString()))
        child.stderr.on("data", (chunk: Buffer) => (said.err += chunk.toString()))
        const end = new Promise<ProgramEnd>((resolve) => {
            child.once("close", (code, signal) => {
                // a program killed on Windows has no signal to name, only the code of a terminated one
                resolve({ code, killed: signal === "SIGKILL" || (process.platform === "win32" && code === 1 && said.err === "" && !said.out.includes("Stopped at")), ...said })
            })
        })
        return { child, end }
    }

    /** Runs the program to its end. */
    run(args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<ProgramEnd> {
        return this.begin(args, env).end
    }

    /** What the steps did, in order. */
    effects(): readonly string[] {
        const path = join(this.folder, "effects")
        return existsSync(path) ? readFileSync(path, "utf8").split("\n").slice(0, -1) : []
    }
}

/** Waits until something holds. */
export const until = async (holds: () => boolean, what: string): Promise<void> => {
    const deadline = Date.now() + 20_000
    while (!holds()) {
        if (Date.now() > deadline) throw new Error(`waited too long for ${what}`)
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
}
