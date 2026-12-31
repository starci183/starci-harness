import assert from "node:assert/strict"
import { test } from "node:test"
import { draftExitCode, parseShooterArgs } from "./cli.ts"

test("a draft takes a module, a folder and the picture flags", () => {
    const parsed = parseShooterArgs(["--draft", "d.tsx", "--out", "pics", "--widths", "390", "--scale", "2", "--json", "r.json"])
    assert.deepEqual(parsed, { help: false, draft: "d.tsx", out: "pics", widths: [390], scale: 2, jsonOut: "r.json" })
})

test("--draft and --out only go together, each with a value, and nothing else is taken", () => {
    assert.throws(() => parseShooterArgs(["--draft", "d.tsx"]), /--draft needs --out/u)
    assert.throws(() => parseShooterArgs(["--out", "pics"]), /needs --draft/u)
    assert.throws(() => parseShooterArgs(["--draft"]), /--draft requires a value/u)
    assert.throws(() => parseShooterArgs(["--draft", "d.tsx", "--out", "pics", "--base", "x"]), /unknown flag --base/u)
})

test("any problem of a draft run exits 1", () => {
    assert.equal(draftExitCode({ problems: [] }), 0)
    assert.equal(draftExitCode({ problems: ["a/390: console error"] }), 1)
})
