// noting.ts - what a spec reads through Node's own modules (spec-loaded-runtime.ts). Jest's module registry names every module a spec loads, but a spec that reads
// the repository with `fs` loads nothing: the check cache would keep its green while what it read changes. The registry hands the spec (and every library the spec
// loads) these copies of `fs`, `child_process` and `worker_threads`, which say every path read or looked for, every folder listed and every process started.
import path from "node:path"
import { fileURLToPath } from "node:url"

/** What a copy reports: a path read or looked for, a folder listed, and something whose reads cannot be seen (a process, a worker, a glob). */
export interface Noter {
  read(file: string): void
  list(folder: string): void
  hidden(reason: "worker" | "process" | "glob" | "cluster"): void
}

const READS = ["access", "accessSync", "copyFile", "copyFileSync", "createReadStream", "exists", "existsSync", "lstat", "lstatSync", "open", "openSync", "openAsBlob", "readFile", "readFileSync", "readlink", "readlinkSync", "realpath", "realpathSync", "stat", "statSync"]
const LISTS = ["cp", "cpSync", "opendir", "opendirSync", "readdir", "readdirSync", "watch", "watchFile"]
const HIDDEN_FS = ["glob", "globSync"]
const STARTS = ["exec", "execFile", "execFileSync", "execSync", "fork", "spawn", "spawnSync"]
const PROMISIFIED = Symbol.for("nodejs.util.promisify.custom")

type Fn = (this: unknown, ...args: unknown[]) => unknown

const pathOf = (value: unknown): string | undefined => {
  if (typeof value === "string") return path.resolve(value)
  if (Buffer.isBuffer(value)) return path.resolve(value.toString())
  if (value instanceof URL && value.protocol === "file:") return fileURLToPath(value)
  return undefined
}

/** `original` with `before` run on its first argument, carrying every property of the original (its `native`, its promisified form). */
function watched(original: Fn, before: (first: unknown) => void): Fn {
  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    before(args[0])
    return original.apply(this, args)
  }
  for (const key of Reflect.ownKeys(original)) {
    const descriptor = Object.getOwnPropertyDescriptor(original, key) as PropertyDescriptor
    const inner: unknown = key === "native" || key === PROMISIFIED ? Reflect.get(original, key) : undefined
    if (typeof inner === "function" && inner !== original) Object.defineProperty(wrapped, key, { value: watched(inner as Fn, before), configurable: true, enumerable: key === "native", writable: true })
    else if (Object.getOwnPropertyDescriptor(wrapped, key)?.configurable !== false) Object.defineProperty(wrapped, key, descriptor)
  }
  return wrapped
}

/** A copy of a module object whose named functions report; every other member is the original's. A spy a spec sets lands on the copy. */
function copyOf(module: object, watches: ReadonlyArray<readonly [readonly string[], (first: unknown) => void]>): Record<string, unknown> {
  const copy = Object.create(Object.getPrototypeOf(module) as object | null) as Record<string, unknown>
  for (const key of Reflect.ownKeys(module)) {
    const descriptor = Object.getOwnPropertyDescriptor(module, key) as PropertyDescriptor
    Object.defineProperty(copy, key, "value" in descriptor ? { ...descriptor, configurable: true, writable: true } : { ...descriptor, configurable: true })
  }
  for (const [names, before] of watches) {
    for (const name of names) {
      const original = copy[name]
      if (typeof original === "function") Object.defineProperty(copy, name, { value: watched(original as Fn, before), configurable: true, enumerable: true, writable: true })
    }
  }
  return copy
}

/** The copy of `fs` or `fs/promises`. */
function fsCopy(module: object, note: Noter): Record<string, unknown> {
  const read = (first: unknown): void => {
    const file = pathOf(first)
    if (file !== undefined) note.read(file)
  }
  const list = (first: unknown): void => {
    const folder = pathOf(first)
    if (folder !== undefined) note.list(folder)
  }
  const copy = copyOf(module, [[READS, read], [LISTS, list], [HIDDEN_FS, () => note.hidden("glob")]])
  const promises = (module as { promises?: object }).promises
  if (promises !== undefined) Object.defineProperty(copy, "promises", { value: fsCopy(promises, note), configurable: true, enumerable: true, writable: true })
  return copy
}

/** The module a spec is handed for `name` in place of Node's own, undefined when Node's own is handed out. */
export function notedModule(name: string, load: (name: string) => unknown, note: Noter): unknown {
  if (name === "fs" || name === "fs/promises") return fsCopy(load(name) as object, note)
  if (name === "child_process") return copyOf(load(name) as object, [[STARTS, () => note.hidden("process")]])
  if (name === "worker_threads") {
    const threads = load(name) as { Worker: new (...args: unknown[]) => object }
    const copy = copyOf(threads as unknown as object, [])
    copy["Worker"] = class extends threads.Worker {
      constructor(...args: unknown[]) {
        note.hidden("worker")
        super(...args)
      }
    }
    return copy
  }
  if (name === "cluster") note.hidden("cluster")
  return undefined
}
