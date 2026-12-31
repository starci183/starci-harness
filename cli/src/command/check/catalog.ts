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
    summary: "judge the HFS catalog, the capability owners and the Grammar contract: every slot's rule code and every enforcer of a rule resolve, one condition has one rule, one capability one owner (a gap exits 1)",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-catalog",
    flags: {},
    run: (context) => {
        const root = harnessRootOf(context.cwd)
        if (!existsSync(join(catalogDir(root), "slot"))) throw new Refusal("CATALOG_NOT_FOUND", `no packages/hfs/catalog/slot under ${root}`)
        const gate = judgeCatalog(root)
        const planned = gate.planned.length === 0 ? [] : [`planned enforcers only: ${gate.planned.map((rule) => `${rule.id} (${rule.enforcers.join(", ")})`).join("; ")}`]
        const head = gate.red.length === 0 ? "green: the catalog has no gap" : `red: ${String(gate.red.length)} gap(s) of the catalog`
        const mend = gate.red.length === 0 ? [] : ["how to mend a rule, its check and its message: CONTRIBUTING.md#a-rule-or-a-check"]
        const lines = [head, ...gate.red.map((item) => `${item.code}: ${item.detail}`), ...mend, ...planned]
        return Promise.resolve({ data: { verdict: gate.red.length === 0 ? "green" : "gap", gaps: gate.red, planned: gate.planned }, message: lines.join("\n"), exitCode: gate.red.length === 0 ? 0 : 1 })
    },
})
