// A commit GitHub cannot install starts no CI: which trees get the mark, and where it stands in the message. Real git in a scratch folder; built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { captureGitSync } from "./git.js"
import { skipCiOf, skipsCi, withSkipCi } from "./skip-ci.js"

const gitIn = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

const lock = (host: string): string => {
    const resolved = `${host}/@starci/hfs/-/hfs-6.2.2.tgz`
    return `${JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/@starci/hfs": { version: "6.2.2", resolved } } }, null, 2)}\n`
}
const NPM = "https://registry.npmjs.org"
const LOCAL = "http://127.0.0.1:4873"

/** What the mark is for a commit of `files`, and what was said. */
const judged = async (t: { after: (fn: () => void) => void }, files: Record<string, string>): Promise<{ readonly line: string | undefined; readonly said: readonly string[]; readonly root: string }> => {
    const root = mkdtempSync(join(tmpdir(), "starci-skip-ci-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    gitIn(root, "init", "-q")
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), text)
    }
    gitIn(root, "add", ".")
    gitIn(root, "commit", "-q", "-m", "start")
    const said: string[] = []
    return { line: await skipCiOf(root, "HEAD^{tree}", (line) => said.push(line)), said, root }
}

void test("a tree whose lockfiles hold npm's pins never gets the mark, whatever else names the local registry", async (t) => {
    const { line, said } = await judged(t, { "package-lock.json": lock(NPM), "gallery/package-lock.json": lock(NPM), "docs/registry.md": `${LOCAL}\n[skip ci]\n`, "package.json": "{}\n" })
    assert.deepEqual([line, said], [undefined, []])
    assert.deepEqual((await judged(t, { "a.txt": "no lockfile\n" })).line, undefined)
})

void test("a tree with one lockfile that names the local registry always gets it, in any folder, and the reason is said", async (t) => {
    for (const file of ["package-lock.json", "gallery/package-lock.json", "tools/x/npm-shrinkwrap.json"]) {
        const { line, said } = await judged(t, { "package-lock.json": lock(NPM), [file]: lock(LOCAL) })
        assert.ok(line?.startsWith(`[skip ci] ${file}: `), line)
        assert.equal(said.length, 1)
        assert.match(said[0] ?? "", /GitHub cannot reach, so no CI runs for this commit and nothing waits for one/u)
    }
})

void test("the mark is a paragraph of its own: the subject stays free of it, the trailers stay the last lines", async (t) => {
    const plain = `land lane x onto dev\n\n- x (lane/x)\n\nLanded-lane: x ${"a".repeat(40)}`
    assert.equal(withSkipCi(plain, undefined), plain)
    const marked = withSkipCi(plain, "[skip ci] package-lock.json: why")
    assert.equal(marked.split("\n")[0], plain.split("\n")[0])
    assert.equal(marked.split("\n").at(-1), plain.split("\n").at(-1))
    assert.equal(withSkipCi("subject", "[skip ci] f: why"), "subject\n\n[skip ci] f: why")
    const { root } = await judged(t, { "a.txt": "a\n" })
    assert.equal(await skipsCi(root, "HEAD"), false)
    gitIn(root, "commit", "-q", "--allow-empty", "-m", marked)
    assert.equal(await skipsCi(root, "HEAD"), true)
    assert.equal(await skipsCi(root, "f".repeat(40)), false, "a commit that is not there skips nothing")
})
