import { captureGitSync } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import type { FlagSpec, VerbContext, VerbResult } from "../../shared/verb.js"
import { appRootOf } from "../../shared/heavy/memory-plan.js"
import { assertLaneFastForward } from "../../shared/lane/lane-fast-forward.js"
import { assertWorktreeHooks } from "../../shared/worktree/worktree.js"

/** A tool run as the verb sees it: exit code and the text it printed (empty when it streamed to the terminal). */
export interface PushRun {
    readonly exitCode: number
    readonly stdout: string
}

/** What the verb touches, so a spec drives it without a repository: git, the hooks of the checkout, and the push. */
export interface PushPorts {
    readonly git: (args: readonly string[]) => PushRun
    /** Refuses a checkout whose pre-push hook git would skip without a word: the hook is what judges the push. */
    readonly hooks: () => Promise<void>
    /** `git push <args>`: its exit code and what git and its hook printed (also said as it ran). */
    readonly push: (args: readonly string[]) => PushRun
    readonly say: (line: string) => void
}

/** The most of a refused push's output its outcome carries. */
const OUTPUT_TAIL = 65_536

/** What one `app push` did. */
export interface PushOutcome {
    readonly pushed: boolean
    readonly exitCode: number
    readonly refusal?: string
    /** What git and the hook printed of a push that was refused (its end), for a caller that reads only the envelope: the progress lines are silent there. */
    readonly output?: string
}

/**
 * What git itself said when it rejected a push (a `! [rejected] ... (non-fast-forward)` line, `error: failed to push some refs`, its `hint:` lines), or undefined
 * when the output holds no rejection.
 */
export const gitRejection = (output: string): string | undefined => {
    const lines = output.split(/\r?\n/u).map((line) => line.trim())
    if (!lines.some((line) => /^!\s+\[(?:remote )?rejected\]/u.test(line))) return undefined
    const said = lines.filter((line) => /rejected|failed to push|^hint:/u.test(line)).join(" | ")
    return `git rejected the push, nothing was pushed: ${said.slice(0, 700)}`
}

/**
 * The path of one porcelain line. The git port trims the whole stdout, so the first line may have lost its leading space (" M path"
 * arrives as "M path"): the status code is read as its non-blank run, never as three fixed columns, which ate the dot of ".starcistacks".
 */
export const porcelainPath = (line: string): string => (/^ ?\S{1,2} +(.*)$/.exec(line.trimEnd())?.[1] ?? "").trim()

/**
 * One push, judged by its pre-push hook (`app check --env prod`). The hook judges the work tree, so a tree with uncommitted work is refused: its verdict would
 * describe files the push does not carry. A lane push git would reject as non-fast-forward is refused before the hook spends a check on it.
 */
export const pushOnce = async (ports: PushPorts, pushArgs: readonly string[], current?: string): Promise<PushOutcome> => {
    const dirty = ports.git(["status", "--porcelain", "--untracked-files=all"]).stdout.split("\n").map(porcelainPath).filter((line) => line !== "")
    if (dirty.length > 0) {
        const refusal = `HFS_PUSH_DIRTY_TREE: ${String(dirty.length)} path(s) are not committed (${dirty.slice(0, 3).join(", ")}${dirty.length > 3 ? ", ..." : ""}): commit them first; the check of a push judges the tree that is pushed`
        ports.say(refusal)
        return { pushed: false, exitCode: 2, refusal }
    }
    assertLaneFastForward(ports.git, pushArgs, current)
    await ports.hooks()
    const pushed = ports.push(pushArgs)
    if (pushed.exitCode === 0) return { pushed: true, exitCode: 0 }
    const rejected = gitRejection(pushed.stdout)
    return { pushed: false, exitCode: pushed.exitCode, output: pushed.stdout.trim().slice(-OUTPUT_TAIL), ...(rejected === undefined ? {} : { refusal: rejected }) }
}

const realPorts = (cwd: string, say: (line: string) => void): PushPorts => {
    const root = appRootOf(cwd)
    return {
        git: (args) => {
            const run = captureGitSync(args, root)
            return { exitCode: run.exitCode, stdout: run.exitCode === 0 ? run.stdout : `${run.stdout}\n${run.stderr}` }
        },
        hooks: () => assertWorktreeHooks(root),
        push: (args) => {
            const run = captureGitSync(["push", ...args], root)
            for (const text of [run.stdout, run.stderr]) if (text !== "") say(text)
            return { exitCode: run.exitCode, stdout: `${run.stdout}\n${run.stderr}` }
        },
        say,
    }
}

const FLAGS = {
    args: { kind: "rest", summary: "the arguments of git push (a remote, a refspec, -u), as git takes them" },
} as const satisfies Readonly<Record<string, FlagSpec>>

/** `starci app push`: one `git push` of a clean tree, judged by its pre-push hook. */
export const appPushVerb = defineVerb({
    path: ["app", "push"],
    summary: "Push once from a clean tree; the pre-push hook runs app check --env prod and refuses a red one. Uncommitted work, a checkout whose hooks git would skip and a lane push git would reject are refused first.",
    effect: "remote",
    roles: EVERYONE,
    schema: "starci/app-push",
    flags: FLAGS,
    run: async (context: VerbContext, flags): Promise<VerbResult<PushOutcome>> => {
        const ports = realPorts(context.cwd, context.progress)
        const branch = ports.git(["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim()
        const outcome = await pushOnce(ports, flags.args, branch === "" || branch === "HEAD" ? undefined : branch)
        return { data: outcome, message: outcome.pushed ? "pushed" : (outcome.refusal ?? "not pushed"), exitCode: outcome.exitCode }
    },
})
