// `starci check [--release]` is the harness's own check. `starci check` is also the group of `check secrets`, `check loosening`...: the group's options stay its own, a subcommand's stay the subcommand's.
// Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { checkVerb } from "../../core/release/gate.js"

const MAIN = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "main.js")

void test("--release is the full level: with another --level it is a usage refusal", async () => {
    await assert.rejects(
        checkVerb.run({ cwd: tmpdir(), tree: "runtime", treeRoot: tmpdir(), verbs: [], json: true, progress: () => undefined } as never, { release: true, level: "dev", base: undefined, verdict: undefined, fresh: false }),
        /--release is the full level/,
    )
})

void test("the command line routes starci check and its subcommands, each to its own flags", () => {
    const outside = mkdtempSync(join(tmpdir(), "starci-check-verb-"))
    try {
        const run = (args: readonly string[]) => spawnSync(process.execPath, [MAIN, "--json", ...args], { cwd: outside, encoding: "utf8" })
        const both = run(["check", "--release", "--level", "dev"])
        assert.match(both.stdout, /--release is the full level/, both.stdout + both.stderr)
        // A subcommand's --base is its own: the check group never takes it, so the subcommand parses (and does not report an unknown option).
        const lint = run(["check", "secrets", "--base", "HEAD"])
        assert.doesNotMatch(lint.stdout + lint.stderr, /--release is the full level|unknown option/)
    } finally {
        rmSync(outside, { recursive: true, force: true })
    }
})
