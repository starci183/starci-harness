// What a specifier names is a file that can come and go: no answer about it outlives the request, and each one counts as types asked.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { archFixture, ts, writeFiles } from "./helpers/hfs-arch-fixture.mjs"
import { residentCheck } from "./main.mjs"
import { specifierTargets } from "../runtime/scripts/hfs/architecture/mold-door.mjs"
import { loadArchitectureConfig } from "../runtime/scripts/hfs/architecture/config.mjs"
import { buildTypeScriptContext } from "../runtime/scripts/hfs/architecture/typescript.mjs"

const compilerOptions = { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true, types: [], baseUrl: ".", paths: { "@gap": ["./src/features/api/gap/index.ts"] } }
const AT = "src/modules/domain/order/order.service.ts"

for (const [name, code] of [["import()", "export const load = () => import(\"@gap\")\n"], ["require()", "declare const require: (name: string) => unknown\nexport const load = () => require(\"@gap\")\n"]] as const) {
    test(`a resident check follows ${name} to a file made after the request before`, async t => {
        // The features folder is left out of the include: making a file there renews no reading of the tsconfig.
        const side = archFixture(t, { files: { "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src/modules/**/*", "apps/**/*"] }), [AT]: code } })
        const root = path.dirname(side)
        const compiler = createRequire(import.meta.url).resolve("typescript")
        writeFiles(root, {
            ".gitignore": "node_modules\n",
            "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "5.9.3", main: "index.js" }),
            "node_modules/typescript/index.js": `module.exports = require(${JSON.stringify(compiler)});\n`,
        })
        const reds = async () => {
            execFileSync("git", ["add", "-A"], { cwd: root })
            const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean)
            return (await residentCheck(root, "hfs", ["be/" + AT], tracked)).findings.filter(item => item.code === "BE_TRANSPORT_SHAPE").length
        }
        assert.equal(await reds(), 0)
        writeFiles(side, { "src/features/api/gap/index.ts": "export const gap = 1\n" })
        assert.equal(await reds(), 1)
    })
}

test("following a specifier asks for types, whatever spells it", t => {
    const side = archFixture(t, { files: { "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src/**/*", "apps/**/*"] }), [AT]: "export const load = () => import(`@gap`)\n", "src/features/api/gap/index.ts": "export const gap = 1\n" } })
    const config = loadArchitectureConfig(side)
    const context = buildTypeScriptContext(config, ts)
    const sourceFile = context.files.find(file => file.fileName.endsWith("order.service.ts"))!
    let asked = 0
    const source = { rel: AT, sourceFile, get checker() { asked += 1; return context.checkerFor(sourceFile.fileName) } }
    let specifier: import("typescript").Node | undefined
    const visit = (node: import("typescript").Node): void => { if (ts.isNoSubstitutionTemplateLiteral(node)) specifier = node; ts.forEachChild(node, visit) }
    visit(sourceFile)
    const targets = specifierTargets(context, source as never, config, { node: specifier!, specifier: specifier!, value: "@gap", names: ["*"] })
    assert.deepEqual(targets, ["src/features/api/gap/index.ts"])
    assert.ok(asked > 0, "the answer rests on another file")
})
