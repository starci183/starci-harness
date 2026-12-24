import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureNpm } from "../../shared/exec.js"
import { captureGit, currentBranch, isAncestor, refExists, repositoryRoot, resolveSha, trackedChanges } from "../../shared/git.js"
import { assertMayPushBranch } from "../pkg/edit.js"
import { formatTable } from "../../shared/output.js"
import { defineVerb } from "../../shared/verb.js"
import { requireCiGreen } from "../check/ci.js"
import { NPMJS_FLAGS } from "../../shared/local-refs.js"
import { assertCliLoads, CLI_DIR } from "../deps/pack-loads.js"
import { packStamped, stampArchive, tarballName } from "../deps/pack-stamped.js"
import { npmCopy, npmTagged } from "../deps/npm-copy.js"
import type { NpmCopy, TaggedCopy } from "../deps/npm-copy.js"
import { contentDigest, unshipped } from "../deps/packages.js"
import { assertCliPins, STACK_PINS } from "../check/cli-pins.js"
import { listPackages } from "../../shared/workspace.js"
import type { WorkspacePackage } from "../../shared/workspace.js"
import { inOrder } from "../../shared/sequential.js"
import { FOLLOW_FILES } from "./affected.js"
import { BACK_MERGE_STEP } from "./back-merge-step.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { meetsPin } from "./pin-range.js"
import { judgeContent, nextVersion } from "./publish-judge.js"
import type { Action } from "./publish-judge.js"
import { peerSkews } from "./peer-range.js"
import { shapeFindings, trainGaps } from "./publish-shape.js"
import { stackPinVersions, unservedPins } from "./pin-served.js"

export interface PlanRow {
    readonly package: string
    readonly version: string
    readonly dir: string
    readonly distTag: string
    readonly action: Action
    /** Why the row has its action, in a sentence (publish-judge.ts judgeContent). */
    readonly reason: string
    /** The finding code of an `unchanged` row. */
    readonly code?: string
    /** The npm copy of this version has no content digest, so only its commit can show a change (judgeBumped). */
    readonly legacy?: boolean
}

interface PublishData {
    readonly mode: "plan" | "publish"
    readonly rows: readonly PlanRow[]
    readonly published: readonly string[]
}

/** The npm dist-tag of a version: its prerelease id (1.0.0-alpha.3 -> alpha), else latest. */
export const distTagOf = (version: string): string => /^\d+\.\d+\.\d+-([A-Za-z]+)/.exec(version)?.[1] ?? "latest"

const onRegistry = async (pkg: WorkspacePackage, cwd: string): Promise<boolean> => {
    const view = await captureNpm(["view", `${pkg.name}@${pkg.version}`, "version", ...NPMJS_FLAGS], cwd)
    return view.exitCode === 0 && view.stdout.trim() === pkg.version
}

/** What judging a package asks of the world; the specs replace it. */
export interface PublishQuestions {
    /** The copy npm serves of `name@version`, undefined when it does not. */
    readonly served: (name: string, version: string) => Promise<NpmCopy | undefined>
    /** The newest version npm serves under a dist-tag. */
    readonly tagged: (name: string, tag: string) => Promise<TaggedCopy | undefined>
    /** The content digest of the package folder at this commit (packages.ts contentDigest). */
    readonly content: (pkg: WorkspacePackage) => Promise<string>
}

export const askTheWorld = (root: string): PublishQuestions => ({
    served: (name, version) => npmCopy(root, name, version),
    tagged: (name, tag) => npmTagged(root, name, tag),
    content: (pkg) => contentDigest(root, pkg.relativeDir),
})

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

/**
 * Packs one row in its folder (its lifecycle scripts run there), stamps the source digest of the commit into the tarball's manifest (`packStamped`: the key the check cache
 * reads, equal for this build and the local-registry build of one source) and runs `npm publish` on it; the failure line when npm refuses it. Reading it back is the batch's (settleBatch).
 */
const publishRow = async (pkg: WorkspacePackage, row: PlanRow, root: string, tarballs: string | undefined): Promise<string | undefined> => {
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
        return run.exitCode === 0 ? undefined : `${row.package}@${row.version}: ${(run.stderr || run.stdout).split("\n").slice(-3).join(" ")}`
    } catch (error: unknown) {
        return `${row.package}@${row.version}: ${error instanceof Error ? error.message.split("\n").slice(-3).join(" ") : "packing failed"}`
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
const settleBatch = async (rows: readonly PlanRow[], packages: readonly WorkspacePackage[], root: string, tarballs: string | undefined): Promise<BatchOutcome> => {
    const failed: string[] = []
    const sent: { readonly row: PlanRow; readonly pkg: WorkspacePackage }[] = []
    await pooled(rows, PUBLISH_CONCURRENCY, async (row) => {
        const pkg = packages.find((candidate) => candidate.name === row.package)
        if (pkg === undefined) return
        const refusal = await publishRow(pkg, row, root, tarballs)
        if (refusal === undefined) sent.push({ row, pkg })
        else failed.push(refusal)
    })
    const deadline = Date.now() + REGISTRY_SETTLE_MS
    const read = await Promise.all(sent.map(async ({ row, pkg }) => ({ name: `${row.package}@${row.version}`, served: await settledOnRegistry(pkg, root, deadline) })))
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
const publishDue = async (due: readonly PlanRow[], packages: readonly WorkspacePackage[], root: string, published: string[], tarballs: string | undefined): Promise<void> => {
    const siblings = await settleBatch(due.filter((row) => row.dir !== HELD_DIR), packages, root, tarballs)
    published.push(...siblings.published)
    const held = due.filter((row) => row.dir === HELD_DIR)
    const blocked = siblings.failed.length > 0 || siblings.unconfirmed.length > 0
    if (held.length > 0 && !blocked) assertCliPins(root)
    const cli = held.length > 0 && !blocked ? await settleBatch(held, packages, root, undefined) : { published: [], failed: [], unconfirmed: [] }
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

/** The shipped files of the package folder `dir` that differ between `from` and HEAD; undefined when git cannot diff from `from`. */
const shippedChanges = async (root: string, from: string, dir: string): Promise<string[] | undefined> => {
    const diff = await captureGit(["diff", "--name-only", "--no-renames", "-z", from, "HEAD", "--", dir], root)
    if (diff.exitCode !== 0) return undefined
    return diff.stdout.split("\0").filter((path) => path !== "" && !unshipped(path.slice(dir.length + 1)))
}

/** The commit npm recorded for a published version (its `gitHead`), when this repository's history holds it. */
const publishedFrom = async (row: PlanRow, root: string): Promise<string | undefined> => {
    const view = await captureNpm(["view", `${row.package}@${row.version}`, "gitHead", ...NPMJS_FLAGS], root)
    const sha = view.stdout.trim()
    if (view.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(sha)) return undefined
    return (await isAncestor(root, sha, "HEAD")) ? sha : undefined
}

/**
 * The packages whose version is on npm from before packages carried a content digest, and whose shipped files changed since: the legacy judgement, by the commit npm recorded.
 * It stays for those copies only, because nothing else says what they shipped; once a package is published with `starciContent`, the digest answers (judgeContent) and the commit
 * is never asked. The packages judged are those changed since `base` (CI's plan base; empty: every package); each is compared with the commit npm recorded for its published version,
 * else with `base`; a package neither can measure is not judged. The reason of each stale package, by name.
 */
const judgeBumped = async (rows: readonly PlanRow[], root: string, base: string): Promise<Map<string, string>> => {
    const from = base.trim() === "" ? undefined : await resolveSha(root, base.trim()).catch(() => undefined)
    const stale = await Promise.all(
        rows
            .filter((row) => row.action === "published" && row.legacy === true && row.dir !== ".")
            .map(async (row): Promise<readonly [string, string] | undefined> => {
                if (from !== undefined && (await shippedChanges(root, from, row.dir))?.length === 0) return undefined
                const since = (await publishedFrom(row, root)) ?? from
                if (since === undefined) return undefined
                const changed = await shippedChanges(root, since, row.dir)
                if (changed === undefined || changed.length === 0) return undefined
                return [row.package, `${row.dir}: ${changed.slice(0, 3).join(", ")}${changed.length > 3 ? ", ..." : ""} changed since ${since.slice(0, 9)}; raise it to ${nextVersion(row.version)}`]
            }),
    )
    return new Map(stale.filter((line): line is readonly [string, string] => line !== undefined))
}

/** The row of each package of `chosen` (default: all), judged among `packages`, which name its dependents. */
const planOf = async (packages: readonly WorkspacePackage[], ask: PublishQuestions, chosen: readonly WorkspacePackage[] = packages): Promise<PlanRow[]> =>
    Promise.all(
        chosen.map(async (pkg): Promise<PlanRow> => {
            const row = { package: pkg.name, version: pkg.version, dir: pkg.relativeDir, distTag: distTagOf(pkg.version) }
            if (pkg.private) return { ...row, action: "private", reason: "private, never published" }
            const served = await ask.served(pkg.name, pkg.version)
            // The repository's own package (dir ".") has no folder of its own to digest: on npm or not is all that is said of it.
            if (pkg.relativeDir === ".") return served === undefined ? { ...row, action: "publish", reason: "version not on npm" } : { ...row, action: "published", reason: "on npm" }
            const dependents = packages.filter((other) => !other.private && other.name !== pkg.name && other.requires[pkg.name] !== undefined).map((other) => other.name)
            const verdict = judgeContent({ name: pkg.name, version: pkg.version, content: await ask.content(pkg), served, tagged: served === undefined ? await ask.tagged(pkg.name, row.distTag) : undefined, dependents })
            return { ...row, ...verdict }
        }),
    )

/** The rows that are not simply on npm, as a table: what `release push` and `release publish` print (package, version, action, reason). */
export const planTable = (rows: readonly PlanRow[]): string => {
    const shown = rows.filter((row) => row.action !== "published" && row.action !== "private")
    if (shown.length === 0) return "no package to publish; every version is on npm with the content it holds here"
    return formatTable([["PACKAGE", "VERSION", "ACTION", "REASON"], ...shown.map((row) => [row.package, row.version, row.action, row.reason])])
}

/** The rows with each legacy package that changed under its published number (judgeBumped) marked `refused`: from here on a `refused` row is a version to raise. */
const withStale = async (rows: readonly PlanRow[], root: string, base: string | undefined): Promise<PlanRow[]> => {
    const stale = base === undefined ? new Map<string, string>() : await judgeBumped(rows, root, base)
    return rows.map((row) => (stale.has(row.package) ? { ...row, action: "refused", reason: stale.get(row.package) ?? "" } : row))
}

/** The version step of judgePlan alone, for the packages of `chosen`: a `refused` row is changed content under a number already taken. The lane gate asks it (core/lane/version-gate.ts). */
export const judgeVersions = async (root: string, packages: readonly WorkspacePackage[], chosen: readonly WorkspacePackage[], base: string | undefined, ask: PublishQuestions): Promise<PlanRow[]> =>
    withStale(await planOf(packages, ask, chosen), root, base)

/** What a `refused` row says: the package, its number and why. */
export const refusedLine = (row: PlanRow): string => `${row.package}@${row.version}: ${row.reason}`

/**
 * The plan judgement of CI's publish step, one function for `release publish` and `release push`: every package's row, the
 * sibling requirements of each due package, the stack pins (each a version npm serves or this run publishes, and no peer range that excludes a pinned or published sibling), and with a base the packages changed since it that are already on npm.
 */
export const judgePlan = async (root: string, packages: readonly WorkspacePackage[], base: string | undefined, ask: PublishQuestions = askTheWorld(root)): Promise<PlanRow[]> => {
    const rows = await planOf(packages, ask)
    await judgeRequires(rows, packages, root)
    const pins = stackPinVersions(root)
    const unserved = await unservedPins(rows, pins, (name, version) => versionOnRegistry(name, version, root))
    const shaped = shapeFindings(packages)
    if (shaped.length > 0) throw new Refusal("RELEASE_PUBLISH_SHAPE", `a publishable package ships a requirement an installer cannot follow: ${shaped.join("; ")}`)
    const skewed = peerSkews(rows, packages, pins)
    if (skewed.length > 0) throw new Refusal("RELEASE_PEER_RANGE_EXCLUDES_PIN", `a peer range excludes the version an app installs: ${skewed.join("; ")}; raise the peer range in the commit that raises the pin, or the pin to a version the peer admits`)
    if (unserved.length > 0) throw new Refusal("RELEASE_PIN_UNPUBLISHED", `${STACK_PINS} pins ${unserved.join(", ")}: npm does not serve it and this run does not publish it, so an app cannot install the pinned set; pin the version the package folder holds, or the one npm serves`)
    const settled = await withStale(rows, root, base)
    const refused = settled.filter((row) => row.action === "refused")
    if (refused.length > 0) {
        const named = refused.map(refusedLine)
        throw new Refusal("RELEASE_VERSION_NOT_BUMPED", `already on npm, yet changed: ${named.join("; ")}; raise each version in its package.json and add its CHANGELOG entry\n${planTable(settled)}`)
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
 * siblings at their versions here, published or due; with `--base`, no package changed since it is on npm at its old version); with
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
        base: { kind: "string", summary: "refuse RELEASE_VERSION_NOT_BUMPED for a package changed since this commit (empty: any package) whose version is on npm" },
        tarballs: { kind: "string", summary: "a folder of `npm pack` tarballs (name-version.tgz) to publish as they are, stamped, instead of packing the package again; a package without one is packed here" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        if (flags.execute) assertMayPushBranch(await currentBranch(root))
        const all = listPackages(root)
        const named = flags.package
        const packages = all.filter((pkg) => named.length === 0 || named.includes(pkg.relativeDir) || named.includes(pkg.name))
        const unknown = named.filter((name) => !all.some((pkg) => pkg.relativeDir === name || pkg.name === name))
        if (unknown.length > 0 || packages.length === 0) throw new Refusal("RELEASE_PACKAGE_UNKNOWN", `no package matches ${unknown.length > 0 ? unknown.join(", ") : "this repository"}`)
        const everyRow = await judgePlan(root, all, flags.base)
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
                throw new Refusal("PUBLISH_NOT_ON_REMOTE_MAIN", "push the commit first (starci release push --execute); a published version must come from a commit on main")
            }
            await requireCiGreen(context, root, "release.publish", head)
            await publishDue(due, all, root, published, flags.tarballs)
        }
        const data: PublishData = { mode: flags.execute ? "publish" : "plan", rows, published }
        const table = formatTable([["PACKAGE", "VERSION", "TAG", "ACTION", "REASON"], ...rows.map((row) => [row.package, row.version, row.distTag, row.action, row.reason])])
        const summary = flags.execute ? `published ${String(published.length)} package(s)` : `${String(due.length)} to publish (plan only; add --execute)`
        // On the harness, main moved: the train's back-merge brings it (and the cli-follow commit publish.yml may add) into dev.
        const next = flags.execute && isHarnessCheckout(root) ? `\n${BACK_MERGE_STEP}` : ""
        return { data, message: `${table}\n${summary}${next}` }
    },
})
