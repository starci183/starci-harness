import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { repositoryRoot } from "../../shared/git.js"
import { formatTable } from "../../shared/output.js"
import { defineVerb } from "../../shared/verb.js"
import { PORT, registryUrl } from "../../core/deps/local-registry.js"
import { publishDev } from "../../shared/packages/dev-publish.js"
import type { DevPublishData } from "../../shared/packages/dev-publish.js"

export { PIN_FIELDS } from "../../core/deps/publish-pins.js"

/** The report of a dev publish. Pure. */
export const devPublishMessage = (data: DevPublishData): string => {
    if (data.mode === "unchanged") return `the dev line is already published at ${data.head.slice(0, 10)}; devSync.local: ${data.local.join(", ") || "(empty)"}`
    const table = formatTable([["PACKAGE", "COMMITTED", "DEV BUILD", "WHY"], ...data.rows.map((row) => [row.package, row.committed, row.version, row.why])])
    const what = data.mode === "publish" ? `published ${String(data.published.length)} dev build(s) to ${registryUrl(PORT)}${data.published.length > 0 ? `: ${data.published.join(", ")}` : ""}` : `${String(data.rows.length)} dev build(s) to publish (plan only, add --execute)`
    return [
        `measured from ${data.since === null ? "nothing (every package)" : data.since.slice(0, 10)} to ${data.head.slice(0, 10)}`,
        table,
        what,
        ...(data.failed.length > 0 ? [`FAILED ${String(data.failed.length)} dev build(s), not published (the record stays at the last complete publish, so the next run makes them again):`, ...data.failed.map((failure) => `  ${failure.package}@${failure.version}: ${failure.reason}`)] : []),
        ...(data.dropped.length > 0 ? [`dropped from devSync.local (npm serves their release): ${data.dropped.join(", ")}`] : []),
        `devSync.local${data.mode === "publish" ? "" : " would be"}: ${data.local.join(", ") || "(empty)"}`,
    ].join("\n")
}

/**
 * `starci npm publish-dev`: the dev line of the harness on this machine's registry. A harness landing runs it, and a hand run does the same: dry
 * until --execute, idempotent.
 */
export const npmPublishDevVerb = defineVerb({
    path: ["npm", "publish-dev"],
    summary: "publish the harness's dev line to the registry on this machine: every package changed since the last dev publish (or --since) and every package that pins one of them, each as X.Y.Z-dev.N (the next release, N monotonic), its publish copy pinning the dev builds exactly (no committed file changes); then devSync.local of the local settings names exactly those versions; dry until --execute, a rerun at the same head changes nothing",
    effect: "host",
    roles: ["owner", "release", "coordinator", "lead", "worker", "agent"],
    schema: "starci/npm-publish-dev",
    flags: {
        execute: { kind: "boolean", summary: "build, publish and write devSync.local (default: print the plan only)" },
        since: { kind: "string", summary: "measure the change from this commit (default: the last dev publish of this machine, else where HEAD forks from origin/main)" },
        cwd: { kind: "string", summary: "the harness checkout at the dev commit to publish (default: the checkout of the working directory)" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(resolve(flags.cwd ?? context.cwd))
        if (!existsSync(join(root, "packages"))) throw new Refusal("PUBLISH_LOCAL_NOT_HARNESS", `${root} holds no packages/`)
        const data = await publishDev({ root, since: flags.since, execute: flags.execute, say: context.progress })
        return { data, message: devPublishMessage(data), ...(data.failed.length > 0 ? { exitCode: 1 } : {}) }
    },
})
