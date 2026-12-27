import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join, posix } from "node:path"

/**
 * The tree a gate judges, as the inputs of its records ask for it (step-reads.ts): the content ids git gives its files, the names in its folders, its manifests without
 * their version and its lockfiles package by package. It holds nothing that is not in the commit or the work tree git lists, so CI's plan reads the same from a
 * bare checkout as a gate from a built one.
 */

const sha = (text: string): string => createHash("sha256").update(text).digest("hex")
const ordered = (left: string, right: string): number => (left < right ? -1 : Number(left > right))

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The JSON a text holds, or undefined. */
const parsed = (text: string | undefined): unknown => {
    try {
        return text === undefined ? undefined : JSON.parse(text)
    } catch {
        return undefined
    }
}

/** One entry of a lockfile. */
type LockEntry = Readonly<Record<string, unknown>>

/** The sibling package an installed folder is a copy of. */
export interface SiblingCopy {
    readonly dir: string
    /** Whether the lockfile names the copy npm serves, over which this tree's own is installed. */
    readonly registry: boolean
}

export interface TreeView {
    /** The content id of every file, by repository path. */
    readonly ids: ReadonlyMap<string, string>
    readonly dirs: ReadonlySet<string>
    /** Whether a file or folder of the tree stands at `path`. */
    readonly holds: (path: string) => boolean
    /** Whether the package or the CLI at `node` has a build, so that files no commit holds may lie in it. */
    readonly nodeBuilds: (node: string) => boolean
    /** The sibling whose files the folder `at` (`node_modules/.../@starci/x`) of `owner` is a copy of, or undefined for a package of npm. */
    readonly siblingCopy: (owner: string, at: string) => SiblingCopy | undefined
    /** The id of an input of the tree (every kind but the built ones), as the tree holds it now. */
    readonly idOf: (input: string) => string
}

/** What a manifest says besides its own version. */
const manifestId = (text: string | undefined): string => {
    const manifest = parsed(text)
    if (!isObject(manifest)) return text === undefined ? "absent" : sha(text)
    return sha(JSON.stringify(Object.entries(manifest).filter(([key]) => key !== "version")))
}

/** An entry of a lockfile as an install follows it: a copy of a folder of this repository is what the folder holds, whatever version was written down. */
const entryText = (entry: LockEntry): string => JSON.stringify(Object.entries(entry).filter(([key]) => key !== "version" || typeof entry.resolved !== "string" || !entry.resolved.startsWith("file:")))

const lockEntries = (text: string | undefined): readonly (readonly [string, LockEntry])[] => {
    const lock = parsed(text)
    const packages = isObject(lock) && isObject(lock.packages) ? lock.packages : {}
    return Object.entries(packages).flatMap(([key, entry]) => (key !== "" && isObject(entry) ? [[key, entry] as const] : []))
}

/** The entries of a lockfile a name of an `x` input asks for: every copy of the package, `*` for all, `@types` for a whole scope. */
const entriesOf = (entries: readonly (readonly [string, LockEntry])[], name: string): string =>
    entries.filter(([key]) => name === "*" || key.endsWith(`node_modules/${name}`) || (name.startsWith("@") && !name.includes("/") && key.includes(`node_modules/${name}/`))).map(([key, entry]) => `${key}\0${entryText(entry)}`).toSorted(ordered).join("\n")

const parentsOf = (paths: Iterable<string>): Set<string> => {
    const dirs = new Set<string>()
    for (const path of paths) for (let at = posix.dirname(path); at !== "." && !dirs.has(at); at = posix.dirname(at)) dirs.add(at)
    return dirs
}

/** The names right in each folder, of files and folders. */
const childrenOf = (paths: Iterable<string>, dirs: ReadonlySet<string>): Map<string, Set<string>> => {
    const children = new Map<string, Set<string>>()
    for (const path of [...paths, ...dirs]) {
        const parent = posix.dirname(path)
        const names = children.get(parent) ?? new Set<string>()
        children.set(parent, names.add(posix.basename(path)))
    }
    return children
}

/**
 * The view of the work tree of `root` whose files have `ids`. `whole` answers the key of everything a node can reach (check-cache.ts `keyParts`), for a step that
 * read what no input can name.
 */
export const viewTree = (root: string, all: ReadonlyMap<string, string>, whole: (node: string) => string): TreeView => {
    const ids = new Map([...all].filter(([, id]) => id !== "absent"))
    const dirs = parentsOf(ids.keys())
    const children = childrenOf(ids.keys(), dirs)
    const textOf = (path: string): string | undefined => (ids.has(path) && existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined)
    const memo = <Value>(make: (key: string) => Value): ((key: string) => Value) => {
        const kept = new Map<string, Value>()
        return (key) => {
            const known = kept.get(key)
            if (known !== undefined) return known
            const made = make(key)
            kept.set(key, made)
            return made
        }
    }
    const lockOf = memo((node) => lockEntries(textOf(`${node}/package-lock.json`)))
    const manifestOf = memo((node) => {
        const manifest = parsed(textOf(`${node}/package.json`))
        return isObject(manifest) ? manifest : {}
    })
    const folders = memo((name) => [...dirs].filter((dir) => /^packages\/[^/]+$/u.test(dir) && manifestOf(dir).name === name))
    const under = (dir: string): string[] => [...ids.keys()].filter((path) => dir === "." || path.startsWith(`${dir}/`))
    const kinds: Readonly<Record<string, (place: string) => string>> = {
        f: (path) => ids.get(path) ?? "absent",
        j: (path) => manifestId(textOf(path)),
        e: (path) => (ids.has(path) && "file") || (dirs.has(path) && "folder") || "absent",
        l: (dir) => sha([...(children.get(dir) ?? [])].toSorted(ordered).join("\n")),
        g: (dir) => sha(under(dir).toSorted(ordered).join("\n")),
        t: (dir) => sha(under(dir).map((path) => `${path}\0${ids.get(path) ?? ""}`).toSorted(ordered).join("\n")),
        x: (place) => {
            const [node = "", name = ""] = place.split(" ")
            return sha(entriesOf(lockOf(node), name))
        },
        w: whole,
    }
    return {
        ids,
        dirs,
        holds: (path) => ids.has(path) || dirs.has(path),
        nodeBuilds: (node) => isObject(manifestOf(node).scripts) && "build" in (manifestOf(node).scripts as object),
        siblingCopy: (owner, at) => {
            const [dir] = folders(at.slice(at.lastIndexOf("node_modules/") + "node_modules/".length))
            if (dir === undefined) return undefined
            const resolved = lockOf(owner).find(([key]) => key === at)?.[1].resolved
            const registry = typeof resolved === "string" && !resolved.startsWith("file:")
            return registry && owner !== "cli" ? undefined : { dir, registry }
        },
        idOf: memo((input) => {
            const at = input.indexOf(" ")
            const kind = kinds[input.slice(0, at)]
            if (kind === undefined) throw new Error(`an input of a kind the tree does not know: ${input}`)
            return kind(input.slice(at + 1))
        }),
    }
}
