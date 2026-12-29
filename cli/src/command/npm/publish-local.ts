import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { inOrder } from "../../shared/sequential.js"
import { asToolRun, run as runHeavy } from "../../shared/heavy/index.js"
import { Refusal } from "../../shared/errors.js"
import { captureNpm } from "../../shared/exec.js"
import { branchBase, changedFiles, currentBranch, git, nulPaths, repositoryRoot, resolveSha } from "../../shared/git.js"
import { formatTable } from "../../shared/output.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import type { VerbContext } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import type { WorkspacePackage } from "../../shared/workspace.js"
import { affectedBy } from "../../shared/release/affected.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { ensureRegistry, PORT, registryFlags, registryFolder, registryPeerLine, registryState, registryUrl, registryVersions, writePublishNpmrc } from "../../shared/packages/local-registry.js"
import { npmCopy } from "../../shared/packages/npm-copy.js"
import type { NpmCopy } from "../../shared/packages/npm-copy.js"
import { appBuildOrder, appPackages, declaredPublishes, PUBLISHES_KEY } from "./app-publishes.js"
import { buildPackage, parseManifest } from "../../shared/packages/packages.js"
import { judgePeerLine } from "./peer-line.js"
import { EXACT_VERSION } from "../../shared/packages/dev-local.js"
import { peerAdmits } from "../../shared/release/peer-range.js"
import type { ListedLine, PeerLineVerdict } from "./peer-line.js"
import { assertCliLoads, CLI_DIR } from "../../shared/packages/pack-loads.js"
import { packStamped, sourceDigest } from "../../shared/packages/pack-stamped.js"
import { compareVersions, copyPins, dataPins, movedDataPins, movedPins, pinDataEdit, pinDataRows, pinDataTexts, pinnedManifest, siblingSpecs } from "../../shared/packages/publish-pins.js"
import { stepFailed, publishLocalTarball, globalOrder } from "../../shared/release/local-publish.js"
import { devVersion, isDevVersion, nextDevNumber, releaseOf } from "../../shared/release/dev-publish.js"

/** What npm serves of a version this checkout publishes: nothing, or a copy of the same source. */
type NpmState = "unserved" | "same source"

interface Row {
    readonly package: string
    readonly version: string
    readonly dir: string
    readonly npm: NpmState
    /** Whether the local registry already lists the version (a publish of an app's package replaces it; a harness copy is never replaced); undefined while the registry is down. */
    readonly replaces: boolean | undefined
    /** The sibling pins its publish copy moves (`name a -> b`): to the version published in the same batch, or to the tree's newer version the registry serves. */
    readonly pins: readonly string[]
}

/** A row with what the publish itself needs: the copy npm serves, judged again against the source as built. */
interface Planned extends Row {
    readonly served: NpmCopy | undefined
    /** The pins of its publish copy, name to exact version (publish-pins.ts copyPins). */
    readonly pinned: ReadonlyMap<string, string>
    /** The pins of the pin data its copy ships (hfs's canon-pins.yaml, publish-pins.ts dataPins), name to exact version. */
    readonly dataPinned?: ReadonlyMap<string, string>
    /** A harness row only: the release `X.Y.Z` its copy `version` is a dev build of. An app's row has none and keeps its committed version. */
    readonly release?: string
    /** A harness row only: the siblings it requires that no registry serves in any form. */
    readonly warnings?: readonly string[]
}

/** Where a published copy came from. */
export interface Provenance {
    readonly branch: string
    readonly commit: string
    /** Whether the folders the package is built from hold uncommitted changes. */
    readonly uncommitted: boolean
}

interface PublishLocalData {
    readonly mode: "plan" | "publish"
    readonly registry: string
    readonly registryState: "up" | "down"
    readonly rows: readonly (Row & { readonly from?: Provenance })[]
    readonly published: readonly string[]
    /** The peer line of the publish (`judgePeerLine`): refused lines stop `--execute`; empty while the registry is down. */
    readonly peerLine: PeerLineVerdict
}

const shippable = (pkg: WorkspacePackage): boolean => !pkg.private && (pkg.relativeDir.startsWith("packages/") || pkg.relativeDir === CLI_DIR)

/**
 * Judges a version against what npm serves of it: a version npm does not serve is free, one it serves with the same source digest is the
 * same content, and any other is refused PUBLISH_LOCAL_VERSION_TAKEN, since one version never names two contents (an app pins a version, and
 * its check cache keys on the digest).
 */
export const judgeVersion = (name: string, version: string, digest: string, served: NpmCopy | undefined): NpmState => {
    if (served === undefined) return "unserved"
    if (served.source === digest) return "same source"
    const theirs = served.source === undefined ? "no source digest (it was published before packages carried one), so its content cannot be shown equal" : `source ${served.source.slice(0, 12)}`
    throw new Refusal("PUBLISH_LOCAL_VERSION_TAKEN", `npm already serves ${name}@${version} with ${theirs}; this checkout's source is ${digest.slice(0, 12)}. Two contents never share a version: raise the version in package.json (with its CHANGELOG entry) and publish that`)
}

/** What planning a publish asks of the world: the copy npm serves of a version, and the versions the local registry lists (undefined while it is down). The specs replace it. */
export interface PlanQuestions {
    readonly served: (name: string, version: string) => Promise<NpmCopy | undefined>
    readonly listed: ((name: string) => Promise<readonly string[]>) | undefined
}

/**
 * The plan of one package, judged against what npm serves of it. An app's package keeps the version committed in its folder. A package of the harness goes
 * to npm under a plain version, so its local copy is never one: it is `X.Y.Z-dev.N`, X.Y.Z the committed release (a committed `-dev.N` counts as its
 * release) and N the next one past what the registry lists (`X.Y.Z-dev.N`, unnamed, while the registry is down). npm serving X.Y.Z with other content is
 * refused PUBLISH_LOCAL_VERSION_TAKEN.
 */
export const planOne = async (root: string, pkg: WorkspacePackage, asked: PlanQuestions, line: "harness" | "app" = "app"): Promise<Planned> => {
    const file = join(pkg.dir, "package.json")
    const committed = parseManifest(readFileSync(file, "utf8"), file).version ?? pkg.version
    const release = line === "harness" ? releaseOf(committed) : committed
    const served = await asked.served(pkg.name, release)
    const npm = judgeVersion(pkg.name, release, await sourceDigest(root, pkg.relativeDir), served)
    const listed = asked.listed === undefined ? undefined : await asked.listed(pkg.name)
    const base = { package: pkg.name, dir: pkg.relativeDir, npm, served, pins: [], pinned: new Map<string, string>() }
    if (line === "app") return { ...base, version: committed, replaces: listed?.includes(committed) }
    const version = listed === undefined ? `${release}-dev.N` : devVersion(release, nextDevNumber(release, listed))
    return { ...base, version, release, replaces: listed === undefined ? undefined : false }
}

/**
 * Takes the next number of `release` for this publish and returns the version. A claim is one file made exclusively beside the registry's files, so two
 * publishes on this computer never hold one number and nobody waits: each copy knows its siblings' numbers before the first is packed. A claim is never
 * freed: a number whose publish failed stays a hole.
 */
export const claimNumber = (folder: string, name: string, release: string, listed: readonly string[], after = 0): string => {
    mkdirSync(folder, { recursive: true })
    let number = nextDevNumber(release, listed, after)
    for (;;) {
        const version = devVersion(release, number)
        try {
            writeFileSync(join(folder, `${name.replace("/", "+")}@${version}`), "", { flag: "wx" })
            return version
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
            number += 1
        }
    }
}

/** A line per range of `manifest` the copy keeps that does not admit the newest copy the registry lists of its sibling, when that is a prerelease. Pure. */
const outOfRange = (name: string, manifest: Readonly<Record<string, unknown>>, pinned: ReadonlyMap<string, string>, lists: ReadonlyMap<string, readonly string[]>): string[] =>
    [...siblingSpecs(manifest)].flatMap(([sibling, range]) => {
        const newest = (lists.get(sibling) ?? []).toSorted(compareVersions).at(-1)
        if (pinned.has(sibling) || newest === undefined || !newest.includes("-") || EXACT_VERSION.test(range) || peerAdmits(range, newest) !== false) return []
        return [`${name} requires ${sibling} ${range}, which does not admit ${newest}, the newest copy the local registry lists: to install the two together, publish them together (--package ${name} --package ${sibling})`]
    })

/**
 * The publish-copy pins of every planned row (publish-pins.ts): each sibling a row requires is pinned at its version in the same batch, and an exact pin
 * of a sibling outside the batch that the tree moved past is pinned at the tree's version when the local registry (its npm uplink included) lists it.
 * So a batch never ships the CLI requiring the hfs below the one it published beside it, and `--package cli` alone never ships behind the hfs the same tree
 * published before. `listed` is undefined while the registry is down: only the batch's own pins move then.
 *
 * A harness row (`release`) moves ranges too, since no range admits a dev build. A sibling outside the batch whose committed release neither the registry nor
 * npm (`servedByNpm`) serves is pinned at the newest dev build the registry lists of it; with none it stays as committed and the row carries a warning.
 * It carries one too for a range of a sibling outside the batch that does not admit the newest copy the registry lists, a prerelease.
 */
export const pinRows = async (rows: readonly Planned[], all: readonly WorkspacePackage[], listed: ((name: string) => Promise<readonly string[]>) | undefined, dataOf: (pkg: WorkspacePackage) => readonly string[] = (pkg) => pinDataTexts(pkg.dir), servedByNpm: (name: string, version: string) => Promise<boolean> = () => Promise.resolve(false)): Promise<Planned[]> => {
    const batch = new Map(rows.map((row) => [row.package, row.version]))
    const tree = new Map(all.map((pkg) => [pkg.name, pkg.version]))
    const pkgOf = (row: Planned): WorkspacePackage | undefined => all.find((one) => one.relativeDir === row.dir)
    const manifests = new Map(rows.map((row) => {
        const pkg = pkgOf(row)
        const raw: unknown = pkg === undefined ? {} : JSON.parse(readFileSync(join(pkg.dir, "package.json"), "utf8"))
        return [row.package, typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}]
    }))
    // The pin data a row's copy ships (hfs's canon-pins.yaml): its rows are pinned by the same rule as the manifest's requirements.
    const data = new Map(rows.map((row) => {
        const pkg = pkgOf(row)
        return [row.package, pkg === undefined ? [] : dataOf(pkg)]
    }))
    const named = [...manifests.values()].flatMap((manifest) => [...siblingSpecs(manifest).keys()])
    const rowed = [...data.values()].flat().flatMap((text) => pinDataRows(text).map((one) => one.name))
    const asked = [...new Set([...named, ...rowed])].filter((name) => tree.has(name) && !batch.has(name))
    const lists = new Map(listed === undefined ? [] : await inOrder(asked, async (name) => [name, await listed(name)] as const))
    const served = (name: string, version: string): boolean => lists.get(name)?.includes(version) ?? false
    // The siblings outside the batch whose committed release nobody serves: their newest dev build, or none.
    const unserved = new Map<string, { readonly committed: string; readonly newest: string | undefined }>()
    await inOrder(listed !== undefined && rows.some((row) => row.release !== undefined) ? asked : [], async (name) => {
        const release = releaseOf(tree.get(name) ?? "")
        const list = lists.get(name) ?? []
        if (list.includes(release) || (await servedByNpm(name, release))) return
        const builds = list.filter((version) => isDevVersion(version) && releaseOf(version) === release)
        unserved.set(name, { committed: release, newest: builds.length === 0 ? undefined : devVersion(release, nextDevNumber(release, builds) - 1) })
    })
    return rows.map((row) => {
        const harness = row.release !== undefined
        const manifest = manifests.get(row.package) ?? {}
        const texts = data.get(row.package) ?? []
        const required = new Set([...siblingSpecs(manifest).keys(), ...texts.flatMap((text) => pinDataRows(text).map((one) => one.name))])
        const missing = harness ? [...unserved].filter(([name]) => name !== row.package && required.has(name)) : []
        const newest = new Map(missing.flatMap(([name, one]) => (one.newest === undefined ? [] : [[name, one.newest] as const])))
        const pinned = copyPins(manifest, batch, tree, served, newest)
        const dataPinned = new Map(texts.flatMap((text) => [...dataPins(text, batch, tree, served, newest)]))
        const warnings = [
            ...missing.filter(([, one]) => one.newest === undefined).map(([name, one]) => `${row.package} requires ${name}, and neither npm nor the local registry serves ${name}@${one.committed} or a dev build of it: publish it too (--package ${name})`),
            ...(harness ? outOfRange(row.package, manifest, pinned, lists) : []),
        ]
        return { ...row, pinned, dataPinned, pins: [...movedPins(manifest, pinned, harness), ...texts.flatMap((text) => movedDataPins(text, dataPinned))], ...(harness ? { warnings } : {}) }
    })
}

/** What publishing one copy asks of the world. The specs replace it. */
export interface PublishIo {
    readonly pack: typeof packStamped
    readonly loads: typeof assertCliLoads
    readonly listed: (name: string, port: number, cwd: string) => Promise<readonly string[]>
    readonly publish: typeof publishLocalTarball
    readonly unpublish: (name: string, version: string, npmrc: string, scratch: string, port: number) => Promise<void>
}

const realPublishIo: PublishIo = {
    pack: packStamped,
    loads: assertCliLoads,
    listed: registryVersions,
    publish: publishLocalTarball,
    unpublish: async (name, version, npmrc, scratch, port) => {
        const removed = await captureNpm(["unpublish", `${name}@${version}`, "--force", "--userconfig", npmrc, ...registryFlags(port)], scratch)
        if (removed.exitCode !== 0) throw stepFailed(`npm unpublish of ${name}@${version} from ${registryUrl(port)}`, removed)
    },
}

/** How npm and the registry say that a version is already there. */
const NUMBER_TAKEN = /EPUBLISHCONFLICT|E409|409 Conflict|already present|cannot publish over|previously published/iu

/** How many numbers one publish tries before it gives up. */
const TRIES = 5

interface Publishing {
    readonly pkg: WorkspacePackage
    readonly root: string
    readonly row: Planned
    readonly port: number
    readonly npmrc: string
    /** Where numbers are claimed (claimNumber). */
    readonly claims: string
    /** The harness packages of this run whose number moved since the plan; publishOne adds its own. */
    readonly moved: Map<string, string>
    /** The rows of this run already published, with the pins their copies carry. */
    readonly done: readonly Planned[]
    readonly gitHead?: string | undefined
}

/** The pins with each sibling whose number moved set to the new one. */
const repinned = (pins: ReadonlyMap<string, string>, moved: ReadonlyMap<string, string>): Map<string, string> => new Map([...pins].map(([name, version]) => [name, moved.get(name) ?? version]))

/**
 * Packs the package folder with its source digest stamped and publishes the tarball to the local registry, and returns the version published. An app's
 * package goes under its committed version, replacing the copy the registry lists (an unpublish, then the publish). A harness copy is never replaced:
 * when the registry refuses its number, the next free one is claimed and the copy packed again, PUBLISH_LOCAL_NUMBER_TAKEN after TRIES numbers, or when a
 * copy of this run already pins the number that was taken.
 */
export const publishOne = async (given: Publishing, io: PublishIo = realPublishIo): Promise<string> => {
    const { pkg, root, row, port, npmrc, claims, moved, done, gitHead } = given
    const harness = row.release !== undefined
    const scratch = mkdtempSync(join(tmpdir(), "starci-publish-local-"))
    try {
        judgeVersion(row.package, row.release ?? row.version, await sourceDigest(root, pkg.relativeDir), row.served)
        let version = moved.get(row.package) ?? row.version
        for (let tried = 1; ; tried += 1) {
            const pins = repinned(row.pinned, moved)
            const dataPinned = repinned(row.dataPinned ?? new Map<string, string>(), moved)
            // The copy pins its siblings as the batch publishes them (publish-pins.ts): an exact pin moves; in a harness copy a range too.
            const local = await io.pack({ pkg, root, scratch, name: `${version}.tgz`, gitHead, edit: (text) => pinnedManifest(text, harness ? version : undefined, pins, harness), entries: pinDataEdit(() => dataPinned, harness) })
            if (row.dir === CLI_DIR) await io.loads({ tarball: local, name: row.package, dir: pkg.dir, registry: registryFlags(port) })
            if (!harness && (await io.listed(row.package, port, scratch)).includes(version)) await io.unpublish(row.package, version, npmrc, scratch, port)
            try {
                await io.publish({ tarball: local, dir: pkg.dir, name: row.package, version, port, npmrc, scratch })
                return version
            } catch (error) {
                const release = row.release
                if (release === undefined || !(error instanceof Error) || !NUMBER_TAKEN.test(error.message)) throw error
                const pinning = done.filter((one) => one.pinned.has(row.package) || (one.dataPinned?.has(row.package) ?? false)).map((one) => one.package)
                if (pinning.length > 0) throw new Refusal("PUBLISH_LOCAL_NUMBER_TAKEN", `another publish took ${row.package}@${version}, which the copy of ${pinning.join(", ")} published by this run already pins: run the command again, every copy takes a new number`)
                if (tried === TRIES) throw new Refusal("PUBLISH_LOCAL_NUMBER_TAKEN", `${registryUrl(port)} refused ${String(TRIES)} numbers of ${row.package}@${release}, the last ${version}: others are publishing it, run the command again`)
                version = claimNumber(claims, row.package, release, await io.listed(row.package, port, scratch), Number(/\d+$/u.exec(version)?.[0] ?? "0"))
                moved.set(row.package, version)
            }
        }
    } finally {
        rmSync(scratch, { recursive: true, force: true })
    }
}

/** The `from` of a row that has one (a harness copy). Pure. */
const provenanceField = (from: Provenance | undefined): { readonly from?: Provenance } => (from === undefined ? {} : { from })

/** The branch and commit of the checkout, and whether the folders `pkg` is built from differ from that commit. */
export const provenanceOf = async (root: string, pkg: WorkspacePackage): Promise<Provenance> => {
    const status = await git(root, ["status", "--porcelain", "-z", "--", pkg.relativeDir, ...pkg.builtFrom])
    return { branch: (await currentBranch(root)) ?? "a detached HEAD", commit: await resolveSha(root, "HEAD"), uncommitted: nulPaths(status).length > 0 }
}

/** The line a publisher passes on to whoever waits. Pure. */
export const provenanceLine = (name: string, version: string, from: Provenance): string => `${name}@${version} from ${from.branch} at ${from.commit.slice(0, 10)}${from.uncommitted ? ", uncommitted changes" : ""}`

/**
 * Builds an app's declared package: the app installed its workspace once at its root (a member has no node_modules of its own, so nothing is installed here),
 * then `npm run build` in the member's folder.
 */
const buildAppPackage = async (root: string, pkg: WorkspacePackage): Promise<void> => {
    if (pkg.scripts.build === undefined) return
    if (!existsSync(join(root, "node_modules"))) throw new Refusal("PUBLISH_LOCAL_NOT_INSTALLED", `${root} has no node_modules: run npm ci at the app root before publishing ${pkg.name}`)
    const build = asToolRun(await runHeavy({ kind: "build", label: `npm run build ${pkg.name}`, cwd: pkg.dir, argv: ["npm", "run", "build"] }))
    if (build.exitCode !== 0) throw stepFailed(`npm run build in ${pkg.dir}`, build)
}

/** Builds what the rows need and publishes them in order to the local registry; an app (`app`) builds only its declared packages, in their dependency order. */
const publishDue = async (context: VerbContext, port: number, given: { readonly root: string; readonly all: readonly WorkspacePackage[]; readonly order: readonly string[]; readonly rows: readonly Planned[]; readonly published: string[]; readonly app: boolean; readonly from: ReadonlyMap<string, Provenance> }): Promise<void> => {
    const { root, all, order, rows, published, app, from } = given
    const claims = join(registryFolder(), "numbers")
    const moved = new Map<string, string>()
    const done: Planned[] = []
    const npmrc = writePublishNpmrc(port)
    const plan = app ? undefined : await affectedBy(root, undefined, undefined)
    const needed = new Set(rows.flatMap((row) => (row.dir === CLI_DIR ? [CLI_DIR] : (plan?.packages.find((one) => one.dir === row.dir)?.build ?? [row.dir]))))
    await inOrder(
        order.filter((dir) => needed.has(dir)),
        async (dir) => {
            const pkg = all.find((one) => one.relativeDir === dir)
            if (pkg === undefined) return
            context.progress(`building ${pkg.name} in ${pkg.dir}`)
            if (app) await buildAppPackage(root, pkg)
            else await buildPackage({ name: pkg.name, folder: pkg.dir, version: pkg.version, builds: pkg.scripts.build !== undefined })
            const row = rows.find((one) => one.dir === dir)
            if (row === undefined) return
            context.progress(`publishing ${row.package}@${row.version} to ${registryUrl(port)}`)
            const version = await publishOne({ pkg, root, row, port, npmrc, claims, moved, done, gitHead: from.get(row.package)?.commit })
            done.push(row)
            published.push(`${row.package}@${version}`)
        },
    )
}

/**
 * The peer line of the due rows against what the local registry lists of every workspace package (contexts/package/registry/peer-line.yaml): a published version
 * no sibling release can install beside is refused, a published range that excludes the newest line the registry lists is warned.
 */
const peerLineOf = async (all: readonly WorkspacePackage[], rows: readonly Planned[], port: number): Promise<PeerLineVerdict> => {
    const shipped = all.filter(shippable)
    const names = new Set(shipped.map((pkg) => pkg.name))
    const peerers = Object.fromEntries(shipped.filter((pkg) => Object.keys(pkg.peers).some((name) => names.has(name))).map((pkg) => [pkg.name, pkg.peers]))
    // A copy's peers are the ones its publish writes: a sibling pinned in it is judged at the pin.
    const due = rows.map((row) => ({ package: row.package, version: row.version, peers: Object.fromEntries(Object.entries(all.find((pkg) => pkg.name === row.package)?.peers ?? {}).map(([name, range]) => [name, (row.release === undefined ? undefined : row.pinned.get(name)) ?? range])) }))
    const wanted = [...new Set([...Object.keys(peerers), ...due.flatMap((row) => Object.keys(row.peers))])].filter((name) => names.has(name))
    const listings = new Map<string, ListedLine>(await Promise.all(wanted.map(async (name) => [name, await registryPeerLine(name, port)] as const)))
    return judgePeerLine(due, peerers, (name) => listings.get(name))
}

/** The packages to publish: those named by `--package` (a folder or name), else every shippable package this checkout changed since the base of its branch; PUBLISH_LOCAL_NOTHING when none. */
const chosenPackages = async (root: string, all: readonly WorkspacePackage[], named: readonly string[]): Promise<WorkspacePackage[]> => {
    const candidates = all.filter(shippable)
    if (named.length > 0) {
        const chosen = candidates.filter((pkg) => named.some((one) => pkg.relativeDir === one || pkg.name === one || pkg.relativeDir === `packages/${one}`))
        if (chosen.length === 0) throw new Refusal("RELEASE_PACKAGE_UNKNOWN", `no publishable package matches ${named.join(", ")}`)
        return chosen
    }
    const changed = await changedFiles(root, await branchBase(root))
    const chosen = candidates.filter((pkg) => changed.some((file) => file.startsWith(`${pkg.relativeDir}/`)))
    if (chosen.length === 0) throw new Refusal("PUBLISH_LOCAL_NOTHING", "this checkout changed no package since the base of its branch; name the packages with --package")
    return chosen
}

/**
 * `starci npm publish-local`: builds the packages this checkout changed (or the ones `--package` names) and publishes each to the npm
 * registry on this machine, so an app installs it with `starci npm install-local`. A package of the harness is published as `X.Y.Z-dev.N`, a number
 * the command chooses (`planOne`, `claimNumber`), with the branch and commit it came from; such a copy is never replaced. An app's own package is
 * published under its committed version, and a rebuild of it replaces the registry's copy. Either way npm serving the release with other content is
 * refused (`judgeVersion`). Dry until `--execute`. It is not a release: nothing
 * reaches npm, and no committed file changes. An app (a repository whose hfs.json declares `publishes`) publishes exactly the workspace
 * package folders it declares there, under the same rules; a package it does not declare is refused PUBLISH_LOCAL_UNDECLARED, and a repository
 * that is neither a harness checkout nor declares `publishes` PUBLISH_LOCAL_NOT_HARNESS.
 */
export const npmPublishLocalVerb = defineVerb({
    path: ["npm", "publish-local"],
    summary: "build the packages changed here (or --package) and publish each to a registry on this machine (127.0.0.1 only), for starci npm install-local: a harness package as X.Y.Z-dev.N, the next free N, never replacing a copy, an app's package under the version in its package.json; an app whose hfs.json declares publishes publishes exactly the package folders it declares; dry until --execute",
    effect: "host",
    roles: EVERYONE,
    schema: "starci/npm-publish-local",
    flags: {
        execute: { kind: "boolean", summary: "start or reuse the registry container, build and publish (default: print the plan only)" },
        package: { kind: "list", summary: "this package (its folder or name), repeatable, instead of the packages changed since the base of the branch (an app: one of its declared packages); its build prerequisites are built, not published" },
        cwd: { kind: "string", summary: "the harness checkout, or the app that declares hfs.json publishes, to build and publish (default: the checkout of the working directory)" },
    },
    run: async (context, flags) => {
        const port = PORT
        const root = await repositoryRoot(resolve(flags.cwd ?? context.cwd))
        const harness = isHarnessCheckout(root)
        const declared = harness ? undefined : declaredPublishes(root)
        if (!harness && declared === undefined) throw new Refusal("PUBLISH_LOCAL_NOT_HARNESS", `${root} is not a harness checkout (cli/, contexts/ and packages/) and its hfs.json declares no "${PUBLISHES_KEY}" (the workspace package folders an app puts on the local registry); declare them or pass --cwd <harness checkout>`)
        const all = listPackages(root)
        const chosen = declared === undefined ? await chosenPackages(root, all, flags.package) : appPackages(all, declared, flags.package)
        if (flags.execute) await ensureRegistry(root)
        const state = await registryState()
        const live = state === "up"
        const asked: PlanQuestions = { served: (name, version) => npmCopy(root, name, version), listed: live ? (name) => registryVersions(name, port, root) : undefined }
        let planned = await inOrder(chosen, (pkg) => planOne(root, pkg, asked, declared === undefined ? "harness" : "app"))
        // The numbers are claimed before the pins are written, so no copy pins a sibling at a number another publish holds.
        if (flags.execute) planned = await inOrder(planned, async (row) => (row.release === undefined ? row : { ...row, version: claimNumber(join(registryFolder(), "numbers"), row.package, row.release, await registryVersions(row.package, port, root)) }))
        const rows = await pinRows(planned, all.filter(shippable), asked.listed, undefined, async (name, version) => (await npmCopy(root, name, version)) !== undefined)
        const order = declared === undefined ? await globalOrder(root) : appBuildOrder(chosen)
        const due = rows.toSorted((left, right) => order.indexOf(left.dir) - order.indexOf(right.dir))
        const peerLine: PeerLineVerdict = declared === undefined && (live || flags.execute) ? await peerLineOf(all, due, port) : { refused: [], warned: [] }
        if (flags.execute && peerLine.refused.length > 0) throw new Refusal("PUBLISH_LOCAL_PEER_ORPHAN", `an app could not install this publish beside its siblings (contexts/package/registry/peer-line.yaml):\n${peerLine.refused.map((line) => `- ${line}`).join("\n")}`)
        const published: string[] = []
        const from = new Map<string, Provenance>()
        await inOrder(due.filter((row) => row.release !== undefined), async (row) => {
            const pkg = all.find((one) => one.relativeDir === row.dir)
            if (pkg !== undefined) from.set(row.package, await provenanceOf(root, pkg))
        })
        if (flags.execute) await publishDue(context, port, { root, all, order, rows: due, published, app: declared !== undefined, from })
        // A number another publish took during the run moved: the report names what was published.
        const made = new Map(published.map((one) => [one.slice(0, one.lastIndexOf("@")), one.slice(one.lastIndexOf("@") + 1)]))
        const final = due.map((row) => ({ ...row, version: made.get(row.package) ?? row.version }))
        const data: PublishLocalData = { mode: flags.execute ? "publish" : "plan", registry: registryUrl(port), registryState: flags.execute ? "up" : state, rows: final.map((row) => ({ package: row.package, version: row.version, dir: row.dir, npm: row.npm, replaces: row.replaces, pins: row.pins, ...provenanceField(from.get(row.package)) })), published, peerLine }
        const table = formatTable([["PACKAGE", "VERSION", "NPM", "LOCAL REGISTRY"], ...final.map((row) => [row.package, row.version, row.npm, row.replaces === undefined ? "unknown (down)" : row.replaces ? "replaces its copy" : "new"])])
        const summary = flags.execute ? `published ${String(published.length)} package(s) to ${registryUrl(port)}` : `${String(due.length)} to publish to ${registryUrl(port)} (registry ${state}; plan only, add --execute)`
        // A harness copy is named with its version: the registry's `local` tag moves with whoever publishes next.
        const names = final.map((row) => `${row.package.replace(/^@starci\//, "")}${row.release === undefined || !flags.execute ? "" : `@${row.version}`}`).join(" ")
        const fromLines = final.flatMap((row) => {
            const source = from.get(row.package)
            return source === undefined ? [] : [provenanceLine(row.package, row.version, source)]
        })
        const warnings = final.flatMap((row) => (row.warnings ?? []).map((line) => `warning: ${line}`))
        const pinLines = due.filter((row) => row.pins.length > 0).map((row) => `${row.package} publish copy pins ${row.pins.join(", ")}`)
        const peerLines = [...pinLines, ...peerLine.refused.map((line) => `refused PUBLISH_LOCAL_PEER_ORPHAN: ${line}`), ...peerLine.warned.map((line) => `warning PUBLISH_LOCAL_PEER_LINE: ${line}`)]
        return { data, message: [table, ...peerLines, ...warnings, summary, ...fromLines, `install them in an app: starci npm install-local ${names} --execute (before a commit: starci npm install-local --restore)`].join("\n") }
    },
})
