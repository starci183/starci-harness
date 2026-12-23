import assert from "node:assert/strict"
import test from "node:test"
import { npmWorkload, slotRunVerb } from "./run.js"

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
