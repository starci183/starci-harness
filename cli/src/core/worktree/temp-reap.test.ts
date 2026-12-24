import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { UsageError } from "../../shared/errors.js"
import {
    TEMP_SCRATCH_PREFIXES,
    isTempScratchName,
    parseTempMinutes,
    reapTemp,
    tempReapLines,
    unlinkSafeTree,
} from "./temp-reap.js"

const linkDir = (target: string, linkPath: string): void => {
    symlinkSync(target, linkPath, process.platform === "win32" ? "junction" : "dir")
}

void test("isTempScratchName matches all known prefixes case-insensitively and rejects unrelated names", () => {
    for (const prefix of TEMP_SCRATCH_PREFIXES) {
        assert.equal(isTempScratchName(`${prefix}abc123`), true, prefix)
        assert.equal(isTempScratchName(`${prefix.toUpperCase()}XYZ`), true, prefix)
    }
    for (const unrelated of ["my-project", "vscode-typescript", "npm-cache", "starci", "hfs"]) {
        assert.equal(isTempScratchName(unrelated), false, unrelated)
    }
})

void test("parseTempMinutes validates whole non-negative minutes", () => {
    assert.equal(parseTempMinutes(undefined), 60)
    assert.equal(parseTempMinutes("0"), 0)
    assert.equal(parseTempMinutes("120"), 120)
    for (const bad of ["-1", "abc", "1.5", ""]) {
        assert.throws(() => parseTempMinutes(bad), UsageError)
    }
})

void test("unlinkSafeTree deletes a scratch tree containing a symlink/junction while leaving the target completely untouched", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-unlink-safe-"))
    try {
        const externalTarget = join(root, "external-target")
        mkdirSync(join(externalTarget, "nested"), { recursive: true })
        const sentinel = join(externalTarget, "sentinel.txt")
        const nestedKeep = join(externalTarget, "nested", "keep.txt")
        writeFileSync(sentinel, "do-not-delete")
        writeFileSync(nestedKeep, "still-here")

        const scratch = join(root, "starci-scratch-tree")
        mkdirSync(join(scratch, "real-sub"), { recursive: true })
        writeFileSync(join(scratch, "real-sub", "temp.txt"), "delete-me")
        linkDir(externalTarget, join(scratch, "linked_modules"))

        unlinkSafeTree(scratch)

        assert.equal(existsSync(scratch), false, "scratch directory must be removed")
        assert.equal(existsSync(externalTarget), true, "junction target directory must survive")
        assert.equal(readFileSync(sentinel, "utf8"), "do-not-delete")
        assert.equal(readFileSync(nestedKeep, "utf8"), "still-here")

        // Also verify when the top-level target itself is a symlink/junction.
        const topLink = join(root, "starci-top-link")
        linkDir(externalTarget, topLink)
        unlinkSafeTree(topLink)
        assert.equal(existsSync(topLink), false, "top-level link must be removed")
        assert.equal(readFileSync(sentinel, "utf8"), "do-not-delete")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("reapTemp respects dry-run, age threshold, active _runs/*.json cwds, and CONTRIB-16 junction safety", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-temp-reap-"))
    try {
        const fakeTemp = join(root, "temp")
        const lanesRoot = join(root, "slots")
        const protectedTarget = join(root, "protected-target")
        mkdirSync(fakeTemp, { recursive: true })
        mkdirSync(join(lanesRoot, "_runs"), { recursive: true })
        mkdirSync(protectedTarget, { recursive: true })
        writeFileSync(join(protectedTarget, "precious.txt"), "intact")

        // 1. Stale scratch dir containing a junction to protectedTarget.
        const staleDir = join(fakeTemp, "starci-stale-1")
        mkdirSync(staleDir)
        writeFileSync(join(staleDir, "log.txt"), "old")
        linkDir(protectedTarget, join(staleDir, "node_modules"))

        // 2. Stale scratch file.
        const staleFile = join(fakeTemp, "ctxprobe-old.tmp")
        writeFileSync(staleFile, "probe")

        // 3. Active run directory recorded in <lanesRoot>/_runs/99999.json (nested cwd).
        const activeDir = join(fakeTemp, "hfs-active-1")
        const activeSub = join(activeDir, "app")
        mkdirSync(activeSub, { recursive: true })
        writeFileSync(
            join(lanesRoot, "_runs", "99999.json"),
            JSON.stringify({
                pid: 99999,
                startMs: Date.now(),
                label: "test-run",
                cwd: activeSub,
                at: new Date().toISOString(),
                launchers: [],
                children: [],
            }),
        )

        // 4. Recently modified starci-chart- entry (mtime pushed to future simulated nowMs - 5 min).
        const futureNowMs = Date.now() + 180 * 60_000
        const recentChart = join(fakeTemp, "starci-chart-recent")
        mkdirSync(recentChart)
        const recentDate = new Date(futureNowMs - 5 * 60_000)
        utimesSync(recentChart, recentDate, recentDate)

        // 5. Unrelated entry (must never be touched).
        const unrelated = join(fakeTemp, "unrelated-user-dir")
        mkdirSync(unrelated)

        // Dry-run: reports candidates without deleting anything.
        const dry = reapTemp({
            tempDir: fakeTemp,
            ageMinutes: 60,
            lanesRoot,
            nowMs: futureNowMs,
            execute: false,
        })
        assert.deepEqual(
            dry.candidates.map((candidate) => candidate.name),
            ["ctxprobe-old.tmp", "starci-stale-1"],
        )
        assert.deepEqual(dry.removed, [])
        assert.equal(dry.skippedActive, 1)
        assert.equal(dry.skippedLocked, 0)
        assert.equal(existsSync(staleDir), true)
        assert.equal(existsSync(staleFile), true)
        assert.match(tempReapLines(dry, false).join("\n"), /would remove starci-stale-1/)

        // Execute: deletes stale candidates safely, leaves active/recent/unrelated/junction-target untouched.
        const exec = reapTemp({
            tempDir: fakeTemp,
            ageMinutes: 60,
            lanesRoot,
            nowMs: futureNowMs,
            execute: true,
        })
        assert.deepEqual(exec.removed, [staleFile, staleDir])
        assert.equal(exec.skippedActive, 1)
        assert.equal(exec.skippedLocked, 0)
        assert.equal(existsSync(staleDir), false)
        assert.equal(existsSync(staleFile), false)
        assert.equal(existsSync(activeDir), true, "active run scratch dir must survive")
        assert.equal(existsSync(recentChart), true, "recent starci-chart- entry must survive")
        assert.equal(existsSync(unrelated), true, "unrelated dir must survive")
        assert.equal(readFileSync(join(protectedTarget, "precious.txt"), "utf8"), "intact")
        assert.match(tempReapLines(exec, true).join("\n"), /REMOVED starci-stale-1/)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
