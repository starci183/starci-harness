// proves: BE_JOB_SHAPE, BE_THIRD_PARTY_OWNER
// The molds judge the files Lint judges: tracked and new ones with the canon's extensions, less what it ignores, held by a program or not.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"
import { archFixture, runArch, writeFiles, ts, type FileMap } from "./helpers/hfs-arch-fixture.mjs"
import { nativeOrchestrate } from "./fixtures/orchestrate.mts"
import { residentCheck, main } from "./main.mjs"
import { loadArchitectureConfig, withCanonicalPaths } from "../runtime/scripts/hfs/architecture/config.mjs"
import { moldSources } from "../runtime/scripts/hfs/architecture/mold-sources.mjs"
import { braceVariants } from "../runtime/scripts/lib/glob.mjs"
import { LINT_SCOPES } from "../runtime/scripts/lib/lint-files.mjs"

const EXCLUDED = "src/features/jobs/send/transport/queue/send.processor.ts"
const NEW = "src/features/jobs/push/transport/queue/push.processor.ts"
const SCRIPT = "src/modules/domain/order/pay.js"
const bare = (name: string) => `export class ${name} { async process(): Promise<void> {} }\n`
const script = "const Stripe = require(\"stripe\")\nmodule.exports = Stripe\n"

function app(t: Parameters<typeof archFixture>[0]) {
  const files: FileMap = {
    "../package.json": JSON.stringify({ name: "fixture", private: true, dependencies: { stripe: "1.0.0" } }),
    "tsconfig.json": JSON.stringify({
      compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true, experimentalDecorators: true, types: [] },
      include: ["src/**/*", "apps/**/*"], exclude: ["src/features/jobs/send", "src/features/jobs/push"],
    }),
    "src/modules/platform/jobs/index.ts": "export abstract class FencedProcessor { abstract process(): Promise<void> }\n",
    [EXCLUDED]: bare("SendProcessor"),
    [SCRIPT]: script,
    // Build output is no file of Lint.
    "dist/pay.js": script,
  }
  const side = archFixture(t, { files, declaration: { patterns: ["fenced-job", "queue"] } })
  const root = path.dirname(side)
  writeFiles(root, { ".gitignore": "node_modules\nbe/scratch\n" })
  const compiler = createRequire(import.meta.url).resolve("typescript")
  writeFiles(root, {
    "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "5.9.3", main: "index.js" }),
    "node_modules/typescript/index.js": `module.exports = require(${JSON.stringify(compiler)});\n`,
  })
  execFileSync("git", ["add", "-A"], { cwd: root })
  // A new file nobody has staged is linted; an ignored one is not.
  writeFiles(side, { [NEW]: bare("PushProcessor"), "scratch/pay.js": script })
  const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean)
  return { side, root, tracked }
}

const CODES = ["BE_JOB_SHAPE", "BE_THIRD_PARTY_OWNER"]

test("back end: the whole gate and --files judge a file no program holds", async t => {
  const { side, root, tracked } = app(t)
  const whole = runArch(side).violations.filter(item => CODES.includes(item.ruleId)).map(item => `${item.ruleId} ${item.path}`).sort()
  assert.deepEqual(whole, [`BE_JOB_SHAPE ${NEW}`, `BE_JOB_SHAPE ${EXCLUDED}`, `BE_THIRD_PARTY_OWNER ${SCRIPT}`])

  for (const file of [EXCLUDED, NEW, SCRIPT]) {
    const found = (await residentCheck(root, "hfs", ["be/" + file], tracked)).findings.filter(item => CODES.includes(item.code))
    assert.deepEqual(found.map(item => item.path), ["be/" + file])
  }
  let out = ""
  await main(["check", "--gate", "hfs", "--files", `be/${EXCLUDED},be/dist/pay.js`, "--json"], { cwd: root, orchestrate: nativeOrchestrate, env: { STARCI_CACHE_HOME: path.join(root, ".scratch") }, stdout: text => { out += text }, stderr: text => { out += text } })
  assert.match(out, /does not extend `FencedProcessor`/u)
  assert.doesNotMatch(out, /dist\/pay\.js[^\n]*BE_THIRD_PARTY_OWNER/u)
})

test("front end: a file shadowed by its .ts twin is judged, output and files outside the source are not", t => {
  const at = "apps/web/src/"
  const side = archFixture(t, { profile: "fe", files: {
    [at + "x.ts"]: "export const x = 1\n", [at + "x.tsx"]: "export const X = () => null\n",
    [at + "__generated__/wire.ts"]: "export const w = 1\n", "apps/web/next.config.ts": "export default {}\n",
  } })
  writeFiles(side, { [at + "fresh.ts"]: "export const f = 1\n" })
  withCanonicalPaths(() => {
    const config = loadArchitectureConfig(side)
    const program = ts.createProgram([path.join(config.root, at, "x.ts")], { noEmit: true, types: [] })
    const context = { ts, programs: [program] } as unknown as Parameters<typeof moldSources>[1]
    const sources = moldSources(config, context)
    assert.deepEqual(sources.map(source => source.rel).filter(rel => rel.startsWith(at)), [at + "fresh.ts", at + "x.ts", at + "x.tsx"])
    assert.ok(!sources.some(source => source.rel === "apps/web/next.config.ts"))
    const twin = sources.find(source => source.rel === at + "x.tsx")!
    assert.equal(twin.checker.getSymbolsInScope(twin.sourceFile, 111551).some(symbol => symbol.name === "X"), true)
  })
})

test("HFS names the files the canon configs name", () => {
  const canon = (file: string) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), "utf8")
  const list = (text: string, name: string): string[] => JSON.parse(`[${new RegExp(`export const ${name} = Object\\.freeze\\(\\[([^\\]]*)\\]`, "u").exec(text)![1]!.replace(/,\s*$/u, "")}]`) as string[]
  const be = canon("eslint-canon-be/src/lib/config.ts")
  const spelled = (globs: readonly string[]) => globs.flatMap(braceVariants).sort()
  assert.deepEqual(spelled(LINT_SCOPES.be.files), spelled(list(be, "SOURCE_FILES")))
  assert.deepEqual([...LINT_SCOPES.be.ignores], list(be, "IGNORED"))
  assert.deepEqual(spelled(LINT_SCOPES.fe.files), spelled(list(canon("eslint-grammar/src/shared/config-scope.ts"), "SOURCE_FILES")))
  assert.deepEqual([...LINT_SCOPES.fe.ignores], list(canon("eslint-canon-fe/src/lib/config.ts"), "IGNORED"))
})

test("back end: a test folder under its own tsconfig is typed under it, whole and on a named file", async t => {
  const AT = "src/tests/e2e/send.e2e-spec.ts"
  const project = (include: string[], more: object = {}) => JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true, types: [], ...more }, include })
  const side = archFixture(t, { declaration: { patterns: ["fenced-job", "queue"] }, files: {
    "tsconfig.json": JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true, types: [] }, include: ["src/**/*", "apps/**/*"], exclude: ["src/tests/e2e"] }),
    // The alias the test folder writes exists only in its own tsconfig.
    "src/tests/tsconfig.json": project(["**/*"], { paths: { "@kit/*": ["../modules/platform/*"] } }),
    "src/modules/platform/jobs/index.ts": "export interface JobStep { run(): Promise<void> }\n",
    [AT]: "import type { JobStep } from \"@kit/jobs\"\nexport class Fake implements JobStep { async run(): Promise<void> {} }\n",
  } })
  const root = path.dirname(side)
  const compiler = createRequire(import.meta.url).resolve("typescript")
  writeFiles(root, {
    ".gitignore": "node_modules\n",
    "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "5.9.3", main: "index.js" }),
    "node_modules/typescript/index.js": `module.exports = require(${JSON.stringify(compiler)});\n`,
  })
  execFileSync("git", ["add", "-A"], { cwd: root })
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean)
  assert.deepEqual(runArch(side).violations.filter(item => item.ruleId === "BE_JOB_SHAPE").map(item => item.path), [AT])
  const named = (await residentCheck(root, "hfs", ["be/" + AT], tracked)).findings.filter(item => item.code === "BE_JOB_SHAPE")
  assert.deepEqual(named.map(item => item.path), ["be/" + AT])
})
