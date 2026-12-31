import { repositoryRoot } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { judgedReleaseOf } from "../../shared/release/judged-run.js"
import { ciTests, packageJob, specsOf } from "../../shared/release/test-script.js"
import { affectedBy } from "../../shared/release/affected.js"
import type { Affected } from "../../shared/release/affected.js"

/** The jobs of a plan: each package's own (its build order, then `test`), and those that only run a further part of its spec files. */
interface CiJobs {
    readonly matrix: { readonly include: readonly (Affected["matrix"]["include"][number] & ReturnType<typeof packageJob>)[] }
    readonly parts: { readonly include: readonly (Affected["matrix"]["include"][number] & { readonly part: string; readonly test: string })[] }
}

/**
 * `starci release affected --base <sha>`: the CI plan of a diff. CI's plan job runs it and fans the packages out to one matrix
 * entry each (installing and building its build order, then testing it), runs the harness job when the CLI is affected.
 */
export const releaseAffectedVerb = defineVerb({
    path: ["release", "affected"],
    summary: "the CI nodes a diff affects: each package with its build order (sibling requires and file: dependencies first, then relative reads that close no cycle), the harness job; no base is every node",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/release-affected",
    flags: {
        base: { kind: "string", summary: "the commit the change is measured from (empty or unknown: every node is affected)" },
        sha: { kind: "string", summary: "the commit measured (default HEAD)" },
        every: { kind: "boolean", summary: "plan a run that speaks for the whole tree, the one main is prepared with: every package gets a job, whatever the diff touches" },
        judged: { kind: "boolean", summary: "for a push of main: when a green dispatched ci run of dev judged this very tree, plan no job and name that run and its plan in `judged`" },
    },
    run: async (context, flags) => {
        const plan = await affectedBy(context.cwd, flags.base, flags.sha)
        const root = await repositoryRoot(context.cwd)
        const release = flags.judged ? await judgedReleaseOf(root, plan.head) : undefined
        if (release !== undefined && "run" in release) {
            const summary = [`judged: ci run ${String(release.run)} of dev ${release.sha.slice(0, 10)} was green over this tree: its jobs and tarballs stand for this commit`]
            return { data: { ...plan, harness: false, matrix: { include: [] }, parts: { include: [] }, judged: release, summary }, message: summary.join("\n") }
        }
        // A plan with no base to diff against is the whole tree's already.
        const whole = flags.every && plan.base !== null ? await affectedBy(root, "", flags.sha) : plan
        const unjudged = release === undefined ? [] : [`not judged before (${release.why}): every job of the plan runs`]
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        // The longest first, by how many folders a job builds: GitHub tends to give a matrix's earlier legs their runners first.
        // Only the jobs are in this order; `packages` keeps its own, which the publication reads.
        const folders = (entry: { readonly build: string }): number => entry.build.split(" ").length
        const planned = whole.matrix.include.toSorted((left, right) => folders(right) - folders(left)).map((entry) => {
            const scripts = scriptsOf(entry.package)
            const tests = ciTests(scripts, specsOf(root, entry.package, scripts))
            return { own: { ...entry, ...packageJob(scripts, tests.test) }, parts: tests.parts.map((part) => ({ ...entry, ...part })) }
        })
        const jobs: CiJobs = { matrix: { include: planned.map((job) => job.own) }, parts: { include: planned.flatMap((job) => job.parts) } }
        const summary = [...plan.summary, ...unjudged]
        return { data: { ...plan, ...jobs, harness: whole.harness, summary }, message: summary.join("\n") }
    },
})
