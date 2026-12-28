// What a kept program may not keep: a resolution that the disk has moved. Each case asks the resident program and a cold one.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import ts from "typescript"
import { keptProgram } from "../cache/source-program.mjs"

type Compiler = Parameters<typeof keptProgram>[0]

function project(t: TestContext) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kept-resolution-")))
    t.after(() => { fs.rmSync(root, { recursive: true, force: true }) })
    const put = (name: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
        fs.writeFileSync(path.join(root, name), text)
    }
    put("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true, noEmit: true, types: [], module: "esnext", moduleResolution: "bundler" }, include: ["src"] }))
    const type = (resident: boolean) => {
        const config = path.join(root, "tsconfig.json")
        const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })
        assert.ok(parsed)
        const program = keptProgram(ts as unknown as Compiler, config, parsed.options, resident).build(parsed)
        const source = program.getSourceFile(path.join(root, "src/a.ts").replaceAll("\\", "/"))
        assert.ok(source)
        const checker = program.getTypeChecker()
        const module = checker.getSymbolAtLocation(source)
        assert.ok(module)
        const [a] = checker.getExportsOfModule(module)
        assert.ok(a)
        return checker.typeToString(checker.getTypeOfSymbolAtLocation(a, source))
    }
    /** The resident answer beside the cold one. */
    const both = () => ({ resident: type(true), cold: type(false) })
    return { put, both, remove: (name: string) => { fs.rmSync(path.join(root, name), { recursive: true }) } }
}
const same = (type: string) => ({ resident: type, cold: type })

test("a file no include names appears under an import that did not resolve", t => {
    const { put, both } = project(t)
    put("src/a.ts", "import { b } from '../gen/b'\nexport const a = b\n")
    assert.deepEqual(both(), same("any"))
    put("gen/b.ts", "export const b = 1\n")
    assert.deepEqual(both(), same("1"))
})

test("a file no include names appears nearer than the one an import resolved to", t => {
    const { put, both } = project(t)
    put("src/a.ts", "import { b } from '../gen/b'\nexport const a = b\n")
    put("gen/b/index.ts", "export const b = 1\n")
    assert.deepEqual(both(), same("1"))
    put("gen/b.ts", "export const b = 2\n")
    assert.deepEqual(both(), same("2"))
})

test("the package.json of an imported package moves its entry", t => {
    const { put, both } = project(t)
    const manifest = (entry: string) => JSON.stringify({ name: "p", version: "1.0.0", exports: { ".": entry } })
    put("src/a.ts", "import { b } from 'p'\nexport const a = b\n")
    put("node_modules/p/one.ts", "export const b = 1\n")
    put("node_modules/p/two.ts", "export const b = 2\n")
    put("node_modules/p/package.json", manifest("./one.ts"))
    assert.deepEqual(both(), same("1"))
    put("node_modules/p/package.json", manifest("./two.ts"))
    assert.deepEqual(both(), same("2"))
})

test("an imported package gains an entry it did not have", t => {
    const { put, both } = project(t)
    put("src/a.ts", "import { b } from 'p/two'\nexport const a = b\n")
    put("node_modules/p/two.ts", "export const b = 2\n")
    put("node_modules/p/package.json", JSON.stringify({ name: "p", version: "1.0.0", exports: { ".": "./none.ts" } }))
    assert.deepEqual(both(), same("any"))
    put("node_modules/p/package.json", JSON.stringify({ name: "p", version: "1.0.0", exports: { ".": "./none.ts", "./two": "./two.ts" } }))
    assert.deepEqual(both(), same("2"))
})
