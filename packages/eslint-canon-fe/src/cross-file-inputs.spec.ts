/**
 * The proof that `crossFileInputs` is complete (contexts/lane/cache/edit-reach.yaml).
 *
 * Two halves. Static: every source file of this canon that reads the disk is named by a declaration or accounted for below. Dynamic:
 * `../../eslint-canon-be/fixtures/fs-audit.ts`, preloaded into every spec process of this package (`npm test`), records the `node:fs` reads
 * of each rule under every fixture the other specs run and fails the spec on a read neither a declaration nor the import graph covers; the
 * probes at the end prove the recorder catches an uncovered read and accepts a declared one.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import test from "node:test"
import { RuleTester, type Rule as EslintRule } from "eslint"
import { crossFileInputs, type CrossFileInput } from "./lib/cross-file-inputs.ts"
import { rules } from "./index.ts"
import { eslintRule } from "./lib/eslint-boundary.ts"

const SRC = import.meta.dirname

/** Source files that name the disk or TypeScript's `sys` but read nothing a declaration is needed for, and why. */
const ACCOUNTED: Readonly<Record<string, string>> = {
  "lib/fe-stack.ts": "reads this package's own shipped catalog, which the installed version of the canon fixes",
  "lib/program-for.ts": "reads the nearest tsconfig, which the fingerprint holds",
  "lib/scope.ts": "ts.sys.fileExists on the candidates of an import specifier of the linted file: module resolution, carried by the import graph",
  "lib/own-hook-origin.ts": "ts.resolveModuleName on an import of the linted file: module resolution, carried by the import graph",
  "lib/redux-hook-origin.ts": "ts.resolveModuleName on an import of the linted file: module resolution, carried by the import graph",
}

// `lib/owner-source.ts`, `lib/root-page.ts`, `lib/fe-stack.ts` and `lib/scope.ts` are re-exports of the shared readers of `@starci/eslint-grammar`, where the reads are made: the re-export stands for them here.
const READS_DISK = /from\s+["'](?:node:)?fs(?:\/promises)?["']|\bts\.sys\b|recorded-lines\.mjs|@starci\/eslint-grammar\/lib\/(?:owner-source|root-page|fe-stack|scope)\.mjs/

const sourceFiles = (folder = SRC): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = join(folder, entry.name)
    if (entry.isDirectory()) return entry.name === "types" ? [] : sourceFiles(file)
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".spec.ts") ? [relative(SRC, file).replaceAll("\\", "/")] : []
  })

test("every source file that reads the disk is declared or accounted for", () => {
  const readers = new Set(crossFileInputs.map((input) => input.reader))
  const reading = sourceFiles().filter((file) => READS_DISK.test(readFileSync(join(SRC, file), "utf8")))
  const unaccounted = reading.filter((file) => !readers.has(file) && !(file in ACCOUNTED))
  assert.deepEqual(unaccounted, [], "declare these in src/cross-file-inputs.ts, or account for them in ACCOUNTED with the reason they need no declaration")
  for (const file of [...readers, ...Object.keys(ACCOUNTED)]) assert.ok(reading.includes(file), `${file} no longer reads the disk: drop its declaration`)
})

test("every declaration names a published rule, a real reader and well-formed globs", () => {
  for (const input of crossFileInputs) {
    assert.ok(input.rule in rules, `${input.rule} is no rule of this canon`)
    assert.ok(["content", "exists", "git"].includes(input.kind) && ["file", "side"].includes(input.relativeTo))
    assert.ok((input.kind === "git" || input.globs.length > 0) && input.appliesTo.length > 0, `${input.rule} declares no globs`)
    for (const glob of [...input.globs, ...input.appliesTo]) assert.ok(glob !== "" && !glob.includes("\\") && !glob.startsWith("/"), `${input.rule}: ${glob} is not a relative posix glob`)
    assert.ok(sourceFiles().includes(input.reader), `${input.rule}: reader ${input.reader} is no source file`)
  }
})

// ---- the recorder itself --------------------------------------------------------------------------------------------------------

const probe = (read: (dir: string) => void): EslintRule.RuleModule => ({
  meta: { type: "problem", schema: [], messages: {} },
  create: (context) => { read(join(context.filename, "..")); return {} },
})

const install = (name: string, read: (dir: string) => void): EslintRule.RuleModule => {
  const rule = probe(read)
  Reflect.set(rules, name, rule)
  return rule
}

const run = (name: string, read: (dir: string) => void): void => {
  const dir = mkdtempSync(join(tmpdir(), "fs-audit-"))
  try {
    writeFileSync(join(dir, "a.js"), "1")
    writeFileSync(join(dir, "sibling.txt"), "x")
    mkdirSync(join(dir, "nested"))
    writeFileSync(join(dir, "nested", "deep.txt"), "y")
    new RuleTester({ settings: { starci: { hfs: { repoRoot: dir } } } }).run(name, eslintRule(install(name, read)), { valid: [{ code: "1", filename: join(dir, "a.js") }], invalid: [] })
  } finally {
    Reflect.deleteProperty(rules, name)
    rmSync(dir, { recursive: true, force: true })
  }
}

const declare = (input: CrossFileInput): (() => void) => {
  Reflect.apply(Array.prototype.push, crossFileInputs, [input])
  return () => void Reflect.apply(Array.prototype.pop, crossFileInputs, [])
}

test("the recorder fails a rule that reads a file nothing declares", () => {
  assert.throws(() => run("audit-probe-undeclared", (dir) => readFileSync(join(dir, "sibling.txt"), "utf8")), /audit-probe-undeclared linting a\.js did a read of sibling\.txt/)
})

test("the recorder accepts a read a declaration covers, in the way its kind allows", () => {
  const base = { rule: "audit-probe-declared", relativeTo: "file", globs: ["*.txt"], appliesTo: ["**/*.js"], reader: "cross-file-inputs.ts" } as const
  let undo = declare({ ...base, kind: "content" })
  try {
    assert.doesNotThrow(() => run("audit-probe-declared", (dir) => readFileSync(join(dir, "sibling.txt"), "utf8")))
    assert.doesNotThrow(() => run("audit-probe-declared", (dir) => readdirSync(dir)))
  } finally { undo() }
  undo = declare({ ...base, kind: "exists" })
  try {
    assert.throws(() => run("audit-probe-declared", (dir) => readFileSync(join(dir, "sibling.txt"), "utf8")), /did a read of sibling\.txt/)
    assert.doesNotThrow(() => run("audit-probe-declared", (dir) => readdirSync(dir)))
  } finally { undo() }
  undo = declare({ ...base, kind: "content", globs: ["nested/*.txt"] })
  try {
    assert.doesNotThrow(() => run("audit-probe-declared", (dir) => readFileSync(join(dir, "nested", "deep.txt"), "utf8")))
    assert.throws(() => run("audit-probe-declared", (dir) => readFileSync(join(dir, "sibling.txt"), "utf8")), /did a read of sibling\.txt/)
  } finally { undo() }
})

test("a file the linted file imports is carried by the import graph, not by a declaration", () => {
  const dir = mkdtempSync(join(tmpdir(), "fs-audit-"))
  try {
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler", allowJs: true } }))
    writeFileSync(join(dir, "a.js"), "import './dep.js'")
    writeFileSync(join(dir, "dep.js"), "export {}")
    writeFileSync(join(dir, "other.js"), "export {}")
    const tester = new RuleTester({ settings: { starci: { hfs: { repoRoot: dir } } }, languageOptions: { sourceType: "module" } })
    const tests = { valid: [{ code: "import './dep.js'", filename: join(dir, "a.js") }], invalid: [] }
    assert.doesNotThrow(() => tester.run("audit-probe-imports", eslintRule(install("audit-probe-imports", (folder) => readFileSync(join(folder, "dep.js"), "utf8"))), tests))
    assert.throws(() => tester.run("audit-probe-imports", eslintRule(install("audit-probe-imports", (folder) => readFileSync(join(folder, "other.js"), "utf8"))), tests), /did a read of other\.js/)
  } finally {
    Reflect.deleteProperty(rules, "audit-probe-imports")
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the audit preload leaves the canon and graph unloaded until a rule is tested", () => {
    const preload = readFileSync(join(SRC, "../fixtures/fs-audit-preload.ts"), "utf8")
    assert.doesNotMatch(preload, /^import\s+(?!type\b).*["']\.\.\/src\/(?:index|project-graph)\.ts["']/mu)
})
