import { catalogRows, describeCatalog, testable, testCatalog } from "../../harness/host-config/catalog-test.js"
import { loadCatalog } from "../../harness/host-config/catalog.js"
import { hostImages } from "../../harness/host-config/host.js"
import { locateOps } from "../../harness/ops.js"
import { resolveImages } from "../../harness/vps/policy.js"
import { UsageError } from "../../shared/errors.js"
import type { VerbResult } from "../../shared/verb.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"

/**
 * `starci host catalog list|test` (contexts/harness/host-config.md "The addon catalog"): the catalog of ops/host-config/catalog, and the
 * install test of its entries in a throwaway docker:dind or rancher/k3s sandbox on this machine's docker. Never a real host.
 */
export const hostCatalogVerb = defineVerb({
    path: ["host", "catalog"],
    summary: "`catalog list`: the addon catalog (ops/host-config/catalog: 13 categories, each tool's platforms, install, pinned version, limits and UI host); `catalog test --id <id> | --all`: deploy entries with what they require into a throwaway docker:dind (swarm, docker) or rancher/k3s (k3s) sandbox on this machine's docker, judge them running, and remove the sandbox; never a real host",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/host-catalog@1",
    flags: {
        action: { kind: "string", summary: "list | test", required: true, positional: true },
        id: { kind: "list", summary: "a catalog entry to test (repeat)" },
        all: { kind: "boolean", summary: "test every entry the catalog installs itself (stack, containers, helm, manifest)" },
        category: { kind: "string", summary: "only this category (list and --all)" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const opsDir = locateOps()
        const catalog = loadCatalog(opsDir)
        const images = hostImages(opsDir, catalog)
        const pins = images.pins ?? {}
        const inCategory = (id: string): boolean => flags.category === undefined || catalog.entries[id]?.category === flags.category
        if (flags.action === "list") {
            const rows = catalogRows(catalog, pins).filter((row) => inCategory(row.id))
            return { data: { rows }, message: describeCatalog(rows) }
        }
        if (flags.action !== "test") throw new UsageError("starci host catalog takes list or test")
        const ids = flags.all ? Object.values(catalog.entries).filter((entryValue) => testable(entryValue) && inCategory(entryValue.id)).map((entryValue) => entryValue.id) : flags.id
        if (ids.length === 0) throw new UsageError("starci host catalog test takes --id <entry> (repeat) or --all")
        const sandbox = resolveImages({ dind: { image: "docker", pin: "host-dind" }, k3s: { image: "rancher/k3s", pin: "host-k3s" } }, opsDir)
        const results = await testCatalog(catalog, ids, pins, sandbox, context.cwd, context.progress)
        const red = results.some((result) => result.outcome === "fail")
        return { data: { results }, message: results.map((result) => `  ${result.outcome.padEnd(7)} ${result.id}: ${result.detail}`).join("\n"), ...(red ? { exitCode: 1 } : {}) }
    },
})
