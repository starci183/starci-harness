import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { bypassesIn, heavyBypasses } from "./heavy-sites.js"

const lines = (source: string): number[] => bypassesIn("x.ts", source).map((site) => site.line)

void test("a spawn of a heavy tool, a heavy npm call, a container or an argv nobody can read is a bypass, on one line or on several", () => {
    for (const call of [
        'await captureNpm(["ci"], root)',
        'await runNpm(["run", "build"], root)',
        "await captureNpm(args, root)",
        'await captureTool(process.execPath, [join(root, "node_modules/typescript/bin/tsc")], root)',
        'spawnSync("npx", ["prettier"])',
        'spawn("npm.cmd", ["test"])',
        'execFileSync(process.execPath, ["node_modules/jest/bin/jest.js"])',
        'await captureTool(dockerBin(), args, cwd)',
        'await captureTool("docker", ["compose", "up"], cwd)',
        "await captureCommand(argv, root)",
        "await captureTool(tool, args, root)",
        "await captureTool(process.execPath, [script], root)",
        'await captureTool("docker", args, root)',
        "await startDetached(argv, root)",
        "startRelayed(argv, root, log)",
        "await probeTool(tool, [], root)",
        'import { spawn as start } from "node:child_process"',
        'import { captureTool as ask } from "../../shared/exec.js"',
        'import * as children from "node:child_process"',
        'import children from "child_process"',
    ]) assert.deepEqual(lines(call), [1], call)
    assert.deepEqual(lines('const ran = await captureNpm(\n    [\n        "ci",\n    ],\n    root,\n)\nawait captureTool(\n    process.execPath,\n    ["x/eslint.js"],\n)'), [1, 7])
})

void test("a light call, a run through the door, a comment and a word that only sounds heavy are none", () => {
    for (const call of [
        'await captureNpm(["view", name, "version"], root)',
        'await captureNpm(\n    ["install", "--package-lock-only"], root)',
        'await runHeavy({ kind: "tsc", argv: ["npx", "tsc"], cwd, label })',
        '// await captureNpm(["ci"], root)',
        'await captureTool("git", ["log", "--grep=next build"], root)',
        'await captureTool("docker", ["image", "inspect", image], cwd)',
        'const word = /tsc/u.exec("tsc")',
        'import { spawn } from "node:child_process"',
        'await probeTool("gh", ["--version"], cwd)',
        "await captureTool(process.execPath, [appCli(root), ...args], root)",
        'startRelayed([process.execPath, mainScript(), "dev"], root, log)',
    ]) assert.deepEqual(lines(call), [], call)
})

void test("a start that is judged light is so in its own file only, and a spec starts what it likes", () => {
    const call = "await captureTool(schtasksPath(), args, cwd)"
    assert.deepEqual([bypassesIn("shared/services/host.ts", call).length, bypassesIn("shared/services/other.ts", call).length, bypassesIn("shared/services/other.test.ts", call).length], [0, 1, 0])
})

const RECORDER = "shared/release/read-trace.ts"
const WHOLE = 'import childProcess from "node:child_process"'

void test("the recorder may import node:child_process whole, by this one line: no other file may, and no other form of it in this file", () => {
    assert.deepEqual(bypassesIn(RECORDER, `${WHOLE}\nimport fs from "node:fs"\n`), [])
    for (const file of ["shared/release/read-names.ts", "shared/exec-other.ts", "command/release/read-trace.ts", "shared/release/read-trace.test.ts"]) assert.deepEqual(bypassesIn(file, WHOLE).length, 1, file)
    for (const form of [
        'import * as childProcess from "node:child_process"',
        'import children from "node:child_process"',
        'import childProcess from "child_process"',
        'import { spawn as start } from "node:child_process"',
        'import { default as children } from "node:child_process"',
        'const children = await import("node:child_process")',
        'const children = createRequire(import.meta.url)("node:child_process")',
        'const children = process.getBuiltinModule("node:child_process")',
    ]) {
        assert.ok(bypassesIn(RECORDER, form).length > 0, form)
        assert.deepEqual([...new Set(bypassesIn(RECORDER, `${WHOLE}\n${form}`).map(({ line }) => line))], [2], `beside the line that passes: ${form}`)
    }
})

void test("a start in the recorder is refused as anywhere else, by a starter's name and through the imported object", () => {
    const wrap = "        const call = Reflect.get(childProcess, name) as AnyFunction\n        Reflect.set(childProcess, name, watched)\n"
    assert.deepEqual(bypassesIn(RECORDER, `${WHOLE}\n${wrap}`), [], "it takes a starter and puts the watched one in its place")
    for (const start of [
        'spawn("npx", ["tsc"])',
        "spawnSync(file, args)",
        'childProcess.spawn("npx", ["tsc"])',
        "childProcess.spawnSync(file, args)",
        'childProcess["execFile"](file, args)',
        'childProcess?.exec("npm test")',
        "const { fork } = childProcess",
        "const starters = childProcess",
        'Reflect.get(childProcess, "spawn")("npx", ["tsc"])',
        'const call = Reflect.get(childProcess, name) as AnyFunction; call("npx", ["tsc"])',
        "Reflect.apply(childProcess.spawn, undefined, [file, args])",
        'call("npx", ["tsc"])',
        'call ("npx", ["tsc"])',
        'call?.("npx", ["tsc"])',
        'call.apply(undefined, ["npx", ["tsc"]])',
        'call.call(undefined, "npx", ["tsc"])',
        'call.bind(undefined)("npx", ["tsc"])',
        'Reflect.apply(call, undefined, ["npx", ["tsc"]])',
        'Reflect.apply(call, this, ["npx", ["tsc"]])',
        "const go = call",
        'watched("npx", ["tsc"])',
        "const go = watched",
        '/* x */ childProcess.spawn("npx", ["tsc"])',
        '/* x */ /* y */ spawn("npx", ["tsc"])',
        '* childProcess.spawn("npx", ["tsc"])',
    ]) assert.deepEqual(bypassesIn(RECORDER, `${WHOLE}\n${wrap}${start}`).map(({ line }) => line), [4], start)
})

void test("in the recorder a comment is none, on one line or on several, and code after one is code", () => {
    assert.deepEqual(bypassesIn(RECORDER, `/**\n * childProcess.spawn is watched, and call("npx") too\n */\n${WHOLE}\n// childProcess.spawn(file)\n/* call(file) */\n`), [])
    assert.deepEqual(bypassesIn(RECORDER, `${WHOLE}\n/* a\n b */ childProcess.spawn(file)\n`).map(({ line }) => line), [3])
})

void test("each line of the recorder that names a starter passes by its exact text: any change of one is refused, so that a person looks again", () => {
    const lines = readFileSync(fileURLToPath(new URL(`../../../src/${RECORDER}`, import.meta.url)), "utf8").split("\n")
    const named = lines.flatMap((line, index) => (/^(?!\s*(?:\/\/|\/?\*)).*(?:child_process|\b(?:childProcess|call|watched)\b)/u.test(line) ? [index] : []))
    assert.ok(named.length > 10, "the recorder's own lines were found")
    assert.deepEqual(bypassesIn(RECORDER, lines.join("\n")), [])
    for (const index of named) {
        assert.deepEqual(bypassesIn(RECORDER, [...lines, lines[index]].join("\n")).map(({ line }) => line), [lines.length + 1], `a second one: ${lines[index] ?? ""}`)
        const changed = lines.with(index, `${lines[index] ?? ""} as never`).join("\n")
        assert.deepEqual(bypassesIn(RECORDER, changed).map(({ line }) => line), [index + 1], lines[index])
    }
})

void test("the CLI's own source has none", () => {
    // The specs run from cli/dist; the source lies beside it.
    assert.deepEqual(heavyBypasses(fileURLToPath(new URL("../../../src", import.meta.url))), [])
})
