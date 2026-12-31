import { repositoryRoot } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { ciReuse, openTree, packageJob, treeFaults } from "../../shared/release/check-cache.js"
import type { CiReuse } from "../../shared/release/check-cache.js"
import { judgedReleaseOf } from "../../shared/release/judged-run.js"
import { ciTests, specsOf } from "../../shared/release/test-script.js"
import { affectedBy } from "../../shared/release/affected.js"
import type { Affected } from "../../shared/release/affected.js"
import { runStep } from "../../shared/release/check-steps.js"
import { inOrder } from "../../shared/sequential.js"

/** The jobs of a plan: each package's own (its build order, then `test`), and those that only run a further part of its spec files. */
interface CiJobs {
    readonly matrix: { readonly include: readonly (Affected["matrix"]["include"][number] & ReturnType<typeof packageJob>)[] }
    readonly parts: { readonly include: readonly (Affected["matrix"]["include"][number] & { readonly part: string; readonly test: string })[] }
}

/** Builds a package after what it is built on, each folder once; `done` lie built already. Answers whether every step was green. */
const builderOf = (root: string, plan: Affected, done: string): ((dir: string) => Promise<boolean>) => {
    const ready = new Set(done.split(" "))
    return async (dir) => {
        let ok = true
        const order = plan.packages.find((pkg) => pkg.dir === dir)?.build
        if (order === undefined) return ready.has(dir)
        const own = order.slice(0, order.indexOf(dir) + 1)
        await inOrder(own, async (folder) => {
            if (!ok || ready.has(folder)) return
            ok = (await runStep(root, { dir: folder, kind: "install" })).ok && ("build" in (listPackages(root).find((pkg) => pkg.relativeDir === folder)?.scripts ?? {}) ? (await runStep(root, { dir: folder, kind: "build" })).ok : true)
            if (ok) ready.add(folder)
        })
        return ok
    }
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
        "cache-base": { kind: "string", summary: "the trusted commit whose harness check cache (.cache/check) CI may reuse: a package whose every job step has a green record there that stands for this tree gets no job and is named in `reused`; the work tree's own records are checked, and a forged one fails the plan (HARNESS_CHECK_CACHE_FORGED)" },
        every: { kind: "boolean", summary: "plan a run that speaks for the whole tree, the one main is prepared with: a package the diff leaves alone gets a job too when no record of the cache base stands for one of its steps" },
        judged: { kind: "boolean", summary: "for a push of main: when a green dispatched ci run of dev judged this very tree, but for the check records, plan no job and name that run and its plan in `judged`" },
        built: { kind: "string", summary: "the folders this fresh checkout has built already, by a blank: with it the plan builds a sibling whose build moved, once, to see whether what its dependants load moved with it; without it such a dependant gets its job" },
    },
    run: async (context, flags) => {
        const plan = await affectedBy(context.cwd, flags.base, flags.sha)
        const cacheBase = flags["cache-base"]?.trim() ?? ""
        const root = await repositoryRoot(context.cwd)
        const release = flags.judged ? await judgedReleaseOf(root, plan.head) : undefined
        if (release !== undefined && "run" in release) {
            const summary = [`judged: ci run ${String(release.run)} of dev ${release.sha.slice(0, 10)} was green over this tree, and only check records lie between them: its jobs and tarballs stand for this commit`]
            const forged = await treeFaults(root)
            return { data: { ...plan, harness: false, matrix: { include: [] }, parts: { include: [] }, judged: release, findings: forged, summary }, message: [...summary, ...forged.map((finding) => `  ${finding.code} ${finding.path} ${finding.message}`)].join("\n"), exitCode: forged.length === 0 ? 0 : 1 }
        }
        // A plan with no base to diff against is the whole tree's already.
        const whole = flags.every && plan.base !== null ? await affectedBy(root, "", flags.sha) : plan
        const unjudged = release === undefined ? [] : [`not judged before (${release.why}): every job of the plan runs`]
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        const tree = await openTree(root, plan.graph)
        /** The jobs of the plan's packages, a record's proof left out: one for each package, and those of its further spec parts. */
        const jobsOf = (proven?: Pick<CiReuse, "steps" | "moved">): CiJobs => {
            // The longest first, by how many folders a job builds: GitHub tends to give a matrix's earlier legs their runners first.
            // Only the jobs are in this order; `packages` keeps its own, which the publication reads.
            const folders = (entry: { readonly build: string }): number => entry.build.split(" ").length
            const jobs = whole.matrix.include.toSorted((left, right) => folders(right) - folders(left)).map((entry) => {
                const scripts = scriptsOf(entry.package)
                const tests = ciTests(scripts, entry.package, specsOf(entry.package, scripts, tree), proven?.moved[entry.package])
                const job = packageJob(scripts, proven?.steps[entry.package] ?? [], tests.test)
                // A proven test step runs no spec file, in no job.
                const isProven = packageJob(scripts, proven?.steps[entry.package] ?? [], "npm test").test === ""
                return { own: { ...entry, ...job }, parts: isProven ? [] : tests.parts.map((part) => ({ ...entry, ...part })) }
            })
            return { matrix: { include: jobs.map((job) => job.own) }, parts: { include: jobs.flatMap((job) => job.parts) } }
        }
        if (cacheBase === "") {
            const summary = [...plan.summary, ...unjudged]
            return { data: { ...plan, ...jobsOf(), harness: whole.harness, summary }, message: summary.join("\n") }
        }
        // A change of what a package job runs is a change no record speaks for.
        const candidates = plan.full ? [] : whole.packages.map((pkg) => pkg.dir)
        const reuse = await ciReuse(root, cacheBase, plan.graph, candidates, scriptsOf, flags.built === undefined ? undefined : builderOf(root, whole, flags.built))
        const reused = whole.packages.filter((pkg) => reuse.reused.includes(pkg.dir))
        const isReused = (dir: string): boolean => reused.some((pkg) => pkg.dir === dir)
        // The harness job typechecks the scripts of .github too, which no record holds.
        const harnessStands = whole.harness && !plan.full && reuse.harness && !plan.changed.some((file) => file.startsWith(".github/"))
        const jobs = jobsOf(reuse)
        const isAffected = (dir: string): boolean => plan.packages.some((pkg) => pkg.dir === dir)
        const cli = plan.full || plan.changed.some((file) => file.startsWith(".github/")) ? [] : reuse.steps.cli ?? []
        const names = reused.map((pkg) => pkg.dir)
        const some = Object.entries(reuse.moved).map(([dir, files]) => `${dir}: ${String(files.length)} of ${String(specsOf(dir, scriptsOf(dir), tree)?.length ?? 0)} spec file(s) run, the records prove the others`)
        const data = {
            ...plan,
            harness: whole.harness && !harnessStands,
            matrix: { include: jobs.matrix.include.filter((entry) => !isReused(entry.package)) },
            parts: jobs.parts,
            cache: { base: cacheBase, reused: names, harness: harnessStands, matrix: { include: jobs.matrix.include.filter((entry) => isAffected(entry.package) || !isReused(entry.package)) }, cli },
            findings: reuse.forged,
            summary: [
                ...plan.summary,
                `cache: ${String(names.length)} of ${String(whole.packages.length)} package(s) proven by the records of ${cacheBase.slice(0, 10)}${names.length > 0 ? ` (${names.join(", ")})` : ""}${harnessStands ? "; the harness job too" : ""}`,
                ...some,
                ...unjudged,
            ],
        }
        const lines = [...data.summary, ...reuse.forged.map((finding) => `  ${finding.code} ${finding.path} ${finding.message}`)]
        return { data, message: lines.join("\n"), exitCode: reuse.forged.length === 0 ? 0 : 1 }
    },
})
