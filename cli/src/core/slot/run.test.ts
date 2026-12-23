import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { npmWorkload, restartableArgv, slotRunVerb } from "./run.js"

void test("the npm slot reserves the named tool's memory even when its default is an install", () => {
    assert.equal(npmWorkload(["npx", "--no-install", "eslint", "--max-warnings=0", "--", "screen.tsx"], "install"), "eslint")
    assert.equal(npmWorkload(["npm", "exec", "--", "eslint", "."], "install"), "eslint")
    assert.equal(npmWorkload(["npx", "stylelint", "view.css"], "install"), "stylelint")
    assert.equal(npmWorkload(["npm", "run", "lint"], "install"), "eslint")
    assert.equal(npmWorkload(["npm", "run", "typecheck"], "install"), "tsc")
    assert.equal(npmWorkload(["npx", "-y", "tsc", "-p", "app"], "install"), "tsc")
    assert.equal(npmWorkload(["npm", "test"], "install"), "test")
    assert.equal(npmWorkload(["npx", "jest", "--runInBand"], "install"), "test")
    assert.equal(npmWorkload(["npm", "exec", "--offline", "--", "vitest"], "install"), "test")
    assert.equal(npmWorkload(["npm", "run", "build"], "install"), "build")
    assert.equal(npmWorkload(["npx", "--no-install", "next", "build"], "install"), "appBuild")
    assert.equal(npmWorkload(["npm", "exec", "--", "vite", "build"], "install"), "appBuild")
    assert.equal(npmWorkload(["npm", "--prefix", "frontend", "run", "typecheck"], "install"), "tsc")
})

void test("an argument, dependency or unknown script never selects another tool's budget", () => {
    assert.equal(npmWorkload(["npm", "install", "eslint"], "install"), "install")
    assert.equal(npmWorkload(["npm", "ci"], "install"), "install")
    assert.equal(npmWorkload(["npm", "run", "custom", "--", "eslint"], "appBuild"), "appBuild")
    assert.equal(npmWorkload(["npx", "other", "--", "tsc"]), "build")
    assert.equal(npmWorkload(["npx", "--package", "eslint", "other"], "install"), "install")
})

void test("the npm slots are starci npm's: slot run npm is refused with the commands to use", async () => {
    await assert.rejects(async () => slotRunVerb.run({ cwd: process.cwd(), progress: () => undefined } as never, { kind: "npm", command: ["npm", "ci"] } as never), /SLOT_NPM_OWNED|starci npm ci, npm install/)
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
