import { loadPolicy, refusalRules } from "../config/policy.js"
import { judgePush } from "../deps/push-gate.js"
import { assertMayPushBranch } from "../pkg/edit.js"
import { exceptSecrets } from "../check/secrets-scan.js"
import { Refusal } from "../../shared/errors.js"
import { captureGit, currentBranch, git, nulPaths, isAncestor, refExists, repositoryRoot, resolveSha, trackedChanges } from "../../shared/git.js"
import { isSealedPath, scanDiff } from "../../shared/secrets.js"
import type { SecretFinding } from "../../shared/secrets.js"
import { defineVerb } from "../../shared/verb.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { judgeHarnessPush } from "./push-gate.js"
import { BACK_MERGE_STEP } from "./back-merge-step.js"

interface PushData {
    readonly remote: string
    readonly branch: string
    readonly head: string
    readonly previous: string | null
    readonly commits: number
    readonly pushed: boolean
    readonly dryRun: boolean
}

/** Git's empty tree: the base of a first push, so the whole tree is scanned. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"

const lineSuffix = (line: number | null): string => (line === null ? "" : `:${String(line)}`)

const describeFindings = (findings: readonly SecretFinding[]): string =>
    findings.map((finding) => `${finding.file}${lineSuffix(finding.line)} (${finding.pattern})`).join("; ")

/** Refuses a pushed range that adds secret material, judged on its diff and on the sealed files as they stand at head. */
const assertNoSecretsAdded = async (root: string, head: string, previous: string | null): Promise<void> => {
    const range = previous === null ? [EMPTY_TREE, head] : [`${previous}..${head}`]
    const files = nulPaths(await git(root, ["diff", "--name-only", "-z", "--diff-filter=AMR", ...range]))
    const diff = await git(root, ["diff", "-U0", "--no-color", "--diff-filter=AMR", ...range])
    const encrypted = new Map<string, string>()
    const shownFiles = await Promise.all(
        files
            .filter((name) => isSealedPath(name))
            .map(async (file) => ({ file, shown: await captureGit(["show", `${head}:${file}`], root) })),
    )
    for (const { file, shown } of shownFiles) if (shown.exitCode === 0) encrypted.set(file, shown.stdout)
    const policy = loadPolicy(root)
    const { findings } = exceptSecrets(root, scanDiff(diff, files, (file) => encrypted.get(file), refusalRules(policy)), policy)
    if (findings.length > 0) throw new Refusal("PUSH_SECRET_FOUND", `the pushed range adds secret material: ${describeFindings(findings)}`)
}

/**
 * The light gate of a push of `branch` and the push itself (CONTRIB-18), shared by `release push` and `release promote`: the tree is clean and its
 * HEAD is what is pushed (so the tree judged is the commit pushed), the deps push gate, a fast-forward of `<remote>/<branch>`, no secret in the pushed
 * range, and in the harness repository the publish plan CI would judge (RELEASE_VERSION_NOT_BUMPED, RELEASE_DEPENDENCY_SKEW, RELEASE_PIN_UNPUBLISHED, ...)
 * and the contexts anchors; then `git push <remote> HEAD:refs/heads/<branch>`, never forced, unless `dryRun`.
 */
export const pushJudged = async (root: string, remote: string, branch: string, dryRun: boolean): Promise<{ readonly data: PushData; readonly message: string }> => {
    const dirty = await trackedChanges(root)
    if (dirty.length > 0) throw new Refusal("PUSH_DIRTY_TREE", `commit or drop the tracked changes first: ${dirty.slice(0, 5).join(", ")}`)
    await judgePush(root)
    await captureGit(["fetch", "--quiet", remote, branch], root)
    const remoteRef = `${remote}/${branch}`
    const head = await resolveSha(root, "HEAD")
    const remoteKnown = await refExists(root, remoteRef)
    const previous = remoteKnown ? await resolveSha(root, remoteRef) : null
    if (previous === head) {
        return { data: { remote, branch, head, previous, commits: 0, pushed: false, dryRun }, message: `${remoteRef} already at ${head.slice(0, 9)}; nothing to push` }
    }
    if (previous !== null && !(await isAncestor(root, previous, head))) throw new Refusal("PUSH_NOT_FAST_FORWARD", `${remoteRef} has commits this branch lacks; merge or rebase onto it first`)
    const base = previous ?? EMPTY_TREE
    await assertNoSecretsAdded(root, head, previous)
    const judged = isHarnessCheckout(root) ? await judgeHarnessPush(root, head, previous) : undefined
    const commits = previous === null ? Number(await git(root, ["rev-list", "--count", head])) : Number(await git(root, ["rev-list", "--count", `${base}..${head}`]))
    if (!dryRun) await git(root, ["push", remote, `HEAD:refs/heads/${branch}`])
    const data: PushData = { remote, branch, head, previous, commits, pushed: !dryRun, dryRun }
    const judgedSuffix = judged === undefined ? "" : `
${judged}${branch === "main" ? `\n${BACK_MERGE_STEP}` : ""}`
    return { data, message: `${dryRun ? "would push" : "pushed"} ${String(commits)} commit(s) to ${remoteRef} (${head.slice(0, 9)})${dryRun ? " (dry run; add --execute)" : ""}; CI is the critic: starci check ci --sha ${head}${judgedSuffix}` }
}

/** `starci release push`: the light gate before main is pushed (CONTRIB-18): on the branch, clean, fast-forward, no secret; then git push with hooks. */
export const releasePushVerb = defineVerb({
    path: ["release", "push"],
    summary: "push main right after a green scoped check (dry until --execute): refuses a dirty tree, a non fast-forward or a secret in the pushed range",
    effect: "remote",
    roles: ["owner", "release", "coordinator", "lead", "debug"],
    schema: "starci/release-push",
    flags: {
        remote: { kind: "string", summary: "the remote to push to (default origin)" },
        branch: { kind: "string", summary: "the branch to push (default main)" },
        execute: { kind: "boolean", summary: "push for real (default: a dry run that runs every judgement and pushes nothing)" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        const remote = flags.remote ?? "origin"
        const branch = flags.branch ?? "main"
        assertMayPushBranch(branch)
        assertMayPushBranch(await currentBranch(root))
        if ((await currentBranch(root)) !== branch) throw new Refusal("PUSH_NOT_ON_BRANCH", `check out ${branch} first; only ${branch} is pushed`)
        return pushJudged(root, remote, branch, !flags.execute)
    },
})
