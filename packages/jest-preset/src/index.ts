import { existsSync, readdirSync, readFileSync } from "node:fs"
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
 * The coverage scope `starci app sync` renders from the slot manifest: the measured roots (a directory pattern per measured slot, a placeholder
 * folder written as a star), the logic roles measured in them, the logic files a slot declares (`logic`: a file that carries logic without a
 * logic-role suffix, measured like one), the directories inside a root that are never measured (each ending in a double star) and the per-file
 * floor every measured file reaches on every metric (`perFile`, the canon's number in @starci/hfs knowledge/sonar-gate.yaml; owner 2026-11-25).
 */
export interface StarciCoverageScope {
  readonly roots: readonly string[]
  readonly roles: readonly string[]
  readonly files?: readonly string[]
  readonly excludes: readonly string[]
  readonly perFile: StarciCoverageMetrics
}
/**
 * The root workspace packages of an app (`packages/<name>` at the app root, PROJECT-3), as `starci app sync` renders them from the same derivation as the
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
 * never measured. The scope is NOT written here: `starci app sync` renders it from the manifest (scripts/hfs/coverage-scope.mjs) into the repository's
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
 * The runtime dependencies of a back end that ship ECMAScript modules only: jest's CommonJS runtime cannot load them, so their
 * files are compiled to CommonJS like the repository's own (ts-jest with `allowJs`) instead of being skipped as node_modules.
 * `jose` is the Supabase access-token verifier of a back end (be.integrations.supabase), so a spec that imports its guard must load it. `@starci/ai-router`
 * is the AI pool module, `@starci/auth` the sign-in a back end composes in its passport or keycloak integration, `@starci/object-storage` the storage module it registers in its AppModule, `@starci/mail` the mailer of its mail integration, `@starci/bus` and `nats` the event-bus runtime it composes, `@starci/nest-kit` the module
 * definition of every module, `@starci/common` the coded error base every package error and every capability error derives from and `@starci/seed` the data standard's ports and git driver, so a spec that builds the AppModule or throws an error must load them. `@starci/kubernetes` and `@starci/swarm` with their `@kubernetes/client-node`, `openid-client` and `oauth4webapi` are the cluster clients a back end's unit specs import.
 * A new `@starci/*` package needs no entry here: `discoveredStarciEsmPackages` adds each installed one that declares `"type": "module"`.
 */
const ESM_ONLY_DEPENDENCIES = Object.freeze([
  "jose",
  "nats",
  "openid-client",
  "oauth4webapi",
  String.raw`@kubernetes[\\/]client-node`,
  String.raw`@starci[\\/]ai-router`,
  String.raw`@starci[\\/]auth`,
  String.raw`@starci[\\/]object-storage`,
  String.raw`@starci[\\/]mail`,
  String.raw`@starci[\\/]bus`,
  String.raw`@starci[\\/]nest-kit`,
  String.raw`@starci[\\/]common`,
  String.raw`@starci[\\/]seed`,
  String.raw`@starci[\\/]kubernetes`,
  String.raw`@starci[\\/]swarm`,
])

/** A package folder name that is safe to write into a pattern as it is. */
const PLAIN_PACKAGE_NAME = /^[a-z0-9][a-z0-9_-]*$/

/** Whether the package.json at `file` declares `"type": "module"`: an unreadable or malformed file is no ESM package. */
function declaresModuleType(file: string): boolean {
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as { type?: unknown }).type === "module"
  } catch {
    return false
  }
}

/**
 * The `@starci/*` packages installed for `root` that ship ESM only, read from their own package.json (`"type": "module"`) in every `node_modules/@starci`
 * from `root` up to the filesystem root, so a new package of ours is transformable the day it is installed without a hand-kept entry. Sorted, so the same tree
 * gives the same patterns. The list above stays the source for third-party packages, which declare nothing a preset can trust the same way.
 */
function discoveredStarciEsmPackages(root: string): string[] {
  const found = new Set<string>()
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const scope = join(dir, "node_modules", "@starci")
    if (existsSync(scope)) {
      for (const entry of readdirSync(scope)) {
        if (PLAIN_PACKAGE_NAME.test(entry) && declaresModuleType(join(scope, entry, "package.json"))) found.add(String.raw`@starci[\\/]${entry}`)
      }
    }
    if (dirname(dir) === dir) break
  }
  return [...found].sort()
}

/** The pattern alternatives of every dependency compiled to CommonJS for `root`: the explicit list and the `@starci/*` packages that declare themselves ESM. */
function esmOnlyDependencies(root: string): string[] {
  return [...new Set([...ESM_ONLY_DEPENDENCIES, ...discoveredStarciEsmPackages(root)])]
}

function esmDependencyTransform(): Record<string, [string, Record<string, unknown>]> {
  const pattern = String.raw`^.+[\\/]node_modules[\\/](?:${esmOnlyDependencies(process.cwd()).join("|")})[\\/].+\.js$`
  return { [pattern]: ["ts-jest", { tsconfig: { allowJs: true, module: "commonjs", target: "es2022", esModuleInterop: true }, diagnostics: false }] }
}

/** node_modules stay untransformed except the ESM-only dependencies above. */
function transformIgnorePatterns(root: string): string[] {
  return [String.raw`[\\/]node_modules[\\/](?!(?:${esmOnlyDependencies(root).join("|")})[\\/])`]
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
 * repository's `jest.config.js` is a managed file (R05), rendered by `starci app sync` as `module.exports = require("@starci/jest-preset").starciJestConfig({ coverage: { roots, roles,
 * files, excludes }, packages: { folders, files, excludes } })`, both derived from the slot manifest; the specs of the packages run in a second `unit` project.
 *
 * The managed scripts select one project each (`test` = unit, `test:integration`, `test:e2e`, `test:contract`); the
 * contract project is never part of `test` or `test:e2e`, and a contract spec skips itself without sandbox config. The
 * test tree compiles against `src/tests/tsconfig.json`, the nearest config of every file under `src/tests/`. The
 * integration, e2e and contract projects share the world's `global-setup.ts`/`global-teardown.ts` (`src/tests/world/`) and
 * run their spec files on the data slots of the test world the app declares (`tests: { integration: { workers: n }, e2e: { workers: n } }` of `.starcistacks/application-stacks.yaml`, one file at a time when absent), each in a process of its own
 * (`world-runner.js`; a slot's data is reset when a file boots, so no two files ever share a slot); a spec that declares `exclusive: true` in its `useTestWorld` call runs alone after the parallel files.
 * The integration and e2e files go through the result cache (world-cache.ts): a file whose inputs are unchanged since its last green run is skipped and reported cached.
 * An app without a world runs its existing integration, e2e and contract specs without a world: integration and e2e one file at a time on the same cache (`cache-runner.js`), contract on jest's stock runner. The unit project alone has a `setupFilesAfterEnv` (the Outcome matchers).
 * Coverage is collected from the logic roles of the measured roots only (`coverage` option), with the rendered per-file floor (`coverage.perFile`) on lines, branches,
 * functions and statements: the `test` script runs the unit project with `--coverage`, fails below it and writes `coverage/lcov.info` for Sonar. It uses v8: istanbul instruments the helpers TypeScript emits (`__decorate`, `__param`, `__awaiter`, interop wrappers)
 * as thousands of branches no spec can cover, while v8 measures the real source.
 */
/** The runner of the integration, e2e and contract projects (`world-runner.js`): every spec file in a worker process of its own. */
const WORLD_RUNNER: string = require.resolve("./world-runner.js")
/** The runner of the integration and e2e projects of an app without a world globalSetup: the same sequence and result cache, no data slots. */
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
 * The scope `{ roots, roles, files, excludes }` of an options object, or a refusal: the scope is rendered by `starci app sync`, never defaulted.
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
    throw new Error("starciJestConfig({ coverage: { roots, roles, files, excludes, perFile } }) needs the coverage scope starci app sync renders from the slot manifest, with the per-file floor of the canon gate; run \"npx starci app sync --execute\"")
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

/** The root packages of an options object (none when absent), or a refusal: each field is a list of app-relative paths `starci app sync` renders. */
function packagesOf(options: unknown): StarciPackagesScope {
  const packages = fieldOf(options, "packages")
  if (packages === undefined) return NO_PACKAGES
  const folders = fieldOf(packages, "folders")
  const files = fieldOf(packages, "files")
  const excludes = fieldOf(packages, "excludes")
  const tests = fieldOf(packages, "tests") ?? []
  if (!isList(folders) || !isList(files) || !isList(excludes) || !isList(tests)) {
    throw new Error("starciJestConfig({ packages: { folders, files, excludes } }) needs the root packages starci app sync renders; run \"npx starci app sync --execute\"")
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
      globalSetup: "<rootDir>/src/tests/world/global-setup.ts",
      globalTeardown: "<rootDir>/src/tests/world/global-teardown.ts",
    } : {}),
  })
  const testProjects = world ? [suite("integration", "integration-spec"), suite("e2e", "e2e-spec"), suite("contract", "contract-spec")] : []
  if (!world) {
    for (const name of ["integration", "e2e", "contract"]) {
      const suffix = `${name}-spec`
      // integration and e2e run in sequence with the result cache (world-cache.ts); contract specs run live, on jest's stock runner
      if (hasCoverageSubjects(root, `src/tests/${name}/**/*.${suffix}.ts`)) testProjects.push(suite(name, suffix, name === "contract" ? undefined : CACHE_RUNNER))
    }
  }
  // A shard of the managed CI (STARCI_COVERAGE_SHARD=1, one of npm test -- --shard=i/N) measures only the files its tests load, without the per-file threshold, and
  // writes istanbul JSON: the coverage job merges the shards by source location (merge.ts) and the coverage proof (R273) enforces the per-file floor and the tiers on the merged report. The
  // all-files instrumentation of collectCoverageFrom is off there: it instruments an unloaded file with another transform (other functions and branches).
  // The check cache's unit run (STARCI_SPEC_COVERAGE_DIR=<folder>, `starci app check --test`) is a partial run too: it runs the specs whose key changed, writes the coverage of
  // each spec file on its own (spec-coverage-reporter.ts) with the files it loaded (spec-loaded-runtime.ts) and leaves the threshold to the merged total of every spec's record.
  const specCoverageDir = process.env.STARCI_SPEC_COVERAGE_DIR
  const shard = process.env.STARCI_COVERAGE_SHARD === "1" || Boolean(specCoverageDir)
  // The same run records what each unit spec loaded (spec-loaded-runtime.ts), which the cache keys the spec's record on.
  const unitRuntime = specCoverageDir ? { runtime: require.resolve("./spec-loaded-runtime.js") } : {}
  return {
    coverageProvider: "v8",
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
