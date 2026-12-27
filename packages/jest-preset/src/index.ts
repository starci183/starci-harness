import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import type { Config } from "jest"

import { mock, createMock } from "./mock.ts"
import { mockEntityManager, fakeTransaction } from "./entity-manager.ts"
import { fakeQueryBuilder, queueQueryBuilders } from "./query-builder.ts"
import { FakeClock } from "./clock.ts"
import { fakeCache } from "./cache.ts"
import { fakeLock } from "./lock.ts"
import { recordingEventBus } from "./event-bus.ts"
import { recordingQueueOutbox } from "./queue.ts"
import { fakeInbox } from "./inbox.ts"
import { builder } from "./builders.ts"
import { fakeIds, FakeIds } from "./ids.ts"
import SONAR_EXCLUSIONS = require("./sonar-exclusions.ts")

export type { MockOf } from "./mock.ts"
export type { MockEntityManager, FakeTransaction, EntityClass } from "./entity-manager.ts"
export type { FakeQueryBuilder, QueryBuilderAnswers, QueryBuilderCall, QueryBuilderHost } from "./query-builder.ts"
export type { FakeCache } from "./cache.ts"
export type { FakeLock } from "./lock.ts"
export type { RecordingEventBus } from "./event-bus.ts"
export type { RecordingQueueOutbox } from "./queue.ts"
export type { FakeInbox } from "./inbox.ts"
export type { RefusalReason } from "./matchers.ts"

/** The four jest coverage metrics, each a percent from 0 to 100. */
export interface StarciCoverageMetrics {
  readonly lines: number
  readonly branches: number
  readonly functions: number
  readonly statements: number
}
/**
 * The coverage scope the managed templates render from the slot manifest: the measured roots (a directory pattern per measured slot, a placeholder
 * folder written as a star), the logic roles measured in them, the logic files a slot declares (`logic`: a file that carries logic without a
 * logic-role suffix, measured like one), the directories inside a root that are never measured (each ending in a double star) and the per-file
 * floor every measured file reaches on every metric (`perFile`, the canon's number in @starci/hfs knowledge/sonar-gate.yaml).
 */
export interface StarciCoverageScope {
  readonly roots: readonly string[]
  readonly roles: readonly string[]
  readonly files?: readonly string[]
  readonly excludes: readonly string[]
  readonly perFile: StarciCoverageMetrics
}
/**
 * The root workspace packages of an app (`packages/<name>` at the app root, contexts/project/package/shared-code.yaml), as the managed templates render them from the same derivation as the
 * coverage scope, every path relative to the app root: the package folders whose `src/` holds specs, the files measured in them and the ones never measured.
 */
export interface StarciPackagesScope {
  readonly folders: readonly string[]
  readonly files: readonly string[]
  readonly excludes: readonly string[]
  /** Package folders whose specs run in the unit projects without their files being measured (a declared nivoos package); absent when none. */
  readonly tests?: readonly string[]
}
export interface StarciJestOptions {
  readonly coverage: StarciCoverageScope
  /** The app's root packages; absent in an app without one. */
  readonly packages?: StarciPackagesScope
}
/** One project of the config (`unit`, `integration`, `e2e`, `contract`). */
export type StarciJestProject = Exclude<NonNullable<Config["projects"]>[number], string>
/**
 * The jest config `starciJestConfig` returns: jest's `Config` with its `projects` all objects, its `coverageReporters` allowing the path of a custom reporter (the lcov reporter of this preset is one)
 * and its `coverageThreshold` keyed by glob only: jest accepts both, its own `Config` typing requires a `global` threshold and leaves out the reporter path.
 */
export type StarciJestConfig = Omit<Config, "projects" | "coverageReporters" | "coverageThreshold"> & {
  projects: StarciJestProject[]
  coverageThreshold?: Record<string, { lines: number; branches: number; functions: number; statements: number }>
  coverageReporters: Array<string | [string, Record<string, unknown>]>
}

/**
 * Coverage is measured where logic runs: every file `<name>.<role>.ts` of a LOGIC role (service, policy, projection, guard, mapper, client, ...)
 * inside the roots the slot manifest marks `coverage: required` (the modules of the back end: domain, integrations, platform, projections), and
 * every logic file such a slot declares (`logic`: a file that carries logic without a logic-role suffix).
 * The features (handlers, resolvers, controllers, consumers, processors, steps, sagas, cli commands) are thin by rule (BE_FEATURE_THIN) and are
 * never measured. The scope is NOT written here: the managed templates render it from the manifest (scripts/hfs/coverage-scope.mjs) into the repository's
 * jest.config.js as `starciJestConfig({ coverage: { roots, roles, files, excludes } })`, and the same derivation renders Sonar's
 * `sonar.coverage.exclusions` and the Codecov paths and components, so the three can never disagree. Every measured file must reach the rendered per-file
 * floor (`perFile`) on every metric; the tier bars (a group of modules as a whole) are held by R273 over the lcov and by Codecov, since a jest glob key holds each file alone.
 * The unit run also writes `coverage/lcov.info`: Sonar and Codecov import it.
 */
const COVERAGE_EXCLUDES: string[] = ["**/dist/**", "**/coverage/**"]

/** The glob one measured root stands for: every file of a logic role below it. */
function rootGlob(root: string, roles: readonly string[]): string {
  return `${root}**/*.${roles.length === 1 ? roles[0] : `{${roles.join(",")}}`}.ts`
}

/**
 * jest's `collectCoverageFrom` of a coverage scope `{ roots, roles, files, excludes }`: the glob of every root, every declared logic file, then
 * the none directories inside a root (`excludes`, each a glob that ends in `**`) and the generated folders as negations.
 */
function collectCoverageFrom(coverage: StarciCoverageScope, packages: StarciPackagesScope = NO_PACKAGES): string[] {
  return [
    ...coverage.roots.map((root) => rootGlob(root, coverage.roles)),
    ...(coverage.files ?? []),
    // A root package file is matched relative to the rootDir of the unit project that runs it, the app root; a back-end file relative to the jest root.
    ...packages.files,
    ...[...coverage.excludes, ...packages.excludes, ...COVERAGE_EXCLUDES].map((glob) => `!${glob}`),
  ]
}

/** The scope of an app with no root package. */
const NO_PACKAGES: StarciPackagesScope = Object.freeze({ folders: [], files: [], excludes: [] })
/** The app root seen from the jest root: the back end sits in its own folder of the app root (`be/`), beside `packages/`. */
const APP_ROOT = ".."

/** One union glob keeps Jest's per-file checks while a scoped map may contain files from only one measured root or declared logic file. */
function coverageThresholdOf(coverage: StarciCoverageScope, root: string): Record<string, { lines: number; branches: number; functions: number; statements: number }> {
  const rootGlobs = [...coverage.roots.map((entry) => rootGlob(entry, coverage.roles)), ...(coverage.files ?? [])].filter((glob) => hasCoverageSubjects(root, glob))
  if (rootGlobs.length === 0) return {}
  const glob = rootGlobs.length === 1 ? rootGlobs[0] : `{${rootGlobs.join(",")}}`
  return { [`./${glob}`]: { ...coverage.perFile } }
}

/**
 * The per-file thresholds of the root packages: one glob key per measured package glob, written from the jest root (jest resolves a key against it), so
 * each key names normalised paths outside the back end. A key also matches a file the scope excludes, which jest never holds to it: it only checks the files
 * of its coverage map, and an excluded file is never in it.
 */
function packageThresholdsOf(packages: StarciPackagesScope, root: string, perFile: StarciCoverageMetrics): Record<string, { lines: number; branches: number; functions: number; statements: number }> {
  const globs = packages.files.map((glob) => `${APP_ROOT}/${glob}`).filter((glob) => hasCoverageSubjects(root, glob))
  return Object.fromEntries(globs.map((glob) => [`./${glob}`, { ...perFile }]))
}

/**
 * Sonar `sonar.exclusions`: specs, e2e specs, dist and coverage output are not analysed at all. The list lives in sonar-exclusions.ts, a
 * require-free module whose built file @starci/hfs also ships (packages/hfs/runtime, scripts/hfs/sync-runtime.mjs), so `starci app scaffold`
 * renders the same exclusions before any app dependency is installed.
 */
function sonarExclusions(): string {
  return SONAR_EXCLUSIONS.join(",")
}

const TS_TRANSFORM = String.raw`^.+\.ts$`

/**
 * ts-jest without a type check (`diagnostics: false`; `isolatedModules: true` comes from @starci/tsconfig, which is where
 * ts-jest 29.4 reads it — the ts-jest option of the same name is deprecated): types are checked once, by `typecheck` / `typecheck:tests`, never per test file.
 * `npm run test:e2e` (and `test:integration`, `test:contract`) runs `npm run typecheck:tests` first so nobody runs a world spec on code that
 * does not type-check.
 */
function transform(tsconfig: string | Record<string, unknown>): Record<string, [string, Record<string, unknown>]> {
  return { [TS_TRANSFORM]: ["ts-jest", { tsconfig, diagnostics: false }], ...esmDependencyTransform() }
}

/**
 * The runtime dependencies of a back end that ship ECMAScript modules only (jose, @kubernetes/client-node, openid-client, `@starci/bus`, ...):
 * jest's CommonJS runtime cannot load them, so their files are compiled to CommonJS like the repository's own (ts-jest with `allowJs`) instead of being skipped as
 * node_modules. There is no list to keep: the packages are found from the install, by what each one's own package.json says (`isEsmOnly`), so a new package of ours
 * or a third party's is compiled the day it is installed.
 */
type PackageManifest = { type?: unknown; main?: unknown; exports?: unknown }

/** The conditions jest resolves a `require` with, in the order a package lists them (node's rule: the first listed condition that matches wins). */
const REQUIRE_CONDITIONS = new Set(["require", "node", "default", "node-addons"])
/** The module kind of a file by its extension; a `.js` file takes the nearest package.json `type` (`undefined` meaning CommonJS). */
const EXTENSION_KIND: Record<string, "module" | "commonjs"> = { ".mjs": "module", ".cjs": "commonjs", ".json": "commonjs", ".node": "commonjs" }

/** The `type` of the nearest package.json at or above `folder`, up to and including `packageDir`. Read once per folder: `kinds` is the scan's memo. */
function typeNear(folder: string, packageDir: string, kinds: Map<string, string | undefined>): string | undefined {
  if (kinds.has(folder)) return kinds.get(folder)
  const own = folder === packageDir || existsSync(join(folder, "package.json")) ? readManifest(folder)?.type : undefined
  const kind = typeof own === "string" ? own : folder === packageDir || dirname(folder) === folder ? undefined : typeNear(dirname(folder), packageDir, kinds)
  kinds.set(folder, kind)
  return kind
}

/** Whether `require()` of the target file gets CommonJS in jest: by its extension (`.mjs` is ESM, `.cjs` CommonJS), a `.js` file by the `type` that governs it. */
function targetIsCommonJs(target: string, packageDir: string, kinds: Map<string, string | undefined>): boolean {
  const byExtension = EXTENSION_KIND[extname(target)]
  if (byExtension !== undefined) return byExtension === "commonjs"
  return typeNear(dirname(resolve(packageDir, target)), packageDir, kinds) !== "module"
}

/** Whether a `require` of this `exports` value (or `main`) reaches a CommonJS file: the first matching condition of each object is followed, whatever it is called. */
function reachesCommonJs(value: unknown, packageDir: string, kinds: Map<string, string | undefined>): boolean {
  if (typeof value === "string") return targetIsCommonJs(value, packageDir, kinds)
  if (Array.isArray(value)) return value.some((entry) => reachesCommonJs(entry, packageDir, kinds))
  if (typeof value !== "object" || value === null) return false
  for (const [condition, entry] of Object.entries(value)) {
    if (REQUIRE_CONDITIONS.has(condition) && entry !== null) return reachesCommonJs(entry, packageDir, kinds)
  }
  return false
}

/** Whether a value names a file to load at all (a `types`-only entry does not): a string anywhere under a condition other than `types`. */
function namesRuntimeFile(value: unknown): boolean {
  if (typeof value === "string") return !/\.d\.[cm]?ts$/.test(value)
  if (Array.isArray(value)) return value.some(namesRuntimeFile)
  if (typeof value !== "object" || value === null) return false
  return Object.entries(value).some(([condition, entry]) => condition !== "types" && namesRuntimeFile(entry))
}

/** The entry points of a package, each judged alone: every subpath of `exports`, or `exports` itself when it names conditions or a file, or `main` (`index.js` by default). */
function entryPointsOf(manifest: PackageManifest): unknown[] {
  const { exports, main } = manifest
  if (exports === undefined || exports === null) return [typeof main === "string" ? main : "./index.js"]
  if (typeof exports === "object" && !Array.isArray(exports) && Object.keys(exports).some((key) => key.startsWith("."))) return Object.values(exports)
  return [exports]
}

/**
 * Whether a package has an entry point jest's CommonJS runtime cannot load, so its files must be compiled: some entry (a subpath of `exports`, or `main`) names a runtime
 * file and a `require` of it reaches no CommonJS file. Each entry is judged alone, and a CommonJS file is told from an ESM one by its extension (`.mjs`, `.cjs`) or, for
 * `.js`, by the nearest package.json `type`, whichever condition (`require`, `node`, `default`) or plain string it sits under; an `import`-only subpath makes the package
 * ESM-only even when `.` has a `require` entry, since compiling a CommonJS file is harmless and loading an ESM one fails.
 */
function isEsmOnly(manifest: PackageManifest, packageDir: string, kinds: Map<string, string | undefined> = new Map()): boolean {
  return entryPointsOf(manifest).some((entry) => namesRuntimeFile(entry) && !reachesCommonJs(entry, packageDir, kinds))
}

function readManifest(dir: string): PackageManifest | undefined {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
    return typeof manifest === "object" && manifest !== null ? manifest : undefined
  } catch {
    return undefined
  }
}

/** The folders of the packages directly in one `node_modules` (a scope folder is opened), as [name, folder]; `.bin` and other dot folders are no package. */
function packagesIn(modules: string): Array<[string, string]> {
  const names = readdirSync(modules).filter((entry) => !entry.startsWith("."))
  return names.flatMap((entry): Array<[string, string]> => {
    if (!entry.startsWith("@")) return [[entry, join(modules, entry)]]
    return readdirSync(join(modules, entry)).filter((inner) => !inner.startsWith(".")).map((inner): [string, string] => [`${entry}/${inner}`, join(modules, entry, inner)])
  })
}

/** Every ESM-only package name under one `node_modules`, the `node_modules` of each package (a dependency that was not hoisted) included. `seen` holds real paths, so a workspace link that points back cannot loop. */
function scanModules(modules: string, found: Set<string>, seen: Set<string>): void {
  const real = realpathSync(modules)
  if (seen.has(real)) return
  seen.add(real)
  const kinds = new Map<string, string | undefined>()
  for (const [name, folder] of packagesIn(modules)) {
    const manifest = readManifest(folder)
    if (manifest !== undefined && isEsmOnly(manifest, folder, kinds)) found.add(name)
    if (existsSync(join(folder, "node_modules"))) scanModules(join(folder, "node_modules"), found, seen)
  }
}

/** The nearest lockfile from `root` upward (the workspace root's when the back end sits in a workspace). */
function lockfileOf(root: string): string | undefined {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    for (const name of ["package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml"]) if (existsSync(join(dir, name))) return join(dir, name)
    if (dirname(dir) === dir) return undefined
  }
}

/**
 * The names of the ESM-only packages installed for `root`: those of every `node_modules` from `root` up to the filesystem root (the back end's own and the
 * workspace root's) and of each package's nested `node_modules`. The scan reads the package.json of every package, so its result is kept in
 * `node_modules/.cache/starci-jest-preset/esm-<hash>.json`, the hash being that of the folder and the CONTENT of the lockfile: CI and watch mode scan once per install, a changed
 * lockfile makes a new key, and a repository without a lockfile scans every time. A cache that cannot be read or written is no cache. The names are sorted: one tree gives one config.
 */
function installedEsmPackages(root: string): string[] {
  const lockfile = lockfileOf(root)
  const modules = join(resolve(root), "node_modules")
  const cacheFile = lockfile === undefined ? undefined : join(modules, ".cache", "starci-jest-preset", `esm-${createHash("sha256").update(resolve(root)).update(readFileSync(lockfile)).digest("hex").slice(0, 16)}.json`)
  if (cacheFile !== undefined && existsSync(cacheFile)) {
    try {
      const cached: unknown = JSON.parse(readFileSync(cacheFile, "utf8"))
      if (Array.isArray(cached) && cached.every((name) => typeof name === "string")) return cached as string[]
    } catch {
      // an unreadable cache is scanned again below
    }
  }
  const found = new Set<string>()
  const seen = new Set<string>()
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "node_modules"))) scanModules(join(dir, "node_modules"), found, seen)
    if (dirname(dir) === dir) break
  }
  const names = [...found].sort()
  if (cacheFile !== undefined) {
    try {
      mkdirSync(dirname(cacheFile), { recursive: true })
      writeFileSync(cacheFile, JSON.stringify(names))
    } catch {
      // read-only install: the next start scans again
    }
  }
  return names
}

/** A package name as a pattern: every regular-expression character escaped, the scope's slash matching both path separators. */
function packagePattern(name: string): string {
  return name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`).replace("/", String.raw`[\\/]`)
}

/** The one alternation of the dependencies compiled to CommonJS for `root`: every ESM-only package installed (an install with none matches nothing). */
function esmAlternation(root: string): string {
  const names = installedEsmPackages(root).map(packagePattern)
  return names.length === 0 ? "(?!)" : names.join("|")
}

/** The compiled files (`import.meta` is rewritten, import-meta.ts): a `.js` or `.mjs` file of an ESM-only package, but not one of a package inside it (that package is judged on its own). */
function esmDependencyTransform(): Record<string, [string, Record<string, unknown>]> {
  const pattern = String.raw`^.+[\\/]node_modules[\\/](?:${esmAlternation(process.cwd())})[\\/](?:(?![\\/]?node_modules[\\/]).)+\.m?js$`
  return { [pattern]: [require.resolve("./import-meta.js"), { tsconfig: { allowJs: true, module: "commonjs", target: "es2022", esModuleInterop: true }, diagnostics: false }] }
}

/**
 * node_modules stay untransformed except the ESM-only dependencies above. A path is judged at its LAST `node_modules` segment (jest skips a file when any
 * segment matches, so an earlier one must not): `dep/node_modules/nested-esm/x.js` is compiled although `dep` is not ESM-only.
 */
function transformIgnorePatterns(root: string): string[] {
  return [String.raw`[\\/]node_modules[\\/](?!.*[\\/]node_modules[\\/])(?!(?:${esmAlternation(root)})[\\/])`]
}

/** The unit project transpiles each file independently; helpers stay in tslib, source maps distinguish generated metadata, and type checks run separately. */
const UNIT_COMPILER_OPTIONS = Object.freeze({ isolatedModules: true, importHelpers: true, sourceMap: true })

/** The options of a tsconfig that name paths relative to the file declaring them: the back end's own, meaningless to a root package. */
const PATH_COMPILER_OPTIONS = Object.freeze(["baseUrl", "paths", "rootDir", "rootDirs", "outDir", "declarationDir", "typeRoots", "tsBuildInfoFile"])

/** The tsconfig file an `extends` entry of `from` names: a relative path (`.json` implied) or a package subpath, resolved from the folder of `from`. */
function extendedConfig(from: string, entry: string): string {
  if (!entry.startsWith(".")) return require.resolve(entry, { paths: [dirname(from)] })
  const file = resolve(dirname(from), entry)
  return extname(file) === ".json" ? file : `${file}.json`
}

/** The raw compiler options of the tsconfig `file`, its `extends` chain included (a later entry and the file itself win), read with the app's TypeScript. */
function compilerOptionsOf(file: string): Record<string, unknown> {
  const typescript = require("typescript") as typeof import("typescript")
  // TypeScript names a file with forward slashes, and asserts it when it attaches a diagnostic to one
  const { config, error } = typescript.readConfigFile(file.replaceAll("\\", "/"), typescript.sys.readFile)
  if (error !== undefined) throw new Error(`starciJestConfig cannot read ${file}: ${typescript.flattenDiagnosticMessageText(error.messageText, " ")}`)
  const bases = [config?.extends ?? []].flat() as string[]
  return Object.assign({}, ...bases.map((entry) => compilerOptionsOf(extendedConfig(file, entry))), config?.compilerOptions)
}

/**
 * The compiler options of the root packages project: those the back end's unit project compiles with (its tsconfig.json, found from its rootDir, under the
 * unit options), without the back end's path options. ts-jest takes an inline tsconfig over the config file it finds from the project's rootDir, which for
 * the packages is the app root and not the back end, so the back end's options (esModuleInterop and resolveJsonModule among them) are named here.
 */
function packagesCompilerOptions(root: string): Record<string, unknown> {
  const file = join(root, "tsconfig.json")
  const options = existsSync(file) ? compilerOptionsOf(file) : {}
  return Object.fromEntries(Object.entries({ ...options, ...UNIT_COMPILER_OPTIONS }).filter(([key]) => !PATH_COMPILER_OPTIONS.includes(key)))
}

/**
 * The compiler options of one root package that has a tsconfig.json of its own: that file's options (its extends chain included) under the unit options, without path
 * options. A package that writes standard decorators (no experimentalDecorators) cannot compile with the back end's options, so it is compiled with its own.
 */
function ownPackageCompilerOptions(file: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries({ ...compilerOptionsOf(file), ...UNIT_COMPILER_OPTIONS }).filter(([key]) => !PATH_COMPILER_OPTIONS.includes(key)))
}

/** Generated constructor metadata keeps its runtime guards, mapped to a generated-metadata coverage anchor instead of source parameters. */
function unitTransform(compilerOptions: Record<string, unknown> = UNIT_COMPILER_OPTIONS): Record<string, [string, Record<string, unknown>]> {
  const unitMetadata = require.resolve("./unit-metadata.js")
  return {
    [TS_TRANSFORM]: [unitMetadata, { tsconfig: { ...compilerOptions }, diagnostics: false, astTransformers: { after: [unitMetadata] } }],
    ...esmDependencyTransform(),
  }
}

/**
 * The path aliases of a StarCi back end: the same three `paths` the managed `tsconfig.json` declares, so jest resolves what
 * `tsc` resolves. They are part of the preset, not an option: a repository has no other alias.
 */
const MODULE_NAME_MAPPER: Readonly<Record<string, string>> = Object.freeze({
  "^@features/(.*)$": "<rootDir>/src/features/$1",
  "^@modules/(.*)$": "<rootDir>/src/modules/$1",
  "^@tests/(.*)$": "<rootDir>/src/tests/$1",
})

/** The test folders under `src/tests/` that a project other than `unit` owns (R47). */
const TEST_KIND_FOLDERS: readonly string[] = Object.freeze(["world", "integration", "e2e", "contract"])
const underTests = (folder: string): string => String.raw`[\\/]src[\\/]tests[\\/]` + folder + String.raw`[\\/]`

/**
 * The whole jest config of a Nest repository: projects `unit` (colocated `<name>.spec.ts`), `integration`
 * (`src/tests/integration/<capability>/<name>.integration-spec.ts`), `e2e` (`src/tests/e2e/<area>/<name>.e2e-spec.ts`) and
 * `contract` (`src/tests/contract/<provider>/<name>.contract-spec.ts`). It takes the coverage scope and, in an app with root workspace packages, those packages: the
 * repository's `jest.config.js` is a managed file (R05), rendered from the managed templates as `module.exports = require("@starci/jest-preset").starciJestConfig({ coverage: { roots, roles,
 * files, excludes }, packages: { folders, files, excludes } })`, both derived from the slot manifest; the specs of the packages run in a second `unit` project.
 *
 * The managed scripts select one project each (`test` = unit, `test:integration`, `test:e2e`, `test:contract`); the
 * contract project is never part of `test` or `test:e2e`, and a contract spec skips itself without sandbox config. The
 * test tree compiles against `src/tests/tsconfig.json`, the nearest config of every file under `src/tests/`. The
 * integration, e2e and contract projects share the world's `global-setup.ts`/`global-teardown.ts` (`src/tests/world/`) and
 * run their spec files on the data slots of the test world the app declares (`tests: { integration: { workers: n }, e2e: { workers: n } }` of `.starcistacks/application-stacks.yaml`, one file at a time when absent), each in a process of its own
 * (`world-runner.js`; a slot's data is reset when a file boots, so no two files ever share a slot); a spec that declares `exclusive: true` in its `useTestWorld` call runs alone after the parallel files.
 * The integration and e2e files go through the result cache (world-cache.ts): a file whose inputs are unchanged since its last green run is skipped and reported cached.
 * An app without a world runs its existing integration, e2e and contract specs without a world: integration, e2e and contract one file at a time on the same cache (`cache-runner.js`). The unit project alone has a `setupFilesAfterEnv` (the Outcome matchers).
 * Coverage is collected from the logic roles of the measured roots only (`coverage` option), with the rendered per-file floor (`coverage.perFile`) on lines, branches,
 * functions and statements: the `test` script runs the unit project with `--coverage`, fails below it and writes `coverage/lcov.info` for Sonar. It uses v8: istanbul instruments the helpers TypeScript emits (`__decorate`, `__param`, `__awaiter`, interop wrappers)
 * as thousands of branches no spec can cover, while v8 measures the real source.
 */
/** The runner of the integration, e2e and contract projects (`world-runner.js`): every spec file in a worker process of its own. */
const WORLD_RUNNER: string = require.resolve("./world-runner.js")
/** The world's hooks as the preset configures them: the app's own, unless every selected spec is cached (world-gate.ts). */
const WORLD_SETUP: string = require.resolve("./world-setup.js")
const WORLD_TEARDOWN: string = require.resolve("./world-teardown.js")
/** Notes the files of a run for that decision. */
const WORLD_SEQUENCER: string = require.resolve("./world-sequencer.js")
/** The runner of the integration, e2e and contract projects of an app without a world globalSetup: the same sequence and result cache, no data slots. */
const CACHE_RUNNER: string = require.resolve("./cache-runner.js")

/** True when the repository at `root` has the test world's global setup (`src/tests/world/global-setup.ts`). */
function hasTestWorld(root: string): boolean {
  return existsSync(join(root, "src", "tests", "world", "global-setup.ts"))
}

/** Every alternative a `{a,b}` pattern spells, braces expanded left to right. */
function braceVariants(value: string): string[] {
  const match = /{([^{}]+)}/.exec(value)
  return match ? (match[1] ?? "").split(",").flatMap((part) => braceVariants(`${value.slice(0, match.index)}${part}${value.slice(match.index + match[0].length)}`)) : [value]
}

/** The anchored RegExp of one brace-free glob over a posix path: `**` spans directories, `*` and `?` stay inside a segment. */
function globRegExp(glob: string): RegExp {
  let source = ""
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob.charAt(i)
    if (c === "*" && glob.charAt(i + 1) === "*") {
      i += 1
      if (glob.charAt(i + 1) === "/") {
        i += 1
        source += "(?:.*/)?"
      } else source += ".*"
    } else if (c === "*") source += "[^/]*"
    else if (c === "?") source += "[^/]"
    else source += /[.+^${}()|[\]\\]/.test(c) ? `\\${c}` : c
  }
  return new RegExp(`^${source}$`)
}

/**
 * True when the repository at `root` holds a file the coverage glob matches: jest refuses a threshold key that matches no covered file,
 * and a back end may have no file of a measured root yet (no projection, no integration), so a root without files gets no key (its files,
 * once added, are measured and held to the per-file floor like every other).
 */
function hasCoverageSubjects(root: string, glob: string): boolean {
  const base = glob.slice(0, Math.max(0, glob.search(/[*?{]/))).replace(/[^/]*$/, "")
  const patterns = braceVariants(glob).map(globRegExp)
  const walk = (dir: string): boolean => {
    let entries
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true })
    } catch {
      return false
    }
    return entries.some((entry) => {
      const rel = `${dir}${entry.name}`
      if (entry.isDirectory()) return !["node_modules", "dist", "coverage"].includes(entry.name) && walk(`${rel}/`)
      return patterns.some((pattern) => pattern.test(rel))
    })
  }
  return walk(base)
}

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string" && item.length > 0)

/** A property of an unknown value, `undefined` when the value is not an object that has it. */
const fieldOf = (value: unknown, name: string): unknown => (typeof value === "object" && value !== null && name in value ? Reflect.get(value, name) : undefined)

/**
 * The scope `{ roots, roles, files, excludes }` of an options object, or a refusal: the scope is rendered from the managed templates, never defaulted.
 * `files` (the declared logic files) is absent from a config rendered before slots could declare them, and is then empty.
 */
function coverageOf(options: unknown): StarciCoverageScope {
  const coverage = fieldOf(options, "coverage")
  const roots = fieldOf(coverage, "roots")
  const roles = fieldOf(coverage, "roles")
  const files = fieldOf(coverage, "files") ?? []
  const excludes = fieldOf(coverage, "excludes")
  const perFile = metricsOf(fieldOf(coverage, "perFile"))
  if (!coverage || !isList(roots) || !isList(roles) || !roles.length || !isList(files) || !isList(excludes) || perFile === null) {
    throw new Error("starciJestConfig({ coverage: { roots, roles, files, excludes, perFile } }) needs the coverage scope the managed templates render from the slot manifest, with the per-file floor of the canon gate; run \"npx starci app check\" and apply what it shows")
  }
  return { roots, roles, files, excludes, perFile }
}

const METRICS = ["lines", "branches", "functions", "statements"] as const

/** The per-file floor of a rendered scope: the four metrics, each a percent from 0 to 100, and nothing else; null otherwise. */
function metricsOf(value: unknown): StarciCoverageMetrics | null {
  if (typeof value !== "object" || value === null || Object.keys(value).length !== METRICS.length) return null
  const numbers = METRICS.map((metric) => fieldOf(value, metric))
  if (!numbers.every((number): number is number => typeof number === "number" && Number.isFinite(number) && number >= 0 && number <= 100)) return null
  const [lines, branches, functions, statements] = numbers as [number, number, number, number]
  return { lines, branches, functions, statements }
}

/** The root packages of an options object (none when absent), or a refusal: each field is a list of app-relative paths the managed templates render. */
function packagesOf(options: unknown): StarciPackagesScope {
  const packages = fieldOf(options, "packages")
  if (packages === undefined) return NO_PACKAGES
  const folders = fieldOf(packages, "folders")
  const files = fieldOf(packages, "files")
  const excludes = fieldOf(packages, "excludes")
  const tests = fieldOf(packages, "tests") ?? []
  if (!isList(folders) || !isList(files) || !isList(excludes) || !isList(tests)) {
    throw new Error("starciJestConfig({ packages: { folders, files, excludes } }) needs the root packages the managed templates render; run \"npx starci app check\" and apply what it shows")
  }
  return { folders, files, excludes, tests }
}

/**
 * The root packages' unit projects, all named unit. A package with a `tsconfig.json` of its own (`<folder>/tsconfig.json`, the one its editor and tsc read) is its own
 * project compiled with that file's options; the packages without one share one project compiled with the back end's options. Roots, rootDir and matchers are the
 * same in each, so the coverage scope and the module mapping do not change with the split. The tree is read when jest loads the config, so the same tree gives the
 * same projects on every run.
 */
function packageUnitProjects(
  root: string,
  packages: StarciPackagesScope,
  shared: { preset: string; testEnvironment: string; transformIgnorePatterns: string[] },
  unitRuntime: { runtime?: string },
): StarciJestProject[] {
  const every = [...new Set([...packages.folders, ...(packages.tests ?? [])])]
  const own = every.filter((folder) => existsSync(join(root, APP_ROOT, folder, "tsconfig.json")))
  const common = {
    preset: shared.preset,
    testEnvironment: shared.testEnvironment,
    rootDir: APP_ROOT,
    transformIgnorePatterns: shared.transformIgnorePatterns,
    displayName: "unit",
    clearMocks: true,
    ...unitRuntime,
    setupFiles: [NO_EXIT],
    setupFilesAfterEnv: [require.resolve("./matchers.js")],
    testMatch: ["**/*.spec.ts"],
    testPathIgnorePatterns: ["/node_modules/", "/dist/"],
    // A package source imports its own files with `.ts`, which ts-jest rewrites to `.js`: the resolver maps the request back (ts-extension-resolver.ts).
    resolver: require.resolve("./ts-extension-resolver.js"),
  }
  const rest = every.filter((folder) => !own.includes(folder))
  return [
    // The shared project keeps the back end's options for the packages without a tsconfig of their own; the rootDir is the app root because jest keeps the v8 coverage of the files below a project's rootDir only.
    ...(rest.length === 0 ? [] : [{ ...common, roots: rest.map((folder) => `<rootDir>/${folder}/src`), transform: unitTransform(packagesCompilerOptions(root)) } satisfies StarciJestProject]),
    ...own.map((folder) => ({ ...common, roots: [`<rootDir>/${folder}/src`], transform: unitTransform(ownPackageCompilerOptions(join(root, APP_ROOT, folder, "tsconfig.json"))) } satisfies StarciJestProject)),
  ]
}

/** The setup file every project loads before a spec: `process.exit` and its like throw there, since one of them ends the whole run without a word (no-exit.ts). */
const NO_EXIT: string = require.resolve("./no-exit.js")

/** The whole jest config: projects `unit`, `integration`, `e2e` and `contract`. It takes the coverage scope the managed repository config renders; without it it refuses. */
function starciJestConfig(options: StarciJestOptions): StarciJestConfig {
  const coverage = coverageOf(options)
  const packages = packagesOf(options)
  const root = process.cwd()
  const world = hasTestWorld(root)
  const shared = {
    preset: "ts-jest",
    testEnvironment: "node",
    rootDir: ".",
    roots: ["<rootDir>/src", "<rootDir>/apps"],
    moduleNameMapper: { ...MODULE_NAME_MAPPER },
    transformIgnorePatterns: transformIgnorePatterns(root),
    setupFiles: [NO_EXIT],
  }
  const suite = (displayName: string, suffix: string, runner?: string): StarciJestProject => ({
    ...shared,
    transform: transform("src/tests/tsconfig.json"),
    displayName,
    // A glob without the root's absolute path: jest's roots (src, apps) already bound the search, and a root path that holds a dot-named folder (a checkout under `.claude`) turns its backslash separator into a glob escape on Windows, so a path-prefixed pattern would match no file.
    testMatch: [`**/src/tests/${displayName}/**/*.${suffix}.ts`],
    // A world gives every spec file its own process and data slot; an app without one needs neither its runner nor its hooks.
    ...(runner === undefined ? {} : { runner }),
    ...(world ? {
      runner: WORLD_RUNNER,
      globalSetup: WORLD_SETUP,
      globalTeardown: WORLD_TEARDOWN,
    } : {}),
  })
  const testProjects = world ? [suite("integration", "integration-spec"), suite("e2e", "e2e-spec"), suite("contract", "contract-spec")] : []
  if (!world) {
    for (const name of ["integration", "e2e", "contract"]) {
      const suffix = `${name}-spec`
      // the three kinds run in sequence with the result cache (world-cache.ts)
      if (hasCoverageSubjects(root, `src/tests/${name}/**/*.${suffix}.ts`)) testProjects.push(suite(name, suffix, CACHE_RUNNER))
    }
  }
  // A shard of the managed CI (STARCI_COVERAGE_SHARD=1, one of npm test -- --shard=i/N) measures only the files its tests load, without the per-file threshold, and
  // writes istanbul JSON: the coverage job merges the shards by source location (merge.ts) and the coverage proof (R273) enforces the per-file floor and the tiers on the merged report. The
  // all-files instrumentation of collectCoverageFrom is off there: it instruments an unloaded file with another transform (other functions and branches).
  // The check cache's unit run (STARCI_SPEC_COVERAGE_DIR=<folder>, `starci app check --gate test`) is a partial run too: it runs the specs whose key changed, writes the coverage of
  // each spec file on its own (spec-coverage-reporter.ts) with the files it loaded (spec-loaded-runtime.ts) and leaves the threshold to the merged total of every spec's record.
  const specCoverageDir = process.env.STARCI_SPEC_COVERAGE_DIR
  const shard = process.env.STARCI_COVERAGE_SHARD === "1" || Boolean(specCoverageDir)
  // The same run records what each unit spec loaded (spec-loaded-runtime.ts), which the cache keys the spec's record on.
  const unitRuntime = specCoverageDir ? { runtime: require.resolve("./spec-loaded-runtime.js") } : {}
  return {
    coverageProvider: "v8",
    ...(world ? { testSequencer: WORLD_SEQUENCER } : {}),
    ...(specCoverageDir ? { reporters: ["default", [require.resolve("./spec-coverage-reporter.js"), { dir: specCoverageDir, include: collectCoverageFrom(coverage, packages) }]] satisfies StarciJestConfig["reporters"] } : {}),
    ...(shard ? {} : {
      collectCoverageFrom: collectCoverageFrom(coverage, packages),
      // A glob key is applied to every matching file on its own: each measured file must reach the per-file floor, not the average.
      coverageThreshold: { ...coverageThresholdOf(coverage, root), ...packageThresholdsOf(packages, root, coverage.perFile) },
    }),
    coverageDirectory: "coverage",
    // lcov is what Sonar imports (coverage/lcov.info); text-summary and text are what the developer reads; a shard writes the json the merge reads.
    coverageReporters: shard ? ["text-summary", ...(specCoverageDir ? [] : ["json"])] : ["text-summary", "text", [require.resolve("./lcov.js"), {}]],
    projects: [
      {
        ...shared,
        transform: unitTransform(),
        displayName: "unit",
        clearMocks: true,
        ...unitRuntime,
        // The Outcome matchers (`toBeRefused`, `toSucceedWith`) exist in the unit project only.
        setupFilesAfterEnv: [require.resolve("./matchers.js")],
        testMatch: ["**/*.spec.ts"],
        testPathIgnorePatterns: ["/node_modules/", ...TEST_KIND_FOLDERS.map(underTests)],
      },
      // The root packages are unit specs too, in a second project named unit, so every `--selectProjects unit` (the test script, the CI shards, the check
      // cache) runs them. Its rootDir is the app root because jest keeps the v8 coverage of the files below a project's rootDir only.
      ...packageUnitProjects(root, packages, shared, unitRuntime),
      // Jest validates every project's world hooks even under --selectProjects unit. An unfinished scaffold
      // keeps only unit; an app's present integration/contract lanes need no test world.
      ...testProjects,
    ],
  }
}

export {
  starciJestConfig,
  TEST_KIND_FOLDERS,
  MODULE_NAME_MAPPER,
  mock,
  createMock,
  mockEntityManager,
  fakeTransaction,
  fakeQueryBuilder,
  queueQueryBuilders,
  FakeClock,
  fakeCache,
  fakeLock,
  recordingEventBus,
  recordingQueueOutbox,
  fakeInbox,
  builder,
  fakeIds,
  FakeIds,
  collectCoverageFrom,
  packagesOf,
  rootGlob,
  sonarExclusions,
  hasCoverageSubjects,
  COVERAGE_EXCLUDES,
  UNIT_COMPILER_OPTIONS,
  WORLD_RUNNER,
  CACHE_RUNNER,
}
