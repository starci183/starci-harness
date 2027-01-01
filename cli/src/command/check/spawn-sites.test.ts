import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { bypassesIn, spawnBypasses } from "./spawn-sites.js"

const lines = (source: string): number[] => bypassesIn("x.ts", source).map((site) => site.line)

void test("a spawn of a tool that does work, an npm call that does, a container or an argv nobody can read is a bypass, on one line or on several", () => {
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

void test("a light call, a run through the door, a comment and a word that only sounds like work are none", () => {
    for (const call of [
        'await captureNpm(["view", name, "version"], root)',
        'await captureNpm(\n    ["install", "--package-lock-only"], root)',
        'await runProcess({ kind: "tsc", argv: ["npx", "tsc"], cwd, label })',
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

void test("the CLI's own source has none", () => {
    // The specs run from cli/dist; the source lies beside it.
    assert.deepEqual(spawnBypasses(fileURLToPath(new URL("../../../src", import.meta.url))), [])
})
