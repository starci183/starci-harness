import { loadPolicy, resolveProfile } from "../../shared/config/policy.js"
import { changedFiles, gitOutcome } from "../../shared/git.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"
import { switchesOff } from "../../shared/lane/owed-check.js"
import { scanSecrets } from "../../shared/check/secrets-scan.js"
import { affectedBy, typecheckOrders } from "../../shared/release/affected.js"
import { runStep } from "../../shared/release/check-steps.js"
import { openGateCache, runHarnessGate } from "../../shared/release/harness-gate.js"
import type { GateFinding } from "../../shared/release/harness-gate.js"
import { listPackages } from "../../shared/workspace.js"

/**
 * What a landing before its full check (contexts/lane/land/unchecked.yaml) still runs: the types and the secret scan, judged on the tree that lands. An app runs
 * them as gates of its own check; the harness runs the scan here and, through its own gate, the preparation and the typecheck of what the lane changed.
 */
export const FLOOR_ARGS: readonly string[] = ["app", "check", "--gate", "types", "--gate", "secrets", "--env", "prod", "--json"]

/** The steps of the harness gate the floor takes. */
const FLOOR_STEPS: ReadonlySet<string> = new Set(["install", "build", "typecheck"])

/** The first words a landing says when it takes this road, and the last ones its result says. */
export const UNCHECKED = "landed unchecked, full check owed"

/**
 * Why a landing runs its full gate, or undefined when both switches let it land before it. A chart is published by the push of dev itself, so nobody can hold
 * it back afterwards: a harness lane that changes one runs its full gate.
 */
export const fullGateReason = async (given: { readonly root: string; readonly profile: LandProfileName; readonly into: string; readonly onto: string; readonly full: boolean }): Promise<string | undefined> => {
    if (given.full) return "asked for (--full)"
    if (given.into !== "dev") return `only dev takes a landing before its full check, not ${given.into}`
    const off = switchesOff(given.root, given.profile)
    if (off.length > 0) return `${off.join(" and ")} ${off.length === 1 ? "is" : "are"} off`
    if (given.profile === "harness" && !(await gitOutcome(given.root, ["diff", "--quiet", `${given.onto}...HEAD`, "--", "charts"])).ok) return "the lane changes charts/, which a push of dev publishes"
    return undefined
}

/** The floor of a harness lane against `onto`: the secret scan of the files it changed, then the preparation and typecheck of the packages those files lie in and of the CLI. */
export const harnessFloor = async (root: string, onto: string, say: (line: string) => void): Promise<readonly GateFinding[]> => {
    const policy = loadPolicy(root)
    const secrets = scanSecrets(root, await changedFiles(root, onto), policy, resolveProfile(policy, root).name, false)
    if (secrets.verdict === "red") {
        const places = [...secrets.findings.map((hit) => ({ path: hit.file, message: `line ${String(hit.line)}: ${hit.pattern}` })), ...secrets.unjudged.map((path) => ({ path, message: "could not be read" }))]
        return places.map((place) => ({ level: "error", code: "SECRET_FOUND", ...place }))
    }
    const plan = await affectedBy(root, onto, undefined)
    const orderOf = typecheckOrders(root)
    const mine = { ...plan, packages: plan.packages.filter((pkg) => plan.changed.some((file) => file.startsWith(`${pkg.dir}/`))).map((pkg) => ({ ...pkg, build: orderOf(pkg.dir) })) }
    const all = listPackages(root)
    const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
    const cache = await openGateCache(root, plan, false, false, plan.head, scriptsOf)
    const gate = await runHarnessGate(root, mine, scriptsOf, [], runStep, say, cache, undefined, false, [], FLOOR_STEPS)
    const written = await cache.record()
    return [...gate.findings, ...cache.forged, ...written.contradicted]
}
