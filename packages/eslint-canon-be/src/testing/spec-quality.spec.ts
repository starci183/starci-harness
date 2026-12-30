import assert from "node:assert/strict"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { at, fixtureHfs } from "../../fixtures/typed/tester.ts"
import { rules, specNoSourceRead } from "./spec-quality.ts"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"

const tester = canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs: fixtureHfs() } },
})
const SPEC = at("src/modules/domain/plan/plan.service.spec.ts")
const E2E = at("src/tests/e2e/checkout/checkout.e2e-spec.ts")
const SERVICE = at("src/modules/domain/plan/plan.service.ts")

test("a spec does not read the repository's source files", () => {
    assert.doesNotThrow(() => { tester.run("spec-no-source-read", specNoSourceRead, {
        valid: [
            { filename: SPEC, code: "import { readFileSync } from 'node:fs'\nconst x = 1" },
            { filename: SPEC, code: "import { writeFileSync } from 'node:fs'\nwriteFileSync('a', 'b')" },
            { filename: SPEC, code: "import path from 'node:path'\npath.join('a')" },
            // reading what the subject wrote to a temporary directory is behavior, not source
            { filename: SPEC, code: "import { readFile } from 'node:fs/promises'\nconst target = makeTmp()\nawait readFile(join(target, 'out.json'))" },
            { filename: SPEC, code: "import fs from 'node:fs'\nfs.readdirSync(outputDir)" },
            // production code may read files; this rule judges specs
            { filename: SERVICE, code: "import { readFileSync } from 'node:fs'\nreadFileSync('src/modules/domain/plan/plan.service.ts')" },
        ],
        invalid: [
            { filename: SPEC, code: "import { readFileSync } from 'node:fs'\nreadFileSync('src/a.ts', 'utf8')", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import fs from 'node:fs'\nfs.readdirSync('src')", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import * as fs from 'fs'\nfs.readFileSync(join(__dirname, 'plan.service.ts'))", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import { promises as fs } from 'node:fs'\nawait fs.readFile(join(process.cwd(), 'x'))", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import { readFile } from 'node:fs/promises'\nawait readFile(new URL('./plan.service.ts', import.meta.url))", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import fs from 'node:fs'\nfs.promises.readFile('apps/api/src/main.ts')", errors: [{ messageId: "read" }] },
            // an identifier is followed to its initializer
            {
                filename: SPEC,
                code: "import { readdirSync } from 'node:fs'\nconst directory = join(__dirname, 'referral')\nreaddirSync(directory)",
                errors: [{ messageId: "read" }],
            },
        ],
    }) })
})


test("a spec is judged the same whether it is a unit spec or an e2e spec", () => {
    assert.doesNotThrow(() => { tester.run("spec-no-source-read", specNoSourceRead, {
        valid: [{ filename: E2E, code: "import { readFileSync } from 'node:fs'\nreadFileSync(join(outputDir, 'receipt.json'))" }],
        invalid: [{ filename: E2E, code: "import { readFileSync } from 'node:fs'\nreadFileSync('src/modules/domain/plan/plan.service.ts')", errors: [{ messageId: "read" }] }],
    }) })
})

test("a path the slot manifest places in the repository is source, whatever it is called", () => {
    assert.doesNotThrow(() => { tester.run("spec-no-source-read", specNoSourceRead, {
        valid: [{ filename: SPEC, code: "import { readdirSync } from 'node:fs'\nreaddirSync('tmp/out')" }],
        invalid: [
            { filename: SPEC, code: "import { readdirSync } from 'node:fs'\nreaddirSync('src/modules/domain')", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import { readdirSync } from 'node:fs'\nreaddirSync(`./src/features`)", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import { readFileSync } from 'node:fs'\nreadFileSync('apps/api/src/main.ts')", errors: [{ messageId: "read" }] },
            { filename: SPEC, code: "import { readFileSync } from 'node:fs'\nreadFileSync('anywhere/config.mjs')", errors: [{ messageId: "read" }] },
        ],
    }) })
})

test("the cast rules are the factory's borrowed set, not a second copy here", () => {
    assert.deepEqual(Object.keys(rules), ["spec-no-source-read", "spec-typed-entity-manager"])
})

test("a path under a folder the spec was handed is judged whole: installed packages and build output are no source", () => {
    const HEAD = "import { readFile, readdir } from 'node:fs/promises'\nimport { join } from 'node:path'\n"
    const handed = (path: string) => `${HEAD}export const read = async (command: { cwd: string }) => readFile(${path}, 'utf8')`
    const read = [{ messageId: "read" }]
    assert.doesNotThrow(() => { tester.run("spec-no-source-read", specNoSourceRead, {
        valid: [
            // what the build under test left in the folder it was given: the last piece alone looks like a source file
            { filename: SPEC, code: handed("join(command.cwd, 'node_modules', 'left-pad', 'index.js')") },
            { filename: SPEC, code: `${HEAD}export const list = async (cwd: string) => readdir(join(cwd, 'node_modules'))` },
            { filename: SPEC, code: "import { readFile } from 'node:fs/promises'\nimport * as path from 'node:path'\nexport const read = async (cwd: string) => readFile(path.join(cwd, 'node_modules/left-pad/index.js'))" },
            // the same path, held in a const first
            { filename: SPEC, code: `${HEAD}export const read = async (cwd: string) => { const entry = join(cwd, 'node_modules', 'left-pad', 'index.js')\nreturn readFile(entry) }` },
        ],
        invalid: [
            // a folder of the repository, or a source file no slot places, under the very same base
            { filename: SPEC, code: handed("join(command.cwd, 'src/modules/domain/plan', 'plan.service.ts')"), errors: read },
            { filename: SPEC, code: handed("join(command.cwd, 'plan.service.ts')"), errors: read },
            // the base decides too: a path that starts at the repository is refused, whatever it goes on with
            { filename: SPEC, code: handed("join(__dirname, 'node_modules', 'left-pad', 'index.js')"), errors: read },
            { filename: SPEC, code: handed("join(process.cwd(), 'node_modules', 'left-pad', 'index.js')"), errors: read },
            { filename: SPEC, code: `${HEAD}const root = join(__dirname, '..')\nexport const text = readFile(join(root, 'node_modules', 'left-pad', 'index.js'))`, errors: read },
            { filename: SPEC, code: handed("join('.', 'node_modules', 'left-pad', 'index.js')"), errors: read },
            { filename: SPEC, code: handed("'node_modules/left-pad/index.js'"), errors: read },
            // climbing out of the ignored folder ends in the source again
            { filename: SPEC, code: handed("join(command.cwd, 'node_modules', '..', 'src', 'main.ts')"), errors: read },
            // a piece that is not written out, and a `join` that is not the one of node:path, prove nothing
            { filename: SPEC, code: `${HEAD}export const read = async (cwd: string, name: string) => readFile(join(cwd, 'node_modules', name, 'index.js'))`, errors: read },
            { filename: SPEC, code: "import { readFile } from 'node:fs/promises'\nimport { join } from './join'\nexport const read = async (cwd: string) => readFile(join(cwd, 'node_modules', 'left-pad', 'index.js'))", errors: read },
        ],
    }) })
})
