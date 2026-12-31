// The pin raise of a landing's version steps (command/lane/raise-pins.ts): every exact pin of a bumped package raised in the same commit, a dependent whose
// pin moved stepped once, and, on a temp git repository, a batch bump of hfs and the Grammar that leaves cli/data/pins.yaml, hfs's canon-pins.yaml
// and gallery's Grammar pin at the new versions, as hfs's canon-pins spec asks. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { parse } from "yaml"
import { captureGitSync } from "../../shared/git.js"
import { bumpOnce } from "./batch.js"
import { closeBumps, manifestPins, pinDataRaised } from "./raise-pins.js"

const HFS = { dir: "packages/hfs", name: "@starci/hfs", from: "6.18.10", to: "6.18.11", merged: "6.18.12" }
const GRAMMAR = { dir: "packages/grammar", name: "@starci/grammar", from: "0.64.81", to: "0.64.82", merged: "0.64.81" }

void test("a manifest pin moves when a lane raised it or the manifest installs the package from its folder; a pin installed from npm waits for npm", () => {
    assert.deepEqual([...manifestPins({ dependencies: { "@starci/hfs": "6.18.12" } }, [HFS])], [["@starci/hfs", "6.18.11"]], "a pin a lane raised")
    assert.deepEqual([...manifestPins({ dependencies: { "@starci/grammar": "0.64.81" }, devDependencies: { "@starci/grammar": "file:../grammar" } }, [GRAMMAR])], [["@starci/grammar", "0.64.82"]], "gallery pins the Grammar it installs from its folder")
    assert.deepEqual([...manifestPins({ dependencies: { "@starci/hfs": "6.18.9" } }, [HFS])], [], "the CLI's hfs comes from npm: its pin follows npm (cli-follow)")
    assert.deepEqual([...manifestPins({ dependencies: { "@starci/grammar": "~0.64.0" }, devDependencies: { "@starci/grammar": "file:../grammar" } }, [GRAMMAR])], [], "a range is no exact pin")
    assert.deepEqual([...manifestPins({ devDependencies: { "@starci/hfs": "6.18.12" } }, [HFS])], [], "devDependencies never move")
})

void test("pin data: every row of a bumped package takes the new version and range ~<new>, whatever it held; other rows, quoting and comments stay", () => {
    const flow = "pins:\n  '@starci/hfs': {version: 6.18.10, group: starci, why: \"x\"}\n  '@starci/grammar': {version: 0.64.79, range: '~0.64.79'}\n  '@starci/seed': {version: 0.3.4}\n"
    assert.equal(pinDataRaised(flow, [HFS, GRAMMAR]), "pins:\n  '@starci/hfs': {version: 6.18.11, group: starci, why: \"x\"}\n  '@starci/grammar': {version: 0.64.82, range: '~0.64.82'}\n  '@starci/seed': {version: 0.3.4}\n")
    const block = "schema: starci/canon-pins\npins:\n  '@starci/grammar':\n    version: 0.64.81\n    range: '~0.64.81' # same minor\n  '@starci/hfs':\n    version: 6.18.10\n"
    assert.equal(pinDataRaised(block, [GRAMMAR]), "schema: starci/canon-pins\npins:\n  '@starci/grammar':\n    version: 0.64.82\n    range: '~0.64.82' # same minor\n  '@starci/hfs':\n    version: 6.18.10\n")
})

void test("the bumps close over the pins: a dependent whose pin moved steps once, a package whose pin data moved steps once, to a fixpoint", () => {
    const at = (dir: string, name: string, version: string) => ({ dir, name, version, private: false })
    const base = [at("packages/grammar", "@starci/grammar", "0.64.81"), at("packages/gallery", "@starci/gallery", "0.1.34"), at("packages/hfs", "@starci/hfs", "6.18.10"), at("cli", "starci-harness", "1.1.0-alpha.1")]
    const manifests = [
        { dir: "packages/gallery", manifest: { dependencies: { "@starci/grammar": "0.64.81" }, devDependencies: { "@starci/grammar": "file:../grammar" } } },
        { dir: "cli", manifest: { dependencies: { "@starci/hfs": "6.18.10" } } },
    ]
    const canon = { path: "packages/hfs/runtime/knowledge/hfs/canon-pins.yaml", text: "pins:\n  '@starci/gallery':\n    version: 0.1.34\n" }
    const closed = closeBumps([{ ...GRAMMAR }], base, base, manifests, [canon])
    assert.deepEqual(closed.map((bump) => [bump.name, bump.to, bump.raisedPins]), [
        ["@starci/gallery", "0.1.35", ["@starci/grammar 0.64.82"]],
        ["@starci/grammar", "0.64.82", undefined],
        ["@starci/hfs", "6.18.11", ["@starci/gallery 0.1.35 (canon-pins.yaml)"]],
    ], "gallery steps for its Grammar pin, then hfs for gallery's row in its canon-pins; the CLI's npm pin of hfs moves nothing")
})

const git = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

const put = (root: string, path: string, content: unknown): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`)
}

void test("a batch bumping hfs and the Grammar leaves pins.yaml, hfs's canon-pins.yaml and gallery's Grammar pin at the new versions, in the bump's one commit", (t) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "starci-raise-pins-")))
    for (const name of ["GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"]) process.env[name] = "t"
    for (const name of ["GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"]) process.env[name] = "t@example.invalid"
    t.after(() => {
        rmSync(root, { recursive: true, force: true })
    })
    const canonPins = "packages/hfs/runtime/knowledge/hfs/canon-pins.yaml"
    put(root, "cli/data/pins.yaml", "schema: starci/stack-pins\npins:\n  '@starci/gallery': {version: 0.1.34, group: starci}\n  '@starci/grammar': {version: 0.64.81, range: '~0.64.81', group: starci}\n  '@starci/hfs': {version: 6.18.10, group: starci}\n")
    put(root, canonPins, "schema: starci/canon-pins\npins:\n  '@starci/gallery':\n    version: 0.1.34\n    source: packages/gallery/package.json\n  '@starci/grammar':\n    version: 0.64.81\n    range: '~0.64.81'\n    source: packages/grammar/package.json\n  '@starci/hfs':\n    version: 6.18.10\n    source: packages/hfs/package.json\n")
    put(root, "packages/hfs/package.json", { name: "@starci/hfs", version: "6.18.10" })
    put(root, "packages/hfs/CHANGELOG.md", "# Changelog\n\n## 6.18.10 - 2026-12-17\n\n- old\n")
    put(root, "packages/grammar/package.json", { name: "@starci/grammar", version: "0.64.81" })
    put(root, "packages/gallery/package.json", { name: "@starci/gallery", version: "0.1.34", dependencies: { "@starci/grammar": "0.64.81" }, devDependencies: { "@starci/grammar": "file:../grammar" } })
    put(root, "packages/gallery/CHANGELOG.md", "# Changelog\n\n## 0.1.34\n\n- old\n")
    put(root, "cli/package.json", { name: "starci-harness", version: "1.1.0-alpha.1", dependencies: { "@starci/hfs": "6.18.9" } })
    git(root, "init", "-q", "-b", "dev")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "base")
    const base = git(root, "rev-parse", "HEAD")
    put(root, "packages/hfs/rule.mjs", "export const rule = 1\n")
    put(root, "packages/grammar/index.ts", "export const x = 1\n")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "lanes")
    return bumpOnce(root, base, "h-batch-1", ["h-a", "h-b"]).then((bumps) => {
        assert.deepEqual(bumps.map((bump) => `${bump.name} ${bump.to}`), ["starci-harness 1.1.0-alpha.2", "@starci/gallery 0.1.35", "@starci/grammar 0.64.82", "@starci/hfs 6.18.11"], "hfs steps once, though its canon-pins moved too; the CLI ships the pins")
        const json = (path: string) => JSON.parse(readFileSync(join(root, path), "utf8")) as { version: string; dependencies?: Record<string, string> }
        assert.equal(json("packages/gallery/package.json").dependencies?.["@starci/grammar"], "0.64.82")
        assert.equal(json("cli/package.json").dependencies?.["@starci/hfs"], "6.18.9", "the CLI's npm pin waits for npm")
        const stack = (parse(readFileSync(join(root, "cli/data/pins.yaml"), "utf8")) as { pins: Record<string, { version: string; range?: string }> }).pins
        const canon = (parse(readFileSync(join(root, canonPins), "utf8")) as { pins: Record<string, { version: string; range?: string; source: string }> }).pins
        // The invariants of hfs's canon-pins spec: each @starci row names its folder's version, a range starts at it, pins.yaml carries the same rows.
        for (const [name, row] of Object.entries(canon)) {
            assert.equal(row.version, json(row.source).version, name)
            if (row.range !== undefined) assert.equal(row.range, `~${row.version}`, name)
            assert.deepEqual([stack[name]?.version, stack[name]?.range], [row.version, row.range], name)
        }
        assert.match(readFileSync(join(root, "packages/gallery/CHANGELOG.md"), "utf8"), /## 0\.1\.35\n\n- Pins raised in h-batch-1: @starci\/grammar 0\.64\.82\./u)
        assert.equal(git(root, "status", "--porcelain"), "", "everything is in the bump's commit")
        assert.equal(git(root, "rev-list", "--count", `${base}..HEAD`), "2")
    })
})
