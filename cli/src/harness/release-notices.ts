import { z } from "zod"
import { runTool } from "../shared/exec.js"
import { inOrder } from "./sequential.js"
import type { Project } from "./work.js"

/**
 * The `release` notices of the owner's channel (ops/telegram.yaml `notices`): a run of a workflow `releaseWorkflows` names (the harness's promote.yml and
 * publish.yml) that failed. The release chain runs with no human step (contexts/harness/rules.md rule 5), so a red step is a failure to fix, told once per
 * run, never a question: nothing waits for the owner's answer. The runs are read from GitHub (`gh run list` in each registered repository), at most once
 * every `releasePollMinutes` per repository and workflow.
 */

/** One failed run, as `gh run list --json` names it. */
const runSchema = z.object({
    databaseId: z.number().int(),
    displayTitle: z.string(),
    workflowName: z.string(),
    headSha: z.string(),
    headBranch: z.string(),
    createdAt: z.string(),
    url: z.string(),
})

/** A failed run of a release workflow. */
export type FailedRun = z.infer<typeof runSchema>

/** The fields `gh run list` is asked for. */
export const RUN_FIELDS = "databaseId,displayTitle,workflowName,headSha,headBranch,createdAt,url"

/** One `release` notice: its key (one per run), when the run started, and its text. */
export interface ReleaseNotice {
    readonly key: string
    readonly subject: string
    readonly at: string
    readonly text: string
}

/** The notices of `runs` started after `since`, oldest first. Pure. */
export const releaseNoticesOf = (project: Pick<Project, "key" | "name">, runs: readonly FailedRun[], since: string): ReleaseNotice[] =>
    runs
        .filter((run) => run.createdAt > since)
        .map((run) => ({
            key: `release:${project.key}:${String(run.databaseId)}`,
            subject: String(run.databaseId),
            at: run.createdAt,
            text: [
                `[StarCi] ${project.name} · automatic release step failed: ${run.workflowName} "${run.displayTitle}" on ${run.headBranch} ${run.headSha.slice(0, 9)}.`,
                "A failure to fix, not a question: nothing past the red step was pushed or published. Fix it in a lane on dev; the next green dev releases by itself.",
                run.url,
            ].join("\n"),
        }))
        .sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key))

/** The seam that lists a repository's failed runs of one workflow; the real one asks `gh`, and a repository without that workflow answers none. */
export type FailedRuns = (repo: string, workflow: string) => Promise<FailedRun[]>

export const ghFailedRuns: FailedRuns = async (repo, workflow) => {
    try {
        const listed = await runTool("gh", ["run", "list", "--workflow", workflow, "--status", "failure", "--limit", "10", "--json", RUN_FIELDS], repo)
        const parsed = z.array(runSchema).safeParse(JSON.parse(listed.stdout))
        return parsed.success ? parsed.data : []
    } catch {
        // No such workflow, no GitHub remote, or GitHub cannot be asked: no notice now, the next poll asks again.
        return []
    }
}

/** When each repository and workflow was last asked, and what it answered: a sweep runs every bridge cycle, GitHub is asked every `minutes`. */
const asked = new Map<string, { readonly at: number; readonly runs: readonly FailedRun[] }>()

/** The failed runs of `workflows` in `repo`, asked again only once `minutes` passed since the last ask of the same pair. */
export const polledFailedRuns = async (repo: string, workflows: readonly string[], minutes: number, list: FailedRuns = ghFailedRuns, at: number = Date.now()): Promise<FailedRun[]> => {
    const found = await inOrder(workflows, async (workflow): Promise<readonly FailedRun[]> => {
        const key = `${repo}\n${workflow}`
        const last = asked.get(key)
        if (last !== undefined && at - last.at < minutes * 60_000) return last.runs
        const runs = await list(repo, workflow)
        asked.set(key, { at, runs })
        return runs
    })
    return found.flat()
}
