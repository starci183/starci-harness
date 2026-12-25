// `starci app push`: the check runs first, the records it writes are committed as their own commit, and git push runs once (command/app/push.ts);
// the release's warm step (`warmReleaseCut`) runs the same round on dev's tip and lands the cache commit on dev under the dev lock.
import assert from "node:assert/strict"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { gitRejection, porcelainPath, pushesHead, UNWARMED_CODE, warmAndPush, warmReleaseCut, type PushPorts, type PushRun, type ReleaseWarmPorts } from "./push.js"

interface Script {
    /** What each check run prints and whether it leaves cache files dirty, in order. */
    readonly checks: readonly { readonly exitCode: number; readonly findings: readonly object[]; readonly writes?: boolean }[]
    readonly outside?: readonly string[]
    readonly pushExit?: number
    /** What each push prints, in order (the last repeats); the push exits `pushExit` unless it prints the unwarmed refusal. */
    readonly pushes?: readonly { readonly exitCode: number; readonly stdout: string }[]
    readonly commitExit?: number
}

const CACHE_LINE = "?? .starcistacks/cache/check/hfs/a.jsonl"

const harness = (script: Script): { ports: PushPorts; log: string[] } => {
    const log: string[] = []
    let cacheDirty = false
    let run = 0
    let head = 0
    let pushed = 0
    const ports: PushPorts = {
        git: (args): PushRun => {
            if (args[0] === "status") {
                const outside = args.includes("--") ? [] : (script.outside ?? []).map((file) => ` M ${file}`)
                return { exitCode: 0, stdout: [...outside, ...(cacheDirty ? [CACHE_LINE] : [])].join("\n") }
            }
            if (args[0] === "rev-parse") return { exitCode: 0, stdout: `sha${String(head)}\n` }
            if (args[0] === "add") {
                log.push("add")
                return { exitCode: 0, stdout: "" }
            }
            if (args[0] === "commit") {
                log.push(`commit ${args[2] ?? ""}`)
                if ((script.commitExit ?? 0) !== 0) return { exitCode: script.commitExit ?? 1, stdout: "hook said no" }
                cacheDirty = false
                head += 1
                return { exitCode: 0, stdout: "" }
            }
            return { exitCode: 0, stdout: "" }
        },
        check: (): PushRun => {
            const step = script.checks[Math.min(run, script.checks.length - 1)]
            run += 1
            log.push("check")
            if (step?.writes === true) cacheDirty = true
            return { exitCode: step?.exitCode ?? 0, stdout: JSON.stringify({ ok: step?.exitCode === 0, data: { output: { findings: step?.findings ?? [] } } }) }
        },
        push: (args): PushRun => {
            log.push(`push ${args.join(" ")}`)
            const scripted = script.pushes?.[Math.min(pushed, script.pushes.length - 1)]
            pushed += 1
            return scripted ?? { exitCode: script.pushExit ?? 0, stdout: "" }
        },
        say: () => undefined,
    }
    return { ports, log }
}

/** What a run that wrote records its commit lacks reports: info, the run stays green (hfs cache/freshness.mts). */
const UNWARMED = { code: "HFS_CHECK_CACHE_UNWARMED", level: "info", path: ".starcistacks/cache" }

void test("a cold cache: check writes it, one commit carries it, the proving check writes nothing, then one push", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [UNWARMED], writes: true }, { exitCode: 0, findings: [] }] })
    const outcome = warmAndPush(ports, ["origin", "dev"])
    assert.deepEqual(log, ["check", "add", "commit chore(cache): warm the check cache for sha0", "check", "push origin dev"])
    assert.equal(outcome.pushed, true)
    assert.equal(outcome.exitCode, 0)
    assert.equal(outcome.commits.length, 1)
})

void test("a warm cache pushes without a commit", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [] }] })
    const outcome = warmAndPush(ports, [])
    assert.deepEqual(log, ["check", "push "])
    assert.equal(outcome.commits.length, 0)
})

void test("a record the commit itself moves is settled by a second commit, never an amend, and a third run is the limit", () => {
    const twice = harness({ checks: [{ exitCode: 0, findings: [UNWARMED], writes: true }, { exitCode: 0, findings: [UNWARMED], writes: true }, { exitCode: 0, findings: [] }] })
    const settled = warmAndPush(twice.ports, [])
    assert.equal(settled.pushed, true)
    assert.equal(settled.commits.length, 2)
    assert.equal(twice.log.filter((line) => line.startsWith("commit")).length, 2)
    const never = harness({ checks: [{ exitCode: 0, findings: [UNWARMED], writes: true }] })
    const stuck = warmAndPush(never.ports, [])
    assert.equal(stuck.pushed, false)
    assert.equal(stuck.exitCode, 1)
    assert.equal(stuck.runs, 3)
    assert.equal(never.log.some((line) => line.startsWith("push")), false)
})

void test("a red check stops before any commit or push", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 1, findings: [UNWARMED, { code: "LINT_X", level: "error", path: "fe/a.ts" }], writes: true }] })
    const outcome = warmAndPush(ports, [])
    assert.equal(outcome.pushed, false)
    assert.equal(outcome.exitCode, 1)
    assert.match(outcome.refusal ?? "", /LINT_X fe\/a\.ts/u)
    assert.deepEqual(log, ["check"])
})

void test("a report-only finding does not block, and an unreadable report refuses", () => {
    const reported = harness({ checks: [{ exitCode: 0, findings: [{ code: "LINT_Y", level: "error", report: true }] }] })
    assert.equal(warmAndPush(reported.ports, []).pushed, true)
    const broken = harness({ checks: [{ exitCode: 1, findings: [] }] })
    assert.equal(warmAndPush(broken.ports, []).pushed, false)
})

void test("uncommitted work outside the cache is refused before any check", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [] }], outside: ["fe/src/a.ts"] })
    const outcome = warmAndPush(ports, [])
    assert.equal(outcome.exitCode, 2)
    assert.match(outcome.refusal ?? "", /HFS_PUSH_DIRTY_TREE/u)
    assert.deepEqual(log, [])
})

void test("a refused cache commit (its hook) and a refused push are reported, never forced", () => {
    const commit = harness({ checks: [{ exitCode: 0, findings: [UNWARMED], writes: true }], commitExit: 1 })
    const refused = warmAndPush(commit.ports, [])
    assert.equal(refused.pushed, false)
    assert.match(refused.refusal ?? "", /cache commit failed/u)
    const push = harness({ checks: [{ exitCode: 0, findings: [] }], pushExit: 1 })
    const rejected = warmAndPush(push.ports, [])
    assert.equal(rejected.pushed, false)
    assert.equal(rejected.exitCode, 1)
})

void test("porcelainPath keeps the leading dot when the port trimmed the first line's leading space", () => {
    assert.equal(porcelainPath("M .starcistacks/cache/x.jsonl"), ".starcistacks/cache/x.jsonl")
    assert.equal(porcelainPath(" M .starcistacks/cache/x.jsonl"), ".starcistacks/cache/x.jsonl")
    assert.equal(porcelainPath("?? .github/a.yml"), ".github/a.yml")
    assert.equal(porcelainPath("M  src/a.ts"), "src/a.ts")
    assert.equal(porcelainPath(""), "")
})

void test("a dirty first line that lost its leading space is reported with its full path", () => {
    const { ports } = harness({ checks: [{ exitCode: 0, findings: [] }] })
    const status = (stdout: string): PushPorts => ({ ...ports, git: (args) => (args[0] === "status" ? { exitCode: 0, stdout } : ports.git(args)) })
    assert.match(warmAndPush(status("M .github/a.yml"), []).refusal ?? "", /\(\.github\/a\.yml\)/)
})

const HOOK_REFUSAL = { exitCode: 1, stdout: `[ERROR] ${UNWARMED_CODE} x1: the pushed cache is not the one a run on this tree writes\nhusky - pre-push script failed (code 1)` }

void test("a landing on dev pushes once with no check of its own while the hook's fast level accepts", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [] }] })
    const outcome = warmAndPush(ports, ["origin", "HEAD:lane/x"], "dev", "lane/x")
    assert.deepEqual(log, ["push origin HEAD:lane/x"])
    assert.equal(outcome.pushed, true)
    assert.equal(outcome.runs, 0)
})

void test("a landing the hook refused as unwarmed falls into the warm round: check, commit the records, push again", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [UNWARMED], writes: true }, { exitCode: 0, findings: [] }], pushes: [HOOK_REFUSAL, { exitCode: 0, stdout: "" }] })
    const outcome = warmAndPush(ports, ["origin", "HEAD:lane/x"], "dev", "lane/x")
    assert.deepEqual(log, ["push origin HEAD:lane/x", "check", "add", "commit chore(cache): warm the check cache for sha0", "check", "push origin HEAD:lane/x"])
    assert.equal(outcome.pushed, true)
    assert.equal(outcome.commits.length, 1)
    assert.equal(outcome.runs, 2)
})

void test("a landing refused for any other reason is reported as it was, with no check and no second push", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [] }], pushes: [{ exitCode: 1, stdout: "[ERROR] DEPS_PIN_UNSERVED x1" }] })
    const outcome = warmAndPush(ports, ["origin", "HEAD:lane/x"], "dev", "lane/x")
    assert.deepEqual(log, ["push origin HEAD:lane/x"])
    assert.equal(outcome.pushed, false)
    assert.equal(outcome.exitCode, 1)
    assert.equal(outcome.output, "[ERROR] DEPS_PIN_UNSERVED x1", "a caller that reads the envelope has what the hook said")
})

void test("the landing's squash (a push of a sha, not HEAD) refused as unwarmed is refused with a reason, never committed onto the wrong commit", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [UNWARMED], writes: true }], pushes: [HOOK_REFUSAL] })
    const outcome = warmAndPush(ports, ["origin", "abc123:refs/heads/dev"], "dev", "lane/x")
    assert.deepEqual(log, ["push origin abc123:refs/heads/dev"])
    assert.equal(outcome.pushed, false)
    assert.match(outcome.refusal ?? "", /does not send the checked-out commit/u)
})

void test("a push sends HEAD when it names no refspec, HEAD, or the current branch", () => {
    assert.equal(pushesHead(["origin"], "lane/x"), true)
    assert.equal(pushesHead([], undefined), true)
    assert.equal(pushesHead(["origin", "HEAD:lane/x"], "lane/x"), true)
    assert.equal(pushesHead(["origin", "lane/x"], "lane/x"), true)
    assert.equal(pushesHead(["origin", "-u", "refs/heads/lane/x:lane/x"], "lane/x"), true)
    assert.equal(pushesHead(["origin", "abc123:refs/heads/dev"], "lane/x"), false)
    assert.equal(pushesHead(["origin", "HEAD:dev", "abc123:refs/heads/dev"], "lane/x"), false)
})

/**
 * The release's ports over the push harness: HEAD is `sha<n>` as the harness counts commits, dev's tip is `tips[i]` for the i-th fetch (the last repeats),
 * and the dev lock is logged as it is taken and let go.
 */
const releaseHarness = (script: Script, tips: readonly string[]): { ports: ReleaseWarmPorts; log: string[] } => {
    const { ports, log } = harness(script)
    let fetched = 0
    const git = (args: readonly string[]): PushRun => {
        if (args[0] === "fetch") {
            fetched += 1
            return { exitCode: 0, stdout: "" }
        }
        if (args[0] === "rev-parse" && args.includes("refs/remotes/origin/dev")) return { exitCode: 0, stdout: `${tips[Math.min(fetched, tips.length) - 1] ?? ""}\n` }
        return ports.git(args)
    }
    return {
        log,
        ports: {
            ...ports,
            git,
            underDevLock: async (work) => {
                log.push("lock")
                try {
                    return await Promise.resolve(work())
                } finally {
                    log.push("unlock")
                }
            },
        },
    }
}

const COLD = [{ exitCode: 0, findings: [UNWARMED], writes: true }, { exitCode: 0, findings: [] }] as const

void test("a release on dev's tip with a cold cache commits the records and lands them on dev under the dev lock before its rows", async () => {
    const { ports, log } = releaseHarness({ checks: COLD }, ["sha0"])
    const warm = await warmReleaseCut(ports)
    assert.deepEqual(log, ["check", "add", "commit chore(cache): warm the check cache for sha0", "check", "lock", "push origin HEAD:refs/heads/dev", "unlock"])
    assert.deepEqual(warm.landed, ["sha1"])
    assert.match(warm.line, /cut from sha1/u)
})

void test("a release on dev's tip with a warm cache commits nothing, pushes nothing and takes no lock", async () => {
    const { ports, log } = releaseHarness({ checks: [{ exitCode: 0, findings: [] }] }, ["sha0"])
    const warm = await warmReleaseCut(ports)
    assert.deepEqual(log, ["check"])
    assert.deepEqual(warm.landed, [])
})

void test("a release off dev's tip is not warmed: no check, no commit, no push", async () => {
    const { ports, log } = releaseHarness({ checks: COLD }, ["sha9"])
    const warm = await warmReleaseCut(ports)
    assert.deepEqual(log, [])
    assert.match(warm.line, /not dev's tip/u)
})

void test("dev moving while the cache warmed, a red check or work outside the cache refuses RELEASE_CACHE_WARM and pushes nothing", async () => {
    const moved = releaseHarness({ checks: COLD }, ["sha0", "sha7"])
    await assert.rejects(warmReleaseCut(moved.ports), (error: { code?: string; message?: string }) => error.code === "RELEASE_CACHE_WARM" && (error.message ?? "").includes("dev moved"))
    assert.deepEqual(moved.log.slice(-2), ["lock", "unlock"])
    const red = releaseHarness({ checks: [{ exitCode: 1, findings: [{ code: "LINT_X", level: "error", path: "fe/a.ts" }] }] }, ["sha0"])
    await assert.rejects(warmReleaseCut(red.ports), (error: { code?: string }) => error.code === "RELEASE_CACHE_WARM")
    assert.deepEqual(red.log, ["check"])
    const dirty = releaseHarness({ checks: COLD, outside: ["fe/src/a.ts"] }, ["sha0"])
    await assert.rejects(warmReleaseCut(dirty.ports), (error: { code?: string }) => error.code === "RELEASE_CACHE_WARM")
    assert.deepEqual(dirty.log, [])
    for (const run of [moved, red, dirty]) assert.equal(run.log.some((line) => line.startsWith("push")), false)
})

const REJECTED = [
    "To remote.git",
    " ! [rejected]        HEAD -> lane/x (non-fast-forward)",
    "error: failed to push some refs to 'remote.git'",
    "hint: Updates were rejected because the tip of your current branch is behind",
].join("\n")

void test("gitRejection reads git's own rejection, and only that", () => {
    assert.match(gitRejection(REJECTED) ?? "", /non-fast-forward/u)
    assert.match(gitRejection(REJECTED) ?? "", /nothing was warmed or pushed/u)
    assert.equal(gitRejection("error: failed to push some refs\nHFS_CHECK_CACHE_UNWARMED: the hook said no"), undefined, "a hook refusal is no git rejection")
    assert.equal(gitRejection(""), undefined)
})

void test("a push git rejects is surfaced as git said it: no warm round, no check", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [] }], pushes: [{ exitCode: 1, stdout: REJECTED }] })
    const outcome = warmAndPush(ports, ["origin", "HEAD:lane/x"], "dev", "lane/x")
    assert.equal(outcome.pushed, false)
    assert.equal(outcome.exitCode, 1)
    assert.match(outcome.refusal ?? "", /non-fast-forward/u)
    assert.deepEqual(log, ["push origin HEAD:lane/x"], "one push, no check, no cache commit")
})

void test("a rejection text that also names the unwarmed code is still a rejection, never a warm round", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [] }], pushes: [{ exitCode: 1, stdout: `${REJECTED}\n${UNWARMED_CODE}` }] })
    const outcome = warmAndPush(ports, ["origin", "HEAD:lane/x"], "dev", "lane/x")
    assert.equal(outcome.pushed, false)
    assert.deepEqual(log, ["push origin HEAD:lane/x"])
})

void test("a full-level push git rejects after the warm round says so", () => {
    const { ports } = harness({ checks: [{ exitCode: 0, findings: [] }], pushes: [{ exitCode: 1, stdout: REJECTED }] })
    const outcome = warmAndPush(ports, ["origin", "feature"], "full", "feature")
    assert.equal(outcome.pushed, false)
    assert.match(outcome.refusal ?? "", /non-fast-forward/u)
})

void test("a lane push whose remote head is no ancestor of the commit is refused before any check or push", () => {
    const { ports, log } = harness({ checks: [{ exitCode: 0, findings: [] }] })
    const git = ports.git
    const asked: string[] = []
    const diverged: PushPorts = {
        ...ports,
        git: (args) => {
            asked.push(args.join(" "))
            if (args[0] === "ls-remote") return { exitCode: 0, stdout: `${"a".repeat(40)}\trefs/heads/lane/x\n` }
            if (args[0] === "cat-file") return { exitCode: 0, stdout: "" }
            if (args[0] === "merge-base") return { exitCode: 1, stdout: "" }
            return git(args)
        },
    }
    assert.throws(() => warmAndPush(diverged, ["origin", "HEAD:lane/x"], "dev", "lane/x"), (error: unknown) => error instanceof Refusal && error.code === "LANE_PUSH_NOT_FAST_FORWARD" && error.message.includes('git merge -s ours origin/lane/x'))
    assert.deepEqual(log, [], "no check, no push")
    assert.ok(asked.some((line) => line.startsWith("merge-base --is-ancestor")))
    // A push of dev is no lane push: the ancestry is never read.
    asked.length = 0
    warmAndPush(diverged, ["origin", "HEAD:dev"], "dev", "dev")
    assert.equal(asked.some((line) => line.startsWith("ls-remote")), false)
})
