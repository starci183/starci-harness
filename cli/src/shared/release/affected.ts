import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, posix, relative, sep } from "node:path"
import { captureNpm } from "../exec.js"
import { captureGit, repositoryRoot, resolveSha } from "../git.js"
import { NPMJS_FLAGS } from "../local-refs.js"
import { coveredBy, listPackages } from "../workspace.js"
import { CI_FILE, movesPackageJob, scriptsReaching } from "./ci-files.js"
import type { WorkspacePackage } from "../workspace.js"

/** The CI nodes of this repository: each package under packages/ and the CLI. */
const NODE = /^(?:packages\/[^/]+|cli)$/

/** Files of the repository root the CLI's specs read and its tarball does not carry (what it carries stands in `starci.builtFrom` of its manifest), so a change there is the harness job's (the CLI node's). */
const HARNESS_FILES = ["hfs.json", "AGENTS.md"]

const SKIPPED = new Set(["node_modules", "dist", "coverage", ".git", ".next", ".turbo"])
const TEXT = /\.(?:[cm]?[jt]sx?|json|ya?ml|toml|md|css|tpl|properties)$/
const MAX_BYTES = 1_000_000
/** A spec file: only its own package's job runs it, so what it reads is no need of a job that only builds the package or loads its sources. */
const SPEC_FILE = /\.(?:spec|test|proof|long)\.[cm]?[jt]sx?$/
/** A text nothing executes: what it names is read by no job of a dependant. */
const PROSE = /\.(?:md|tpl)$/

/** A file of a node: its path below the node's folder, with `/`, and its text. */
interface SourceFile {
    readonly file: string
    readonly text: string
}

/** One CI node with the text of its files: `own` outside its bundled runtime/ copies, `all` including them; `files` are those of `own` with their paths. */
interface Node {
    readonly pkg: WorkspacePackage
    readonly own: readonly string[]
    readonly all: readonly string[]
    readonly files: readonly SourceFile[]
}

const textsOf = (dir: string): Pick<Node, "own" | "all" | "files"> => {
    const own: string[] = []
    const all: string[] = []
    const files: SourceFile[] = []
    const visit = (folder: string, bundled: boolean): void => {
        for (const entry of readdirSync(folder, { withFileTypes: true })) {
            if (SKIPPED.has(entry.name)) continue
            const path = join(folder, entry.name)
            if (entry.isDirectory()) visit(path, bundled || (folder === dir && entry.name === "runtime"))
            else if (TEXT.test(entry.name) && statSync(path).size <= MAX_BYTES) {
                const text = readFileSync(path, "utf8")
                all.push(text)
                if (!bundled) {
                    own.push(text)
                    files.push({ file: relative(dir, path).split(sep).join("/"), text })
                }
            }
        }
    }
    visit(dir, false)
    return { own, all, files }
}

const parentOf = (dir: string): string => (dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "")
const baseOf = (dir: string): string => dir.slice(dir.lastIndexOf("/") + 1)

/** The siblings a node needs, by folder, in the strengths that matter to a build order. */
interface OrderNeeds {
    /** Siblings it installs or builds against: its `requires` and `file:` dependencies. A build must follow these. */
    readonly hard: ReadonlySet<string>
    /** Siblings whose built output (`../<sibling>/dist`) its files import: they build first where no cycle forbids it. */
    readonly built: ReadonlySet<string>
    /** Every sibling its files read by relative path; `built` is a subset. */
    readonly soft: ReadonlySet<string>
}

/** What a node needs, for the two questions asked of it: what a change affects (`soft`, wide) and what its job installs and builds (`read`, `carried`). */
export interface Needs extends OrderNeeds {
    /** Every sibling a text of its own names by relative path (`../<sibling>/`, or path segments `"..", "<sibling>"`), outside its bundled runtime/ copies. */
    readonly soft: ReadonlySet<string>
    /** Those of `soft` its own job installs and builds: all but a path that, from the file that writes it, is a file or folder of the node itself. */
    readonly read: OrderNeeds
    /** Those of `read` the job of a dependant installs and builds too: read by code that is no spec file, which the dependant can build or load. */
    readonly carried: OrderNeeds
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

/** A run of a text that can hold one path: no blank, quote, bracket or separator ends inside it. */
const PATH_RUN = /[^\s"'`()<>[\]{},;=:|]+/g

const climbed = new WeakMap<SourceFile, readonly string[]>()

/** The runs of a file that climb (`../`), each read once however many siblings are asked about: a scan for each sibling costs the square of a long run. */
const climbsOf = (source: SourceFile): readonly string[] => {
    const known = climbed.get(source)
    if (known !== undefined) return known
    const runs = source.text.includes("../") ? (source.text.match(PATH_RUN) ?? []).filter((run) => run.includes("../")) : []
    climbed.set(source, runs)
    return runs
}

/**
 * Whether `path`, written in `file`, is a file or folder of the node itself (`../auth/door.ts` from `src/x/` is `src/auth/`, no sibling
 * `auth`). A compiled ending names its source. A path that leaves the node, starts with anything but `./` or `../` or names nothing the node has is not.
 */
const isOwn = (path: string, file: string, files: readonly SourceFile[]): boolean => {
    if (!/^\.{1,2}\//.test(path)) return false
    const target = posix.join(posix.dirname(file), path).replace(/\/$/, "")
    if (target === ".." || target.startsWith("../")) return false
    const names = [target, target.replace(/\.([cm]?)js(x?)$/, ".$1ts$2")]
    return files.some((other) => names.some((name) => other.file === name || other.file.startsWith(`${name}/`)))
}

/** The relative reads of a node's files that reach the sibling folder named `base`, apart by what they name. */
const readsOf = (files: readonly SourceFile[], base: string): { readonly any: readonly string[]; readonly dist: readonly string[] } => {
    const segments = new RegExp(String.raw`["']\.\.["'],\s*(?:["']\.\.["'],\s*)*["']${escapeRegExp(base)}["']`)
    const any: string[] = []
    const dist: string[] = []
    for (const source of files) {
        const { file, text } = source
        const paths = climbsOf(source).filter((path) => path.includes(`../${base}/`) && !isOwn(path, file, files))
        if (paths.length > 0 || segments.test(text)) any.push(file)
        if (paths.some((path) => path.includes(`../${base}/dist`))) dist.push(file)
    }
    return { any, dist }
}

/**
 * The siblings a node needs, by folder: the siblings it requires (`dependencies`, `peerDependencies`, the graph `release publish`
 * orders by) and the folders its `file:` dependencies install (`hard`), and the siblings its own files read by relative path
 * (`soft`), those among them whose `dist/` they import apart (`built`). `soft` answers what a change affects, so it takes every text
 * that names a sibling; `read` and `carried` answer what a job builds, so they leave out what cannot reach that job.
 */
export const needsOf = (node: Node, nodes: readonly Node[]): Needs => {
    const hard = new Set<string>()
    const built = new Set<string>()
    const soft = new Set<string>()
    const read = { hard, built: new Set<string>(), soft: new Set<string>() }
    const carried = { hard, built: new Set<string>(), soft: new Set<string>() }
    for (const name of Object.keys(node.pkg.requires)) {
        const sibling = nodes.find((other) => other.pkg.name === name)
        if (sibling !== undefined) hard.add(sibling.pkg.relativeDir)
    }
    for (const dir of node.pkg.fileDependencies) if (nodes.some((other) => other.pkg.relativeDir === dir)) hard.add(dir)
    const carries = (file: string): boolean => !SPEC_FILE.test(file) && !PROSE.test(file)
    for (const other of nodes) {
        const dir = other.pkg.relativeDir
        if (dir === node.pkg.relativeDir || parentOf(dir) !== parentOf(node.pkg.relativeDir)) continue
        const base = baseOf(dir)
        const segments = new RegExp(String.raw`["']\.\.["'],\s*(?:["']\.\.["'],\s*)*["']${base}["']`)
        if (node.own.some((text) => text.includes(`../${base}/`) || segments.test(text))) soft.add(dir)
        if (node.own.some((text) => text.includes(`../${base}/dist`))) built.add(dir)
        const reads = readsOf(node.files, base)
        if (reads.any.length > 0) read.soft.add(dir)
        if (reads.dist.length > 0) read.built.add(dir)
        if (reads.any.some(carries)) carried.soft.add(dir)
        if (reads.dist.some(carries)) carried.built.add(dir)
    }
    for (const set of [hard, built, soft, read.built, read.soft, carried.built, carried.soft]) set.delete(node.pkg.relativeDir)
    return { hard, built, soft, read, carried }
}

/** Every node `needs` can name, whichever strength: what makes a node affected when a sibling it needs is. */
const anyNeeds = (needs: Pick<Needs, "hard" | "soft">): Set<string> => new Set([...needs.hard, ...needs.soft])

type NeedsOf = ReadonlyMap<string, OrderNeeds>

/**
 * The edges a build order follows: every hard need; then the needs whose `dist/` a node imports, then the other relative reads,
 * each only where it closes no cycle. Specs of two siblings may read each other's files while one of them installs and builds
 * against the other (`file:`) or typechecks against its `dist/`; that edge must win, or the dependent builds before the sibling
 * it imports (a cycle broken the wrong way). Needs are added in sorted order, so the result is the same on every run.
 */
export const buildEdges = (needs: NeedsOf): Map<string, Set<string>> => {
    const edges = new Map([...needs].map(([dir, need]) => [dir, new Set(need.hard)]))
    const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
        if (from === target) return true
        if (seen.has(from)) return false
        seen.add(from)
        return [...(edges.get(from) ?? [])].some((next) => reaches(next, target, seen))
    }
    const sorted = [...needs].toSorted(([left], [right]) => left.localeCompare(right))
    for (const strength of ["built", "soft"] as const) {
        for (const [dir, need] of sorted) {
            for (const sibling of [...need[strength]].toSorted((left, right) => left.localeCompare(right))) {
                if (!edges.get(dir)?.has(sibling) && !reaches(sibling, dir)) edges.get(dir)?.add(sibling)
            }
        }
    }
    return edges
}

/**
 * The nodes `start` needs, transitively, deps first, then `start` itself: the order a CI job installs and builds them. `also`
 * are siblings `start` reads that could not go before it (the edge would close a cycle): they, and what they need, follow it,
 * so they are still installed and built before the job's test step runs.
 */
export const buildOrder = (start: string, edges: ReadonlyMap<string, ReadonlySet<string>>, also: Iterable<string> = []): string[] => {
    const order: string[] = []
    const visit = (dir: string, path: readonly string[]): void => {
        if (order.includes(dir) || path.includes(dir)) return
        for (const need of [...(edges.get(dir) ?? [])].toSorted((a, b) => a.localeCompare(b))) visit(need, [...path, dir])
        order.push(dir)
    }
    visit(start, [])
    for (const sibling of [...also].toSorted((a, b) => a.localeCompare(b))) visit(sibling, [])
    return order
}

/** The folders of one order a folder's preparation waits for, every one earlier in that order: its `npm ci` for those it installs a copy of, its build for those it needs. */
export interface Waits {
    readonly install: readonly string[]
    readonly build: readonly string[]
}

/**
 * The waits of every folder of `order`, by folder: `installs` are the `file:` siblings of a folder, `needs` the siblings its build needs. A need that stands later in
 * the order is one a cycle left out, and is no wait. Pure.
 */
export const waitsIn = (order: readonly string[], needs: (dir: string) => Iterable<string>, installs: (dir: string) => Iterable<string>): Record<string, Waits> =>
    Object.fromEntries(order.map((dir, at) => {
        const earlier = order.slice(0, at)
        const [copied, needed] = [new Set(installs(dir)), new Set(needs(dir))]
        return [dir, { install: earlier.filter((other) => copied.has(other)), build: earlier.filter((other) => needed.has(other)) }]
    }))

/**
 * The build order of one job: what `start` itself reads (`read`) and, of every sibling in it, only what reaches a dependant (`carried`).
 * A sibling's specs run in the sibling's job, so what only they read is neither built here nor carried on.
 */
export const jobOrder = (start: string, needs: ReadonlyMap<string, Pick<Needs, "read" | "carried">>): string[] => jobGraph(start, needs).order

/** `jobOrder` with the edges it follows: what a build of each folder of the order needs. */
export const jobGraph = (start: string, needs: ReadonlyMap<string, Pick<Needs, "read" | "carried">>): { readonly order: string[]; readonly edges: ReadonlyMap<string, ReadonlySet<string>> } => {
    const own = new Map([...needs].map(([dir, need]) => [dir, dir === start ? need.read : need.carried]))
    const edges = buildEdges(own)
    return { order: buildOrder(start, edges, own.get(start)?.soft ?? []), edges }
}

/**
 * One CI node as the harness check cache keys it (contexts/work/lane.md): `needs` are the sibling nodes whose files can reach its
 * steps' result (every sibling it requires, installs by `file:`, reads by relative path or names by repository path, in any strength, cycles allowed:
 * the key takes the closure), `reads` the repository's top-level entries outside packages/ its own files name by a relative path that climbs to the root
 * (`../../../packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml` from a package's spec), whose whole tracked tree joins its key.
 */
export interface GraphNode {
    readonly dir: string
    readonly needs: readonly string[]
    readonly reads: readonly string[]
}

/** The top-level entries the CLI reads at run time, beyond what its text names: every tree its verbs and tests open from the repository root. */
export const CLI_READS = ["contexts", "infra", "skills", "hfs.json", "README.md", "CONTRIBUTING.md", "AGENTS.md", "CHANGELOG.md", ".github"]

/**
 * The top-level entries `node`'s own files name by a path that climbs to the repository root: `<../ per depth><top>` or the segment form
 * `"..", ..., "<top>"`. packages/ is never one (its folders are nodes, named through `needs`). Pure.
 */
export const outsideReads = (dir: string, own: readonly string[], tops: readonly string[]): string[] => {
    const depth = dir.split("/").length
    const climb = "../".repeat(depth)
    const segments = Array.from({ length: depth }, () => String.raw`["']\.\.["'],\s*`).join("")
    const reads = tops.filter((top) => {
        if (top === "packages" || top === dir.split("/")[0]) return false
        const named = new RegExp(`${escapeRegExp(climb + top)}(?:["'/\\s\`]|$)`, "m")
        const parts = new RegExp(`${segments}["']${escapeRegExp(top)}["']`)
        return own.some((text) => named.test(text) || parts.test(text))
    })
    return reads.toSorted((left, right) => left.localeCompare(right))
}

/**
 * Whether `dir`'s own files climb to the repository root from a folder below it: one `..` more than its depth, as a path (`../../../` from a
 * package's `src/`) or as path segments (`"..", "..", ".."`). Such a file can read any tree of the repository, which no list names. Pure.
 */
export const climbsToRoot = (dir: string, own: readonly string[]): boolean => {
    const depth = dir.split("/").length + 1
    const path = "../".repeat(depth)
    const segments = new RegExp(Array.from({ length: depth }, () => String.raw`["']\.\.["']`).join(String.raw`\s*,\s*`))
    return own.some((text) => text.includes(path) || segments.test(text))
}

/** What a change affects: the packages CI tests (each with its build order), and whether the harness job runs. */
export interface Affected {
    readonly base: string | null
    readonly head: string
    readonly full: boolean
    readonly changed: readonly string[]
    /** `waits`: what the preparation of each folder of `build` waits for; without it each folder waits for the one before. */
    readonly packages: readonly { readonly name: string; readonly dir: string; readonly build: readonly string[]; readonly waits?: Readonly<Record<string, Waits>> }[]
    /** The build order of the CLI: the siblings it is installed on and what those install, each once, then the CLI. */
    readonly cliBuild: readonly string[]
    /** `waits` of `cliBuild`; the CLI's own install waits for all of them, since it packs the built siblings. */
    readonly cliWaits?: Readonly<Record<string, Waits>>
    readonly harness: boolean
    readonly matrix: { readonly include: readonly { readonly package: string; readonly name: string; readonly build: string }[] }
    /** The plan in two lines: what was measured, then the packages and jobs that run. */
    readonly summary: readonly string[]
    /** Every CI node with what its key reads (the harness check cache, check-cache.ts). */
    readonly graph: readonly GraphNode[]
}

/** The files a cli-follow commit changes (publish.yml): the CLI's manifest and lockfile, and the changelog entry of the move. */
export const FOLLOW_FILES =new Set(["cli/package.json", "cli/package-lock.json", "CHANGELOG.md"])
/** The manifest fields a cli-follow commit moves: the CLI's version and its @starci requirements. */
const FOLLOW_FIELDS = ["version", "dependencies", "peerDependencies"]

/** Whether two CLI manifests differ in nothing but the fields a cli-follow commit moves. */
export const sameBesidesFollow = (before: unknown, after: unknown): boolean => {
    if (typeof before !== "object" || before === null || typeof after !== "object" || after === null) return false
    const rest = (manifest: object): string => JSON.stringify(Object.entries(manifest).filter(([key]) => !FOLLOW_FIELDS.includes(key)))
    return rest(before) === rest(after)
}

/**
 * Whether a diff is a cli-follow commit whose work is already done: it changes only the CLI's manifest (in the version and requirements),
 * its lockfile and the changelog, and the CLI version it holds is on npm. publish.yml tested, built and published that tree before it
 * pushed the commit, so its ci run has nothing left to test or publish and the plan affects no node.
 */
const isDoneFollow = async (root: string, base: string, head: string, changed: readonly string[]): Promise<boolean> => {
    if (changed.length === 0 || !changed.every((file) => FOLLOW_FILES.has(file))) return false
    if (changed.includes("cli/package.json")) {
        const [before, after] = await Promise.all([captureGit(["show", `${base}:cli/package.json`], root), captureGit(["show", `${head}:cli/package.json`], root)])
        if (before.exitCode !== 0 || after.exitCode !== 0) return false
        try {
            if (!sameBesidesFollow(JSON.parse(before.stdout), JSON.parse(after.stdout))) return false
        } catch {
            return false
        }
    }
    const manifest: unknown = JSON.parse((await captureGit(["show", `${head}:cli/package.json`], root)).stdout)
    if (typeof manifest !== "object" || manifest === null || !("name" in manifest) || !("version" in manifest)) return false
    const view = await captureNpm(["view", `${String(manifest.name)}@${String(manifest.version)}`, "version", ...NPMJS_FLAGS], root)
    return view.exitCode === 0 && view.stdout.trim() === String(manifest.version)
}

const changedBetween = async (root: string, base: string, head: string): Promise<string[] | null> => {
    const diff = await captureGit(["diff", "--name-only", "--no-renames", "-z", base, head], root)
    return diff.exitCode === 0 ? diff.stdout.split("\0").filter((path) => path !== "") : null
}

/** Adds, until nothing grows, each node that needs an affected one. */
const addNeeders = (hit: Set<string>, needs: ReadonlyMap<string, Needs>): void => {
    let grew = true
    while (grew) {
        grew = false
        for (const [dir, needed] of needs) {
            if (!hit.has(dir) && [...anyNeeds(needed)].some((need) => hit.has(need))) {
                hit.add(dir)
                grew = true
            }
        }
    }
}

/** Adds each node a changed file belongs to (its folder, or what it is built from), the CLI for a file its specs read, and each node whose text names the file. */
const addFileHits = (root: string, hit: Set<string>, nodes: readonly Node[], file: string): void => {
    const owners = nodes.filter((node) => coveredBy([node.pkg.relativeDir, ...node.pkg.builtFrom], file))
    for (const owner of owners) hit.add(owner.pkg.relativeDir)
    if (HARNESS_FILES.includes(file)) hit.add("cli")
    if (file.startsWith(".github/")) {
        hit.add("cli")
        for (const script of scriptsReaching(root, file)) for (const node of nodes) if (node.own.some((text) => text.includes(script))) hit.add(node.pkg.relativeDir)
        return
    }
    if (owners.some((owner) => coveredBy([owner.pkg.relativeDir], file))) for (const node of nodes) if (!owners.includes(node) && node.all.some((text) => text.includes(file))) hit.add(node.pkg.relativeDir)
}

/** The folders of every node a diff affects: the nodes owning a changed file, then each node that needs an affected one. */
const hitSet = (root: string, nodes: readonly Node[], needs: ReadonlyMap<string, Needs>, full: boolean, files: readonly string[]): Set<string> => {
    const hit = new Set<string>(full ? nodes.map((node) => node.pkg.relativeDir) : [])
    for (const file of files) {
        addFileHits(root, hit, nodes, file)
    }
    addNeeders(hit, needs)
    return hit
}

/**
 * The CI nodes a diff affects. A file under a node, or one its build ships from outside its folder (`starci.builtFrom`), is that node's; a file under the trees the CLI reads is the CLI's; a node's file
 * whose repository path another node's text names (a canon pin `packages/<name>/package.json`) is that other node's too; a file under .github/ is the CLI's and that of each node that names it, and one that
 * changes what every package job runs (`movesPackageJob`), like no base to diff against, affects every node. Every node that needs (`needsOf`) an affected node, transitively, is affected.
 */
export const affectedBy = async (cwd: string, baseFlag: string | undefined, headFlag: string | undefined): Promise<Affected> => {
    const root = await repositoryRoot(cwd)
    const head = await resolveSha(root, headFlag ?? "HEAD")
    const base = baseFlag === undefined || baseFlag.trim() === "" ? null : await resolveSha(root, baseFlag.trim()).catch(() => null)
    const changed = base === null ? null : await changedBetween(root, base, head)
    const nodes: Node[] = listPackages(root)
        .filter((pkg) => NODE.test(pkg.relativeDir))
        .map((pkg) => ({ pkg, ...textsOf(pkg.dir) }))
    const needs = new Map(nodes.map((node) => [node.pkg.relativeDir, needsOf(node, nodes)]))
    /** The workflow at a commit; nothing is read when no file of .github/ changed. */
    const workflowAt = async (sha: string): Promise<string | undefined> => {
        if (!(changed ?? []).some((file) => file.startsWith(".github/"))) return undefined
        const shown = await captureGit(["show", `${sha}:${CI_FILE}`], root)
        return shown.exitCode === 0 ? shown.stdout : undefined
    }
    const full = changed === null || base === null || movesPackageJob(changed, await workflowAt(base), await workflowAt(head))
    const done = !full && (await isDoneFollow(root, base, head, changed))
    const hit = hitSet(root, nodes, needs, full, full || done ? [] : changed)
    const packageOnly = (dirs: ReadonlySet<string>): Set<string> => new Set([...dirs].filter((need) => need.startsWith("packages/")))
    const packagesOf = (needed: OrderNeeds): OrderNeeds => ({ hard: packageOnly(needed.hard), built: packageOnly(needed.built), soft: packageOnly(needed.soft) })
    const packageNeeds = new Map([...needs].map(([dir, needed]) => [dir, { read: packagesOf(needed.read), carried: packagesOf(needed.carried) }]))
    const copiesOf = (dir: string): readonly string[] => nodes.find((node) => node.pkg.relativeDir === dir)?.pkg.fileDependencies ?? []
    const packages = nodes
        .filter((node) => node.pkg.relativeDir.startsWith("packages/") && hit.has(node.pkg.relativeDir))
        .map((node) => {
            const { order, edges } = jobGraph(node.pkg.relativeDir, packageNeeds)
            return { name: node.pkg.name, dir: node.pkg.relativeDir, build: order, waits: waitsIn(order, (dir) => edges.get(dir) ?? [], copiesOf) }
        })
    const cliBuild = buildOrder("cli", new Map([...needs].map(([dir, { hard }]) => [dir, hard])))
    const cliWaits = waitsIn(cliBuild, (dir) => [...(needs.get(dir)?.carried.hard ?? []), ...(needs.get(dir)?.carried.soft ?? [])], (dir) => (dir === "cli" ? cliBuild : copiesOf(dir)))
    const harness = hit.has("cli")
    const tops = readdirSync(root).filter((entry) => entry !== "node_modules" && entry !== ".git" && entry !== ".cache" && entry !== ".runtime")
    const graph: GraphNode[] = nodes.map((node) => {
        const dir = node.pkg.relativeDir
        const named = nodes.filter((other) => other !== node && node.own.some((text) => text.includes(`${other.pkg.relativeDir}/`))).map((other) => other.pkg.relativeDir)
        const needed = [...new Set([...anyNeeds(needs.get(dir) ?? { hard: new Set(), soft: new Set() }), ...named])].filter((other) => other !== dir).toSorted((left, right) => left.localeCompare(right))
        // A node whose files climb to the repository root from below its own folder can read anything there (a spec that resolves the root and joins
        // `packages/grammar` and `cli` to judge them): its key takes every node and every top-level tree, since what it reads cannot be listed.
        if (climbsToRoot(dir, node.own)) return { dir, needs: nodes.map((other) => other.pkg.relativeDir).filter((other) => other !== dir).toSorted((left, right) => left.localeCompare(right)), reads: tops.filter((top) => top !== "packages").toSorted((left, right) => left.localeCompare(right)) }
        const reads = dir === "cli" ? [...new Set([...outsideReads(dir, node.own, tops), ...CLI_READS.filter((top) => tops.includes(top))])].toSorted((left, right) => left.localeCompare(right)) : outsideReads(dir, node.own, tops)
        return { dir, needs: needed, reads }
    })
    const summary = [
        `base ${base ?? "-"} head ${head}${full ? " (full)" : ""}${done ? " (a cli-follow commit already tested and published: nothing to run)" : ""}: ${String((changed ?? []).length)} file(s) changed`,
        `packages: ${packages.map((pkg) => pkg.dir).join(", ") || "-"}; harness: ${harness ? "yes" : "no"}`,
    ]
    return {
        base,
        head,
        full,
        changed: changed ?? [],
        packages,
        cliBuild,
        cliWaits,
        harness,
        matrix: { include: packages.map((pkg) => ({ package: pkg.dir, name: pkg.name, build: pkg.build.join(" ") })) },
        summary,
        graph,
    }
}
