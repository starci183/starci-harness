// `starci check [--release]` is the harness's own check. `starci check` is also the group of `check secrets`, `check loosening`...: the group's options stay its own, a subcommand's stay the subcommand's.
// Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { checkVerb } from "./check.js"
import { captureGitSync } from "../../shared/git.js"

const MAIN = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "main.js")

void test("starci check has one level: --base and --level are refused with a line that says what to run, --release only changes which records are trusted", () => {
    assert.deepEqual(Object.keys(checkVerb.flags), ["release", "ci-run", "verdict", "fresh", "base", "level"])
    for (const flag of ["base", "level"]) {
        const line = checkVerb.demands?.({ [flag]: "dev" }) ?? ""
        assert.match(line, new RegExp(`^--${flag} is gone: starci check has one level`, "u"))
        assert.match(line, /Run `starci check`/u)
    }
    assert.equal(checkVerb.demands?.({ release: true }), undefined)
})

void test("--ci-run belongs to a release check that believes records: without --release, and with --fresh, it is refused", () => {
    assert.equal(checkVerb.demands?.({ "ci-run": "7", release: true, fresh: false }), undefined)
    for (const given of [{ "ci-run": "7" }, { "ci-run": "7", release: false }, { "ci-run": "7", release: true, fresh: true }]) assert.match(checkVerb.demands?.(given) ?? "", /^--ci-run /u)
})

void test("the command line routes starci check and its subcommands, each to its own flags", () => {
    const outside = mkdtempSync(join(tmpdir(), "starci-check-verb-"))
    try {
        // A repository that is no harness: only the check itself refuses it for that.
        assert.equal(captureGitSync(["init", "-q"], outside).exitCode, 0)
        const run = (args: readonly string[]) => spawnSync(process.execPath, [MAIN, "--json", ...args], { cwd: outside, encoding: "utf8" })
        const own = run(["check", "--release"])
        assert.match(own.stdout, /RELEASE_GATE_NOT_HARNESS/, own.stdout + own.stderr)
        // A subcommand's --base is its own: the check group never takes it, so the subcommand parses (and does not report an unknown option).
        const lint = run(["check", "secrets", "--base", "HEAD"])
        assert.doesNotMatch(lint.stdout + lint.stderr, /RELEASE_GATE_NOT_HARNESS|unknown option/)
    } finally {
        rmSync(outside, { recursive: true, force: true })
    }
})
