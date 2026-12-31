// shared-runtime.ts - the Jest runtime of the unit project: Jest's own, in which the libraries under node_modules are loaded once per process (shared-state.ts) and
// the app's files once per spec, as Jest does. A spec that resets the modules, or puts a mock on a library, gets libraries of its own from there on. The runtime also
// decides what a straight import loads (straight-imports.ts): the file that defines the name or, in a spec that mocks a file of the app, what the source says.
//
// In the unit run of the check (STARCI_SPEC_COVERAGE_DIR) it records what the spec read: the source of each module it requires, whoever loaded a shared one, and what
// its code and the libraries read through Node's own modules (noting.ts). At teardown, before the spec's result leaves the worker, it writes them reduced by
// `loadedOf` to `<dir>/loaded/<specCoverageFileName(spec)>`; the reporter moves that list onto the spec's file, and the cache keys the spec's record on it.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import type { TestResult } from "@jest/test-result"
import type { Change } from "./kept-objects.ts"
import { redo } from "./kept-objects.ts"
import { LOADED_FOLDER, loadedOf, specCoverageFileName } from "./spec-coverage.ts"
import { notedModule } from "./noting.ts"
import type { Noter } from "./noting.ts"
import type { SharedState } from "./shared-state.ts"
import { straightSpecifier } from "./straight-imports.ts"

const fromJest = createRequire(require.resolve("jest"))
const fromCore = createRequire(fromJest.resolve("@jest/core"))
const fromRunner = createRequire(fromCore.resolve("jest-runner"))

type V8Coverage = NonNullable<TestResult["v8Coverage"]>
interface ModuleObject { readonly filename: string; exports: unknown }
type Registry = Map<string, unknown>
interface RequireOptions { readonly isInternalModule?: boolean }
type Require = ((moduleName: string) => unknown) & object
type JestObject = Record<string, (...args: unknown[]) => unknown>
interface ResolverLike { isCoreModule(name: string): boolean; getMockModule(from: string, name: string): string | null }

/** The part of jest-runtime this runtime extends or calls. */
interface RuntimeBase {
  _moduleRegistry: Registry
  _internalModuleRegistry: Registry
  readonly _coverageOptions: unknown
  _isolatedModuleRegistry: Registry | null
  _resolver: ResolverLike
  readFileBuffer(filename: string): Buffer
  requireModule(from: string, moduleName?: string, options?: RequireOptions, isRequireActual?: boolean): unknown
  requireModuleOrMock(from: string, moduleName: string): unknown
  requireInternalModule(from: string, to?: string): unknown
  resetModules(): void
  getAllV8CoverageInfoCopy(): V8Coverage
  teardown(): void
  _resolveCjsModule(from: string, to?: string): string
  _requireCoreModule(moduleName: string, supportPrefix?: boolean): unknown
  _createRequireImplementation(from: ModuleObject, options?: RequireOptions): Require
  _createJestObjectFor(from: string): JestObject
}
interface EnvironmentLike { readonly shared?: SharedState; readonly global?: { readonly process?: { getBuiltinModule?: unknown } } }
/** jest-runtime's constructor arguments, as jest-runner passes them. */
type RuntimeArgs = [config: unknown, environment: EnvironmentLike, resolver: unknown, transformer: unknown, cacheFS: unknown, coverageOptions: unknown, testPath: string, globalConfig: { readonly rootDir: string }]
const JestRuntime = (fromRunner("jest-runtime") as { default: new (...args: RuntimeArgs) => RuntimeBase }).default

/** The preset's own files (its setup files, the doubles a spec imports) are the spec's, not a library's. */
const PRESET = __dirname + path.sep
const isLibrary = (file: string): boolean => /[\\/]node_modules[\\/]/u.test(file) && !file.startsWith(PRESET)
/** Jest's own packages that keep what one spec file did: its test tree, its matchers and serializers, its source maps. Every file loads these anew. */
const PER_FILE = /[\\/]node_modules[\\/](?:jest-circus|expect|@jest[\\/]expect|jest-snapshot|source-map-support)[\\/](?!.*[\\/]node_modules[\\/])/u
/** Where `expect` keeps its matchers, for good: what a spec adds to them is taken back. */
const MATCHERS = Symbol.for("$$jest-matchers-object")
const MOCKS = ["mock", "doMock", "setMock", "unstable_mockModule"] as const

/** What a runtime read, created on the first read, which comes while the base constructor runs: a path, `!list:<folder>` or `!child:<kind>`. */
const reads = new WeakMap<object, Set<string>>()
const readsOf = (runtime: object): Set<string> => {
  let entries = reads.get(runtime)
  if (entries === undefined) reads.set(runtime, (entries = new Set()))
  return entries
}

/** The files on the call stack, the nearest first. */
function callers(): string[] {
  const { prepareStackTrace } = Error
  try {
    Error.prepareStackTrace = (_error, sites) => sites.map((site) => site.getFileName() ?? "").filter((file) => file !== "")
    return new Error("callers").stack as unknown as string[]
  } finally {
    Error.prepareStackTrace = prepareStackTrace
  }
}

class SharedRuntime extends JestRuntime {
  private readonly state: SharedState | undefined
  private readonly global: EnvironmentLike["global"]
  private readonly testPath: string
  private readonly root: string
  /** Where the list of what the spec read goes, undefined when nobody asked for one. */
  private readonly listFile: string | undefined
  /** The shared library files the spec reached, whoever loaded them. */
  private readonly reached = new Set<string>()
  /** The app's registry while a library is being loaded into the shared one. */
  private appRegistry: Registry | undefined
  /** The library files loaded since the app asked for one that was not there, undefined while none is being loaded. */
  private loading: string[] | undefined
  /** The library files being loaded, the innermost last. */
  private readonly stack: string[] = []
  /** The spec loads its own libraries from here on. */
  private apart = false
  private matchersKept = false
  /** A file of the app is mocked: imports lead where the source says. */
  private asWritten = false
  private readonly copies: Map<string, unknown>
  private answer: { readonly coverage: V8Coverage; readonly greenAlone: number } | undefined

  constructor(...args: RuntimeArgs) {
    super(...args)
    const [, environment, , , , , testPath, globalConfig] = args
    this.state = environment.shared
    this.global = environment.global
    this.testPath = testPath
    this.root = globalConfig.rootDir
    const dir = process.env["STARCI_SPEC_COVERAGE_DIR"]
    if (dir) {
      this.listFile = path.join(dir, LOADED_FOLDER, specCoverageFileName(path.relative(this.root, testPath).split(path.sep).join("/")))
      this.noteBuiltins()
    }
    this.copies = this.state?.copies ?? new Map<string, unknown>()
    if (this.state === undefined) return
    this.state.current = this
    for (const file of this.state.internals.keys()) if (PER_FILE.test(file)) this.state.internals.delete(file)
    this._internalModuleRegistry = this.state.internals
  }

  /** The spec's verdict and coverage come from a run of its own (spec-runner.ts); `greenAlone` says after how many others it had failed when only that run is green. */
  answerWith(coverage: V8Coverage, greenAlone: number): void {
    this.answer = { coverage, greenAlone }
  }

  override getAllV8CoverageInfoCopy(): V8Coverage {
    return this.answer?.coverage ?? super.getAllV8CoverageInfoCopy()
  }

  override requireModuleOrMock(from: string, moduleName: string): unknown {
    const straight = straightSpecifier(moduleName)
    return super.requireModuleOrMock(from, straight === undefined ? moduleName : this.asWritten ? straight.source : straight.file)
  }

  override requireModule(from: string, moduleName?: string, options?: RequireOptions, isRequireActual?: boolean): unknown {
    const load = (): unknown => super.requireModule(from, moduleName, options, isRequireActual)
    const { state } = this
    if (state !== undefined && options?.isInternalModule === true) return this.keepMatchers(state, this.loadInternal(state, from, moduleName, load))
    // From here on the app's code runs; what is on the globals for good by now is Jest's own.
    if (from === this.testPath && moduleName === undefined) state?.globals.acceptFixed()
    if (state === undefined || this.apart || this._isolatedModuleRegistry !== null) return load()
    if (moduleName !== undefined && this._resolver.isCoreModule(moduleName)) return load()
    let file: string
    try {
      file = this._resolveCjsModule(from, moduleName)
    } catch {
      return load()
    }
    if (!isLibrary(file)) return this.within(this.appRegistry ?? this._moduleRegistry, load)
    const manual = moduleName === undefined ? null : this._resolver.getMockModule(from, moduleName)
    if (manual !== null && manual !== undefined && manual !== file) {
      this.takeLibraries()
      return load()
    }
    const inner = this.stack.at(-1)
    if (isLibrary(from)) state.moduleOf(from).children.add(file)
    else if (inner !== undefined) state.moduleOf(inner).children.add(file)
    const known = state.libraries.get(file) as ModuleObject | undefined
    if (known !== undefined) {
      this.reach(state, file)
      return this.handOut(state, file, from, known.exports)
    }
    this.reached.add(file)
    const loaded = this.loading === undefined ? this.loadOutermost(state, file, load) : this.loadLibrary(state, file, load)
    return this.handOut(state, file, from, loaded)
  }

  override resetModules(): void {
    // Also called by the base constructor and by teardown, where nothing is read from it any more.
    this.apart = true
    super.resetModules()
  }

  override _createRequireImplementation(from: ModuleObject, options?: RequireOptions): Require {
    const own = super._createRequireImplementation(from, options)
    const { state } = this
    const internal = options?.isInternalModule === true
    if (state === undefined || (internal ? PER_FILE.test(from.filename) : !isLibrary(from.filename))) return own
    // The module outlives this runtime: what it requires later goes through the one of the file that runs then.
    const through = (moduleName: string): unknown => {
      const runtime = state.current ?? this
      return internal ? runtime.requireInternalModule(from.filename, moduleName) : runtime.requireModuleOrMock(from.filename, moduleName)
    }
    return Object.defineProperties(through, Object.getOwnPropertyDescriptors(own)) as Require
  }

  override _createJestObjectFor(from: string): JestObject {
    const jestObject = super._createJestObjectFor(from)
    if (this.state === undefined || isLibrary(from)) return jestObject
    for (const name of MOCKS) {
      const original = jestObject[name]
      if (original === undefined) continue
      jestObject[name] = (...args) => {
        this.mocked(from, String(args[0]))
        return original(...args)
      }
    }
    for (const name of ["enableAutomock", "autoMockOn"]) {
      const original = jestObject[name]
      if (original !== undefined) jestObject[name] = (...args) => {
        this.takeLibraries()
        this.asWritten = true
        return original(...args)
      }
    }
    return jestObject
  }

  override _requireCoreModule(moduleName: string, supportPrefix?: boolean): unknown {
    if (this.listFile === undefined) return super._requireCoreModule(moduleName, supportPrefix)
    const name = moduleName.replace(/^node:/u, "")
    if (this.copies.has(name)) return this.copies.get(name)
    const noted = notedModule(name, (id) => super._requireCoreModule(id, supportPrefix), this.noter())
    if (noted === undefined) return super._requireCoreModule(moduleName, supportPrefix)
    this.copies.set(name, noted)
    if (typeof noted === "object" && noted !== null) this.state?.globals.hold(noted)
    return noted
  }

  override readFileBuffer(filename: string): Buffer {
    this.note(filename)
    return super.readFileBuffer(filename)
  }

  override teardown(): void {
    this.writeList()
    // The base clears both registries, and the shared one stays.
    if (this.state !== undefined) this._internalModuleRegistry = new Map()
    super.teardown()
  }

  /** Loads a library file the app asked for, and keeps for each file of it what loading it changed on the globals or on another library. */
  private loadOutermost(state: SharedState, file: string, load: () => unknown): unknown {
    const before = new Map<object, Map<PropertyKey, Change["after"]>>()
    for (const { object, key, after } of [...state.globals.changes(), ...state.exported.changes()]) before.set(object, (before.get(object) ?? new Map<PropertyKey, Change["after"]>()).set(key, after))
    this.loading = []
    this.appRegistry = this._moduleRegistry
    try {
      return this.within(state.libraries, () => this.loadLibrary(state, file, load))
    } finally {
      const loaded = this.loading
      this.loading = undefined
      this.appRegistry = undefined
      const made = [...state.globals.changes(), ...state.exported.changes()].filter(({ object, key, after }) => {
        const was = before.get(object)
        return was?.has(key) !== true || was.get(key)?.value !== after?.value || was.get(key)?.get !== after?.get
      })
      if (made.length > 0) this.attribute(state, file, loaded, made)
      state.globals.acceptFixed()
    }
  }

  /** A module of Jest's own is every spec's that reaches it, whoever loaded it, so that what a spec records does not hang on the order of the files. */
  private loadInternal(state: SharedState, from: string, moduleName: string | undefined, load: () => unknown): unknown {
    if (this.listFile === undefined || (moduleName !== undefined && this._resolver.isCoreModule(moduleName))) return load()
    let file: string
    try {
      file = this._resolveCjsModule(from, moduleName)
    } catch {
      return load()
    }
    const inner = this.stack.at(-1)
    if (inner !== undefined) state.moduleOf(inner).children.add(file)
    if (state.internals.has(file)) this.reach(state, file)
    else this.reached.add(file)
    this.stack.push(file)
    try {
      return load()
    } finally {
      this.stack.pop()
    }
  }

  private loadLibrary(state: SharedState, file: string, load: () => unknown): unknown {
    this.loading?.push(file)
    this.stack.push(file)
    try {
      return this.within(state.libraries, load)
    } finally {
      this.stack.pop()
    }
  }

  /** A change belongs to the files just loaded whose text has its name; to the one the app asked for when none has. */
  private attribute(state: SharedState, asked: string, loaded: readonly string[], made: readonly Change[]): void {
    const texts = loaded.map((file) => [file, fs.readFileSync(file, "utf8")] as const)
    for (const change of made) {
      const name = typeof change.key === "symbol" ? (change.key.description ?? "") : String(change.key)
      const owners = texts.filter(([, text]) => text.includes(name)).map(([file]) => file)
      for (const owner of owners.length > 0 ? owners : [asked]) {
        const module = state.moduleOf(owner)
        module.changes = [...module.changes, change]
      }
    }
  }

  /** Marks a shared library file and all it requires as the spec's, and brings back what loading them had changed. */
  private reach(state: SharedState, file: string): void {
    const open = [file]
    for (let next = open.pop(); next !== undefined; next = open.pop()) {
      if (this.reached.has(next)) continue
      this.reached.add(next)
      const module = state.modules.get(next)
      if (module === undefined) continue
      if (module.changes.length > 0) redo(module.changes)
      open.push(...module.children)
    }
  }

  private handOut(state: SharedState, file: string, from: string, exported: unknown): unknown {
    if (!isLibrary(from) && this.stack.length === 0) state.handOut(file, exported)
    return exported
  }

  /** Keeps the matchers as they are the moment `expect` made them, before anything was added. */
  private keepMatchers(state: SharedState, exported: unknown): unknown {
    const matchers: unknown = this.matchersKept || this.global === undefined ? undefined : Reflect.get(this.global, MATCHERS)
    if (typeof matchers === "object" && matchers !== null) {
      this.matchersKept = true
      state.globals.holdDeep(matchers, 1)
    }
    return exported
  }

  private within<T>(registry: Registry, run: () => T): T {
    const before = this._moduleRegistry
    this._moduleRegistry = registry
    try {
      return run()
    } finally {
      this._moduleRegistry = before
    }
  }

  /** The spec goes on with the libraries it reached, as its own; what it loads from here on is loaded for it alone. */
  private takeLibraries(): void {
    const { state } = this
    if (state === undefined || this.apart) return
    this.apart = true
    const registry = this.appRegistry ?? this._moduleRegistry
    for (const file of this.reached) {
      const module = state.libraries.get(file)
      if (module !== undefined) registry.set(file, module)
    }
  }

  private mocked(from: string, moduleName: string): void {
    let file: string | undefined
    try {
      file = this._resolver.isCoreModule(moduleName) ? undefined : this._resolveCjsModule(from, moduleName)
    } catch {
      // a virtual mock: whoever asks for the name may be the app or a library
      this.asWritten = true
    }
    if (file === undefined || isLibrary(file)) this.takeLibraries()
    else this.asWritten = true
  }

  private note(entry: string): void {
    readsOf(this).add(entry)
    const inner = this.stack?.at(-1)
    if (inner !== undefined) this.state?.moduleOf(inner).reads.add(entry)
  }

  /** A read through Node's own modules while no library is being loaded: when a library's code asked, it may answer the next spec from memory. */
  private noteCalled(entry: string): void {
    this.note(entry)
    if (this.state === undefined || this.stack.length > 0) return
    const asking = callers().find((file) => !file.startsWith(PRESET) && !file.startsWith("node:"))
    if (asking !== undefined && this.state.libraries.has(asking)) this.state.moduleOf(asking).reads.add(entry)
  }

  private noter(): Noter {
    // The copies stay with the environment, so they report to the runtime of the file that runs.
    const current = (): SharedRuntime => (this.state?.current as SharedRuntime | undefined) ?? this
    return {
      read: (file) => current().noteCalled(file),
      list: (folder) => current().noteCalled(`!list:${folder}`),
      hidden: (reason) => current().note(`!child:${reason}`),
    }
  }

  /** Node hands its built-ins out by `process.getBuiltinModule` too, past the registry. */
  private noteBuiltins(): void {
    const own = this.global?.process
    if (own === undefined || typeof own.getBuiltinModule !== "function") return
    const builtin = own.getBuiltinModule as (id: string) => unknown
    own.getBuiltinModule = (id: string): unknown => (builtin.call(process, id) === undefined ? undefined : this._requireCoreModule(id, true))
  }

  private writeList(): void {
    if (this.listFile === undefined) return
    if (this.answer !== undefined && fs.existsSync(this.listFile)) {
      // The run of its own wrote the list already.
      if (this.answer.greenAlone === 0) return
      const list = JSON.parse(fs.readFileSync(this.listFile, "utf8")) as string[]
      fs.writeFileSync(this.listFile, JSON.stringify([`!alone:${String(this.answer.greenAlone)}`, ...list]))
      return
    }
    const entries = new Set(readsOf(this))
    for (const file of this.reached) for (const entry of [file, ...(this.state?.modules.get(file)?.reads ?? [])]) entries.add(entry)
    const all = [...entries]
    const said = [
      "!noted",
      // A hidden read records only its kind, never arguments or paths.
      ...all.filter((entry) => entry.startsWith("!child:")).sort(),
      ...all.filter((entry) => entry.startsWith("!list:")).map((entry) => `!list:${path.relative(this.root, entry.slice("!list:".length)).split(path.sep).join("/")}`).sort(),
    ]
    fs.mkdirSync(path.dirname(this.listFile), { recursive: true })
    fs.writeFileSync(this.listFile, JSON.stringify([...said, ...loadedOf(all.filter((entry) => !entry.startsWith("!")), this.root)]))
  }
}

export = SharedRuntime
