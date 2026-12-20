// The `release` notices of the owner's channel (core/integration/release-notices.ts): a failed run of an automatic release workflow is told once, by its run id, as
// a failure to fix and never a question; GitHub is asked at most once every releasePollMinutes per repository and workflow.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { botWithToken, channelCounts, loadTelegram, readChannel, storeChat, withChannelStore } from "./telegram.js"
import { bridgeCycle } from "./telegram-bridge.js"
import { hostReleaseFailures, hostReleaseNoticesOf, polledFailedRuns, releaseNoticesOf } from "./release-notices.js"
import type { FailedRun } from "./release-notices.js"

const run = (id: number, createdAt: string): FailedRun => ({ databaseId: id, displayTitle: `promote ${"b".repeat(40)}`, workflowName: "promote", headSha: "b".repeat(40), headBranch: "dev", createdAt, url: `https://github.com/o/r/actions/runs/${String(id)}` })

void test("a failed release run since the channel was connected is one notice keyed by its run, a failure to fix, oldest first", () => {
    const notices = releaseNoticesOf({ key: "harness", name: ".claude" }, [run(2, "2026-12-20T10:00:00Z"), run(1, "2026-12-20T09:00:00Z"), run(0, "2026-12-19T00:00:00Z")], "2026-12-20T00:00:00Z")
    assert.deepEqual(notices.map((notice) => notice.key), ["release:harness:1", "release:harness:2"])
    assert.match(notices[0]?.text ?? "", /A failure to fix, not a question/u)
    assert.match(notices[0]?.text ?? "", /actions\/runs\/1$/u)
})

void test("GitHub is asked once per repository and workflow within releasePollMinutes, then again", async () => {
    const asks: string[] = []
    const list = (repo: string, workflow: string): Promise<FailedRun[]> => {
        asks.push(`${repo} ${workflow}`)
        return Promise.resolve([run(asks.length, "2026-12-20T10:00:00Z")])
    }
    const at = Date.parse("2026-12-20T10:00:00Z")
    await polledFailedRuns("/poll", ["promote.yml", "publish.yml"], 5, list, at)
    await polledFailedRuns("/poll", ["promote.yml", "publish.yml"], 5, list, at + 60_000)
    assert.equal(asks.length, 2, "the second sweep within five minutes asks nothing")
    await polledFailedRuns("/poll", ["promote.yml", "publish.yml"], 5, list, at + 6 * 60_000)
    assert.equal(asks.length, 4)
})

void test("ops/telegram.yaml sends release notices and names the harness's release workflows", () => {
    const config = loadTelegram(join(fileURLToPath(new URL("../../../../", import.meta.url)), "ops"))
    assert.deepEqual(config.notices, ["release"])
    assert.deepEqual(config.releaseWorkflows, ["promote.yml", "publish.yml"])
})

void test("an app's failed automatic release recorded on this machine is one notice per tag and commit of that repository, a failure to fix", (t) => {
    const lanes = mkdtempSync(join(tmpdir(), "starci-release-notices-"))
    t.after(() => { rmSync(lanes, { recursive: true, force: true }); })
    const folder = join(lanes, "_land-status", "_release")
    mkdirSync(folder, { recursive: true })
    const repo = join(lanes, "nivoos")
    writeFileSync(join(folder, "nivoos-b.json"), JSON.stringify({ schema: "starci/app-release-failure", repo, sha: "b".repeat(40), tag: "v0.0.44", step: "starci app check --release --execute", reason: "HFS_GATE_RED lint", at: "2026-12-20T10:00:00Z" }))
    writeFileSync(join(folder, "broken.json"), "{")
    const failures = hostReleaseFailures(lanes)
    assert.equal(failures.length, 1)
    assert.deepEqual(hostReleaseFailures(undefined), [])
    const notices = hostReleaseNoticesOf({ key: "nivoos", name: "nivoos" }, repo, failures, "2026-12-20T00:00:00Z")
    assert.deepEqual(notices.map((notice) => notice.key), ["release:nivoos:v0.0.44:bbbbbbbbbbbb"])
    assert.match(notices[0]?.text ?? "", /A failure to fix, not a question/u)
    assert.deepEqual(hostReleaseNoticesOf({ key: "other", name: "other" }, join(lanes, "other"), failures, "2026-12-20T00:00:00Z"), [], "another repository's failure is not its notice")
})

void test("an idle release bridge keeps the connected chat without reading any Telegram messages", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "starci-release-bridge-"))
    const prior = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (prior === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = prior
        rmSync(dir, { recursive: true, force: true })
    })
    const config = loadTelegram(join(fileURLToPath(new URL("../../../../", import.meta.url)), "ops"))
    const bot = botWithToken(config, "unused", () => { throw new Error("unexpected Telegram request") })
    storeChat("101", "owner", 42)
    assert.deepEqual(await bridgeCycle(bot), { sweep: { sent: [], failed: [], deferred: 0 } })
    assert.equal(withChannelStore(readChannel).offset, 42)
    assert.equal(withChannelStore(readChannel).chatId, "101")
    assert.deepEqual(withChannelStore(channelCounts), { notices: {} })
})
