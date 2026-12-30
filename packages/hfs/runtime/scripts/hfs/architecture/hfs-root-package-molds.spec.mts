// proves: BE_JOB_SHAPE
import test from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"
import { archFixture, runArch, writeFiles, type FileMap } from "../../../../test/helpers/hfs-arch-fixture.mjs"
import { residentCheck } from "../../../../src/main.mjs"

const step = "export class Greet { run(): void {} }\n"
const follow = 'import type { JobFollow } from "@starci/jobs"\nexport const watch = (jobs: JobFollow) => jobs.follow("a")\n'
const bare = 'import { BooksModule } from "../../../be/src/modules/domain/books/books.module"\n@Module({ imports: [BooksModule] }) class Probe {}\n'

/** Each root package file and the codes the back-end canon gave it there. */
const cases: [string, string, string[]][] = [
  ["packages/tools/src/send.processor.ts", "export class SendProcessor {}\n", ["BE_JOB_SHAPE"]],
  ["packages/tools/src/mail.step.ts", step, ["BE_JOB_SHAPE"]],
  ["packages/tools/src/total.test.ts", "export {}\n", ["BE_TEST_TOPOLOGY"]],
  ["packages/tools/src/total.spec.ts", "export {}\n", []],
  ["packages/tools/src/total.service.ts", "export class Total {}\n", []],
  ["packages/tools/src/watch.ts", follow, ["BE_JOB_PROGRESS_SHAPE"]],
  ["packages/tools/src/probe.module.ts", bare, ["BE_MODULE_DEFINITION_MISSING"]],
  ["packages/biz/src/greet.step.ts", step, []],
  ["packages/biz/src/greet.test.ts", "export {}\n", ["BE_TEST_TOPOLOGY"]],
  ["packages/tools/src/views/pay.step.ts", step, []],
]
const CODES = new Set(cases.flatMap(([, , codes]) => codes))

test("the molds judge the root packages where the back-end lint did, whole and on a named file", async t => {
  const files: FileMap = {
    "src/modules/domain/books/books.module.ts": "declare const Module: (o: object) => ClassDecorator\n@Module({}) export class BooksModule {}\n",
  }
  const side = archFixture(t, { files })
  const root = path.dirname(side)
  const compiler = createRequire(import.meta.url).resolve("typescript")
  const declaration = JSON.parse((await import("node:fs")).readFileSync(path.join(root, "hfs.json"), "utf8")) as { sides: object }
  writeFiles(root, {
    "hfs.json": JSON.stringify({ ...declaration, sides: { ...declaration.sides, nivoos: { packages: [{ name: "biz" }] } } }),
    "ext/manifest.json": JSON.stringify({ schema: "starci/project-ext", api: 1, packages: { "packages/tools": { closed: false, slots: [{ id: "views", path: "src/views/**", lint: "fe", coverage: { none: "front-end views" } }] } } }),
    "package.json": JSON.stringify({ name: "fixture", private: true, workspaces: ["packages/*"] }),
    "packages/tools/package.json": JSON.stringify({ name: "@fixture/tools" }),
    "packages/biz/package.json": JSON.stringify({ name: "@fixture/biz" }),
    ...Object.fromEntries(cases.map(([file, text]) => [file, text])),
    ".gitignore": "node_modules\n",
    "node_modules/@starci/jobs/package.json": JSON.stringify({ name: "@starci/jobs", types: "index.d.ts" }),
    "node_modules/@starci/jobs/index.d.ts": "export interface JobFollow { follow(id: string): void }\n",
    "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "5.9.3", main: "index.js" }),
    "node_modules/typescript/index.js": `module.exports = require(${JSON.stringify(compiler)});\n`,
  })
  execFileSync("git", ["add", "-A"], { cwd: root })
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean)
  const whole = runArch(side).violations.filter(item => CODES.has(item.ruleId) && item.path?.startsWith("../packages/"))
  for (const [file, , codes] of cases) {
    assert.deepEqual(whole.filter(item => item.path === "../" + file).map(item => item.ruleId), codes, "whole " + file)
    const named = (await residentCheck(root, "hfs", [file], tracked)).findings.filter(item => CODES.has(item.code))
    assert.deepEqual(named.map(item => [item.code, item.path]), codes.map(code => [code, file]), "named " + file)
  }
})
