import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureTool } from "../../shared/exec.js"
import type { RunRequest, RunResult } from "../../shared/heavy/index.js"
import { laneKillVerb } from "../../command/lane/kill.js"
import { laneLockVerb } from "../../command/lane/lock.js"
import { directWorkload, npmWorkload, restartableArgv, runArgv } from "./run-argv.js"

void test("an npm or npx command is run as what its script or tool is", () => {
    const kinds: readonly (readonly [string, string])[] = [
        ["npx --no-install eslint --max-warnings=0 -- screen.tsx", "eslint"], ["npm exec -- eslint .", "eslint"], ["npx stylelint view.css", "stylelint"], ["npm run lint", "eslint"],
        ["npm run typecheck", "tsc"], ["npx -y tsc -p app", "tsc"], ["npm --prefix frontend run typecheck", "tsc"],
        ["npm test", "test"], ["npx jest --runInBand", "test"], ["npm exec --offline -- vitest", "test"],
        ["npm run build", "build"], ["npx --no-install next build", "appBuild"], ["npm exec -- vite build", "appBuild"],
    ]
    for (const [line, kind] of kinds) assert.equal(npmWorkload(line.split(" ")), kind, line)
})

void test("an argument or an unknown script never selects another tool's budget", () => {
    for (const line of ["npm run custom -- eslint", "npx other -- tsc", "npx --package eslint other"]) assert.equal(npmWorkload(line.split(" ")), "build", line)
})

void test("only a lock of the host is held by hand, and an id nobody holds is told apart from a kill", async () => {
    const context = { cwd: process.cwd(), progress: () => undefined } as never
    await assert.rejects(async () => laneLockVerb.run(context, { name: "gate:x", command: ["node", "-v"] } as never), /no lock "gate:x" to hold by hand: stack/u)
    await assert.rejects(async () => laneKillVerb.run(context, { id: "nobody", execute: true }), /no heavy command and no lock has the id nobody/u)
})

void test("a command that rewrites sources, or a test run that may start a test world, is never stopped part way to be run again", () => {
    const dir = mkdtempSync(join(tmpdir(), "starci-restartable-"))
    try {
        const app = join(dir, "be")
        mkdirSync(app)
        writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { lint: "eslint .", "lint:all": "npm run lint:fix", "lint:fix": "eslint . --fix", typecheck: "tsc --noEmit", test: "node --test" } }))
        writeFileSync(join(app, "package.json"), JSON.stringify({ devDependencies: { "@starci/test-world": "1.0.0" }, scripts: { test: "jest --selectProjects unit", "test:all": "jest" } }))
        assert.equal(restartableArgv(["npm", "run", "lint"], dir, "eslint"), true)
        assert.equal(restartableArgv(["npx", "eslint", "--fix", "src"], dir, "eslint"), false)
        assert.equal(restartableArgv(["npm", "run", "lint:all"], dir, "eslint"), false, "through the script it runs in turn")
        assert.equal(restartableArgv(["npx", "prettier", "--write", "."], dir, "build"), false)
        assert.equal(restartableArgv(["npm", "run", "typecheck"], dir, "tsc"), true)
        assert.equal(restartableArgv(["npm", "test"], dir, "test"), true, "a package without a test world")
        assert.equal(restartableArgv(["npm", "--prefix", "be", "test"], dir, "test"), true, "only the unit project of a package with a world")
        assert.equal(restartableArgv(["npm", "--prefix", "be", "run", "test:all"], dir, "test"), false)
        assert.equal(restartableArgv(["npx", "jest"], app, "test"), false)
        assert.equal(restartableArgv(["npx", "jest", "--selectProjects", "unit"], app, "test"), true)
        assert.equal(restartableArgv(["npx", "jest", "--selectProjects", "unit", "integration"], app, "test"), false)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

void test("a heavy program books its own figure in the pool; git and another process of the CLI are only run", async () => {
    const asked: RunRequest[] = []
    const door = (request: RunRequest): Promise<RunResult> => {
        asked.push(request)
        return Promise.resolve({ id: "1", state: "passed", exitCode: 0, stdout: "", stderr: "", peakMb: null, queuedAt: "", startedAt: "", endedAt: "" })
    }
    const under = (argv: readonly string[]): Promise<unknown> => runArgv(argv, process.cwd(), "lane lock stack", undefined, door)
    for (const argv of [["node", "--test", "a.test.js"], [process.execPath, "--test"], ["node", "node_modules/jest/bin/jest.js", "-i"], ["eslint", "--fix", "."], ["docker", "compose", "up", "-d"], ["terraform", "apply"]]) await under(argv)
    assert.deepEqual(asked.map((request) => [request.kind, request.restartable, request.workers]), [
        ["test", true, undefined], ["test", true, undefined], ["test", true, 1], ["eslint", false, undefined], ["appBuild", false, undefined], ["appBuild", false, undefined],
    ])
    assert.equal(directWorkload(["git", "push"]), undefined)
    assert.equal(directWorkload(["node", "D:/starci/cli/dist/main.js", "lane", "gate"]), undefined)
    assert.equal(directWorkload(["docker", "ps"]), undefined)
    const plain = await runArgv(["node", "-e", "console.log(1)"], process.cwd(), "lane lock stack", undefined, door)
    assert.deepEqual([plain.stdout, asked.length], [(await captureTool(process.execPath, ["-e", "console.log(1)"], process.cwd())).stdout, 6])
})
