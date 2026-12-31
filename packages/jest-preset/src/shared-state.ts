// shared-state.ts - what the unit specs of one process share (shared-environment.ts, shared-runtime.ts): the environment and the libraries loaded in it. Loading
// NestJS, typeorm and the rest takes most of the time of a unit spec, so they are loaded once per process; the app's own files are loaded anew for every spec, so a
// spec finds the module state, the mocks and the coverage it would find alone.
import { KeptObjects, type Change } from "./kept-objects.ts"

/** The folder of the innermost installed package a library file is of. */
const packageOf = (file: string): string => /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/u.exec(file)?.[0] ?? file
const isObject = (value: unknown): value is object => (typeof value === "object" && value !== null) || typeof value === "function"

/** A library file that was loaded and what came with it. */
export interface SharedModule {
  /** The library files it requires. */
  readonly children: Set<string>
  /** What was read while it was being loaded, and by its own code after that, in the entries of `SharedRuntime.reads`: it may remember the answer. */
  readonly reads: Set<string>
  /** What loading it changed on the globals or on another library (reflect-metadata adds to Reflect, a dayjs plugin to dayjs). */
  changes: readonly Change[]
}

/** The members the runtime and the environment ask of each other through a state. */
export interface CurrentRuntime {
  requireModuleOrMock(from: string, moduleName: string): unknown
  requireInternalModule(from: string, to?: string): unknown
}

/** One environment kept from spec file to spec file. */
export class SharedState {
  /** The library modules by path, in the shape of Jest's module registry. */
  readonly libraries = new Map<string, unknown>()
  /** Jest's own modules inside the environment (its circus aside, which every file loads anew). */
  readonly internals = new Map<string, unknown>()
  readonly modules = new Map<string, SharedModule>()
  readonly globals = new KeptObjects()
  readonly exported = new KeptObjects()
  /** The library files the app has been given, each with the objects that are kept for it. */
  private readonly handedOut = new Map<string, object[]>()
  /** The copies of Node's own modules the files are handed (noting.ts). */
  readonly copies = new Map<string, unknown>()
  /** The runtime of the file that runs now: a library loaded for an earlier file requires through it. */
  current: CurrentRuntime | undefined
  /** The spec files this environment has run. */
  readonly files: string[] = []

  /** The app is given what `file` exports: it is kept as it is now, so that what a spec does to it is taken back. */
  handOut(file: string, exported: unknown): void {
    if (this.handedOut.has(file)) return
    const objects: object[] = []
    this.handedOut.set(file, objects)
    if (isObject(exported)) this.exported.holdDeep(exported, 2, (object) => objects.push(object))
  }

  /**
   * Puts the libraries back to what they were when the app was given them, and answers whether all of it went back. A library that put functions on itself while a
   * file ran (zod does when its first schema is made, dayjs for a plugin) may remember that it did, so it is not mended: the next file loads it, and what required it, anew.
   */
  restoreLibraries(): boolean {
    const extended = this.exported.extended()
    if (extended.size > 0) this.drop(extended)
    return this.exported.restore().length === 0
  }

  private drop(objects: ReadonlySet<object>): void {
    const packages = new Set<string>()
    for (const [file, own] of this.handedOut) {
      const met = own.filter((object) => objects.has(object))
      if (met.length === 0) continue
      const near = [...this.requiredBy(file)]
      const defining = near.filter((candidate) => met.some((object) => this.exports(candidate, object)))
      for (const candidate of defining.length > 0 ? defining : near) packages.add(packageOf(candidate))
    }
    const gone = new Set([...this.libraries.keys()].filter((file) => packages.has(packageOf(file))))
    for (let size = -1; size < gone.size;) {
      size = gone.size
      for (const [file, { children }] of this.modules) if (!gone.has(file) && [...children].some((child) => gone.has(child))) gone.add(file)
    }
    for (const file of gone) {
      this.libraries.delete(file)
      this.modules.delete(file)
      for (const object of this.handedOut.get(file) ?? []) this.exported.forget(object)
      this.handedOut.delete(file)
    }
  }

  /** `file` and every library file it requires, near and far. */
  private requiredBy(file: string): Set<string> {
    const all = new Set<string>()
    const open = [file]
    for (let next = open.pop(); next !== undefined; next = open.pop()) {
      if (all.has(next)) continue
      all.add(next)
      open.push(...(this.modules.get(next)?.children ?? []))
    }
    return all
  }

  /** Whether a loaded file has `object` as an export of its own, or as the prototype of one. */
  private exports(file: string, object: object): boolean {
    const exported = (this.libraries.get(file) as { readonly exports?: unknown } | undefined)?.exports
    if (!isObject(exported)) return false
    if (exported === object) return true
    return Reflect.ownKeys(exported).some((key) => {
      const value: unknown = Reflect.getOwnPropertyDescriptor(exported, key)?.value
      return isObject(value) && (value === object || Reflect.getOwnPropertyDescriptor(value, "prototype")?.value === object)
    })
  }

  /** The record of a library file, made when it is first asked for. */
  moduleOf(file: string): SharedModule {
    let module = this.modules.get(file)
    if (module === undefined) this.modules.set(file, (module = { children: new Set(), reads: new Set(), changes: [] }))
    return module
  }
}
