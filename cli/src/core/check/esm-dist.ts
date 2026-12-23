import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { withHeavySlot } from "../resources/heavy.js"
import { captureTool } from "../../shared/exec.js"
import { repositoryRoot } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { tail } from "../deps/packages.js"

/** The package.json fields the check reads. */
export interface DistManifest {
    readonly name: string
    readonly private?: boolean
    readonly type?: string
    readonly main?: string
    readonly exports?: Record<string, unknown>
}

/** The packages a back end's unit suite never imports: lint, style and config tooling. */
const TOOLING = /^(eslint|stylelint|prettier|tsconfig|hfs$)/

/** The runtime files a package.json value names (a `types` file is none). */
const runtimeTargets = (value: unknown): string[] => [...JSON.stringify(value).matchAll(/"(\.\/[^"*]+)"/g)].flatMap((match) => match[1] ?? []).filter((target) => !/\.d\.[cm]?ts$/.test(target))

/** Whether the check loads this package: a published ESM `@starci` package that a back end imports (not a front-end package of the pins, not tooling, not the preset itself). */
export const isBackEndEsmPackage = (folder: string, manifest: DistManifest, frontEnd: ReadonlySet<string>): boolean =>
    manifest.private !== true && manifest.type === "module" && manifest.name.startsWith("@starci/") && manifest.name !== "@starci/jest-preset" && !frontEnd.has(folder) && !TOOLING.test(folder)

/** The module ids a back end can import from the package: each subpath of `exports` (or `main`) whose runtime files are all `.js`; wildcard subpaths and `./package.json` are left out. */
export const importableIds = (manifest: DistManifest): string[] =>
    Object.entries(manifest.exports ?? { ".": manifest.main ?? "./index.js" })
        .filter(([, value]) => { const targets = runtimeTargets(value); return targets.length > 0 && targets.every((target) => target.endsWith(".js")) })
        .map(([subpath]) => `${manifest.name}${subpath.slice(1)}`)

/** The folders of the pins marked front-end (`side: fe`), which a back end does not import. */
export const frontEndPackages = (pins: string): Set<string> => new Set([...pins.matchAll(/^\s*'@starci\/([a-z0-9-]+)':\s*\{[^}]*side: fe/gm)].flatMap((match) => match[1] ?? []))

const readJson = (file: string): DistManifest => JSON.parse(readFileSync(file, "utf8")) as DistManifest

/** Copies a built package (its files, never its node_modules) to `destination`. */
const copyPackage = (source: string, destination: string): void => {
    cpSync(source, destination, { recursive: true, filter: (path) => !/[\\/]node_modules([\\/]|$)/.test(path.slice(source.length)) })
}

/**
 * Installs a built package into a consumer's `modules` folder the way npm would: its files are COPIED (so a file's path has a `node_modules` segment, which is what the preset
 * compiles by), and each dependency in its own node_modules is linked beside it (a sibling package of this repository is copied too, with its own dependencies, since a link would resolve to a path outside any node_modules).
 */
const install = (root: string, source: string, name: string, modules: string, seen: Set<string>): void => {
    if (seen.has(name)) return
    seen.add(name)
    copyPackage(source, join(modules, name))
    const own = join(source, "node_modules")
    if (!existsSync(own)) return
    const dependencies = readdirSync(own).filter((entry) => !entry.startsWith(".")).flatMap((entry) => entry.startsWith("@") ? readdirSync(join(own, entry)).filter((inner) => !inner.startsWith(".")).map((inner) => `${entry}/${inner}`) : [entry])
    for (const dependency of dependencies) {
        if (seen.has(dependency) || existsSync(join(modules, dependency))) continue
        const real = realpathSync(join(own, dependency))
        if (real.startsWith(join(root, "packages"))) install(root, real, dependency, modules, seen)
        else {
            mkdirSync(dirname(join(modules, dependency)), { recursive: true })
            symlinkSync(real, join(modules, dependency), "junction")
        }
    }
}

/** What the check needs that this tree lacks, one line each: the preset built and installed, and each package built. */
const missing = (root: string, folders: readonly string[]): string[] => [
    ...["dist/index.js", "node_modules/jest/bin/jest.js", "node_modules/ts-jest/jest-preset.js", "node_modules/tslib/package.json"].filter((file) => !existsSync(join(root, "packages", "jest-preset", file))).map((file) => `packages/jest-preset/${file} (install and build @starci/jest-preset first)`),
    ...folders.filter((folder) => !existsSync(join(root, "packages", folder, "dist"))).map((folder) => `packages/${folder}/dist (build @starci/${folder} first)`),
]

/** One jest run over a scratch consumer: a suite that requires every importable id of the package, through the preset the package's consumers use. */
const jestRun = async (root: string, folder: string, manifest: DistManifest): Promise<{ readonly ok: boolean; readonly output: string }> => {
    const preset = join(root, "packages", "jest-preset")
    const scratch = mkdtempSync(join(tmpdir(), "starci-esm-dist-"))
    try {
        const be = join(scratch, "be")
        const modules = join(be, "node_modules")
        mkdirSync(join(be, "apps"), { recursive: true })
        mkdirSync(modules, { recursive: true })
        install(root, join(root, "packages", folder), manifest.name, modules, new Set())
        const ids = importableIds(manifest)
        const write = (relative: string, text: string): void => {
            mkdirSync(dirname(join(be, relative)), { recursive: true })
            writeFileSync(join(be, relative), text)
        }
        if (!existsSync(join(modules, "tslib"))) {
            write("node_modules/tslib/package.json", JSON.stringify({ name: "tslib", version: "0.0.0", main: "./index.js" }))
            write("node_modules/tslib/index.js", `module.exports = require(${JSON.stringify(join(preset, "node_modules", "tslib"))})\n`)
        }
        const tsJest = join(preset, "node_modules", "ts-jest")
        write("package.json", JSON.stringify({ name: "esm-dist-consumer", private: true }))
        write("tsconfig.json", JSON.stringify({ compilerOptions: { target: "ES2022", module: "commonjs", strict: true, esModuleInterop: true, isolatedModules: true, allowJs: true } }))
        write("src/modules/domain/load/load.service.ts", "export const loaded = true\n")
        write("src/modules/domain/load/load.service.spec.ts", [
            'import { loaded } from "./load.service"',
            'test("the service is loaded", () => { expect(loaded).toBe(true) })',
            ...ids.map((id) => `test(${JSON.stringify(`requires ${id}`)}, () => { expect(() => require(${JSON.stringify(id)})).not.toThrow() })`),
            "",
        ].join("\n"))
        write("jest.config.cjs", `const config = require(${JSON.stringify(join(preset, "dist", "index.js"))}).starciJestConfig({ coverage: { roots: ["src/modules/domain/*/"], roles: ["service"], excludes: [], perFile: { lines: 0, branches: 0, functions: 0, statements: 0 } } })
const defaults = require(${JSON.stringify(join(tsJest, "jest-preset.js"))}).transform
for (const project of config.projects) {
    project.preset = ${JSON.stringify(tsJest)}
    project.transform = Object.fromEntries(Object.entries({ ...project.transform, ...defaults, ...project.transform }).map(([pattern, entry]) => [
        pattern, Array.isArray(entry) && entry[0] === "ts-jest" ? [${JSON.stringify(tsJest)}, ...entry.slice(1)] : entry,
    ]))
}
module.exports = config
`)
        const run = await withHeavySlot("test", `esm-dist: ${manifest.name} through jest`, be, {}, (held) => captureTool(process.execPath, [join(preset, "node_modules", "jest", "bin", "jest.js"), "--selectProjects", "unit", "--ci", "--runInBand", "--cacheDirectory", join(scratch, ".jest-cache")], be, held.options))
        return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
    } finally {
        rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    }
}

/**
 * `starci check esm-dist`: every back-end `@starci` package is loadable through jest FROM ITS BUILT `dist`, under the jest-preset a consumer's config renders. Each package is
 * installed into a scratch consumer as npm would (files copied, dependencies linked) and every importable subpath is `require`d by a suite run by jest itself, not by Node's
 * `require` (which loads ESM since Node 22.12 and would pass a package jest cannot load). It catches what a manifest cannot: an `exports` that maps `require` to `dist/cjs` while
 * that file is ESM, or an ESM-only package the preset's detection (`isEsmOnly`) does not see. Runs in the release gate after every package is built; red names the package and jest's output
 * (RELEASE_ESM_DIST), and a tree without the built preset or a built package is red naming what is missing, never skipped.
 */
export const checkEsmDistVerb = defineVerb({
    path: ["check", "esm-dist"],
    summary: "load every back-end @starci package from its built dist through jest and the jest-preset (an ESM-only package the preset does not compile, or an exports map whose require entry is ESM, is red); needs every package and @starci/jest-preset built",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-esm-dist",
    flags: {},
    run: async (context) => {
        const root = await repositoryRoot(context.cwd)
        const pins = readFileSync(join(root, "contexts", "stack", "pins.yaml"), "utf8")
        const frontEnd = frontEndPackages(pins)
        const folders = readdirSync(join(root, "packages")).filter((folder) => existsSync(join(root, "packages", folder, "package.json")) && isBackEndEsmPackage(folder, readJson(join(root, "packages", folder, "package.json")), frontEnd))
        const lacking = missing(root, folders)
        if (lacking.length > 0) return { data: { findings: lacking, packages: folders, verdict: "red" }, message: [...lacking.map((line) => `RELEASE_ESM_DIST missing ${line}`), "verdict: red"].join("\n"), exitCode: 1 }
        const findings: string[] = []
        for (const folder of folders) {
            const manifest = readJson(join(root, "packages", folder, "package.json"))
            const result = await jestRun(root, folder, manifest)
            if (!result.ok) findings.push(`${manifest.name} is not loadable through jest from its built dist:\n${result.output}`)
        }
        if (findings.length === 0) return { data: { findings, packages: folders, verdict: "green" }, message: `${String(folders.length)} back-end @starci packages load through jest from their built dist\nverdict: green`, exitCode: 0 }
        return { data: { findings, packages: folders, verdict: "red" }, message: [...findings.map((line) => `RELEASE_ESM_DIST ${line}`), "verdict: red"].join("\n"), exitCode: 1 }
    },
})
