import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { catalogDir } from "../../shared/hfs-source.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { judgeCatalog } from "./catalog-gate.js"

/**
 * The harness checkout a run works on: the nearest one at or above `cwd` that holds the catalog's slots (so `--cwd <dir>` and a lane
 * worktree judge themselves, never the checkout the CLI was built in), else the runtime root of the running CLI. Pure over the disk.
 */
export const harnessRootOf = (cwd: string): string => {
    for (let at = resolve(cwd); ; at = dirname(at)) {
        if (isHarnessCheckout(at) && existsSync(join(catalogDir(at), "slot"))) return at
        if (dirname(at) === at) return runtimeRoot()
    }
}

/** `starci check catalog`: the gate over the HFS catalog, the capability owners and the Grammar contract (catalog-gate.ts). Runtime only. */
export const checkCatalogVerb = defineVerb({
    path: ["check", "catalog"],
    runtimeOnly: true,
    summary: "judge the HFS catalog, the capability owners and the Grammar contract: every code a slot names and every path a law cites resolves, one code has one rule, one capability one owner (a gap exits 1)",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-catalog",
    flags: {},
    run: (context) => {
        const root = harnessRootOf(context.cwd)
        if (!existsSync(join(catalogDir(root), "slot"))) throw new Refusal("CATALOG_NOT_FOUND", `no packages/hfs/catalog/slot under ${root}`)
        const gaps = judgeCatalog(root)
        const head = gaps.length === 0 ? "green: the catalog has no gap" : `red: ${String(gaps.length)} gap(s) of the catalog`
        const mend = gaps.length === 0 ? [] : ["how to mend a rule, its check and its message: CONTRIBUTING.md#a-rule-or-a-check"]
        const lines = [head, ...gaps.map((item) => `${item.code}: ${item.detail}`), ...mend]
        return Promise.resolve({ data: { verdict: gaps.length === 0 ? "green" : "gap", gaps }, message: lines.join("\n"), exitCode: gaps.length === 0 ? 0 : 1 })
    },
})
