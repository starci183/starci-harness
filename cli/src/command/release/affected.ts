import { repositoryRoot } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { ciReuse } from "../../shared/release/check-cache.js"
import { affectedBy } from "../../shared/release/affected.js"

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
        "cache-base": { kind: "string", summary: "the trusted commit whose harness check cache (.cache/check) CI may reuse: a matrix entry whose every job step has a green record there under this tree's key gets cached \"true\" and its job runs no step; the work tree's own records are checked, and a forged one fails the plan (HARNESS_CHECK_CACHE_FORGED)" },
    },
    run: async (context, flags) => {
        const plan = await affectedBy(context.cwd, flags.base, flags.sha)
        const cacheBase = flags["cache-base"]?.trim() ?? ""
        if (cacheBase === "") return { data: plan, message: plan.summary.join("\n") }
        const root = await repositoryRoot(context.cwd)
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        const reuse = await ciReuse(root, cacheBase, plan.graph, plan.packages.map((pkg) => pkg.dir), scriptsOf)
        const data = {
            ...plan,
            matrix: { include: plan.matrix.include.map((entry) => ({ ...entry, cached: reuse.reused.includes(entry.package) ? "true" : "false" })) },
            cache: { base: cacheBase, reused: reuse.reused },
            findings: reuse.forged,
            summary: [...plan.summary, `cache: ${String(reuse.reused.length)} of ${String(plan.packages.length)} package job(s) reused from the records of ${cacheBase.slice(0, 10)}${reuse.reused.length > 0 ? ` (${reuse.reused.join(", ")})` : ""}`],
        }
        const lines = [...data.summary, ...reuse.forged.map((finding) => `  ${finding.code} ${finding.path} ${finding.message}`)]
        return { data, message: lines.join("\n"), exitCode: reuse.forged.length === 0 ? 0 : 1 }
    },
})
