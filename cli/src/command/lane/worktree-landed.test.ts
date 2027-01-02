import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import type { HostProcess } from "../../shared/process-table.js"
import { LANDED_QUIET_MS, landedWorktrees } from "./worktree-landed.js"

const git = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "user.name=fixture", "-c", "user.email=fixture@invalid", "-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, run.stderr)
    return run.stdout.trim()
}

const write = (folder: string, name: string, text: string): void => {
    writeFileSync(join(folder, name), text)
    git(folder, "add", name)
    git(folder, "commit", "-qm", name)
}

/** A repository whose `origin/dev` is the branch `dev` of its own, and the folder its worktrees go in. */
const repository = (): { readonly base: string; readonly root: string; readonly add: (name: string, ...flags: string[]) => string; readonly publish: () => void } => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "starci-gc-landed-")))
    const root = join(base, "app")
    mkdirSync(root)
    git(root, "init", "-q", "-b", "dev")
    write(root, ".gitignore", "node_modules\n")
    const publish = (): void => { git(root, "update-ref", "refs/remotes/origin/dev", "dev") }
    publish()
    const add = (name: string, ...flags: string[]): string => {
        git(root, "worktree", "add", "-q", ...(flags.length === 0 ? ["-b", name] : flags), join(base, name))
        return join(base, name)
    }
    return { base, root, add, publish }
}

const LATER = Date.now() + LANDED_QUIET_MS + 60_000
const verdicts = async (root: string, given: { readonly processes?: readonly HostProcess[]; readonly now?: number } = {}): Promise<Record<string, string>> => {
    const found = await landedWorktrees(root, { processes: [], callers: [root], now: LATER, ...given })
    return Object.fromEntries(found.map(({ path, due, reason }) => [path.replaceAll("\\", "/").split("/").at(-1) ?? "", `${due ? "goes" : "stays"}: ${reason}`]))
}

void test("a worktree goes when its work is in the trunk: merged, landed as one commit, or written there by another way", async () => {
    const { root, add, publish } = repository()
    const merged = add("merged")
    write(merged, "a.txt", "a\n")
    git(root, "merge", "-q", "--no-edit", "merged")
    const landed = add("landed")
    write(landed, "b.txt", "first\n")
    const part = git(landed, "rev-parse", "HEAD")
    write(landed, "b.txt", "b\n")
    git(root, "merge", "-q", "--squash", "landed")
    git(root, "commit", "-qm", `land lane landed onto dev\n\nLanded-lane: landed ${git(landed, "rev-parse", "HEAD")}`)
    // A branch joined into one that landed is in the trunk too, though no landing names it.
    git(add("joined"), "reset", "-q", "--hard", part)
    // The trunk has written over it since, so only the name of the landing tells.
    write(root, "b.txt", "later\n")
    const copied = add("copied")
    write(copied, "c.txt", "c\n")
    write(root, "c.txt", "c\n")
    const own = add("own")
    write(own, "d.txt", "d\n")
    publish()
    const gone = "goes: everything in it is in origin/dev"
    assert.deepEqual(await verdicts(root), { merged: gone, landed: gone, joined: gone, copied: gone, own: "stays: committed, ready to land: 1 files for origin/dev, 0 of them in conflict, 0 commits behind" })
})

void test("a worktree stays while somebody may need it", async () => {
    const { root, add } = repository()
    writeFileSync(join(add("dirty"), "new.txt"), "not added\n")
    git(root, "worktree", "lock", add("locked"))
    add("main", "-b", "main")
    const lender = add("lender")
    mkdirSync(join(lender, "node_modules"))
    symlinkSync(join(lender, "node_modules"), join(add("borrower"), "node_modules"), "junction")
    const busy = add("busy")
    add(".app.starci-next", "--detach")
    const processes: HostProcess[] = [{ pid: 999_999, ppid: 1, name: "node", commandLine: "node", cpuMs: 0, startedMs: 1, cwd: busy }]
    const found = await verdicts(root, { processes })
    assert.match(found.dirty ?? "", /^stays: 1 files of it are not committed$/u)
    assert.match(found.locked ?? "", /^stays: locked in git/u)
    assert.equal(found.main, "stays: the checkout of main")
    assert.match(found.lender ?? "", /^stays: .*borrower uses its node_modules$/u)
    assert.match(found.borrower ?? "", /^goes/u)
    assert.match(found.busy ?? "", /^stays: live or ambiguous holder pid 999999/u)
    assert.equal(found[".app.starci-next"], undefined, "the folder of the dev sync is no lane")
    assert.match((await verdicts(root, { now: Date.now() })).borrower ?? "", /^stays: used 0 minutes ago$/u)
})

void test("a repository without a trunk of its remote judges nothing", async () => {
    const { root, add } = repository()
    add("one")
    git(root, "update-ref", "-d", "refs/remotes/origin/dev")
    assert.deepEqual(await verdicts(root), {})
})

void test("work the trunk does not have says whether it is half done, and a folder without its .git stops nobody else's judging", async () => {
    const { root, add, publish } = repository()
    const half = add("half")
    write(half, "e.txt", "e\n")
    writeFileSync(join(half, "e.txt"), "half\n")
    const broken = add("broken")
    rmSync(join(broken, ".git"))
    publish()
    assert.deepEqual(await verdicts(root), {
        half: "stays: half done, 1 files not committed: 1 files for origin/dev, 0 of them in conflict, 0 commits behind",
        broken: "stays: its .git is gone: look at what it still holds, then name it with --path",
    })
})
