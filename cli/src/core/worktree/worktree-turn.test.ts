import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { hostname, tmpdir } from "node:os"
import { join, sep } from "node:path"
import { test } from "node:test"
import type { TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { captureGitSync } from "../../shared/git.js"
import { missedTurn, worktreeGit, worktreeTurnFile } from "./worktree-turn.js"

const gitIn = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(args, cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

const repository = (t: TestContext): { readonly dir: string; readonly repo: string; readonly lock: string } => {
    const dir = mkdtempSync(join(tmpdir(), "starci-worktree-turn-"))
    t.after(() => { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
    const repo = join(dir, "repo")
    gitIn(dir, "init", "-q", "-b", "main", repo)
    gitIn(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "first")
    return { dir, repo, lock: worktreeTurnFile(join(repo, ".git")) }
}

/** A separate node process that runs `body` with this build's modules at hand. */
const child = (body: string, args: readonly string[]): ChildProcess => {
    const at = (name: string): string => JSON.stringify(new URL(name, import.meta.url).href)
    const head = `import { worktreeGit } from ${at("./worktree-turn.js")}; import { takeLiveLock } from ${at("../resources/slots.js")}; const args = process.argv.slice(1);`
    return spawn(process.execPath, ["--input-type=module", "-e", `${head}\n${body}`, "--", ...args], { stdio: ["ignore", "pipe", "pipe"] })
}

const outcome = (running: ChildProcess): Promise<{ readonly code: number | null; readonly out: string }> =>
    new Promise((settle, reject) => {
        let out = ""
        running.stdout?.on("data", (chunk: Buffer) => { out += chunk.toString() })
        running.stderr?.on("data", (chunk: Buffer) => { out += chunk.toString() })
        running.once("error", reject)
        running.once("close", (code) => { settle({ code, out }) })
    })

/** A process that takes the lock and holds it until it is killed; resolves once it holds it. */
const holding = async (t: TestContext, lock: string): Promise<ChildProcess> => {
    const holder = child("const [file] = args; const mine = `elsewhere ${new Date().toISOString()} pid=${process.pid}`; if (!takeLiveLock(file, mine, () => undefined)) process.exit(3); console.log('held'); setInterval(() => undefined, 1000)", [lock])
    t.after(() => { holder.kill("SIGKILL") })
    await new Promise<void>((settle, reject) => {
        holder.stdout?.once("data", () => { settle() })
        holder.once("close", () => { reject(new Error("the holder ended before it held the lock")) })
    })
    return holder
}

void test("separate processes, some in linked checkouts, add, remove and prune worktrees of one repository without a failure", async (t) => {
    const { dir, repo, lock } = repository(t)
    const linked = join(dir, "linked")
    gitIn(repo, "worktree", "add", "-q", "-b", "linked", linked)
    const body = `
        const [cwd, dir, name] = args
        for (let round = 0; round < 3; round += 1) {
            const tree = dir + "/" + name + "-" + round
            for (const step of [["add", "-q", "-b", name + "-" + round, tree], ["remove", "--force", tree], ["prune"]]) {
                const run = await worktreeGit(cwd, step)
                if (run.exitCode !== 0) { console.error(step.join(" ") + ": " + run.stderr); process.exitCode = 1 }
            }
        }`
    const runs = await Promise.all(Array.from({ length: 6 }, (_, index) => outcome(child(body, [index % 2 === 0 ? repo : linked, dir, `p${String(index)}`]))))
    assert.deepEqual(runs.map((run) => run.code), runs.map(() => 0), runs.map((run) => run.out).join("\n"))
    assert.deepEqual(readdirSync(join(repo, ".git", "worktrees")), ["linked"])
    assert.equal(existsSync(lock), false, "the lock is given back")
})

void test("a command waits while another process holds the lock, and takes it over once that process was killed", async (t) => {
    const { dir, repo, lock } = repository(t)
    const holder = await holding(t, lock)
    const tree = join(dir, "after-kill")
    let done = false
    const run = worktreeGit(repo, ["add", "-q", "-b", "after-kill", tree], { waitMs: 30_000 }).then((result) => {
        done = true
        return result
    })
    await new Promise((settle) => setTimeout(settle, 1500))
    assert.equal(done, false, "it waits for a live holder")
    assert.equal(existsSync(tree), false, "and has not run git")
    holder.kill("SIGKILL")
    assert.equal((await run).exitCode, 0)
    assert.equal(existsSync(tree), true)
    assert.equal(existsSync(lock), false)
})

void test("a wait past its limit fails, names the holder, and neither runs git nor takes the lock away", async (t) => {
    const { dir, repo, lock } = repository(t)
    const holder = await holding(t, lock)
    const before = readFileSync(lock, "utf8")
    const run = await worktreeGit(repo, ["add", "-q", "-b", "never", join(dir, "never")], { waitMs: 400 })
    assert.equal(missedTurn(run), true)
    assert.match(run.stderr, new RegExp(`did not run.*pid=${String(holder.pid)}`, "u"))
    assert.equal(existsSync(join(dir, "never")), false)
    assert.equal(captureGitSync(["show-ref", "--verify", "--quiet", "refs/heads/never"], repo).exitCode === 0, false, "no branch was made")
    assert.equal(readFileSync(lock, "utf8"), before)
})

void test("a lock whose pid now runs another process is taken over", async (t) => {
    const { dir, repo, lock } = repository(t)
    // This very process is alive, but the lock says its holder started a day earlier: the pid was reused.
    writeFileSync(lock, `worktree-add ${new Date().toISOString()} pid=${String(process.pid)} start=${new Date(Date.now() - 86_400_000).toISOString()} host=${hostname()}`)
    const run = await worktreeGit(repo, ["add", "-q", "-b", "reused", join(dir, "reused")], { waitMs: 60_000, judgeAfterMs: 100 })
    assert.equal(run.exitCode, 0, run.stderr)
})

void test("a git command that fails answers its own error and gives the lock back", async (t) => {
    const { dir, repo, lock } = repository(t)
    const run = await worktreeGit(repo, ["add", "-q", join(dir, "x"), "no-such-ref"])
    assert.notEqual(run.exitCode, 0)
    assert.equal(missedTurn(run), false)
    assert.match(run.stderr, /no-such-ref/u)
    assert.equal(existsSync(lock), false)
})

void test("no other file of the CLI changes the worktrees of a repository past the turn", () => {
    const root = fileURLToPath(new URL("../../../src", import.meta.url))
    // The two seams that hand `worktree` commands to an injected git; their real git routes them through worktreeGit.
    const seams = ["core/hotfix/cli-copy.ts", "core/release/back-merge.ts"]
    const raw = readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && statSync(join(root, name)).isFile())
        .filter((name) => /"worktree",\s*"(?:add|remove|prune|move|repair)"/u.test(readFileSync(join(root, name), "utf8")))
        .map((name) => name.split(sep).join("/"))
    assert.deepEqual(raw.toSorted((left, right) => left.localeCompare(right)), seams)
    for (const seam of seams) assert.match(readFileSync(join(root, seam), "utf8"), /worktreeGit\(cwd, args\.slice\(1\)\)/u, `${seam} routes worktree commands through the turn`)
})
