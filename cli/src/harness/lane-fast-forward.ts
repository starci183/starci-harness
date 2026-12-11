import { Refusal } from "../shared/errors.js"

/** The refusal code of a lane push that git would reject as non-fast-forward (contexts/authority/lanes.md "Gate and land"). */
export const LANE_PUSH_NOT_FAST_FORWARD = "LANE_PUSH_NOT_FAST_FORWARD"

/** A git command as the check sees it: exit code and the text it printed. A spec drives it without a repository. */
export type LaneGit = (args: readonly string[]) => { readonly exitCode: number; readonly stdout: string }

/** One lane branch a push updates: the remote, the branch (`lane/<lane>`) and the commit pushed to it. */
export interface LanePush {
    readonly remote: string
    readonly branch: string
    readonly source: string
}

/**
 * The lane branches `git push <args>` updates, read the way git reads the command line: the first operand is the remote (origin when absent), each
 * `src:dst` names `dst`, a bare `src` itself, and no refspec at all the current branch. A source of `HEAD` or empty is `HEAD`.
 */
export const lanePushesOf = (args: readonly string[], current: string | undefined): LanePush[] => {
    const operands = args.filter((arg) => !arg.startsWith("-"))
    const remote = operands[0] ?? "origin"
    const specs = operands.slice(1)
    const pushes = (specs.length === 0 ? (current === undefined ? [] : ["HEAD"]) : specs).flatMap((spec): LanePush[] => {
        const bare = spec.replace(/^\+/u, "")
        const colon = bare.indexOf(":")
        const source = colon === -1 ? bare : bare.slice(0, colon)
        const destination = colon === -1 ? (bare === "HEAD" ? current : bare) : bare.slice(colon + 1)
        const branch = (destination === "HEAD" || destination === "" ? current : destination)?.replace(/^refs\/heads\//u, "")
        return branch !== undefined && branch.startsWith("lane/") ? [{ remote, branch, source: source === "" ? "HEAD" : source }] : []
    })
    return pushes
}

/** The refusal text: what git would do, how to fix it, and never a force. English first, Vietnamese after. */
const messageOf = (push: LanePush, remoteSha: string, sourceSha: string): string => {
    const lane = push.branch.replace(/^lane\//u, "")
    return [
        `${push.remote}/${push.branch} (${remoteSha.slice(0, 10)}) is not an ancestor of ${push.source} (${sourceSha.slice(0, 10)}), so git would reject this push as non-fast-forward; nothing was checked or pushed.`,
        `Nhánh ${push.remote}/${push.branch} (${remoteSha.slice(0, 10)}) không nằm trong lịch sử của ${push.source} (${sourceSha.slice(0, 10)}) nên git sẽ từ chối lần đẩy này (non-fast-forward); chưa chạy kiểm tra và chưa đẩy gì.`,
        `Fix: keep your tree and join the histories with \`git merge -s ours ${push.remote}/${push.branch}\` (then commit if git asks, and run the gate again), or continue under a new lane name (a new worktree on lane/${lane}-2). Never force-push.`,
        `Cách sửa: giữ nguyên cây của bạn và nối lịch sử bằng \`git merge -s ours ${push.remote}/${push.branch}\` (commit nếu git yêu cầu, rồi chạy lại cổng), hoặc làm tiếp dưới tên lane mới (worktree mới trên lane/${lane}-2). Không bao giờ force-push.`,
    ].join(" ")
}

/**
 * The refusal text when the remote lane branch of `push` exists and is not an ancestor of the commit pushed to it, else undefined. A remote with no such
 * branch, a remote that cannot be read and a commit that cannot be fetched are no verdict (git judges the push itself). A lane push git rejects as
 * non-fast-forward reaches the pre-push hook with no refs, so the gate would otherwise spend a full check on it before git says no.
 */
export const nonFastForward = (git: LaneGit, push: LanePush): string | undefined => {
    const listed = git(["ls-remote", push.remote, `refs/heads/${push.branch}`])
    if (listed.exitCode !== 0) return undefined
    const remoteSha = /^([0-9a-f]{40,64})\s/mu.exec(listed.stdout)?.[1]
    if (remoteSha === undefined) return undefined
    const have = (sha: string): boolean => git(["cat-file", "-e", `${sha}^{commit}`]).exitCode === 0
    if (!have(remoteSha) && (git(["fetch", "--quiet", push.remote, `refs/heads/${push.branch}`]).exitCode !== 0 || !have(remoteSha))) return undefined
    const source = git(["rev-parse", "--verify", "--quiet", `${push.source}^{commit}`])
    const sourceSha = source.stdout.trim()
    if (source.exitCode !== 0 || sourceSha === "") return undefined
    // Exit 0: an ancestor (a fast-forward, or the same commit). Exit 1: not an ancestor. Anything else is no verdict.
    return git(["merge-base", "--is-ancestor", remoteSha, sourceSha]).exitCode === 1 ? messageOf(push, remoteSha, sourceSha) : undefined
}

/** Refuses LANE_PUSH_NOT_FAST_FORWARD when any lane branch `git push <args>` updates would be rejected as non-fast-forward. */
export const assertLaneFastForward = (git: LaneGit, args: readonly string[], current: string | undefined): void => {
    for (const push of lanePushesOf(args, current)) {
        const message = nonFastForward(git, push)
        if (message !== undefined) throw new Refusal(LANE_PUSH_NOT_FAST_FORWARD, message)
    }
}
