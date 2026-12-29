import { repositoryRoot } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { ciReuse, packageSkips } from "../../shared/release/check-cache.js"
import { affectedBy } from "../../shared/release/affected.js"
import type { Affected } from "../../shared/release/affected.js"
import { runStep } from "../../shared/release/check-steps.js"
import { inOrder } from "../../shared/sequential.js"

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
        built: { kind: "string", summary: "the folders this fresh checkout has built already, by a blank: with it the plan builds a sibling whose build moved, once, to see whether what its dependants load moved with it; without it such a dependant gets its job" },
    },
    run: async (context, flags) => {
        const plan = await affectedBy(context.cwd, flags.base, flags.sha)
        const cacheBase = flags["cache-base"]?.trim() ?? ""
        if (cacheBase === "") return { data: plan, message: plan.summary.join("\n") }
        const root = await repositoryRoot(context.cwd)
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        // A change of what a package job runs is a change no record speaks for.
        const candidates = plan.full ? [] : plan.packages.map((pkg) => pkg.dir)
        const reuse = await ciReuse(root, cacheBase, plan.graph, candidates, scriptsOf, flags.built === undefined ? undefined : builderOf(root, plan, flags.built))
        const reused = plan.packages.filter((pkg) => reuse.reused.includes(pkg.dir))
        const isReused = (dir: string): boolean => reused.some((pkg) => pkg.dir === dir)
        // The harness job typechecks the scripts of .github too, which no record holds.
        const harnessStands = plan.harness && !plan.full && reuse.harness && !plan.changed.some((file) => file.startsWith(".github/"))
        const matrix = { include: plan.matrix.include.map((entry) => ({
            ...entry,
            ...packageSkips(scriptsOf(entry.package), reuse.steps[entry.package] ?? []),
        })) }
        const cli = plan.full || plan.changed.some((file) => file.startsWith(".github/")) ? [] : reuse.steps.cli ?? []
        const names = reused.map((pkg) => pkg.dir)
        const data = {
            ...plan,
            harness: plan.harness && !harnessStands,
            matrix: { include: matrix.include.filter((entry) => !isReused(entry.package)) },
            cache: { base: cacheBase, reused: names, harness: harnessStands, matrix, cli },
            findings: reuse.forged,
            summary: [
                ...plan.summary,
                `cache: ${String(names.length)} of ${String(plan.packages.length)} package(s) proven by the records of ${cacheBase.slice(0, 10)}${names.length > 0 ? ` (${names.join(", ")})` : ""}${harnessStands ? "; the harness job too" : ""}`,
            ],
        }
        const lines = [...data.summary, ...reuse.forged.map((finding) => `  ${finding.code} ${finding.path} ${finding.message}`)]
        return { data, message: lines.join("\n"), exitCode: reuse.forged.length === 0 ? 0 : 1 }
    },
})
