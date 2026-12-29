import childProcess from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import nodeModule, { registerHooks, syncBuiltinESMExports } from "node:module"
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import workerThreads, { isMainThread, SHARE_ENV, threadId } from "node:worker_threads"
import { MOST_CHARS, READS_FOLDER, READS_OWNER, READS_ROOT, withRecorder, withoutRecorder } from "./read-names.js"

/**
 * Loaded ahead of every Node process of one step of the harness gate (`NODE_OPTIONS=--import <this file>`): it writes down what the process read of the
 * repository, so that the step's record names its real inputs (step-reads.ts reads the notes back). It changes no answer of any call it watches.
 *
 * One file of notes per process and thread, in the folder `STARCI_READS`, a line written at the moment of each new read, so a process that is killed loses
 * nothing. The first line says for whom it read: a spec file (node starts one process for each) with everything that spec starts, or the run itself.
 * What it cannot follow it names instead: a program that is no Node process, and a native module. The reader of the notes decides what those mean.
 */

/**
 * The kinds of a note: `r` the content of a file, `s` whether a path is there, `z` what a stat says of it (its size too), `l` the names in a folder, `g` the
 * names under a folder, `t` everything under it, `w` a write, `d` a folder removed with all in it, `j` a manifest read by a tool that resolves modules or a lockfile read by npm (never for the version of the package itself), `m` a module that was not found, `c` another program,
 * `n` a native module.
 */
export type NoteKind = "r" | "s" | "z" | "l" | "g" | "t" | "w" | "d" | "j" | "m" | "c" | "n"

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown

/** The tools that read a `package.json` to resolve a module or to find a script. The one that asks is the first file of the call stack that is not Node's own. */
const RESOLVERS = /[\\/]node_modules[\\/](?:typescript|npm|eslint|@eslint[\\/][\w-]+|jiti|@typescript-eslint[\\/][\w-]+)[\\/]/u

/** npm's own code. `npm exec`, which the gate starts a test step with, reads the lockfile of the folder to know what is installed there. */
const NPM = /[\\/]node_modules[\\/]npm[\\/]/u

const slashed = (path: string): string => path.replaceAll("\\", "/")

const start = (folder: string, rootPath: string): void => {
    const root = slashed(resolve(rootPath)).toLowerCase()
    const spec = isMainThread && process.env.NODE_TEST_CONTEXT?.startsWith("child") === true ? process.argv[1] : undefined
    const owner = process.env[READS_OWNER] ?? (spec === undefined ? "" : slashed(resolve(spec)))
    const { openSync, writeSync } = fs
    // A recorder already watching this process must see a new output. An append would depend on prior content.
    const notes = openSync(join(folder, `${String(process.pid)}-${String(threadId)}-${randomBytes(4).toString("hex")}.reads`), "wx")
    writeSync(notes, `${JSON.stringify({ owner, argv: process.argv.slice(0, 2).map(slashed) })}\n`)
    const seen = new Set<string>()

    const inside = (path: string): boolean => {
        const low = path.toLowerCase()
        return low === root || low.startsWith(`${root}/`)
    }
    const line = (kind: NoteKind, text: string): void => {
        const key = `${kind}\t${text}`
        if (seen.has(key)) return
        seen.add(key)
        writeSync(notes, `${kind}\t${String(Date.now())}\t${text}\n`)
    }
    const pathOf = (value: unknown): string | undefined => {
        if (typeof value === "string") return value
        if (value instanceof URL) return value.protocol === "file:" ? fileURLToPath(value) : undefined
        return Buffer.isBuffer(value) ? value.toString() : undefined
    }
    const note = (kind: NoteKind, value: unknown): void => {
        const given = pathOf(value)
        if (given === undefined || given.includes("\0")) return
        const path = slashed(resolve(given))
        if (inside(path)) line(kind, path)
    }
    const isAskedBy = (tools: RegExp): boolean => {
        const caller = (new Error("who reads").stack ?? "").split("\n").slice(1).find((frame) => !frame.includes("node:") && !frame.includes("read-trace"))
        return caller !== undefined && tools.test(caller)
    }
    const byResolver = (): boolean => isAskedBy(RESOLVERS)
    /** A manifest a resolver read for the shape of a package, a lockfile npm read for what is installed, or a file somebody read for its content. */
    const content = (value: unknown): void => {
        const name = basename(pathOf(value) ?? "")
        const isShape = (name.endsWith("package.json") && byResolver()) || (name === "package-lock.json" && isAskedBy(NPM))
        note(isShape ? "j" : "r", value)
    }
    /** A stat: a tool that resolves modules asks whether the path is there; what anybody else asks may be its size. */
    const stated = (value: unknown): void => {
        const given = pathOf(value)
        if (given !== undefined && inside(slashed(resolve(given)))) note(byResolver() ? "s" : "z", value)
    }
    const opened = (value: unknown, flags: unknown): void => {
        const text = typeof flags === "string" ? flags : ""
        const bits = typeof flags === "number" ? flags : 0
        const writes = /[wa+]/u.test(text) || (bits & 3) !== 0
        const reads = typeof flags === "number" ? (bits & 3) !== 1 : text === "" || /[r+]/u.test(text)
        if (reads) content(value)
        if (writes) note("w", value)
    }
    const recursive = (options: unknown): boolean => typeof options === "object" && options !== null && "recursive" in options && options.recursive === true

    const watchers: Readonly<Record<string, (args: readonly unknown[]) => void>> = {
        readFile: ([path]) => { content(path) },
        open: ([path, flags]) => { opened(path, typeof flags === "function" ? undefined : flags) },
        openAsBlob: ([path]) => { content(path) },
        createReadStream: ([path]) => { content(path) },
        stat: ([path]) => { stated(path) },
        lstat: ([path]) => { stated(path) },
        exists: ([path]) => { note("s", path) },
        access: ([path]) => { note("s", path) },
        realpath: ([path]) => { note("s", path) },
        readlink: ([path]) => { note("s", path) },
        readdir: ([path, options]) => { note(recursive(options) ? "g" : "l", path) },
        opendir: ([path, options]) => { note(recursive(options) ? "g" : "l", path) },
        glob: ([, options]) => { note("g", typeof options === "object" && options !== null && "cwd" in options ? options.cwd : ".") },
        copyFile: ([from, to]) => { content(from); note("w", to) },
        cp: ([from, to]) => { note("t", from); note("w", to) },
        writeFile: ([path]) => { note("w", path) },
        appendFile: ([path]) => { note("w", path) },
        createWriteStream: ([path]) => { note("w", path) },
        rename: ([from, to]) => { note("t", from); note("w", to) },
        link: ([from, to]) => { note("t", from); note("w", to) },
        // What lies behind a link is read under the link's own name, which may be outside the repository: its target counts whole, from the folder of the link.
        symlink: ([target, path]) => {
            const [from, to] = [pathOf(target), pathOf(path)]
            if (from !== undefined && to !== undefined) note("t", resolve(dirname(resolve(to)), from))
            note("w", path)
        },
    }
    const watch = (holder: object, name: string, before: (args: readonly unknown[]) => void): void => {
        const original: unknown = Reflect.get(holder, name)
        if (typeof original !== "function") return
        const call = original as AnyFunction
        const watched = function (this: unknown, ...args: unknown[]): unknown {
            before(args)
            return (new.target as unknown) === undefined ? Reflect.apply(call, this, args) : Reflect.construct(call, args, new.target)
        }
        // `realpath.native`, the promise form `util.promisify` looks for, the name and the length: whoever looks finds the function it knew.
        for (const key of Reflect.ownKeys(call)) {
            const own = Reflect.getOwnPropertyDescriptor(call, key)
            if (own !== undefined && key !== "prototype") Reflect.defineProperty(watched, key, own)
        }
        Reflect.set(holder, name, watched)
        const native: unknown = Reflect.get(call, "native")
        if (typeof native === "function") {
            const nativeCall = native as AnyFunction
            Reflect.set(watched, "native", function (this: unknown, ...args: unknown[]): unknown {
                before(args)
                return Reflect.apply(nativeCall, this, args)
            })
        }
    }
    for (const [name, before] of Object.entries(watchers)) {
        for (const form of [name, `${name}Sync`]) watch(fs, form, before)
        watch(fs.promises, name, before)
    }
    // Only the one that is done when it returns: what is read while the others still remove may be of either state.
    // Noted once it is done: a removal that failed left what was there.
    const remove = fs.rmSync
    const { rmSync } = {
        rmSync: (path: fs.PathLike, options?: fs.RmOptions): void => {
            remove(path, options)
            if (recursive(options)) note("d", path)
        },
    }
    Reflect.set(fs, "rmSync", rmSync)

    /** Another program: its name, where it runs, and every argument or own variable that names a place of the repository. */
    const program = (file: unknown, args: readonly unknown[], cwd: unknown, env: Readonly<Record<string, unknown>> | undefined): void => {
        const words = [file, ...args].map(String)
        const variables = Object.entries(env ?? {}).filter(([key, value]) => value !== process.env[key]).map(([, value]) => String(value))
        const where = slashed(resolve(pathOf(cwd) ?? "."))
        const named = [...words, ...variables].some((word) => slashed(word).toLowerCase().includes(root))
        if (inside(where) || named) line("c", JSON.stringify({ words: words.map((word) => word.slice(0, MOST_CHARS)).slice(0, 12), cwd: inside(where) ? where : "", named }))
    }
    const isNode = (file: unknown): boolean => typeof file === "string" && (file === process.execPath || /(?:^|[\\/])node(?:\.exe)?$/iu.test(file))
    const carried: Readonly<Record<string, string>> = { [READS_FOLDER]: folder, [READS_ROOT]: rootPath, ...(owner === "" ? {} : { [READS_OWNER]: owner }) }
    // A spec sees the environment it would have without the notes: every child gets them back below. Node's own test runner starts its processes past these doors, so it keeps them.
    if (!process.execArgv.includes("--test")) {
        for (const name of [READS_FOLDER, READS_ROOT, READS_OWNER]) Reflect.deleteProperty(process.env, name)
        const options = withoutRecorder(process.env.NODE_OPTIONS)
        if (options === "") Reflect.deleteProperty(process.env, "NODE_OPTIONS")
        else process.env.NODE_OPTIONS = options
    }
    /** The environment of a child: with the notes in it, whatever its parent left out. One that names a folder of notes of its own keeps that, and what it reads is unknown here. */
    const environment = (given: unknown): Record<string, string | undefined> => {
        const env = { ...(typeof given === "object" && given !== null ? given as Record<string, string | undefined> : process.env) }
        if (env[READS_FOLDER] !== undefined && env[READS_FOLDER] !== folder) {
            line("c", JSON.stringify({ words: ["a process that notes for somebody else"], cwd: "", named: true }))
            return env
        }
        return { ...env, ...carried, NODE_OPTIONS: withRecorder(env.NODE_OPTIONS) }
    }

    interface Asked { args: readonly unknown[]; options: Record<string, unknown> }
    /** The arguments and the options of `spawn(file, args?, options?)`. */
    const asked = (rest: readonly unknown[]): Asked => {
        const args = Array.isArray(rest[0]) ? rest[0] as unknown[] : []
        const found = rest.find((each) => typeof each === "object" && each !== null && !Array.isArray(each))
        return { args, options: { ...(found as Record<string, unknown> | undefined) } }
    }
    const started = (name: "spawn" | "spawnSync" | "execFile" | "execFileSync" | "fork"): void => {
        const call = Reflect.get(childProcess, name) as AnyFunction
        const watched = function (this: unknown, file: unknown, ...rest: unknown[]): unknown {
            const { args, options } = asked(rest)
            const shell = options.shell !== undefined && options.shell !== false
            if (shell || (name !== "fork" && !isNode(file))) program(file, args, options.cwd, options.env as Record<string, unknown> | undefined)
            else if (name === "fork") note("r", resolve(pathOf(options.cwd) ?? ".", pathOf(file) ?? "."))
            const callback = rest.find((each) => typeof each === "function")
            return Reflect.apply(call, this, [file, args, { ...options, env: environment(options.env) }, ...(callback === undefined ? [] : [callback])])
        }
        for (const key of Reflect.ownKeys(call)) {
            const own = Reflect.getOwnPropertyDescriptor(call, key)
            if (own !== undefined && key !== "prototype") Reflect.defineProperty(watched, key, own)
        }
        Reflect.set(childProcess, name, watched)
    }
    for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "fork"] as const) started(name)
    for (const name of ["exec", "execSync"] as const) {
        const call = Reflect.get(childProcess, name) as AnyFunction
        const watched = function (this: unknown, command: unknown, ...rest: unknown[]): unknown {
            const { options } = asked(rest)
            program(command, [], options.cwd, options.env as Record<string, unknown> | undefined)
            const callback = rest.find((each) => typeof each === "function")
            return Reflect.apply(call, this, [command, { ...options, env: environment(options.env) }, ...(callback === undefined ? [] : [callback])])
        }
        for (const key of Reflect.ownKeys(call)) {
            const own = Reflect.getOwnPropertyDescriptor(call, key)
            if (own !== undefined && key !== "prototype") Reflect.defineProperty(watched, key, own)
        }
        Reflect.set(childProcess, name, watched)
    }

    // A worker starts with the notes too, whatever its environment leaves out; one that runs a text instead of a file, or lives in this environment, does without them.
    workerThreads.Worker = new Proxy(workerThreads.Worker, {
        construct: (target, [file, options]: [unknown, Record<string, unknown> | undefined], self: (...args: unknown[]) => object) => {
            if (options?.eval === true || options?.env === SHARE_ENV) line("c", JSON.stringify({ words: ["a worker nothing can be loaded into"], cwd: "", named: true }))
            const given = options?.env === SHARE_ENV ? options : { ...options, env: environment(options?.env) }
            return Reflect.construct(target, [file, given], self) as object
        },
    })

    const load = Reflect.get(process, "dlopen") as AnyFunction
    Reflect.set(process, "dlopen", function (this: unknown, ...args: unknown[]): unknown {
        line("n", slashed(String(args[1])))
        return Reflect.apply(load, this, args)
    })

    const missing = (specifier: string, parent: unknown): void => {
        const from = typeof parent === "string" && parent.startsWith("file:") ? fileURLToPath(parent) : String(parent)
        if (specifier.startsWith(".") || isAbsolute(specifier)) note("s", resolve(from, "..", specifier))
        else if (!specifier.startsWith("node:") && inside(slashed(resolve(from)))) line("m", JSON.stringify({ name: specifier, from: slashed(resolve(from)) }))
    }
    /**
     * A module found. `require.resolve` comes here as `require` does, and of a manifest it only says where the package lies: that counts without its version. A `require`
     * that loads the manifest then reads it through `fs`, where it is noted for its content. `import.meta.resolve` asks for the place too; an `import` reads it past every
     * door, so it counts as read here, and says that it wants JSON, without which Node loads none.
     */
    const located = (path: string, isPlace: boolean): void => { note(isPlace && basename(path) === "package.json" ? "j" : "r", path) }
    registerHooks({
        resolve: (specifier, context, next) => {
            try {
                const found = next(specifier, context)
                if (found.url.startsWith("file:")) located(fileURLToPath(found.url.replace(/[?#].*$/u, "")), context.conditions.includes("require") || context.importAttributes.type !== "json")
                return found
            } catch (error) {
                missing(specifier, context.parentURL)
                throw error
            }
        },
    })
    // `require.resolve` answers without a load.
    const finder = nodeModule as unknown as { _resolveFilename: AnyFunction }
    const find = finder._resolveFilename
    finder._resolveFilename = function (this: unknown, ...args: unknown[]): unknown {
        const found = Reflect.apply(find, this, args)
        if (typeof found === "string" && (isAbsolute(found) || found.includes(sep))) located(found, true)
        return found
    }
    syncBuiltinESMExports()
}

const { [READS_FOLDER]: folder, [READS_ROOT]: root } = process.env
if (folder !== undefined && root !== undefined && fs.existsSync(folder)) start(folder, root)
