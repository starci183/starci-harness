import assert from "node:assert/strict"
import { test } from "node:test"
import { draftExitCode, parseShooterArgs } from "./cli.ts"

test("a draft takes a module, a folder and the picture flags", () => {
    const parsed = parseShooterArgs(["--draft", "d.tsx", "--out", "pics", "--widths", "390", "--scale", "2", "--json", "r.json"])
    assert.equal(parsed.draft, "d.tsx")
    assert.equal(parsed.out, "pics")
    assert.deepEqual(parsed.widths, [390])
    assert.equal(parsed.scale, 2)
    assert.equal(parsed.jsonOut, "r.json")
})

test("without --draft nothing of a draft is parsed", () => {
    const parsed = parseShooterArgs(["site/home"])
    assert.equal(parsed.draft, undefined)
    assert.equal(parsed.out, undefined)
})

test("--draft and --out only go together, each with a value", () => {
    assert.throws(() => parseShooterArgs(["--draft", "d.tsx"]), /--draft needs --out/u)
    assert.throws(() => parseShooterArgs(["--out", "pics"]), /--out goes with --draft/u)
    assert.throws(() => parseShooterArgs(["--draft"]), /--draft requires a value/u)
})

test("another target or origin is refused beside --draft", () => {
    const draft = ["--draft", "d.tsx", "--out", "pics"]
    for (const extra of [["--screens", "a/b"], ["--member", "owner"], ["--base", "http://x"], ["--local-web", "http://x"], ["area/screen"]]) {
        assert.throws(() => parseShooterArgs([...draft, ...extra]), new RegExp(`leave out ${String(extra[0])}`, "u"))
    }
})

test("the shooter takes no picture of a shape", () => {
    for (const flag of ["--shapes", "--skeletons"]) assert.throws(() => parseShooterArgs([flag]), /unknown flag/u)
})

test("any problem of a draft run exits 1", () => {
    assert.equal(draftExitCode({ problems: [] }), 0)
    assert.equal(draftExitCode({ problems: ["a/390: console error"] }), 1)
})
