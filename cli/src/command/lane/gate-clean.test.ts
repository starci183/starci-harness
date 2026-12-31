import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { assertCleanAfterGate } from "./gate-clean.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

const git = (root: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim()

/** A repository with one commit and a local identity: a CI runner has no global one. */
const repository = (): string => {
    const root = mkdtempSync(join(tmpdir(), "gate-clean-"))
    git(root, "init", "-q")
    git(root, "config", "user.name", "t")
    git(root, "config", "user.email", "t@example.test")
    put(root, "notes.md", "init\n")
    put(root, ".gitignore", "ignored/\n")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "init")
    return root
}

void test("the last step of a gate: a clean tree passes, a tracked change or an untracked file is refused LANE_GATE_DIRTY_AFTER, an ignored file is not", async () => {
    const root = repository()
    try {
        await assertCleanAfterGate(root)
        put(root, "ignored/scratch.txt", "x\n")
        await assertCleanAfterGate(root)
        put(root, "notes.md", "changed\n")
        await assert.rejects(assertCleanAfterGate(root), (error: unknown) => error instanceof Refusal && error.code === "LANE_GATE_DIRTY_AFTER" && error.message.includes("notes.md"))
        git(root, "commit", "-q", "-am", "notes")
        await assertCleanAfterGate(root)
        put(root, "stray.txt", "left by a gate\n")
        await assert.rejects(assertCleanAfterGate(root), (error: unknown) => error instanceof Refusal && error.code === "LANE_GATE_DIRTY_AFTER" && error.message.includes("stray.txt"))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
