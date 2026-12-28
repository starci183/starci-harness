// The program a resident worker keeps: a request re-reads what changed, and nothing else.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { syncBuiltinESMExports } from "node:module"
import ts from "typescript"
import { keptProgram } from "../cache/source-program.mjs"
import { keptTypeScriptProject } from "../runtime/scripts/hfs/typescript-programs.mjs"

test("a kept program reads only a changed file, and follows new, deleted and renamed files and a changed tsconfig", t => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kept-program-")))
    t.after(() => { fs.rmSync(root, { recursive: true, force: true }) })
    const put = (name: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
        fs.writeFileSync(path.join(root, name), text)
    }
    const settings = (strict: boolean) => JSON.stringify({ compilerOptions: { strict, noEmit: true, types: [], module: "commonjs", moduleResolution: "node10", ignoreDeprecations: "6.0" }, include: ["src"] })
    put("tsconfig.json", settings(true))
    put("src/a.ts", "import { b } from './b'\nexport const a = b\n")
    put("src/b.ts", "export const b = 1\n")
    put("src/c.ts", "export const c = 3\n")
    const original = fs.readFileSync
    const reads: string[] = []
    t.mock.method(fs, "readFileSync", (file: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
        if (typeof file === "string" && file.endsWith(".ts") && !file.endsWith(".d.ts")) reads.push(path.relative(root, file).replaceAll("\\", "/"))
        return Reflect.apply(original, fs, [file, ...rest]) as never
    })
    syncBuiltinESMExports()
    t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
    const request = () => {
        reads.length = 0
        const config = path.join(root, "tsconfig.json")
        const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })
        assert.ok(parsed)
        const program = keptProgram(ts as unknown as Parameters<typeof keptProgram>[0], config, parsed.options, true).build(parsed)
        const source = program.getSourceFile(path.join(root, "src/a.ts").replaceAll("\\", "/"))
        assert.ok(source)
        const checker = program.getTypeChecker()
        const module = checker.getSymbolAtLocation(source)
        assert.ok(module)
        const [a] = checker.getExportsOfModule(module)
        assert.ok(a)
        return { type: checker.typeToString(checker.getTypeOfSymbolAtLocation(a, source)), strict: program.getCompilerOptions().strict, read: [...new Set(reads)].sort() }
    }
    assert.equal(request().type, "1")
    assert.deepEqual(request(), { type: "1", strict: true, read: [] })
    put("src/b.ts", "export const b = 'two'\n")
    assert.deepEqual(request(), { type: '"two"', strict: true, read: ["src/b.ts"] })
    // The import now means the folder: a deleted file and a new one.
    fs.rmSync(path.join(root, "src/b.ts"))
    put("src/b/index.ts", "export const b = 4\n")
    assert.deepEqual(request(), { type: "4", strict: true, read: ["src/b/index.ts"] })
    // A file that shadows the folder.
    put("src/b.ts", "export const b = 5\n")
    assert.deepEqual(request(), { type: "5", strict: true, read: ["src/b.ts"] })
    fs.renameSync(path.join(root, "src/b.ts"), path.join(root, "src/moved.ts"))
    assert.equal(request().type, "4")
    put("tsconfig.json", settings(false))
    assert.equal(request().strict, false)
})

test("a kept tsconfig reading follows a new folder, a removed file and an edited config", t => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kept-project-")))
    t.after(() => { fs.rmSync(root, { recursive: true, force: true }) })
    const config = path.join(root, "tsconfig.json")
    fs.writeFileSync(path.join(root, "base.json"), "{}")
    fs.writeFileSync(config, JSON.stringify({ extends: "./base.json", include: ["src"] }))
    fs.mkdirSync(path.join(root, "src/deep"), { recursive: true })
    fs.writeFileSync(path.join(root, "src/deep/a.ts"), "")
    const names = () => {
        const { parsed } = keptTypeScriptProject(ts, config)
        assert.ok(parsed)
        return parsed.fileNames.map(name => path.relative(root, name).replaceAll("\\", "/")).sort()
    }
    const first = keptTypeScriptProject(ts, config)
    fs.writeFileSync(path.join(root, "src/deep/a.ts"), "export const a = 1\n")
    assert.equal(keptTypeScriptProject(ts, config), first, "an edit of a source keeps the reading")
    fs.mkdirSync(path.join(root, "src/deep/er"))
    fs.writeFileSync(path.join(root, "src/deep/er/b.ts"), "")
    assert.deepEqual(names(), ["src/deep/a.ts", "src/deep/er/b.ts"])
    fs.rmSync(path.join(root, "src/deep/a.ts"))
    assert.deepEqual(names(), ["src/deep/er/b.ts"])
    fs.writeFileSync(path.join(root, "base.json"), JSON.stringify({ compilerOptions: { strict: true } }))
    assert.equal(keptTypeScriptProject(ts, config).parsed?.options.strict, true)
})

for (const reading of [1, 2]) test(`a file made during reading ${reading} of a tsconfig is seen at the next request`, t => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kept-race-")))
    t.after(() => { fs.rmSync(root, { recursive: true, force: true }) })
    const config = path.join(root, "tsconfig.json")
    fs.writeFileSync(config, JSON.stringify({ include: ["src"] }))
    fs.mkdirSync(path.join(root, "src"))
    fs.writeFileSync(path.join(root, "src/a.ts"), "")
    const walk = ts.sys.readDirectory
    let calls = 0
    t.mock.method(ts.sys, "readDirectory", (...input: Parameters<typeof walk>) => {
        const found = walk(...input)
        if (++calls === reading) fs.writeFileSync(path.join(root, "src/late.ts"), "")
        return found
    })
    keptTypeScriptProject(ts, config)
    const names = keptTypeScriptProject(ts, config).parsed?.fileNames.map(name => path.basename(name)).sort()
    assert.deepEqual(names, ["a.ts", "late.ts"])
})
