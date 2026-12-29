import { assertNothingOwed } from "../../shared/lane/owed-check.js"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureNpm } from "../../shared/exec.js"
import { captureGit, isAncestor, refExists, repositoryRoot, resolveSha, trackedChanges } from "../../shared/git.js"
import { formatTable } from "../../shared/output.js"
import { defineVerb } from "../../shared/verb.js"
import { requireCiGreen } from "../../shared/check/ci.js"
import { NPMJS_FLAGS } from "../../shared/local-refs.js"
import { assertCliLoads, CLI_DIR } from "../../shared/packages/pack-loads.js"
import { packStamped, stampArchive, tarballName } from "../../shared/packages/pack-stamped.js"
import { assertCliPins, STACK_PINS } from "../../shared/check/cli-pins.js"
import { listPackages } from "../../shared/workspace.js"
import type { WorkspacePackage } from "../../shared/workspace.js"
import { inOrder } from "../../shared/sequential.js"
import { FOLLOW_FILES } from "../../shared/release/affected.js"
import { BACK_MERGE_STEP } from "./back-merge-step.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { meetsPin } from "../../shared/release/pin-range.js"
import { peerSkews } from "../../shared/release/peer-range.js"
import { shapeFindings, trainGaps } from "../../shared/release/publish-shape.js"
import { stackPinVersions, unservedPins } from "./pin-served.js"
import { askTheWorld, planOf, refusedLine } from "../../shared/release/version-questions.js"
import type { PlanRow, PublishQuestions } from "../../shared/release/version-questions.js"

interface PublishData {
    readonly mode: "plan" | "publish"
    readonly rows: readonly PlanRow[]
    readonly published: readonly string[]
}

const onRegistry = async (pkg: WorkspacePackage, cwd: string): Promise<boolean> => {
    const view = await captureNpm(["view", `${pkg.name}@${pkg.version}`, "version", ...NPMJS_FLAGS], cwd)
    return view.exitCode === 0 && view.stdout.trim() === pkg.version
}

/** How long a published version may take to become readable: the registry answers a fresh version only after a delay. */
const REGISTRY_SETTLE_MS = 900_000
const REGISTRY_POLL_MS = 10_000

/** True once the registry serves the package's version, polled until REGISTRY_SETTLE_MS has passed. */
const settledOnRegistry = async (pkg: WorkspacePackage, root: string, deadline: number): Promise<boolean> => {
    if (await onRegistry(pkg, root)) return true
    if (Date.now() >= deadline) return false
    await new Promise((done) => setTimeout(done, REGISTRY_POLL_MS))
    return settledOnRegistry(pkg, root, deadline)
}

/** What one `npm publish` said: its `+ name@version` line, or all it said when that line is missing, so an accepted publish never reads like a silent one. */
export const npmSaid = (run: { readonly stdout: string; readonly stderr: string }): string => {
    const lines = `${run.stdout}\n${run.stderr}`.split("\n").map((line) => line.trim()).filter((line) => line !== "")
    const accepted = lines.find((line) => line.startsWith("+ "))
    return accepted ?? `npm exited 0 and printed no "+" line: ${lines.slice(-20).join(" | ")}`
}

/** What became of one row's `npm publish`: the failure line when it was refused, else what npm said, and all of it for a row npm never serves. */
interface Sent {
    readonly failure?: string
    readonly said?: string
    readonly output?: string
}

/**
 * Packs one row in its folder (its lifecycle scripts run there), stamps the source digest of the commit into the tarball's manifest (`packStamped`: the key the check cache
 * reads, equal for this build and the local-registry build of one source) and runs `npm publish` on it; the failure line when npm refuses it, else what npm said. Reading it back is the batch's (settleBatch).
 */
const publishRow = async (pkg: WorkspacePackage, row: PlanRow, root: string, tarballs: string | undefined): Promise<Sent> => {
    // Provenance needs a CI identity (GitHub Actions OIDC): CI's publish job signs every tarball, Debug's fallback from a workstation goes without it.
    const provenance = process.env.GITHUB_ACTIONS === "true" ? ["--provenance"] : ["--provenance=false"]
    const scratch = mkdtempSync(join(tmpdir(), "starci-publish-"))
    try {
        const gitHead = await resolveSha(root, "HEAD")
        const name = `stamped-${row.version}.tgz`
        const prebuilt = tarballs === undefined ? undefined : join(tarballs, tarballName(row.package, row.version))
        // A tarball CI packed after the package's tests is published as it is (stamped, not rebuilt); a package no test job packed is packed here.
        const tarball = prebuilt !== undefined && existsSync(prebuilt) ? await stampArchive({ pkg, root, archive: prebuilt, scratch, name, gitHead }) : await packStamped({ pkg, root, scratch, name, gitHead })
        if (row.dir === CLI_DIR) await assertCliLoads({ tarball, name: row.package, dir: pkg.dir, registry: NPMJS_FLAGS })
        const run = await captureNpm(["publish", tarball, "--tag", row.distTag, ...provenance, ...NPMJS_FLAGS], scratch)
        if (run.exitCode !== 0) return { failure: `${row.package}@${row.version}: ${(run.stderr || run.stdout).split("\n").slice(-3).join(" ")}` }
        return { said: npmSaid(run), output: `${run.stdout}\n${run.stderr}`.trim() }
    } catch (error: unknown) {
        return { failure: `${row.package}@${row.version}: ${error instanceof Error ? error.message.split("\n").slice(-3).join(" ") : "packing failed"}` }
    } finally {
        rmSync(scratch, { recursive: true, force: true })
    }
}

/** How many `npm publish` run at once: npm accepts a package before its dependency is readable, so independent tarballs go up together. */
export const PUBLISH_CONCURRENCY = 4

/** Runs `work` on every item, at most `limit` at once, in the order the items are given (a worker takes the next one when it is free). */
export const pooled = async <T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> => {
    let next = 0
    const worker = async (): Promise<void> => {
        while (next < items.length) {
            const item = items[next]
            next += 1
            if (item !== undefined) await work(item)
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

interface BatchOutcome {
    readonly published: readonly string[]
    readonly failed: readonly string[]
    readonly unconfirmed: readonly string[]
}

/**
 * Publishes a batch, then reads it back. Each row gets its own `npm publish`, up to PUBLISH_CONCURRENCY at once, taken in order (a dependency before its dependent;
 * npm does not need the dependency readable to accept the dependent), and one refusal holds back only that row. Then every
 * published row is polled at once against one shared deadline, so the registry's delay is paid once per batch, not once per package.
 */
const settleBatch = async (rows: readonly PlanRow[], packages: readonly WorkspacePackage[], root: string, tarballs: string | undefined, say: (line: string) => void): Promise<BatchOutcome> => {
    const failed: string[] = []
    const sent: { readonly row: PlanRow; readonly pkg: WorkspacePackage; readonly output: string }[] = []
    await pooled(rows, PUBLISH_CONCURRENCY, async (row) => {
        const pkg = packages.find((candidate) => candidate.name === row.package)
        if (pkg === undefined) return
        const { failure, said, output } = await publishRow(pkg, row, root, tarballs)
        if (failure !== undefined) {
            failed.push(failure)
            return
        }
        say(`${row.package}@${row.version}: ${said ?? ""}`)
        sent.push({ row, pkg, output: output ?? "" })
    })
    const deadline = Date.now() + REGISTRY_SETTLE_MS
    const read = await Promise.all(sent.map(async ({ row, pkg, output }) => ({ name: `${row.package}@${row.version}`, output, served: await settledOnRegistry(pkg, root, deadline) })))
    for (const item of read) if (!item.served) say(`${item.name}: not served; npm publish had said:\n${item.output}`)
    return { published: read.filter((item) => item.served).map((item) => item.name), failed, unconfirmed: read.filter((item) => !item.served).map((item) => item.name) }
}

/**
 * The package held for the second phase: the CLI. Every CI job installs it from its lockfile, which can name only versions npm
 * already serves, so it is published after the siblings, as its commit stands: its @starci requirements and lockfile at their
 * stack pins (assertCliPins), each a version npm serves (judgeRequires).
 */
const HELD_DIR = CLI_DIR

/**
 * Publishes the due rows: the siblings as one batch, then the held CLI at its pins once npm serves them (its lockfile installs
 * from npm). Every row gets its attempt; the refusal afterwards names each one npm refused or never served, and a rerun
 * publishes what is left.
 */
const publishDue = async (due: readonly PlanRow[], packages: readonly WorkspacePackage[], root: string, published: string[], tarballs: string | undefined, say: (line: string) => void): Promise<void> => {
    const siblings = await settleBatch(due.filter((row) => row.dir !== HELD_DIR), packages, root, tarballs, say)
    published.push(...siblings.published)
    const held = due.filter((row) => row.dir === HELD_DIR)
    const blocked = siblings.failed.length > 0 || siblings.unconfirmed.length > 0
    if (held.length > 0 && !blocked) assertCliPins(root)
    const cli = held.length > 0 && !blocked ? await settleBatch(held, packages, root, undefined, say) : { published: [], failed: [], unconfirmed: [] }
    published.push(...cli.published)
    const failed = [...siblings.failed, ...cli.failed]
    const unconfirmed = [...siblings.unconfirmed, ...cli.unconfirmed]
    if (failed.length > 0) throw new Refusal("PUBLISH_FAILED", `npm publish failed: ${failed.join("; ")}${held.length > 0 && blocked ? "; the CLI waits for its siblings" : ""}`)
    if (unconfirmed.length > 0) throw new Refusal("PUBLISH_NOT_CONFIRMED", `not readable on the registry ${String(REGISTRY_SETTLE_MS / 1000)} s after publishing: ${unconfirmed.join(", ")}`)
}

/** The due rows in publication order: a row after every due sibling it requires, so a dependency reaches npm before its dependent, and the held CLI last. */
const publicationOrder = (due: readonly PlanRow[], packages: readonly WorkspacePackage[]): PlanRow[] => {
    const requires = (row: PlanRow): readonly string[] => Object.keys(packages.find((pkg) => pkg.name === row.package)?.requires ?? {})
    const ordered: PlanRow[] = []
    const visit = (row: PlanRow, path: readonly string[]): void => {
        if (ordered.includes(row) || path.includes(row.package)) return
        for (const name of requires(row)) {
            const sibling = due.find((candidate) => candidate.package === name)
            if (sibling !== undefined) visit(sibling, [...path, row.package])
        }
        ordered.push(row)
    }
    for (const row of due) visit(row, [])
    return [...ordered.filter((row) => row.dir !== HELD_DIR), ...ordered.filter((row) => row.dir === HELD_DIR)]
}

const versionOnRegistry = async (name: string, version: string, cwd: string): Promise<boolean> => {
    const view = await captureNpm(["view", `${name}@${version}`, "version", ...NPMJS_FLAGS], cwd)
    return view.exitCode === 0 && view.stdout.trim() === version
}

/**
 * Refuses a plan that would publish a package against a sibling it does not ship with. A package due in this run requires every
 * sibling it names (dependencies and peerDependencies) at that sibling's version at this commit, on npm or due in the same run,
 * never private; the dependency and the version move in one commit. The held CLI instead requires each sibling at a version npm
 * already serves (its lockfile installs from npm); that it is the sibling's stack pin is judged in the CLI's own phase
 * (assertCliPins), so a CLI waiting on a sibling never holds the packages that sibling is published with.
 */
const judgeRequires = async (rows: readonly PlanRow[], packages: readonly WorkspacePackage[], root: string): Promise<void> => {
    await inOrder(rows.filter((candidate) => candidate.action === "publish"), async (row) => {
        const requires = packages.find((pkg) => pkg.name === row.package)?.requires ?? {}
        await inOrder(Object.entries(requires), async ([name, spec]) => {
            const sibling = rows.find((candidate) => candidate.package === name)
            if (sibling === undefined) return
            if (sibling.action === "private") throw new Refusal("RELEASE_DEPENDENCY_UNPUBLISHED", `${row.package}@${row.version} requires ${name}@${spec}, which is private: it is neither on npm nor published by this run`)
            if (sibling.action === "unchanged") throw new Refusal("RELEASE_DEPENDENCY_UNPUBLISHED", `${row.package}@${row.version} requires ${name}@${spec}, which npm does not serve and this run does not publish: ${sibling.reason}`)
            if (row.dir === HELD_DIR) {
                if (!(await versionOnRegistry(name, spec, root))) {
                    throw new Refusal("RELEASE_DEPENDENCY_SKEW", `${row.package}@${row.version} requires ${name}@${spec}, which npm does not serve; the CLI installs its siblings from npm, so it moves to ${sibling.version} once npm serves it`)
                }
                return
            }
            // A same-minor range (`~0.21.38`, the Grammar family) is met by any patch of it at this commit; every other requirement is exact.
            if (!meetsPin(spec, sibling.version)) {
                throw new Refusal("RELEASE_DEPENDENCY_SKEW", `${row.package}@${row.version} requires ${name} ${spec}, but ${sibling.dir} is ${sibling.version} at this commit; set the requirement to ${sibling.version} in the commit that raises ${row.package}`)
            }
        })
    })
}

/** The rows that are not simply on npm, as a table: what `release promote` and `release publish` print (package, version, action, reason). */
export const planTable = (rows: readonly PlanRow[]): string => {
    const shown = rows.filter((row) => row.action !== "published" && row.action !== "private")
    if (shown.length === 0) return "no package to publish; every version is on npm with the content it holds here"
    return formatTable([["PACKAGE", "VERSION", "ACTION", "REASON"], ...shown.map((row) => [row.package, row.version, row.action, row.reason])])
}

/**
 * The plan judgement of CI's publish step, one function for `release publish` and `release promote`: every package's row, the
 * sibling requirements of each due package, the stack pins (each a version npm serves or this run publishes, and no peer range that excludes a pinned or published sibling), and the packages whose number npm serves with other content.
 */
export const judgePlan = async (root: string, packages: readonly WorkspacePackage[], ask: PublishQuestions = askTheWorld(root)): Promise<PlanRow[]> => {
    const rows = await planOf(ask, packages)
    await judgeRequires(rows, packages, root)
    const pins = stackPinVersions(root)
    const unserved = await unservedPins(rows, pins, (name, version) => versionOnRegistry(name, version, root))
    const shaped = shapeFindings(packages)
    if (shaped.length > 0) throw new Refusal("RELEASE_PUBLISH_SHAPE", `a publishable package ships a requirement an installer cannot follow: ${shaped.join("; ")}`)
    const skewed = peerSkews(rows, packages, pins)
    if (skewed.length > 0) throw new Refusal("RELEASE_PEER_RANGE_EXCLUDES_PIN", `a peer range excludes the version an app installs: ${skewed.join("; ")}; raise the peer range in the commit that raises the pin, or the pin to a version the peer admits`)
    if (unserved.length > 0) throw new Refusal("RELEASE_PIN_UNPUBLISHED", `${STACK_PINS} pins ${unserved.join(", ")}: npm does not serve it and this run does not publish it, so an app cannot install the pinned set; pin the version the package folder holds, or the one npm serves`)
    const refused = rows.filter((row) => row.action === "refused")
    if (refused.length > 0) {
        const named = refused.map(refusedLine)
        throw new Refusal("RELEASE_VERSION_NOT_BUMPED", `already on npm, yet changed: ${named.join("; ")}; raise each version in its package.json and add its CHANGELOG entry (contexts/update/harness/change-code.yaml)\n${planTable(rows)}`)
    }
    return rows
}

/**
 * Whether `head` is a commit on the remote main, or the one cli-follow commit directly on its tip: publish.yml commits the CLI's move onto
 * the pins (its manifest, lockfile and changelog, nothing else), publishes the CLI from that commit and only then pushes it, so that its
 * own ci run finds the version already on npm.
 */
export const onMainOrFollowsIt = async (root: string, head: string): Promise<boolean> => {
    if (await isAncestor(root, head, "origin/main")) return true
    const tip = await resolveSha(root, "origin/main")
    const parent = await captureGit(["rev-parse", `${head}^`], root)
    if (parent.exitCode !== 0 || parent.stdout.trim() !== tip) return false
    const files = await captureGit(["diff", "--name-only", "--no-renames", "-z", tip, head], root)
    const changed = files.stdout.split("\0").filter((file) => file !== "")
    return files.exitCode === 0 && changed.length > 0 && changed.every((file) => FOLLOW_FILES.has(file))
}

/**
 * `starci release publish`: plans which package versions are missing from npm and judges the plan (each due package requires its
 * siblings at their versions here, published or due; no package has other content than npm serves under its number); with
 * --execute it publishes them, a dependency before its dependent, from a clean commit on the remote main and reads each back. CI's
 * publish workflow (publish.yml) runs it for every ci run of a push to main; from a workstation it is Debug's fallback.
 */
export const releasePublishVerb = defineVerb({
    path: ["release", "publish"],
    summary: "plan the npm publication of every package version not yet on the registry; --execute performs it and reads each back",
    effect: "publish",
    roles: ["owner", "release"],
    schema: "starci/release-publish",
    flags: {
        execute: { kind: "boolean", summary: "perform the plan (default: a dry run that prints it only)" },
        package: { kind: "list", summary: "only these packages (a folder or name; repeat for several, published as one batch)" },
        tarballs: { kind: "string", summary: "a folder of `npm pack` tarballs (name-version.tgz) to publish as they are, stamped, instead of packing the package again; a package without one is packed here" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        const all = listPackages(root)
        const named = flags.package
        const packages = all.filter((pkg) => named.length === 0 || named.includes(pkg.relativeDir) || named.includes(pkg.name))
        const unknown = named.filter((name) => !all.some((pkg) => pkg.relativeDir === name || pkg.name === name))
        if (unknown.length > 0 || packages.length === 0) throw new Refusal("RELEASE_PACKAGE_UNKNOWN", `no package matches ${unknown.length > 0 ? unknown.join(", ") : "this repository"}`)
        const everyRow = await judgePlan(root, all)
        const rows = everyRow.filter((row) => packages.some((pkg) => pkg.name === row.package))
        const due = publicationOrder(rows.filter((row) => row.action === "publish"), all)
        const gaps = trainGaps(due.map((row) => ({ package: row.package, action: row.action })), everyRow.map((row) => ({ package: row.package, action: row.action })), all)
        if (gaps.length > 0) throw new Refusal("RELEASE_SIBLING_NOT_IN_TRAIN", `${gaps.join("; ")}; publish them in one run (name the sibling too, or name none)`)
        // The CLI's own phase (CI's publish run plans it alone): a due CLI is judged at its stack pins before it is planned.
        if (packages.every((pkg) => pkg.relativeDir === HELD_DIR) && due.length > 0) assertCliPins(root)
        const published: string[] = []
        if (flags.execute && due.length > 0) {
            const dirty = await trackedChanges(root)
            if (dirty.length > 0) throw new Refusal("PUBLISH_DIRTY_TREE", "publish from a clean tree: the archive must equal the commit")
            await captureGit(["fetch", "--quiet", "origin", "main"], root)
            const head = await resolveSha(root, "HEAD")
            if (!(await refExists(root, "origin/main")) || !(await onMainOrFollowsIt(root, head))) {
                throw new Refusal("PUBLISH_NOT_ON_REMOTE_MAIN", "push the commit first (starci release promote --execute); a published version must come from a commit on main")
            }
            await assertNothingOwed(root, head, "npm")
            await requireCiGreen(context, root, "release.publish", head)
            await publishDue(due, all, root, published, flags.tarballs, context.progress)
        }
        const data: PublishData = { mode: flags.execute ? "publish" : "plan", rows, published }
        const table = formatTable([["PACKAGE", "VERSION", "TAG", "ACTION", "REASON"], ...rows.map((row) => [row.package, row.version, row.distTag, row.action, row.reason])])
        const summary = flags.execute ? `published ${String(published.length)} package(s)` : `${String(due.length)} to publish (plan only; add --execute)`
        // On the harness, main moved: the train's back-merge brings it (and the cli-follow commit publish.yml may add) into dev.
        const next = flags.execute && isHarnessCheckout(root) ? `\n${BACK_MERGE_STEP}` : ""
        return { data, message: `${table}\n${summary}${next}` }
    },
})
