// The lint rules of the CLI's structure (contexts/harness/cli/imports.yaml, contexts/harness/cli/tool-or-orchestrator.yaml, contexts/harness/cli/one-name.yaml), judged with the rules cli/eslint.config.ts gives each
// path, so a rule that is switched off or no longer covers a folder turns these specs red. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { ESLint, Linter } from "eslint"

const CLI = fileURLToPath(new URL("../../../", import.meta.url))
const eslint = new ESLint({ cwd: CLI })

/** The one rule that reads types; it has a program of its own below. */
const ARRAY_CALLBACK = "structure/array-callback"

/** The messages of the structure rules on `text` as the file `file` of cli/src, under `root` when neighbours must be on disk. */
const lint = async (file: string, text: string, root = CLI): Promise<string[]> => {
    const config = (await eslint.calculateConfigForFile(join(CLI, "src", file))) as unknown as Linter.Config
    const rules = Object.fromEntries(Object.entries(config.rules ?? {}).filter(([name]) => (name.startsWith("structure/") && name !== ARRAY_CALLBACK) || name === "no-restricted-syntax"))
    const parser = config.languageOptions?.parser
    assert.ok(parser !== undefined && Object.keys(rules).length >= 2, `cli/eslint.config.ts runs the structure rules on ${file}`)
    // The type-aware rules need the whole program; these read one file, so the parser runs alone.
    const messages = new Linter({ cwd: root }).verify(text, [{ files: ["**/*.ts"], languageOptions: { parser }, plugins: { structure: config.plugins?.structure ?? {} }, rules }], join(root, "src", file))
    return messages.map((message) => message.message)
}

const one = async (file: string, text: string, expected: RegExp, root?: string): Promise<void> => {
    const messages = await lint(file, text, root)
    assert.equal(messages.length, 1, `${text}\n${messages.join("\n")}`)
    assert.match(messages[0] ?? "", expected)
}

void test("contexts/harness/cli/imports.yaml: a group never names another group's file, whatever carries the path", async () => {
    for (const text of [
        'import { npmCi } from "../npm/ci.js"',
        'import type { Plan } from "../npm/ci.js"',
        'export { npmCi } from "../npm/ci.js"',
        'export * from "../npm/ci.js"',
        'const { npmCi } = await import("../npm/ci.js")',
        "const load = (verb: string) => import(`../npm/${verb}.js`)",
        'const PLACE = "../npm/ci.js"\nawait import(PLACE)',
        'const npm = require("../npm/ci.js")',
        'type Ci = typeof import("../npm/ci.js")',
        'import { npmCi } from "./../npm/ci.js"',
        'import { npmCi } from "../../command/npm/ci.js"',
    ]) await one("command/docker/build.ts", text, /^contexts\/harness\/cli\/imports\.yaml: the group docker never imports a file of the group npm .*Call the command as a step through shared\/orchestrate/)
    await one("command/version.ts", 'import { npmCi } from "./npm/ci.js"', /^contexts\/harness\/cli\/imports\.yaml: the group version never imports a file of the group npm/)
})

void test("contexts/harness/cli/imports.yaml: a command imports shared/, its own files and packages", async () => {
    assert.deepEqual(await lint("command/docker/build.ts", ['import { run } from "../../shared/heavy/index.js"', 'import { words } from "./words.js"', 'import { parse } from "yaml"', 'const text = "../npm is a folder"', 'await import("@starci/hfs")'].join("\n")), [])
})

void test("contexts/harness/cli/imports.yaml: a command takes the registry from its context; a spec may read it", async () => {
    await one("command/host/up.ts", 'import { ALL_VERBS } from "../../registry.js"', /^contexts\/harness\/cli\/imports\.yaml: a command never imports registry\.js\. The verbs of this build are context\.verbs/)
    assert.deepEqual(await lint("command/check/registry.test.ts", 'import { ALL_VERBS } from "../../registry.js"'), [])
})

void test("contexts/harness/cli/imports.yaml: shared/ never imports command/, the registry or main", async () => {
    for (const [text, other] of [
        ['import { npmCi } from "../command/npm/ci.js"', "command"],
        ['export * from "../command/lane/gate.js"', "command"],
        ['await import("../registry.js")', "registry"],
        ['import "../main.js"', "main"],
    ] as const) await one("shared/exec.ts", text, new RegExp(`^contexts/harness/cli/imports.yaml: shared/ never imports ${other} .*move the shared part into shared/`))
    await one("shared/heavy/index.ts", 'import { gateLines } from "../../command/lane/gate.js"', /^contexts\/harness\/cli\/imports\.yaml: shared\/ never imports command/)
    assert.deepEqual(await lint("shared/heavy/index.ts", 'import { runTool } from "../exec.js"\nimport { open } from "./ledger.js"'), [])
})

const orchestrator = (head: string, judge = "() => Promise.resolve(true)"): string => `import { defineVerb } from "../../shared/verb.js"
import { orchestrate } from "../../shared/orchestrate/index.js"
${head}
export const checkVerb = defineVerb({
    path: ["app", "check"],
    orchestrator: true,
    run: async (context) => orchestrate([{ id: "lint", command: "npm exec", args: ["--kind", "eslint", "--", "eslint", "."] }, { id: "verdict", after: ["lint"], judge: ${judge} }], context),
})
`

void test("contexts/harness/cli/tool-or-orchestrator.yaml: an orchestrator that names steps, reads and judges is allowed", async () => {
    const head = ['import { existsSync, readFileSync } from "node:fs"', 'import { join } from "node:path"', 'import { changedFiles, repositoryRoot } from "../../shared/git.js"', 'import type { ToolRun } from "../../shared/exec.js"', 'import { stderrTail } from "../../shared/exec.js"'].join("\n")
    assert.deepEqual(await lint("command/app/check.ts", orchestrator(head, 'async (more) => existsSync("a") ? more([{ id: "again", command: "npm run", args: ["build"] }]) : JSON.parse(readFileSync("a", "utf8"))')), [])
})

void test("contexts/harness/cli/tool-or-orchestrator.yaml: every way to start a process or to write is caught, in the plan and in a judge step alike", async () => {
    for (const [head, what] of [
        ['import { spawn } from "node:child_process"', "takes spawn from node:child_process"],
        ['import { spawn as start } from "child_process"', "takes spawn from child_process"],
        ['import * as children from "node:child_process"', "takes all from node:child_process"],
        ['import { Worker } from "node:worker_threads"', "takes Worker from node:worker_threads"],
        ['import { existsSync, writeFileSync } from "node:fs"', "takes writeFileSync from node:fs"],
        ['import { writeFileSync as put } from "node:fs"', "takes writeFileSync from node:fs"],
        ['import fs from "node:fs"', "takes all from node:fs"],
        ['import { appendFile } from "node:fs/promises"', "takes appendFile from node:fs/promises"],
        ['import { DatabaseSync } from "node:sqlite"', "takes DatabaseSync from node:sqlite"],
        ['import { captureTool } from "../../shared/exec.js"', "takes captureTool from ../../shared/exec.js"],
        ['import { captureGit } from "../../shared/git.js"', "takes captureGit from ../../shared/git.js"],
        ['import { run } from "../../shared/heavy/index.js"', "takes run from ../../shared/heavy/index.js"],
        ['export { runNpm } from "../../shared/exec.js"', "takes runNpm from ../../shared/exec.js"],
        ['const cp = process.getBuiltinModule("node:child_process")', "loads node:child_process"],
        ['const cp = require("child_process")', "loads child_process"],
    ] as const) {
        const messages = await lint("command/app/check.ts", orchestrator(head))
        assert.equal(messages.length, 1, `${head}\n${messages.join("\n")}`)
        assert.ok(messages[0]?.startsWith(`contexts/harness/cli/tool-or-orchestrator.yaml: an orchestrator starts no process and writes no file, and this one ${what}. Name the command that does it as a step`), messages[0])
    }
    await one("command/app/check.ts", orchestrator("", 'async () => (await import("node:child_process")).spawn("tsc")'), /^contexts\/harness\/cli\/tool-or-orchestrator\.yaml: .* loads node:child_process/)
    await one("command/app/check.ts", orchestrator("", 'async () => (await import("node:fs")).writeFileSync("a", "b")'), /^contexts\/harness\/cli\/tool-or-orchestrator\.yaml: .* loads node:fs/)
})

void test("contexts/harness/cli/tool-or-orchestrator.yaml: a helper of the same folder that does the work is caught at the import that leads to it", async () => {
    const root = join(mkdtempSync(join(tmpdir(), "starci-structure-")), "cli")
    try {
        const put = (file: string, text: string): void => {
            mkdirSync(dirname(join(root, "src", file)), { recursive: true })
            writeFileSync(join(root, "src", file), text)
        }
        put("command/app/plan.ts", 'import { build } from "./build.js"\nexport const plan = () => build()\n')
        put("command/app/build.ts", 'import { startDetached } from "../../shared/exec.js"\nimport "./plan.js"\nexport const build = startDetached\n')
        put("command/app/read.ts", 'import { readFileSync } from "node:fs"\nexport const read = () => readFileSync("a", "utf8")\n')
        await one("command/app/check.ts", orchestrator('import { plan } from "./plan.js"'), /this one reaches build\.ts, which takes startDetached from \.\.\/\.\.\/shared\/exec\.js/, root)
        assert.deepEqual(await lint("command/app/check.ts", orchestrator('import { read } from "./read.js"\nimport type { build } from "./build.js"'), root), [])
    } finally {
        rmSync(dirname(root), { recursive: true, force: true })
    }
})

void test("contexts/harness/cli/tool-or-orchestrator.yaml: a tool may spawn and write; a command that calls steps must say it is an orchestrator", async () => {
    const tool = (head: string): string => `import { defineVerb } from "../../shared/verb.js"\n${head}\nexport const buildVerb = defineVerb({ path: ["docker", "build"], run: async () => Promise.resolve() })\n`
    assert.deepEqual(await lint("command/docker/build.ts", tool('import { writeFileSync } from "node:fs"\nimport { run } from "../../shared/heavy/index.js"')), [])
    await one("command/docker/build.ts", tool('import { orchestrate } from "../../shared/orchestrate/index.js"'), /^contexts\/harness\/cli\/tool-or-orchestrator\.yaml: this command calls steps through shared\/orchestrate, so it is an orchestrator\. Say so in its definition: orchestrator: true/)
})

void test("contexts/harness/cli/one-name.yaml: main.ts gives no command a second name", async () => {
    await one("main.ts", 'program.command("check").alias("gate")', /^contexts\/harness\/cli\/one-name\.yaml: a command has one name/)
    assert.deepEqual(await lint("main.ts", 'program.command("check").description("alias")'), [])
})

/** What contexts/harness/cli/array-callback.yaml finds in each line of `lines`, typed as cli/src is: the text it reports, or nothing. */
const callbacks = async (declared: readonly string[], lines: readonly string[]): Promise<Record<string, string[]>> => {
    const root = mkdtempSync(join(tmpdir(), "structure-types-"))
    try {
        const file = join(root, "src", "shared", "probe.ts")
        mkdirSync(dirname(file), { recursive: true })
        const text = [...declared, ...lines].join(";\n")
        writeFileSync(file, text)
        writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2024", lib: ["ES2024"], types: [], module: "NodeNext", strict: true, noEmit: true }, include: ["src"] }))
        const config = (await eslint.calculateConfigForFile(join(CLI, "src/shared/probe.ts"))) as unknown as Linter.Config
        const parser = config.languageOptions?.parser
        const level = config.rules?.[ARRAY_CALLBACK]
        assert.ok(parser !== undefined && level !== undefined, "cli/eslint.config.ts runs structure/array-callback on shared/")
        const messages = new Linter({ cwd: root }).verify(text, [{ files: ["**/*.ts"], languageOptions: { parser, parserOptions: { projectService: true, tsconfigRootDir: root } }, plugins: { structure: config.plugins?.structure ?? {} }, rules: { [ARRAY_CALLBACK]: level } }], file)
        for (const { fatal, message } of messages) assert.ok(fatal !== true, message)
        return Object.fromEntries(lines.map((line, index) => [line, messages.filter((message) => message.line === declared.length + index + 1).map(({ message }) => message)]))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const DECLARED = [
    "interface Step { readonly dir: string }",
    "declare const steps: readonly Step[]; declare const reused: readonly boolean[]; declare const maybe: Step[] | undefined; declare const tree: { find(by: (step: Step, deep: number) => boolean): Step }",
    "declare const pair: [Step, Step]; declare const known: Map<string, Step>; declare const flag: boolean",
    "const comes = (step: Step, index: number): boolean => step.dir !== '' && reused[index] !== true",
    "const plain = (step: Step): boolean => step.dir !== ''",
    "const short = (step: Step, length = 3): string => step.dir.slice(0, length)",
    "const every = (...all: readonly unknown[]): boolean => all.length > 0",
    "function text(step: Step): string; function text(step: Step, tail: string): string; function text(step: Step, tail = ''): string { return step.dir + tail }",
    "const add = (sum: number, step: Step): number => sum + step.dir.length",
    "const tools = { comes, plain }",
    "class Named { constructor(readonly step: Step) {} }",
]

void test("contexts/harness/cli/array-callback.yaml: a function that takes more than the value is not passed to an array method by its name", async () => {
    const found = await callbacks(DECLARED, [
        "steps.filter(comes)",
        "steps.map(short)",
        "steps.some(every)",
        "steps.map(text)",
        "steps.filter(tools.comes)",
        "maybe?.filter(comes)",
        "pair.find(comes)",
        "steps.filter(flag ? comes : plain)",
        "steps.reduce(add, 0)",
        "['1', '2'].map(parseInt)",
        "steps.map(Named)",
    ])
    for (const [line, messages] of Object.entries(found)) assert.equal(messages.length, 1, line)
    assert.match(found["steps.filter(comes)"]?.[0] ?? "", /^contexts\/harness\/cli\/array-callback\.yaml: filter hands comes the index and the array as well.*\.filter\(\(one\) => comes\(one\)\)$/)
})

void test("contexts/harness/cli/array-callback.yaml: a function that takes the value alone passes by its name, and so does one written in the call", async () => {
    const found = await callbacks(DECLARED, [
        "steps.filter(plain)",
        "steps.filter(tools.plain)",
        "steps.map((step) => step.dir).filter(Boolean)",
        "steps.map((step) => step.dir).map(String)",
        "steps.filter((step, index) => comes(step, index))",
        "steps.reduce((sum, step) => add(sum, step), 0)",
        "tree.find(comes)",
        "known.forEach(comes as never)",
    ])
    for (const [line, messages] of Object.entries(found)) assert.deepEqual(messages, [], line)
})
