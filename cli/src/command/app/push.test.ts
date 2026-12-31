// `starci app push`: a clean tree, a checkout whose hooks run, then git push once; the pre-push hook judges (command/app/push.ts).
import assert from "node:assert/strict"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { gitRejection, porcelainPath, pushOnce, type PushPorts, type PushRun } from "./push.js"

const harness = (script: { readonly status?: string; readonly push?: PushRun; readonly hooks?: Refusal } = {}): { ports: PushPorts; log: string[] } => {
    const log: string[] = []
    const ports: PushPorts = {
        git: (args) => ({ exitCode: 0, stdout: args[0] === "status" ? (script.status ?? "") : "" }),
        hooks: () => {
            log.push("hooks")
            return script.hooks === undefined ? Promise.resolve() : Promise.reject(script.hooks)
        },
        push: (args) => {
            log.push(`push ${args.join(" ")}`)
            return script.push ?? { exitCode: 0, stdout: "" }
        },
        say: () => undefined,
    }
    return { ports, log }
}

void test("HEAD, a branch or a landing's squash is pushed once, with no run of its own: the hook judges it", async () => {
    for (const args of [[], ["origin", "HEAD:lane/x"], ["origin", "HEAD:dev"], ["origin", "abc123:refs/heads/dev"]]) {
        const { ports, log } = harness()
        assert.deepEqual(await pushOnce(ports, args, "lane/x"), { pushed: true, exitCode: 0 })
        assert.deepEqual(log, ["hooks", `push ${args.join(" ")}`])
    }
})

void test("uncommitted work is refused before the push, with the full path of a first line that lost its leading space", async () => {
    const { ports, log } = harness({ status: "M .github/a.yml" })
    const outcome = await pushOnce(ports, [])
    assert.equal(outcome.exitCode, 2)
    assert.match(outcome.refusal ?? "", /^HFS_PUSH_DIRTY_TREE: .*\(\.github\/a\.yml\)/u)
    assert.deepEqual(log, [])
})

void test("a checkout whose hooks git would skip pushes nothing: nobody would judge it", async () => {
    const { ports, log } = harness({ hooks: new Refusal("WORKTREE_HOOKS_MISSING", "no hooks") })
    await assert.rejects(pushOnce(ports, []), { code: "WORKTREE_HOOKS_MISSING" })
    assert.deepEqual(log, ["hooks"])
})

void test("porcelainPath keeps the leading dot when the port trimmed the first line's leading space", () => {
    assert.equal(porcelainPath("M .starcistacks/x.yaml"), ".starcistacks/x.yaml")
    assert.equal(porcelainPath(" M .starcistacks/x.yaml"), ".starcistacks/x.yaml")
    assert.equal(porcelainPath("?? .github/a.yml"), ".github/a.yml")
    assert.equal(porcelainPath("M  src/a.ts"), "src/a.ts")
    assert.equal(porcelainPath(""), "")
})

const REJECTED = [
    "To remote.git",
    " ! [rejected]        HEAD -> lane/x (non-fast-forward)",
    "error: failed to push some refs to 'remote.git'",
    "hint: Updates were rejected because the tip of your current branch is behind",
].join("\n")
const HOOK_REFUSAL = "[ERROR] LINT_X fe/a.ts\nhusky - pre-push script failed (code 1)\nerror: failed to push some refs"

void test("gitRejection reads git's own rejection, and only that", () => {
    assert.match(gitRejection(REJECTED) ?? "", /nothing was pushed: .*non-fast-forward/u)
    assert.equal(gitRejection(HOOK_REFUSAL), undefined, "a hook refusal is no git rejection")
    assert.equal(gitRejection(""), undefined)
})

void test("a push the hook or git refused is tried once and carries what they printed", async () => {
    const hooked = harness({ push: { exitCode: 1, stdout: HOOK_REFUSAL } })
    assert.deepEqual(await pushOnce(hooked.ports, ["origin", "HEAD:lane/x"], "lane/x"), { pushed: false, exitCode: 1, output: HOOK_REFUSAL })
    const rejected = harness({ push: { exitCode: 1, stdout: REJECTED } })
    assert.match((await pushOnce(rejected.ports, ["origin", "HEAD:lane/x"], "lane/x")).refusal ?? "", /non-fast-forward/u)
    for (const { log } of [hooked, rejected]) assert.deepEqual(log, ["hooks", "push origin HEAD:lane/x"])
})

void test("a lane push whose remote head is no ancestor of the commit is refused before the push", async () => {
    const { ports, log } = harness()
    const asked: string[] = []
    const diverged: PushPorts = {
        ...ports,
        git: (args) => {
            asked.push(args.join(" "))
            if (args[0] === "rev-parse") return { exitCode: 0, stdout: "sha0\n" }
            if (args[0] === "ls-remote") return { exitCode: 0, stdout: `${"a".repeat(40)}\trefs/heads/lane/x\n` }
            if (args[0] === "merge-base") return { exitCode: 1, stdout: "" }
            return ports.git(args)
        },
    }
    await assert.rejects(pushOnce(diverged, ["origin", "HEAD:lane/x"], "lane/x"), (error: unknown) => error instanceof Refusal && error.code === "LANE_PUSH_NOT_FAST_FORWARD" && error.message.includes("git merge -s ours origin/lane/x"))
    assert.deepEqual(log, [], "no push")
    assert.ok(asked.some((line) => line.startsWith("merge-base --is-ancestor")))
    // A push of dev is no lane push: the ancestry is never read.
    asked.length = 0
    await pushOnce(diverged, ["origin", "HEAD:dev"], "dev")
    assert.equal(asked.some((line) => line.startsWith("ls-remote")), false)
})
