import assert from "node:assert/strict"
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
    ]) assert.deepEqual(lines(call), [], call)
})

void test("the CLI's own source has none", () => {
    // The specs run from cli/dist; the source lies beside it.
    assert.deepEqual(heavyBypasses(fileURLToPath(new URL("../../../src", import.meta.url))), [])
})
