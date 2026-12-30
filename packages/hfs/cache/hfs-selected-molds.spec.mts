// proves: BE_JOB_SHAPE
import test from "node:test"
import type { CheckFinding } from "../runtime/scripts/hfs/check.mjs"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { archFixture, runArch, writeFiles, type FileMap } from "../test/helpers/hfs-arch-fixture.mjs"
import { nativeOrchestrate } from "../test/fixtures/orchestrate.mts"
import { residentCheck, main } from "../src/main.mjs"

const BAD = "src/features/jobs/send/transport/queue/send.processor.ts"
const GOOD = "src/features/jobs/mail/transport/queue/mail.processor.ts"
const SIBLING = "src/features/jobs/push/transport/queue/push.processor.ts"
const files: FileMap = {
  "src/modules/platform/jobs/index.ts": "export abstract class FencedProcessor { abstract process(): Promise<void> }\n",
  [BAD]: "export class SendProcessor { async process(): Promise<void> {} }\n",
  [GOOD]: "import { FencedProcessor } from '../../../../../modules/platform/jobs'\nexport class MailProcessor extends FencedProcessor { async process(): Promise<void> {} }\n",
  [SIBLING]: "export class PushProcessor { async process(): Promise<void> {} }\n",
}

function app(t: Parameters<typeof archFixture>[0]) {
  const side = archFixture(t, { files, declaration: { patterns: ["fenced-job", "queue"] } })
  const root = path.dirname(side)
  writeFiles(root, { ".gitignore": "node_modules\n" })
  const compiler = createRequire(import.meta.url).resolve("typescript")
  writeFiles(root, {
    "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "5.9.3", main: "index.js" }),
    "node_modules/typescript/index.js": `module.exports = require(${JSON.stringify(compiler)});\n`,
  })
  execFileSync("git", ["add", "-A"], { cwd: root })
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean)
  return { side, root, tracked }
}

const shapes = (items: readonly CheckFinding[]) =>
  items.filter(item => item.code === "BE_JOB_SHAPE").map(({ code, path, line, column, message }) => ({ code, path, line, column, message }))

test("the molds judge a named file, cold and resident, as the whole gate does", async t => {
  const { side, root, tracked } = app(t)
  const whole = runArch(side).violations.filter(item => item.ruleId === "BE_JOB_SHAPE" && item.path === BAD)
    .map(item => ({ code: item.ruleId, path: "be/" + item.path, line: item.line, column: item.column, message: item.message }))
  assert.equal(whole.length, 1)

  const resident = async (file: string) => shapes((await residentCheck(root, "hfs", [file], tracked)).findings)
  assert.deepEqual(await resident("be/" + BAD), whole)
  assert.deepEqual(await resident("be/" + BAD), whole)
  assert.deepEqual(await resident("be/" + GOOD), [])

  let out = ""
  await main(["check", "--gate", "hfs", "--files", "be/" + BAD, "--json"], { cwd: root, orchestrate: nativeOrchestrate, env: { STARCI_CACHE_HOME: path.join(root, ".scratch") }, stdout: text => { out += text }, stderr: text => { out += text } })
  assert.match(out, /does not extend `FencedProcessor`/u)
  assert.doesNotMatch(out, /PushProcessor/u)

  // An edit reaches the kept program: the base is gone, then back.
  writeFiles(side, { "src/modules/platform/jobs/index.ts": "export abstract class Other {}\n" })
  assert.equal((await resident("be/" + GOOD)).length, 1)
  writeFiles(side, { "src/modules/platform/jobs/index.ts": String(files["src/modules/platform/jobs/index.ts"]) })
  assert.deepEqual(await resident("be/" + GOOD), [])
})

test("a named file is judged with what the rest of the side declares, and only it is judged", async t => {
  const queue = (name: string, next: string) => `src/modules/queues/${name}/${name}.jobs.ts|import { defineJob } from "../../platform/jobs"\nexport const ${name} = defineJob({ name: "${name}", next: [${next}] })\n`
  const [first, second, third] = [queue("first", '"second"'), queue("second", '"missing"'), queue("third", '"gone"')].map(item => item.split("|") as [string, string])
  const side = archFixture(t, {
    declaration: { patterns: ["fenced-job", "queue"] },
    files: {
      "src/modules/platform/jobs/index.ts": "export function defineJob<const T>(job: T): T { return job }\n",
      [first![0]]: first![1], [second![0]]: second![1], [third![0]]: third![1],
    },
  })
  const root = path.dirname(side)
  const compiler = createRequire(import.meta.url).resolve("typescript")
  writeFiles(root, {
    ".gitignore": "node_modules\n",
    "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "5.9.3", main: "index.js" }),
    "node_modules/typescript/index.js": `module.exports = require(${JSON.stringify(compiler)});\n`,
  })
  execFileSync("git", ["add", "-A"], { cwd: root })
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean)
  const named = async (file: string) => (await residentCheck(root, "hfs", ["be/" + file], tracked)).findings
    .filter(item => item.code === "BE_JOB_NEXT_DECLARED").map(item => item.path)
  assert.equal(runArch(side).violations.filter(item => item.ruleId === "BE_JOB_NEXT_DECLARED").length, 2)
  assert.deepEqual(await named(first![0]), [])
  assert.deepEqual(await named(second![0]), ["be/" + second![0]])
})
