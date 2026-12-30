import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { z } from "zod"
import { ghReader, runJobs } from "../check/ci-evidence.js"
import type { GithubReader, RunJob } from "../check/ci-evidence.js"
import { asRefusal, Refusal } from "../errors.js"
import { captureTool } from "../exec.js"
import { captureGit } from "../git.js"
import { CACHED_STEPS, CHECK_FOLDER, gatherFiles, LOADS } from "./check-cache.js"
import { CI_FILE } from "./ci-files.js"
import { ciGateJobs } from "./harness-gate.js"

/**
 * The one run that judges a commit of the harness for main (contexts/lane/cache/trust.yaml): the dispatched `ci` run of dev that prepares it. Its jobs run every step no trusted record
 * proves and hand on the records they wrote; the release check takes them (`starci check --release --ci-run`) and main's own run repeats none of it (`release affected --judged`). What a run
 * proves is decided here alone: it must be of this repository's own dev, of exactly the commit, green, and hold every job its plan and the workflow name.
 */

/** A run as GitHub's API reports it, at the fields that decide. */
const runSchema = z.looseObject({
    id: z.number(),
    path: z.string(),
    event: z.string(),
    head_branch: z.string().nullable(),
    head_sha: z.string(),
    status: z.string(),
    conclusion: z.string().nullable(),
    repository: z.looseObject({ full_name: z.string() }),
    head_repository: z.looseObject({ full_name: z.string() }).nullable(),
})
export type CiRun = z.infer<typeof runSchema>

/** What the plan job of a run wrote down (ci-plan.json), at the fields this side reads: the rest is handed on as it is. */
const planSchema = z.looseObject({ sha: z.string(), every: z.boolean(), jobs: z.array(z.string()).min(1) })
export type CiPlan = z.infer<typeof planSchema>

/** The artifacts of a run: its plan, and the records of each job. */
const PLAN_ARTIFACT = "ci-plan"
const PLAN_FILE = "ci-plan.json"
const RECORDS = "check-records-*"

const AGAIN = "prepare main again: gh workflow run ci.yml --ref dev"

/** Refuses a run that is not the finished, green, dispatched ci run of this repository's dev at exactly `sha`. Pure. */
export const assertDevRun = (sha: string, run: CiRun): void => {
    const here = `run ${String(run.id)}`
    if (run.head_sha !== sha) throw new Refusal("CI_RUN_SHA_MISMATCH", `${here} is a run of ${run.head_sha.slice(0, 9)}, not of ${sha.slice(0, 9)}: only a run of that exact commit proves it`)
    if (run.path !== CI_FILE) throw new Refusal("CI_RUN_WORKFLOW", `${here} is a run of ${run.path}; only a run of ${CI_FILE} proves a commit`)
    if (run.head_repository?.full_name !== run.repository.full_name) throw new Refusal("CI_RUN_WORKFLOW", `${here} is a run of ${run.head_repository?.full_name ?? "a repository that is gone"}, not of ${run.repository.full_name} itself: a fork proves nothing here`)
    if (run.event !== "workflow_dispatch" || run.head_branch !== "dev") throw new Refusal("CI_RUN_WORKFLOW", `${here} was started by ${run.event} on ${run.head_branch ?? "no branch"}; only the dispatched run of dev judges the whole tree`)
    if (run.status !== "completed" || run.conclusion !== "success") throw new Refusal("CI_NOT_GREEN", `${here} of ${sha.slice(0, 9)} is ${run.status === "completed" ? (run.conclusion ?? "without a verdict") : run.status}, not green: ${AGAIN}`)
}

/** Refuses a run that did not hold, or did not end green, one of the jobs its plan wanted or the workflow names (`gates`). Pure. */
export const assertWhole = (sha: string, run: Pick<CiRun, "id">, plan: CiPlan, gates: readonly string[], jobs: readonly RunJob[]): void => {
    const here = `run ${String(run.id)}`
    if (plan.sha !== sha) throw new Refusal("CI_RUN_SHA_MISMATCH", `the plan of ${here} is of ${plan.sha.slice(0, 9)}, not of ${sha.slice(0, 9)}`)
    if (!plan.every) throw new Refusal("CI_NOT_GREEN", `${here} judged what one change touches, not the whole tree: ${AGAIN}`)
    const isGreen = (name: string): boolean => {
        const found = jobs.filter((job) => job.name === name)
        return found.length > 0 && found.every((job) => job.status === "completed" && job.conclusion === "success")
    }
    const lacking = [...plan.jobs, ...gates].filter((name) => !isGreen(name))
    if (lacking.length > 0) throw new Refusal("CI_NOT_GREEN", `${here} of ${sha.slice(0, 9)} has no green ${lacking.join(", ")}: a job that is missing, skipped or red judged nothing. ${AGAIN}`)
}

/** The seams of a reading: GitHub's API, the download of a run's artifacts into a folder, and the workflow's text at a commit. */
export interface RunSource {
    readonly read: GithubReader
    /** Puts each artifact of the run that `pattern` matches into a folder of its name below `folder`; an error when there is none. */
    readonly download: (run: number, pattern: string, folder: string) => Promise<void>
    readonly workflowAt: (sha: string) => Promise<string>
}

/** GitHub through `gh`, and git. */
export const githubSource = (root: string): RunSource => ({
    read: ghReader(root),
    download: async (run, pattern, folder) => {
        const fetched = await captureTool("gh", ["run", "download", String(run), "--pattern", pattern, "--dir", folder], root, { timeoutMs: 300_000 })
        if (fetched.exitCode !== 0) throw new Refusal("CI_RUN_UNREADABLE", `the artifacts ${pattern} of run ${String(run)} cannot be fetched (they are kept 14 days): ${AGAIN}`)
    },
    workflowAt: async (sha) => {
        const shown = await captureGit(["show", `${sha}:${CI_FILE}`], root)
        if (shown.exitCode !== 0) throw new Refusal("CI_RUN_UNREADABLE", `${sha.slice(0, 9)} holds no ${CI_FILE}: fetch the commit first`)
        return shown.stdout
    },
})

/** Runs `work` over what one artifact pattern of a run holds: the folder of each artifact. */
const withArtifacts = async <Result>(source: RunSource, run: number, pattern: string, work: (folders: readonly string[]) => Result): Promise<Result> => {
    const folder = mkdtempSync(join(tmpdir(), "starci-ci-run-"))
    try {
        await source.download(run, pattern, folder)
        return work(readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(folder, entry.name)))
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
}

/** The plan of a run, or a refusal when it wrote none this side can read. */
const planOf = (source: RunSource, run: number): Promise<CiPlan> =>
    withArtifacts(source, run, PLAN_ARTIFACT, (folders) => {
        const file = folders.map((folder) => join(folder, PLAN_FILE)).find((each) => existsSync(each))
        let written: unknown
        try {
            written = file === undefined ? undefined : JSON.parse(readFileSync(file, "utf8"))
        } catch {
            written = undefined
        }
        const plan = planSchema.safeParse(written)
        if (!plan.success) throw new Refusal("CI_RUN_UNREADABLE", `run ${String(run)} left no plan that names its jobs: ${AGAIN}`)
        return plan.data
    })

/** The plan of the run `raw` describes, once everything a run must be to prove `sha` holds. */
const provenPlan = async (source: RunSource, sha: string, raw: unknown): Promise<{ readonly run: CiRun; readonly plan: CiPlan }> => {
    const parsed = runSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("CI_RUN_UNREADABLE", "GitHub's answer is not a workflow run")
    const run = parsed.data
    assertDevRun(sha, run)
    const plan = await planOf(source, run.id)
    assertWhole(sha, run, plan, ciGateJobs(await source.workflowAt(sha)), await runJobs(source.read, run.id))
    return { run, plan }
}

/**
 * The records the green dispatched ci run `id` of dev wrote for `sha`, by repository path. Refuses CI_RUN_USAGE, CI_RUN_SHA_MISMATCH, CI_RUN_WORKFLOW, CI_NOT_GREEN or CI_RUN_UNREADABLE when
 * the run does not prove the commit. The records are a claim still: whoever opens them finds an edited one, and one that rests on something else than this tree stands for nothing.
 */
export const judgedRecords = async (source: RunSource, sha: string, id: string): Promise<ReadonlyMap<string, string>> => {
    if (!/^[1-9]\d{0,15}$/u.test(id)) throw new Refusal("CI_RUN_USAGE", `--ci-run takes the numeric id of a GitHub Actions run, not ${JSON.stringify(id.slice(0, 40))}`)
    const { run } = await provenPlan(source, sha, await source.read(`actions/runs/${id}`))
    if (String(run.id) !== id) throw new Refusal("CI_RUN_UNREADABLE", `GitHub answered with run ${String(run.id)} for run ${id}`)
    return withArtifacts(source, run.id, RECORDS, gatherFiles)
}

/** The path of a record file, exactly as the gate writes it: nothing else may lie between a judged commit and the one main moves to. */
const RECORD_FILE = new RegExp(`^${CHECK_FOLDER.replaceAll(".", String.raw`\.`)}/(?:${[...Object.values(CACHED_STEPS), LOADS.step].join("|")})/[A-Za-z0-9-]+\\.jsonl$`, "u")

/** Whether a diff holds nothing but check records. Pure. */
export const isRecordsAlone = (changed: readonly string[]): boolean => changed.every((file) => RECORD_FILE.test(file))

/** The run that judged the tree of a commit of main, with its plan; or why none did. */
export type JudgedRelease = { readonly run: number; readonly sha: string; readonly plan: CiPlan } | { readonly why: string }

const runsSchema = z.looseObject({ workflow_runs: z.array(z.unknown()) })

/** The commits whose judgement holds for `head`: itself, and its one parent when only check records lie between them. */
const judgedCommits = async (root: string, head: string): Promise<string[]> => {
    const parents = await captureGit(["rev-list", "--parents", "--max-count=1", head], root)
    const [, parent, second] = parents.stdout.trim().split(" ")
    if (parents.exitCode !== 0 || parent === undefined || second !== undefined) return [head]
    const diff = await captureGit(["diff", "--name-only", "--no-renames", "-z", parent, head], root)
    return diff.exitCode === 0 && isRecordsAlone(diff.stdout.split("\0").filter((path) => path !== "")) ? [head, parent] : [head]
}

/**
 * The green dispatched ci run of dev that judged the tree of `head`, a commit of main: of that commit, or of the one below it when the release record alone was added. Without one, or when GitHub
 * does not answer, it says why, and the caller runs every job: that costs time and proves the same.
 */
export const judgedReleaseOf = async (root: string, head: string, source: RunSource = githubSource(root)): Promise<JudgedRelease> => {
    const reasons: string[] = []
    try {
        for (const sha of await judgedCommits(root, head)) {
            const listed = runsSchema.safeParse(await source.read(`actions/workflows/ci.yml/runs?head_sha=${sha}&branch=dev&event=workflow_dispatch&status=success&per_page=20`))
            for (const raw of listed.success ? listed.data.workflow_runs : []) {
                try {
                    const { run, plan } = await provenPlan(source, sha, raw)
                    return { run: run.id, sha, plan }
                } catch (error: unknown) {
                    reasons.push(asRefusal(error).message)
                }
            }
        }
    } catch (error: unknown) {
        reasons.push(asRefusal(error).message)
    }
    return { why: reasons.length === 0 ? "no green dispatched ci run of dev is of this tree" : reasons.join("; ") }
}
