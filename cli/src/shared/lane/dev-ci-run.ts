import { setTimeout as sleep } from "node:timers/promises"
import { parse } from "yaml"
import { captureTool } from "../exec.js"
import { gitOutcome } from "../git.js"

/** One GitHub run of a commit, as `gh run list --json` gives it. */
export interface DevCiRun {
    readonly databaseId: number
    readonly workflowName: string
    readonly event: string
    readonly status: string
    readonly conclusion: string
    readonly url: string
}

/** The one workflow a landing may start itself: the CI of every app and of the harness, which names itself `ci`. */
const CI = { file: "ci.yml", path: ".github/workflows/ci.yml", name: "ci" } as const

/** The runs that judge a landed commit: every push run, and a `ci` run a landing dispatched. A pull request, or a dispatch of another workflow, is another question. */
export const judgingRuns = (runs: readonly DevCiRun[]): DevCiRun[] => runs.filter((run) => run.event === "push" || (run.event === "workflow_dispatch" && run.workflowName === CI.name))

export const listCommitRuns = async (root: string, sha: string): Promise<readonly DevCiRun[]> => {
    const run = await captureTool("gh", ["run", "list", "--commit", sha, "--limit", "50", "--json", "databaseId,workflowName,event,status,conclusion,url"], root, { timeoutMs: 60_000 })
    if (run.exitCode !== 0) throw new Error(`gh run list --commit ${sha.slice(0, 10)} exited ${String(run.exitCode)}: ${run.stderr.trim().split("\n")[0] ?? ""}`)
    const parsed: unknown = JSON.parse(run.stdout)
    if (!Array.isArray(parsed)) throw new Error("gh run list did not answer a list")
    return parsed as DevCiRun[]
}

/** Whether a workflow file may be started by hand: its `on` names `workflow_dispatch`, as a word, in a list or as a key. Pure. */
export const allowsDispatch = (text: string): boolean => {
    let doc: unknown
    try {
        doc = parse(text)
    } catch {
        return false
    }
    const on: unknown = typeof doc === "object" && doc !== null ? (doc as Record<string, unknown>).on : undefined
    if (typeof on === "string") return on === "workflow_dispatch"
    if (Array.isArray(on)) return on.includes("workflow_dispatch")
    return typeof on === "object" && on !== null && "workflow_dispatch" in on
}

/** What a landing asks GitHub and git about the commit it pushed; the specs hand in their own. */
export interface CiRunDeps {
    readonly listRuns: (root: string, sha: string) => Promise<readonly DevCiRun[]>
    /** The branches of origin whose newest commit is `sha`. */
    readonly heads: (root: string, sha: string) => Promise<readonly string[]>
    /** The text of ci.yml in the commit, or undefined when it has none. */
    readonly workflow: (root: string, sha: string) => Promise<string | undefined>
    /** Starts ci.yml on a branch; the answer is why it did not start, or undefined. */
    readonly dispatch: (root: string, branch: string) => Promise<string | undefined>
    readonly pause: (ms: number) => Promise<void>
}

export const realCiRunDeps: CiRunDeps = {
    listRuns: listCommitRuns,
    heads: async (root, sha) => {
        const asked = await gitOutcome(root, ["ls-remote", "--heads", "origin"])
        if (!asked.ok) throw new Error(`git ls-remote origin: ${asked.err.split("\n")[0] ?? ""}`)
        return asked.out.split("\n").flatMap((line) => {
            const [at, ref] = line.split("\t")
            return at === sha && ref !== undefined ? [ref.replace("refs/heads/", "")] : []
        })
    },
    workflow: async (root, sha) => {
        const shown = await gitOutcome(root, ["show", `${sha}:${CI.path}`])
        return shown.ok ? shown.out : undefined
    },
    dispatch: async (root, branch) => {
        const run = await captureTool("gh", ["workflow", "run", CI.file, "--ref", branch], root, { timeoutMs: 60_000 })
        return run.exitCode === 0 ? undefined : (run.stderr.trim().split("\n")[0] ?? `gh exited ${String(run.exitCode)}`)
    },
    pause: (ms) => sleep(ms).then(() => undefined),
}

/** What became of the search: a run (its ids said), a newer commit that took the branch, or no run and why. */
export interface CiRunFound {
    readonly state: "run" | "superseded" | "none"
    readonly said: string
}

const POLL: { readonly everyMs: number; readonly tries: number } = { everyMs: 3_000, tries: 6 }

const waitForRun = async (root: string, sha: string, deps: CiRunDeps): Promise<DevCiRun[]> => {
    for (let left = POLL.tries; ; left -= 1) {
        const runs = judgingRuns(await deps.listRuns(root, sha))
        if (runs.length > 0 || left <= 1) return runs
        await deps.pause(POLL.everyMs)
    }
}

const named = (runs: readonly DevCiRun[]): string => runs.map((run) => `${run.workflowName} ${String(run.databaseId)}`).join(", ")

/**
 * The run of a commit. GitHub starts one for a push only where the workflow listens to that branch, so the caller looks, and, where it may `dispatch`, starts `ci.yml` itself
 * when there is none and the workflow allows it. A dispatch runs the newest commit of a branch, so it is asked only while `sha` is that commit.
 */
export const ensureCiRun = async (root: string, sha: string, deps: CiRunDeps = realCiRunDeps, dispatch = true): Promise<CiRunFound> => {
    const started = await waitForRun(root, sha, deps)
    if (started.length > 0) return { state: "run", said: `run ${named(started)}` }
    if (!dispatch) return { state: "none", said: "no run of it yet, and none is started: land.unchecked of this computer's settings starts no CI" }
    const heads = await deps.heads(root, sha)
    const branch = heads.includes("dev") ? "dev" : heads.find((head) => head !== "main")
    if (branch === undefined) return { state: "superseded", said: "no run, and a newer commit already took its branch: that one's CI judges both" }
    const text = await deps.workflow(root, sha)
    if (text === undefined || !allowsDispatch(text)) return { state: "none", said: `no run: a push of ${branch} starts none, and ${CI.path} ${text === undefined ? "does not exist" : "has no workflow_dispatch"}` }
    const refused = await deps.dispatch(root, branch)
    if (refused !== undefined) return { state: "none", said: `no run: a push of ${branch} starts none, and ${CI.file} could not be started (${refused})` }
    const dispatched = await waitForRun(root, sha, deps)
    if (dispatched.length > 0) return { state: "run", said: `a push of ${branch} starts none, so the landing started ${named(dispatched)}` }
    return { state: "none", said: `no run: ${CI.file} was started on ${branch}, and GitHub shows no run of this commit` }
}
