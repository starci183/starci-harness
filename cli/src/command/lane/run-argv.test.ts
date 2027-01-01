import assert from "node:assert/strict"
import test from "node:test"
import type { RunRequest, RunResult } from "../../shared/process/index.js"
import { laneKillVerb } from "./kill.js"
import { laneLockVerb } from "./lock.js"
import { kindOfArgv, runArgv } from "../../shared/lane/run-argv.js"

void test("a command is run as what its program, its script or its tool is", () => {
    const kinds: readonly (readonly [string, string])[] = [
        ["npx --no-install eslint --max-warnings=0 -- screen.tsx", "eslint"], ["npm exec -- eslint .", "eslint"], ["npx stylelint view.css", "eslint"], ["npm run lint", "eslint"],
        ["npm run typecheck", "tsc"], ["npx -y tsc -p app", "tsc"], ["npm --prefix frontend run typecheck", "tsc"],
        ["npm test", "test"], ["npx jest --runInBand", "test"], ["npm exec --offline -- vitest", "test"], ["node --test a.test.js", "test"],
        ["npm run build", "build"], ["npx --no-install next build", "appBuild"], ["npm exec -- vite build", "appBuild"], ["git push", "build"], ["docker compose up -d", "build"],
    ]
    for (const [line, kind] of kinds) assert.equal(kindOfArgv(line.split(" ")), kind, line)
})

void test("an argument or an unknown script never selects another tool's budget", () => {
    for (const line of ["npm run custom -- eslint", "npx other -- tsc", "npx --package eslint other"]) assert.equal(kindOfArgv(line.split(" ")), "build", line)
})

void test("only a lock of the host is held by hand, and an id nobody holds is told apart from a kill", async () => {
    const context = { cwd: process.cwd(), progress: () => undefined } as never
    await assert.rejects(async () => laneLockVerb.run(context, { name: "gate:x", command: ["node", "-v"] } as never), /no lock "gate:x" to hold by hand: stack/u)
    await assert.rejects(async () => laneKillVerb.run(context, { id: "nobody", execute: true }), /no unfinished run and no lock has the id nobody/u)
})

void test("every command goes through the one door, a test run with its workers unless it is to stay in one process", async () => {
    const asked: RunRequest[] = []
    const door = (request: RunRequest): Promise<RunResult> => {
        asked.push(request)
        return Promise.resolve({ id: "1", state: "passed", exitCode: 0, stdout: "", stderr: "", queuedAt: "", startedAt: "", endedAt: "" })
    }
    for (const argv of [["node", "--test", "a.test.js"], ["node", "node_modules/jest/bin/jest.js", "-i"], ["npx", "jest"], ["npm", "test"], ["git", "push"]]) await runArgv(argv, process.cwd(), "lane lock stack", undefined, door)
    assert.deepEqual(asked.map((request) => [request.kind, request.workers, request.workerFlags]), [
        ["test", undefined, "argv"], ["test", 1, "argv"], ["test", undefined, "argv"], ["test", undefined, "none"], ["build", undefined, "argv"],
    ])
})
