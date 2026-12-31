import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, join, posix } from "node:path"
import { captureGitSync, nulPaths } from "../git.js"
import { MOST_CHARS } from "./read-names.js"
import type { TreeView } from "./tree-view.js"

/**
 * What a step read, from the notes its processes left (read-trace.ts), as the inputs of its record. An input is one line of text, a kind and a place:
 *
 * - `f <path>` the content of a tracked file; `j <manifest>` a manifest without its version; `e <path>` whether a path is there;
 * - `l <dir>` the names in a folder, `g <dir>` the names under it, `t <dir>` everything under it;
 * - `x <node> <name>` what the lockfile of a node says of an installed package;
 * - `O<kind> <path>` the same of what a build wrote (`f`, `l`, `g`, `t`): no commit holds it, so its digest is read from the disk;
 * - `w <node>` the whole source of the node and of all it can reach: the key a step has when something it read cannot be named.
 */

/** Whose reads these are: a spec file (its repository path), or the run itself (`""`). */
export type Owner = string

/** What one owner read. */
export interface OwnerReads {
    readonly inputs: ReadonlySet<string>
    /** Why the whole source stands in its inputs: each thing that could not be named. */
    readonly unnamed: readonly string[]
}

const sha = (text: string | Buffer): string => createHash("sha256").update(text).digest("hex")
const ordered = (left: string, right: string): number => (left < right ? -1 : Number(left > right))
export const NODE_MODULES = "node_modules/"

/** The recorder's own files. A coverage report reads every file its process loaded, so theirs too: they are no input of the step, and the judging code of every key holds them. */
const RECORDER = /^cli\/dist\/shared\/release\/read-(?:trace|names)\.js(?:\.map)?$/u

/** The node (a package folder or `cli`) a repository path lies in. */
export const nodeOf = (path: string): string | undefined => /^(?:packages\/[^/]+|cli)(?=\/|$)/u.exec(path)?.[0]

/** The digest of what a build wrote at `path`: its bytes, the names in it or under it, or everything under it; `absent` when nothing is there. */
export const builtId = (root: string, kind: string, path: string, tree: TreeView): string => {
    const absolute = join(root, path)
    if (!existsSync(absolute)) return "absent"
    if (statSync(absolute).isFile()) return sha(readFileSync(absolute))
    if (kind === "f") return "folder"
    const names = readdirSync(absolute, { recursive: kind !== "l", encoding: "utf8" }).map((name) => name.replaceAll("\\", "/")).filter((name) => !`/${name}/`.includes(`/${NODE_MODULES}`) && !tree.holds(posix.join(path, name)))
    const lines = names.toSorted(ordered).map((name) => (kind === "t" && statSync(join(absolute, name)).isFile() ? `${name}\0${sha(readFileSync(join(absolute, name)))}` : name))
    return sha(lines.join("\n"))
}

/** One note, its place made a repository path. */
interface Note {
    readonly kind: string
    readonly at: number
    readonly text: string
}

interface Process {
    readonly owner: Owner
    readonly program: string
    readonly notes: readonly Note[]
}

/** `path` below `root` (both with `/`), whatever the case of the drive; undefined outside it. */
const below = (root: string, path: string): string | undefined => {
    if (path.length === root.length) return path.toLowerCase() === root.toLowerCase() ? "." : undefined
    return path.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? path.slice(root.length + 1) : undefined
}

const readProcess = (file: string, root: string): Process => {
    const [head = "{}", ...lines] = readFileSync(file, "utf8").split("\n").filter((line) => line !== "")
    const { owner = "", argv = [] } = JSON.parse(head) as { readonly owner?: string; readonly argv?: readonly string[] }
    return {
        owner: owner === "" ? "" : (below(root, owner) ?? owner),
        program: argv[1] ?? "",
        notes: lines.map((line) => {
            const [kind = "", at = "0", ...rest] = line.split("\t")
            return { kind, at: Number(at), text: rest.join("\t") }
        }),
    }
}

/** The runner that judges each spec file by itself (packages/hfs/scripts/node-test.mts). It looks its files up to see that each came to its end. */
const SPEC_RUNNER = /\/scripts\/node-test\.m[jt]s$/u

/** The native modules that read no file of a repository by themselves: a resolver, a parser or a hash that gets its text handed in. */
const QUIET_NATIVE = /\/node_modules\/(?:@unrs|unrs-resolver|@swc|@oxc-|@rolldown|@parcel|@napi-rs|lightningcss|@esbuild|esbuild|better-sqlite3)/u

/** The options of git that make it look at the folder named and no other. */
const elsewhere = (words: readonly string[], root: string): boolean => {
    const at = words.lastIndexOf("-C")
    const folder = at < 0 ? undefined : words[at + 1]?.replaceAll("\\", "/")
    return folder !== undefined && /^(?:[a-z]:)?\//iu.test(folder) && below(root, folder) === undefined
}

/** The subcommands of docker that send files of the folder they run in. */
const SENDS = new Set(["build", "buildx", "compose", "stack", "bake", "cp"])

/** Programs that answer about the machine and open no file by a relative name. */
const ABOUT_THE_MACHINE = new Set(["taskkill", "tasklist", "ps", "uname", "id", "where", "which", "true"])

/** Whether another program can have read the repository: it was handed a place in it, or it ran in it and reads where it runs. */
const reachesTree = (note: { readonly words: readonly string[]; readonly cwd: string; readonly named: boolean }, root: string): boolean => {
    if (note.named) return true
    const [file = "", ...args] = note.words
    const name = basename(file.replaceAll("\\", "/")).replace(/\.exe$/iu, "").toLowerCase()
    if (name === "git") return !elsewhere(args, root) && args[0] !== "--version" && args[0] !== "version"
    if (name === "docker") return args.some((arg) => SENDS.has(arg))
    return !ABOUT_THE_MACHINE.has(name)
}

/** The programs a script of a manifest may name that are Node processes, which write notes of their own; whatever else it names was not followed. */
const NODE_PROGRAMS = new Set(["node", "npm", "npx", "tsc", "eslint", "stylelint", "prettier", "jest", "next", "storybook", "echo", "exit"])

/** A literal file URL handed to fs as a string is a filename relative to the current folder. A tool can
 * also prefix a module name to an absolute filename. Neither probe names a portable input. */
const EMBEDDED_PATH = /(?:file:\/|[a-z]:[\\/]|\\\\)/iu

/** The first program of a script that is not one of those, or undefined. Pure. */
const strangerIn = (script: string): string | undefined =>
    script.replaceAll(/"[^"]*"|'[^']*'/gu, "_").split(/&&|\|\||[;&|\n]/u).map((part) => part.trim().split(/\s/u)[0] ?? "").find((name) => name !== "" && !NODE_PROGRAMS.has(name.replace(/\.(?:cmd|exe)$/iu, "").toLowerCase()))

/** What the notes are turned into inputs against. */
export interface ReadsContext {
    readonly root: string
    readonly tree: TreeView
    /** The folder the step ran in. */
    readonly dir: string
}

/** A place under a `node_modules` of the repository: whose, and which package of it. */
interface Installed {
    readonly owner: string
    readonly name: string
    readonly rest: string
    readonly at: string
}

const installedOf = (given: string): Installed | undefined => {
    const path = given.endsWith(`/${NODE_MODULES.slice(0, -1)}`) ? `${given}/` : given
    const last = path.lastIndexOf(NODE_MODULES)
    if (last < 0) return undefined
    const [first = "", second, ...more] = path.slice(last + NODE_MODULES.length).split("/")
    const scoped = first.startsWith("@") && second !== undefined
    const name = scoped ? `${first}/${second}` : first
    const rest = scoped ? more : [...(second === undefined ? [] : [second]), ...more]
    return { owner: path.slice(0, path.indexOf(NODE_MODULES)).replace(/\/$/u, ""), name, rest: rest.join("/"), at: path.slice(path.indexOf(NODE_MODULES), last + NODE_MODULES.length) + name }
}

/**
 * Those of `paths`, none of them there, that git would ignore as a file or as a folder. A build writes only what git ignores, so no build can put anything at another one:
 * to say of it that a build decides whether it is there would make two packages whose compilers look for each other's sources rest on each other's builds.
 */
const ignoredOf = (root: string, paths: readonly string[]): ReadonlySet<string> => {
    if (paths.length === 0) return new Set()
    const asked = captureGitSync(["check-ignore", "--no-index", "-z", "--stdin"], root, paths.flatMap((path) => [path, `${path}/`]).map((path) => `${path}\0`).join(""))
    // 1 without a word says that none is ignored; anything else that git could not say it.
    if (asked.exitCode > 1 || (asked.exitCode === 1 && asked.stderr !== "")) throw new Error(`git check-ignore failed: ${asked.stderr}`)
    return new Set(nulPaths(asked.stdout).map((path) => path.replace(/\/$/u, "")))
}

/** Every place of the tree where a `.gitignore` says, or would say, whether git ignores `path`: its folders that are there, up to the root. */
const ignoreFilesOf = (path: string, tree: TreeView): string[] => {
    const files = [".gitignore"]
    for (let at = posix.dirname(path); at !== "."; at = posix.dirname(at)) if (tree.dirs.has(at)) files.push(`${at}/.gitignore`)
    return files
}

/** The inputs of one owner, gathered note by note. */
class Gatherer {
    readonly inputs = new Set<string>()
    readonly unnamed = new Set<string>()
    /** What was looked for in another package that has a build, and was not there. */
    readonly absent = new Set<string>()
    readonly #context: ReadsContext

    constructor(context: ReadsContext) {
        this.#context = context
    }

    /** Something no input names: the whole source of the step stands in for it. */
    whole(why: string): void {
        this.unnamed.add(why)
        this.inputs.add(`w ${this.#context.dir}`)
    }

    /** The manifest that decides how a file of a node is loaded and what of the node is shipped. */
    #manifest(path: string): void {
        const { tree } = this.#context
        const node = nodeOf(path)
        for (let at = posix.dirname(path); node !== undefined && at.length >= node.length; at = posix.dirname(at)) {
            const manifest = `${at}/package.json`
            if (!tree.ids.has(manifest)) continue
            this.inputs.add(`j ${manifest}`)
            if (at === node) return
        }
    }

    /** One kind of read of a path outside every `node_modules`. */
    #own(kind: string, path: string): void {
        const { root, tree, dir } = this.#context
        if (path === ".git" || path.startsWith(".git/")) {
            this.whole("git's own files")
            return
        }
        const node = nodeOf(path)
        if (node !== undefined) this.#manifest(path)
        if (kind === "j" && node !== undefined && path === `${node}/package-lock.json` && tree.ids.has(path)) {
            // npm asks what is installed: every package the lockfile names, never the version of the node itself.
            this.inputs.add(`x ${node} *`)
            return
        }
        if (tree.ids.has(path)) {
            this.inputs.add(kind === "j" || kind === "s" ? `${kind === "j" ? "j" : "e"} ${path}` : `f ${path}`)
            return
        }
        const built = node !== undefined && node !== path
        if (tree.dirs.has(path) || path === ".") {
            if (kind === "l" || kind === "g" || kind === "t") {
                this.inputs.add(`${kind} ${path}`)
                if (node !== undefined && tree.nodeBuilds(node)) this.inputs.add(`O${kind} ${path}`)
            } else this.inputs.add(`e ${path}`)
            return
        }
        const there = existsSync(join(root, path))
        if (built && (there || path.startsWith(`${node}/dist`))) this.inputs.add(`O${kind === "l" || kind === "g" || kind === "t" ? kind : "f"} ${path}`)
        else if (there) this.whole(`${path}, which no commit holds`)
        else this.inputs.add(`e ${path}`)
        if (built && !there && tree.nodeBuilds(node) && node !== dir) this.absent.add(path)
    }

    /** A read under a `node_modules`: a copy of a sibling is the sibling's file, anything else is what the lockfile says of its package. */
    #installed(kind: string, path: string, found: Installed): void {
        const { root, tree } = this.#context
        const node = nodeOf(found.owner)
        if (node !== found.owner || found.name === "") {
            if (kind === "s" || kind === "z") return
            if (node === found.owner) this.inputs.add(`x ${found.owner} *`)
            else this.whole(`${path}, installed outside every package`)
            return
        }
        const sibling = tree.siblingCopy(found.owner, found.at)
        if (sibling === undefined) {
            this.inputs.add(`x ${found.owner} ${found.name.startsWith(".") ? "*" : found.name}`)
            return
        }
        // The CLI installs its siblings from npm and then those of this tree over them: what its lockfile says stands beside them.
        if (sibling.registry) this.inputs.add(`x ${found.owner} ${found.name}`)
        const twin = found.rest === "" ? sibling.dir : `${sibling.dir}/${found.rest}`
        if (kind === "r" && !same(join(root, path), join(root, twin))) {
            if (!sibling.registry) this.whole(`${path} is not what ${sibling.dir} holds now`)
            return
        }
        this.inputs.add(`j ${sibling.dir}/package.json`)
        this.#own(kind, twin)
    }

    read(kind: string, path: string): void {
        if (EMBEDDED_PATH.test(path)) {
            this.whole("a filename probe containing an absolute path")
            return
        }
        const found = installedOf(path)
        // A `node_modules` that git holds is a fixture, whose files the tree names; no install is ever tracked.
        if (found === undefined || this.#context.tree.dirs.has(path.slice(0, path.lastIndexOf("node_modules") + "node_modules".length))) this.#own(kind, path)
        else this.#installed(kind, path, found)
    }

    missing(text: string): void {
        const { name, from } = JSON.parse(text) as { readonly name: string; readonly from: string }
        if (name.startsWith("file:") || EMBEDDED_PATH.test(name) || name.includes("-/")) {
            this.whole("a missing module named with a file path")
            return
        }
        const path = below(this.#context.root.replaceAll("\\", "/"), from)
        const node = path === undefined ? undefined : nodeOf(path)
        const [first = "", second = ""] = name.split("/")
        if (node !== undefined && !name.startsWith("#")) this.inputs.add(`x ${node} ${first.startsWith("@") ? `${first}/${second}` : first}`)
    }

    /** What npm started: the shell of a script, whose programs write their own notes when they are Node's. */
    script(text: string): void {
        const { words } = JSON.parse(text) as { readonly words: readonly string[] }
        const [file = "", ...rest] = words
        const script = rest.at(-1) ?? file
        const stranger = /\bgit(?:\.exe)?$/iu.test(file) ? "git" : strangerIn(script)
        if (stranger !== undefined || script.length >= MOST_CHARS) this.whole(`a script that starts ${stranger ?? "more than its notes hold"}`)
    }

    program(text: string): void {
        const note = JSON.parse(text) as { readonly words: readonly string[]; readonly cwd: string; readonly named: boolean }
        if (reachesTree(note, this.#context.root.replaceAll("\\", "/"))) this.whole(`another program: ${note.words.slice(0, 4).join(" ")}`)
    }
}

const same = (left: string, right: string): boolean => {
    try {
        if (!statSync(left).isFile()) return true
        return readFileSync(left).equals(readFileSync(right))
    } catch {
        return false
    }
}

/** When a path was first written, or removed: the time, and for each process that did it the place of the note among its own. */
interface First {
    readonly at: number
    readonly places: ReadonlyMap<Process, number>
}

/** The first note of `kind` for each path. */
const firstOf = (processes: readonly Process[], wanted: string): Map<string, First> => {
    const first = new Map<string, First>()
    for (const process of processes) {
        process.notes.forEach(({ kind, at, text }, place) => {
            if (kind !== wanted) return
            const known = first.get(text)
            first.set(text, { at: Math.min(at, known?.at ?? at), places: new Map([[process, place], ...(known?.places ?? [])]) })
        })
    }
    return first
}

/** What one process read, and when. */
interface Moment {
    readonly process: Process
    readonly place: number
    readonly at: number
}

/** Whether `path` is a spec file of the package at `dir`. */
const isSpecOf = (path: string, dir: string): boolean => path.startsWith(`${dir}/`) && /\.(?:spec|test)\.[cm]?[jt]s$/u.test(path)

/** Whether something happened before a read: in one process its notes say so, between two only a clock that has moved on. The same millisecond is no proof. */
const isBefore = (first: First | undefined, { process, place, at }: Moment): boolean => first !== undefined && (first.at < at || (first.places.get(process) ?? Infinity) < place)

/** Whether what lies at `path` is the step's own work by then: it wrote the file itself, or it had removed that folder, or one the path lies in. */
const isOwnWork = (path: string, read: Moment, written: ReadonlyMap<string, First>, removed: ReadonlyMap<string, First>): boolean => {
    if (isBefore(written.get(path), read)) return true
    if (removed.size === 0) return false
    for (let folder = path; folder.includes("/");) {
        if (isBefore(removed.get(folder), read)) return true
        const parent = posix.dirname(folder)
        if (parent === folder) break
        folder = parent
    }
    return false
}

/**
 * The inputs of each owner of a step, from the folder its processes wrote their notes to. What the run itself read (`""`) is not mixed into its spec files:
 * the caller joins them. A file the step wrote before it read it, and all in a folder it had removed, is its own work and no input, unless the tree tracks it.
 */
export const ownerReads = (folder: string, context: ReadsContext): Map<Owner, OwnerReads> => {
    const root = context.root.replaceAll("\\", "/")
    const processes = readdirSync(folder).filter((file) => file.endsWith(".reads")).map((file) => readProcess(join(folder, file), root))
    const written = firstOf(processes, "w")
    const removed = firstOf(processes, "d")
    const found = new Map<Owner, Gatherer>()
    for (const process of processes) {
        const { owner, program, notes } = process
        const gatherer = found.get(owner) ?? new Gatherer(context)
        found.set(owner, gatherer)
        const isRunner = owner === "" && SPEC_RUNNER.test(program)
        const npm = /\/npm(?:-cli|-prefix)?\.js$|\/npx-cli\.js$/u.test(program)
        for (const [place, { kind, at, text }] of notes.entries()) {
            if (kind === "w" || kind === "d") continue
            if (kind === "m") gatherer.missing(text)
            else if (kind === "c") {
                if (npm) gatherer.script(text)
                else gatherer.program(text)
            } else if (kind === "n") {
                if (!QUIET_NATIVE.test(text)) gatherer.whole(`a native module: ${text.slice(text.lastIndexOf(NODE_MODULES))}`)
            } else {
                const path = below(root, text)
                if (path === undefined || path === "." && kind !== "g" && kind !== "t" && kind !== "l") continue
                if (RECORDER.test(path) || (!context.tree.holds(path) && isOwnWork(text, { process, place, at }, written, removed))) continue
                // Which spec files there are is the list of the step's units: one more or one less says nothing of the others.
                // The table it deals them out by says which machine takes a file, and nothing of the file.
                const isLooking = (kind === "r" && path === `${context.dir}/test/heavy-seconds.json`) || ((kind === "g" || kind === "l") && `${path}/`.startsWith(`${context.dir}/`)) || (kind === "s" && isSpecOf(path, context.dir))
                if (isRunner && isLooking) continue
                gatherer.read(kind, path)
            }
        }
    }
    const ignored = ignoredOf(context.root, [...new Set([...found.values()].flatMap(({ absent }) => [...absent]))])
    for (const { inputs, absent } of found.values()) {
        for (const path of absent) {
            if (ignored.has(path)) inputs.add(`Of ${path}`)
            // That no build brings it is what git ignores by now: a pattern more, and one may.
            else for (const file of ignoreFilesOf(path, context.tree)) inputs.add(`${context.tree.ids.has(file) ? "f" : "e"} ${file}`)
        }
    }
    return new Map([...found].map(([owner, { inputs, unnamed }]) => [owner, { inputs, unnamed: [...unnamed] }]))
}
