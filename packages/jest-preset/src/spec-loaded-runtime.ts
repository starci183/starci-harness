// spec-loaded-runtime.ts - the Jest runtime of the check cache's unit run (STARCI_SPEC_COVERAGE_DIR, starciJestConfig sets it as each unit project's `runtime`):
// Jest's own runtime, which also records every file the spec's module registry reads (`readFileBuffer`: the source of each module it requires or imports, the
// JSON it requires, Jest's internal modules), whatever `jest.resetModules` clears in between. At teardown, before the spec's result leaves the worker, it writes
// them reduced by `loadedOf` to `<dir>/loaded/<specCoverageFileName(spec)>`; the reporter moves that list onto the spec's file, and the cache keys the spec's
// record on the installed packages among them.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { LOADED_FOLDER, loadedOf, specCoverageFileName } from "./spec-coverage.ts"
import { notedModule } from "./noting.ts"
import type { Noter } from "./noting.ts"

const fromJest = createRequire(require.resolve("jest"))
const fromCore = createRequire(fromJest.resolve("@jest/core"))
const fromRunner = createRequire(fromCore.resolve("jest-runner"))

/** The part of jest-runtime this runtime extends. */
interface RuntimeBase {
  readFileBuffer(filename: string): Buffer
  _requireCoreModule(moduleName: string, supportPrefix?: boolean): unknown
  teardown(): void
}
/** jest-runtime's constructor arguments, as jest-runner passes them: the spec's path and the global config are the ones read here. */
type RuntimeArgs = [config: unknown, environment: unknown, resolver: unknown, transformer: unknown, cacheFS: unknown, coverageOptions: unknown, testPath: string, globalConfig: { readonly rootDir: string }]
const JestRuntime = (fromRunner("jest-runtime") as { default: new (...args: RuntimeArgs) => RuntimeBase }).default

/** The files each runtime read; created on the first read, which may come while the base constructor runs. */
const readFiles = new WeakMap<object, Set<string>>()
/** Where each runtime writes its list, and the root its paths are relative to. */
const targets = new WeakMap<object, { readonly file: string; readonly root: string }>()

const filesOf = (runtime: object): Set<string> => {
  let files = readFiles.get(runtime)
  if (files === undefined) {
    files = new Set()
    readFiles.set(runtime, files)
  }
  return files
}

/** What each runtime's spec did beside loading modules: the folders it listed, and whether something hid its reads. */
const listedFolders = new WeakMap<object, Set<string>>()
const hiddenReads = new WeakMap<object, Set<string>>()
const copies = new WeakMap<object, Map<string, unknown>>()

const noterOf = (runtime: object): Noter => ({
  read: (file) => { filesOf(runtime).add(file) },
  list: (folder) => {
    let folders = listedFolders.get(runtime)
    if (folders === undefined) listedFolders.set(runtime, (folders = new Set()))
    folders.add(folder)
  },
  hidden: (reason) => {
    let reasons = hiddenReads.get(runtime)
    if (reasons === undefined) hiddenReads.set(runtime, (reasons = new Set()))
    reasons.add(reason)
  },
})

/** jest-runtime with the reads of the spec's module registry recorded and written at teardown. */
class SpecLoadedRuntime extends JestRuntime {
  constructor(...args: RuntimeArgs) {
    super(...args)
    const dir = process.env.STARCI_SPEC_COVERAGE_DIR
    const root = args[7].rootDir
    const spec = path.relative(root, args[6]).split(path.sep).join("/")
    if (dir) targets.set(this, { file: path.join(dir, LOADED_FOLDER, specCoverageFileName(spec)), root })
    // Node hands its built-ins out here too, past the registry.
    const own = (args[1] as { global?: { process?: { getBuiltinModule?: unknown } } } | undefined)?.global?.process
    if (own !== undefined && typeof own.getBuiltinModule === "function") {
      const builtin = own.getBuiltinModule as (id: string) => unknown
      own.getBuiltinModule = (id: string): unknown => (builtin.call(process, id) === undefined ? undefined : this._requireCoreModule(id, true))
    }
  }

  override _requireCoreModule(moduleName: string, supportPrefix?: boolean): unknown {
    const name = moduleName.replace(/^node:/u, "")
    let held = copies.get(this)
    if (held === undefined) copies.set(this, (held = new Map()))
    if (held.has(name)) return held.get(name)
    const noted = notedModule(name, (id) => super._requireCoreModule(id, supportPrefix), noterOf(this))
    if (noted === undefined) return super._requireCoreModule(moduleName, supportPrefix)
    held.set(name, noted)
    return noted
  }

  override readFileBuffer(filename: string): Buffer {
    filesOf(this).add(filename)
    return super.readFileBuffer(filename)
  }

  override teardown(): void {
    const target = targets.get(this)
    if (target !== undefined) {
      fs.mkdirSync(path.dirname(target.file), { recursive: true })
      const said = [
        "!noted",
        // Older readers must still reject every hidden read. Record only the kind, never arguments or paths.
        ...(hiddenReads.has(this) ? ["!child"] : []),
        ...[...(hiddenReads.get(this) ?? [])].sort().map((reason) => `!child:${reason}`),
        ...[...(listedFolders.get(this) ?? [])].map((folder) => `!list:${path.relative(target.root, folder).split(path.sep).join("/")}`).sort(),
      ]
      fs.writeFileSync(target.file, JSON.stringify([...said, ...loadedOf(filesOf(this), target.root)]))
    }
    super.teardown()
  }
}

export = SpecLoadedRuntime
