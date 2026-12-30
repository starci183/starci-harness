// `starci lane remove` against a real repository and a real process: a worktree a process still runs out of (a detached watcher) is refused
// and keeps every file; once the process ends it is removed.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { laneRemoveVerb } from "./remove.js"

const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim()

void test("lane remove refuses a worktree a process runs out of, and takes it once that process ended", async (t) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "starci-remove-")))
    const before = { lanes: process.env.STARCI_LANES_DIR, local: process.env.STARCI_LOCAL_ROOT }
    process.env.STARCI_LANES_DIR = root
    process.env.STARCI_LOCAL_ROOT = join(root, "_local")
    t.after(() => {
        if (before.lanes === undefined) delete process.env.STARCI_LANES_DIR
        else process.env.STARCI_LANES_DIR = before.lanes
        if (before.local === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = before.local
        rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    })
    const main = join(root, "app")
    mkdirSync(main)
    git(main, "init", "-q", "-b", "dev")
    writeFileSync(join(main, ".gitignore"), "node_modules\n")
    git(main, "add", "-A")
    git(main, "commit", "-q", "-m", "init")
    const tree = join(root, "app-x")
    git(main, "worktree", "add", "-q", "-b", "lane/x", tree)
    const script = join(tree, "node_modules", "cli", "watch.js")
    mkdirSync(join(tree, "node_modules", "cli"), { recursive: true })
    writeFileSync(script, "process.stdout.write('up'); setInterval(() => {}, 1000)\n")
    const watcher = spawn(process.execPath, [script], { cwd: main, stdio: ["ignore", "pipe", "ignore"] })
    t.after(() => void watcher.kill())
    await once(watcher.stdout, "data")
    const context = { cwd: main, progress: () => undefined } as unknown as Parameters<typeof laneRemoveVerb.run>[0] // reason: the verb reads cwd and progress only
    const flags = (execute: boolean): Parameters<typeof laneRemoveVerb.run>[1] => ({ worktree: tree, "keep-branch": false, discard: false, lane: undefined, dir: undefined, execute })
    const dry = await laneRemoveVerb.run(context, flags(false))
    assert.match(dry.message, new RegExp(`in use, so --execute refuses: .*pid ${String(watcher.pid)} `, "u"))
    await assert.rejects(Promise.resolve(laneRemoveVerb.run(context, flags(true))), (error: { code?: string }) => error.code === "WORKTREE_IN_USE")
    assert.ok(existsSync(script), "nothing was removed")
    const ended = once(watcher, "exit")
    watcher.kill()
    await ended
    await laneRemoveVerb.run(context, flags(true))
    assert.equal(existsSync(tree), false)
})
